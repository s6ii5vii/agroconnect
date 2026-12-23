import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';
import 'store.dart';

/// Sends waiting drafts, then pulls what changed. Safe to call at any time.
class Sync extends ChangeNotifier {
  Sync(this.store, this.api, {DateTime Function()? clock}) : _now = clock ?? DateTime.now;
  final Store store;
  final Api api;
  final DateTime Function() _now;
  Timer? _timer;
  Future<void>? _running;

  bool online = true;
  /// The signed-in person as the server knows them, kept so the app opens offline.
  Map<String, dynamic>? me;
  bool get buyer => me?['role'] == 'buyer';
  bool get approved => me?['buyer_verification'] == 'verified';
  /// Photos not sent yet, shown from the phone.
  Map<String, Uint8List> photos = {};
  String? photoProblem;
  List<Draft> drafts = [];
  List<Map<String, dynamic>> listings = [];
  List<Map<String, dynamic>> offers = [];

  static Duration backOff(int attempts) => Duration(seconds: min(600, 5 * pow(2, min(attempts, 10)).toInt()));

  Future<void> start() async {
    await load();
    _timer ??= Timer.periodic(const Duration(seconds: 5), (_) => run());
    unawaited(run());
  }
  void stop() { _timer?.cancel(); _timer = null; }
  @override
  void dispose() { stop(); super.dispose(); }

  Future<void> load() async {
    me = jsonDecode(await store.get('me') ?? 'null');
    photos = {for (final p in await store.photos()) p.id: p.jpeg};
    drafts = await store.drafts();
    listings = await store.listings();
    offers = ((jsonDecode(await store.get('offers') ?? '[]')) as List).cast();
    notifyListeners();
  }

  Future<void> addPhoto(String listing, Uint8List jpeg) async {
    await store.addPhoto(listing, jpeg);
    await load();
    unawaited(run());
  }
  Future<void> addDraft(Map<String, dynamic> fields, {Uint8List? photo}) async {
    await store.addDraft({'id': const Uuid().v4(), ...fields}, const Uuid().v4(), photo: photo);
    await load();
    unawaited(run());
  }

  Future<void> run({bool now = false}) => _running ??= _run(now).whenComplete(() => _running = null);
  Future<void> _run(bool now) async {
    if (await store.get('refresh') == null) return;
    if (now) await store.sendNow();
    try {
      if (me == null || buyer && !approved) await store.set('me', jsonEncode(me = await api.call('GET', '/me')));
      if (!buyer) {
        await _push();
        await _pushPhotos();
        await _pull();
      }
      await store.set('offers', jsonEncode((await api.call('GET', '/me/interests?limit=50'))['items']));
      online = true;
    } on Offline { online = false; } on ApiError catch (e) { debugPrint('sync: $e'); }
    await load();
  }

  static bool _final(ApiError e) => e.status >= 400 && e.status < 500 && ![401, 408, 429].contains(e.status);

  /// A photo follows its listing. Sending one twice is harmless, so it needs no key.
  Future<void> _pushPhotos() async {
    final unsent = {for (final d in await store.drafts()) d.id};
    for (final p in await store.photos()) {
      if (unsent.contains(p.id) || p.nextAt > _now().millisecondsSinceEpoch) continue;
      Future<void> later() => store.retryPhotoLater(p.id, p.attempts + 1, _now().add(backOff(p.attempts)).millisecondsSinceEpoch);
      try {
        await store.saveListings([await api.call('PUT', '/listings/${p.id}/photo', body: p.jpeg)]);
        await store.removePhoto(p);
      } on Offline { await later(); rethrow; } on ApiError catch (e) {
        if (!_final(e)) { await later(); rethrow; }
        photoProblem = 'A photo was not accepted: ${e.message}';
        await store.removePhoto(p);
      }
    }
  }

  Future<void> _push() async {
    for (final d in await store.drafts()) {
      if (d.error != null || d.nextAt > _now().millisecondsSinceEpoch) continue;
      Future<void> later() => store.retryLater(d.id, d.attempts + 1, _now().add(backOff(d.attempts)).millisecondsSinceEpoch);
      try {
        await store.draftSent(await api.call('POST', '/listings', body: d.body, key: d.key));
      } on Offline { await later(); rethrow; } on ApiError catch (e) {
        // The server understood and said no: keep the draft and show why. Anything else is retried.
        if (_final(e)) {
          await store.refused(d.id, e.message);
        } else { await later(); rethrow; }
      }
    }
  }

  Future<void> _pull() async {
    final since = await store.get('since');
    String? cursor, serverTime;
    do {
      final q = {'limit': '50', 'updated_since': ?since, 'cursor': ?cursor};
      final page = await api.call('GET', '/me/listings?${Uri(queryParameters: q).query}');
      await store.saveListings((page['items'] as List).cast());
      serverTime ??= page['server_time'];
      cursor = page['next_cursor'];
    } while (cursor != null);
    await store.set('since', serverTime);
  }

  Future<void> remember(Map<String, dynamic> user) async { await store.set('me', jsonEncode(user)); await load(); }
  Future<void> act(String path) async { await api.call('POST', path, body: {}); await _refreshAfter(); }
  Future<void> _refreshAfter() async { await _running; await run(); }
  Future<void> discard(String id) async {
    await _running; // it may be on its way to the server right now
    if ((await store.drafts()).any((d) => d.id == id)) { await store.removeDraft(id); await load(); } else { await remove(id); }
  }
  Future<void> remove(String id) async {
    await api.call('DELETE', '/listings/$id');
    await store.saveListings([{'id': id, 'deleted': true}]);
    await load();
    await _refreshAfter();
  }
}
