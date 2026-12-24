/// What the server says, parsed once here. Every field is optional on the wire: an older server (without the
/// watchdog) still works, it only shows less.
library;

double? _d(Object? v) => v is num ? v.toDouble() : null;
int? _i(Object? v) => v is num ? v.round() : null;
DateTime? _t(Object? ms) => ms is num ? DateTime.fromMillisecondsSinceEpoch(ms.round()) : null;
Map<String, dynamic> _m(Object? v) => v is Map ? v.cast<String, dynamic>() : const {};
List<Map<String, dynamic>> _l(Object? v) => v is List ? [for (final e in v) if (e is Map) e.cast<String, dynamic>()] : const [];

enum Health { live, risk, starting, down, stopped }

class ActiveAlert {
  ActiveAlert(Map<String, dynamic> j) : kind = '${j['kind']}', critical = j['level'] == 'critical', since = _t(j['since']);
  final String kind;
  final bool critical;
  final DateTime? since;

  String get label => switch (kind) {
        'stream' => 'البث متوقف',
        'stopped' => 'البث موقوف يدوياً',
        'camera' => 'كاميرا القاعة مقطوعة',
        'fps' => 'معدل الإطارات منخفض',
        'kbps' => 'معدل البت منخفض',
        'restarts' => 'إعادة تشغيل متكررة',
        _ => 'تنبيه',
      };
}

class StreamStatus {
  StreamStatus(Map<String, dynamic> j)
      : live = j['live'] == true,
        want = j['want'] == true,
        hasKey = j['hasKey'] == true,
        since = _t(j['since']),
        restarts = _i(j['restarts']) ?? 0,
        targetFps = _d(_m(j['quality'])['fps']) ?? 60,
        height = _i(_m(j['quality'])['height']),
        targetKbps = _d(j['bitrate']) ?? _d(_m(j['quality'])['bitrateDefault']) ?? 12000,
        hasNow = j['now'] is Map,
        fps = j['now'] is Map ? _d(_m(j['now'])['fps']) : _d(_m(j['stats'])['fps']),
        kbps = j['now'] is Map ? _d(_m(j['now'])['kbps']) : kbpsOf(_m(j['stats'])['bitrate']),
        flowing = j['now'] is Map ? _m(j['now'])['flowing'] == true : j['live'] == true && j['stats'] is Map,
        speed = _m(j['stats'])['speed'] as String?,
        camera = _m(j['camera'])['ready'] == true,
        cameraSince = _t(_m(j['camera'])['since']),
        viewers = _i(_m(j['youtube'])['viewers']),
        likes = _i(_m(j['youtube'])['likes']),
        video = _m(j['youtube'])['liveVideo'] as String?,
        youtubeNote = _m(j['youtube'])['error'] as String?,
        alerts = [for (final a in _l(j['alerts'])) ActiveAlert(a)],
        log = [if (j['log'] is List) for (final s in j['log'] as List) '$s'];

  final bool live, want, hasKey, flowing, camera, hasNow;
  final DateTime? since, cameraSince;
  final int restarts;
  final int? height, viewers, likes;
  final double targetFps, targetKbps;
  final double? fps, kbps;
  final String? speed, video, youtubeNote;
  final List<ActiveAlert> alerts;
  final List<String> log;

  /// ffmpeg's text: "12000.1kbits/s", "11.9Mbits/s"
  static double? kbpsOf(Object? s) {
    final m = RegExp(r'([\d.]+)\s*([kKmM])?bits').firstMatch('$s');
    if (m == null) return null;
    final v = double.tryParse(m[1]!);
    return v == null ? null : (m[2]?.toLowerCase() == 'm' ? v * 1000 : v);
  }

  bool get lowFps => fps != null && fps! < targetFps * .8;
  bool get lowKbps => kbps != null && kbps! < targetKbps * .6;

  Health health(DateTime now) {
    if (!want) return Health.stopped;
    final young = since != null && now.difference(since!).inSeconds < 30;
    if (!flowing) return live && young ? Health.starting : Health.down;
    if (lowFps || lowKbps || alerts.any((a) => a.kind != 'camera')) return Health.risk;
    return Health.live;
  }

  /// One sentence under the big word.
  String reason(DateTime now) => switch (health(now)) {
        Health.live => camera ? 'الصورة تصل إلى يوتيوب بشكل طبيعي' : 'الصورة تصل إلى يوتيوب، والكاميرا غير متصلة',
        Health.starting => 'البث يبدأ الآن، انتظر ثوانٍ',
        Health.stopped => hasKey ? 'البث موقوف من لوحة التحكم' : 'لم يُضبط مفتاح البث على السيرفر بعد',
        Health.down => live ? 'المرمّز يعمل لكن الصورة لا تخرج' : 'المرمّز متوقف، والسيرفر يحاول إعادته',
        Health.risk => lowFps
            ? 'الإطارات أقل من المطلوب، والصورة قد تتقطع'
            : lowKbps
                ? 'معدل البت أقل من المطلوب'
                : alerts.firstWhere((a) => a.kind != 'camera').label,
      };
}

class MetricPoint {
  MetricPoint(Map<String, dynamic> j)
      : t = _t(j['t']) ?? DateTime(2000),
        live = _d(j['live']) ?? 0,
        cam = _d(j['cam']) ?? 0,
        fps = _d(j['fps']) ?? 0,
        kbps = _d(j['kbps']) ?? 0,
        viewers = _d(j['viewers']);
  final DateTime t;
  final double live, cam, fps, kbps;
  final double? viewers;
}

class StreamEvent {
  StreamEvent(Map<String, dynamic> j) : t = _t(j['t']) ?? DateTime(2000), kind = '${j['kind']}', text = '${j['text']}';
  final DateTime t;
  final String kind, text;
}

class Metrics {
  Metrics(Map<String, dynamic> j)
      : range = '${j['range']}',
        from = _t(j['from']) ?? DateTime.now(),
        to = _t(j['to']) ?? DateTime.now(),
        step = Duration(milliseconds: _i(j['step']) ?? 60000),
        points = [for (final p in _l(j['points'])) MetricPoint(p)],
        events = [for (final e in _l(j['events'])) StreamEvent(e)],
        targetFps = _d(_m(j['target'])['fps']) ?? 60,
        targetKbps = _d(_m(j['target'])['kbps']) ?? 12000,
        uptime = _i(_m(j['totals'])['uptime']),
        cameraShare = _i(_m(j['totals'])['camera']),
        peakViewers = _i(_m(j['totals'])['peakViewers']),
        avgKbps = _d(_m(j['totals'])['avgKbps']),
        avgFps = _d(_m(j['totals'])['avgFps']),
        drops = _i(_m(j['totals'])['drops']);
  final String range;
  final DateTime from, to;
  final Duration step;
  final List<MetricPoint> points;
  final List<StreamEvent> events;
  final double targetFps, targetKbps;
  final double? avgKbps, avgFps;
  final int? uptime, cameraShare, peakViewers, drops;
}

class AlertRecord {
  AlertRecord(Map<String, dynamic> j)
      : t = _t(j['t']) ?? DateTime(2000), kind = '${j['kind']}', over = j['phase'] == 'down', title = '${j['title']}', body = '${j['body']}';
  final DateTime t;
  final String kind, title, body;
  final bool over;

  /// The push titles start with an emoji; the list has its own icons.
  String get plainTitle => title.replaceFirst(RegExp(r'^[^\u0600-\u06FF]+'), '');
}

class Limit {
  const Limit(this.value, this.min, this.max);
  final int value, min, max;
}

class Alerts {
  Alerts(Map<String, dynamic> j)
      : history = [for (final a in _l(j['history'])) AlertRecord(a)],
        limits = {
          for (final e in _m(j['limits']).entries)
            e.key: Limit(_i(_m(j['config'])[e.key]) ?? _i(_m(e.value)['default']) ?? 0, _i(_m(e.value)['min']) ?? 0, _i(_m(e.value)['max']) ?? 100),
        };
  final List<AlertRecord> history;
  final Map<String, Limit> limits;
}

class Phone {
  Phone(Map<String, dynamic> j)
      : id = '${j['id']}', name = '${j['name']}', ios = j['platform'] == 'ios', added = DateTime.tryParse('${j['added']}')?.toLocal(),
        lastError = j['lastError'] as String?, prefs = {for (final e in _m(j['prefs']).entries) e.key: e.value != false};
  final String id, name;
  final bool ios;
  final DateTime? added;
  final String? lastError;
  final Map<String, bool> prefs;
}

class PushInfo {
  PushInfo(Map<String, dynamic> j)
      : ready = j['ready'] == true, problem = j['problem'] as String?, topic = '${j['topic'] ?? 'taqat_server'}',
        android = _client(_m(j['client'])['android']), ios = _client(_m(j['client'])['ios']),
        phones = [for (final d in _l(j['devices'])) Phone(d)];

  /// The outside monitor alone, with the Firebase project inside this APK.
  PushInfo.outside(this.android) : ready = true, problem = null, topic = 'taqat_server', ios = null, phones = const [];
  final bool ready;
  final String? problem;
  final String topic;
  final Map<String, String>? android, ios;
  final List<Phone> phones;

  static Map<String, String>? _client(Object? v) => v is Map ? {for (final e in v.entries) '${e.key}': '${e.value}'} : null;
}
