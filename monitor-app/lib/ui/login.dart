import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import 'common.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});
  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  late final _server = TextEditingController(text: Uri.tryParse(StoreScope.read(context).server)?.authority.isNotEmpty ?? false ? Uri.parse(StoreScope.read(context).server).authority : StoreScope.read(context).server);
  late final _user = TextEditingController(text: StoreScope.read(context).user);
  final _password = TextEditingController();
  bool _hidden = true, _busy = false;
  String? _error;

  @override
  void dispose() {
    _server.dispose();
    _user.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    if (_busy) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    final store = StoreScope.read(context);
    // keep a scheme the server address already had (a local test server uses http)
    final old = Uri.tryParse(store.server), text = _server.text.trim();
    try {
      await store.signIn(old != null && old.authority == text ? store.server : text, _user.text, _password.text);
    } catch (e) {
      if (mounted) setState(() => _error = e is Exception ? '$e' : 'حدث خطأ غير متوقع. حاول مرة أخرى');
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final notice = StoreScope.of(context).notice, dark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Align(alignment: AlignmentDirectional.centerStart, child: Image.asset(dark ? 'assets/logo-dark.png' : 'assets/logo-light.png', height: 34, semanticLabel: 'طاقات')),
                  const SizedBox(height: 28),
                  Text('مراقبة البث', style: context.text.headlineLarge),
                  const SizedBox(height: 6),
                  Text('ادخل بنفس حساب لوحة تحكم البث.', style: context.text.bodyLarge?.copyWith(color: context.skin.muted)),
                  const SizedBox(height: 24),
                  if (_error != null || notice != null) ...[
                    Semantics(liveRegion: true, child: Notice(_error ?? notice!, icon: Icons.error_outline_rounded, color: _error != null ? context.skin.bad : null)),
                    const SizedBox(height: 16),
                  ],
                  TextField(
                      controller: _server, textDirection: TextDirection.ltr, keyboardType: TextInputType.url, autocorrect: false, textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(labelText: 'عنوان السيرفر', prefixIcon: Icon(Icons.dns_outlined))),
                  const SizedBox(height: 14),
                  TextField(
                      controller: _user, textDirection: TextDirection.ltr, autocorrect: false, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(labelText: 'اسم المستخدم', prefixIcon: Icon(Icons.person_outline_rounded))),
                  const SizedBox(height: 14),
                  TextField(
                      controller: _password, textDirection: TextDirection.ltr, obscureText: _hidden, autocorrect: false, enableSuggestions: false, autofillHints: const [AutofillHints.password], textInputAction: TextInputAction.go,
                      onSubmitted: (_) => _go(),
                      decoration: InputDecoration(
                          labelText: 'كلمة السر', prefixIcon: const Icon(Icons.lock_outline_rounded),
                          suffixIcon: IconButton(tooltip: _hidden ? 'إظهار كلمة السر' : 'إخفاء كلمة السر', onPressed: () => setState(() => _hidden = !_hidden), icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined)))),
                  const SizedBox(height: 22),
                  FilledButton(
                      onPressed: _busy ? null : _go,
                      child: _busy ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2.5, semanticsLabel: 'جارٍ الدخول')) : const Text('دخول')),
                  const SizedBox(height: 14),
                  Text('تبقى داخلاً 30 يوماً. كلمة السر لا تُحفظ على الهاتف.', style: context.text.bodySmall, textAlign: TextAlign.center),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
