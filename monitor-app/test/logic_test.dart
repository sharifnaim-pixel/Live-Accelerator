import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:monitor/api.dart';
import 'package:monitor/format.dart';
import 'package:monitor/models.dart';
import 'package:monitor/push.dart';
import 'package:monitor/store.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fakes.dart';

void main() {
  final now = DateTime.now();
  Health health(Map<String, dynamic> j) => StreamStatus(j).health(now);

  test('health: each state of the stream', () {
    expect(health(statusOf()), Health.live);
    expect(health(statusOf(camera: false)), Health.live, reason: 'an empty hall at night is not a danger');
    expect(health(statusOf(fps: 30)), Health.risk);
    expect(health(statusOf(kbps: 5000)), Health.risk);
    expect(health(statusOf(alerts: [{'kind': 'restarts', 'level': 'warning', 'since': 1}])), Health.risk);
    expect(health(statusOf(live: false, flowing: false, fps: null, kbps: null)), Health.down);
    expect(health(statusOf(flowing: false, fps: 0)), Health.down, reason: 'the encoder runs but nothing comes out');
    expect(health(statusOf(flowing: false, fps: null, kbps: null, upSeconds: 5)), Health.starting);
    expect(health(statusOf(want: false, live: false, flowing: false)), Health.stopped);
  });

  test('an older server without "now" and "alerts" still reads', () {
    final j = statusOf()..remove('now')..remove('alerts');
    final s = StreamStatus(j);
    expect(s.fps, 60);
    expect(s.kbps, closeTo(12000, 1));
    expect(s.health(now), Health.live);
    expect(StreamStatus({}).health(now), Health.stopped);
    expect(StreamStatus.kbpsOf('11.9Mbits/s'), 11900);
    expect(StreamStatus.kbpsOf('N/A'), null);
  });

  test('server address: https by default, plain http only on this machine', () {
    expect(Api.parseServer(' live.example.com/admin ').toString(), 'https://live.example.com');
    expect(Api.parseServer('https://live.example.com:8443').toString(), 'https://live.example.com:8443');
    expect(Api.parseServer('http://127.0.0.1:18080').toString(), 'http://127.0.0.1:18080');
    for (final bad in ['', 'http://live.example.com', 'ftp://x.com']) {
      expect(() => Api.parseServer(bad), throwsA(isA<ApiException>()), reason: bad);
    }
  });

  test('requests: cookie, X-Taqat only on changes, errors in Arabic', () async {
    final seen = <http.Request>[];
    http.Response answer = http.Response('{}', 200);
    final a = Api(Uri.parse('https://x.com'), client: MockClient((r) async {
      seen.add(r);
      return answer;
    }));
    answer = http.Response('{"ok":true,"user":"admin"}', 200, headers: {'set-cookie': 'taqat_sid=AbC-_1; Path=/; HttpOnly; Secure; Max-Age=2592000'});
    expect(await a.login('admin', 'سر طويل جداً'), 'admin');
    expect(a.sid, 'AbC-_1');
    expect(jsonDecode(utf8.decode(seen.last.bodyBytes))['password'], 'سر طويل جداً');
    answer = http.Response('{}', 200);
    await a.status();
    expect(seen.last.headers['Cookie'], 'taqat_sid=AbC-_1');
    expect(seen.last.headers.containsKey('X-Taqat'), false);
    await a.stop();
    expect(seen.last.headers['X-Taqat'], '1');
    answer = http.Response.bytes(utf8.encode('{"error":"انتهت الجلسة"}'), 401);
    await expectLater(a.status(), throwsA(isA<ApiException>().having((e) => e.signedOut, 'signedOut', true).having((e) => e.message, 'message', 'انتهت الجلسة')));
    answer = http.Response('<html>', 200);
    await expectLater(a.status(), throwsA(isA<ApiException>()));
    answer = http.Response('{"error":"server error"}', 500);
    await expectLater(a.status(), throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('السيرفر لا يعمل'))));
  });

  test('sign in, session ends, sign out', () async {
    SharedPreferences.setMockInitialValues({});
    final vault = MemoryVault(), push = FakePush(), api = FakeApi(statusJson: statusOf());
    final s = Store(vault: vault, push: push, makeApi: (_, _) => api, interval: const Duration(hours: 1));
    await s.load();
    expect(s.signedIn, false);
    await s.signIn('live.example.com', 'admin', 'secret-password');
    await pumpEventQueue();
    expect(s.signedIn, true);
    expect(vault.data, {'sid': 'new'});
    expect((await SharedPreferences.getInstance()).getKeys().any((k) => '${s.server}$k'.contains('secret')), false);
    expect(s.status!.health(now), Health.live);
    api.fail = ApiException('انتهت', status: 401);
    await s.refresh();
    expect(s.signedIn, false);
    expect(s.notice, contains('انتهت الجلسة'));
    await pumpEventQueue();
    expect(vault.data, isEmpty);
    s.dispose();
  });

  test('a failed refresh keeps the last numbers and says so', () async {
    SharedPreferences.setMockInitialValues({'server': 'https://live.example.com'});
    final api = FakeApi(statusJson: statusOf()), s = Store(vault: MemoryVault()..data['sid'] = 'x', push: FakePush(), makeApi: (_, _) => api, interval: const Duration(hours: 1));
    await s.load();
    await pumpEventQueue();
    api.fail = ApiException('لا يمكن الوصول');
    await s.refresh();
    expect(s.status, isNotNull);
    expect(s.error, 'لا يمكن الوصول');
    api.fail = null;
    await s.refresh();
    expect(s.error, null);
    s.dispose();
  });

  test('notifications without the server: on, no internet, off, and over to the server once it can', () async {
    SharedPreferences.setMockInitialValues({'server': 'https://${Store.defaultServer}'});
    const fb = {'apiKey': 'k', 'appId': 'a', 'messagingSenderId': '1', 'projectId': 'p'};
    final api = FakeApi(statusJson: statusOf()), push = FakePush();
    Store make() => Store(vault: MemoryVault()..data['sid'] = 'x', push: push, makeApi: (_, _) => api, interval: const Duration(hours: 1), builtIn: fb);
    var s = make();
    await s.load();
    await pumpEventQueue();
    expect(s.canOutside, true); // the server answers 404
    push.offline = true;
    await expectLater(s.enableOutside(), throwsA(isA<PushException>()));
    expect((s.outside, push.on), (false, false));
    push.offline = false;
    await s.enableOutside();
    expect((s.outside, push.on), (true, true));
    expect(push.followed, {'taqat_watch': true, 'taqat_server': true});
    s.dispose();
    push.followed.clear();
    s = make(); // the next start remembers and follows again
    await s.load();
    await pumpEventQueue();
    expect(s.outside, true);
    expect(push.followed, {'taqat_watch': true, 'taqat_server': true});
    await s.disableOutside();
    expect((s.outside, push.on), (false, false));
    await s.enableOutside();
    api.pushJson = {'ready': true, 'topic': 'taqat_server', 'client': {'android': fb}, 'devices': <Object>[]};
    await s.loadPush();
    expect((s.outside, s.phoneId != null), (false, true));
    expect(push.followed, {'taqat_watch': false, 'taqat_server': true});
    s.dispose();
    // another server, or an APK without a Firebase project: nothing to offer
    SharedPreferences.setMockInitialValues({'server': 'https://live.example.com'});
    api.pushJson = null;
    s = make();
    await s.load();
    await pumpEventQueue();
    expect(s.canOutside, false);
    s.dispose();
  });

  test('words', () {
    expect(span(const Duration(days: 3, hours: 4)), '3 أيام و4 ساعات');
    expect(span(const Duration(minutes: 2)), 'دقيقتان');
    expect(span(const Duration(seconds: 5)), 'أقل من دقيقة');
    expect(ago(now.subtract(const Duration(minutes: 130)), now), 'منذ ساعتين');
    expect(number(1234567), '1,234,567');
    expect(mbps(12050), '12.1');
    expect(dayTitle(DateTime(2026, 1, 1, 0, 5), DateTime(2026, 1, 1, 23)), 'اليوم');
    expect(dayTitle(DateTime(2025, 12, 31, 23, 59), DateTime(2026, 1, 1, 0, 1)), 'أمس');
    expect(AlertRecord({'title': '🔴 البث متوقف'}).plainTitle, 'البث متوقف');
  });
}
