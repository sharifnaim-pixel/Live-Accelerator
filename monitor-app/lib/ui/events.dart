import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../theme.dart';
import 'common.dart';

typedef _Row = ({DateTime t, String title, String? body, IconData icon, Color color});

class EventsPage extends StatefulWidget {
  const EventsPage({super.key});
  @override
  State<EventsPage> createState() => _EventsPageState();
}

class _EventsPageState extends State<EventsPage> {
  bool _alerts = true, _missing = false;
  Alerts? _a;
  List<StreamEvent>? _e;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final store = StoreScope.read(context);
    String? error;
    try {
      final m = await store.call((a) => a.metrics('24h'));
      _e = m.events;
    } catch (e) {
      error = '$e';
    }
    try {
      _a = await store.call((a) => a.alerts());
      _missing = false;
    } on ApiException catch (e) {
      e.missing ? _missing = true : error = e.message;
    }
    if (mounted) setState(() => _error = error);
  }

  _Row _alert(AlertRecord a) {
    final skin = context.skin;
    final icon = a.over ? Icons.check_circle_rounded : switch (a.kind) { 'stream' => Icons.error_rounded, 'stopped' => Icons.stop_circle_rounded, 'camera' => Icons.videocam_off_rounded, 'restarts' => Icons.restart_alt_rounded, _ => Icons.warning_rounded };
    return (t: a.t, title: a.plainTitle, body: a.body, icon: a.kind == 'server' ? Icons.dns_rounded : icon, color: a.kind == 'server' ? skin.warn : a.over ? skin.good : a.kind == 'stream' ? skin.bad : skin.warn);
  }

  _Row _event(StreamEvent e) {
    final skin = context.skin;
    final (icon, color) = switch (e.kind) {
      'live' => (Icons.podcasts_rounded, skin.good),
      'warn' => (Icons.warning_rounded, skin.warn),
      'stop' => (Icons.stop_circle_rounded, skin.bad),
      'camera' => (Icons.videocam_rounded, skin.muted),
      'login' => (Icons.login_rounded, skin.muted),
      'chat' => (Icons.chat_bubble_rounded, skin.muted),
      'device' => (Icons.devices_rounded, skin.muted),
      'members' => (Icons.group_rounded, skin.muted),
      'booking' => (Icons.event_rounded, skin.muted),
      'media' => (Icons.perm_media_rounded, skin.muted),
      _ => (Icons.tune_rounded, skin.muted),
    };
    return (t: e.t, title: e.text, body: null, icon: icon, color: color);
  }

  @override
  Widget build(BuildContext context) {
    final rows = _alerts ? _a?.history.map(_alert).toList() : _e?.map(_event).toList(), now = DateTime.now();
    final days = <String, List<_Row>>{};
    for (final r in rows ?? const <_Row>[]) {
      (days[dayTitle(r.t, now)] ??= []).add(r);
    }
    return PageList(onRefresh: _load, children: [
      SegmentedButton<bool>(
          showSelectedIcon: false,
          segments: const [ButtonSegment(value: true, label: Text('التنبيهات')), ButtonSegment(value: false, label: Text('كل الأحداث'))],
          selected: {_alerts},
          onSelectionChanged: (s) => setState(() => _alerts = s.first)),
      if (_error != null) Notice(_error!, icon: Icons.error_outline_rounded, color: context.skin.bad, action: 'إعادة', onAction: _load),
      if (_alerts && _missing)
        const Empty('السيرفر يحتاج تحديثاً', 'نسخة السيرفر الحالية لا تراقب البث بعد. بعد تحديثها تظهر التنبيهات هنا.', icon: Icons.system_update_alt_rounded)
      else if (rows == null) ...[
        if (_error == null) const Loading()
      ] else if (rows.isEmpty)
        Empty(_alerts ? 'لا تنبيهات' : 'لا أحداث', _alerts ? 'حين يتوقف البث أو تنقطع الكاميرا يظهر التنبيه هنا.' : 'التشغيل والإيقاف والدخول يُسجّل هنا.', icon: _alerts ? Icons.verified_outlined : Icons.history_rounded),
      for (final d in days.entries)
        Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 8), child: Semantics(header: true, child: Text(d.key, style: context.text.titleSmall?.copyWith(color: context.skin.muted)))),
          Panel(
            padding: EdgeInsets.zero,
            child: Column(children: [
              for (final (i, r) in d.value.indexed) ...[
                if (i > 0) const Divider(indent: 52),
                MergeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Padding(padding: const EdgeInsets.only(top: 1), child: Icon(r.icon, size: 22, color: r.color)),
                      const SizedBox(width: 14),
                      Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(r.title, style: r.body == null ? context.text.bodyMedium : context.text.titleSmall),
                        if (r.body != null) Text(r.body!, style: context.text.bodySmall),
                      ])),
                      const SizedBox(width: 12),
                      Text(clock(r.t), style: context.text.bodySmall),
                    ]),
                  ),
                ),
              ],
            ]),
          ),
        ]),
    ]);
  }
}
