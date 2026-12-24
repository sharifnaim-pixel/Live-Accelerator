import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart' show ThemeMode;
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'models.dart';
import 'push.dart';

/// Where the session is kept: the Android Keystore / iOS Keychain. The tests use memory.
abstract class Vault {
  Future<String?> read(String key);
  Future<void> write(String key, String? value);
}

class SecureVault implements Vault {
  static const _s = FlutterSecureStorage();
  @override
  Future<String?> read(String key) async {
    try {
      return await _s.read(key: key);
    } catch (_) {
      return null; // a restored backup without its key: sign in again
    }
  }

  @override
  Future<void> write(String key, String? value) => value == null ? _s.delete(key: key) : _s.write(key: key, value: value);
}

const kGroups = <String, (String, String)>{
  'stream': ('توقف البث', 'لا تصل صورة إلى يوتيوب، أو السيرفر كله لا يرد'),
  'stopped': ('الإيقاف اليدوي', 'أوقف أحدهم البث من اللوحة أو التطبيق'),
  'camera': ('كاميرا القاعة', 'انقطعت الكاميرا والبث مستمر بدونها'),
  'quality': ('جودة البث', 'الإطارات أو معدل البت تحت الحد لفترة'),
  'restarts': ('إعادة التشغيل المتكررة', 'البث يقع ويرجع أكثر من مرة'),
  'recovered': ('رجوع الوضع الطبيعي', 'إشعار «رجع البث» و«رجعت الكاميرا» وغيرها'),
};

class Store extends ChangeNotifier {
  Store({required this.vault, required this.push, Api Function(Uri server, String? sid)? makeApi, this.interval = const Duration(seconds: 5), this.builtIn})
      : _makeApi = makeApi ?? ((u, sid) => Api(u, sid: sid)) {
    push.onToken = _tokenChanged;
    push.onOpen = () {
      openAlerts = true;
      notifyListeners();
    };
  }

  static const defaultServer = 'live.accelerator.brightgaza.com';
  final Vault vault;
  final PushDevice push;
  final Api Function(Uri, String?) _makeApi;
  final Duration interval;

  /// The Firebase project inside this APK: makes notifications work without the server (see [enableOutside]).
  final Map<String, String>? builtIn;

  bool ready = false;
  Api? api;
  String server = defaultServer, user = '';
  String? notice; // shown on the login page: why we are there again
  ThemeMode theme = ThemeMode.system;

  StreamStatus? status;
  DateTime? updated;
  String? error; // the last refresh failed: the numbers on screen are old
  bool openAlerts = false;

  PushInfo? pushInfo;
  String? pushError, phoneId;
  bool pushMissing = false; // the server has no watchdog yet
  bool outside = false; // this phone gets its alerts from the outside monitor only

  /// The server cannot send notifications, but the outside monitor can reach this phone.
  bool get canOutside => builtIn != null && push.platform == 'android' && Uri.tryParse(server)?.host == defaultServer && (pushMissing || pushInfo?.ready == false);

  Timer? _timer;
  bool _busy = false, _visible = true;

  bool get signedIn => api != null;
  Phone? get phone {
    for (final p in pushInfo?.phones ?? const <Phone>[]) {
      if (p.id == phoneId) return p;
    }
    return null;
  }

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    theme = ThemeMode.values.asNameMap()[p.getString('theme')] ?? ThemeMode.system;
    server = p.getString('server') ?? defaultServer;
    user = p.getString('user') ?? '';
    phoneId = p.getString('phone_id');
    outside = p.getBool('outside') ?? false;
    final sid = await vault.read('sid');
    if (sid != null) api = _makeApi(Api.parseServer(server), sid);
    ready = true;
    notifyListeners();
    if (signedIn) _begin();
    unawaited(_resumePush().catchError((_) {}));
  }

  Future<void> _resumePush() async {
    await push.resume();
    if (!outside) return;
    // Firebase may have given the phone a new address since: following again is harmless
    for (final t in _topics) {
      await push.follow(t, true);
    }
  }

  Future<void> signIn(String serverText, String name, String password) async {
    final uri = Api.parseServer(serverText), a = _makeApi(uri, null);
    if (name.trim().isEmpty || password.isEmpty) throw ApiException('اكتب اسم المستخدم وكلمة السر');
    user = await a.login(name, password);
    await vault.write('sid', a.sid);
    final p = await SharedPreferences.getInstance();
    final moved = p.getString('server') != null && p.getString('server') != uri.toString();
    server = uri.toString();
    await p.setString('server', server);
    await p.setString('user', user);
    if (moved) await _forgetPhone(); // that number belongs to the other server's list
    api = a;
    notice = null;
    status = null;
    error = null;
    pushInfo = null;
    notifyListeners();
    _begin();
  }

  /// Signing out also stops this phone's notifications: the phone may go to someone else.
  Future<void> signOut() async {
    final a = api, id = phoneId;
    _end(null);
    if (a != null) {
      if (id != null) await a.removePhone(id: id).catchError((_) {});
      await a.logout().catchError((_) {});
      a.close();
    }
    if (outside) {
      await disableOutside().catchError((_) {});
    } else if (id != null) {
      await push.disable(pushInfo?.topic ?? 'taqat_server').catchError((_) {});
    }
    await _forgetPhone();
    pushInfo = null;
  }

  Future<void> _forgetPhone() async {
    phoneId = null;
    await (await SharedPreferences.getInstance()).remove('phone_id');
  }

  void _begin() {
    refresh();
    unawaited(loadPush());
    _timer?.cancel();
    _timer = Timer.periodic(interval, (_) {
      if (_visible) refresh();
    });
  }

  void _end(String? why) {
    _timer?.cancel();
    api = null;
    status = null;
    notice = why;
    unawaited(vault.write('sid', null).catchError((_) {}));
    notifyListeners();
  }

  /// Runs an API call; a finished session leads to the login page from anywhere. Notifications keep coming.
  Future<T> call<T>(Future<T> Function(Api a) f) async {
    final a = api;
    if (a == null) throw ApiException('سجّل الدخول أولاً', status: 401);
    try {
      return await f(a);
    } on ApiException catch (e) {
      if (e.signedOut && identical(a, api)) _end('انتهت الجلسة. سجّل الدخول من جديد');
      rethrow;
    }
  }

  set visible(bool v) {
    if (v && !_visible && signedIn) {
      _visible = true;
      refresh();
    }
    _visible = v;
  }

  Future<void> refresh() async {
    if (_busy || !signedIn) return;
    _busy = true;
    try {
      _setStatus(await call((a) => a.status()));
    } on ApiException catch (e) {
      error = e.message;
      if (signedIn) notifyListeners();
    } finally {
      _busy = false;
    }
  }

  void _setStatus(StreamStatus s) {
    if (!signedIn) return;
    status = s;
    updated = DateTime.now();
    error = null;
    notifyListeners();
  }

  Future<void> setLive(bool on) async => _setStatus(await call((a) => on ? a.start() : a.stop()));

  Future<void> setTheme(ThemeMode m) async {
    theme = m;
    notifyListeners();
    await (await SharedPreferences.getInstance()).setString('theme', m.name);
  }

  // ---- notifications ----
  Future<void> loadPush() async {
    try {
      pushInfo = await call((a) => a.push());
      pushError = null;
      pushMissing = false;
    } on ApiException catch (e) {
      pushMissing = e.missing;
      pushError = e.message;
    }
    if (outside && !_moving && pushInfo?.ready == true) await _moveToServer();
    if (signedIn) notifyListeners();
  }

  bool _moving = false;
  static const _topics = ['taqat_watch', 'taqat_server'];

  Future<void> _setOutside(bool on) async {
    outside = on;
    await (await SharedPreferences.getInstance()).setBool('outside', on);
    notifyListeners();
  }

  /// Notifications from the monitor on another machine: it sees the stream from outside and needs nothing on the server.
  Future<void> enableOutside() async {
    await push.enable(PushInfo.outside(builtIn));
    for (final t in _topics) {
      if (!await push.follow(t, true)) {
        await push.disable('taqat_watch');
        throw PushException('تعذّر الاشتراك في الإشعارات. تأكد من الإنترنت وحاول من جديد');
      }
    }
    await _setOutside(true);
  }

  Future<void> disableOutside() async {
    await push.follow('taqat_server', false);
    await push.disable('taqat_watch');
    await _setOutside(false);
  }

  /// The server learned to send alerts itself, with more detail: register there and drop the outside monitor's copy.
  Future<void> _moveToServer() async {
    _moving = true;
    try {
      await _register(await push.enable(pushInfo!));
      // until this works both ring, which is better than neither; tried again next time
      if (await push.follow('taqat_watch', false)) await _setOutside(false);
    } catch (_) {
      // stays with the outside monitor
    } finally {
      _moving = false;
    }
  }

  Future<void> _register(String token, {Map<String, bool>? prefs}) async {
    final p = await call((a) => a.registerPhone(token: token, name: phoneName, platform: push.platform, prefs: prefs, replaces: phoneId));
    phoneId = p.id;
    await (await SharedPreferences.getInstance()).setString('phone_id', p.id);
    await loadPush();
  }

  String get phoneName => '${push.platform == 'ios' ? 'iPhone' : 'Android'}${user.isEmpty ? '' : ' · $user'}';

  Future<void> enablePush() async {
    final info = await call((a) => a.push());
    pushInfo = info;
    if (!info.ready) throw PushException(info.problem ?? 'الإشعارات غير مضبوطة على السيرفر');
    await _register(await push.enable(info));
    await push.follow(info.topic, phone?.prefs['stream'] ?? true);
  }

  Future<void> disablePush() async {
    final id = phoneId;
    if (id != null) {
      try {
        await call((a) => a.removePhone(id: id));
      } on ApiException catch (e) {
        if (!e.missing) rethrow;
      }
    }
    await push.disable(pushInfo?.topic ?? 'taqat_server');
    await _forgetPhone();
    await loadPush();
  }

  Future<void> setGroup(String group, bool on) async {
    final t = await push.token(), me = phone;
    if (t == null || me == null) throw PushException('أعد تفعيل الإشعارات على هذا الهاتف');
    await _register(t, prefs: {...me.prefs, group: on});
    if (group == 'stream') await push.follow(pushInfo?.topic ?? 'taqat_server', on);
  }

  Future<void> removePhone(String id) async {
    if (id == phoneId) return disablePush();
    await call((a) => a.removePhone(id: id));
    await loadPush();
  }

  Future<void> _tokenChanged(String token) async {
    if (!signedIn || phoneId == null) return;
    try {
      await _register(token);
    } catch (_) {} // tried again at the next start
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
