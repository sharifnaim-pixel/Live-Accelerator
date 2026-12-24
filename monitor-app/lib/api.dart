import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status});
  final String message;
  final int? status;

  /// The session ended (30 days, or a new password on the server).
  bool get signedOut => status == 401;

  /// The server runs a version from before this feature.
  bool get missing => status == 404;
  @override
  String toString() => message;
}

/// The control server's API: a cookie session, and `X-Taqat: 1` on every call that changes something.
class Api {
  Api(this.server, {this.sid, http.Client? client}) : _http = client ?? http.Client();

  final Uri server;
  String? sid;
  final http.Client _http;

  /// "live.example.com" → https://live.example.com. Plain http only for a test server on this machine.
  static Uri parseServer(String text) {
    var s = text.trim();
    if (s.isEmpty) throw ApiException('اكتب عنوان السيرفر');
    if (!s.contains('://')) s = 'https://$s';
    final u = Uri.tryParse(s);
    if (u == null || u.host.isEmpty || (u.scheme != 'https' && u.scheme != 'http')) throw ApiException('عنوان السيرفر غير صحيح');
    const local = {'localhost', '127.0.0.1', '10.0.2.2'};
    if (u.scheme == 'http' && !local.contains(u.host)) throw ApiException('العنوان يجب أن يبدأ بـ https حتى لا تنكشف كلمة السر');
    return Uri(scheme: u.scheme, host: u.host, port: u.hasPort ? u.port : null);
  }

  Future<http.Response> _send(String method, String path, {Object? body, Duration timeout = const Duration(seconds: 12)}) async {
    final req = http.Request(method, server.resolve(path))
      ..followRedirects = false
      ..headers['Accept'] = 'application/json';
    if (sid != null) req.headers['Cookie'] = 'taqat_sid=$sid';
    if (method != 'GET') req.headers['X-Taqat'] = '1';
    if (body != null) {
      req.headers['Content-Type'] = 'application/json; charset=utf-8';
      req.bodyBytes = utf8.encode(jsonEncode(body));
    }
    try {
      return await http.Response.fromStream(await _http.send(req).timeout(timeout)).timeout(timeout);
    } on TimeoutException {
      throw ApiException('السيرفر لم يرد في الوقت المتوقع');
    } on HandshakeException {
      throw ApiException('شهادة الأمان للسيرفر غير صالحة');
    } on SocketException {
      throw ApiException('لا يمكن الوصول إلى السيرفر. تأكد من الإنترنت ومن العنوان');
    } on http.ClientException {
      throw ApiException('لا يمكن الوصول إلى السيرفر. تأكد من الإنترنت ومن العنوان');
    }
  }

  Future<Map<String, dynamic>> _json(String method, String path, {Object? body}) async {
    final r = await _send(method, path, body: body);
    Object? j;
    try {
      j = jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {}
    if (r.statusCode >= 200 && r.statusCode < 300) {
      if (j is Map) return j.cast<String, dynamic>();
      throw ApiException('هذا العنوان ليس سيرفر بث طاقات');
    }
    final said = j is Map && j['error'] is String ? j['error'] as String : null;
    throw ApiException(
        // the server's messages are Arabic; its few English ones say nothing to an owner
        said != null && RegExp(r'[\u0600-\u06FF]').hasMatch(said) ? said : r.statusCode >= 500 ? 'السيرفر لا يعمل الآن (${r.statusCode})' : 'رد غير متوقع من السيرفر (${r.statusCode})',
        status: r.statusCode);
  }

  /// Signs in and keeps the session id. The password is not stored anywhere.
  Future<String> login(String user, String password) async {
    final r = await _send('POST', '/api/login', body: {'user': user.trim(), 'password': password, 'remember': true});
    Object? j;
    try {
      j = jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {}
    if (r.statusCode != 200) {
      throw ApiException(j is Map && j['error'] is String ? j['error'] as String : 'هذا العنوان ليس سيرفر بث طاقات', status: r.statusCode == 401 ? null : r.statusCode);
    }
    final m = RegExp(r'taqat_sid=([^;,\s]+)').firstMatch(r.headers['set-cookie'] ?? '');
    if (m == null) throw ApiException('هذا العنوان ليس سيرفر بث طاقات');
    sid = m[1];
    return j is Map && j['user'] is String ? j['user'] as String : user.trim();
  }

  Future<void> logout() => _json('POST', '/api/logout');
  Future<StreamStatus> status() async => StreamStatus(await _json('GET', '/api/status'));
  Future<Metrics> metrics(String range) async => Metrics(await _json('GET', '/api/metrics?range=$range'));
  Future<StreamStatus> start() async => StreamStatus(await _json('POST', '/api/start'));
  Future<StreamStatus> stop() async => StreamStatus(await _json('POST', '/api/stop'));

  Future<Alerts> alerts() async => Alerts(await _json('GET', '/api/alerts'));
  Future<void> setLimits(Map<String, int> limits) => _json('POST', '/api/alerts/config', body: limits);

  Future<PushInfo> push() async => PushInfo(await _json('GET', '/api/push'));
  Future<Phone> registerPhone({required String token, required String name, required String platform, Map<String, bool>? prefs, String? replaces}) async =>
      Phone(await _json('POST', '/api/push/devices', body: {'token': token, 'name': name, 'platform': platform, 'prefs': ?prefs, 'replaces': ?replaces}));
  Future<void> removePhone({String? id, String? token}) => _json('DELETE', '/api/push/devices', body: {'id': ?id, 'token': ?token});
  Future<void> testPush(String id) => _json('POST', '/api/push/test', body: {'id': id});

  /// The screen as the viewers see it now. The server takes a fresh picture for each call, so only on request.
  Future<Uint8List> preview() async {
    final r = await _send('GET', '/api/preview', timeout: const Duration(seconds: 25));
    if (r.statusCode == 401) throw ApiException('انتهت الجلسة، سجّل الدخول من جديد', status: 401);
    if (r.statusCode != 200 || !(r.headers['content-type'] ?? '').startsWith('image/')) throw ApiException('تعذّر أخذ لقطة من الشاشة', status: r.statusCode);
    return r.bodyBytes;
  }

  void close() => _http.close();
}
