// The delay between the hall and YouTube, and cutting parts out before they get there.
//
//   recorder (ffmpeg): screen + sound → 2-second FLV files in data/delay/seg, named <start>-<ms>-<profile>.flv
//   sender   (ffmpeg): stdin → YouTube, without encoding again. feed() below gives it the files, `minutes` late.
//
// One rule decides what goes out: the content on air is the content of (now − delay). A cut that has an end is
// simply left out: the stream goes on with what comes after it, so the delay gets that much shorter (`skew`).
// A gap in the recording, a delay that just grew, or a cut that has not ended yet (an emergency one, the stream
// must say something) is covered with filler: «نعود قريباً» for the emergency cut, and only the break playlist
// while the delay is filling up (after «تطبيق») or for a gap.
// Cut content must never go out: a file that touches a cut is not sent, and with no filler ready nothing is sent.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
const { Joiner, measure } = require('./flv');

const SEC = 1000, MIN = 60 * SEC, MAX_MINUTES = 60;
const SEG = 2 * SEC;
const LEAD = 4 * SEC;            // files are handed to the sender this long before they go out
const BEHIND = 6 * SEC;          // later than the rule by more than this: skip ahead
const HALL_LAG = 10 * SEC;       // the hall's picture reaches the server's screen a few seconds late
const KEEP_AIRED = 60 * SEC;     // aired files stay on disk this long
const FILLER_MAX = 60 * MIN;     // of break videos, encoded beforehand
const NAME = /^(\d+)-(\d+)-([\w]+)\.flv$/;
const sleep = ms => new Promise(r => setTimeout(r, ms));

class DelayError extends Error {}

// profile(): { id, encode: [ffmpeg output options], width, height, fps, kbps }   changes with the bitrate
// playlist(): [{ src, type: 'video' | 'image', dur }], files on this server;  backSoon: the built-in video
function create({ dir, backSoon, profile, playlist = () => [], log = () => {}, event = () => {}, now = Date.now, ffmpeg = 'ffmpeg', nice = true, minute = MIN }) {
  const SEGS = path.join(dir, 'seg'), FILL = path.join(dir, 'filler'), STATE = path.join(dir, 'state.json');
  let st = { minutes: 0, cuts: [] }, segs = [], fillers = [];
  let head = null;                      // content time of the next thing to send
  let fill = null;                      // { clip, i }: where we are in the filler, null while real content plays
  let filling = false, waiting = false, onAir = null;
  let skew = 0;                         // how much content the cuts left out: the delay on air is that much shorter

  try { st = { ...st, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; } catch {}
  const save = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(STATE + '.tmp', JSON.stringify(st), { mode: 0o600 }); fs.renameSync(STATE + '.tmp', STATE); };
  const parse = (d, f) => { const m = f.match(NAME); return m && { start: +m[1], ms: +m[2], end: +m[1] + +m[2], prof: m[3], file: path.join(d, f) }; };
  const ls = d => { try { return fs.readdirSync(d); } catch { return []; } };
  const rm = f => { try { fs.rmSync(f, { recursive: true, force: true }); } catch {} };
  for (const f of ls(SEGS)) { const s = parse(SEGS, f); if (s) segs.push(s); else rm(path.join(SEGS, f)); }
  segs.sort((a, b) => a.start - b.start);

  const delayMs = () => st.minutes * minute;
  const airDelayMs = () => Math.max(0, delayMs() - skew);        // the delay the viewers really have
  const isOpenCut = s => st.cuts.some(c => !c.to && s.end > c.from);
  const isCut = s => st.cuts.some(c => s.start < (c.to || Infinity) && s.end > c.from);

  // ---------- recording ----------
  let run = null;
  // input: ffmpeg options of the picture and the sound
  function recorderArgs(input) {
    fs.mkdirSync(SEGS, { recursive: true });
    for (const f of ls(SEGS)) if (f.startsWith('rec-')) rm(path.join(SEGS, f));   // half a file from a killed recorder
    const p = profile();
    run = { prefix: 'rec-' + now() + '-', prof: p.id, t0: null, rest: '' };
    return ['-hide_banner', '-loglevel', 'warning', ...input, ...p.encode,
      '-output_ts_offset', '1', '-f', 'segment', '-segment_time', String(SEG / SEC), '-segment_format', 'flv', '-segment_format_options', 'flvflags=no_duration_filesize',
      '-segment_list', 'pipe:1', '-segment_list_type', 'csv', '-segment_list_size', '0', path.join(SEGS, run.prefix + '%d.flv')];
  }
  // The recorder prints "file,start,end" when a file is complete
  function onRecorderData(text) {
    if (!run) return;
    const lines = (run.rest + text).split(/\r?\n/); run.rest = lines.pop().slice(-500);
    for (const l of lines) {
      const m = l.match(/(rec-\d+-\d+\.flv),/);
      if (!m || !m[1].startsWith(run.prefix)) continue;
      // measured from the file: ffmpeg's own numbers are wrong for the first one
      const file = path.join(SEGS, m[1]); let d = null; try { d = measure(fs.readFileSync(file)); } catch {}
      if (!d) { rm(file); continue; }
      if (run.t0 === null) run.t0 = now() - d.first - d.ms;
      addSegment(file, Math.round(run.t0 + d.first), d.ms, run.prof);
    }
  }
  function addSegment(file, start, ms, prof) {
    if (!st.minutes) return rm(file);                             // the delay was turned off meanwhile
    const to = path.join(SEGS, `${start}-${ms}-${prof}.flv`);
    try { fs.renameSync(file, to); } catch (e) { return log('delay: lost a segment:', e.message); }
    segs.push({ start, ms, end: start + ms, prof, file: to });
  }
  function prune() {
    const old = now() - delayMs() - KEEP_AIRED;
    while (segs.length && segs[0].end < old) rm(segs.shift().file);
    const n = st.cuts.length; st.cuts = st.cuts.filter(c => !c.to || c.to > old - 12 * 60 * MIN).slice(-50);
    if (st.cuts.length !== n) save();
  }

  // ---------- filler ----------
  // Encoded beforehand with the stream's own settings, so the sender can switch to it without a break.
  let building = false, wantedKey = '';
  const clipId = (it, prof) => { const s = fs.statSync(it.src); return crypto.createHash('sha1').update([it.src, s.size, s.mtimeMs, it.type, it.dur, prof].join('|')).digest('hex').slice(0, 16); };
  function loadClip(id, soon) {
    const files = ls(path.join(FILL, id)).map(f => parse(path.join(FILL, id), f)).filter(Boolean).sort((a, b) => a.start - b.start);
    return files.length ? { id, soon, prof: files[0].prof, files, ms: files.reduce((n, f) => n + f.ms, 0) } : null;
  }
  const wanted = () => [{ src: backSoon, type: 'video', soon: true }, ...playlist()].flatMap(it => { try { return [{ ...it, id: clipId(it, profile().id) }]; } catch { return []; } });
  function encodeClip(it, left) {
    const p = profile(), tmp = path.join(FILL, 'tmp-' + it.id); rm(tmp); fs.mkdirSync(tmp, { recursive: true });
    const secs = it.type === 'image' ? Math.max(3, +it.dur || 8) : Math.floor(left / SEC);
    const args = ['-hide_banner', '-loglevel', 'error', '-threads', '1', ...(it.type === 'image' ? ['-loop', '1', '-framerate', String(p.fps)] : []), '-i', it.src,
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v:0', '-map', '1:a:0', '-t', String(secs), '-shortest',
      '-vf', `scale=${p.width}:${p.height}:force_original_aspect_ratio=decrease:out_range=tv,pad=${p.width}:${p.height}:-1:-1,setsar=1,fps=${p.fps},format=yuv420p,setparams=range=unknown:color_primaries=unknown:color_trc=unknown:colorspace=unknown`,
      ...p.encode, '-threads', '1', '-output_ts_offset', '1', '-f', 'segment', '-segment_time', String(SEG / SEC), '-segment_format', 'flv', '-segment_format_options', 'flvflags=no_duration_filesize',
      '-segment_list', 'pipe:1', '-segment_list_type', 'csv', path.join(tmp, '%d.flv')];
    return new Promise(done => {
      const c = nice ? spawn('nice', ['-n', '19', ffmpeg, ...args]) : spawn(ffmpeg, args);
      let out = '', err = '';
      c.stdout.on('data', d => out += d); c.stderr.on('data', d => err = (err + d).slice(-300));
      c.on('error', e => { err = e.message; done(false); });
      c.on('close', code => {
        const rows = [...out.matchAll(/^(\d+)\.flv,/gm)];
        if (code || !rows.length) { log('delay: cannot prepare', path.basename(it.src), err.trim()); rm(tmp); return done(false); }
        rows.forEach((m, i) => { const f = path.join(tmp, m[1] + '.flv'), d = measure(fs.readFileSync(f)); if (d) fs.renameSync(f, path.join(tmp, `${i}-${d.ms}-${p.id}.flv`)); else rm(f); });
        rm(path.join(FILL, it.id)); fs.renameSync(tmp, path.join(FILL, it.id)); done(true);
      });
    });
  }
  const failedAt = new Map();
  async function buildFillers() {
    if (building || !st.minutes) return;
    building = true;
    try {
      const list = wanted(); wantedKey = list.map(i => i.id).join();
      let total = 0, ok = true;
      const ready = [];
      for (const it of list) {
        if (total >= FILLER_MAX) break;
        let c = loadClip(it.id, it.soon);
        if (!c && now() - (failedAt.get(it.id) || 0) > 10 * MIN) {
          if (await encodeClip(it, FILLER_MAX - total)) c = loadClip(it.id, it.soon); else failedAt.set(it.id, now());
        }
        if (!c) { ok = ok && !it.soon; continue; }
        ready.push(c); total += c.ms;
        // usable as soon as it is ready; the previous set stays until the new one is complete
        if (!fillers.length) fillers = ready.slice();
        else if (!fillers.some(f => f.id === c.id)) fillers.push(c);
      }
      if (ok && ready.length && list.map(i => i.id).join() === wanted().map(i => i.id).join()) {
        const keep = new Set(ready.map(c => c.id)); fillers = ready;
        for (const f of ls(FILL)) if (!keep.has(f)) rm(path.join(FILL, f));
      }
    } catch (e) { log('delay: filler:', e.message); }
    building = false;
  }
  // The playlist round and round (or «نعود قريباً» looping when the playlist is empty). «نعود قريباً» comes first,
  // once, only when asked: for an emergency cut that is still going.
  function nextFiller(prof, withSoon = false) {
    const same = fillers.filter(c => c.prof === prof), all = same.length ? same : fillers;
    if (!all.length) return null;
    const soon = all.find(c => c.soon), rest = all.filter(c => !c.soon);
    const start = (withSoon && soon) || rest[0] || soon || all[0];
    if (!fill || !all.some(c => c.id === fill.clip.id)) fill = { clip: start, i: 0 };
    if (fill.i >= fill.clip.files.length) {
      const k = rest.findIndex(c => c.id === fill.clip.id);
      fill = { clip: rest.length ? rest[(k + 1) % rest.length] : start, i: 0 };
    }
    return fill.clip.files[fill.i++];
  }

  // ---------- what goes out ----------
  // the first recorded file after a run of cut ones, with nothing missing in between; null while the cut has no end
  function afterCut(s) {
    let prev = s;
    for (let i = segs.indexOf(s) + 1; i < segs.length; i++) {
      const x = segs[i];
      if (x.start - prev.end >= 1500) return null;
      if (!isCut(x)) return x;
      prev = x;
    }
    return null;
  }
  // airtime: when the asked-for piece will be on air → { file, ms, prof, filler } or null (nothing may be sent now)
  function next(airtime, prof = profile().id) {
    const target = airtime - delayMs() + skew;
    if (head === null || head < target - BEHIND) head = target;
    const early = head > target + 3 * SEC;                       // the delay has just grown
    const s = early ? null : segs.find(x => x.start >= head - SEC && x.end > head);
    if (s && s.start - head < 1500 && !isCut(s)) {
      head = s.end; fill = null; filling = waiting = false;
      return { file: s.file, ms: s.ms, prof: s.prof, filler: false, start: s.start };
    }
    // a cut with an end: leave it out and go on right after it (its files are never read)
    if (s && s.start - head < 1500 && isCut(s)) {
      const x = afterCut(s);
      if (x) { skew += Math.max(0, x.start - head); head = x.end; fill = null; filling = waiting = false; return { file: x.file, ms: x.ms, prof: x.prof, filler: false, start: x.start }; }
    }
    const f = nextFiller(prof, !!s && isOpenCut(s));
    filling = true; waiting = !f;
    if (!f) return null;
    if (!early) head += f.ms;
    return { file: f.file, ms: f.ms, prof: f.prof, filler: true };
  }

  // Keeps one sender fed until it exits
  async function feed(child) {
    const alive = () => child.exitCode === null && child.signalCode === null && !child.stdin.destroyed;
    const join = new Joiner(), t0 = now();
    let sent = 0, prof = null;
    child.stdin.on('error', () => {});
    while (alive()) {
      if (sent < now() - t0 - LEAD) sent = now() - t0;            // the connection stalled: the rest airs from now on
      if (sent - (now() - t0) > LEAD) { await sleep(200); continue; }
      const n = next(t0 + sent, prof || undefined);
      if (!n) { await sleep(500); continue; }
      // recorded with other settings (new bitrate or size), or running for 20 days (FLV time is 32 bits): a new
      // connection, which control.js opens at once
      if (prof && n.prof !== prof || sent > 20 * 864e5) { log('delay: new encoder settings, reconnecting'); child.stdin.end(); return; }
      prof = n.prof;
      let buf; try { buf = await fs.promises.readFile(n.file); } catch (e) { log('delay: cannot read', path.basename(n.file)); continue; }
      const r = join.add(buf); if (!r.ms) continue;
      sent += r.ms;
      if (!n.filler) onAir = { t: n.start, at: now() };
      if (!child.stdin.write(r.data)) await new Promise(ok => { const go = () => { child.stdin.off('drain', go); child.off('exit', go); ok(); }; child.stdin.once('drain', go); child.once('exit', go); });
    }
  }

  // ---------- the admin's side ----------
  function setMinutes(v) {
    const m = Number(v);
    if (v === '' || v == null || !Number.isInteger(m) || m < 0 || m > MAX_MINUTES) throw new DelayError(`مدة التأخير رقم صحيح من 0 إلى ${MAX_MINUTES} دقيقة`);
    if (!m && st.cuts.some(c => !c.to)) throw new DelayError('يوجد قطع مستمر. اضغط «انتهى الخلل» قبل إلغاء التأخير');
    if (m > st.minutes) {
      const need = (m + 2) * 60 * (profile().kbps + 200) / 8 * 1000;
      let free = Infinity; try { fs.mkdirSync(dir, { recursive: true }); const f = fs.statfsSync(dir); free = f.bavail * f.bsize; } catch {}
      if (need * 1.3 + 1e9 > free) throw new DelayError(`مساحة السيرفر لا تكفي: التأخير يحتاج نحو ${(need / 1e9).toFixed(1)} جيجا`);
    }
    st.minutes = m; save();
    if (!m) { for (const s of segs) rm(s.file); segs = []; head = null; fill = null; skew = 0; filling = waiting = false; st.cuts = st.cuts.filter(c => c.to); save(); }
  }
  const needOn = () => { if (!st.minutes) throw new DelayError('فعّل التأخير أولاً: بدون تأخير يصل البث إلى يوتيوب مباشرة'); };
  // The part that is out already (or handed to the sender) cannot be cut any more
  const edge = () => Math.max(head || 0, now() - delayMs() + skew);
  function cut(b) {
    needOn();
    let from, to = null;
    if (b && b.last != null) {
      if (!(+b.last > 0)) throw new DelayError('مدة القطع غير صحيحة');
      from = now() - b.last * SEC;
      const open = st.cuts.find(c => !c.to); if (open) return { ...open, late: 0 };
    } else {
      from = Number(b && b.from); to = Number(b && b.to);
      if (!Number.isFinite(from) || !Number.isFinite(to) || !from || to <= from) throw new DelayError('حدّد بداية المقطع ونهايته');
      if (to > now()) to = now();
      if (to <= edge()) throw new DelayError('هذا المقطع وصل إلى يوتيوب ولا يمكن قطعه من هنا');
      if (to <= from) throw new DelayError('حدّد بداية المقطع ونهايته');
    }
    const late = Math.max(0, edge() - from);
    const c = { id: crypto.randomBytes(5).toString('hex'), from: Math.round(from + late), to: to && Math.round(to), at: now() };
    st.cuts.push(c); save();
    return { ...c, late: Math.round(late) };
  }
  function endCut(id) {
    const c = st.cuts.find(x => x.id === id && !x.to);
    if (!c) throw new DelayError('لا يوجد قطع مستمر');
    c.to = now() + HALL_LAG; save(); return c;
  }
  function undo(id) {
    const c = st.cuts.find(x => x.id === id);
    if (!c) throw new DelayError('المقطع غير موجود');
    if (c.to && c.to <= edge()) throw new DelayError('مرّ وقت هذا المقطع ولا يمكن التراجع عنه');
    st.cuts = st.cuts.filter(x => x !== c); save(); return c;
  }
  function status() {
    const t = now(), e = edge();
    const ranges = [];                                            // what is recorded, joined into stretches
    for (const s of segs) { const r = ranges[ranges.length - 1]; if (r && s.start - r[1] < 1500) r[1] = s.end; else ranges.push([s.start, s.end]); }
    return { minutes: st.minutes, max: MAX_MINUTES, shortenedMs: skew, now: t, edge: e, filling: !!st.minutes && filling, waiting, ranges,
      cuts: st.cuts.map(c => ({ ...c, state: c.to && c.to <= e ? 'done' : c.from <= e ? 'airing' : 'waiting' })),
      filler: { ready: fillers.length, wanted: st.minutes ? wantedKey.split(',').filter(Boolean).length : 0, building, ms: fillers.reduce((n, c) => n + c.ms, 0) } };
  }
  // the recorded files from content time t on, for watching a moment in the dashboard
  function segmentsAt(t, ms = 1) { return segs.filter(s => s.end > t && s.start < t + ms); }

  return { get minutes() { return st.minutes; }, delayMs, airDelayMs, setMinutes, cut, endCut, undo, next, status, segmentsAt, recorderArgs, onRecorderData, addSegment, feed, buildFillers, prune,
    recordedAt: () => segs.length ? segs[segs.length - 1].end : 0, _fillers: f => { if (f) fillers = f; return fillers; } };
}
module.exports = { create, DelayError, MAX_MINUTES };
