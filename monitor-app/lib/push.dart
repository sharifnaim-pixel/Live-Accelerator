// The token calls are marked deprecated in favour of Firebase installation ids, but remain the default way and what
// the server (deploy/control/push.js) sends to.
// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:material_ui/material_ui.dart' show Color;
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';

class PushException implements Exception {
  PushException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The phone's side of push notifications. The app logic only sees this, so the tests can replace it.
abstract class PushDevice {
  /// Called when a notification is tapped (also the one that opened the app).
  void Function()? onOpen;

  /// Firebase gave this phone a new address.
  void Function(String token)? onToken;

  String get platform;

  /// At app start: connect again if notifications were turned on before.
  Future<void> resume();

  /// Asks for permission and returns this phone's address. Throws [PushException] with a readable reason.
  Future<String> enable(PushInfo info);

  /// null when it is not on
  Future<String?> token();
  Future<void> disable(String topic);

  /// Alerts of the outside monitor come through topics, so their switch lives here. false: Google could not be reached.
  Future<bool> follow(String topic, bool on);
}

/// The Firebase project this APK was built with, if any: public identifiers, given to the build with
/// `--dart-define-from-file` (README). With them the outside monitor (deploy/external-monitor) reaches this phone even
/// when the stream's server knows nothing about notifications.
Map<String, String>? builtInFirebase() {
  const o = {'apiKey': String.fromEnvironment('FIREBASE_API_KEY'), 'appId': String.fromEnvironment('FIREBASE_APP_ID'), 'messagingSenderId': String.fromEnvironment('FIREBASE_SENDER_ID'), 'projectId': String.fromEnvironment('FIREBASE_PROJECT_ID')};
  return o.values.any((v) => v.isEmpty) ? null : o;
}

/// Firebase, set up at run time with the identifiers the server hands out after login, or else the built-in ones. So the
/// owners can connect their own project on the server without a new build.
/// On Android `MonitorApp.kt` repeats the set-up when a message wakes the closed app.
class FirebasePush extends PushDevice {
  static const optionsKey = 'firebase_options'; // MonitorApp.kt reads it as "flutter.firebase_options"
  static const _onKey = 'push_on';
  final _local = FlutterLocalNotificationsPlugin();
  bool _listening = false;

  @override
  String get platform => Platform.isIOS ? 'ios' : 'android';

  static const _channels = [
    AndroidNotificationChannel('taqat_critical', 'توقف البث', description: 'البث أو السيرفر متوقف', importance: Importance.max),
    AndroidNotificationChannel('taqat_warning', 'تحذيرات', description: 'الكاميرا والجودة وإعادة التشغيل', importance: Importance.high),
    AndroidNotificationChannel('taqat_info', 'رجوع الوضع الطبيعي', description: 'رجع البث أو الكاميرا', importance: Importance.defaultImportance),
  ];

  Future<void> _connect(Map<String, String> o) => Firebase.initializeApp(
      options: FirebaseOptions(apiKey: o['apiKey']!, appId: o['appId']!, messagingSenderId: o['messagingSenderId']!, projectId: o['projectId']!, iosBundleId: o['iosBundleId']));

  Future<void> _listen() async {
    if (_listening) return;
    _listening = true;
    await _local.initialize(
      settings: const InitializationSettings(
          android: AndroidInitializationSettings('ic_stat_taqat'),
          iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false)),
      onDidReceiveNotificationResponse: (_) => onOpen?.call(),
    );
    final android = _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    for (final c in _channels) {
      await android?.createNotificationChannel(c);
    }
    await FirebaseMessaging.instance.setForegroundNotificationPresentationOptions(alert: true, sound: true);
    FirebaseMessaging.instance.onTokenRefresh.listen((t) => onToken?.call(t));
    FirebaseMessaging.onMessageOpenedApp.listen((_) => onOpen?.call());
    // Android does not show a push while the app is open: show it here, the same way
    FirebaseMessaging.onMessage.listen((m) {
      final n = m.notification;
      if (n == null || !Platform.isAndroid) return;
      final c = _channels.firstWhere((c) => c.id == n.android?.channelId, orElse: () => _channels[1]);
      _local.show(
        id: 0,
        title: n.title,
        body: n.body,
        notificationDetails: NotificationDetails(
            android: AndroidNotificationDetails(c.id, c.name,
                tag: n.android?.tag, importance: c.importance, priority: Priority.high, color: const Color(0xFFF5B800), styleInformation: BigTextStyleInformation(n.body ?? ''))),
      );
    });
    if (await FirebaseMessaging.instance.getInitialMessage() != null) onOpen?.call();
  }

  @override
  Future<void> resume() async {
    final p = await SharedPreferences.getInstance(), saved = p.getString(optionsKey);
    if (p.getBool(_onKey) != true || saved == null) return;
    await _connect((jsonDecode(saved) as Map).cast<String, String>());
    await _listen();
    final t = await token();
    if (t != null) onToken?.call(t);
  }

  @override
  Future<String> enable(PushInfo info) async {
    final o = Platform.isIOS ? info.ios : info.android;
    if (o == null) throw PushException('ملف Firebase لهذا النوع من الأجهزة غير موجود على السيرفر');
    try {
      await _connect(o);
    } on FirebaseException {
      // another Firebase project than the one this run started with
      final p = await SharedPreferences.getInstance();
      await p.setString(optionsKey, jsonEncode(o));
      throw PushException('تغيّر مشروع Firebase على السيرفر. أغلق التطبيق تماماً وافتحه ثم فعّل الإشعارات');
    }
    await _listen();
    final s = await FirebaseMessaging.instance.requestPermission();
    if (s.authorizationStatus == AuthorizationStatus.denied) throw PushException('الإشعارات ممنوعة لهذا التطبيق. اسمح بها من إعدادات الهاتف ← التطبيقات ← بث طاقات');
    String? t;
    try {
      if (Platform.isIOS) {
        for (var i = 0; i < 10 && await FirebaseMessaging.instance.getAPNSToken() == null; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 500));
        }
      }
      t = await FirebaseMessaging.instance.getToken().timeout(const Duration(seconds: 30));
    } catch (_) {}
    if (t == null) throw PushException('تعذّر التسجيل في إشعارات Google. تأكد من الإنترنت ومن وجود خدمات Google Play على الهاتف');
    final p = await SharedPreferences.getInstance();
    await p.setString(optionsKey, jsonEncode(o));
    await p.setBool(_onKey, true);
    return t;
  }

  @override
  Future<String?> token() async {
    if (Firebase.apps.isEmpty) return null;
    try {
      return await FirebaseMessaging.instance.getToken().timeout(const Duration(seconds: 20));
    } catch (_) {
      return null;
    }
  }

  @override
  Future<bool> follow(String topic, bool on) async {
    if (Firebase.apps.isEmpty) return false;
    try {
      await (on ? FirebaseMessaging.instance.subscribeToTopic(topic) : FirebaseMessaging.instance.unsubscribeFromTopic(topic)).timeout(const Duration(seconds: 20));
      return true;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> disable(String topic) async {
    await (await SharedPreferences.getInstance()).setBool(_onKey, false);
    if (Firebase.apps.isEmpty) return;
    await follow(topic, false);
    try {
      // the address stops working at once, even if the server could not be told
      await FirebaseMessaging.instance.deleteToken().timeout(const Duration(seconds: 15));
    } catch (_) {}
  }
}
