// node --test deploy/test/       (no network, no server: a fake clock drives the watchdog)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { create, Meter, span } = require('../control/watchdog');

const OK = { want: true, running: true, flowing: true, fps: 60, kbps: 12000, targetFps: 60, targetKbps: 12000, camera: true, restarts: { ffmpeg: 0, chromium: 0 } };
function rig(file) {
  file = file || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wd-')), 'watchdog.json');
  const r = { t: Date.UTC(2026, 0, 1), rung: [], file, state: { ...OK } };
  r.dog = create({ file, now: () => r.t, notify: n => { r.rung.push(n); } });
  r.run = (seconds, change) => { Object.assign(r.state, change); for (let i = 0; i < seconds; i += 5) { r.t += 5000; r.dog.tick({ ...r.state }); } return r; };
  r.kinds = () => r.rung.map(n => n.kind + ':' + n.phase);
  return r;
}

test('a healthy day is silent', () => { assert.deepEqual(rig().run(86400).kinds(), []); });

test('stream down rings once after its delay, then once when it is back', () => {
  const r = rig().run(300);
  r.run(50, { running: false, flowing: false, fps: null, kbps: null }); assert.deepEqual(r.kinds(), []);
  r.run(15); assert.deepEqual(r.kinds(), ['stream:up']);
  r.run(6 * 3600); assert.equal(r.rung.length, 1, 'no repeats in six hours');
  r.run(20, OK); assert.equal(r.rung.length, 1, 'not back before it is steady');
  r.run(20); assert.deepEqual(r.kinds(), ['stream:up', 'stream:down']);
  assert.match(r.rung[1].title, /رجع البث/); assert.deepEqual(r.rung[1].groups, ['stream', 'recovered']);
});

test('delayed stream: a dead recorder rings now, and says YouTube is still fine', () => {
  const r = rig().run(300); r.run(65, { flowing: false, late: true }); assert.deepEqual(r.kinds(), ['stream:up']);
  assert.match(r.rung[0].title, /توقف تسجيل البث/); assert.match(r.rung[0].body, /لم يصل إلى يوتيوب بعد/);
});

test('a short restart (deploy, bitrate change) does not ring', () => {
  const r = rig().run(300); r.run(40, { running: false, flowing: false }); r.run(600, OK); assert.deepEqual(r.kinds(), []);
});

test('encoder alive but no frames is also down', () => {
  assert.deepEqual(rig().run(300).run(120, { flowing: false, fps: null, kbps: null }).kinds(), ['stream:up']);
});

test('stopped by hand: its own message, not "down", and "back" when frames flow again', () => {
  const r = rig().run(300);
  r.run(3600, { want: false, running: false, flowing: false, fps: null, kbps: null, camera: false }); assert.deepEqual(r.kinds(), ['stopped:up']);
  r.run(60, { want: true, running: true }); assert.equal(r.rung.length, 1, 'button pressed, no frames yet');
  r.run(60, OK); assert.deepEqual(r.kinds(), ['stopped:up', 'stopped:down']);
});

test('started by hand but never works: down, then a single "back"', () => {
  const r = rig().run(300); r.run(60, { want: false, running: false, flowing: false, fps: null, kbps: null });
  r.run(400, { want: true }); assert.deepEqual(r.kinds(), ['stopped:up', 'stream:up']);
  r.run(120, OK); assert.deepEqual(r.kinds(), ['stopped:up', 'stream:up', 'stream:down']);
});

test('camera lost and back', () => {
  const r = rig().run(300); r.run(115, { camera: false }); assert.deepEqual(r.kinds(), []);
  r.run(3600); assert.deepEqual(r.kinds(), ['camera:up']); r.run(60, { camera: true }); assert.deepEqual(r.kinds(), ['camera:up', 'camera:down']);
});

test('a flapping camera is limited by the cooldown, but a lasting loss still rings', () => {
  const r = rig().run(300);
  for (let i = 0; i < 10; i++) { r.run(150, { camera: false }); r.run(60, { camera: true }); }     // 35 minutes of flapping
  assert.ok(r.kinds().filter(k => k === 'camera:up').length <= 4, r.kinds().join());
  const n = r.rung.length; r.run(1200, { camera: false }); assert.equal(r.rung.length, n + 1); assert.equal(r.rung.at(-1).kind, 'camera');
});

test('low fps and low bitrate, only after lowAfter, and not while the stream is down', () => {
  const r = rig().run(300); r.run(100, { fps: 30 }); assert.deepEqual(r.kinds(), []);
  r.run(60); assert.deepEqual(r.kinds(), ['fps:up']); assert.match(r.rung[0].body, /^30 /);
  r.run(60, { fps: 60 }); r.run(150, { kbps: 5000 }); assert.deepEqual(r.kinds(), ['fps:up', 'fps:down', 'kbps:up']);
  const q = rig().run(300).run(1000, { running: false, flowing: false, fps: 0, kbps: 0 }); assert.deepEqual(q.kinds(), ['stream:up']);
});

test('a dip shorter than lowAfter does not ring', () => {
  const r = rig().run(300); for (let i = 0; i < 20; i++) { r.run(60, { fps: 20 }); r.run(30, { fps: 60 }); } assert.deepEqual(r.kinds(), []);
});

test('many restarts ring once; the dashboard resetting the counter is not a restart', () => {
  const r = rig().run(300);
  for (let i = 1; i <= 4; i++) r.run(60, { restarts: { ffmpeg: i, chromium: 0 } });
  assert.deepEqual(r.kinds(), []); r.run(60, { restarts: { ffmpeg: 0, chromium: 0 } }); assert.deepEqual(r.kinds(), []);
  r.run(60, { restarts: { ffmpeg: 1, chromium: 0 } }); assert.deepEqual(r.kinds(), ['restarts:up']);
  r.run(3600); assert.deepEqual(r.kinds(), ['restarts:up', 'restarts:down']);
});

test('a crash loop that takes the stream down is one alert, not two', () => {
  const r = rig().run(300); let n = 0;
  for (let i = 0; i < 30; i++) r.run(5, { running: i % 2 === 0, flowing: false, fps: null, kbps: null, restarts: { ffmpeg: ++n, chromium: 0 } });
  r.run(300, { ...OK, restarts: { ffmpeg: n, chromium: 0 } }); assert.deepEqual(r.kinds(), ['stream:up', 'stream:down']);
});

test('a container restart neither repeats the alert nor loses the recovery', () => {
  const a = rig().run(300).run(120, { running: false, flowing: false }); assert.deepEqual(a.kinds(), ['stream:up']); a.dog.save();
  const b = rig(a.file); b.t = a.t + 20000; b.run(300, { running: false, flowing: false }); assert.deepEqual(b.kinds(), []);
  b.run(60, OK); assert.deepEqual(b.kinds(), ['stream:down']);
});

test('the server was off: says so after boot', () => {
  const a = rig().run(300); a.dog.save();
  const b = rig(a.file); b.t = a.t + 42 * 60000; b.run(300, OK); assert.deepEqual(b.kinds(), ['server:down']); assert.match(b.rung[0].body, /42 دقيقة/);
});

test('limits are clamped, kept, and a broken file does not matter', () => {
  const r = rig(); const c = r.dog.setConfig({ downAfter: 1, fpsPct: 500, cooldown: 'x', nope: 1 });
  assert.equal(c.downAfter, 20); assert.equal(c.fpsPct, 99); assert.equal(c.cooldown, 10); assert.equal(c.nope, undefined);
  assert.equal(rig(r.file).dog.config().downAfter, 20);
  fs.writeFileSync(r.file, '{broken'); assert.equal(rig(r.file).dog.config().downAfter, 60);
});

test('a notify that throws or rejects does not break the watchdog', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wd-')), 'w.json'); let t = 1e12, n = 0;
  const dog = create({ file, now: () => t, notify: () => { n++; if (n === 1) throw new Error('x'); return Promise.reject(new Error('y')); } });
  const go = (s, c) => { for (let i = 0; i < s; i += 5) { t += 5000; dog.tick({ ...OK, ...c }); } };
  go(200); go(120, { flowing: false }); go(60); assert.equal(n, 2); assert.equal(dog.history().length, 2); await new Promise(r => setTimeout(r, 10));
});

test('Meter: sees a collapse that ffmpeg\'s own average hides', () => {
  const m = new Meter(); let t = 1e12, frame = 5184000, kb = 129600000;             // a day at 60 fps, 12 Mbps
  const line = () => `frame=${frame} fps= 60 q=23.0 size=${kb}kB time=24:00:00.00 bitrate=12000.1kbits/s speed=   1x    \r`;
  for (let i = 0; i < 60; i++) { t += 500; frame += 30; kb += 732; m.feed(line(), t); }
  assert.ok(Math.abs(m.read(t).fps - 60) < 1); assert.ok(Math.abs(m.read(t).kbps - 12000) < 200, String(m.read(t).kbps));
  for (let i = 0; i < 60; i++) { t += 500; frame += 5; kb += 100; m.feed(line(), t); }
  assert.ok(Math.abs(m.read(t).fps - 10) < 1); assert.ok(m.flowing(t));
  for (let i = 0; i < 40; i++) { t += 500; m.feed(line(), t); }                      // prints, but no new frames
  assert.equal(m.flowing(t), false); assert.equal(m.read(t).fps, 0);
  frame = 0; kb = 0; t += 500; m.feed(line(), t); assert.equal(m.read(t).fps, null); // a new ffmpeg
  assert.equal(m.read(t + 60000).fps, null);
});

test('Meter: newer ffmpeg (KiB) and N/A sizes', () => {
  const m = new Meter(); m.feed('frame=    1 fps=0.0 q=0.0 size=       0KiB time=x', 1000); m.feed('frame=  601 fps= 60 q=1 size=   15000KiB time=x', 11000);
  assert.equal(m.read(11000).fps, 60); assert.equal(m.read(11000).kbps, 12288);
  const n = new Meter(); n.feed('frame=1 fps=0 q=0 size=N/A time=x', 0); n.feed('frame=601 fps=60 q=0 size=N/A time=x', 10000); assert.deepEqual(n.read(10000), { fps: 60, kbps: null });
});

test('span reads as Arabic', () => { assert.deepEqual([60e3, 120e3, 300e3, 42 * 60e3, 3600e3, 3900e3].map(span), ['دقيقة', 'دقيقتين', '5 دقائق', '42 دقيقة', 'ساعة', 'ساعة و5 دقائق']); });
