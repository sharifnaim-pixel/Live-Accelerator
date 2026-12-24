import 'dart:async';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../format.dart';
import '../models.dart';
import '../store.dart';
import '../theme.dart';
import 'common.dart';

class HomePage extends StatelessWidget {
  const HomePage({super.key, required this.onAlerts, required this.onNotifications});
  final VoidCallback onAlerts, onNotifications;

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context), s = store.status, skin = context.skin;
    if (s == null) {
      return PageList(onRefresh: store.refresh, children: [
        if (store.error == null) const Loading() else ...[
          const Empty('لا اتصال بالسيرفر', 'لا نعرف حالة البث الآن.', icon: Icons.cloud_off_rounded),
          Notice(store.error!, color: skin.bad, icon: Icons.error_outline_rounded, action: 'إعادة', onAction: store.refresh),
        ],
      ]);
    }
    final others = s.alerts.where((a) => a.kind != 'stream' && a.kind != 'stopped').toList();
    return PageList(onRefresh: store.refresh, children: [
      if (store.error != null) Notice('${store.error}. الأرقام من ${ago(store.updated!, DateTime.now())}.', color: skin.bad, icon: Icons.cloud_off_rounded, action: 'إعادة', onAction: store.refresh),
      _Hero(status: s, stale: store.error != null),
      for (final a in others)
        InkWell(borderRadius: BorderRadius.circular(14), onTap: onAlerts, child: Notice('${a.label}${a.since == null ? '' : '، ${ago(a.since!, DateTime.now())}'}', color: skin.warn, icon: Icons.warning_amber_rounded)),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: _Gauge(label: 'الإطارات في الثانية', value: s.flowing ? s.fps : null, target: s.targetFps, show: (v) => v.round().toString(), low: s.lowFps)),
        const SizedBox(width: 12),
        Expanded(child: _Gauge(label: 'معدل البت (Mbps)', value: s.flowing ? s.kbps : null, target: s.targetKbps, show: mbps, low: s.lowKbps)),
      ]),
      Panel(
        padding: EdgeInsets.zero,
        child: Column(children: [
          _Line(
              icon: s.camera ? Icons.videocam_rounded : Icons.videocam_off_rounded, color: s.camera ? skin.good : skin.warn, title: 'كاميرا القاعة',
              value: s.camera ? 'متصلة' : 'غير متصلة', note: s.camera ? (s.cameraSince == null ? null : ago(s.cameraSince!, DateTime.now())) : 'الشاشة على «نعود قريباً»'),
          const Divider(),
          _Line(icon: Icons.visibility_rounded, title: 'المشاهدون الآن', value: s.viewers == null ? '—' : number(s.viewers!), note: s.viewers == null ? (s.youtubeNote ?? 'لا أرقام من يوتيوب الآن') : null),
          const Divider(),
          _Line(icon: Icons.thumb_up_alt_rounded, title: 'الإعجابات', value: s.likes == null ? '—' : number(s.likes!)),
          const Divider(),
          _Line(icon: Icons.restart_alt_rounded, title: 'إعادة التشغيل التلقائية', value: '${s.restarts}', color: s.restarts >= 5 ? skin.warn : null, note: 'منذ آخر تشغيل للبث'),
        ]),
      ),
      const _Preview(),
      if (s.video != null)
        OutlinedButton.icon(
            onPressed: () => attempt(context, () async {
                  if (!await launchUrl(Uri.parse('https://www.youtube.com/watch?v=${Uri.encodeComponent(s.video!)}'), mode: LaunchMode.externalApplication)) throw const FormatException('تعذّر فتح يوتيوب');
                }),
            icon: const Icon(Icons.open_in_new_rounded, size: 20),
            label: const Text('افتح البث على يوتيوب')),
      if (store.pushInfo != null && store.phone == null)
        Notice('إشعارات هذا الهاتف غير مفعّلة. لن يصلك تنبيه إن توقف البث.', icon: Icons.notifications_off_outlined, color: skin.warn, action: 'تفعيل', onAction: onNotifications),
    ]);
  }
}

/// The answer to "is it on air?", readable from across the room.
class _Hero extends StatefulWidget {
  const _Hero({required this.status, required this.stale});
  final StreamStatus status;
  final bool stale;
  @override
  State<_Hero> createState() => _HeroState();
}

class _HeroState extends State<_Hero> {
  late final Timer _tick = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  @override
  void initState() {
    super.initState();
    _tick;
  }

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.status, now = DateTime.now(), h = s.health(now);
    // white text on all of these passes 4.5:1
    final (color, icon, word) = switch (h) {
      Health.live => (const Color(0xFF0F7A40), Icons.podcasts_rounded, 'شغّال'),
      Health.risk => (const Color(0xFFB4500B), Icons.warning_rounded, 'خطر'),
      Health.starting => (const Color(0xFFB4500B), Icons.hourglass_top_rounded, 'يبدأ الآن'),
      Health.down => (const Color(0xFFC01F2E), Icons.error_rounded, 'متوقف'),
      Health.stopped => (const Color(0xFF3B4A6E), Icons.stop_circle_rounded, 'متوقف'),
    };
    final up = s.since == null || h == Health.down || h == Health.stopped ? null : now.difference(s.since!);
    return Semantics(
      container: true,
      liveRegion: true,
      child: Opacity(
        opacity: widget.stale ? .6 : 1,
        child: Container(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 18),
          decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(22)),
          child: DefaultTextStyle.merge(
            style: const TextStyle(color: Colors.white),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                ExcludeSemantics(child: Icon(icon, color: Colors.white, size: 40)),
                const SizedBox(width: 14),
                Expanded(child: Text(word, style: context.text.headlineLarge?.copyWith(color: Colors.white))),
              ]),
              const SizedBox(height: 8),
              Text(s.reason(now), style: context.text.bodyLarge?.copyWith(color: Colors.white)),
              if (up != null) ...[
                const Padding(padding: EdgeInsets.symmetric(vertical: 14), child: Divider(color: Color(0x40FFFFFF))),
                // seconds move without being read out every second
                ExcludeSemantics(
                    child: Row(children: [
                  Text('مدة التشغيل', style: context.text.bodyMedium?.copyWith(color: Colors.white)),
                  const SizedBox(width: 12),
                  Expanded(
                      child: Text(up.inHours < 1 ? '${two(up.inMinutes)}:${two(up.inSeconds % 60)}' : span(up),
                          textAlign: TextAlign.end, style: context.text.titleMedium?.copyWith(color: Colors.white, fontFeatures: const [FontFeature.tabularFigures()]))),
                ])),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}

class _Gauge extends StatelessWidget {
  const _Gauge({required this.label, required this.value, required this.target, required this.show, required this.low});
  final String label;
  final double? value;
  final double target;
  final String Function(double) show;
  final bool low;
  @override
  Widget build(BuildContext context) {
    final skin = context.skin, c = value == null ? skin.idle : low ? skin.warn : skin.good;
    return Panel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: context.text.bodySmall),
        const SizedBox(height: 6),
        Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
          Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: Text(value == null ? '—' : show(value!), style: context.text.headlineLarge))),
          const SizedBox(width: 6),
          Text('من ${show(target)}', style: context.text.bodySmall),
        ]),
        const SizedBox(height: 10),
        ExcludeSemantics(child: ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: value == null ? 0 : (value! / target).clamp(0, 1), minHeight: 6, color: c, backgroundColor: skin.raised))),
        const SizedBox(height: 8),
        Text(value == null ? 'لا قياس الآن' : low ? 'أقل من المطلوب' : 'طبيعي', style: context.text.labelMedium?.copyWith(color: c)),
      ]),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.icon, required this.title, required this.value, this.note, this.color});
  final IconData icon;
  final String title, value;
  final String? note;
  final Color? color;
  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(children: [
            Icon(icon, size: 22, color: color ?? context.skin.muted),
            const SizedBox(width: 14),
            Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: context.text.bodyMedium),
              if (note != null) Text(note!, style: context.text.bodySmall),
            ])),
            const SizedBox(width: 12),
            Text(value, style: context.text.titleMedium?.copyWith(color: color)),
          ]),
        ),
      );
}

/// A picture of the screen, only when asked: the server has to take one each time.
class _Preview extends StatefulWidget {
  const _Preview();
  @override
  State<_Preview> createState() => _PreviewState();
}

class _PreviewState extends State<_Preview> {
  Uint8List? _image;
  DateTime? _at;
  bool _busy = false;

  Future<void> _load() async {
    setState(() => _busy = true);
    final Store store = StoreScope.read(context);
    await attempt(context, () async {
      final b = await store.call((a) => a.preview());
      if (mounted) {
        setState(() {
          _image = b;
          _at = DateTime.now();
        });
      }
    });
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => Panel(
        padding: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (_image != null) AspectRatio(aspectRatio: 16 / 9, child: Image.memory(_image!, fit: BoxFit.cover, gaplessPlayback: true, semanticLabel: 'لقطة من شاشة البث')),
          ListTile(
            leading: Icon(Icons.image_outlined, color: context.skin.muted),
            title: Text('شاشة البث الآن', style: context.text.bodyMedium),
            subtitle: Text(_at == null ? 'لقطة كما يراها المشاهدون' : 'التُقطت الساعة ${clock(_at!)}', style: context.text.bodySmall),
            trailing: _busy ? const SizedBox.square(dimension: 24, child: CircularProgressIndicator(strokeWidth: 2.5)) : TextButton(onPressed: _load, child: Text(_image == null ? 'عرض' : 'تحديث')),
          ),
        ]),
      );
}
