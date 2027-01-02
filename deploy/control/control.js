// TAQAT stream controller: runs the TAQAT page in Chromium on a virtual screen,
// streams it with ffmpeg, and serves the control dashboard on :8080.
// It only listens inside the container; Caddy in front adds HTTPS. The login is our own (auth.js).
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const auth = require('./auth'), devices = require('./devices'), deviceSetup = require('./device-setup'), talent = require('./talent'), talentSync = require('./talent-sync'), calendar = require('./calendar');
const push = require('./push'), watchdog = require('./watchdog');
const delayLib = require('./delay'), { Joiner } = require('./flv');

const UI = path.join(__dirname, 'ui');
const DATA = '/app/data', MEDIA = '/app/taqat/media', CFG = path.join(DATA, 'stream.json');
const TAQAT = { host: '127.0.0.1', port: 5177 };
const MEDIA_EXT = /\.(mp4|webm|jpe?g|png)$/i;
const s3 = require('./s3');
// events and challenges for the screen, read from the accelerator website (agenda.js)
const agenda = require('./agenda').create({ dir: DATA, log: (...a) => console.log(new Date().toISOString(), ...a) });
setTimeout(() => { agenda.tick(); setInterval(agenda.tick, 60000).unref(); }, 15000).unref();
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- activity feed + history for the dashboard charts (kept in data/metrics.json) ----------
const METRICS = path.join(DATA, 'metrics.json');
const M = { minutes: [], events: [] };   // minutes: [t, live%, camera%, fps, kbps, viewers|null, chat]
try { Object.assign(M, JSON.parse(fs.readFileSync(METRICS, 'utf8'))); } catch {}
const saveMetrics = () => { try { fs.writeFileSync(METRICS + '.tmp', JSON.stringify(M)); fs.renameSync(METRICS + '.tmp', METRICS); } catch {} };
setInterval(saveMetrics, 5 * 60000).unref();
// kinds: live, stop, warn, camera, media, config, login, chat, device, members, booking
function event(kind, text) {
  M.events.push({ t: Date.now(), kind, text: String(text).slice(0, 160) });
  if (M.events.length > 300) M.events.splice(0, M.events.length - 300);
}

// ---------- persisted stream config ----------
// Output quality from deploy/.env (default 720p at 30 fps; the screen is drawn at 1920x1080 either way)
const OUT_FPS = [24, 25, 30, 50, 60].includes(+process.env.STREAM_FPS) ? +process.env.STREAM_FPS : 30;
const OUT_H = [720, 1080].includes(+process.env.STREAM_HEIGHT) ? +process.env.STREAM_HEIGHT : 720;
const BR_MAX = 20000, BR_DEFAULT = OUT_H === 1080 ? (OUT_FPS > 30 ? 12000 : 8000) : (OUT_FPS > 30 ? 6000 : 3500);
let cfg = { server: 'rtmps://a.rtmps.youtube.com:443/live2', key: '', want: false, bitrate: BR_DEFAULT,
  ytKey: '', ytChannel: process.env.YT_CHANNEL || '', ytVideo: '' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG, 'utf8')) }; } catch {}
if (!cfg.ytChannel && process.env.YT_CHANNEL) cfg.ytChannel = process.env.YT_CHANNEL;
talentSync.init(path.join(DATA, 'data.json'), path.join(DATA, 'talent_sync.json'), t => event('members', t));   // every morning: photos from Bright Gaza
devices.init(DATA);   // (re)writes data/stream_authorized_keys for the camera tunnel's sshd
// bookings: read from the TAQAT calendar's secret iCal address (dashboard → الحجوزات)
const fmtGaza = t => new Date(t).toLocaleString('ar', { timeZone: 'Asia/Gaza', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
push.init(DATA, log);   // the owners' app (monitor-app/): registered phones, Firebase
calendar.init(cfg.calIcs || '', b => event('booking', 'حجز جديد: ' + (b.name || b.email) + ' · ' + fmtGaza(b.start)));
const saveCfg = () => fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2), { mode: 0o600 });

// ---------- supervised child processes ----------
function supervise(name, cmd, args, opts = {}) {
  const p = { name, proc: null, startedAt: null, restarts: 0, tail: [], stopped: false, stats: {} };
  p.start = () => {
    p.stopped = false;
    const child = spawn(cmd, args(), { env: process.env, ...opts });
    p.proc = child; p.startedAt = Date.now();
    const onOut = d => {
      const s = d.toString();
      if (p.onData) p.onData(s);
      for (const line of s.split(/[\r\n]+/)) if (line.trim()) { p.tail.push(line.slice(0, 300)); if (p.tail.length > 40) p.tail.shift(); }
    };
    child.stdout.on('data', onOut); child.stderr.on('data', onOut);
    child.on('exit', code => {
      log(name, 'exited', code);
      if (name === 'ffmpeg') event(p.stopped ? 'stop' : 'warn', p.stopped ? 'توقف الإرسال إلى المنصة' : 'انقطع الإرسال (رمز ' + code + ')، يعاد التشغيل');
      if (name === 'recorder' && !p.stopped) event('warn', 'توقف تسجيل البث المتأخر (رمز ' + code + ')، يعاد تشغيله');
      if (name === 'chromium' && !p.stopped) event('warn', 'توقفت شاشة المشاهد، يعاد تشغيلها');
      if (p.proc === child) { p.proc = null; p.startedAt = null; }
      if (!p.stopped && (!p.shouldRun || p.shouldRun())) { p.restarts++; setTimeout(() => { if (!p.proc && !p.stopped) p.start(); }, 3000); }
    });
    log(name, 'started');
    if (p.onStart) p.onStart(child);
    // A new send to YouTube usually means a new broadcast: look for it again instead of keeping the old chat
    if (name === 'ffmpeg' && typeof ytNewBroadcast === 'function') ytNewBroadcast();
    if (name === 'ffmpeg') event('live', p.restarts ? 'عاد الإرسال إلى المنصة' : 'بدأ الإرسال إلى المنصة');
  };
  p.stop = () => { p.stopped = true; if (p.proc) { p.proc.kill('SIGINT'); const c = p.proc; setTimeout(() => c.exitCode === null && c.kill('SIGKILL'), 5000); } };
  return p;
}

const taqat = supervise('taqat', 'node', () => ['server.js'], { cwd: '/app/taqat' });

// The virtual 1920x1080 screen Chromium draws on and ffmpeg captures. Supervised here, not in entrypoint.sh:
// on 2026-12-18 the kernel killed it at the container's memory limit and nothing started it again.
const X_LOCK = '/tmp/.X99-lock', X_SOCK = '/tmp/.X11-unix/X99';
const xvfb = supervise('xvfb', 'Xvfb', () => {
  for (const f of [X_LOCK, X_SOCK]) try { fs.rmSync(f, { force: true }); } catch {}   // left behind when it was killed
  return [':99', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp', '-ac'];
});
const whenScreen = (fn, n = 0) => fs.existsSync(X_SOCK) || n >= 50 ? fn() : setTimeout(() => whenScreen(fn, n + 1), 100);
xvfb.onStart = () => {
  if (xvfb.restarts) event('warn', 'أعيد تشغيل الشاشة الافتراضية');
  // Chromium cannot outlive its screen: start it (again) once the new screen is up. ffmpeg restarts on its own.
  whenScreen(() => { if (chrome.proc) chrome.proc.kill('SIGKILL'); else if (!chrome.stopped) chrome.start(); });
};

// Xvfb's memory grows while Chromium runs (about 2 GB in two days). Past XVFB_MAX_MB, restart the screen and
// Chromium together: a few seconds of frozen picture instead of the kernel killing it at the container's limit.
const XVFB_MAX_MB = Math.max(300, +process.env.XVFB_MAX_MB || 3000);
const rssMb = pid => { try { return +fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m)[1] / 1024; } catch { return 0; } };
setInterval(() => {
  const mb = xvfb.proc ? rssMb(xvfb.proc.pid) : 0;
  if (mb > XVFB_MAX_MB) { log('xvfb uses', Math.round(mb), 'MB, restarting the screen'); xvfb.proc.kill('SIGTERM'); }
}, 60000).unref();

const chrome = supervise('chromium', 'chromium', () => [
  '--no-sandbox', '--kiosk', '--start-fullscreen', '--window-position=0,0', '--window-size=1920,1080',
  '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--noerrdialogs', '--disable-infobars', '--disable-translate', '--disable-features=Translate,MediaRouter',
  '--disable-session-crashed-bubble', '--disable-dev-shm-usage', '--password-store=basic', '--hide-scrollbars',
  '--lang=ar', '--accept-lang=ar', '--disable-component-update', '--check-for-update-interval=31536000',
  // served through this controller so the page can also ask /api/camera on the same origin
  '--user-data-dir=/tmp/chrome', 'http://localhost:8080/viewer'
]);

const bitrate = () => Math.max(1000, Math.min(BR_MAX, Number(cfg.bitrate) || BR_DEFAULT));
const CAPTURE = [
  '-thread_queue_size', '1024', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(OUT_FPS), '-video_size', '1920x1080', '-i', ':99.0',
  '-thread_queue_size', '1024', '-f', 'pulse', '-i', 'stream.monitor',
  ...(OUT_H === 1080 ? [] : ['-vf', 'scale=1280:720:flags=bicubic'])
];
const encoding = () => {
  const br = bitrate();
  return [
    '-r', String(OUT_FPS),
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-b:v', `${br}k`, '-maxrate', `${br}k`, '-bufsize', `${br * 2}k`, '-g', String(OUT_FPS * 2), '-keyint_min', String(OUT_FPS * 2), '-sc_threshold', '0', '-x264-params', 'nal-hrd=cbr:force-cfr=1',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'
  ];
};

// ---------- the delay between the hall and YouTube, and cutting (delay.js) ----------
// Off: ffmpeg captures, encodes and sends, as always. On: "recorder" captures and encodes to files, and
// ffmpeg only sends them, `minutes` later.
const delay = delayLib.create({
  dir: path.join(DATA, 'delay'), backSoon: '/app/taqat/assets/back-soon.mp4', log,
  profile: () => ({ id: `${OUT_H}p${OUT_FPS}b${bitrate()}`, encode: encoding(), width: OUT_H === 1080 ? 1920 : 1280, height: OUT_H, fps: OUT_FPS, kbps: bitrate() }),
  // the break playlist (الوسائط والاستراحة), as saved for the screen
  playlist: () => {
    try {
      return (JSON.parse(fs.readFileSync(path.join(DATA, 'data.json'), 'utf8')).list || []).filter(i => i && /^media\/[^/\\]+$/.test(i.url))
        .map(i => ({ src: path.join(MEDIA, i.url.slice(6)), type: i.type === 'video' ? 'video' : 'image', dur: i.dur }));
    } catch { return []; }
  }
});
const ffmpeg = supervise('ffmpeg', 'ffmpeg', () => {
  const to = ['-f', 'flv', cfg.server.replace(/\/+$/, '') + '/' + cfg.key];
  return delay.minutes ? ['-hide_banner', '-loglevel', 'warning', '-stats', '-re', '-f', 'flv', '-i', 'pipe:0', '-c', 'copy', ...to]
    : ['-hide_banner', '-loglevel', 'warning', '-stats', ...CAPTURE, ...encoding(), ...to];
});
const recorder = supervise('recorder', 'ffmpeg', () => delay.recorderArgs(CAPTURE));
recorder.shouldRun = () => delay.minutes > 0 && cfg.want && !!cfg.key;
recorder.onData = s => delay.onRecorderData(s);
const recording = () => !delay.minutes || Date.now() - Math.max(delay.recordedAt(), recorder.startedAt || 0) < 15000;
const delayTick = () => {
  if (recorder.shouldRun()) { if (!recorder.proc) recorder.start(); } else if (recorder.proc && !recorder.stopped) recorder.stop();
  delay.prune(); delay.buildFillers();
};
setTimeout(() => { delayTick(); setInterval(delayTick, 5000).unref(); }, 8000).unref();   // after the screen is up, like the sender
// stop the sender and start it again with its new settings
function resend() {
  if (!ffmpeg.proc) return;
  ffmpeg.stop();
  let tries = 0;
  const again = () => ffmpeg.proc && tries++ < 20 ? setTimeout(again, 500) : ffmpeg.shouldRun() && !ffmpeg.proc && ffmpeg.start();
  setTimeout(again, 500);
}
// Turning the delay on: YouTube keeps the direct picture until «نعود قريباً» is ready to cover the wait
let delayStarting = false;
function setDelay(minutes) {
  const was = delay.minutes; delay.setMinutes(minutes);
  if (was === delay.minutes) return;
  event('config', delay.minutes ? 'تأخير يوتيوب عن الواقع: ' + watchdog.span(delay.delayMs()) : 'أُلغي تأخير البث');
  if (delay.minutes && was) return;
  delayTick();
  if (!delay.minutes) { delayStarting = false; return resend(); }
  if (!ffmpeg.proc) return;
  delayStarting = true;
  const t = Date.now(), go = () => {
    if (!delay.minutes || !delayStarting) return;
    if (!delay.status().filler.ready && Date.now() - t < 180000) return setTimeout(go, 500);
    delayStarting = false; resend();
  };
  go();
}
const delayStatus = () => ({ ...delay.status(), starting: delayStarting, recording: !!recorder.proc && recording() });

// Watching a waiting moment in the dashboard: one picture, or a short light clip with sound. One of each at a time.
const busy = {};
function delayMedia(res, kind, t) {
  const segs = delay.segmentsAt(t, kind === 'clip' ? 20000 : 1);
  if (!segs.length) return send(res, 404, { error: 'لا يوجد تسجيل لهذه اللحظة' });
  if (busy[kind]) return send(res, 429, { error: 'انتظر لحظة' });
  let input; const j = new Joiner();
  try { input = Buffer.concat(segs.map(s => j.add(fs.readFileSync(s.file)).data)); } catch { return send(res, 404, { error: 'لا يوجد تسجيل لهذه اللحظة' }); }
  busy[kind] = true;
  const at = (Math.max(0, Math.min(t - segs[0].start, segs[0].ms - 100)) / 1000).toFixed(2);
  const f = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'flv', '-i', 'pipe:0', ...(kind === 'clip'
    ? ['-vf', 'scale=-2:360', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-threads', '1', '-c:a', 'aac', '-b:a', '64k', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
    : ['-ss', at, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '6', '-f', 'image2', '-c:v', 'mjpeg']), 'pipe:1']);
  const chunks = [], kill = setTimeout(() => f.kill('SIGKILL'), 20000);
  f.stdin.on('error', () => {}); f.stdin.end(input); f.stderr.resume();
  f.stdout.on('data', c => chunks.push(c));
  const done = ok => { clearTimeout(kill); busy[kind] = false; if (!res.headersSent) ok && chunks.length ? send(res, 200, Buffer.concat(chunks), kind === 'clip' ? 'video/mp4' : 'image/jpeg') : send(res, 500, { error: 'تعذّر عرض هذه اللحظة' }); };
  f.on('error', () => done(false)); f.on('close', code => done(code === 0));
}
ffmpeg.shouldRun = () => cfg.want && !!cfg.key;
const meter = new watchdog.Meter();   // real fps/kbps of the last seconds (ffmpeg's own numbers are averages since its start)
ffmpeg.onStart = child => { meter.reset(); if (delay.minutes) delay.feed(child).catch(e => log('delay:', e.message)); };
ffmpeg.onData = s => {
  meter.feed(s);
  const m = s.match(/fps=\s*([\d.]+).*bitrate=\s*([\d.]+\w+\/s).*speed=\s*([\d.]+x)/);
  if (m) ffmpeg.stats = { fps: +m[1], bitrate: m[2], speed: m[3], at: Date.now() };
};
// never leak the stream key into the dashboard log
const cleanTail = t => t.map(l => cfg.key ? l.split(cfg.key).join('****') : l);

// ---------- camera relay (mediamtx) ----------
const CAM_API = 'http://mediamtx:9997/v3/paths/get/cam';
const CAM_URL = 'http://mediamtx:8888/cam/?controls=false&muted=false&autoplay=true&playsinline=true';
let camera = { ready: false, since: null, tracks: [] };
// A frozen OBS or a dead network can keep the RTMP connection open with no data in it: mediamtx still says
// ready. So the camera counts as connected only while its bytes keep growing (the screen then shows the
// «نعود قريباً» list within about 6 s instead of a frozen picture).
const CAM_STALL_MS = 6000;
let camBytes = 0, camGrew = 0;
async function pollCamera() {
  try {
    const r = await fetch(CAM_API, { signal: AbortSignal.timeout(2000) });
    const j = r.ok ? await r.json() : {};
    let ready = !!j.ready;
    if (typeof j.bytesReceived === 'number') {
      if (j.bytesReceived !== camBytes) { camBytes = j.bytesReceived; camGrew = Date.now(); }
      ready = ready && Date.now() - camGrew < CAM_STALL_MS;
    }
    if (ready !== camera.ready) { log('camera', ready ? 'connected' : 'disconnected'); event('camera', ready ? 'اتصلت كاميرا القاعة' : 'انقطعت كاميرا القاعة'); }
    camera = { ready, since: ready ? (camera.since || Date.now()) : null, tracks: j.tracks || [] };
  } catch { camera = { ready: false, since: null, tracks: [] }; }
}
setInterval(pollCamera, 2000); pollCamera();

// ---------- hall camera for a browser outside the server ----------
// Guests no longer join here: they are in a Zoom/Meet call shared on the hall PC, so they arrive inside OBS's picture.
// "hall" = the hall camera with Opus audio over WebRTC, for the screen opened from the dashboard («شاشة البث»),
// where the HLS address inside the server can't be reached. Read with the hall token through Caddy /rtc/.
const crypto = require('crypto');
const newToken = n => crypto.randomBytes(n).toString('base64url');
if (!cfg.hallToken) { cfg.hallToken = newToken(24); saveCfg(); }
// Muted, because a browser only autoplays muted video.
const RTC_PUBLIC = p => `/rtc/${p}/?t=${encodeURIComponent(cfg.hallToken)}&controls=false&muted=true&autoplay=true&playsinline=true`;
let readyPaths = new Set();
async function pollPaths() {
  try {
    const r = await fetch('http://mediamtx:9997/v3/paths/list?itemsPerPage=100', { signal: AbortSignal.timeout(2000) });
    const j = r.ok ? await r.json() : {};
    readyPaths = new Set((j.items || []).filter(i => i.ready).map(i => i.name));
  } catch { readyPaths = new Set(); }
}
setInterval(pollPaths, 2000); pollPaths();

// "hall" relay: copy the hall camera's video, turn its AAC audio into Opus (WebRTC needs Opus). Light on CPU.
const relay = supervise('relay', 'ffmpeg', () => [
  '-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer', '-flags', 'low_delay',
  '-i', 'rtmp://mediamtx:1935/cam',
  '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '96k', '-ar', '48000', '-ac', '2',
  '-f', 'rtsp', '-rtsp_transport', 'tcp', 'rtsp://mediamtx:8554/hall'
]);
relay.shouldRun = () => camera.ready;
setInterval(() => {
  if (camera.ready && !relay.proc) relay.start();
  else if (!camera.ready && relay.proc) relay.stop();
}, 3000);

// mediamtx asks here before every publish/read (authMethod: http). Allowed:
// - anything from inside this container (the screen's Chromium, the relay)
// - RTMP publish of "cam": RTMP is bound to 127.0.0.1 on the host, so it only comes through the SSH tunnel
// - reading "hall" over WebRTC with the hall token (the screen opened from the dashboard)
const os = require('os'), dns = require('dns').promises;
const selfIPs = () => new Set(Object.values(os.networkInterfaces()).flat().map(i => i.address));
let mtxIP = null;
async function mtxAuth(req, res) {
  if (!mtxIP) mtxIP = await dns.lookup('mediamtx').then(r => r.address).catch(() => null);
  const from = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (from !== mtxIP) return send(res, 403, { error: 'forbidden' });
  const b = await readJson(req).catch(() => ({}));
  const ip = String(b.ip || '').replace(/^::ffff:/, ''), p = String(b.path || ''), proto = b.protocol;
  const t = new URLSearchParams(String(b.query || '')).get('t') || '';
  const ok =
    selfIPs().has(ip) ||
    (b.action === 'publish' && p === 'cam' && proto === 'rtmp') ||
    (b.action === 'read' && proto === 'webrtc' && t === cfg.hallToken && p === 'hall');
  if (!ok && b.action !== 'read') log('mtx-auth denied', b.action, p, proto, ip);
  return send(res, ok ? 200 : 401, { ok });
}

// ---------- YouTube live chat (official Data API v3, needs an API key) ----------
// Quota: default 10,000 units/day. chat poll = 5 units, so polling every ~8s costs ~2,250 units/hour.
const YT = 'https://www.googleapis.com/youtube/v3/';
const yt = { videoId: null, chatId: null, page: null, msgs: [], alerts: [], viewers: null, likes: null,
  error: null, nextTry: 0, lastSearch: 0, statsAt: 0, primed: false };
const ytGet = async (path, params) => {
  const u = new URL(YT + path);
  for (const [k, v] of Object.entries({ ...params, key: cfg.ytKey })) u.searchParams.set(k, v);
  const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || r.status); e.reason = e.message; throw e; }
  return j;
};
const videoFromInput = s => { const m = String(s || '').match(/(?:v=|youtu\.be\/|live\/|^)([\w-]{11})(?:[?&#/]|$)/); return m ? m[1] : null; };
// The channel's newest uploads (live broadcasts included) → the one whose chat is open now
async function ytFindLive() {
  const pl = await ytGet('playlistItems', { part: 'contentDetails', playlistId: 'UU' + cfg.ytChannel.slice(2), maxResults: 5 });
  const ids = (pl.items || []).map(i => i.contentDetails && i.contentDetails.videoId).filter(Boolean);
  if (!ids.length) return null;
  const v = await ytGet('videos', { part: 'liveStreamingDetails', id: ids.join(',') });
  const live = (v.items || []).find(i => i.liveStreamingDetails && i.liveStreamingDetails.activeLiveChatId && !i.liveStreamingDetails.actualEndTime);
  return live ? live.id : null;
}
// After ffmpeg (re)starts: re-detect the live video soon (only when it was found automatically)
function ytNewBroadcast() { if (!videoFromInput(cfg.ytVideo)) { ytReset(); yt.lastSearch = 0; yt.nextTry = Date.now() + 20000; } }
function ytReset() { Object.assign(yt, { videoId: null, chatId: null, page: null, primed: false, viewers: null, likes: null }); }

async function ytTick() {
  let wait = 8000;
  try {
    if (!cfg.ytKey) { yt.error = null; ytReset(); return; }
    if (Date.now() < yt.nextTry) return;
    // 1) which video is live: the link set in the dashboard, else find it on the channel by itself.
    //    A new broadcast shows up in the channel's uploads list within seconds, while search can lag
    //    many minutes, so check the latest uploads every 30s (2 units) and use search only rarely (100 units).
    if (!yt.videoId) {
      const manual = videoFromInput(cfg.ytVideo);
      if (manual) yt.videoId = manual;
      else if (cfg.ytChannel && ffmpeg.proc && Date.now() - yt.lastSearch > 30000) {
        yt.lastSearch = Date.now();
        yt.videoId = await ytFindLive();
        if (!yt.videoId && Date.now() - (yt.lastDeep || 0) > 15 * 60000) {
          yt.lastDeep = Date.now();
          const s = await ytGet('search', { part: 'id', channelId: cfg.ytChannel, eventType: 'live', type: 'video', maxResults: 1 });
          yt.videoId = s.items && s.items[0] && s.items[0].id.videoId || null;
        }
        if (!yt.videoId) { yt.error = 'تبحث عن البث على القناة…'; return; }
        yt.error = null; yt.statsAt = 0;
      } else return;
    }
    // 2) chat id + viewers/likes (1 unit, refreshed every minute)
    if (!yt.chatId || Date.now() - yt.statsAt > 60000) {
      const v = await ytGet('videos', { part: 'liveStreamingDetails,statistics', id: yt.videoId });
      const it = v.items && v.items[0];
      yt.statsAt = Date.now();
      if (!it || !it.liveStreamingDetails || !it.liveStreamingDetails.activeLiveChatId || it.liveStreamingDetails.actualEndTime) {
        yt.error = 'الفيديو ليس بثاً مباشراً نشطاً'; ytReset(); yt.nextTry = Date.now() + (cfg.ytVideo ? 60000 : 5000); return;
      }
      if (yt.chatId !== it.liveStreamingDetails.activeLiveChatId) { if (!yt.chatId) event('chat', 'اتصلت دردشة يوتيوب بالبث'); yt.chatId = it.liveStreamingDetails.activeLiveChatId; yt.page = null; yt.primed = false; }
      yt.viewers = it.liveStreamingDetails.concurrentViewers ? +it.liveStreamingDetails.concurrentViewers : null;
      yt.likes = it.statistics && it.statistics.likeCount ? +it.statistics.likeCount : null;
    }
    // 3) new chat messages
    const c = await ytGet('liveChat/messages', { liveChatId: yt.chatId, part: 'snippet,authorDetails', maxResults: 200, ...(yt.page ? { pageToken: yt.page } : {}) });
    yt.page = c.nextPageToken;
    wait = Math.max(8000, c.pollingIntervalMillis || 0);
    const fresh = (c.items || []).map(m => {
      const s = m.snippet || {}, a = m.authorDetails || {}, sc = s.superChatDetails || s.superStickerDetails;
      return { id: m.id, p: 'yt', w: a.displayName || '', t: (sc && sc.userComment) || s.displayMessage || '', at: Date.parse(s.publishedAt) || Date.now(),
        sc: sc ? sc.amountDisplayString : null };
    }).filter(m => m.w && (m.t || m.sc));
    // On the first read keep only the last few, so an old backlog doesn't flood the screen
    const take = yt.primed ? fresh : fresh.slice(-5);
    yt.primed = true;
    for (const m of take) {
      if (yt.msgs.some(x => x.id === m.id)) continue;   // already shown (e.g. re-read after a restart)
      yt.msgs.push(m); sampler.chat++;
      if (m.sc) { yt.alerts.push({ id: m.at + m.id, name: m.w, amt: m.sc, text: m.t }); event('chat', 'سوبر تشات من ' + m.w + ': ' + m.sc); }
    }
    yt.msgs = yt.msgs.slice(-30); yt.alerts = yt.alerts.slice(-5);
    yt.error = null;
  } catch (e) {
    yt.error = e.reason || e.message;
    if (/quota/i.test(yt.error)) { yt.error = 'انتهت حصة YouTube API اليومية'; yt.nextTry = Date.now() + 30 * 60000; }
    else if (/liveChatEnded|liveChatNotFound|forbidden/i.test(yt.error)) { ytReset(); yt.lastSearch = 0; yt.nextTry = Date.now() + 5000; }
    else if (/keyInvalid|badRequest/i.test(yt.error)) { yt.error = 'مفتاح YouTube API غير صالح'; yt.nextTry = Date.now() + 5 * 60000; }
    else wait = 20000;
  } finally { setTimeout(ytTick, wait); }
}
setTimeout(ytTick, 5000);

taqat.start();
xvfb.start();   // Chromium starts once the screen is up (xvfb.onStart)
setTimeout(() => { if (ffmpeg.shouldRun()) ffmpeg.start(); }, 8000);

// ---------- http helpers ----------
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readJson = req => new Promise((ok, bad) => {
  let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); });
  req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { bad(e); } });
});
const safeName = n => {
  n = path.basename(String(n || '')).replace(/[^\w\-. ؀-ۿ]/g, '_').trim();
  return n && !n.startsWith('.') && MEDIA_EXT.test(n) ? n : null;
};
// ---------- media library in an S3 bucket (optional) ----------
const s3conf = () => cfg.s3 && cfg.s3.bucket && cfg.s3.accessKey && cfg.s3.secret ? cfg.s3 : null;
const storageInfo = () => ({ configured: !!s3conf(), bucket: cfg.s3 && cfg.s3.bucket || '', region: cfg.s3 && cfg.s3.region || '', prefix: cfg.s3 && cfg.s3.prefix || '' });
const S3_MAX = 4e9;
function proxy(req, res) {
  const headers = { ...req.headers, host: 'localhost:5177' };
  delete headers.authorization;
  const p = http.request({ ...TAQAT, method: req.method, path: req.url, headers }, r => {
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  p.on('error', () => send(res, 502, { error: 'taqat server not ready' }));
  req.pipe(p);
}
function preview(res) {
  const f = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', '1920x1080', '-i', ':99.0',
    '-frames:v', '1', '-vf', 'scale=960:-1', '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1']);
  const chunks = []; f.stdout.on('data', c => chunks.push(c));
  f.on('exit', code => code === 0 ? send(res, 200, Buffer.concat(chunks), 'image/jpeg') : send(res, 500, { error: 'preview failed' }));
}
const status = () => ({
  live: !!ffmpeg.proc, want: cfg.want, hasKey: !!cfg.key, storage: storageInfo(), server: cfg.server, bitrate: cfg.bitrate,
  quality: { height: OUT_H, fps: OUT_FPS, bitrateDefault: BR_DEFAULT, bitrateMax: BR_MAX },
  since: ffmpeg.startedAt, restarts: ffmpeg.restarts,
  stats: ffmpeg.stats.at && Date.now() - ffmpeg.stats.at < 10000 ? ffmpeg.stats : null,
  viewer: !!chrome.proc, taqat: !!taqat.proc, camera,
  youtube: { hasKey: !!cfg.ytKey, channel: cfg.ytChannel, video: cfg.ytVideo, liveVideo: yt.videoId, connected: !!yt.chatId,
    viewers: yt.viewers, likes: yt.likes, messages: yt.msgs.length, error: yt.error }, log: cleanTail(ffmpeg.tail).slice(-12),
  now: { ...meter.read(), flowing: !!ffmpeg.proc && meter.flowing() }, alerts: dog.active(), delay: delayStatus()
});

// ---------- samples every 5s → last hour in memory, per-minute history for 14 days ----------
const kbpsOf = s => { const m = String(s || '').match(/([\d.]+)\s*(k|m)?bits/i); return m ? +m[1] * (/m/i.test(m[2] || '') ? 1000 : 1) : 0; };
const sampler = { recent: [], cur: null, chat: 0 };
function sample() {
  const now = Date.now(), st = ffmpeg.stats.at && now - ffmpeg.stats.at < 10000 ? ffmpeg.stats : null;
  const s = [now, ffmpeg.proc && st ? 1 : 0, camera.ready ? 1 : 0, st ? st.fps : 0, st ? Math.round(kbpsOf(st.bitrate)) : 0, yt.viewers];
  sampler.recent.push(s); if (sampler.recent.length > 720) sampler.recent.shift();
  const minute = Math.floor(now / 60000) * 60000;
  if (sampler.cur && sampler.cur.t !== minute) {
    const c = sampler.cur, n = c.n || 1;
    M.minutes.push([c.t, Math.round(c.live / n * 100), Math.round(c.cam / n * 100), +(c.fps / n).toFixed(1), Math.round(c.kbps / n), c.viewers, sampler.chat]);
    sampler.chat = 0; sampler.cur = null;
    const keep = now - 14 * 864e5; while (M.minutes.length && M.minutes[0][0] < keep) M.minutes.shift();
  }
  if (!sampler.cur) sampler.cur = { t: minute, n: 0, live: 0, cam: 0, fps: 0, kbps: 0, viewers: null };
  const c = sampler.cur; c.n++; c.live += s[1]; c.cam += s[2]; c.fps += s[3]; c.kbps += s[4];
  if (s[5] != null) c.viewers = Math.max(c.viewers || 0, s[5]);
}
setInterval(sample, 5000);

// ---------- alerts to the owners' phones (watchdog.js decides, push.js sends) ----------
// Wrapped so that nothing in here can ever stop the stream.
const dog = watchdog.create({ file: path.join(DATA, 'watchdog.json'), log, notify: n => { log('alert', n.kind, n.phase); return push.notify(n); } });
setInterval(() => {
  try {
    dog.tick({ want: cfg.want && !!cfg.key, running: !!ffmpeg.proc, flowing: meter.flowing() && recording(), late: !recording(), ...meter.read(), camera: camera.ready,
      targetFps: OUT_FPS, targetKbps: Number(cfg.bitrate) || BR_DEFAULT, restarts: { ffmpeg: ffmpeg.restarts, chromium: chrome.restarts, recorder: recorder.restarts } });
  } catch (e) { log('watchdog error', e.message); }
}, 5000).unref();

// The dashboard's charts: one time range, bucketed so a chart never gets more than ~360 points
const RANGES = { '1h': 36e5, '24h': 864e5, '7d': 7 * 864e5, '14d': 14 * 864e5 };
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function metrics(range) {
  range = RANGES[range] ? range : '24h';
  const span = RANGES[range], now = Date.now(), from = now - span;
  let points, step;
  if (range === '1h') {
    step = 5000;
    points = sampler.recent.filter(s => s[0] >= from).map(s => ({ t: s[0], live: s[1] * 100, cam: s[2] * 100, fps: s[3], kbps: s[4], viewers: s[5], chat: null }));
  } else {
    step = range === '24h' ? 5 * 60000 : range === '7d' ? 30 * 60000 : 60 * 60000;
    const buckets = new Map();
    for (const m of M.minutes) {
      if (m[0] < from) continue;
      const k = Math.floor(m[0] / step) * step, b = buckets.get(k) || { t: k, n: 0, live: 0, cam: 0, fps: 0, kbps: 0, viewers: null, chat: 0 };
      b.n++; b.live += m[1]; b.cam += m[2]; b.fps += m[3]; b.kbps += m[4]; b.chat += m[6] || 0;
      if (m[5] != null) b.viewers = Math.max(b.viewers || 0, m[5]);
      buckets.set(k, b);
    }
    points = [...buckets.values()].sort((a, b) => a.t - b.t).map(b => ({ t: b.t, live: Math.round(b.live / b.n), cam: Math.round(b.cam / b.n),
      fps: +(b.fps / b.n).toFixed(1), kbps: Math.round(b.kbps / b.n), viewers: b.viewers, chat: b.chat }));
  }
  // uptime per day, last 14 days: share of the minutes the server recorded that day that were on air
  const days = new Map();
  for (const m of M.minutes) {
    const k = dayKey(m[0]), d = days.get(k) || { n: 0, live: 0, cam: 0, peak: null, chat: 0 };
    d.n++; d.live += m[1]; d.cam += m[2]; d.chat += m[6] || 0; if (m[5] != null) d.peak = Math.max(d.peak || 0, m[5]);
    days.set(k, d);
  }
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const k = dayKey(now - i * 864e5), d = days.get(k);
    daily.push(d ? { day: k, uptime: Math.round(d.live / d.n), camera: Math.round(d.cam / d.n), minutes: d.n, peak: d.peak, chat: d.chat }
      : { day: k, uptime: null, camera: null, minutes: 0, peak: null, chat: 0 });
  }
  const on = points.filter(p => p.live > 0), avg = (a, f) => a.length ? a.reduce((x, p) => x + p[f], 0) / a.length : null;
  const totals = {
    uptime: points.length ? Math.round(avg(points, 'live')) : null,
    camera: points.length ? Math.round(avg(points, 'cam')) : null,
    peakViewers: points.reduce((a, p) => p.viewers != null ? Math.max(a || 0, p.viewers) : a, null),
    avgKbps: on.length ? Math.round(avg(on, 'kbps')) : null,
    avgFps: on.length ? +avg(on, 'fps').toFixed(1) : null,
    chat: range === '1h' ? null : points.reduce((a, p) => a + (p.chat || 0), 0),
    drops: M.events.filter(e => e.t >= from && e.kind === 'warn').length
  };
  return { range, from, to: now, step, points, daily, totals, events: M.events.slice(-60).reverse(),
    target: { fps: OUT_FPS, kbps: Number(cfg.bitrate) || BR_DEFAULT } };
}

// ---------- routes ----------
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  // Every state-changing API call must carry this header: browsers can't add it cross-site without CORS, which blocks CSRF.
  if (p.startsWith('/api/') && req.method !== 'GET' && req.headers['x-taqat'] !== '1') return send(res, 403, { error: 'forbidden' });
  try {
    // mediamtx asks here before every publish/read; mtxAuth checks the caller's IP itself
    if (p === '/mtx-auth' && req.method === 'POST') return mtxAuth(req, res);
    // ----- login (our own page; Caddy no longer asks for a password) -----
    if (p === '/login') {
      if (auth.session(req)) { res.writeHead(302, { Location: '/admin' }); return res.end(); }
      return send(res, 200, fs.readFileSync(path.join(UI, 'login.html')), 'text/html');
    }
    if (p === '/api/login' && req.method === 'POST') {
      const r = auth.login(req, await readJson(req).catch(() => ({})));
      if (r.cookie) res.setHeader('Set-Cookie', r.cookie);
      if (r.status === 200) event('login', 'دخول إلى اللوحة باسم ' + r.body.user);
      return send(res, r.status, r.body);
    }
    // a device registers itself with the one-time code of the setup file it was given (no login: the code is the proof)
    if (p === '/api/devices/enroll' && req.method === 'POST') {
      const b = await readJson(req).catch(() => ({}));   // never logged
      if (!deviceSetup.valid(b.token)) return send(res, 403, { error: 'رمز ملف التجهيز غير صالح أو انتهت مدته (30 دقيقة). نزّل ملفاً جديداً من اللوحة' });
      try {
        const d = devices.add({ name: b.name, key: b.key });
        deviceSetup.use(b.token);
        log('stream device added by setup file', d.name, d.fingerprint); event('device', 'أُضيف جهاز بث بملف التجهيز: ' + d.name + ' (' + d.fingerprint.slice(0, 19) + '…)');
        return send(res, 201, d);
      } catch (e) {
        if (e instanceof devices.KeyError) return send(res, 400, { error: e.message });
        log('stream devices: cannot save', e.message); return send(res, 500, { error: 'تعذّر حفظ الجهاز على السيرفر' });
      }
    }
    if (p === '/favicon.svg' || p === '/favicon.ico') return send(res, 200, fs.readFileSync(path.join(UI, 'favicon.svg')), 'image/svg+xml');
    if (!auth.gate(req, res, p)) return;
    if (p === '/api/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', auth.logout(req)); return send(res, 200, { ok: true }); }
    if (p === '/api/account' && req.method === 'GET') return send(res, 200, auth.info(req));
    if (p === '/api/account/password' && req.method === 'POST') {
      const r = auth.changePassword(req, await readJson(req).catch(() => ({})));
      if (r.cookie) res.setHeader('Set-Cookie', r.cookie);
      if (r.status === 200) event('login', 'تغيّرت كلمة سر اللوحة');
      return send(res, r.status, r.status === 200 ? { ok: true } : r.body);
    }
    if (p === '/api/account/logout-others' && req.method === 'POST') { auth.logoutOthers(req); return send(res, 200, auth.info(req)); }
    // ----- streaming devices: SSH public keys allowed to open the camera tunnel (dashboard → الإعدادات والأمان) -----
    // a member's photo from their Bright Gaza talent page (the dashboard fills it in when the link changes)
    if (p === '/api/talent' && req.method === 'GET') { const r = await talent.lookup(url.searchParams.get('url')); return send(res, r.status, r.body); }
    if (p === '/api/talent-sync' && req.method === 'GET') return send(res, 200, talentSync.status());
    if (p === '/api/talent-sync' && req.method === 'POST') { const ok = !talentSync.status().running; if (ok) talentSync.run('dashboard').catch(() => {}); return send(res, ok ? 202 : 409, ok ? { ok: true } : { error: 'التحديث يعمل الآن' }); }
    if (p === '/api/devices' && req.method === 'GET') return send(res, 200, { devices: devices.list(), max: devices.MAX });
    if (p === '/api/devices' && req.method === 'POST') {
      // the body is never logged: if someone pastes a private key it is refused and dropped here
      const b = await readJson(req).catch(() => ({}));
      try {
        const d = devices.add({ name: b.name, key: b.key });
        log('stream device added', d.name, d.fingerprint); event('device', 'أُضيف جهاز بث: ' + d.name + ' (' + d.fingerprint.slice(0, 19) + '…)');
        return send(res, 201, d);
      } catch (e) {
        if (e instanceof devices.KeyError) return send(res, 400, { error: e.message });
        log('stream devices: cannot save', e.message); return send(res, 500, { error: 'تعذّر حفظ الجهاز على السيرفر' });
      }
    }
    // the Windows setup file for a new device, filled in for this server with a fresh one-time code
    if (p === '/api/devices/setup' && req.method === 'POST') {
      const text = deviceSetup.build(req);
      if (!text) return send(res, 400, { error: 'لا أعرف عنوان السيرفر: اضبط TUNNEL_HOST في ملف .env' });
      event('device', 'نُزّل ملف تجهيز لجهاز بث (صالح 30 دقيقة)');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="TAQAT-setup.cmd"', 'Cache-Control': 'no-store' });
      return res.end(text);
    }
    const dm = p.match(/^\/api\/devices\/([\w-]{1,20})$/);
    if (dm && req.method === 'DELETE') {
      let d;
      try { d = devices.remove(dm[1]); } catch (e) { log('stream devices: cannot save', e.message); return send(res, 500, { error: 'تعذّر حذف الجهاز على السيرفر' }); }
      if (!d) return send(res, 404, { error: 'الجهاز غير موجود' });
      log('stream device removed', d.name, d.fingerprint); event('device', 'حُذف جهاز بث: ' + d.name);
      return send(res, 200, { ok: true });
    }
    // ----- the dashboard: one page with every section -----
    if (p === '/' || p === '/dashboard') { res.writeHead(302, { Location: '/admin' }); return res.end(); }
    if (p === '/admin') return send(res, 200, fs.readFileSync(path.join(UI, 'dashboard.html')), 'text/html');
    const um = p.match(/^\/ui\/([\w-]+\.(css|js|svg))$/);
    if (um && fs.existsSync(path.join(UI, um[1]))) return send(res, 200, fs.readFileSync(path.join(UI, um[1])), { css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' }[um[2]]);
    if (p === '/api/metrics') return send(res, 200, metrics(url.searchParams.get('range')));
    if (p === '/api/status') return send(res, 200, status());
    // For uptime monitors (UptimeRobot): public, no secrets. 200 only while frames really flow to YouTube.
    if (p === '/healthz') {
      const s = ffmpeg.stats, fresh = s.at && Date.now() - s.at < 15000;
      const ok = cfg.want && ffmpeg.proc && fresh && s.fps >= OUT_FPS * 0.66 && recording();
      const why = !cfg.want ? 'stopped from dashboard' : !ffmpeg.proc ? 'encoder not running' : !fresh ? 'no frames' : !recording() ? 'delayed stream not recorded' : 'low fps ' + s.fps;
      return send(res, ok ? 200 : 503, ok ? 'TAQAT_STREAM_OK' : 'TAQAT_STREAM_DOWN: ' + why, 'text/plain');
    }
    if (p === '/api/preview') return preview(res);
    // ----- the owners' app: alerts and push notifications -----
    if (p === '/api/alerts' && req.method === 'GET') return send(res, 200, { active: dog.active(), history: dog.history(), config: dog.config(), limits: dog.limits() });
    if (p === '/api/alerts/config' && req.method === 'POST') { const c = dog.setConfig(await readJson(req)); event('config', 'تغيّرت حدود التنبيهات'); return send(res, 200, { config: c }); }
    if (p === '/api/push' && req.method === 'GET') return send(res, 200, push.info());
    if (p.startsWith('/api/push/') && req.method !== 'GET') {
      const b = await readJson(req).catch(() => ({}));   // holds the phone's token: never logged
      try {
        if (p === '/api/push/devices' && req.method === 'POST') {
          const had = push.info().devices.length, d = push.register(b);
          if (push.info().devices.length > had) event('device', 'هاتف جديد يستقبل الإشعارات: ' + d.name);
          return send(res, 200, d);
        }
        if (p === '/api/push/devices' && req.method === 'DELETE') {
          const d = push.remove(b);
          if (d) event('device', 'حُذف هاتف من الإشعارات: ' + d.name);
          return d ? send(res, 200, { ok: true }) : send(res, 404, { error: 'الجهاز غير مسجّل' });
        }
        if (p === '/api/push/test' && req.method === 'POST') return send(res, 200, await push.test(b.id));
      } catch (e) {
        if (e instanceof push.PushError) return send(res, 400, { error: e.message });
        throw e;
      }
    }
    if (p === '/api/bookings') return send(res, 200, { ...(await calendar.get(url.searchParams.get('refresh') === '1')), bookPage: cfg.calPage || '' });
    if (p === '/api/chat') return send(res, 200, { msgs: yt.msgs.slice(-10), alerts: yt.alerts, viewers: yt.viewers, likes: yt.likes });
    if (p === '/api/agenda' && req.method === 'GET') return send(res, 200, agenda.view());
    if (p === '/api/agenda/refresh' && req.method === 'POST') { const v = await agenda.refresh(); event('config', v.error ? 'تعذّر تحديث الفعاليات من الموقع' : 'حُدّثت الفعاليات والتحديات من الموقع'); return send(res, 200, v); }
    if (p === '/api/camera') {
      // outside the server the HLS address is unreachable: give the WebRTC hall player instead
      const inside = auth.isInternal(req);
      return send(res, 200, { ready: camera.ready, delay: inside ? delay.airDelayMs() : 0, url: !camera.ready ? null : inside ? CAM_URL : readyPaths.has('hall') ? RTC_PUBLIC('hall') : null });
    }
    // ----- the delay and cutting -----
    if (p === '/api/delay' && req.method === 'GET') return send(res, 200, delayStatus());
    if (p === '/api/delay/frame' || p === '/api/delay/clip') return delayMedia(res, p.slice(11), Number(url.searchParams.get('t')) || 0);
    if (p.startsWith('/api/delay') && req.method !== 'GET') {
      const b = await readJson(req).catch(() => ({})), hhmm = t => new Date(t).toLocaleTimeString('ar', { timeZone: 'Asia/Gaza', hour: 'numeric', minute: '2-digit', second: '2-digit' });
      try {
        if (p === '/api/delay' && req.method === 'POST') { setDelay(b.minutes); return send(res, 200, delayStatus()); }
        if (p === '/api/delay/cut' && req.method === 'POST') {
          if (delayStarting) return send(res, 409, { error: 'التأخير يبدأ الآن، والبث ما زال مباشراً. حاول بعد ثوانٍ' });
          const c = delay.cut(b); event('stop', c.to ? `قُطع من البث: ${hhmm(c.from)} إلى ${hhmm(c.to)}` : 'قطع طارئ من ' + hhmm(c.from)); return send(res, 200, { cut: c, ...delayStatus() });
        }
        if (p === '/api/delay/cut/end' && req.method === 'POST') { const c = delay.endCut(b.id); event('live', 'انتهى القطع الطارئ عند ' + hhmm(c.to)); return send(res, 200, delayStatus()); }
        if (p === '/api/delay/cut' && req.method === 'DELETE') { const c = delay.undo(b.id); event('config', 'تراجع عن قطع ' + hhmm(c.from)); return send(res, 200, delayStatus()); }
      } catch (e) {
        if (e instanceof delayLib.DelayError) return send(res, 400, { error: e.message });
        throw e;
      }
    }
    if (p === '/api/start' && req.method === 'POST') {
      if (!cfg.key) return send(res, 400, { error: 'ضع مفتاح البث أولاً' });
      cfg.want = true; saveCfg(); ffmpeg.restarts = 0; event('live', 'طُلب بدء البث من اللوحة'); if (!ffmpeg.proc) ffmpeg.start(); return send(res, 200, status());
    }
    if (p === '/api/stop' && req.method === 'POST') { cfg.want = false; saveCfg(); event('stop', 'أُوقف البث من اللوحة'); ffmpeg.stop(); return send(res, 200, status()); }
    if (p === '/api/config' && req.method === 'POST') {
      const b = await readJson(req);
      const before = cfg.server + '|' + cfg.key + '|' + cfg.bitrate;
      if (typeof b.server === 'string' && /^rtmps?:\/\/[^\s]+$/.test(b.server.trim())) cfg.server = b.server.trim();
      if (typeof b.key === 'string' && b.key.trim()) cfg.key = b.key.trim();
      if (b.clearKey) cfg.key = '';
      if (typeof b.ytKey === 'string' && b.ytKey.trim()) { cfg.ytKey = b.ytKey.trim(); yt.nextTry = 0; yt.error = null; }
      if (b.clearYtKey) cfg.ytKey = '';
      if (typeof b.ytChannel === 'string' && /^(UC[\w-]{22})?$/.test(b.ytChannel.trim())) cfg.ytChannel = b.ytChannel.trim();
      if (typeof b.ytVideo === 'string' && b.ytVideo !== cfg.ytVideo) { cfg.ytVideo = b.ytVideo.trim(); ytReset(); yt.nextTry = 0; }
      // bookings calendar: the public booking page (shown) and the secret iCal address (kept here only)
      if (typeof b.calPage === 'string') {
        const v = b.calPage.trim();
        if (v && !/^https:\/\/\S+$/.test(v)) return send(res, 400, { error: 'رابط صفحة الحجز يجب أن يبدأ بـ https://' });
        cfg.calPage = v;
      }
      if (typeof b.calIcs === 'string' && b.calIcs.trim()) {
        try { cfg.calIcs = calendar.cleanUrl(b.calIcs); } catch (e) { return send(res, 400, { error: e.message }); }
        calendar.set(cfg.calIcs);
      }
      if (b.clearCal) { cfg.calIcs = ''; calendar.set(''); }
      // restart ffmpeg only if the stream destination or quality really changed
      const streamChanged = before !== cfg.server + '|' + cfg.key + '|' + cfg.bitrate;
      const profBefore = bitrate();
      if (Number(b.bitrate)) cfg.bitrate = Math.max(1000, Math.min(BR_MAX, Number(b.bitrate)));
      saveCfg(); event('config', 'حُفظت إعدادات ' + ('calPage' in b || 'calIcs' in b || b.clearCal ? 'كالندر الحجوزات' : 'ytKey' in b || 'ytVideo' in b || b.clearYtKey ? 'دردشة يوتيوب' : 'وجهة البث'));
      if (streamChanged) resend();
      if (bitrate() !== profBefore && recorder.proc) recorder.stop();   // delayTick starts it with the new bitrate
      return send(res, 200, status());
    }
    if (p === '/api/reload-viewer' && req.method === 'POST') {
      chrome.stop(); setTimeout(() => chrome.start(), 1500); event('config', 'أُعيد تحميل شاشة المشاهد'); return send(res, 200, { ok: true });
    }
    // ----- storage: the bucket for videos and pictures (the secret is saved here and never sent back) -----
    if (p === '/api/storage' && req.method === 'POST') {
      const b = await readJson(req).catch(() => ({}));   // holds the secret: never logged
      const c = { bucket: String(b.bucket || '').trim(), region: String(b.region || '').trim(), accessKey: String(b.accessKey || '').trim(),
        secret: String(b.secret || '').trim(), prefix: String(b.prefix || 'taqat/media/').trim().replace(/^\/+/, '') };
      if (c.prefix && !c.prefix.endsWith('/')) c.prefix += '/';
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(c.bucket)) return send(res, 400, { error: 'اسم الـ bucket غير صالح (أحرف صغيرة وأرقام وشرطات)' });
      if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(c.region)) return send(res, 400, { error: 'المنطقة (Region) مثل eu-central-1' });
      if (!/^[A-Z0-9]{16,128}$/.test(c.accessKey)) return send(res, 400, { error: 'مفتاح الوصول (Access key) يبدأ عادة بـ AKIA' });
      if (!c.secret && cfg.s3 && cfg.s3.secret && cfg.s3.accessKey === c.accessKey) c.secret = cfg.s3.secret;   // same key: keep the saved secret
      if (!/^\S{20,100}$/.test(c.secret)) return send(res, 400, { error: 'الصق السر (Secret access key)' });
      if (!/^[\w\-./]*$/.test(c.prefix) || c.prefix.includes('..') || c.prefix.includes('//')) return send(res, 400, { error: 'المجلد داخل الـ bucket غير صالح' });
      try { await s3.check(c); } catch (e) {
        log('s3 check failed:', e.message);
        return send(res, 400, { error: e instanceof s3.S3Error ? e.message : 'تعذّر الوصول إلى S3 من السيرفر' });
      }
      cfg.s3 = c; saveCfg(); event('config', 'رُبط تخزين الوسائط بـ S3: ' + c.bucket);
      return send(res, 200, status());
    }
    if (p === '/api/storage' && req.method === 'DELETE') { delete cfg.s3; saveCfg(); event('config', 'فُصل تخزين الوسائط عن S3'); return send(res, 200, status()); }
    if (p === '/api/media/sign' && req.method === 'POST') {
      const c = s3conf(); if (!c) return send(res, 400, { error: 'لم يُربط تخزين S3' });
      const b = await readJson(req).catch(() => ({})), name = safeName(b.name);
      if (!name) return send(res, 400, { error: 'اسم ملف غير مسموح (mp4, webm, jpg, png)' });
      if (!(Number(b.size) > 0) || Number(b.size) > S3_MAX) return send(res, 400, { error: 'حجم الملف أكبر من 4 GB' });
      return send(res, 200, { name, url: s3.presign(c, 'PUT', c.prefix + name, { expires: 3600 }) });
    }
    if (p === '/api/media/uploaded' && req.method === 'POST') {
      const name = safeName((await readJson(req).catch(() => ({}))).name);
      if (name) event('media', 'رُفع الملف إلى S3: ' + name);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/media' && req.method === 'GET') {
      const files = fs.readdirSync(MEDIA).filter(f => MEDIA_EXT.test(f)).map(f => ({ name: f, size: fs.statSync(path.join(MEDIA, f)).size }));
      const c = s3conf();
      if (c) {
        try { const have = new Set(files.map(f => f.name)); for (const f of await s3.list(c)) if (MEDIA_EXT.test(f.name) && !have.has(f.name)) files.push({ ...f, s3: true }); }
        catch (e) { log('s3 list failed:', e.message); }
      }
      return send(res, 200, files);
    }
    if (p === '/api/media' && req.method === 'POST') {
      const name = safeName(url.searchParams.get('name'));
      if (!name) return send(res, 400, { error: 'اسم ملف غير مسموح (mp4, webm, jpg, png)' });
      const tmp = path.join(MEDIA, '.upload-' + Date.now()), out = fs.createWriteStream(tmp);
      let size = 0;
      req.on('data', c => { size += c.length; if (size > 4e9) { req.destroy(); out.destroy(); fs.rm(tmp, () => {}); } });
      req.pipe(out);
      out.on('finish', () => { fs.renameSync(tmp, path.join(MEDIA, name)); event('media', 'رُفع الملف ' + name); send(res, 200, { ok: true, name }); });
      out.on('error', () => send(res, 500, { error: 'upload failed' }));
      return;
    }
    if (p === '/api/media' && req.method === 'DELETE') {
      const name = safeName(url.searchParams.get('name'));
      if (!name) return send(res, 404, { error: 'not found' });
      if (!fs.existsSync(path.join(MEDIA, name))) {
        const c = s3conf(); if (!c) return send(res, 404, { error: 'not found' });
        try { await s3.remove(c, name); } catch (e) { return send(res, 502, { error: e.message }); }
        event('media', 'حُذف الملف من S3: ' + name); return send(res, 200, { ok: true });
      }
      fs.unlinkSync(path.join(MEDIA, name)); event('media', 'حُذف الملف ' + name); return send(res, 200, { ok: true });
    }
    // A file that is not in the server's media folder is played from the bucket. The address is signed on the hour, so the
    // same file keeps the same address for hours and the screen's browser can keep it instead of downloading it again.
    if (p.startsWith('/media/') && (req.method === 'GET' || req.method === 'HEAD') && s3conf()) {
      let name = null; try { name = safeName(decodeURIComponent(p.slice(7))); } catch {}
      if (name && !fs.existsSync(path.join(MEDIA, name))) {
        const c = s3conf(), h = Math.floor(Date.now() / 36e5) * 36e5;
        res.writeHead(302, { Location: s3.presign(c, 'GET', c.prefix + name, { expires: 6 * 3600, now: new Date(h) }), 'Cache-Control': 'private, max-age=1800' });
        return res.end();
      }
    }
    // Everything of the TAQAT app itself: viewer, its data and media
    if (['/viewer', '/viewer.js', '/data'].includes(p) || p.startsWith('/media/') || p.startsWith('/assets/')) return proxy(req, res);
    send(res, 404, { error: 'not found' });
  } catch (e) { log('error', e.message); send(res, 500, { error: 'server error' }); }
}).listen(8080, '0.0.0.0', () => log('control on :8080'));

const shutdown = () => { saveMetrics(); dog.save(); recorder.stop(); cfg.want && ffmpeg.proc && ffmpeg.proc.kill('SIGINT'); chrome.stop(); taqat.stop(); setTimeout(() => process.exit(0), 1500); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
