import 'package:material_ui/material_ui.dart';

import '../models.dart';
import '../theme.dart';
import 'common.dart';

class ControlPage extends StatefulWidget {
  const ControlPage({super.key});
  @override
  State<ControlPage> createState() => _ControlPageState();
}

class _ControlPageState extends State<ControlPage> {
  bool _busy = false;

  Future<void> _set(bool on, StreamStatus s) async {
    final store = StoreScope.read(context), watching = s.viewers ?? 0;
    final ok = on
        ? await confirm(context, title: 'تشغيل البث؟', body: 'يبدأ الإرسال إلى قناة يوتيوب الآن، ويراه الجمهور.', action: 'شغّل البث')
        : await confirm(context,
            title: 'إيقاف البث؟',
            body: 'يتوقف البث فوراً عند كل المشاهدين${watching > 0 ? ' (يشاهده الآن $watching)' : ''}، ويبقى متوقفاً حتى تشغّله من هنا أو من اللوحة.',
            action: 'أوقف البث',
            danger: true);
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    await attempt(context, () => store.setLive(on), done: on ? 'طُلب تشغيل البث. تصل الصورة خلال ثوانٍ' : 'أُوقف البث');
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context), s = store.status, skin = context.skin;
    if (s == null) return PageList(onRefresh: store.refresh, children: [store.error == null ? const Loading() : Notice(store.error!, color: skin.bad, action: 'إعادة', onAction: store.refresh)]);
    final now = DateTime.now(), h = s.health(now), locked = _busy || store.error != null;
    return PageList(onRefresh: store.refresh, children: [
      if (store.error != null) Notice('${store.error}. لا يمكن التحكم الآن.', color: skin.bad, icon: Icons.cloud_off_rounded, action: 'إعادة', onAction: store.refresh),
      Panel(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Icon(Icons.circle, size: 14, color: skin.health(h)),
            const SizedBox(width: 10),
            Expanded(child: Text(s.want ? 'البث مطلوب' : 'البث موقوف', style: context.text.titleLarge)),
          ]),
          const SizedBox(height: 4),
          Text(s.want ? 'السيرفر يبقيه شغّالاً، ويعيده وحده إن انقطع.' : 'لن يُرسل شيء إلى يوتيوب حتى تشغّله.', style: context.text.bodyMedium?.copyWith(color: skin.muted)),
          const SizedBox(height: 20),
          if (s.want)
            FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: const Color(0xFFC92433), foregroundColor: Colors.white), onPressed: locked ? null : () => _set(false, s), icon: const Icon(Icons.stop_rounded), label: Text(_busy ? 'لحظة…' : 'إيقاف البث'))
          else
            FilledButton.icon(onPressed: locked || !s.hasKey ? null : () => _set(true, s), icon: const Icon(Icons.play_arrow_rounded), label: Text(_busy ? 'لحظة…' : 'تشغيل البث')),
          if (!s.hasKey) Padding(padding: const EdgeInsets.only(top: 12), child: Text('لم يُضبط مفتاح البث بعد. ضعه من لوحة التحكم على المتصفح.', style: context.text.bodySmall)),
        ]),
      ),
      Panel(
        padding: EdgeInsets.zero,
        child: ExpansionTile(
          shape: const Border(),
          title: Text('سجل المرمّز', style: context.text.titleSmall),
          subtitle: Text('آخر ما كتبه البرنامج الذي يرسل إلى يوتيوب', style: context.text.bodySmall),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          children: [
            Directionality(
                textDirection: TextDirection.ltr,
                child: Align(
                    alignment: Alignment.centerLeft,
                    child: SelectableText(s.log.isEmpty ? '—' : s.log.map((l) => l.trim()).join('\n'), style: context.text.bodySmall?.copyWith(fontFamily: 'monospace', fontSize: 11.5, height: 1.6)))),
          ],
        ),
      ),
    ]);
  }
}
