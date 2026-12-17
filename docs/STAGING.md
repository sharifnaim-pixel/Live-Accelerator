# نسخة الاختبار (Staging)

نسخة ثانية كاملة من شاشة البث ولوحة التحكم، على نفس السيرفر، لتجربة أي تعديل قبل أن يصل إلى البث الحقيقي.

| | البث الحقيقي | نسخة الاختبار |
|---|---|---|
| المجلد على السيرفر | `~/taqat-live-stream/deploy` | `~/taqat-staging/deploy` |
| الرابط | `live.<الدومين>` | `staging.<الدومين>` |
| الحاويات | `taqat-stream`، `taqat-mediamtx` | `taqat-staging-stream`، `taqat-staging-mediamtx` |
| منفذ لوحة التحكم (محلي) | 15177 | 15178 |
| منفذ RTMP (محلي) | 1935 | 1936 |
| منفذ WebRTC («شاشة البث») / Caddy | 8189 / 18889 | 8190 / 18890 |
| البيانات والصور | منفصلة | منفصلة (تعديلها لا يمس البث) |
| المعالج | حتى 3.5 نواة، أولوية عادية | نواة واحدة، أولوية منخفضة |

**تنبيه:** لا تضع مفتاح بث يوتيوب الحقيقي في نسخة الاختبار. لو بدأت البث منها بنفس المفتاح، تتصارع النسختان على نفس البث. للاختبار يكفي "معاينة الشاشة" في لوحة التحكم. وإن احتجت تجربة إرسال فعلية، فاستعمل مفتاح بث ثانياً غير مدرج (Unlisted).

## التركيب (مرة واحدة)

```bash
mkdir -p ~/taqat-staging && cd ~/taqat-staging
git clone <رابط الريبو> .          # أو انسخ الملفات
cd deploy
cp .env.example .env
nano .env
```

في `.env`:

```
STACK_NAME=taqat-staging
COMPOSE_PROJECT_NAME=taqat-staging
DASHBOARD_PORT=15178
RTMP_PORT=1936
STREAM_CPUS=1
STREAM_CPU_SHARES=256
WEBRTC_PUBLIC_IP=<IP السيرفر>
WEBRTC_PORT=8190
RTC_HTTP_PORT=18890
HOST_UID=<ناتج id -u>
YT_CHANNEL=
```

`COMPOSE_PROJECT_NAME` ضروري، لأن المجلدين اسمهما `deploy`. بدونه يظن Docker أنهما نفس المشروع.

```bash
mkdir -p data media
docker compose up -d --build
```

ثم أضف إلى `/etc/caddy/Caddyfile` نسخة من كتلة [Caddyfile.example](../deploy/caddy/Caddyfile.example)، باسم `staging.<الدومين>` والمنفذ `15178`، ومعها `X-Robots-Tag "noindex"` في `header`. بعدها شغّل `sudo systemctl reload caddy`. وأضف في DNS سجل A باسم `staging` يشير إلى IP السيرفر.

## التجربة ثم النقل للبث الحقيقي

1. حدّث نسخة الاختبار من الفرع الذي تريد تجربته، ثم:

   ```bash
   cd ~/taqat-staging/deploy && docker compose up -d --build
   ```

2. افتح `https://staging.<الدومين>` وجرّب: الشاشة، لوحة الإدارة `/admin`، الكاميرا (أرسل OBS إلى المنفذ 1936 عبر النفق).
3. إذا كان كل شيء سليماً، طبّق نفس الكود على البث الحقيقي:

   ```bash
   cd ~/taqat-live-stream/deploy && docker compose up -d --build
   ```

   تحديث البث الحقيقي يقطعه نحو 10 ثوانٍ، ثم يكمل وحده على نفس بث يوتيوب.
