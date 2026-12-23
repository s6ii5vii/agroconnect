import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import 'store.dart';

class Offline implements Exception {}
class ApiError implements Exception {
  ApiError(this.status, this.message, [this.code]);
  final int status;
  final String? code;
  final String message;
  @override
  String toString() => message;
}

class Api {
  Api(this.base, this.store, {http.Client? client}) : _http = client ?? http.Client();
  final String base;
  final Store store;
  final http.Client _http;
  String? _access;
  Future<bool>? _refreshing;

  Future<http.Response> _send(String method, String path, Object? body, String? key) async {
    final r = http.Request(method, Uri.parse('$base/v1$path'));
    if (_access != null) r.headers['authorization'] = 'Bearer $_access';
    if (key != null) r.headers['idempotency-key'] = key;
    if (body is Uint8List) {
      r.headers['content-type'] = 'image/jpeg';
      r.bodyBytes = body;
    } else if (body != null) {
      r.headers['content-type'] = 'application/json';
      r.body = jsonEncode(body);
    }
    try {
      return await http.Response.fromStream(await _http.send(r)).timeout(Duration(seconds: body is Uint8List ? 60 : 15));
    } on http.ClientException { throw Offline(); } on TimeoutException { throw Offline(); }
  }

  Future<dynamic> call(String method, String path, {Object? body, String? key}) async {
    if (_access == null && await store.get('refresh') != null) await _refresh();
    var r = await _send(method, path, body, key);
    if (r.statusCode == 401 && await store.get('refresh') != null && await _refresh()) r = await _send(method, path, body, key);
    final text = utf8.decode(r.bodyBytes);
    dynamic data;
    try { data = text.isEmpty ? null : jsonDecode(text); } on FormatException { throw ApiError(502, 'The server sent an unexpected reply'); }
    if (r.statusCode < 300) return data;
    final errors = data is Map ? data['errors'] as List? : null;
    throw ApiError(r.statusCode, errors?.firstOrNull?['message'] ?? (data is Map ? data['title'] : null) ?? 'Something went wrong', data is Map ? data['code'] as String? : null);
  }

  /// Shared by all waiting calls: a refresh token works only once.
  Future<bool> _refresh() => _refreshing ??= () async {
        final r = await _send('POST', '/auth/token/refresh', {'refresh_token': await store.get('refresh')}, null);
        if (r.statusCode == 200) { await signedIn(jsonDecode(r.body)); return true; }
        if (r.statusCode == 401) { _access = null; await store.set('refresh', null); }
        return false;
      }().whenComplete(() => _refreshing = null);

  Future<void> signedIn(Map<String, dynamic> t) async {
    _access = t['access_token'];
    await store.set('refresh', t['refresh_token']);
  }
  String photoUrl(String id, {bool small = false}) => '$base/v1/photos/$id${small ? '?size=small' : ''}';

  Future<void> signOut() async {
    try { await call('POST', '/auth/logout', body: {}); } catch (_) {/* still sign out on this phone */}
    _access = null;
    await store.clear();
  }
}
