// Every page in its states, light and dark, small phone and large text: nothing may overflow.
// Pictures of them:  flutter test --update-goldens test/screens_test.dart   → test/screens/ (not in git)
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:monitor/api.dart';
import 'package:monitor/main.dart';
import 'package:monitor/store.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fakes.dart';

Map<String, dynamic> metricsOf(String range) {
  final now = DateTime.now().millisecondsSinceEpoch, span = {'1h': 36e5, '24h': 864e5, '7d': 7 * 864e5}[range]!.round(), step = {'1h': 5000, '24h': 300000, '7d': 1800000}[range]!;
  final points = [
    for (var t = now - span; t < now; t += step)
      () {
        final x = (t - now + span) / span, down = x > .42 && x < .46, weak = x > .7 && x < .74;
        return {'t': t, 'live': down ? 0 : 100, 'cam': x > .3 && x < .85 ? 100 : 0, 'fps': down ? 0 : weak ? 41 : 60, 'kbps': down ? 0 : weak ? 7400 : 12000 + 200 * math.sin(x * 40), 'viewers': down ? null : (30 + 20 * math.sin(x * 9)).round()};
      }()
  ];
  final e = [(3, 'live', 'عاد الإرسال إلى المنصة'), (4, 'warn', 'انقطع الإرسال (رمز 1)، يعاد التشغيل'), (90, 'camera', 'اتصلت كاميرا القاعة'), (1500, 'login', 'دخول إلى اللوحة باسم admin')];
  return {
    'range': range, 'from': now - span, 'to': now, 'step': step, 'points': points, 'target': {'fps': 60, 'kbps': 12000},
    'totals': {'uptime': 96, 'camera': 55, 'peakViewers': 50, 'avgKbps': 11800, 'avgFps': 59.2, 'drops': 1},
    'events': [for (final (m, k, x) in e) {'t': now - m * 60000, 'kind': k, 'text': x}],
  };
}

Map<String, dynamic> alertsOf() {
  final now = DateTime.now().millisecondsSinceEpoch;
  return {
    'history': [
      {'t': now - 200000, 'kind': 'stream', 'phase': 'down', 'title': '🟢 رجع البث', 'body': 'البث شغّال من جديد بعد توقف 25 دقيقة.'},
      {'t': now - 1700000, 'kind': 'stream', 'phase': 'up', 'title': '🔴 البث متوقف', 'body': 'لا تصل صورة إلى يوتيوب منذ دقيقة. المرمّز متوقف، والسيرفر يعيد تشغيله.'},
      {'t': now - 90000000, 'kind': 'fps', 'phase': 'up', 'title': '⚠️ معدل الإطارات منخفض', 'body': '38 إطاراً في الثانية والهدف 60، منذ دقيقتين.'},
    ],
    'config': {'downAfter': 60, 'cameraAfter': 120, 'lowAfter': 120, 'fpsPct': 80, 'kbpsPct': 60, 'restartMax': 5, 'restartMin': 30, 'cooldown': 10},
    'limits': {for (final k in ['downAfter', 'cameraAfter', 'lowAfter', 'fpsPct', 'kbpsPct', 'restartMax', 'restartMin', 'cooldown']) k: {'default': 60, 'min': 0, 'max': 3600}},
  };
}

Map<String, dynamic> pushOf({bool ready = true, bool on = true}) => {
      'ready': ready, 'problem': ready ? null : 'ملف firebase-service-account.json غير موجود على السيرفر', 'topic': 'taqat_server', 'client': null,
      'devices': [
        if (on) {'id': 'me', 'name': 'Android · admin', 'platform': 'android', 'added': '2026-01-05T10:00:00Z', 'prefs': {'stream': true, 'stopped': false, 'camera': true}},
        {'id': 'b', 'name': 'iPhone · admin', 'platform': 'ios', 'added': '2026-01-05T10:00:00Z', 'prefs': <String, bool>{}},
      ],
    };

class _MetricsApi extends FakeApi {
  _MetricsApi({super.statusJson, super.pushJson, super.alertsJson});
  @override
  Future<Never> preview() async => throw ApiException('x');
}

void main() {
  setUpAll(loadFonts);
  late FakeApi api;
  late Store store;

  Future<void> open(WidgetTester t, {bool dark = false, int tab = 0, Map<String, dynamic>? status, bool signedIn = true, Map<String, dynamic>? push, bool oldServer = false, bool builtIn = false, Size size = const Size(390, 844), double text = 1}) async {
    t.view.physicalSize = size * 2;
    t.view.devicePixelRatio = 2;
    t.platformDispatcher.textScaleFactorTestValue = text;
    addTearDown(t.view.reset);
    addTearDown(t.platformDispatcher.clearAllTestValues);
    SharedPreferences.setMockInitialValues({'server': 'https://live.accelerator.brightgaza.com', 'user': 'admin', 'theme': dark ? 'dark' : 'light', 'phone_id': 'me'});
    api = _MetricsApi(statusJson: status ?? statusOf(), pushJson: oldServer ? null : push ?? pushOf(), alertsJson: oldServer ? null : alertsOf())..metricsJson = metricsOf('24h');
    store = Store(vault: signedIn ? (MemoryVault()..data['sid'] = 'x') : MemoryVault(), push: FakePush(), makeApi: (_, _) => api, interval: const Duration(hours: 1), builtIn: builtIn ? const {'apiKey': 'k', 'appId': 'a', 'messagingSenderId': '1', 'projectId': 'p'} : null);
    await store.load();
    await t.pumpWidget(MonitorApp(store: store));
    await t.runAsync(() async {
      for (final e in find.byType(Image).evaluate()) {
        await precacheImage((e.widget as Image).image, e);
      }
    });
    await t.pump(const Duration(milliseconds: 300));
    if (tab > 0) {
      await t.tap(find.byType(NavigationDestination).at(tab));
      await t.pump();
      await t.pump(const Duration(milliseconds: 600));
    }
  }

  Future<void> close(WidgetTester t) async {
    await t.pumpWidget(const SizedBox());
    store.dispose();
  }

  Future<void> shot(WidgetTester t, String name) async {
    expect(t.takeException(), null, reason: name);
    if (autoUpdateGoldenFiles) await expectLater(find.byType(MaterialApp), matchesGoldenFile('screens/$name.png'));
  }

  final states = <String, Map<String, dynamic>>{
    'live': statusOf(),
    'risk': statusOf(fps: 41, kbps: 6800, alerts: [{'kind': 'fps', 'level': 'warning', 'since': DateTime.now().millisecondsSinceEpoch - 400000}]),
    'down': statusOf(live: false, flowing: false, fps: null, kbps: null, camera: false, viewers: null, restarts: 7),
    'stopped': statusOf(live: false, want: false, flowing: false, fps: null, kbps: null, viewers: null),
  };
  for (final s in states.entries) {
    for (final dark in [false, true]) {
      testWidgets('home ${s.key} ${dark ? 'dark' : 'light'}', (t) async {
        await open(t, dark: dark, status: s.value);
        expect(find.text({'live': 'شغّال', 'risk': 'خطر', 'down': 'متوقف', 'stopped': 'متوقف'}[s.key]!), findsOneWidget);
        await shot(t, 'home_${s.key}_${dark ? 'dark' : 'light'}');
        await close(t);
      });
    }
  }
  for (final (i, name) in ['home', 'performance', 'events', 'control', 'settings'].indexed.skip(1)) {
    for (final dark in [false, true]) {
      testWidgets('$name ${dark ? 'dark' : 'light'}', (t) async {
        await open(t, dark: dark, tab: i);
        await shot(t, '${name}_${dark ? 'dark' : 'light'}');
        await close(t);
      });
    }
  }
  for (final i in [0, 1, 2, 3, 4]) {
    testWidgets('tab $i fits a small phone with large text', (t) async {
      await open(t, tab: i, size: const Size(320, 640), text: 1.6, status: states['risk']);
      await t.drag(find.byType(Scrollable).first, const Offset(0, -400));
      await t.pump();
      await shot(t, 'small_$i');
      await close(t);
    });
  }
  testWidgets('login', (t) async {
    await open(t, signedIn: false);
    expect(find.text('live.accelerator.brightgaza.com'), findsOneWidget);
    await shot(t, 'login_light');
    api.fail = ApiException('بيانات الدخول غير صحيحة');
    await t.enterText(find.byType(TextField).at(2), 'whatever-it-is');
    await t.tap(find.text('دخول'));
    await t.pump();
    await t.pump();
    expect(find.text('بيانات الدخول غير صحيحة'), findsOneWidget);
    api.fail = null;
    await t.tap(find.text('دخول'));
    await t.pump(const Duration(milliseconds: 100));
    await t.pump(const Duration(milliseconds: 500));
    expect(find.text('شغّال'), findsOneWidget);
    await close(t);
  });
  testWidgets('stop needs a yes', (t) async {
    await open(t, tab: 3);
    await t.tap(find.text('إيقاف البث'));
    await t.pumpAndSettle();
    await shot(t, 'confirm_stop');
    await t.tap(find.text('إلغاء'));
    await t.pumpAndSettle();
    expect(api.calls.contains('stop'), false);
    await t.tap(find.text('إيقاف البث'));
    await t.pumpAndSettle();
    await t.tap(find.text('أوقف البث'));
    await t.pumpAndSettle();
    expect(api.calls.where((c) => c == 'stop').length, 1);
    expect(find.text('تشغيل البث'), findsOneWidget);
    await close(t);
  });
  testWidgets('no connection: old numbers are marked, control is locked', (t) async {
    await open(t, tab: 3);
    api.fail = ApiException('لا يمكن الوصول إلى السيرفر');
    await store.refresh();
    await t.pump();
    await t.tap(find.text('إيقاف البث'));
    await t.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    await t.tap(find.byType(NavigationDestination).at(0));
    await t.pump(const Duration(milliseconds: 500));
    expect(find.textContaining('الأرقام من'), findsOneWidget);
    await shot(t, 'offline');
    await close(t);
  });
  testWidgets('a server from before the watchdog, and one without Firebase', (t) async {
    await open(t, tab: 2, oldServer: true);
    expect(find.text('السيرفر يحتاج تحديثاً'), findsOneWidget);
    await t.tap(find.text('كل الأحداث'));
    await t.pump();
    expect(find.text('عاد الإرسال إلى المنصة'), findsOneWidget);
    await close(t);
    await open(t, tab: 4, push: pushOf(ready: false, on: false));
    expect(find.textContaining('تنتظر إعداد Firebase'), findsOneWidget);
    expect(t.widget<SwitchListTile>(find.byType(SwitchListTile).first).onChanged, null);
    await shot(t, 'settings_no_firebase');
    await close(t);
  });
  testWidgets('notifications from the outside monitor', (t) async {
    for (final dark in [false, true]) {
      await open(t, tab: 4, oldServer: true, builtIn: true, dark: dark);
      expect(find.textContaining('يحتاج تحديثاً'), findsNothing);
      await t.tap(find.byType(SwitchListTile).first);
      await t.pump();
      await t.pump(const Duration(milliseconds: 500));
      expect(store.outside, true);
      expect(find.text('تصل حتى والتطبيق مغلق'), findsOneWidget);
      await shot(t, 'settings_outside_${dark ? 'dark' : 'light'}');
      await close(t);
    }
  });
  testWidgets('limits', (t) async {
    await open(t, tab: 4);
    await t.scrollUntilVisible(find.text('حدود التنبيه'), 200, scrollable: find.byType(Scrollable).first);
    await t.ensureVisible(find.text('حدود التنبيه'));
    await t.pump();
    await t.tap(find.text('حدود التنبيه'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('أكثر: توقف البث'));
    await t.pumpAndSettle();
    expect(find.text('نبّهني بعد دقيقتين بلا صورة'), findsOneWidget);
    expect(find.text('حفظ لكل الأجهزة'), findsOneWidget);
    await shot(t, 'limits');
    await close(t);
  });
  testWidgets('a tapped notification opens the alerts', (t) async {
    await open(t);
    store.push.onOpen!();
    await t.pump();
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text('البث متوقف'), findsOneWidget);
    await close(t);
  });
  tearDownAll(() => stdout.write(''));
}
