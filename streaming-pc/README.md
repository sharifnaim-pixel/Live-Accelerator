# جهاز القاعة: الكاميرا إلى سيرفر البث

جهاز القاعة لا يبث ليوتيوب. يبعث الكاميرا والمايك فقط إلى سيرفر البث عبر نفق SSH، والسيرفر يضعها داخل شاشة TAQAT ويكمل البث. إذا طفي الجهاز أو انقطع الإنترنت، يبقى بث يوتيوب شغّالاً بدون الكاميرا.

## مرة واحدة

### 1. مفتاح SSH للسيرفر

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\taqat_stream"
```

أعطِ محتوى `taqat_stream.pub` لمسؤول السيرفر ليضيفه إلى `~/.ssh/authorized_keys`. جرّب الدخول مرة يدوياً لتقبل بصمة السيرفر:

```powershell
ssh -i "$env:USERPROFILE\.ssh\taqat_stream" ubuntu@SERVER_IP exit
```

### 2. إعداد النفق

انسخ `tunnel-config.example.cmd` إلى `tunnel-config.cmd` في نفس المجلد، وضع فيه عنوان السيرفر (ومسار المفتاح إن لزم).

شغّل `camera-tunnel.cmd` واتركه مفتوحاً. يعيد الاتصال وحده إذا انقطع الخط. لتشغيله مع إقلاع الجهاز، ضع اختصاراً له في `shell:startup`.

### 3. OBS

1. **الملف الشخصي:** Profile ← Import، واختر مجلد `obs/profile-TAQAT_Camera`، ثم Profile ← TAQAT Camera. فيه:
   - الوجهة: `rtmp://127.0.0.1:19350/`، والمفتاح `cam`.
   - الدقة: 720p و30 إطاراً، وx264 CBR 2500.
   - إعادة الاتصال التلقائي.
2. **المشاهد:** Scene Collection ← Import، واختر `obs/scenes/TAQAT_Camera.json`، ثم اختره.
3. **الكاميرا:** افتح خصائص مصدر الكاميرا واختر كاميرا الجهاز (المصدر مفرّغ عمداً).
4. **المايك:** تأكد من مصدر المايك في Audio Mixer.

## كل يوم

1. شغّل `camera-tunnel.cmd`.
2. افتح OBS واضغط **Start Streaming**.
3. في الداشبورد يظهر "📷 كاميرا OBS متصلة"، وتظهر الكاميرا على الشاشة خلال ثوانٍ.

## تشغيل تلقائي عند الإقلاع (المرحلة 7 من الخطة)

- اختصار لـ `camera-tunnel.cmd` في `shell:startup`.
- اختصار لـ OBS مع الخيار `--startstreaming` في `shell:startup`. الهدف مثلاً:
  `"C:\Program Files\obs-studio\bin\64bit\obs64.exe" --startstreaming --profile "TAQAT Camera" --collection "TAQAT Camera"`
  واجعل "Start in" هو `C:\Program Files\obs-studio\bin\64bit`.
