// The app's own client and store against the real deploy/control/control.js, run by deploy/test/fake-server.js with a
// pretend ffmpeg and pretend Google. Skipped where Node is missing.
@Timeout(Duration(seconds: 90))
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:monitor/api.dart';
import 'package:monitor/models.dart';
import 'package:monitor/store.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fakes.dart';

const port = 18480;

void main() {
  Process? server;
  final node = Process.runSync('which', ['node']).exitCode == 0;
  setUpAll(() async {
    if (!node) return;
    server = await Process.start('node', ['../deploy/test/fake-server.js', '$port', '--history']);
    await server!.stdout.transform(utf8.decoder).firstWhere((l) => l.contains('control.js on'));
  });
  tearDownAll(() async {
    server?.kill();
    await server?.exitCode;
  });

  Future<List<dynamic>> sent() async => jsonDecode(await (await (await HttpClient().getUrl(Uri.parse('http://127.0.0.1:${port + 1}/sent'))).close()).transform(utf8.decoder).join()) as List;

  test('sign in, status, charts, notifications, stop and start, sign out', () async {
    SharedPreferences.setMockInitialValues({});
    final vault = MemoryVault(), push = FakePush(), s = Store(vault: vault, push: push, interval: const Duration(hours: 1));
    await s.load();
    // "localhost" with X-Forwarded-For would be a visitor; without it the server treats this machine as itself, so the
    // wrong password is what proves the login
    await expectLater(s.signIn('http://127.0.0.1:$port', 'admin', 'wrong-password'), throwsA(isA<ApiException>()));
    await s.signIn('http://127.0.0.1:$port', 'admin', 'taqat-test-1234');
    expect(vault.data['sid'], hasLength(greaterThan(30)));

    for (var i = 0; i < 60 && s.status?.fps == null; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 500));
      await s.refresh();
    }
    expect(s.status!.health(DateTime.now()), Health.live);
    expect(s.status!.fps, closeTo(60, 5));

    for (final r in ['1h', '24h', '7d']) {
      final m = await s.call((a) => a.metrics(r));
      expect(m.range, r);
      expect(m.targetFps, 60);
      expect(m.points, isNotEmpty);
    }
    expect((await s.call((a) => a.metrics('7d'))).uptime, inInclusiveRange(95, 99));

    await s.loadPush();
    expect(s.pushInfo!.ready, true);
    expect(s.pushInfo!.android!['projectId'], 'taqat-test');
    await s.enablePush();
    expect(s.phone, isNotNull);
    expect(push.followed, {'taqat_server': true});
    await s.setGroup('stream', false);
    expect(s.phone!.prefs['stream'], false);
    expect(push.followed, {'taqat_server': false});
    await s.setGroup('stream', true);
    await s.call((a) => a.testPush(s.phoneId!));
    expect(((await sent()).last as Map)['data']['kind'], 'test');

    final a = await s.call((a) => a.alerts());
    expect(a.history, isNotEmpty);
    expect(a.limits['downAfter']!.value, 60);
    await s.call((a) => a.setLimits({'downAfter': 120}));
    expect((await s.call((a) => a.alerts())).limits['downAfter']!.value, 120);

    await s.setLive(false);
    expect(s.status!.health(DateTime.now()), Health.stopped);
    for (var i = 0; i < 24 && ((await sent()).last as Map)['data']['kind'] != 'stopped'; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
    expect(((await sent()).last as Map)['notification']['title'], contains('أُوقف البث'));
    await s.setLive(true);
    expect(s.status!.want, true);

    await s.signOut();
    expect(s.signedIn, false);
    expect(push.on, false);
    expect((await Api(Uri.parse('http://127.0.0.1:$port')).push()).phones, isEmpty);
    s.dispose();
  }, skip: node ? false : 'needs Node');
}
