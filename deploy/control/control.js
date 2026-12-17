// TAQAT stream controller: runs the TAQAT page in Chromium on a virtual screen,
// streams it with ffmpeg, and serves the control dashboard on :8080.
// It only listens inside the container; Caddy in front adds HTTPS. The login is our own (auth.js).
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const auth = require('./auth'), devices = require('./devices'), talent = require('./talent'), talentSync = require('./talent-sync');

const UI = path.join(__dirname, 'ui');
const DATA = '/app/data', MEDIA = '/app/taqat/media', CFG = path.join(DATA, 'stream.json');
const TAQAT = { host: '127.0.0.1', port: 5177 };
const MEDIA_EXT = /\.(mp4|webm|jpe?g|png)$/i;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- activity feed + history for the dashboard charts (kept in data/metrics.json) ----------
const METRICS = path.join(DATA, 'metrics.json');
const M = { minutes: [], events: [] };   // minutes: [t, live%, camera%, fps, kbps, viewers|null, chat]
try { Object.assign(M, JSON.parse(fs.readFileSync(METRICS, 'utf8'))); } catch {}
const saveMetrics = () => { try { fs.writeFileSync(METRICS + '.tmp', JSON.stringify(M)); fs.renameSync(METRICS + '.tmp', METRICS); } catch {} };
setInterval(saveMetrics, 5 * 60000).unref();
// kinds: live, stop, warn, camera, guest, media, config, login, chat, device, members
function event(kind, text) {
  M.events.push({ t: Date.now(), kind, text: String(text).slice(0, 160) });
  if (M.events.length > 300) M.events.splice(0, M.events.length - 300);
}

// ---------- persisted stream config ----------
// Output quality from deploy/.env (default 1080p at 60 fps; the screen is drawn at 1920x1080 either way)
const OUT_FPS = [24, 25, 30, 50, 60].includes(+process.env.STREAM_FPS) ? +process.env.STREAM_FPS : 60;
const OUT_H = [720, 1080].includes(+process.env.STREAM_HEIGHT) ? +process.env.STREAM_HEIGHT : 1080;
const BR_MAX = 20000, BR_DEFAULT = OUT_H === 1080 ? (OUT_FPS > 30 ? 12000 : 8000) : (OUT_FPS > 30 ? 6000 : 3500);
let cfg = { server: 'rtmps://a.rtmps.youtube.com:443/live2', key: '', want: false, bitrate: BR_DEFAULT,
  ytKey: '', ytChannel: process.env.YT_CHANNEL || '', ytVideo: '' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG, 'utf8')) }; } catch {}
if (!cfg.ytChannel && process.env.YT_CHANNEL) cfg.ytChannel = process.env.YT_CHANNEL;
talentSync.init(path.join(DATA, 'data.json'), path.join(DATA, 'talent_sync.json'), t => event('members', t));   // every morning: photos from Bright Gaza
devices.init(DATA);   // (re)writes data/stream_authorized_keys for the camera tunnel's sshd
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
      if (name === 'chromium' && !p.stopped) event('warn', 'توقفت شاشة المشاهد، يعاد تشغيلها');
      if (p.proc === child) { p.proc = null; p.startedAt = null; }
      if (!p.stopped && (!p.shouldRun || p.shouldRun())) { p.restarts++; setTimeout(() => { if (!p.proc && !p.stopped) p.start(); }, 3000); }
    });
    log(name, 'started');
    // A new send to YouTube usually means a new broadcast: look for it again instead of keeping the old chat
    if (name === 'ffmpeg' && typeof ytNewBroadcast === 'function') ytNewBroadcast();
    if (name === 'ffmpeg') event('live', p.restarts ? 'عاد الإرسال إلى المنصة' : 'بدأ الإرسال إلى المنصة');
  };
  p.stop = () => { p.stopped = true; if (p.proc) { p.proc.kill('SIGINT'); const c = p.proc; setTimeout(() => c.exitCode === null && c.kill('SIGKILL'), 5000); } };
  return p;
}

const taqat = supervise('taqat', 'node', () => ['server.js'], { cwd: '/app/taqat' });

const chrome = supervise('chromium', 'chromium', () => [
  '--no-sandbox', '--kiosk', '--start-fullscreen', '--window-position=0,0', '--window-size=1920,1080',
  '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--noerrdialogs', '--disable-infobars', '--disable-translate', '--disable-features=Translate,MediaRouter',
  '--disable-session-crashed-bubble', '--disable-dev-shm-usage', '--password-store=basic', '--hide-scrollbars',
  '--lang=ar', '--accept-lang=ar', '--disable-component-update', '--check-for-update-interval=31536000',
  // served through this controller so the page can also ask /api/camera on the same origin
  '--user-data-dir=/tmp/chrome', 'http://localhost:8080/viewer'
]);

const ffmpeg = supervise('ffmpeg', 'ffmpeg', () => {
  const br = Math.max(1000, Math.min(BR_MAX, Number(cfg.bitrate) || BR_DEFAULT));
  return [
    '-hide_banner', '-loglevel', 'warning', '-stats',
    '-thread_queue_size', '1024', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(OUT_FPS), '-video_size', '1920x1080', '-i', ':99.0',
    '-thread_queue_size', '1024', '-f', 'pulse', '-i', 'stream.monitor',
    ...(OUT_H === 1080 ? [] : ['-vf', 'scale=1280:720:flags=bicubic']),
    '-r', String(OUT_FPS),
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-b:v', `${br}k`, '-maxrate', `${br}k`, '-bufsize', `${br * 2}k`, '-g', String(OUT_FPS * 2), '-keyint_min', String(OUT_FPS * 2), '-sc_threshold', '0', '-x264-params', 'nal-hrd=cbr:force-cfr=1',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
    '-f', 'flv', cfg.server.replace(/\/+$/, '') + '/' + cfg.key
  ];
});
ffmpeg.shouldRun = () => cfg.want && !!cfg.key;
ffmpeg.onData = s => {
  const m = s.match(/fps=\s*([\d.]+).*bitrate=\s*([\d.]+\w+\/s).*speed=\s*([\d.]+x)/);
  if (m) ffmpeg.stats = { fps: +m[1], bitrate: m[2], speed: m[3], at: Date.now() };
};
// never leak the stream key into the dashboard log
const cleanTail = t => t.map(l => cfg.key ? l.split(cfg.key).join('****') : l);

// ---------- camera relay (mediamtx) ----------
const CAM_API = 'http://mediamtx:9997/v3/paths/get/cam';
const CAM_URL = 'http://mediamtx:8888/cam/?controls=false&muted=false&autoplay=true&playsinline=true';
let camera = { ready: false, since: null, tracks: [] };
async function pollCamera() {
  try {
    const r = await fetch(CAM_API, { signal: AbortSignal.timeout(2000) });
    const j = r.ok ? await r.json() : {};
    const ready = !!j.ready;
    if (ready !== camera.ready) { log('camera', ready ? 'connected' : 'disconnected'); event('camera', ready ? 'اتصلت كاميرا القاعة' : 'انقطعت كاميرا القاعة'); }
    camera = { ready, since: ready ? (camera.since || Date.now()) : null, tracks: j.tracks || [] };
  } catch { camera = { ready: false, since: null, tracks: [] }; }
}
setInterval(pollCamera, 2000); pollCamera();

// ---------- remote guests (browser → WebRTC → mediamtx → on screen) ----------
// A guest gets an invite link /join/<token>; their page publishes camera+mic to path g_<id> (WHIP via Caddy /rtc/).
// The dashboard chooses who is on screen. "hall" = the hall camera with Opus audio, so guests and the
// screen can read it over WebRTC with the same low delay as the guests.
const GUESTS = path.join(DATA, 'guests.json');
let guests = [];
try { guests = JSON.parse(fs.readFileSync(GUESTS, 'utf8')); } catch {}
const saveGuests = () => fs.writeFileSync(GUESTS, JSON.stringify(guests, null, 2), { mode: 0o600 });
const crypto = require('crypto');
const newToken = n => crypto.randomBytes(n).toString('base64url');
if (!cfg.hallToken) { cfg.hallToken = newToken(24); saveCfg(); }
const guestPath = g => 'g_' + g.id;
const RTC_PAGE = p => `http://mediamtx:8889/${p}/?controls=false&muted=false&autoplay=true&playsinline=true`;
// The same players for a signed-in browser outside the server (dashboard → "شاشة البث"): through Caddy /rtc/ with the read token.
// Muted, because a browser only autoplays muted video.
// WHEP addresses for the screen's own players (viewer.js), which can hold guests back to match the hall
const WHEP_INSIDE = p => `http://mediamtx:8889/${p}/whep`;
const WHEP_PUBLIC = p => `/rtc/${p}/whep?t=${encodeURIComponent(cfg.hallToken)}`;
// The hall camera reaches the screen later than a guest (OBS → tunnel → relay), so guests are held back
// by this much on the screen to stay in step with the hall. Set from the dashboard (guests page).
const guestDelay = () => Math.max(0, Math.min(4000, cfg.guestDelay == null ? 1000 : +cfg.guestDelay || 0));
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
// sharing: the guest sends their screen instead of their camera (join page → 'مشاركة الشاشة'); only while connected
const sharing = g => !!g.sharing && readyPaths.has(guestPath(g));
const guestView = g => ({ id: g.id, name: g.name, title: g.title, onScreen: !!g.onScreen, connected: readyPaths.has(guestPath(g)), sharing: sharing(g) });
const onScreenGuests = () => guests.filter(g => g.onScreen && readyPaths.has(guestPath(g)));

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
// - a guest publishing to their own path with their own token
// - a guest (or the hall screen) reading "hall" and guest paths with a valid token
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
  const guest = t && guests.find(g => g.token === t);
  const ok =
    selfIPs().has(ip) ||
    (b.action === 'publish' && p === 'cam' && proto === 'rtmp') ||
    (b.action === 'publish' && proto === 'webrtc' && guest && p === guestPath(guest)) ||
    (b.action === 'read' && proto === 'webrtc' && (guest || t === cfg.hallToken) && (p === 'hall' || /^g_\w+$/.test(p)));
  if (!ok && b.action !== 'read') log('mtx-auth denied', b.action, p, proto, ip);
  return send(res, ok ? 200 : 401, { ok });
}
async function kickGuest(g) {
  try {
    const j = await (await fetch('http://mediamtx:9997/v3/webrtcsessions/list?itemsPerPage=200')).json();
    for (const s of j.items || []) if (s.path === guestPath(g)) await fetch('http://mediamtx:9997/v3/webrtcsessions/kick/' + s.id, { method: 'POST' });
  } catch {}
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
setTimeout(() => chrome.start(), 1500);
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
  live: !!ffmpeg.proc, want: cfg.want, hasKey: !!cfg.key, server: cfg.server, bitrate: cfg.bitrate,
  quality: { height: OUT_H, fps: OUT_FPS, bitrateDefault: BR_DEFAULT, bitrateMax: BR_MAX },
  since: ffmpeg.startedAt, restarts: ffmpeg.restarts,
  stats: ffmpeg.stats.at && Date.now() - ffmpeg.stats.at < 10000 ? ffmpeg.stats : null,
  viewer: !!chrome.proc, taqat: !!taqat.proc, camera,
  youtube: { hasKey: !!cfg.ytKey, channel: cfg.ytChannel, video: cfg.ytVideo, liveVideo: yt.videoId, connected: !!yt.chatId,
    viewers: yt.viewers, likes: yt.likes, messages: yt.msgs.length, error: yt.error }, log: cleanTail(ffmpeg.tail).slice(-12)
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
      const ok = cfg.want && ffmpeg.proc && fresh && s.fps >= OUT_FPS * 0.66;
      const why = !cfg.want ? 'stopped from dashboard' : !ffmpeg.proc ? 'encoder not running' : !fresh ? 'no frames' : 'low fps ' + s.fps;
      return send(res, ok ? 200 : 503, ok ? 'TAQAT_STREAM_OK' : 'TAQAT_STREAM_DOWN: ' + why, 'text/plain');
    }
    if (p === '/api/preview') return preview(res);
    if (p === '/api/chat') return send(res, 200, { msgs: yt.msgs.slice(-10), alerts: yt.alerts, viewers: yt.viewers, likes: yt.likes });
    if (p === '/api/camera') {
      // outside the server the HLS address is unreachable: give the WebRTC hall player instead
      const inside = auth.isInternal(req);
      return send(res, 200, { ready: camera.ready, url: !camera.ready ? null : inside ? CAM_URL : readyPaths.has('hall') ? RTC_PUBLIC('hall') : null });
    }
    // ----- remote guests -----
    // what the screen shows: on-screen guests that are connected, and the low-delay hall camera
    if (p === '/api/stage') {
      const inside = auth.isInternal(req), page = inside ? RTC_PAGE : RTC_PUBLIC, whep = inside ? WHEP_INSIDE : WHEP_PUBLIC;
      return send(res, 200, {
        hall: readyPaths.has('hall') ? page('hall') : null, hallWhep: readyPaths.has('hall') ? whep('hall') : null, delay: guestDelay(),
        guests: onScreenGuests().map(g => ({ id: g.id, name: g.name, title: g.title, sharing: sharing(g), url: page(guestPath(g)), whep: whep(guestPath(g)) }))
      });
    }
    if (p === '/api/guests/delay') {
      if (req.method === 'POST') {
        const ms = Math.round(+(await readJson(req)).ms);
        if (!(ms >= 0 && ms <= 4000)) return send(res, 400, { error: 'التأخير بين 0 و4 ثوانٍ' });
        cfg.guestDelay = ms; saveCfg(); event('config', 'تأخير الضيوف على الشاشة: ' + (ms / 1000) + ' ث');
      }
      return send(res, 200, { ms: guestDelay() });
    }
    if (p === '/api/guests' && req.method === 'GET') {
      const origin = 'https://' + (req.headers['x-forwarded-host'] || req.headers.host || 'localhost');
      return send(res, 200, guests.map(g => ({ ...guestView(g), link: origin + '/join/' + g.token })));
    }
    if (p === '/api/guests' && req.method === 'POST') {
      const b = await readJson(req);
      const name = String(b.name || '').trim().slice(0, 60), title = String(b.title || '').trim().slice(0, 80);
      if (!name) return send(res, 400, { error: 'اكتب اسم الضيف' });
      if (guests.length >= 12) return send(res, 400, { error: 'الحد الأقصى 12 ضيفاً: احذف ضيفاً قديماً' });
      const g = { id: newToken(6).replace(/[^A-Za-z0-9]/g, '') || String(Date.now()), name, title, token: newToken(24), onScreen: false, created: Date.now() };
      guests.push(g); saveGuests(); log('guest added', g.name); event('guest', 'أُضيف الضيف ' + g.name);
      return send(res, 200, { ok: true, id: g.id });
    }
    if (p === '/api/guests/update' && req.method === 'POST') {
      const b = await readJson(req), g = guests.find(x => x.id === b.id);
      if (!g) return send(res, 404, { error: 'not found' });
      if (typeof b.onScreen === 'boolean' && b.onScreen !== g.onScreen) { g.onScreen = b.onScreen; event('guest', (g.onScreen ? 'ظهر على الشاشة: ' : 'أُخفي عن الشاشة: ') + g.name); }
      if (typeof b.name === 'string' && b.name.trim()) g.name = b.name.trim().slice(0, 60);
      if (typeof b.title === 'string') g.title = b.title.trim().slice(0, 80);
      if (b.newLink) { g.token = newToken(24); await kickGuest(g); }
      saveGuests(); return send(res, 200, guestView(g));
    }
    if (p === '/api/guests/remove' && req.method === 'POST') {
      const b = await readJson(req), g = guests.find(x => x.id === b.id);
      if (!g) return send(res, 404, { error: 'not found' });
      guests = guests.filter(x => x !== g); saveGuests(); await kickGuest(g); log('guest removed', g.name); event('guest', 'حُذف الضيف ' + g.name);
      return send(res, 200, { ok: true });
    }
    // the hall's speaker/projector page: hears and sees the guests (needs the dashboard login)
    if (p === '/hall') return send(res, 200, fs.readFileSync(path.join(__dirname, 'hall.html')), 'text/html');
    if (p === '/api/hall') return send(res, 200, { token: cfg.hallToken,
      guests: guests.filter(g => readyPaths.has(guestPath(g))).map(g => ({ id: g.id, name: g.name, title: g.title, path: guestPath(g), onScreen: !!g.onScreen })) });
    // public (no login, see Caddyfile): the guest's own page and its status, by invite token
    const jm = p.match(/^\/(api\/)?join\/([\w-]{20,64})$/);
    if (jm && req.method === 'GET') {
      const g = guests.find(x => x.token === jm[2]);
      if (!jm[1]) return send(res, g ? 200 : 404, fs.readFileSync(path.join(__dirname, 'join.html')), 'text/html');
      if (!g) return send(res, 404, { error: 'رابط الدعوة غير صالح أو انتهى' });
      return send(res, 200, { name: g.name, title: g.title, path: guestPath(g), onScreen: !!g.onScreen,
        connected: readyPaths.has(guestPath(g)), hall: readyPaths.has('hall'),
        others: onScreenGuests().filter(x => x !== g).map(x => ({ name: x.name, path: guestPath(x), sharing: sharing(x) })) });
    }
    // the guest's page says when it starts or stops sending its screen
    const sm = p.match(/^\/api\/join\/([\w-]{20,64})\/share$/);
    if (sm && req.method === 'POST') {
      const g = guests.find(x => x.token === sm[1]);
      if (!g) return send(res, 404, { error: 'رابط الدعوة غير صالح أو انتهى' });
      const on = !!(await readJson(req).catch(() => ({}))).on;
      if (on !== !!g.sharing) { g.sharing = on; event('guest', (on ? 'بدأ مشاركة الشاشة: ' : 'أوقف مشاركة الشاشة: ') + g.name); }
      return send(res, 200, { ok: true });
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
      // restart ffmpeg only if the stream destination or quality really changed
      const streamChanged = before !== cfg.server + '|' + cfg.key + '|' + cfg.bitrate;
      if (Number(b.bitrate)) cfg.bitrate = Math.max(1000, Math.min(BR_MAX, Number(b.bitrate)));
      saveCfg(); event('config', 'حُفظت إعدادات ' + ('ytKey' in b || 'ytVideo' in b || b.clearYtKey ? 'دردشة يوتيوب' : 'وجهة البث'));
      if (ffmpeg.proc && streamChanged) {
        ffmpeg.stop();
        let tries = 0;
        const again = () => ffmpeg.proc && tries++ < 20 ? setTimeout(again, 500) : ffmpeg.shouldRun() && !ffmpeg.proc && ffmpeg.start();
        setTimeout(again, 500);
      }
      return send(res, 200, status());
    }
    if (p === '/api/reload-viewer' && req.method === 'POST') {
      chrome.stop(); setTimeout(() => chrome.start(), 1500); event('config', 'أُعيد تحميل شاشة المشاهد'); return send(res, 200, { ok: true });
    }
    if (p === '/api/media' && req.method === 'GET') {
      const files = fs.readdirSync(MEDIA).filter(f => MEDIA_EXT.test(f)).map(f => ({ name: f, size: fs.statSync(path.join(MEDIA, f)).size }));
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
      if (!name || !fs.existsSync(path.join(MEDIA, name))) return send(res, 404, { error: 'not found' });
      fs.unlinkSync(path.join(MEDIA, name)); event('media', 'حُذف الملف ' + name); return send(res, 200, { ok: true });
    }
    // Everything of the TAQAT app itself: viewer, its data and media
    if (['/viewer', '/viewer.js', '/data'].includes(p) || p.startsWith('/media/') || p.startsWith('/assets/')) return proxy(req, res);
    send(res, 404, { error: 'not found' });
  } catch (e) { log('error', e.message); send(res, 500, { error: 'server error' }); }
}).listen(8080, '0.0.0.0', () => log('control on :8080'));

const shutdown = () => { saveMetrics(); cfg.want && ffmpeg.proc && ffmpeg.proc.kill('SIGINT'); chrome.stop(); taqat.stop(); setTimeout(() => process.exit(0), 1500); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
