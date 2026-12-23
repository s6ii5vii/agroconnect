import 'dart:convert';
import 'dart:io';
import 'package:agroconnect_farmer/api.dart';
import 'package:agroconnect_farmer/store.dart';
import 'package:agroconnect_farmer/sync.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

const fields = {'crop': 'tomato', 'quantity_kg': 400, 'price_pesewas_per_kg': 450, 'available_from': '2030-01-01', 'available_to': '2030-01-08', 'location': {'lat': 6.69, 'lng': -1.62}};

/// A stand-in server that can drop the connection before or after doing the work.
class FakeServer {
  bool down = false, loseReply = false;
  int refuseWith = 0, posts = 0, refreshes = 0;
  final byKey = <String, Map<String, dynamic>>{};
  late final client = MockClient((r) async {
    if (down) throw http.ClientException('no network');
    if (r.url.path.endsWith('/refresh')) { refreshes++; return http.Response(jsonEncode({'access_token': 'a', 'refresh_token': 'r$refreshes'}), 200); }
    if (r.method == 'POST') {
      posts++;
      if (refuseWith > 0) return http.Response(jsonEncode({'title': 'Refused', 'code': 'x'}), refuseWith);
      final l = byKey.putIfAbsent(r.headers['idempotency-key']!, () => {...jsonDecode(r.body) as Map<String, dynamic>, 'status': 'active', 'created_at': '2030-01-01'});
      if (loseReply) throw http.ClientException('dropped');
      return http.Response(jsonEncode(l), 201);
    }
    if (r.url.path.endsWith('/interests')) return http.Response('{"items":[]}', 200);
    return http.Response(jsonEncode({'items': byKey.values.toList(), 'next_cursor': null, 'server_time': '2030-01-01T00:00:00.000Z'}), 200);
  });
}

void main() {
  sqfliteFfiInit();
  late Directory dir;
  late Store store;
  late FakeServer server;
  late DateTime now;
  Future<Sync> openApp() async { store = await Store.open(databaseFactoryFfi, '${dir.path}/t.db'); return Sync(store, Api('http://x', store, client: server.client), clock: () => now); }
  setUp(() async { dir = await Directory.systemTemp.createTemp('agro'); server = FakeServer(); now = DateTime(2030); });
  tearDown(() async { await store.close(); await dir.delete(recursive: true); });

  test('AT-02 a draft made offline survives closing the app and is sent once', () async {
    var app = await openApp();
    await store.set('refresh', 'r0');
    server.down = true;
    await app.addDraft(fields);
    await app.run();
    expect(app.online, false);
    expect(app.drafts, hasLength(1));
    await store.close();
    app = await openApp();
    await app.load();
    expect(app.drafts, hasLength(1));
    server.down = false;
    await app.run(now: true);
    await app.run(now: true);
    expect(app.drafts, isEmpty);
    expect(app.listings, hasLength(1));
    expect(server.byKey, hasLength(1));
  });
  test('AT-03 a lost reply is retried with the same key, so there is no duplicate', () async {
    final app = await openApp();
    await store.set('refresh', 'r0');
    server.loseReply = true;
    await app.addDraft(fields);
    await app.run();
    expect(app.drafts, hasLength(1));
    server.loseReply = false;
    await app.run(now: true);
    expect(server.posts, 2);
    expect(server.byKey, hasLength(1));
    expect(app.listings, hasLength(1));
  });
  test('FR-OF-03 retries wait from 5 seconds up to 10 minutes', () async {
    expect(Sync.backOff(0).inSeconds, 5);
    expect(Sync.backOff(1).inSeconds, 10);
    expect(Sync.backOff(50).inSeconds, 600);
    final app = await openApp();
    await store.set('refresh', 'r0');
    server.refuseWith = 503;
    await app.addDraft(fields);
    await app.run();
    expect(server.posts, 1);
    await app.run();
    expect(server.posts, 1, reason: 'too early to retry');
    now = now.add(const Duration(seconds: 6));
    await app.run();
    expect(server.posts, 2);
  });
  test('a refused draft is kept with its reason and not sent again', () async {
    final app = await openApp();
    await store.set('refresh', 'r0');
    server.refuseWith = 400;
    await app.addDraft(fields);
    await app.run();
    await app.run(now: true);
    expect(server.posts, 1);
    expect(app.drafts.single.error, 'Refused');
  });
  test('calls made together share one token refresh', () async {
    final app = await openApp();
    await store.set('refresh', 'r0');
    await Future.wait([app.api.call('GET', '/me/listings'), app.api.call('GET', '/me/listings'), app.api.call('GET', '/me/interests')]);
    expect(server.refreshes, 1);
  });
  final live = Platform.environment['LIVE_API'];
  test('against the real API: offline draft reaches the server once', () async {
    final app = await openApp();
    final phone = '+23350${DateTime.now().millisecondsSinceEpoch % 10000000}'.padRight(13, '0');
    final realApi = Api(live!, store);
    final asked = await realApi.call('POST', '/auth/otp/request', body: {'phone': phone});
    await realApi.signedIn(await realApi.call('POST', '/auth/otp/verify', body: {'phone': phone, 'code': asked['dev_code'], 'role': 'farmer', 'consent': true, 'display_name': 'Test Farmer'}));
    server.down = true;
    final today = DateTime.now().toUtc().toIso8601String().substring(0, 10);
    await app.addDraft({...fields, 'available_from': today, 'available_to': today});
    await app.run();
    expect(app.drafts, hasLength(1));
    final real = Sync(store, realApi);
    await real.run(now: true);
    await real.run(now: true);
    expect(real.drafts, isEmpty);
    expect(real.listings.single['status'], 'active');
    await real.act('/listings/${real.listings.single['id']}/sold');
    expect(real.listings.single['status'], 'sold');
  }, skip: live == null ? 'set LIVE_API to run' : false);
}
