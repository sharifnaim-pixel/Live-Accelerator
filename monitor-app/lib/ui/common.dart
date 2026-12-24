import 'package:material_ui/material_ui.dart';

import '../store.dart';
import '../theme.dart';

/// The store, for every page below.
class StoreScope extends InheritedNotifier<Store> {
  const StoreScope({super.key, required Store store, required super.child}) : super(notifier: store);
  static Store of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<StoreScope>()!.notifier!;
  static Store read(BuildContext c) => c.getInheritedWidgetOfExactType<StoreScope>()!.notifier!;
}

class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.color});
  final Widget child;
  final EdgeInsets padding;
  final Color? color;
  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(color: color ?? Theme.of(context).colorScheme.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: context.skin.line)),
        child: Material(type: MaterialType.transparency, borderRadius: BorderRadius.circular(18), clipBehavior: Clip.antiAlias, child: Padding(padding: padding, child: child)),
      );
}

/// Pages share one width and margin, also on a tablet.
class PageList extends StatelessWidget {
  const PageList({super.key, required this.children, this.onRefresh, this.gap = 12});
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final double gap;
  @override
  Widget build(BuildContext context) {
    final side = ((MediaQuery.sizeOf(context).width - 640) / 2).clamp(16.0, double.infinity);
    final list = ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(), padding: EdgeInsets.fromLTRB(side, 4, side, 28), itemCount: children.length, separatorBuilder: (_, _) => SizedBox(height: gap), itemBuilder: (_, i) => children[i]);
    return onRefresh == null ? list : RefreshIndicator(onRefresh: onRefresh!, color: context.skin.accent, backgroundColor: Theme.of(context).colorScheme.surface, child: list);
  }
}

/// A line that explains what is wrong, with what to do about it.
class Notice extends StatelessWidget {
  const Notice(this.text, {super.key, this.icon = Icons.info_outline_rounded, this.color, this.action, this.onAction});
  final String text;
  final IconData icon;
  final Color? color;
  final String? action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) {
    final c = color ?? context.skin.muted;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: c.withValues(alpha: .10), borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        Icon(icon, color: c, size: 22),
        const SizedBox(width: 12),
        Expanded(child: Text(text, style: context.text.bodyMedium)),
        if (action != null) TextButton(onPressed: onAction, child: Text(action!)),
      ]),
    );
  }
}

class Empty extends StatelessWidget {
  const Empty(this.title, this.body, {super.key, this.icon = Icons.inbox_outlined});
  final String title, body;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 24),
        child: Column(children: [
          Icon(icon, size: 40, color: context.skin.faint),
          const SizedBox(height: 12),
          Text(title, style: context.text.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 4),
          Text(body, style: context.text.bodySmall, textAlign: TextAlign.center),
        ]),
      );
}

class Loading extends StatelessWidget {
  const Loading({super.key});
  @override
  Widget build(BuildContext context) => const Padding(padding: EdgeInsets.symmetric(vertical: 64), child: Center(child: CircularProgressIndicator(semanticsLabel: 'جارٍ التحميل')));
}

void toast(BuildContext context, String text) => ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(text)));

/// Runs something the user asked for and says what went wrong, if it did.
Future<bool> attempt(BuildContext context, Future<void> Function() f, {String? done}) async {
  final m = ScaffoldMessenger.of(context);
  String? say = done;
  var ok = true;
  try {
    await f();
  } catch (e) {
    ok = false;
    say = e is Exception && RegExp(r'[\u0600-\u06FF]').hasMatch('$e') ? '$e' : 'حدث خطأ غير متوقع. حاول مرة أخرى';
  }
  if (say != null) {
    m
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(say)));
  }
  return ok;
}

Future<bool> confirm(BuildContext context, {required String title, required String body, required String action, bool danger = false}) async =>
    await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(title: Text(title), content: Text(body), actions: [
              TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('إلغاء')),
              FilledButton(
                  style: danger ? FilledButton.styleFrom(backgroundColor: const Color(0xFFC92433), foregroundColor: Colors.white, minimumSize: const Size(64, 48)) : FilledButton.styleFrom(minimumSize: const Size(64, 48)),
                  onPressed: () => Navigator.pop(c, true),
                  child: Text(action)),
            ])) ??
    false;

/// Latin text and numbers inside an Arabic line keep their own direction.
class Ltr extends StatelessWidget {
  const Ltr(this.text, {super.key, this.style, this.align});
  final String text;
  final TextStyle? style;
  final TextAlign? align;
  @override
  Widget build(BuildContext context) => Text(text, style: style, textDirection: TextDirection.ltr, textAlign: align);
}
