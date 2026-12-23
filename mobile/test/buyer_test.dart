import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:agroconnect_farmer/api.dart';
import 'package:agroconnect_farmer/screens.dart';
import 'package:agroconnect_farmer/store.dart';
import 'package:agroconnect_farmer/sync.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

const kofi = {'id': 'u', 'role': 'buyer', 'display_name': 'Kofi Asante', 'phone': '+233200000002', 'region': 'ashanti', 'buyer_business_name': 'Asante Fresh Foods', 'buyer_verification': 'verified', 'photo_id': null};
const listing = {'id': 'l', 'crop': 'tomato', 'quantity_kg': 400, 'price_pesewas_per_kg': 450, 'quality_grade': 'A', 'description': '', 'available_from': '2030-01-01', 'available_to': '2030-01-08', 'region': 'ashanti', 'district': null, 'photo_id': null, 'farmer': {'display_name': 'Akosua M.', 'completed_sales': 2, 'photo_id': null}};

void main() {
  sqfliteFfiInit();
  testWidgets('a buyer who registered on the website signs in here without registering again, and makes an offer', (t) async {
    t.view.physicalSize = const Size(360, 740);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final offers = <Map<String, dynamic>>[];
    http.Response json(Object o, [int status = 200]) => http.Response.bytes(utf8.encode(jsonEncode(o)), status);
    final client = MockClient((r) async {
      final path = r.url.path;
      if (path.endsWith('/otp/request')) return json({'dev_code': '123456'}, 202);
      if (path.endsWith('/otp/verify')) { expect(jsonDecode(r.body).containsKey('role'), isFalse, reason: 'must not ask for the role again'); return json({'access_token': 'a', 'refresh_token': 'r', 'user': kofi}); }
      if (path.endsWith('/me')) return json(kofi);
      if (r.method == 'POST' && path.endsWith('/listings/l/interests')) { offers.add({...jsonDecode(r.body) as Map<String, dynamic>, 'id': 'o', 'status': 'pending', 'buyer': {}, 'listing': listing}); return json(offers.last, 201); }
      if (path.endsWith('/me/interests')) return json({'items': offers});
      if (path.endsWith('/listings')) return json({'items': [listing], 'next_cursor': null});
      return json({'title': 'unexpected ${r.method} $path'}, 500);
    });
    late Store store;
    late Sync sync;
    await t.runAsync(() async { store = await Store.open(databaseFactoryFfiNoIsolate, inMemoryDatabasePath); sync = Sync(store, Api('http://x', store, client: client)); });
    Future<void> settle() async { for (var i = 0; i < 2; i++) { await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80))); await t.pumpAndSettle(); } }
    Future<void> tap(Finder f) async { await t.ensureVisible(f); await t.pumpAndSettle(); await t.tap(f); await settle(); }
    var signedIn = false;
    await t.pumpWidget(MaterialApp(home: StatefulBuilder(builder: (_, set) => signedIn ? Home(sync: sync, signOut: () async {}) : SignIn(sync: sync, done: () async => set(() => signedIn = true)))));
    await t.enterText(find.byType(TextField), '020 000 0002');
    await tap(find.text('Continue'));
    await tap(find.widgetWithText(FilledButton, 'Sign in'));
    expect(find.text('Create your account'), findsNothing);
    await tap(find.text('GH₵ 4.50 per kg'));
    expect(find.text('Akosua M.\n2 sold before'), findsOneWidget);
    await t.scrollUntilVisible(find.text('Send offer'), 200, scrollable: find.byType(Scrollable).first);
    await tap(find.text('Send offer'));
    expect(offers.single['quantity_kg'], 400);
    expect(find.text('Waiting for the farmer'), findsOneWidget);
    await tap(find.byTooltip('Your profile'));
    expect(find.text('Asante Fresh Foods'), findsOneWidget);
    expect(find.text('+233200000002'), findsOneWidget);
    expect(t.takeException(), isNull);
    await t.runAsync(store.close);
  });

  test('a photo taken offline waits for its listing, then is sent once', () async {
    var down = true;
    final sent = <String>[];
    Map<String, dynamic>? saved;
    final client = MockClient((r) async {
      if (down) throw http.ClientException('no network');
      http.Response json(Object o, [int s = 200]) => http.Response(jsonEncode(o), s);
      if (r.url.path.endsWith('/refresh')) return json({'access_token': 'a', 'refresh_token': 'r'});
      if (r.url.path.endsWith('/me')) return json({'role': 'farmer', 'display_name': 'Akosua'});
      if (r.url.path.endsWith('/interests')) return json({'items': []});
      if (r.method == 'POST') { sent.add('listing'); return json(saved = {...jsonDecode(r.body) as Map<String, dynamic>, 'status': 'active', 'created_at': '2030-01-01'}, 201); }
      if (r.method == 'PUT') { sent.add('photo ${r.bodyBytes.length} ${r.headers['content-type']}'); return json(saved = {...saved!, 'photo_id': 'p'}); }
      return json({'items': [?saved], 'next_cursor': null, 'server_time': '2030-01-01T00:00:00.000Z'});
    });
    final store = await Store.open(databaseFactoryFfi, inMemoryDatabasePath);
    await store.set('refresh', 'r');
    final sync = Sync(store, Api('http://x', store, client: client));
    await sync.addDraft({'crop': 'tomato', 'quantity_kg': 1, 'price_pesewas_per_kg': 1}, photo: Uint8List.fromList([1, 2, 3]));
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(sync.photos, hasLength(1));
    down = false;
    await sync.run(now: true);
    await sync.run(now: true);
    expect(sent, ['listing', 'photo 3 image/jpeg']);
    expect(sync.photos, isEmpty);
    expect(sync.listings.single['photo_id'], 'p');
    await store.close();
  });

  test('updating the app keeps listings that were waiting to be sent', () async {
    final dir = await Directory.systemTemp.createTemp('agro'), path = '${dir.path}/t.db';
    final old = await databaseFactoryFfi.openDatabase(path, options: OpenDatabaseOptions(version: 1, onCreate: (db, _) async {
      await db.execute('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)');
      await db.execute('CREATE TABLE listings (id TEXT PRIMARY KEY, json TEXT NOT NULL)');
      await db.execute('CREATE TABLE outbox (id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL, json TEXT NOT NULL, created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT)');
      await db.insert('outbox', {'id': 'd', 'idempotency_key': 'k', 'json': '{"id":"d","crop":"yam"}', 'created_at': 1});
    }));
    await old.close();
    final store = await Store.open(databaseFactoryFfi, path);
    expect((await store.drafts()).single.body['crop'], 'yam');
    await store.addPhoto('d', Uint8List.fromList([1]));
    expect(await store.photos(), hasLength(1));
    await store.close();
    await dir.delete(recursive: true);
  });

  testWidgets('a farmer deletes a listing after confirming', (t) async {
    t.view.physicalSize = const Size(360, 740);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final calls = <String>[];
    final client = MockClient((r) async {
      if (r.method == 'DELETE') { calls.add(r.url.path); return http.Response('', 204); }
      if (r.url.path.endsWith('/refresh')) return http.Response('{"access_token":"a","refresh_token":"r"}', 200);
      if (r.url.path.endsWith('/me')) return http.Response('{"role":"farmer","display_name":"Akosua"}', 200);
      return http.Response('{"items":[],"next_cursor":null,"server_time":"2030-01-01T00:00:00.000Z"}', 200);
    });
    late Store store;
    late Sync sync;
    await t.runAsync(() async {
      store = await Store.open(databaseFactoryFfiNoIsolate, inMemoryDatabasePath);
      await store.set('refresh', 'r');
      await store.saveListings([{...listing, 'status': 'active', 'created_at': '2030-01-01'}]);
      sync = Sync(store, Api('http://x', store, client: client));
      await sync.load();
    });
    Future<void> settle() async { for (var i = 0; i < 2; i++) { await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80))); await t.pumpAndSettle(); } }
    await t.pumpWidget(MaterialApp(home: Home(sync: sync, signOut: () async {})));
    await settle();
    await t.tap(find.byTooltip('Delete')); await settle();
    await t.tap(find.text('Keep it')); await settle();
    expect(calls, isEmpty);
    expect(find.text('On sale'), findsOneWidget);
    await t.tap(find.byTooltip('Delete')); await settle();
    await t.tap(find.widgetWithText(TextButton, 'Delete')); await settle();
    expect(calls, ['/v1/listings/l']);
    expect(find.text('On sale'), findsNothing);
    expect(t.takeException(), isNull);
    await t.runAsync(store.close);
  });
}
