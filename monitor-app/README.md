# تطبيق مراقبة البث لملّاك طاقات

تطبيق Flutter (Android، وجاهز لـ iOS) يعرض حالة بث يوتيوب لحظة بلحظة، ويتحكم به، ويستقبل إشعارات حتى وهو مغلق.

| الصفحة | ما فيها |
|---|---|
| الرئيسية | شغّال / خطر / متوقف، ومدة التشغيل، والإطارات ومعدل البت مقابل الهدف، والكاميرا، والمشاهدون، ولقطة من الشاشة |
| الأداء | رسوم لساعة و24 ساعة و7 أيام. اسحب على الرسم لقراءة لحظة |
| السجل | التنبيهات، وكل أحداث السيرفر |
| التحكم | تشغيل البث وإيقافه، بتأكيد |
| الإعدادات | الإشعارات لكل نوع، وحدود التنبيه، والهواتف المسجلة، والمظهر |

المراقبة نفسها على السيرفر، لا في الهاتف: [docs/MONITOR.md](../docs/MONITOR.md).

## التثبيت على الهاتف

1. نزّل التطبيق من [صفحة التحميل](https://mahmoudsalemdev.github.io/taqat-monitor/) وافتح الملف. يطلب Android السماح بالتثبيت من هذا المصدر: اسمح.
2. ادخل بعنوان السيرفر، واسم المستخدم وكلمة السر أنفسهما للوحة التحكم.
3. الإعدادات ← **إشعارات هذا الهاتف** ← فعّلها ← **إرسال إشعار تجريبي**.

يحتاج Android 7 أو أحدث. الإشعارات تحتاج خدمات Google Play.

بعض الهواتف (Xiaomi وHuawei وOppo وغيرها) تمنع الإشعارات عن التطبيقات المغلقة لتوفير البطارية. إن لم يصل الإشعار التجريبي والتطبيق مغلق: إعدادات الهاتف ← التطبيقات ← بث طاقات ← البطارية ← **بلا قيود**، وفعّل التشغيل التلقائي.

## Firebase

**الأصل أن السيرفر يعطي التطبيق معرّفات Firebase.** بعد الدخول يستلم المعرّفات العامة، فنفس ملف APK يعمل مع مشروع Firebase الذي تنشئونه، بلا بناء جديد.

الخطوات واحدة واحدة: [docs/MONITOR.md ← إعداد Firebase](../docs/MONITOR.md#إعداد-firebase-مرة-واحدة-حوالي-10-دقائق). باختصار: مشروع Firebase، وتطبيق Android باسم `com.taqat.monitor`، ثم ملفان ينسخهما إنسان إلى `deploy/data/` على السيرفر.

لا تضع `google-services.json` هنا. هو في `.gitignore`، والمثال [google-services.example.json](google-services.example.json) لمعرفة الشكل فقط.

## التشغيل للتطوير

يحتاج Flutter 3.50 أو أحدث (Dart 3.14)، وAndroid SDK بمنصة 37، وJava 21.

```bash
cd monitor-app
flutter pub get
flutter run
```

**بلا سيرفر حقيقي:** شغّل `node deploy/test/fake-server.js 18080 --history` من جذر الريبو. من محاكي Android ادخل بالعنوان `http://10.0.2.2:18080` والمستخدم `admin` وكلمة السر `taqat-test-1234`.

```bash
flutter analyze
flutter test                                              # اختبار منها يشغّل control.js الحقيقي (يحتاج Node)
flutter test --update-goldens test/screens_test.dart      # صور كل الشاشات في test/screens/
```

## بناء APK

```bash
flutter build apk --release --target-platform android-arm64,android-arm
```

لتصل الإشعارات من [المراقب الخارجي](../docs/MONITOR.md#مراقبة-كاملة-بلا-أي-وصول-إلى-السيرفر) بلا أي إعداد على السيرفر، أضف `--dart-define-from-file=<ملف>.json` وفيه المعرّفات العامة من `google-services.json` (الملف خارج git):

```json
{"FIREBASE_API_KEY": "…", "FIREBASE_APP_ID": "1:…:android:…", "FIREBASE_SENDER_ID": "…", "FIREBASE_PROJECT_ID": "…"}
```

الناتج: `build/app/outputs/flutter-apk/app-release.apk`. لإصدار جديد ارفع `version` في `pubspec.yaml` (الرقم بعد `+` يجب أن يزيد)، ورقم الإصدار في `lib/ui/settings.dart`.

### التوقيع

Android يقبل التحديث فوق نسخة مثبّتة فقط إن كان **بنفس مفتاح التوقيع**. من يضيع المفتاح يضطر كل الملّاك لحذف التطبيق وتثبيته من جديد. احفظ نسخة منه في مكان آمن. لا يُرفع إلى git.

إنشاء مفتاح (مرة واحدة):

```bash
keytool -genkeypair -keystore ~/taqat-monitor.jks -storetype PKCS12 -alias taqat -keyalg RSA -keysize 4096 -validity 14600
```

ثم ملف `monitor-app/android/key.properties` (في `.gitignore`):

```
storeFile=/home/me/taqat-monitor.jks
storePassword=…
keyAlias=taqat
keyPassword=…
```

أو متغيرات البيئة `TAQAT_KEYSTORE` و`TAQAT_KEYSTORE_PASSWORD` و`TAQAT_KEY_ALIAS`. بدون مفتاح يُوقّع البناء بمفتاح debug، للتجربة فقط.

## iOS

الكود جاهز، ولم يُبنَ ولم يُجرّب: يحتاج جهاز Mac وحساب Apple Developer (99 دولاراً سنوياً).

1. Firebase ← Add app ← iOS بالمعرّف `com.taqat.monitor`. انسخ `GoogleService-Info.plist` إلى `deploy/data/` على السيرفر.
2. Apple Developer ← Keys ← مفتاح APNs، وارفعه في Firebase ← Project settings ← Cloud Messaging.
3. `open ios/Runner.xcworkspace` ← Signing & Capabilities ← اختر الفريق، وأضف **Push Notifications**.
4. `flutter build ipa`، ثم TestFlight.

## الكود

| الملف | الدور |
|---|---|
| `lib/api.dart` | طلبات السيرفر، والجلسة، ورسائل الأخطاء |
| `lib/models.dart` | قراءة الردود، ومتى يكون البث «شغّال» أو «خطر» أو «متوقف» |
| `lib/store.dart` | حالة التطبيق. الجلسة في Android Keystore، وكلمة السر لا تُحفظ |
| `lib/push.dart` | Firebase على الهاتف |
| `android/.../MonitorApp.kt` | يهيّئ Firebase حين يوقظ إشعارٌ التطبيقَ المغلق |
| `lib/ui/` | الصفحات |
| `tool/make_icons.sh` | يرسم الأيقونات من شعار طاقات |
