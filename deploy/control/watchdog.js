// Stream watchdog: decides when the owners' phones should ring. It runs here, on the server, so alerts arrive
// with the app closed. control.js calls tick() every few seconds with what it sees; this module keeps the
// timers and calls notify() once per incident, and once more when the incident is over.
//
// It never touches the stream. Everything it remembers is in data/watchdog.json, so a restart of the container
// neither repeats an alert nor loses the "back again" message.
const fs = require('fs'), path = require('path');

const SEC = 1000, MIN = 60 * SEC;

// Limits the owners can change from the app: [default, min, max]
const LIMITS = {
  downAfter:    [60, 20, 1800],      // s without frames before "the stream is down"
  cameraAfter:  [120, 20, 3600],     // s without the hall camera
  lowAfter:     [120, 30, 1800],     // s below the fps / bitrate limit
  fpsPct:       [80, 10, 99],        // % of the target frame rate
  kbpsPct:      [60, 10, 99],        // % of the target bitrate
  restartMax:   [5, 2, 50],          // this many automatic restarts…
  restartMin:   [30, 5, 240],        // …within this many minutes
  cooldown:     [10, 0, 240]         // min before the same alert may ring again
};
const RECOVER = 30 * SEC;            // must stay good this long before "back again" (no ping-pong)
const START_GRACE = 90 * SEC;        // after a start or a boot the encoder needs a moment
const OFFLINE = 3 * MIN;             // a gap this long between two ticks = the server itself was off
const HISTORY = 200;

// What the app shows as switches. `group` is the switch, `kind` the alert.
const GROUPS = ['stream', 'stopped', 'camera', 'quality', 'restarts', 'recovered'];

const defaults = () => Object.fromEntries(Object.entries(LIMITS).map(([k, v]) => [k, v[0]]));
function cleanConfig(b, base) {
  const c = { ...base };
  for (const [k, [, lo, hi]] of Object.entries(LIMITS)) if (b && b[k] != null && Number.isFinite(+b[k])) c[k] = Math.round(Math.max(lo, Math.min(hi, +b[k])));
  return c;
}
// "دقيقتين", "3 دقائق", "ساعة و5 دقائق"
function span(ms) {
  const word = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;
  const s = Math.max(1, Math.round(ms / SEC));
  if (s < 60) return word(s, 'ثانية', 'ثانيتين', 'ثوانٍ', 'ثانية');
  const m = Math.round(s / 60);
  if (m < 60) return word(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return word(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة') + (r ? ' و' + word(r, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة') : '');
  return word(Math.round(h / 24), 'يوم', 'يومين', 'أيام', 'يوماً');
}

// ---- real frame rate and bitrate ----
// ffmpeg's own "fps=" and "bitrate=" are averages since it started: after a day on air a collapse to 5 fps moves
// them by a hair. The frame and size counters are exact, so the rate comes from their growth over the last 20 s.
class Meter {
  constructor() { this.s = []; this.grew = 0; }
  feed(text, now = Date.now()) {
    let m, last = null;
    const re = /frame=\s*(\d+)[^\r\n]*?size=\s*(?:(\d+)\s*(?:kB|KiB)|N\/A)/gi;
    while ((m = re.exec(text))) last = m;
    if (!last) return;
    const frame = +last[1], kb = last[2] == null ? null : +last[2], prev = this.s[this.s.length - 1];
    if (prev && frame < prev[1]) this.s = [];                    // a new ffmpeg counts from zero
    if (!prev || frame !== prev[1]) this.grew = now;
    this.s.push([now, frame, kb]);
    while (this.s.length > 2 && now - this.s[1][0] >= 20 * SEC) this.s.shift();
  }
  reset() { this.s = []; this.grew = 0; }
  // null until there are 5 s to measure, or when ffmpeg went silent
  read(now = Date.now()) {
    const a = this.s[0], b = this.s[this.s.length - 1];
    if (!a || now - b[0] > 15 * SEC || b[0] - a[0] < 5 * SEC) return { fps: null, kbps: null };
    const dt = (b[0] - a[0]) / SEC;
    return { fps: +((b[1] - a[1]) / dt).toFixed(1), kbps: a[2] == null || b[2] == null ? null : Math.round((b[2] - a[2]) * 8.192 / dt) };
  }
  flowing(now = Date.now()) { return this.grew > 0 && now - this.grew < 15 * SEC; }
}

// The alert kinds: which switch they follow, how they read
const KINDS = {
  stream:   { group: 'stream', level: 'critical',
    up: i => i.late ? { title: '🔴 توقف تسجيل البث', body: `لا تُسجَّل صورة من الشاشة منذ ${span(i.now - i.since)}. الانقطاع لم يصل إلى يوتيوب بعد: يصله بعد مدة التأخير ويغطيه فيديو الاستراحة.` } : ({ title: '🔴 البث متوقف', body: `لا تصل صورة إلى يوتيوب منذ ${span(i.now - i.since)}. ${i.why || 'السيرفر يحاول إعادته وحده.'}` }),
    down: i => ({ title: '🟢 رجع البث', body: `البث شغّال من جديد بعد توقف ${span(i.now - i.since)}.` }) },
  stopped:  { group: 'stopped', level: 'warning',
    up: () => ({ title: '⏹️ أُوقف البث يدوياً', body: 'أوقف أحدهم البث من لوحة التحكم أو التطبيق.' }),
    down: i => ({ title: '🟢 رجع البث', body: `شُغّل البث من جديد بعد إيقاف ${span(i.now - i.since)}.` }) },
  camera:   { group: 'camera', level: 'warning',
    up: i => ({ title: '📷 انقطعت كاميرا القاعة', body: `الكاميرا غير متصلة منذ ${span(i.now - i.since)}. البث مستمر، والشاشة على «نعود قريباً».` }),
    down: i => ({ title: '🟢 رجعت كاميرا القاعة', body: `اتصلت الكاميرا من جديد بعد ${span(i.now - i.since)}.` }) },
  fps:      { group: 'quality', level: 'warning',
    up: i => ({ title: '⚠️ معدل الإطارات منخفض', body: `${i.value} إطاراً في الثانية والهدف ${i.target}، منذ ${span(i.now - i.since)}. الصورة قد تتقطع عند المشاهدين.` }),
    down: i => ({ title: '🟢 رجع معدل الإطارات', body: `الإطارات طبيعية من جديد بعد ${span(i.now - i.since)}.` }) },
  kbps:     { group: 'quality', level: 'warning',
    up: i => ({ title: '⚠️ معدل البت منخفض', body: `${i.value} كيلوبت في الثانية والهدف ${i.target}، منذ ${span(i.now - i.since)}. غالباً رفع السيرفر ضعيف.` }),
    down: i => ({ title: '🟢 رجع معدل البت', body: `معدل البت طبيعي من جديد بعد ${span(i.now - i.since)}.` }) },
  restarts: { group: 'restarts', level: 'warning',
    up: i => ({ title: '🔁 إعادة تشغيل متكررة', body: `${i.value} مرات خلال آخر ${span(i.target * MIN)}. البث يرجع وحده، لكن السبب يحتاج فحصاً.` }),
    down: () => ({ title: '🟢 استقر البث', body: 'توقفت إعادة التشغيل المتكررة.' }) }
};

function create({ file, notify, log = () => {}, now = Date.now }) {
  let st = { config: defaults(), incidents: {}, rang: {}, history: [], want: null, tick: 0 };
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    st = { ...st, ...j, config: cleanConfig(j.config, defaults()) };
    if (!Array.isArray(st.history)) st.history = [];
    for (const k of Object.keys(st.incidents || {})) if (!KINDS[k] || !st.incidents[k].rang) delete st.incidents[k];
  } catch {}
  const boot = now(), lastAlive = st.tick;
  let saved = 0, startedAt = boot, seenRestarts = null, restartAt = [], checkedBoot = false;

  function save() {
    try { const t = file + '.tmp'; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(t, JSON.stringify(st), { mode: 0o600 }); fs.renameSync(t, file); saved = now(); }
    catch (e) { log('watchdog: cannot save', e.message); }
  }
  function record(kind, phase, msg, sent) {
    st.history.push({ t: now(), kind, group: KINDS[kind] ? KINDS[kind].group : kind, phase, title: msg.title, body: msg.body, sent });
    if (st.history.length > HISTORY) st.history.splice(0, st.history.length - HISTORY);
  }
  function ring(kind, phase, msg, groups, level) {
    record(kind, phase, msg, true);
    try { Promise.resolve(notify({ kind, phase, groups, level, ...msg })).catch(e => log('watchdog: notify failed', e.message)); }
    catch (e) { log('watchdog: notify failed', e.message); }
  }

  // One kind, one tick. bad: true / false, or null = cannot tell now (timers stand still, nothing is announced).
  // An incident rings after `hold`, and not within `cooldown` of the previous one of its kind: a short flap in
  // that time stays quiet, but if it is still bad when the cooldown ends it rings then.
  function judge(kind, bad, hold, info, t) {
    const K = KINDS[kind];
    let i = st.incidents[kind];
    if (bad === null) { if (i && !i.rang) delete st.incidents[kind]; else if (i) i.good = null; return; }
    if (bad) {
      if (!i) i = st.incidents[kind] = { since: info.since || t, rang: false, good: null };
      i.good = null;
      if (i.rang || t - i.since < hold) return;
      const cool = kind === 'stopped' ? 0 : st.config.cooldown * MIN;
      if (st.rang[kind] && t - st.rang[kind] < cool) return;
      i.rang = true; st.rang[kind] = t;
      ring(kind, 'up', K.up({ ...info, since: i.since, now: t }), [K.group], K.level);
      save();
    } else if (i) {
      if (!i.rang) { delete st.incidents[kind]; return; }
      if (!i.good) i.good = t;
      if (t - i.good < (kind === 'restarts' ? 0 : RECOVER)) return;
      delete st.incidents[kind];
      ring(kind, 'down', K.down({ ...info, since: i.since, now: i.good }), [K.group, 'recovered'], 'info');
      save();
    }
  }

  // s: { want, running, flowing, fps, kbps, targetFps, targetKbps, camera, restarts: { name: count } }
  function tick(s) {
    const t = now(), c = st.config;
    if (!checkedBoot) {
      checkedBoot = true;
      // the machine (or Docker) was off: nothing here could ring at the time, so say it now
      if (lastAlive && t - lastAlive > OFFLINE) {
        const msg = { title: '🟠 السيرفر رجع بعد انقطاع', body: `كان السيرفر مطفأً أو غير متاح ${span(t - lastAlive)}. ${s.want ? 'البث يعود الآن.' : 'البث موقوف من اللوحة.'}` };
        ring('server', 'down', msg, ['stream'], 'warning');
      }
    }
    // stopped on purpose (only the change counts, not a server where nobody pressed start yet)
    if (st.want === true && !s.want) st.incidents.stopped = { since: t, rang: false, good: null };
    if (st.want === false && s.want) startedAt = t;
    const wantChanged = st.want !== s.want; st.want = s.want;

    const flowing = !!(s.running && s.flowing), settling = t - startedAt < START_GRACE;
    if (s.want) {
      // "back": frames really arrive, not just the button
      judge('stopped', st.incidents.stopped ? (flowing ? false : null) : false, 0, {}, t);
      judge('stream', flowing ? false : settling && !st.incidents.stream ? null : true, c.downAfter * SEC,
        { why: s.running ? 'المرمّز يعمل لكن الصورة لا تخرج.' : 'المرمّز متوقف، والسيرفر يعيد تشغيله.', late: !!s.late }, t);
      // started by hand, then really down: from here on it is one incident with one "back again"
      if (st.incidents.stream && st.incidents.stream.rang) delete st.incidents.stopped;
    } else {
      judge('stopped', st.incidents.stopped ? true : false, 0, {}, t);
      // stopped by hand while it was down: that incident is over, without a "back again"
      delete st.incidents.stream;
    }
    // quality and camera only mean something while the stream is on
    const steady = s.want && flowing && !settling;
    judge('fps', steady && s.fps != null ? s.fps < s.targetFps * c.fpsPct / 100 : null, c.lowAfter * SEC, { value: Math.round(s.fps), target: s.targetFps }, t);
    judge('kbps', steady && s.kbps != null ? s.kbps < s.targetKbps * c.kbpsPct / 100 : null, c.lowAfter * SEC, { value: s.kbps, target: s.targetKbps }, t);
    judge('camera', s.want && !(settling && !st.incidents.camera) ? !s.camera : null, c.cameraAfter * SEC, {}, t);

    // automatic restarts in the window, the worst of the watched programs (one crash of the screen restarts several)
    const names = Object.keys(s.restarts || {});
    if (seenRestarts) for (const n of names) { const d = s.restarts[n] - (seenRestarts[n] || 0); for (let k = 0; k < d; k++) restartAt.push([t, n]); }
    seenRestarts = { ...s.restarts };
    restartAt = restartAt.filter(r => t - r[0] < c.restartMin * MIN);
    const worst = Math.max(0, ...names.map(n => restartAt.filter(r => r[1] === n).length));
    // a crash loop while the stream is down is that same incident: one alert, not two
    const down = st.incidents.stream;
    if (down && down.rang) restartAt = [];
    judge('restarts', down ? null : worst >= c.restartMax, 0, { value: worst, target: c.restartMin }, t);

    st.tick = t;
    if (wantChanged || t - saved > MIN) save();
  }

  return {
    tick, save,
    config: () => ({ ...st.config }),
    setConfig(b) { st.config = cleanConfig(b, st.config); save(); return { ...st.config }; },
    limits: () => Object.fromEntries(Object.entries(LIMITS).map(([k, [d, min, max]]) => [k, { default: d, min, max }])),
    // what is wrong right now (after its delay), and what happened
    active: () => Object.entries(st.incidents).filter(([, i]) => i.rang).map(([kind, i]) => ({ kind, group: KINDS[kind].group, level: KINDS[kind].level, since: i.since })),
    history: () => st.history.slice().reverse()
  };
}

module.exports = { create, Meter, GROUPS, LIMITS, span };
