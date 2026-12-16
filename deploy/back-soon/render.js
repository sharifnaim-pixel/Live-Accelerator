// Renders back-soon.html into assets/back-soon.mp4: a 30 s, 1280x720, 30 fps video that loops seamlessly.
// Needs Node 22+, Chrome/Chromium and ffmpeg.   node deploy/back-soon/render.js [chrome-path]
// Each frame is drawn by pausing every CSS animation and setting its time exactly, so frames are
// identical however slow the machine is, and frame 900 equals frame 0.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const FPS = 30, SECONDS = 30, W = 1280, H = 720, PORT = 9333;
const page = path.join(__dirname, 'back-soon.html');
const out = path.join(__dirname, '..', '..', 'assets', 'back-soon.mp4');
const chrome = process.argv[2] || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome not found: pass its path as the first argument');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'back-soon-'));
const browser = spawn(chrome, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
  'about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const waiting = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id; waiting.set(n, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const js = async expr => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: 'file:///' + page.replace(/\\/g, '/') });
  for (let i = 0; i < 100 && (await js('document.readyState')) !== 'complete'; i++) await sleep(100);
  console.log('font:', await js(`document.fonts.ready.then(() => document.fonts.check('800 40px "Readex Pro"') ? 'Readex Pro' : 'fallback')`));
  await js('document.getAnimations().forEach(a => a.pause()), 1');

  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', String(FPS * 2),
    '-movflags', '+faststart', '-an', out], { stdio: ['pipe', 'inherit', 'inherit'] });

  const frames = FPS * SECONDS;
  for (let f = 0; f < frames; f++) {
    const t = f * 1000 / FPS;
    await js(`document.getAnimations().forEach(a => a.currentTime = ${t}), 1`);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if (f % 150 === 0) console.log(`frame ${f}/${frames}`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  ws.close(); browser.kill();
  await sleep(500); fs.rmSync(profile, { recursive: true, force: true });
  console.log('wrote', out, Math.round(fs.statSync(out).size / 1024) + ' KB');
})().catch(e => { console.error(e); browser.kill(); process.exit(1); });
