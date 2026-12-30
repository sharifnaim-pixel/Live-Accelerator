# المراقبة والإشعارات على الهاتف

السيرفر نفسه يراقب البث، ويرسل إشعاراً لتطبيق الملّاك ([monitor-app/](../monitor-app/README.md)) عبر Firebase Cloud Messaging. الإشعار يصل والتطبيق مغلق، لأن المراقبة ليست في الهاتف.

```
control.js ── watchdog.js (يقرر) ── push.js (يرسل) ──▶ Firebase ──▶ هواتف الملّاك
جهاز آخر   ── healthz-watch.js (السيرفر كله طافي) ──▶ Firebase ──▶ نفس الهواتف
```

بدون ملفات Firebase يعمل كل شيء كالمعتاد: البث لا يتأثر، والتنبيهات تُسجَّل وتظهر داخل التطبيق، لكن لا تُرسل إشعارات.

## متى يصل إشعار

| التنبيه | الشرط (الافتراضي) |
|---|---|
| 🔴 البث متوقف | البث مطلوب، ولا إطارات جديدة منذ 60 ثانية |
| 🔴 توقف تسجيل البث | مع التأخير فقط: لا تسجيل منذ 60 ثانية. يصل فوراً، قبل أن يصل الانقطاع إلى يوتيوب |
| ⏹️ أُوقف البث يدوياً | أحدهم ضغط إيقاف (فوراً) |
| 📷 انقطعت كاميرا القاعة | 120 ثانية بلا كاميرا، والبث شغّال |
| ⚠️ معدل الإطارات منخفض | أقل من 80% من الهدف لمدة 120 ثانية |
| ⚠️ معدل البت منخفض | أقل من 60% من الهدف لمدة 120 ثانية |
| 🔁 إعادة تشغيل متكررة | 5 مرات خلال 30 دقيقة (للمرمّز أو لشاشة المشاهد) |
| 🟠 السيرفر رجع بعد انقطاع | السيرفر كان مطفأً أكثر من 3 دقائق |
| 🟢 رجع … | انتهت المشكلة وبقي الوضع سليماً 30 ثانية |

- **إشعار واحد لكل مشكلة**، ثم إشعار "رجع". إعادة تشغيل الحاوية لا تكرر التنبيه.
- **فترة هدوء 10 دقائق** لنفس النوع: كاميرا تفصل وترجع كل دقيقة لا ترنّ كل مرة. إن بقيت مقطوعة بعد انتهاء الفترة يصل التنبيه.
- الحدود تُعدَّل من التطبيق (الإعدادات ← حدود التنبيه)، وتسري على كل الأجهزة.
- كل هاتف يختار الأنواع التي تصله.
- أول 90 ثانية بعد التشغيل لا تُحسب.

**معدل الإطارات والبت هنا لحظيان** (آخر 20 ثانية). أما `stats.fps` و`stats.bitrate` في `/api/status` ورسوم `/api/metrics` فهي أرقام ffmpeg، أي معدل من بداية التشغيل: بعد يوم من البث لا يظهر فيها هبوط مفاجئ إلا بعد ساعات. القيم اللحظية في `/api/status` ← `now`.

## إعداد Firebase (مرة واحدة، حوالي 10 دقائق)

ملف حساب الخدمة **سرّ**: من يملكه يرسل إشعارات باسمكم. ينقله إنسان مباشرة إلى السيرفر. لا يُرفع إلى git، ولا يُلصق في محادثة أو إيميل.

1. افتح [console.firebase.google.com](https://console.firebase.google.com) بحساب طاقات ← **Create a project**. ‏Google Analytics غير مطلوب.
2. **Add app ← Android**، واسم الحزمة بالضبط: `com.taqat.monitor`. نزّل `google-services.json`، وتجاوز باقي الخطوات.
3. ⚙️ **Project settings ← Service accounts ← Generate new private key**. ينزل ملف JSON.
4. تأكد من تبويب **Cloud Messaging** أن **Firebase Cloud Messaging API (V1)** مفعّل (Enabled).
5. من جهازك، انسخ الملفين إلى مجلد `deploy/data` على السيرفر بهذين الاسمين:

   ```bash
   scp ~/Downloads/<ملف-حساب-الخدمة>.json USER@SERVER:~/taqat-live-stream/deploy/data/firebase-service-account.json
   scp ~/Downloads/google-services.json USER@SERVER:~/taqat-live-stream/deploy/data/google-services.json
   ```

6. على السيرفر، ليقرأهما مستخدم البث وحده:

   ```bash
   chmod 600 ~/taqat-live-stream/deploy/data/firebase-service-account.json ~/taqat-live-stream/deploy/data/google-services.json
   ```

   يجب أن يكون مالك الملفين هو مالك مجلد `deploy/data`.
7. احذف ملف حساب الخدمة من مجلد التنزيلات على جهازك.
8. **لا حاجة لإعادة تشغيل ولا لبناء تطبيق جديد.** افتح التطبيق ← الإعدادات ← الإشعارات ← فعّلها ← **إرسال إشعار تجريبي**.

شكل الملفين (بقيم وهمية): [firebase-service-account.example.json](../deploy/firebase-service-account.example.json) و[google-services.example.json](../monitor-app/google-services.example.json).

**إن تسرّب ملف حساب الخدمة:** Google Cloud Console ← IAM ← Service Accounts ← Keys ← احذف المفتاح، ثم أنشئ غيره وكرر الخطوة 5.

## المراقب الخارجي: حين يطفئ السيرفر كله

السيرفر المطفأ لا يستطيع أن يخبر أحداً. لازم جهاز آخر يفحص `https://<النطاق>/healthz`. اختر واحداً، أو الاثنين.

### أ. UptimeRobot (الأسهل، بلا سيرفر آخر)

الإعداد في [DEPLOY.md، القسم 7](DEPLOY.md). التنبيه يصل عبر تطبيق UptimeRobot أو الإيميل، لا عبر تطبيق طاقات.

### ب. سكربت على جهاز آخر (التنبيه يصل في تطبيق طاقات نفسه)

[healthz-watch.js](../deploy/external-monitor/healthz-watch.js) يحتاج Node 18 أو أحدث على أي جهاز Linux يعمل دائماً، **غير سيرفر البث**:

```bash
mkdir -p ~/taqat-watch && cd ~/taqat-watch
curl -O https://raw.githubusercontent.com/sharifnaim-pixel/Live-Accelerator/main/deploy/external-monitor/healthz-watch.js
curl -O https://raw.githubusercontent.com/sharifnaim-pixel/Live-Accelerator/main/deploy/control/push.js
# ينقل إنسان ملف حساب الخدمة إلى هنا، ثم:
chmod 600 firebase-service-account.json
crontab -e
```

السطر في crontab (فحص كل دقيقة):

```
* * * * * cd ~/taqat-watch && HEALTH_URL=https://<النطاق>/healthz SERVICE_ACCOUNT=$HOME/taqat-watch/firebase-service-account.json node healthz-watch.js >> watch.log 2>&1
```

- يرسل بعد 3 فحوص فاشلة متتالية، مرة واحدة، ثم مرة عند الرجوع.
- إن ردّ السيرفر بأن البث متوقف (503) يسكت: السيرفر حيّ ويبلّغ بنفسه، فلا يصل التنبيه مرتين. إلا إن أُضيف `WATCH_STREAM=1` (القسم التالي).
- إن كان الجهاز نفسه بلا إنترنت لا يحسبها.
- يصل لكل هاتف مفعّل فيه تنبيه "البث متوقف" (موضوع FCM باسم `taqat_server`).

- تجربة حقيقية: `SERVICE_ACCOUNT=… node healthz-watch.js --test` يرسل إشعاراً لكل هاتف يتابع المراقب.

### مراقبة كاملة بلا أي وصول إلى السيرفر

حين لا يمكن تحديث سيرفر البث ولا وضع ملفات Firebase عليه، يكفي المراقب الخارجي وحده. أضف `WATCH_STREAM=1` إلى سطر crontab، وابنِ التطبيق بمعرّفات Firebase في داخله ([monitor-app/README.md](../monitor-app/README.md)). في التطبيق: الإعدادات ← الإشعارات ← فعّلها.

| التنبيه | متى يصل | من أين يُعرف |
|---|---|---|
| السيرفر لا يرد | 3 فحوص فاشلة (حوالي 3 دقائق) | لا رد من `/healthz` |
| البث متوقف | فحصان (حوالي دقيقتين) | `no frames` أو `encoder not running` |
| البث موقوف باليد | فحصان | `stopped from dashboard` |
| جودة ضعيفة | فحصان | `low fps`: متوسط ffmpeg منذ بدء البث، فالهبوط المفاجئ بعد أيام من التشغيل يتأخر ظهوره |
| رجوع الوضع الطبيعي | فحصان سليمان | `TAQAT_STREAM_OK` |

- **لا يُعرف من الخارج:** انقطاع كاميرا القاعة وحدها، ومعدل البت، وعدد مرات إعادة التشغيل. تظهر في التطبيق حين يُفتح.
- هذه التنبيهات تذهب إلى موضوع `taqat_watch`، ولا يتابعه إلا هاتف سيرفره لا يرسل بنفسه. حين يُحدَّث السيرفر ويُضبط عليه Firebase ينتقل التطبيق إليه وحده عند فتحه، فلا يصل التنبيه مرتين.
- إن انطفأ الجهاز الذي يعمل عليه المراقب توقفت المراقبة بلا تنبيه.

**مفتاح لا يُنقل بين الأجهزة:** بدل تنزيل ملف حساب الخدمة ونقله، أنشئ زوج مفاتيح على جهاز المراقب نفسه وارفع الشهادة العامة فقط: Google Cloud Console ← IAM ← Service Accounts ← Keys ← Add key ← **Upload existing key**.

## الـ API

كلها تحتاج جلسة دخول، والطلبات التي تغيّر شيئاً تحتاج `X-Taqat: 1`.

| الطلب | الوظيفة |
|---|---|
| `GET /api/alerts` | المشاكل القائمة، وآخر 200 تنبيه، والحدود |
| `POST /api/alerts/config` | تعديل الحدود، مثل `{"downAfter": 90}` |
| `GET /api/push` | هل Firebase جاهز، ومعرّفات التطبيق العامة، والأجهزة المسجلة (بلا رموزها) |
| `POST /api/push/devices` | تسجيل هاتف أو تعديل أنواعه: `{token, name, platform, prefs}` |
| `DELETE /api/push/devices` | حذف هاتف: `{id}` أو `{token}` |
| `POST /api/push/test` | إشعار تجريبي: `{id}` |

الهاتف الذي حذف التطبيق يُحذف من القائمة وحده عند أول إرسال. تغيير كلمة سر اللوحة **لا** يوقف إشعارات هاتف مسجّل: احذفه من قائمة الأجهزة في التطبيق.

## الاختبار على جهازك (بلا سيرفر ولا بث)

```bash
node --test deploy/test/*.test.js      # المنطق كله بساعة وهمية، ثوانٍ
SLOW=1 node --test deploy/test/delay.test.js   # التأخير والقطع مع ffmpeg الحقيقي، دقيقة
node deploy/test/e2e.js                # control.js الحقيقي مع ffmpeg وكاميرا وGoogle وهميين، أقل من دقيقتين
node deploy/test/fake-server.js 18080 --history    # سيرفر تجريبي لتشغيل التطبيق عليه (admin / taqat-test-1234)
```

## الملفات في `deploy/data/`

| الملف | المحتوى |
|---|---|
| `firebase-service-account.json` | مفتاح الإرسال، **سرّ** |
| `google-services.json` | معرّفات تطبيق Android العامة. لـ iOS: `GoogleService-Info.plist` |
| `push_devices.json` | الهواتف المسجلة ورموزها (صلاحية 600) |
| `watchdog.json` | الحدود والمشاكل القائمة وسجل التنبيهات |
