import 'package:material_ui/material_ui.dart';

import 'models.dart';

const kGold = Color(0xFFF5B800);
const kNavy = Color(0xFF0A1630);

/// TAQAT's colours: navy surfaces, gold for what can be pressed. Gold never means a state: green, orange and red do,
/// always with a word or an icon beside them. The two chart colours are the dashboard's (checked for contrast there).
@immutable
class Skin extends ThemeExtension<Skin> {
  const Skin({required this.good, required this.warn, required this.bad, required this.idle, required this.muted, required this.faint, required this.line, required this.raised, required this.chartA, required this.chartB, required this.accent});
  final Color good, warn, bad, idle, muted, faint, line, raised, chartA, chartB;

  /// Gold that stays readable as text or an icon on this background.
  final Color accent;

  static const dark = Skin(
      good: Color(0xFF2FD178), warn: Color(0xFFFF9A4D), bad: Color(0xFFFF5C68), idle: Color(0xFF93A3C7), muted: Color(0xFFA3B1D1), faint: Color(0xFF7F90B5),
      line: Color(0x1FFFFFFF), raised: Color(0xFF14244A), chartA: Color(0xFF3D8EF0), chartB: Color(0xFFC48A0C), accent: kGold);
  static const light = Skin(
      good: Color(0xFF0F7A40), warn: Color(0xFFB4500B), bad: Color(0xFFC92433), idle: Color(0xFF56668C), muted: Color(0xFF46557A), faint: Color(0xFF66769A),
      line: Color(0x1F0A1630), raised: Color(0xFFF1F5FB), chartA: Color(0xFF1F6FD1), chartB: Color(0xFFB87D00), accent: Color(0xFF8A6500));

  Color health(Health? h) => switch (h) { Health.live => good, Health.risk || Health.starting => warn, Health.down => bad, Health.stopped || null => idle };

  @override
  Skin copyWith() => this;
  @override
  Skin lerp(Skin? other, double t) => t < .5 || other == null ? this : other;
}

extension SkinOf on BuildContext {
  Skin get skin => Theme.of(this).extension<Skin>()!;
  TextTheme get text => Theme.of(this).textTheme;
}

ThemeData appTheme(Brightness b) {
  final dark = b == Brightness.dark, skin = dark ? Skin.dark : Skin.light;
  final surface = dark ? const Color(0xFF0F1B35) : Colors.white, bg = dark ? const Color(0xFF060C1C) : const Color(0xFFEEF2F9), ink = dark ? const Color(0xFFEAF0FF) : kNavy;
  final scheme = ColorScheme.fromSeed(seedColor: kGold, brightness: b).copyWith(
      primary: dark ? kGold : kNavy, onPrimary: dark ? kNavy : Colors.white, secondary: kGold, onSecondary: kNavy, surface: surface, onSurface: ink, onSurfaceVariant: skin.muted,
      surfaceTint: Colors.transparent, error: skin.bad, outline: skin.line, outlineVariant: skin.line, surfaceContainerHighest: skin.raised, surfaceContainerHigh: surface, surfaceContainer: surface,
      secondaryContainer: dark ? const Color(0x33F5B800) : const Color(0x40F5B800), onSecondaryContainer: ink);
  TextStyle s(double size, FontWeight w, [Color? c, double h = 1.45]) => TextStyle(fontSize: size, fontWeight: w, color: c ?? ink, height: h, fontFamily: 'ReadexPro');
  final radius = BorderRadius.circular(14);
  return ThemeData(
    brightness: b,
    colorScheme: scheme,
    fontFamily: 'ReadexPro',
    scaffoldBackgroundColor: bg,
    extensions: [skin],
    textTheme: TextTheme(
        headlineLarge: s(34, FontWeight.w700, null, 1.2), headlineSmall: s(22, FontWeight.w700, null, 1.3), titleLarge: s(19, FontWeight.w600), titleMedium: s(15.5, FontWeight.w600), titleSmall: s(14, FontWeight.w500),
        bodyLarge: s(15.5, FontWeight.w400, null, 1.6), bodyMedium: s(14, FontWeight.w400, null, 1.6), bodySmall: s(12.5, FontWeight.w400, skin.muted, 1.5), labelLarge: s(15, FontWeight.w600), labelMedium: s(12.5, FontWeight.w500, skin.muted), labelSmall: s(11.5, FontWeight.w500, skin.muted)),
    appBarTheme: AppBarTheme(backgroundColor: bg, foregroundColor: ink, elevation: 0, scrolledUnderElevation: 0, centerTitle: false, titleTextStyle: s(20, FontWeight.w700)),
    navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surface, indicatorColor: scheme.secondaryContainer, height: 68, elevation: 0,
        labelTextStyle: WidgetStateProperty.resolveWith((st) => s(12, st.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w400, st.contains(WidgetState.selected) ? ink : skin.muted)),
        iconTheme: WidgetStateProperty.resolveWith((st) => IconThemeData(size: 24, color: st.contains(WidgetState.selected) ? skin.accent : skin.muted))),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: kGold, foregroundColor: kNavy, minimumSize: const Size(64, 52), textStyle: s(15.5, FontWeight.w600), shape: RoundedRectangleBorder(borderRadius: radius))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(foregroundColor: ink, minimumSize: const Size(64, 48), side: BorderSide(color: skin.line), textStyle: s(14.5, FontWeight.w500), shape: RoundedRectangleBorder(borderRadius: radius))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: ink, minimumSize: const Size(48, 48), textStyle: s(14.5, FontWeight.w600))),
    inputDecorationTheme: InputDecorationTheme(
        filled: true, fillColor: surface, labelStyle: s(14.5, FontWeight.w400, skin.muted), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        border: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: skin.line)), enabledBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: skin.line)),
        focusedBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: skin.accent, width: 2))),
    switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? kNavy : skin.muted), trackColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? kGold : skin.raised),
        trackOutlineColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? kGold : skin.faint)),
    segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(textStyle: WidgetStatePropertyAll(s(14, FontWeight.w500)), minimumSize: const WidgetStatePropertyAll(Size(0, 46)), side: WidgetStatePropertyAll(BorderSide(color: skin.line)), foregroundColor: WidgetStatePropertyAll(ink),
            backgroundColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? scheme.secondaryContainer : surface))),
    dialogTheme: DialogThemeData(backgroundColor: surface, titleTextStyle: s(19, FontWeight.w700), contentTextStyle: s(15, FontWeight.w400, skin.muted, 1.7)),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: dark ? const Color(0xFFEAF0FF) : kNavy, contentTextStyle: s(14, FontWeight.w500, dark ? kNavy : Colors.white), shape: RoundedRectangleBorder(borderRadius: radius)),
    dividerTheme: DividerThemeData(color: skin.line, space: 1, thickness: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: skin.accent, linearTrackColor: skin.raised),
    sliderTheme: SliderThemeData(activeTrackColor: kGold, thumbColor: kGold, inactiveTrackColor: skin.raised, overlayColor: const Color(0x33F5B800)),
  );
}
