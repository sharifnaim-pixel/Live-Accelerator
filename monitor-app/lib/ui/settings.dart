import 'package:material_ui/material_ui.dart';

import '../format.dart';
import '../store.dart';
import '../theme.dart';
import 'common.dart';
import 'limits.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});
  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  bool _busy = false;

  Future<void> _do(Future<void> Function() f, {String? done}) async {
    if (_busy) return;
    setState(() => _busy = true);
    await attempt(context, f, done: done);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    return PageList(onRefresh: store.loadPush, children: [
      const _Title('الإشعارات'),
      ..._push(store),
      const _Title('المظهر'),
      SegmentedButton<ThemeMode>(
          showSelectedIcon: false,
          segments: const [ButtonSegment(value: ThemeMode.system, label: Text('حسب الهاتف')), ButtonSegment(value: ThemeMode.light, label: Text('فاتح')), ButtonSegment(value: ThemeMode.dark, label: Text('داكن'))],
          selected: {store.theme},
          onSelectionChanged: (s) => store.setTheme(s.first)),
      const _Title('الحساب'),
      Panel(
        padding: EdgeInsets.zero,
        child: Column(children: [
          ListTile(leading: const Icon(Icons.person_outline_rounded), title: Text(store.user, style: context.text.bodyMedium), subtitle: Ltr(Uri.tryParse(store.server)?.authority ?? store.server, style: context.text.bodySmall, align: TextAlign.right)),
          const Divider(),
          ListTile(
              leading: Icon(Icons.logout_rounded, color: context.skin.bad),
              title: Text('تسجيل الخروج', style: context.text.bodyMedium?.copyWith(color: context.skin.bad)),
              onTap: () async {
                if (await confirm(context, title: 'تسجيل الخروج؟', body: 'تتوقف إشعارات البث على هذا الهاتف أيضاً.', action: 'خروج')) await store.signOut();
              }),
        ]),
      ),
      Text('بث طاقات، الإصدار 1.1.0', style: context.text.bodySmall, textAlign: TextAlign.center),
    ]);
  }

  /// The server does not send notifications; a monitor on another machine does.
  Widget _outside(Store store) => Panel(
        padding: EdgeInsets.zero,
        child: Column(children: [
          SwitchListTile(
              value: store.outside,
              onChanged: _busy ? null : (on) => _do(on ? store.enableOutside : store.disableOutside, done: on ? 'الإشعارات مفعّلة على هذا الهاتف' : 'توقفت إشعارات هذا الهاتف'),
              title: Text('إشعارات هذا الهاتف', style: context.text.titleSmall),
              subtitle: Text(store.outside ? 'تصل حتى والتطبيق مغلق' : 'غير مفعّلة', style: context.text.bodySmall)),
          const Divider(),
          ListTile(
              leading: const Icon(Icons.radar_rounded),
              title: Text('مراقبة خارجية كل دقيقة', style: context.text.bodyMedium),
              subtitle: Text('يصلك إشعار إن توقف البث أو أُوقف، أو ضعفت جودته، أو لم يرد السيرفر، وإشعار حين يرجع. انقطاع الكاميرا وحده لا يظهر من الخارج، وتراه في الرئيسية.', style: context.text.bodySmall)),
        ]),
      );

  List<Widget> _push(Store store) {
    final info = store.pushInfo, me = store.phone, skin = context.skin;
    if (store.outside || store.canOutside) return [_outside(store)];
    if (store.pushMissing) return const [Notice('السيرفر يحتاج تحديثاً حتى يرسل إشعارات. اطلب من المسؤول التقني تحديثه.', icon: Icons.system_update_alt_rounded)];
    if (info == null) return [store.pushError == null ? const Loading() : Notice(store.pushError!, color: skin.bad, action: 'إعادة', onAction: store.loadPush)];
    final others = info.phones.where((p) => p.id != store.phoneId).toList();
    return [
      if (!info.ready) Notice('الإشعارات تنتظر إعداد Firebase على السيرفر: ${info.problem}. الخطوات في docs/MONITOR.md.', icon: Icons.build_outlined, color: skin.warn),
      Panel(
        padding: EdgeInsets.zero,
        child: Column(children: [
          SwitchListTile(
              value: me != null,
              onChanged: _busy || (!info.ready && me == null) ? null : (on) => _do(on ? store.enablePush : store.disablePush, done: on ? 'الإشعارات مفعّلة على هذا الهاتف' : 'توقفت إشعارات هذا الهاتف'),
              title: Text('إشعارات هذا الهاتف', style: context.text.titleSmall),
              subtitle: Text(me != null ? 'تصل حتى والتطبيق مغلق' : 'غير مفعّلة', style: context.text.bodySmall)),
          if (me != null) ...[
            const Divider(),
            for (final g in kGroups.entries)
              SwitchListTile(
                  dense: true,
                  value: me.prefs[g.key] ?? true,
                  onChanged: _busy ? null : (on) => _do(() => store.setGroup(g.key, on)),
                  title: Text(g.value.$1, style: context.text.bodyMedium),
                  subtitle: Text(g.value.$2, style: context.text.bodySmall)),
            const Divider(),
            ListTile(
                enabled: !_busy && info.ready,
                leading: const Icon(Icons.notifications_active_outlined),
                title: Text('إرسال إشعار تجريبي', style: context.text.bodyMedium),
                onTap: () => _do(() => store.call((a) => a.testPush(me.id)), done: 'أُرسل. يصل خلال ثوانٍ')),
          ],
        ]),
      ),
      Panel(
          padding: EdgeInsets.zero,
          child: ListTile(
              leading: const Icon(Icons.tune_rounded),
              title: Text('حدود التنبيه', style: context.text.bodyMedium),
              subtitle: Text('متى يُعتبر البث متوقفاً أو ضعيفاً، لكل الأجهزة', style: context.text.bodySmall),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const LimitsPage())))),
      if (others.isNotEmpty)
        Panel(
          padding: EdgeInsets.zero,
          child: ExpansionTile(shape: const Border(), title: Text('هواتف أخرى تستقبل الإشعارات (${others.length})', style: context.text.titleSmall), children: [
            for (final p in others)
              ListTile(
                  leading: Icon(p.ios ? Icons.phone_iphone_rounded : Icons.phone_android_rounded),
                  title: Text(p.name, style: context.text.bodyMedium),
                  subtitle: Text(p.lastError != null ? 'آخر إرسال فشل' : p.added == null ? '' : 'منذ ${shortDate(p.added!)}', style: context.text.bodySmall),
                  trailing: IconButton(
                      tooltip: 'حذف ${p.name}',
                      icon: const Icon(Icons.delete_outline_rounded),
                      onPressed: () async {
                        if (await confirm(context, title: 'حذف هذا الهاتف؟', body: 'لن تصل إشعارات البث إلى «${p.name}» بعد الآن.', action: 'حذف', danger: true)) await _do(() => store.removePhone(p.id), done: 'حُذف الهاتف');
                      })),
          ]),
        ),
    ];
  }
}

class _Title extends StatelessWidget {
  const _Title(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(4, 10, 4, 0), child: Semantics(header: true, child: Text(text, style: context.text.titleMedium)));
}
