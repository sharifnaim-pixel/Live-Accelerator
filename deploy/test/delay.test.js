// node --test deploy/test/delay.test.js     the delay and the cutting; the last two tests need a real ffmpeg
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync, spawn } = require('child_process');
const { Joiner, tags, kindOf, AUDIO, VIDEO } = require('../control/flv'), delay = require('../control/delay');
const MIN = 60000, T0 = 1.7e12;
const PROF = { id: 't', encode: [], width: 320, height: 180, fps: 30, kbps: 500 };

function rig(t, { minutes = 5, clips = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taqat-delay-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = { dir, t: T0 }; r.make = () => delay.create({ dir, backSoon: 'x', profile: () => PROF, now: () => r.t, log: () => {} });
  r.d = r.make(); if (minutes) r.d.setMinutes(minutes);
  const clip = (id, soon, n) => ({ id, soon, prof: 't', ms: n * 2000, files: Array.from({ length: n }, (_, i) => ({ file: id + i, ms: 2000, prof: 't' })) });
  if (clips) r.d._fillers([clip('soon', true, 2), clip('a', false, 2), clip('b', false, 1)]);
  // record [from, to) seconds after T0
  r.rec = (from, to) => { fs.mkdirSync(path.join(dir, 'seg'), { recursive: true }); for (let s = from; s < to; s += 2) { const f = path.join(dir, 'seg', 'x'); fs.writeFileSync(f, ''); r.d.addSegment(f, T0 + s * 1000, 2000, 't'); } };
  // what airs from second a to b: content seconds, or the filler's name
  r.air = (a, b) => { const out = []; for (let s = a; s < b; s += 2) { const n = r.d.next(T0 + s * 1000); out.push(!n ? null : n.filler ? n.file : (n.start - T0) / 1000); } return out; };
  return r;
}

test('content airs exactly `minutes` later; before that, the playlist round and round (no back-soon)', t => {
  const r = rig(t); r.rec(0, 20); r.t = T0 + 20000;
  assert.deepEqual(r.air(286, 306), ['a0', 'a1', 'b0', 'a0', 'a1', 'b0', 'a0', 0, 2, 4]);
});
test('a cut with an end is left out, widened to whole files: the stream goes straight on, and the delay gets shorter', t => {
  const r = rig(t); r.rec(0, 40); r.t = T0 + 40000;
  r.d.cut({ from: T0 + 5000, to: T0 + 9000 });
  assert.deepEqual(r.air(300, 316), [0, 2, 10, 12, 14, 16, 18, 20]);
  assert.equal(r.d.status().shortenedMs, 6000); assert.equal(r.d.airDelayMs(), 5 * MIN - 6000);
});
test('emergency: cuts the last minute and goes on until ended', t => {
  const r = rig(t); r.rec(0, 120); r.t = T0 + 120000;
  const c = r.d.cut({ last: 60 }); assert.equal(c.to, null); assert.equal(c.late, 0);
  assert.equal(r.d.cut({ last: 60 }).id, c.id, 'pressing twice is one cut');
  r.rec(120, 180); r.t = T0 + 150000; r.d.endCut(c.id);
  const a = r.air(300, 480);
  assert.deepEqual(a.filter(x => typeof x === 'number'), [...Array.from({ length: 30 }, (_, i) => i * 2), ...Array.from({ length: 10 }, (_, i) => 160 + i * 2)], 'ends 10 s later: the hall reaches the screen late');
});
test('undo before it airs; a cut that is on air or past says so', t => {
  const r = rig(t); r.rec(0, 100); r.t = T0 + 100000;
  const c = r.d.cut({ from: T0 + 10000, to: T0 + 20000 }); r.d.undo(c.id); assert.equal(r.d.status().cuts.length, 0);
  r.t = T0 + 350000; r.air(300, 354);
  assert.throws(() => r.d.cut({ from: T0 + 10000, to: T0 + 20000 }), delay.DelayError);
  const late = r.d.cut({ from: T0 + 44000, to: T0 + 80000 }); assert.equal(late.late, 10000); assert.equal(r.d.status().cuts[0].state, 'airing');
  r.t = T0 + 400000; assert.throws(() => r.d.undo(late.id), delay.DelayError);
});
test('no filler ready: the cut is still left out, and nothing is sent while a cut has no end', t => {
  const r = rig(t, { clips: false }); r.rec(0, 60); r.t = T0 + 60000; r.d.cut({ from: T0 + 4000, to: T0 + 12000 });
  const a = r.air(300, 330); assert.deepEqual(a.slice(0, 3), [0, 2, 12]); assert.equal(r.d.status().waiting, false);   // no filler is needed to leave a cut out
  assert.ok(!a.some(x => x >= 4 && x < 12)); assert.ok(a.includes(14) || a.includes(16), String(a));
});
test('a cut that has no end yet is covered with back-soon first, then the playlist', t => {
  const r = rig(t, { clips: false }); r.rec(0, 40); r.t = T0 + 40000; r.d.cut({ last: 20 });
  const a = r.air(300, 330); assert.ok(a.includes(null)); assert.ok(!a.some(x => x >= 20), String(a));
});
test('an emergency cut starts with back-soon, then the playlist', t => {
  const r = rig(t); r.rec(0, 40); r.t = T0 + 40000; r.d.cut({ last: 20 });
  assert.deepEqual(r.air(300, 340).slice(0, 12), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 'soon0', 'soon1']);
});
test('a gap in the recording is covered and the time stays right', t => {
  const r = rig(t); r.rec(0, 6); r.rec(13, 21); r.t = T0 + 21000;
  const a = r.air(300, 320); assert.deepEqual(a.slice(0, 4), [0, 2, 4, 'a0']); assert.deepEqual(a.slice(-2), [17, 19]);
});
test('delay up: filler until it fits; delay down: skips ahead', t => {
  const r = rig(t); r.rec(0, 600); r.t = T0 + 400000;
  assert.deepEqual(r.air(400, 404), [100, 102]); r.d.setMinutes(6);
  const a = r.air(404, 470); assert.equal(a.filter(x => typeof x === 'string').length, 29); assert.equal(a.find(x => typeof x === 'number'), 104);
  r.d.setMinutes(1); assert.deepEqual(r.air(470, 474), [410, 412]);
});
test('a restart keeps the delay, the recording and the cuts', t => {
  const r = rig(t); r.rec(0, 40); r.t = T0 + 40000; r.d.cut({ from: T0 + 2000, to: T0 + 4000 }); const f = r.d._fillers();
  r.d = r.make(); r.d._fillers(f); assert.equal(r.d.minutes, 5); assert.deepEqual(r.air(300, 306), [0, 4, 6]);
});
test('rules for the length, and for turning it off', t => {
  const r = rig(t); for (const bad of [-1, 61, 1.5, '', null, 'x']) assert.throws(() => r.d.setMinutes(bad), delay.DelayError);
  assert.throws(() => r.d.cut({ from: 5, to: 2 }), delay.DelayError); assert.throws(() => r.d.cut({}), delay.DelayError);
  r.rec(0, 10); const c = r.d.cut({ last: 60 }); assert.throws(() => r.d.setMinutes(0), delay.DelayError);
  r.d.endCut(c.id); r.d.setMinutes(0); assert.deepEqual(fs.readdirSync(path.join(r.dir, 'seg')), []);
  assert.throws(() => r.d.cut({ last: 60 }), delay.DelayError);
});
test('aired files are deleted, waiting ones are not', t => {
  const r = rig(t); r.rec(0, 100); r.t = T0 + 380000; r.d.prune();
  assert.equal(fs.readdirSync(path.join(r.dir, 'seg')).length, 41);
});

// ---------- with a real ffmpeg ----------
const noFf = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const enc = br => ['-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-b:v', br + 'k', '-maxrate', br + 'k', '-bufsize', br * 2 + 'k', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
  '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'];
const probe = (f, ...a) => spawnSync('ffprobe', ['-v', 'error', ...a, '-of', 'csv=p=0', f], { encoding: 'utf8', maxBuffer: 1e8 });

test('real ffmpeg: recording + filler become one clean stream', { skip: noFf, timeout: 120000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taqat-delay-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const png = path.join(dir, 'p.png'); spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=500x500', '-frames:v', '1', png]);
  const soon = path.join(__dirname, '../../assets/back-soon.mp4'), logs = [];
  const d = delay.create({ dir: path.join(dir, 'd'), backSoon: soon, playlist: () => [{ src: png, type: 'image', dur: 4 }, { src: path.join(dir, 'missing.mp4'), type: 'video' }], nice: false, log: (...a) => logs.push(a.join(' ')),
    profile: () => ({ id: 't', encode: enc(500), width: 320, height: 180, fps: 30, kbps: 500 }) });
  d.setMinutes(1); await d.buildFillers();
  assert.equal(d.status().filler.ready, 2, logs.join()); assert.equal(d.status().filler.ms, 34000);
  const args = d.recorderArgs(['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=30', '-f', 'lavfi', '-i', 'sine=r=48000', '-t', '10']);
  await new Promise(ok => { const c = spawn('ffmpeg', args); c.stdout.on('data', x => d.onRecorderData(x.toString())); c.stderr.resume(); c.on('close', ok); });
  const segs = d.segmentsAt(0, 1e15); assert.equal(segs.length, 5);
  const j = new Joiner(), F = d._fillers(), order = [segs[0], segs[1], F[0].files[0], F[1].files[0], F[1].files[1], segs[3], segs[4]];
  const parts = order.map(s => j.add(fs.readFileSync(s.file))), out = path.join(dir, 'out.flv'); fs.writeFileSync(out, Buffer.concat(parts.map(p => p.data)));
  for (const p of parts) assert.ok(Math.abs(p.ms - 2000) < 5, 'ms ' + p.ms);
  const last = { [AUDIO]: -1, [VIDEO]: -1 }; let configs = 0;
  for (const x of tags(fs.readFileSync(out))) { const k = kindOf(x); if (k === 'config') configs++; if (k === 'data') { assert.ok(x.ts > last[x.type] && x.ts - last[x.type] < 90, `${x.type} ${last[x.type]}→${x.ts}`); last[x.type] = x.ts; } }
  assert.equal(configs, 2, 'the filler has the very same encoder settings');
  const r = spawnSync('ffmpeg', ['-v', 'warning', '-i', out, '-f', 'null', '-'], { encoding: 'utf8' }); assert.equal(r.stderr, '');
  assert.equal(probe(out, '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames').stdout.trim(), '420');
});

test('real ffmpeg: the sender gets the picture late, with the cut covered', { skip: noFf || !process.env.SLOW && 'set SLOW=1 (a minute)', timeout: 90000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taqat-delay-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const d = delay.create({ dir: path.join(dir, 'd'), backSoon: path.join(__dirname, '../../assets/back-soon.mp4'), nice: false, minute: 20000, log: console.log, profile: () => ({ id: 't', encode: enc(500), width: 320, height: 180, fps: 30, kbps: 500 }) });
  d.setMinutes(1); await d.buildFillers();
  // the hall: pure green; for the "incident" the test cuts by time
  const rec = spawn('ffmpeg', d.recorderArgs(['-re', '-f', 'lavfi', '-i', 'color=green:s=320x180:r=30', '-re', '-f', 'lavfi', '-i', 'sine=r=48000'])); rec.stderr.resume(); rec.stdout.on('data', x => d.onRecorderData(x.toString()));
  const out = path.join(dir, 'yt.flv'), t0 = Date.now(), snd = spawn('ffmpeg', ['-v', 'warning', '-re', '-f', 'flv', '-i', 'pipe:0', '-c', 'copy', '-f', 'flv', out]); let err = ''; snd.stderr.on('data', x => err += x);
  d.feed(snd);
  await new Promise(r => setTimeout(r, 18000)); d.cut({ from: t0 + 8000, to: t0 + 14000 });
  await new Promise(r => setTimeout(r, 25000)); rec.kill('SIGKILL'); snd.stdin.end(); await new Promise(ok => snd.once('close', ok));
  // green or not, once a second
  const px = spawnSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', 'fps=1,scale=1:1,format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 }).stdout;
  const green = Array.from({ length: px.length / 3 }, (_, i) => px[i * 3] < 30 && px[i * 3 + 1] > 90 && px[i * 3 + 2] < 30 ? 'G' : '.').join('');
  console.log(green); assert.equal(err, ''); assert.match(green, /^\.{19,23}G{5,9}\.{6,10}G{8,}$/);
});
