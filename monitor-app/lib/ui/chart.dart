import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../format.dart';
import '../models.dart';
import '../theme.dart';
import 'common.dart';

/// One measure over time, with its target as a dashed line. Time runs left to right as in the dashboard.
/// Touch or drag to read a moment: its value replaces the average in the header.
class SeriesChart extends StatefulWidget {
  const SeriesChart({super.key, required this.title, required this.metrics, required this.value, required this.show, required this.unit, required this.color, this.target, this.summary, this.summaryLabel = 'المعدل'});
  final String title, unit, summaryLabel;
  final Metrics metrics;
  final double? Function(MetricPoint) value;
  final String Function(double) show;
  final Color color;
  final double? target, summary;
  @override
  State<SeriesChart> createState() => _SeriesChartState();
}

class _SeriesChartState extends State<SeriesChart> {
  int? _at;

  void _pick(double x, double width) {
    final pts = widget.metrics.points;
    if (pts.isEmpty) return;
    final from = widget.metrics.from.millisecondsSinceEpoch, span = widget.metrics.to.millisecondsSinceEpoch - from;
    final t = from + span * (x / width).clamp(0, 1);
    var best = 0;
    for (var i = 1; i < pts.length; i++) {
      if ((pts[i].t.millisecondsSinceEpoch - t).abs() < (pts[best].t.millisecondsSinceEpoch - t).abs()) best = i;
    }
    if (best != _at) setState(() => _at = best);
  }

  @override
  Widget build(BuildContext context) {
    final w = widget, pts = w.metrics.points, at = _at != null && _at! < pts.length ? pts[_at!] : null;
    final shown = at == null ? w.summary : w.value(at), values = [for (final p in pts) ?w.value(p)];
    final day = w.metrics.range != '1h' && w.metrics.range != '24h';
    final label = at == null ? w.summaryLabel : '${day ? '${shortDate(at.t)}، ' : ''}${clock(at.t)}';
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(w.title, style: context.text.titleMedium),
            if (w.target != null) Text('الهدف ${measure(w.show(w.target!), w.unit)}', style: context.text.bodySmall),
          ])),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(shown == null ? '—' : measure(w.show(shown), w.unit), style: context.text.titleLarge),
            Text(label, style: context.text.bodySmall),
          ]),
        ]),
        const SizedBox(height: 10),
        if (values.isEmpty)
          SizedBox(height: 130, child: Center(child: Text('لا توجد بيانات لهذه الفترة', style: context.text.bodySmall)))
        else
          Semantics(
            label: '${w.title}. ${w.summaryLabel} ${w.summary == null ? 'غير معروف' : w.show(w.summary!)}، الأدنى ${w.show(values.reduce(math.min))}، الأعلى ${w.show(values.reduce(math.max))} ${w.unit}',
            child: Directionality(
              textDirection: TextDirection.ltr,
              child: LayoutBuilder(
                builder: (context, box) => GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTapDown: (d) => _pick(d.localPosition.dx, box.maxWidth),
                  onTapUp: (_) => setState(() => _at = null),
                  onTapCancel: () => setState(() => _at = null),
                  onHorizontalDragStart: (d) => _pick(d.localPosition.dx, box.maxWidth),
                  onHorizontalDragUpdate: (d) => _pick(d.localPosition.dx, box.maxWidth),
                  onHorizontalDragEnd: (_) => setState(() => _at = null),
                  child: CustomPaint(
                    size: Size(box.maxWidth, 150),
                    painter: _LinePainter(w.metrics, w.value, w.show, w.target, w.color, context.skin, Theme.of(context).colorScheme.surface, _at, MediaQuery.textScalerOf(context)),
                  ),
                ),
              ),
            ),
          ),
      ]),
    );
  }
}

double _nice(double v) {
  if (v <= 0) return 1;
  final p = math.pow(10, (math.log(v) / math.ln10).floor()).toDouble(), n = v / p;
  for (final s in const [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0]) {
    if (n <= s) return s * p;
  }
  return 10 * p;
}

void _timeAxis(Canvas canvas, Size size, double y, Metrics m, TextStyle style, TextScaler scale) {
  final day = m.range != '1h' && m.range != '24h', from = m.from.millisecondsSinceEpoch, span = m.to.millisecondsSinceEpoch - from;
  for (var i = 0; i <= 3; i++) {
    final t = DateTime.fromMillisecondsSinceEpoch(from + (span * i / 3).round());
    final p = TextPainter(text: TextSpan(text: day ? shortDate(t) : clock(t), style: style), textDirection: day ? TextDirection.rtl : TextDirection.ltr, textScaler: scale)..layout();
    p.paint(canvas, Offset(((size.width * i / 3) - p.width / 2).clamp(0, size.width - p.width), y));
  }
}

class _LinePainter extends CustomPainter {
  _LinePainter(this.m, this.value, this.show, this.target, this.color, this.skin, this.surface, this.at, this.scale);
  final Metrics m;
  final double? Function(MetricPoint) value;
  final String Function(double) show;
  final double? target;
  final Color color, surface;
  final Skin skin;
  final int? at;
  final TextScaler scale;

  @override
  void paint(Canvas canvas, Size size) {
    final style = TextStyle(fontFamily: 'ReadexPro', fontSize: 11, color: skin.muted, height: 1.2);
    final bottom = size.height - scale.scale(11) * 1.2 - 8, from = m.from.millisecondsSinceEpoch, span = math.max(1, m.to.millisecondsSinceEpoch - from);
    var top = target ?? 0.0;
    for (final p in m.points) {
      top = math.max(top, value(p) ?? 0);
    }
    top = _nice(top * 1.02);
    double x(DateTime t) => (t.millisecondsSinceEpoch - from) / span * size.width;
    double y(double v) => 6 + (bottom - 6) * (1 - v / top);

    final grid = Paint()..color = skin.line..strokeWidth = 1;
    for (final v in [0.0, top / 2, top]) {
      canvas.drawLine(Offset(0, y(v)), Offset(size.width, y(v)), grid);
    }

    // a line per unbroken stretch: missing minutes stay empty instead of being drawn over
    final maxGap = math.max(m.step.inMilliseconds * 3, 60000);
    final runs = <List<Offset>>[];
    int? last;
    for (final p in m.points) {
      final v = value(p), t = p.t.millisecondsSinceEpoch;
      if (v == null) {
        last = null;
        continue;
      }
      if (last == null || t - last > maxGap) runs.add([]);
      runs.last.add(Offset(x(p.t).clamp(0, size.width), y(v)));
      last = t;
    }
    final line = Paint()..color = color..strokeWidth = 2..style = PaintingStyle.stroke..strokeJoin = StrokeJoin.round..strokeCap = StrokeCap.round;
    for (final r in runs) {
      if (r.length == 1) {
        canvas.drawCircle(r[0], 1.5, Paint()..color = color);
        continue;
      }
      final path = Path()..addPolygon(r, false);
      canvas.drawPath(
          Path.from(path)
            ..lineTo(r.last.dx, y(0))
            ..lineTo(r.first.dx, y(0))
            ..close(),
          Paint()..color = color.withValues(alpha: .12));
      canvas.drawPath(path, line);
    }

    if (target != null) {
      final dash = Paint()..color = skin.muted..strokeWidth = 1.5;
      for (var i = 0.0; i < size.width; i += 9) {
        canvas.drawLine(Offset(i, y(target!)), Offset(math.min(i + 5, size.width), y(target!)), dash);
      }
    }
    // the scale, on top of the line with a rim of the background so it stays readable
    for (final v in [top / 2, top]) {
      for (final rim in [true, false]) {
        final p = TextPainter(
            text: TextSpan(text: show(v), style: rim ? TextStyle(fontFamily: 'ReadexPro', fontSize: 11, height: 1.2, foreground: Paint()..color = surface..style = PaintingStyle.stroke..strokeWidth = 4) : style),
            textDirection: TextDirection.ltr, textScaler: scale)
          ..layout();
        p.paint(canvas, Offset(0, y(v) + 2));
      }
    }
    _timeAxis(canvas, size, bottom + 6, m, style, scale);

    if (at != null && at! < m.points.length) {
      final p = m.points[at!], v = value(p), px = x(p.t).clamp(0.0, size.width);
      canvas.drawLine(Offset(px, 6), Offset(px, bottom), Paint()..color = skin.muted..strokeWidth = 1);
      if (v != null) {
        canvas.drawCircle(Offset(px, y(v)), 6, Paint()..color = surface);
        canvas.drawCircle(Offset(px, y(v)), 4, Paint()..color = color);
      }
    }
  }

  @override
  bool shouldRepaint(_LinePainter o) => o.m != m || o.at != at || o.color != color || o.surface != surface || o.scale != scale;
}

/// On or off over the same time: the stream, the camera.
class StateStrip extends StatelessWidget {
  const StateStrip({super.key, required this.title, required this.metrics, required this.value, this.share, required this.off});
  final String title;
  final Metrics metrics;
  final double Function(MetricPoint) value;
  final int? share;
  final Color off;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Expanded(child: Text(title, style: context.text.titleSmall)), Text(share == null ? '—' : '$share%', style: context.text.titleMedium)]),
        const SizedBox(height: 6),
        Semantics(
            label: '$title: ${share == null ? 'لا بيانات' : 'شغّال $share بالمئة من الوقت'}',
            child: ClipRRect(borderRadius: BorderRadius.circular(5), child: CustomPaint(size: const Size.fromHeight(18), painter: _StripPainter(metrics, value, context.skin, off)))),
      ]);
}

class _StripPainter extends CustomPainter {
  _StripPainter(this.m, this.value, this.skin, this.off);
  final Metrics m;
  final double Function(MetricPoint) value;
  final Skin skin;
  final Color off;
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = skin.raised);
    final from = m.from.millisecondsSinceEpoch, span = math.max(1, m.to.millisecondsSinceEpoch - from), w = math.max(1.0, m.step.inMilliseconds / span * size.width);
    for (final p in m.points) {
      final v = value(p), left = (p.t.millisecondsSinceEpoch - from) / span * size.width;
      // half a pixel of overlap hides the seams between neighbours
      canvas.drawRect(Rect.fromLTWH(left, 0, w + .5, size.height), Paint()..color = v >= 99 ? skin.good : v <= 1 ? off : ui.Color.lerp(off, skin.warn, .6)!);
    }
  }

  @override
  bool shouldRepaint(_StripPainter o) => o.m != m || o.skin != skin;
}
