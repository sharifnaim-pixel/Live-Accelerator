// TAQAT stream controller: runs the TAQAT page in Chromium on a virtual screen,
// streams it with ffmpeg, and serves the control dashboard on :8080.
// Auth is done by Caddy in front of this process; it only listens inside the container.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');

const DATA = '/app/data', MEDIA = '/app/taqat/media', CFG = path.join(DATA, 'stream.json');
const TAQAT = { host: '127.0.0.1', port: 5177 };
const MEDIA_EXT = /\.(mp4|webm|jpe?g|png)$/i;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- persisted stream config ----------
// Output quality from deploy/.env (default 1080p at 60 fps; the screen is drawn at 1920x1080 either way)
const OUT_FPS = [24, 25, 30, 50, 60].includes(+process.env.STREAM_FPS) ? +process.env.STREAM_FPS : 60;
const OUT_H = [720, 1080].includes(+process.env.STREAM_HEIGHT) ? +process.env.STREAM_HEIGHT : 1080;
const BR_MAX = 20000, BR_DEFAULT = OUT_H === 1080 ? (OUT_FPS > 30 ? 12000 : 8000) : (OUT_FPS > 30 ? 6000 : 3500);
let cfg = { server: 'rtmps://a.rtmps.youtube.com:443/live2', key: '', want: false, bitrate: BR_DEFAULT,
  ytKey: '', ytChannel: process.env.YT_CHANNEL || '', ytVideo: '' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG, 'utf8')) }; } catch {}
if (!cfg.ytChannel && process.env.YT_CHANNEL) cfg.ytChannel = process.env.YT_CHANNEL;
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
      if (p.proc === child) { p.proc = null; p.startedAt = null; }
      if (!p.stopped && (!p.shouldRun || p.shouldRun())) { p.restarts++; setTimeout(() => { if (!p.proc && !p.stopped) p.start(); }, 3000); }
    });
    log(name, 'started');
    // A new send to YouTube usually means a new broadcast: look for it again instead of keeping the old chat
    if (name === 'ffmpeg' && typeof ytNewBroadcast === 'function') ytNewBroadcast();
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
    if (ready !== camera.ready) log('camera', ready ? 'connected' : 'disconnected');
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
let readyPaths = new Set();
async function pollPaths() {
  try {
    const r = await fetch('http://mediamtx:9997/v3/paths/list?itemsPerPage=100', { signal: AbortSignal.timeout(2000) });
    const j = r.ok ? await r.json() : {};
    readyPaths = new Set((j.items || []).filter(i => i.ready).map(i => i.name));
  } catch { readyPaths = new Set(); }
}
setInterval(pollPaths, 2000); pollPaths();
const guestView = g => ({ id: g.id, name: g.name, title: g.title, onScreen: !!g.onScreen, connected: readyPaths.has(guestPath(g)) });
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
      if (yt.chatId !== it.liveStreamingDetails.activeLiveChatId) { yt.chatId = it.liveStreamingDetails.activeLiveChatId; yt.page = null; yt.primed = false; }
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
      yt.msgs.push(m);
      if (m.sc) yt.alerts.push({ id: m.at + m.id, name: m.w, amt: m.sc, text: m.t });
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

// ---------- routes ----------
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  // Every state-changing API call must carry this header: browsers can't add it cross-site without CORS, which blocks CSRF.
  if (p.startsWith('/api/') && req.method !== 'GET' && req.headers['x-taqat'] !== '1') return send(res, 403, { error: 'forbidden' });
  try {
    if (p === '/' || p === '/dashboard') return send(res, 200, fs.readFileSync(path.join(__dirname, 'dashboard.html')), 'text/html');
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
    if (p === '/api/camera') return send(res, 200, { ready: camera.ready, url: camera.ready ? CAM_URL : null });
    // ----- remote guests -----
    if (p === '/mtx-auth' && req.method === 'POST') return mtxAuth(req, res);
    // what the screen shows: on-screen guests that are connected, and the low-delay hall camera
    if (p === '/api/stage') return send(res, 200, {
      hall: readyPaths.has('hall') ? RTC_PAGE('hall') : null,
      guests: onScreenGuests().map(g => ({ id: g.id, name: g.name, title: g.title, url: RTC_PAGE(guestPath(g)) }))
    });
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
      guests.push(g); saveGuests(); log('guest added', g.name);
      return send(res, 200, { ok: true, id: g.id });
    }
    if (p === '/api/guests/update' && req.method === 'POST') {
      const b = await readJson(req), g = guests.find(x => x.id === b.id);
      if (!g) return send(res, 404, { error: 'not found' });
      if (typeof b.onScreen === 'boolean') g.onScreen = b.onScreen;
      if (typeof b.name === 'string' && b.name.trim()) g.name = b.name.trim().slice(0, 60);
      if (typeof b.title === 'string') g.title = b.title.trim().slice(0, 80);
      if (b.newLink) { g.token = newToken(24); await kickGuest(g); }
      saveGuests(); return send(res, 200, guestView(g));
    }
    if (p === '/api/guests/remove' && req.method === 'POST') {
      const b = await readJson(req), g = guests.find(x => x.id === b.id);
      if (!g) return send(res, 404, { error: 'not found' });
      guests = guests.filter(x => x !== g); saveGuests(); await kickGuest(g); log('guest removed', g.name);
      return send(res, 200, { ok: true });
    }
    // the hall's speaker/projector page: hears and sees the guests (behind the dashboard login)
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
        others: onScreenGuests().filter(x => x !== g).map(x => ({ name: x.name, path: guestPath(x) })) });
    }
    if (p === '/api/start' && req.method === 'POST') {
      if (!cfg.key) return send(res, 400, { error: 'ضع مفتاح البث أولاً' });
      cfg.want = true; saveCfg(); ffmpeg.restarts = 0; if (!ffmpeg.proc) ffmpeg.start(); return send(res, 200, status());
    }
    if (p === '/api/stop' && req.method === 'POST') { cfg.want = false; saveCfg(); ffmpeg.stop(); return send(res, 200, status()); }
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
      saveCfg();
      if (ffmpeg.proc && streamChanged) {
        ffmpeg.stop();
        let tries = 0;
        const again = () => ffmpeg.proc && tries++ < 20 ? setTimeout(again, 500) : ffmpeg.shouldRun() && !ffmpeg.proc && ffmpeg.start();
        setTimeout(again, 500);
      }
      return send(res, 200, status());
    }
    if (p === '/api/reload-viewer' && req.method === 'POST') {
      chrome.stop(); setTimeout(() => chrome.start(), 1500); return send(res, 200, { ok: true });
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
      out.on('finish', () => { fs.renameSync(tmp, path.join(MEDIA, name)); send(res, 200, { ok: true, name }); });
      out.on('error', () => send(res, 500, { error: 'upload failed' }));
      return;
    }
    if (p === '/api/media' && req.method === 'DELETE') {
      const name = safeName(url.searchParams.get('name'));
      if (!name || !fs.existsSync(path.join(MEDIA, name))) return send(res, 404, { error: 'not found' });
      fs.unlinkSync(path.join(MEDIA, name)); return send(res, 200, { ok: true });
    }
    // Everything of the TAQAT app itself: admin panel, viewer, data and media
    if (['/admin', '/viewer', '/viewer.js', '/data'].includes(p) || p.startsWith('/media/') || p.startsWith('/assets/')) return proxy(req, res);
    send(res, 404, { error: 'not found' });
  } catch (e) { log('error', e.message); send(res, 500, { error: 'server error' }); }
}).listen(8080, '0.0.0.0', () => log('control on :8080'));

const shutdown = () => { cfg.want && ffmpeg.proc && ffmpeg.proc.kill('SIGINT'); chrome.stop(); taqat.stop(); setTimeout(() => process.exit(0), 1500); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
