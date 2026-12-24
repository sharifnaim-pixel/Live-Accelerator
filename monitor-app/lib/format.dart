/// Numbers and times as the dashboard writes them: Arabic words, Latin digits.
library;

String _word(int n, String one, String two, String few, String many) => n == 1 ? one : n == 2 ? two : n <= 10 ? '$n $few' : '$n $many';
String two(int n) => n.toString().padLeft(2, '0');

/// "3 أيام و4 ساعات", "12 دقيقة". [after]: the form after «منذ» (ساعتين, not ساعتان).
String span(Duration d, {bool after = false}) {
  if (d.isNegative) d = Duration.zero;
  final days = d.inDays, h = d.inHours % 24, m = d.inMinutes % 60;
  final dayText = _word(days, 'يوم', after ? 'يومين' : 'يومان', 'أيام', 'يوماً'), hourText = _word(h, 'ساعة', after ? 'ساعتين' : 'ساعتان', 'ساعات', 'ساعة'), minText = _word(m, 'دقيقة', after ? 'دقيقتين' : 'دقيقتان', 'دقائق', 'دقيقة');
  if (days > 0) return h > 0 ? '$dayText و$hourText' : dayText;
  if (h > 0) return m > 0 ? '$hourText و$minText' : hourText;
  if (m > 0) return minText;
  return 'أقل من دقيقة';
}

String ago(DateTime t, DateTime now) {
  final d = now.difference(t);
  return d.inMinutes < 1 ? 'الآن' : 'منذ ${span(d.inHours >= 1 ? Duration(hours: d.inHours) : d, after: true)}';
}

/// "59.2 fps" keeps its order inside Arabic text.
String measure(String value, String unit) => unit.isEmpty ? value : '\u2066$value $unit\u2069';

String clock(DateTime t) => '${two(t.hour)}:${two(t.minute)}';

const _months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const _days = ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];

String shortDate(DateTime t) => '${t.day} ${_months[t.month - 1]}';
String dayTitle(DateTime t, DateTime now) {
  final d = DateTime(now.year, now.month, now.day).difference(DateTime(t.year, t.month, t.day)).inHours;
  return d < 20 ? 'اليوم' : d < 44 ? 'أمس' : '${_days[t.weekday - 1]} ${shortDate(t)}';
}

String number(num v) {
  final s = v.round().toString(), b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0 && s[i - 1] != '-') b.write(',');
    b.write(s[i]);
  }
  return b.toString();
}

String trim1(double v) => v.toStringAsFixed(1).replaceFirst(RegExp(r'\.0$'), '');
String mbps(double kbps) => trim1(kbps / 1000);
