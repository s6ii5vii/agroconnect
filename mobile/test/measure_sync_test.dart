// QR02: a listing drafted offline reaches the server once, however bad the connection.
// Uses the app's real store, sync and API code against a running API. See docs/measurements/README.md.
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:agroconnect_farmer/api.dart';
import 'package:agroconnect_farmer/store.dart';
import 'package:agroconnect_farmer/sync.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Passes requests to the real API but loses some before they arrive and some replies on the way back.
class BadNetwork extends http.BaseClient {
  BadNetwork(this.loss, this.random);
  final double loss;
  final Random random;
  final _real = http.Client();
  int sent = 0, lostBefore = 0, lostReplies = 0;
  @override
  Future<http.StreamedResponse> send(http.BaseRequest r) async {
    // Token refresh is left alone: losing its reply signs the farmer out, which is a separate matter.
    final create = r.method == 'POST' && r.url.path.endsWith('/listings');
    if (create) sent++;
    if (create && random.nextDouble() < loss) { lostBefore++; throw http.ClientException('lost on the way out'); }
    final reply = await http.Response.fromStream(await _real.send(r));
    if (create && reply.statusCode == 201 && random.nextDouble() < loss) { lostReplies++; throw http.ClientException('reply lost'); }
    return http.StreamedResponse(Stream.value(reply.bodyBytes), reply.statusCode, headers: reply.headers);
  }
}

void main() {
  final base = Platform.environment['MEASURE_API'];
  sqfliteFfiInit();
  test('offline drafts arrive exactly once', () async {
    debugPrint = (_, {wrapWidth}) {};
    final results = <Map<String, Object>>[];
    for (final (i, loss) in [0.0, 0.3, 0.6].indexed) {
      final dir = await Directory.systemTemp.createTemp('agro');
      var store = await Store.open(databaseFactoryFfi, '${dir.path}/m.db');
      final net = BadNetwork(loss, Random(2026 + i));
      final phone = '+23359${(DateTime.now().millisecondsSinceEpoch % 1000000).toString().padLeft(6, '0')}$i';
      final setup = Api(base!, store);
      final asked = await setup.call('POST', '/auth/otp/request', body: {'phone': phone});
      await setup.signedIn(await setup.call('POST', '/auth/otp/verify', body: {'phone': phone, 'code': asked['dev_code'], 'role': 'farmer', 'consent': true, 'display_name': 'Test Farmer'}));

      final today = DateTime.now().toUtc().toIso8601String().substring(0, 10);
      var clock = DateTime.now();
      Sync open() => Sync(store, Api(base, store, client: net), clock: () => clock);
      var app = open();
      const drafts = 200;
      final ids = <String>{};
      for (var n = 1; n <= drafts; n++) {
        final id = '00000000-0000-4000-8000-${n.toString().padLeft(6, '0')}${i}00000';
        ids.add(id);
        await store.addDraft({'id': id, 'crop': 'tomato', 'quantity_kg': n, 'price_pesewas_per_kg': 450, 'available_from': today, 'available_to': today, 'location': {'lat': 6.69, 'lng': -1.62}},
            '10000000-0000-4000-8000-${n.toString().padLeft(6, '0')}${i}00000');
      }
      expect(await store.drafts(), hasLength(drafts));
      final watch = Stopwatch()..start();
      var rounds = 0, restarts = 0;
      while ((await store.drafts()).isNotEmpty && rounds < 5000) {
        await app.run();
        clock = clock.add(const Duration(minutes: 10)); // skip the waiting, not the retrying
        if (++rounds % 25 == 0) { // the farmer closes and reopens the app
          await store.close();
          store = await Store.open(databaseFactoryFfi, '${dir.path}/m.db');
          app = open();
          restarts++;
        }
      }
      final onServer = <String>[];
      String? cursor;
      final check = Api(base, store);
      do {
        final page = await check.call('GET', '/me/listings?limit=50${cursor == null ? '' : '&cursor=${Uri.encodeQueryComponent(cursor)}'}');
        onServer.addAll([for (final l in page['items']) l['id'] as String]);
        cursor = page['next_cursor'];
      } while (cursor != null);
      results.add({
        'loss_each_way': loss, 'drafts': drafts, 'requests_sent': net.sent, 'lost_before_server': net.lostBefore, 'saved_but_reply_lost': net.lostReplies,
        'app_restarts': restarts, 'on_server': onServer.length, 'missing': ids.difference(onServer.toSet()).length, 'duplicates': onServer.length - onServer.toSet().length,
        'extra': onServer.toSet().difference(ids).length, 'still_waiting': (await store.drafts()).length, 'seconds': watch.elapsedMilliseconds / 1000,
      });
      // ignore: avoid_print
      print(results.last);
      await store.close();
      await dir.delete(recursive: true);
    }
    final pass = results.every((r) => r['on_server'] == r['drafts'] && r['missing'] == 0 && r['duplicates'] == 0 && r['extra'] == 0 && r['still_waiting'] == 0);
    final out = File('../docs/measurements/offline_sync.json');
    await out.create(recursive: true);
    await out.writeAsString('${const JsonEncoder.withIndent('  ').convert({'measured_at': DateTime.now().toUtc().toIso8601String(), 'target': 'every draft on the server exactly once', 'pass': pass, 'results': results})}\n');
    expect(pass, true);
    expect(results.last['saved_but_reply_lost'], greaterThan(0), reason: 'the test must create chances for duplicates');
  }, skip: base == null ? 'set MEASURE_API to run' : false, timeout: const Timeout(Duration(minutes: 3)));
}
