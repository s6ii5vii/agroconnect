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
  String? name;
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
    name = await store.get('name');
    drafts = await store.drafts();
    listings = await store.listings();
    offers = ((jsonDecode(await store.get('offers') ?? '[]')) as List).cast();
    notifyListeners();
  }

  Future<void> addDraft(Map<String, dynamic> fields) async {
    await store.addDraft({'id': const Uuid().v4(), ...fields}, const Uuid().v4());
    await load();
    unawaited(run());
  }

  Future<void> run({bool now = false}) => _running ??= _run(now).whenComplete(() => _running = null);
  Future<void> _run(bool now) async {
    if (await store.get('refresh') == null) return;
    if (now) await store.sendNow();
    try {
      await _push();
      await _pull();
      online = true;
    } on Offline { online = false; } on ApiError catch (e) { debugPrint('sync: $e'); }
    await load();
  }

  Future<void> _push() async {
    for (final d in await store.drafts()) {
      if (d.error != null || d.nextAt > _now().millisecondsSinceEpoch) continue;
      Future<void> later() => store.retryLater(d.id, d.attempts + 1, _now().add(backOff(d.attempts)).millisecondsSinceEpoch);
      try {
        await store.draftSent(await api.call('POST', '/listings', body: d.body, key: d.key));
      } on Offline { await later(); rethrow; } on ApiError catch (e) {
        // The server understood and said no: keep the draft and show why. Anything else is retried.
        if (e.status >= 400 && e.status < 500 && ![401, 408, 429].contains(e.status)) {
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
    if (await store.get('name') == null) await store.set('name', (await api.call('GET', '/me'))['display_name']);
    await store.set('offers', jsonEncode((await api.call('GET', '/me/interests?limit=50'))['items']));
  }

  Future<void> act(String path) async { await api.call('POST', path, body: {}); await _refreshAfter(); }
  Future<void> _refreshAfter() async { await _running; await run(); }
  Future<void> discard(String id) async { await store.removeDraft(id); await load(); }
}
