import 'package:agroconnect_farmer/api.dart';
import 'package:agroconnect_farmer/screens.dart';
import 'package:agroconnect_farmer/store.dart';
import 'package:agroconnect_farmer/sync.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  testWidgets('QR02 a farmer completes the five steps with no connection', (t) async {
    t.view.physicalSize = const Size(360, 740);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    sqfliteFfiInit();
    late Store store;
    late Sync sync;
    await t.runAsync(() async {
      store = await Store.open(databaseFactoryFfiNoIsolate, inMemoryDatabasePath);
      await store.set('refresh', 'r');
      sync = Sync(store, Api('http://x', store, client: MockClient((_) async => throw http.ClientException('no network'))));
    });
    // Database work needs real time, so let it finish before drawing the next frame.
    Future<void> settle() async { await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80))); await t.pumpAndSettle(); }
    Future<void> tap(String text) async { await t.tap(find.text(text)); await settle(); }
    await t.pumpWidget(MaterialApp(home: Home(sync: sync, signOut: () async {})));
    await settle();
    await tap('Sell produce');
    await tap('Tomato');
    expect(t.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull, reason: 'cannot continue without a quantity');
    await t.enterText(find.byKey(const Key('qty')), '400');
    await t.pump();
    await tap('Next');
    await t.enterText(find.byKey(const Key('price')), '4.50');
    await t.pump();
    await tap('Next');
    await tap('2 weeks');
    await tap('Next');
    expect(find.textContaining('400 kg at GH₵ 4.50'), findsOneWidget);
    await tap('Put on sale');
    await settle();
    expect(find.text('Waiting to send'), findsOneWidget);
    expect(find.textContaining('No connection'), findsOneWidget);
    expect(sync.drafts.single.body['price_pesewas_per_kg'], 450);
    expect(t.takeException(), isNull);
    await t.runAsync(store.close);
  });
}
