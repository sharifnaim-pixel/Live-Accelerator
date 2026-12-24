import 'package:material_ui/material_ui.dart';

import 'models.dart';
import 'push.dart';
import 'store.dart';
import 'theme.dart';
import 'ui/common.dart';
import 'ui/control.dart';
import 'ui/events.dart';
import 'ui/home.dart';
import 'ui/login.dart';
import 'ui/performance.dart';
import 'ui/settings.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(MonitorApp(store: Store(vault: SecureVault(), push: FirebasePush(), builtIn: builtInFirebase())..load()));
}

class MonitorApp extends StatelessWidget {
  const MonitorApp({super.key, required this.store});
  final Store store;
  @override
  Widget build(BuildContext context) => StoreScope(
        store: store,
        child: Builder(builder: (context) {
          final s = StoreScope.of(context);
          return MaterialApp(
            title: 'بث طاقات',
            debugShowCheckedModeBanner: false,
            locale: const Locale('ar'),
            supportedLocales: const [Locale('ar')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            theme: appTheme(Brightness.light),
            darkTheme: appTheme(Brightness.dark),
            themeMode: s.theme,
            home: !s.ready ? const Scaffold(body: Loading()) : s.signedIn ? const Shell() : const LoginPage(),
          );
        }),
      );
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> with WidgetsBindingObserver {
  int _tab = 0;
  static const _titles = ['بث طاقات', 'الأداء', 'السجل', 'التحكم', 'الإعدادات'];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // no requests while the app is in the background: the server watches, not the phone
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) => StoreScope.read(context).visible = state == AppLifecycleState.resumed || state == AppLifecycleState.inactive;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final s = StoreScope.of(context);
    if (s.openAlerts) {
      s.openAlerts = false;
      _tab = 2;
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = StoreScope.of(context), h = s.status?.health(DateTime.now()), dark = Theme.of(context).brightness == Brightness.dark;
    final trouble = h == Health.down || h == Health.risk;
    return Scaffold(
      appBar: AppBar(title: _tab == 0 ? Image.asset(dark ? 'assets/logo-dark.png' : 'assets/logo-light.png', height: 26, semanticLabel: 'بث طاقات') : Text(_titles[_tab])),
      body: SafeArea(
        child: switch (_tab) {
          0 => HomePage(onAlerts: () => setState(() => _tab = 2), onNotifications: () => setState(() => _tab = 4)),
          1 => const PerformancePage(),
          2 => const EventsPage(),
          3 => const ControlPage(),
          _ => const SettingsPage(),
        },
      ),
      bottomNavigationBar: DecoratedBox(
        position: DecorationPosition.foreground,
        decoration: BoxDecoration(border: Border(top: BorderSide(color: context.skin.line))),
        child: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() => _tab = i),
          destinations: [
            NavigationDestination(icon: Badge(isLabelVisible: trouble, backgroundColor: context.skin.health(h), child: const Icon(Icons.home_outlined)), selectedIcon: const Icon(Icons.home_rounded), label: 'الرئيسية'),
            const NavigationDestination(icon: Icon(Icons.bar_chart_rounded), label: 'الأداء'),
            const NavigationDestination(icon: Icon(Icons.history_rounded), label: 'السجل'),
            const NavigationDestination(icon: Icon(Icons.power_settings_new_rounded), label: 'التحكم'),
            const NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings_rounded), label: 'الإعدادات'),
          ],
        ),
      ),
    );
  }
}
