// Runs the REAL deploy/control/control.js on this machine with a pretend ffmpeg, Chromium, screen and camera, in a
// temporary folder. Nothing is streamed, nothing outside that folder is touched. For the tests and for the app:
//   node deploy/test/fake-server.js [port] [--history] [--notifications]
//   login: admin / taqat-test-1234
// Change what the stream does:  curl -X POST 'localhost:<port+1>/set?fps=20&kbps=3000&camera=0&down=1&crash=1'
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const fakeGoogle = require('./fake-google');

const FFMPEG = `#!/usr/bin/env node
const fs=require('fs');let frame=0,kb=0,t0=Date.now(),last=t0;
if(!process.argv.includes('x11grab')){setInterval(()=>{},1e6);}else setInterval(()=>{
  const s=JSON.parse(fs.readFileSync(process.env.FAKE_SCENE)),n=Date.now(),dt=(n-last)/1000;last=n;
  if(s.down)process.exit(1);if(s.crash&&n-t0>1500)process.exit(1);
  frame+=s.fps*dt;kb+=s.kbps*dt/8.192;const e=(n-t0)/1000;
  process.stderr.write('frame='+Math.round(frame)+' fps='+(frame/e).toFixed(0)+' q=23.0 size='+Math.round(kb)+'kB time=00:00:01.00 bitrate='+(kb*8.192/e).toFixed(1)+'kbits/s speed=   1x    \\r');
},500);process.on('SIGINT',()=>process.exit(255));`;

module.exports = async function start({ port = 18080, limits, history = false, firebase = true, quick = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'taqat-fake-')), at = (...p) => path.join(root, ...p), google = await fakeGoogle();
  for (const d of ['data', 'taqat/media', 'bin', 'control']) fs.mkdirSync(at(d), { recursive: true });
  const scene = { fps: 60, kbps: 12000, camera: 1, down: 0, crash: 0 }, setScene = c => { Object.assign(scene, c); fs.writeFileSync(at('scene.json.t'), JSON.stringify(scene)); fs.renameSync(at('scene.json.t'), at('scene.json')); };
  setScene({});
  fs.cpSync(path.join(__dirname, '../control'), at('control'), { recursive: true });
  // the pretend mediamtx (camera), and the scene switch
  let bytes = 0;
  const side = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/set') { setScene(Object.fromEntries([...u.searchParams].map(([k, v]) => [k, +v]))); return res.end(JSON.stringify(scene) + '\n'); }
    if (u.pathname === '/sent') return res.end(JSON.stringify(google.sent));
    if (scene.camera) bytes += 1000;
    res.end(JSON.stringify(u.pathname.endsWith('/list') ? { items: [] } : { ready: !!scene.camera, bytesReceived: bytes, tracks: ['H264', 'MPEG-4 Audio'] }));
  });
  await new Promise(r => side.listen(port + 1, '127.0.0.1', r));
  // the only differences from production: folders, port, and the camera's address
  const c = at('control/control.js'); let src = fs.readFileSync(c, 'utf8');
  for (const [a, b] of [["'/app/data'", JSON.stringify(at('data'))], ["'/app/taqat/media'", JSON.stringify(at('taqat/media'))], ["cwd: '/app/taqat'", 'cwd: ' + JSON.stringify(at('taqat'))],
    ["'/tmp/.X99-lock'", JSON.stringify(at('x-lock'))], ["'/tmp/.X11-unix/X99'", JSON.stringify(at('x-sock'))], [".listen(8080, '0.0.0.0'", `.listen(${port}, '127.0.0.1'`], ['http://mediamtx:9997', `http://127.0.0.1:${port + 1}`]]) {
    if (!src.includes(a)) throw new Error('control.js changed, fake-server.js must follow: ' + a);
    src = src.split(a).join(b);
  }
  fs.writeFileSync(c, src);
  // quick: shorter waits after a start and before "back again", so a test takes a minute
  if (quick) { const w = at('control/watchdog.js'); let ws = fs.readFileSync(w, 'utf8'); for (const [a, b] of [['RECOVER = 30 * SEC', 'RECOVER = 10 * SEC'], ['START_GRACE = 90 * SEC', 'START_GRACE = 20 * SEC']]) { if (!ws.includes(a)) throw new Error('watchdog.js changed: ' + a); ws = ws.replace(a, b); } fs.writeFileSync(w, ws); }
  fs.writeFileSync(at('x-sock'), ''); fs.writeFileSync(at('taqat/server.js'), 'setInterval(()=>{},1e6)');
  for (const [n, s] of [['ffmpeg', FFMPEG], ['chromium', '#!/bin/sh\nexec sleep 1000000'], ['Xvfb', '#!/bin/sh\nexec sleep 1000000']]) fs.writeFileSync(at('bin', n), s, { mode: 0o755 });
  fs.writeFileSync(at('data/stream.json'), JSON.stringify({ key: 'FAKE-STREAM-KEY', want: true, bitrate: 12000 }));
  if (limits) fs.writeFileSync(at('data/watchdog.json'), JSON.stringify({ config: limits }));
  if (firebase) { fs.writeFileSync(at('data/firebase-service-account.json'), JSON.stringify(google.serviceAccount)); fs.writeFileSync(at('data/google-services.json'), JSON.stringify(google.googleServices)); }
  if (history) seed(at('data'));
  const env = { ...process.env, PATH: at('bin') + ':' + process.env.PATH, TAQAT_DATA: at('data'), FCM_BASE: google.url, FAKE_SCENE: at('scene.json'), YT_CHANNEL: '', STREAM_HEIGHT: '1080', STREAM_FPS: '60' };
  await new Promise((ok, bad) => { const p = spawn(process.execPath, [at('control/auth.js'), 'set'], { env, stdio: ['pipe', 'ignore', 'inherit'] }); p.on('exit', x => x ? bad(new Error('auth')) : ok()); p.stdin.end('admin\ntaqat-test-1234\n'); });
  let out = '', child;
  const run = () => { child = spawn(process.execPath, [c], { env }); child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d); };
  run();
  const url = `http://127.0.0.1:${port}`;
  const up = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(url + '/healthz')).status) return; } catch {} await new Promise(r => setTimeout(r, 100)); } throw new Error('control.js did not start:\n' + out); };
  await up();
  const end = () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); });
  return { url, root, google, setScene, log: () => out, restart: async () => { await end(); run(); await up(); },
    stop: async () => { await end(); side.closeAllConnections(); side.close(); google.close(); fs.rmSync(root, { recursive: true, force: true }); } };
};

// a believable week for the charts and the event list
function seed(data) {
  const now = Math.floor(Date.now() / 60000) * 60000, minutes = [], events = [];
  for (let t = now - 7 * 864e5; t < now; t += 60000) {
    const h = new Date(t).getHours(), day = h >= 9 && h < 21, age = (now - t) / 60000;
    const down = age > 300 && age < 325 || age > 4000 && age < 4090, weak = age > 700 && age < 760;
    minutes.push([t, down ? 0 : 100, day ? 100 : 0, down ? 0 : weak ? 38 : 60, down ? 0 : weak ? 7000 : 12050 + Math.round(150 * Math.sin(t / 9e5)), down ? null : Math.round(14 + 11 * Math.sin((h - 6) / 24 * 6.283) + 3 * Math.sin(t / 6e5)), 0]);
  }
  const e = (m, kind, text) => events.push({ t: now - m * 60000, kind, text });
  e(4090, 'warn', 'انقطع الإرسال (رمز 1)، يعاد التشغيل'); e(4000, 'live', 'عاد الإرسال إلى المنصة'); e(1500, 'login', 'دخول إلى اللوحة باسم admin'); e(620, 'camera', 'اتصلت كاميرا القاعة');
  e(325, 'warn', 'انقطع الإرسال (رمز 1)، يعاد التشغيل'); e(300, 'live', 'عاد الإرسال إلى المنصة'); e(140, 'booking', 'حجز جديد: شركة تجريبية'); e(35, 'config', 'حُفظت إعدادات وجهة البث');
  fs.writeFileSync(path.join(data, 'metrics.json'), JSON.stringify({ minutes, events }));
  const w = (m, kind, group, phase, title, body) => ({ t: now - m * 60000, kind, group, phase, title, body, sent: true });
  const f = path.join(data, 'watchdog.json'), j = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {};
  fs.writeFileSync(f, JSON.stringify({ ...j, tick: Date.now(), want: true, history: [
    w(4089, 'stream', 'stream', 'up', '🔴 البث متوقف', 'لا تصل صورة إلى يوتيوب منذ دقيقة. المرمّز متوقف، والسيرفر يعيد تشغيله.'), w(4000, 'stream', 'stream', 'down', '🟢 رجع البث', 'البث شغّال من جديد بعد توقف ساعة و30 دقيقة.'),
    w(758, 'fps', 'quality', 'up', '⚠️ معدل الإطارات منخفض', '38 إطاراً في الثانية والهدف 60، منذ دقيقتين. الصورة قد تتقطع عند المشاهدين.'), w(700, 'fps', 'quality', 'down', '🟢 رجع معدل الإطارات', 'الإطارات طبيعية من جديد بعد ساعة.'),
    w(324, 'stream', 'stream', 'up', '🔴 البث متوقف', 'لا تصل صورة إلى يوتيوب منذ دقيقة. المرمّز متوقف، والسيرفر يعيد تشغيله.'), w(300, 'stream', 'stream', 'down', '🟢 رجع البث', 'البث شغّال من جديد بعد توقف 25 دقيقة.')] }));
}

if (require.main === module) {
  const port = +process.argv[2] || 18080;
  module.exports({ port, history: process.argv.includes('--history') }).then(s => {
    console.log(`control.js on ${s.url}  (admin / taqat-test-1234)   scene: POST http://127.0.0.1:${port + 1}/set?…   sent pushes: /sent`);
    for (const x of ['SIGINT', 'SIGTERM']) process.on(x, () => s.stop().then(() => process.exit(0)));
  }).catch(e => { console.error(e); process.exit(1); });
}
