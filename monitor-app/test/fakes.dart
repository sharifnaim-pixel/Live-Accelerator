import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:monitor/api.dart';
import 'package:monitor/models.dart';
import 'package:monitor/push.dart';
import 'package:monitor/store.dart';

class MemoryVault implements Vault {
  final data = <String, String>{};
  @override
  Future<String?> read(String key) async => data[key];
  @override
  Future<void> write(String key, String? value) async => value == null ? data.remove(key) : data[key] = value;
}

class FakePush extends PushDevice {
  bool on = false;
  String next = 'T' * 60;
  bool offline = false;
  final followed = <String, bool>{};
  @override
  String get platform => 'android';
  @override
  Future<void> resume() async {}
  @override
  Future<String> enable(PushInfo info) async {
    on = true;
    return next;
  }

  @override
  Future<String?> token() async => on ? next : null;
  @override
  Future<void> disable(String topic) async => on = false;
  @override
  Future<bool> follow(String topic, bool on) async {
    if (offline) return false;
    followed[topic] = on;
    return true;
  }
}

/// Answers from memory; every page can be put in any state.
class FakeApi extends Api {
  FakeApi({this.statusJson, this.pushJson, this.metricsJson, this.alertsJson}) : super(Uri.parse('https://live.example.com'), sid: 'x');
  Map<String, dynamic>? statusJson, pushJson, metricsJson, alertsJson;
  ApiException? fail;
  final calls = <String>[];
  T _give<T>(String name, T Function() f) {
    calls.add(name);
    if (fail != null) throw fail!;
    return f();
  }

  @override
  Future<String> login(String user, String password) async => _give('login', () {
        sid = 'new';
        return user;
      });
  @override
  Future<void> logout() async => _give('logout', () {});
  @override
  Future<StreamStatus> status() async => _give('status', () => StreamStatus(statusJson!));
  @override
  Future<StreamStatus> start() async => _give('start', () => StreamStatus(statusJson = {...statusJson!, 'want': true}));
  @override
  Future<StreamStatus> stop() async => _give('stop', () => StreamStatus(statusJson = {...statusJson!, 'want': false, 'live': false}));
  @override
  Future<Metrics> metrics(String range) async => _give('metrics $range', () => Metrics(metricsJson ?? {'range': range, 'points': <Object>[], 'events': <Object>[]}));
  @override
  Future<Alerts> alerts() async => _give('alerts', () => alertsJson == null ? throw ApiException('x', status: 404) : Alerts(alertsJson!));
  @override
  Future<Phone> registerPhone({required String token, required String name, required String platform, Map<String, bool>? prefs, String? replaces}) async => Phone({'id': 'me', 'name': name});
  @override
  Future<PushInfo> push() async => _give('push', () => pushJson == null ? throw ApiException('x', status: 404) : PushInfo(pushJson!));
}

Map<String, dynamic> statusOf({bool live = true, bool want = true, double? fps = 60, double? kbps = 12000, bool flowing = true, bool camera = true, int upSeconds = 273600, int? viewers = 48, List<Object> alerts = const [], int restarts = 0, bool hasKey = true}) {
  final now = DateTime.now().millisecondsSinceEpoch;
  return {
    'live': live, 'want': want, 'hasKey': hasKey, 'bitrate': 12000, 'since': live ? now - upSeconds * 1000 : null, 'restarts': restarts,
    'quality': {'height': 1080, 'fps': 60, 'bitrateDefault': 12000},
    'stats': live ? {'fps': 60, 'bitrate': '12000.1kbits/s', 'speed': '1x'} : null,
    'now': {'fps': fps, 'kbps': kbps, 'flowing': flowing},
    'camera': {'ready': camera, 'since': camera ? now - 9000000 : null},
    'youtube': {'viewers': viewers, 'likes': viewers == null ? null : 312, 'liveVideo': 'abcdefghijk', 'error': null},
    'alerts': alerts, 'log': ['frame=16416000 fps= 60 q=23.0 size=410400000kB time=76:00:00.00 bitrate=12000.1kbits/s speed=1x'],
  };
}

/// Real letters in the pictures instead of the test font's boxes.
Future<void> loadFonts() async {
  TestWidgetsFlutterBinding.ensureInitialized();
  Future<void> load(String family, String path) async {
    final b = File(path).readAsBytesSync();
    await (FontLoader(family)..addFont(Future.value(ByteData.sublistView(b)))).load();
  }

  await load('ReadexPro', 'fonts/ReadexPro.ttf');
  final manifest = jsonDecode(await rootBundle.loadString('FontManifest.json')) as List;
  for (final f in manifest.cast<Map<String, dynamic>>()) {
    if (!'${f['family']}'.contains('Icons')) continue;
    final l = FontLoader('${f['family']}');
    for (final a in (f['fonts'] as List).cast<Map<String, dynamic>>()) {
      l.addFont(rootBundle.load('${a['asset']}'));
    }
    await l.load();
  }
}
