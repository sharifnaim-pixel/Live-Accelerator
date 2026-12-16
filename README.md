# TAQAT · منصة البث المباشر

شاشة بث TAQAT (المواهب والأرقام والدردشة والتبرعات)، وتشغيلها كبث يوتيوب لا ينقطع 24/7 من سيرفر.

## محتويات الريبو

| المسار | ماذا فيه |
|---|---|
| `viewer.html` و`viewer.js` | شاشة البث |
| `admin.html` | لوحة إدارة المحتوى |
| `server.js` | خادم الشاشة، يحفظ البيانات في `data.json` |
| `deploy/` | تشغيل البث على سيرفر: Docker وmediamtx وداشبورد التحكم وCaddy وسكربتات التجهيز والنشر |
| `.github/workflows/` | النشر التلقائي على السيرفر عند الدفع إلى main |
| `assets/back-soon.mp4` | فيديو "نعود قريباً" (مصدره في `deploy/back-soon/`) |
| `streaming-pc/` | جهاز القاعة: نفق الكاميرا وملفات OBS |
| `docs/` | دليل التشغيل والخطة والقرارات |

## تشغيل الشاشة محلياً

يحتاج Node.js فقط:

```
node server.js
```

- شاشة المشاهد: http://localhost:5177/viewer
- لوحة الإدارة: http://localhost:5177/admin

الخادم المحلي بلا تسجيل دخول، فلا تفتحه للإنترنت كما هو. للإنترنت استخدم `deploy/`.

## البث 24/7 من سيرفر

**لفريق طاقات: ابدأ من [docs/HANDOFF.md](docs/HANDOFF.md)**، فيه خطوات النقل بالترتيب وما الذي جُرّب.

- السيرفر والنشر التلقائي (GitHub Actions) والمراقبة: [docs/DEPLOY.md](docs/DEPLOY.md)
- نسخة اختبار بجانب البث: [docs/STAGING.md](docs/STAGING.md)
- جهاز القاعة: [streaming-pc/README.md](streaming-pc/README.md)
- الخطة: [docs/خطة VPS لبث يوتيوب لا ينقطع وواجهة البث.pdf](docs/) وقراراتها في [docs/phase1-decisions.md](docs/phase1-decisions.md)

لا تُرفع إلى git: `deploy/.env` و`deploy/data/` (مفاتيح البث وYouTube API) و`deploy/media/` و`streaming-pc/tunnel-config.cmd`.
