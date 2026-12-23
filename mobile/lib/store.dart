import 'dart:convert';
import 'dart:typed_data';
import 'package:sqflite_common/sqlite_api.dart';

/// Everything the farmer can see offline lives here (ADR-008).
class Store {
  Store._(this._db);
  final Database _db;

  /// Photos wait here until their listing has reached the server.
  static const _photos = 'CREATE TABLE photos (id TEXT PRIMARY KEY, jpeg BLOB NOT NULL, added INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0)';

  static Future<Store> open(DatabaseFactory factory, String path) async {
    final db = await factory.openDatabase(path, options: OpenDatabaseOptions(version: 2, onUpgrade: (db, from, _) async {
      if (from == 1) await db.execute(_photos);
    }, onCreate: (db, _) async {
      await db.execute(_photos);
      await db.execute('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
      await db.execute('CREATE TABLE listings (id TEXT PRIMARY KEY, json TEXT NOT NULL)');
      await db.execute('''CREATE TABLE outbox (id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL, json TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL)''');
    }));
    return Store._(db);
  }

  Future<String?> get(String k) async {
    final r = await _db.query('kv', where: 'k = ?', whereArgs: [k]);
    return r.isEmpty ? null : r.first['v'] as String;
  }
  Future<void> set(String k, String? v) => v == null
      ? _db.delete('kv', where: 'k = ?', whereArgs: [k])
      : _db.insert('kv', {'k': k, 'v': v}, conflictAlgorithm: ConflictAlgorithm.replace);

  Future<void> addDraft(Map<String, dynamic> draft, String key, {Uint8List? photo}) => _db.transaction((t) async {
        await t.insert('outbox', {'id': draft['id'], 'idempotency_key': key, 'json': jsonEncode(draft), 'created_at': DateTime.now().millisecondsSinceEpoch});
        if (photo != null) await _addPhoto(t, draft['id'], photo);
      });
  static Future<void> _addPhoto(DatabaseExecutor db, String id, Uint8List jpeg) =>
      db.insert('photos', {'id': id, 'jpeg': jpeg, 'added': DateTime.now().microsecondsSinceEpoch}, conflictAlgorithm: ConflictAlgorithm.replace);
  Future<void> addPhoto(String id, Uint8List jpeg) => _addPhoto(_db, id, jpeg);
  Future<List<WaitingPhoto>> photos() async => (await _db.query('photos', orderBy: 'added')).map(WaitingPhoto.new).toList();
  Future<void> retryPhotoLater(String id, int attempts, int nextAt) => _db.update('photos', {'attempts': attempts, 'next_at': nextAt}, where: 'id = ?', whereArgs: [id]);
  /// Leaves a newer photo in place if the farmer changed it while this one was being sent.
  Future<void> removePhoto(WaitingPhoto p) => _db.delete('photos', where: 'id = ? AND added = ?', whereArgs: [p.id, p.added]);
  Future<List<Draft>> drafts() async => (await _db.query('outbox', orderBy: 'created_at')).map(Draft.new).toList();
  Future<void> retryLater(String id, int attempts, int nextAt) =>
      _db.update('outbox', {'attempts': attempts, 'next_at': nextAt}, where: 'id = ?', whereArgs: [id]);
  Future<void> refused(String id, String error) => _db.update('outbox', {'error': error}, where: 'id = ?', whereArgs: [id]);
  Future<void> removeDraft(String id) => _db.transaction((t) async {
        for (final x in ['outbox', 'photos']) { await t.delete(x, where: 'id = ?', whereArgs: [id]); }
      });
  Future<void> sendNow() => _db.transaction((t) async { for (final x in ['outbox', 'photos']) { await t.update(x, {'next_at': 0}); } });

  /// The draft leaves the outbox in the same transaction that saves the server copy.
  Future<void> draftSent(Map<String, dynamic> listing) => _db.transaction((t) async {
        await t.delete('outbox', where: 'id = ?', whereArgs: [listing['id']]);
        await t.insert('listings', {'id': listing['id'], 'json': jsonEncode(listing)}, conflictAlgorithm: ConflictAlgorithm.replace);
      });
  Future<void> saveListings(Iterable<Map<String, dynamic>> rows) => _db.transaction((t) async {
        for (final l in rows) {
          if (l['deleted'] == true) {
            for (final x in ['listings', 'photos']) { await t.delete(x, where: 'id = ?', whereArgs: [l['id']]); }
            continue;
          }
          await t.insert('listings', {'id': l['id'], 'json': jsonEncode(l)}, conflictAlgorithm: ConflictAlgorithm.replace);
        }
      });
  Future<List<Map<String, dynamic>>> listings() async {
    final rows = (await _db.query('listings')).map((r) => jsonDecode(r['json'] as String) as Map<String, dynamic>).toList();
    return rows..sort((a, b) => (b['created_at'] as String).compareTo(a['created_at'] as String));
  }
  Future<void> clear() => _db.transaction((t) async { for (final x in ['kv', 'listings', 'outbox', 'photos']) { await t.delete(x); } });
  Future<void> close() => _db.close();
}

class WaitingPhoto {
  WaitingPhoto(Map<String, Object?> r) : id = r['id'] as String, jpeg = r['jpeg'] as Uint8List, added = r['added'] as int, attempts = r['attempts'] as int, nextAt = r['next_at'] as int;
  final String id;
  final Uint8List jpeg;
  final int added, attempts, nextAt;
}

class Draft {
  Draft(Map<String, Object?> r)
      : id = r['id'] as String, key = r['idempotency_key'] as String, attempts = r['attempts'] as int,
        nextAt = r['next_at'] as int, error = r['error'] as String?, body = jsonDecode(r['json'] as String) as Map<String, dynamic>;
  final String id, key;
  final int attempts, nextAt;
  final String? error;
  final Map<String, dynamic> body;
}
