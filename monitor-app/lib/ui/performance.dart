import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../format.dart';
import '../models.dart';
import '../theme.dart';
import 'chart.dart';
import 'common.dart';

class PerformancePage extends StatefulWidget {
  const PerformancePage({super.key});
  @override
  State<PerformancePage> createState() => _PerformancePageState();
}

class _PerformancePageState extends State<PerformancePage> {
  String _range = '24h';
  Metrics? _m;
  String? _error;
  Timer? _timer;
  int _call = 0;

  @override
  void initState() {
    super.initState();
    _load();
    var n = 0;
    _timer = Timer.periodic(const Duration(seconds: 15), (_) {
      // the last hour moves every few seconds, the longer ranges by the minute
      if (_range == '1h' || ++n % 4 == 0) _load();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final id = ++_call;
    try {
      final m = await StoreScope.read(context).call((a) => a.metrics(_range));
      if (mounted && id == _call) {
        setState(() {
          _m = m;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && id == _call) setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = _m, skin = context.skin;
    return PageList(onRefresh: _load, children: [
      SegmentedButton<String>(
        showSelectedIcon: false,
        segments: const [ButtonSegment(value: '1h', label: Text('ساعة')), ButtonSegment(value: '24h', label: Text('24 ساعة')), ButtonSegment(value: '7d', label: Text('7 أيام'))],
        selected: {_range},
        onSelectionChanged: (s) {
          setState(() {
            _range = s.first;
            _m = null;
            _error = null;
          });
          _load();
        },
      ),
      if (_error != null) Notice(_error!, icon: Icons.error_outline_rounded, color: skin.bad, action: 'إعادة', onAction: _load),
      if (m == null) ...[
        if (_error == null) const Loading()
      ] else if (m.points.isEmpty)
        const Empty('لا توجد قياسات بعد', 'السيرفر يسجل قياساً كل دقيقة. عُد بعد قليل.', icon: Icons.bar_chart_rounded)
      else ...[
        Panel(
          child: Column(children: [
            StateStrip(title: 'البث على الهواء', metrics: m, value: (p) => p.live, share: m.uptime, off: skin.bad),
            const SizedBox(height: 14),
            StateStrip(title: 'كاميرا القاعة', metrics: m, value: (p) => p.cam, share: m.cameraShare, off: skin.idle),
            const SizedBox(height: 12),
            Row(children: [
              Icon(m.drops == 0 ? Icons.check_circle_outline_rounded : Icons.report_gmailerrorred_rounded, size: 20, color: m.drops == 0 ? skin.good : skin.warn),
              const SizedBox(width: 8),
              Expanded(child: Text(switch (m.drops) { null || 0 => 'لا انقطاعات في هذه الفترة', 1 => 'انقطاع واحد في هذه الفترة', 2 => 'انقطاعان في هذه الفترة', final n when n <= 10 => '$n انقطاعات في هذه الفترة', final n => '$n انقطاعاً في هذه الفترة' }, style: context.text.bodySmall)),
            ]),
          ]),
        ),
        SeriesChart(title: 'الإطارات في الثانية', metrics: m, value: (p) => p.fps, show: trim1, unit: 'fps', color: skin.chartA, target: m.targetFps, summary: m.avgFps, summaryLabel: 'المعدل أثناء البث'),
        SeriesChart(title: 'معدل البت', metrics: m, value: (p) => p.kbps, show: mbps, unit: 'Mbps', color: skin.chartB, target: m.targetKbps, summary: m.avgKbps, summaryLabel: 'المعدل أثناء البث'),
        SeriesChart(title: 'المشاهدون', metrics: m, value: (p) => p.viewers, show: number, unit: '', color: skin.chartA, summary: m.peakViewers?.toDouble(), summaryLabel: 'أعلى عدد'),
        Text('اضغط على أي رسم أو اسحب عليه لقراءة لحظة معينة. الإطارات ومعدل البت هنا كما يسجلها السيرفر: معدل منذ بداية التشغيل، فالهبوط القصير يظهر أخف مما كان.', style: context.text.bodySmall),
      ],
    ]);
  }
}
