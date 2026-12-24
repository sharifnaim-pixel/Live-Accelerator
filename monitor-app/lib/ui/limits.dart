import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import 'common.dart';

/// The watchdog's limits. They live on the server and apply to every phone.
class LimitsPage extends StatefulWidget {
  const LimitsPage({super.key});
  @override
  State<LimitsPage> createState() => _LimitsPageState();
}

class _LimitsPageState extends State<LimitsPage> {
  // key: title, sentence with the chosen value, the choices offered
  static final _rows = <String, (String, String Function(int), List<int>)>{
    'downAfter': ('توقف البث', (v) => 'نبّهني بعد ${_sec(v)} بلا صورة', [30, 60, 120, 300, 600]),
    'cameraAfter': ('انقطاع الكاميرا', (v) => 'نبّهني بعد ${_sec(v)} بلا كاميرا', [30, 60, 120, 300, 900, 1800]),
    'fpsPct': ('حد الإطارات', (v) => 'ضعيف إذا نزل تحت $v% من الهدف', [50, 60, 70, 80, 90]),
    'kbpsPct': ('حد معدل البت', (v) => 'ضعيف إذا نزل تحت $v% من الهدف', [40, 50, 60, 70, 80]),
    'lowAfter': ('مدة ضعف الجودة', (v) => 'نبّهني بعد ${_sec(v)} من الضعف المتواصل', [60, 120, 300, 600]),
    'restartMax': ('إعادة التشغيل المتكررة', (v) => 'نبّهني عند $v مرات خلال نصف ساعة', [3, 5, 10, 20]),
    'cooldown': ('الهدوء بين تنبيهين', (v) => v == 0 ? 'نبّهني كل مرة، حتى لو تكررت بسرعة' : 'لا تكرر نفس النوع قبل ${_sec(v * 60)}', [0, 5, 10, 30, 60]),
  };
  static String _sec(int s) => s < 60 ? '$s ثانية' : switch (s ~/ 60) { 1 => 'دقيقة', 2 => 'دقيقتين', 60 => 'ساعة', final m when m <= 10 => '$m دقائق', final m => '$m دقيقة' };

  Map<String, Limit>? _limits;
  final _changed = <String, int>{};
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final a = await StoreScope.read(context).call((a) => a.alerts());
      if (mounted) {
        setState(() {
          _limits = a.limits;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.missing ? 'السيرفر يحتاج تحديثاً حتى يدعم التنبيهات' : e.message);
    }
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final store = StoreScope.read(context), nav = Navigator.of(context);
    final ok = await attempt(context, () => store.call((a) => a.setLimits(_changed)), done: 'حُفظت الحدود');
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) nav.pop();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('حدود التنبيه')),
        body: SafeArea(
          child: PageList(children: [
            if (_error != null) Notice(_error!, color: context.skin.bad, action: 'إعادة', onAction: _load) else if (_limits == null) const Loading(),
            if (_limits != null)
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(children: [
                  for (final r in _rows.entries)
                    if (_limits![r.key] case final Limit l) _row(r.key, r.value, _changed[r.key] ?? l.value),
                ]),
              ),
          ]),
        ),
        bottomNavigationBar: _changed.isEmpty ? null : SafeArea(minimum: const EdgeInsets.all(16), child: FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'لحظة…' : 'حفظ لكل الأجهزة'))),
      );

  Widget _row(String key, (String, String Function(int), List<int>) r, int value) {
    // a value set elsewhere stays among the choices
    final choices = {...r.$3, value}.toList()..sort();
    final i = choices.indexOf(value);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(r.$1, style: context.text.titleSmall), Text(r.$2(value), style: context.text.bodySmall)])),
        IconButton(tooltip: 'أقل: ${r.$1}', onPressed: i > 0 ? () => setState(() => _changed[key] = choices[i - 1]) : null, icon: const Icon(Icons.remove_circle_outline_rounded)),
        IconButton(tooltip: 'أكثر: ${r.$1}', onPressed: i < choices.length - 1 ? () => setState(() => _changed[key] = choices[i + 1]) : null, icon: const Icon(Icons.add_circle_outline_rounded)),
      ]),
    );
  }
}
