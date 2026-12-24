#!/usr/bin/env node
// Watches the stream from ANOTHER machine, through its public /healthz only (no access to the server), and rings the
// owners' app. Setup: docs/MONITOR.md, "المراقب الخارجي".
//
//   * * * * *  HEALTH_URL=https://<domain>/healthz SERVICE_ACCOUNT=/home/me/firebase-service-account.json node healthz-watch.js
//
// Two topics, so nobody gets the same alert twice:
//   taqat_server  the whole server does not answer. Every phone follows it: the server cannot report this itself.
//   taqat_watch   the server answers, but the stream is down, weak or stopped. Only with WATCH_STREAM=1, and only the
//                 phones follow it whose server does not send alerts itself yet (the app moves over on its own).
// Alone in its folder it needs push.js beside it (cp ../control/push.js .).
const fs = require('fs'), os = require('os'), path = require('path');
const URL_ = process.env.HEALTH_URL, KEY = process.env.SERVICE_ACCOUNT, FAILS = Math.max(1, +process.env.FAILS || 3);
const WATCH = process.env.WATCH_STREAM === '1', STREAM_FAILS = Math.max(1, +process.env.STREAM_FAILS || 2), OKS = 2;
const STATE = process.env.STATE_FILE || path.join(os.homedir(), '.taqat-healthz.json');
if (!KEY || (!URL_ && process.argv[2] !== '--test')) { console.error('HEALTH_URL and SERVICE_ACCOUNT are required'); process.exit(2); }
const push = require(fs.existsSync(path.join(__dirname, 'push.js')) ? './push.js' : '../control/push.js');
const TOPIC = { server: 'taqat_server', stream: 'taqat_watch', quality: 'taqat_watch', stopped: 'taqat_watch' };
const RING = {
  server: ['critical', '🔴 السيرفر لا يرد', 'السيرفر كله غير متاح من خارجه، والبث متوقف على الأغلب.'],
  stream: ['critical', '🔴 البث متوقف', 'السيرفر يعمل، لكن الصورة لا تصل إلى يوتيوب.'],
  quality: ['warning', '🟠 جودة البث ضعيفة', 'عدد الإطارات أقل من الطبيعي، وقد يتقطع البث عند المشاهدين.'],
  stopped: ['warning', '⏸️ البث موقوف', 'أوقفه أحدهم من اللوحة أو التطبيق.'],
};
const BACK = { server: ['🟢 السيرفر رجع', 'السيرفر يرد من جديد'], stream: ['🟢 رجع البث', 'الصورة تصل إلى يوتيوب من جديد'], quality: ['🟢 رجعت الجودة', 'عدد الإطارات طبيعي من جديد'], stopped: ['🟢 اشتغل البث', 'البث يعمل من جديد'] };
const FRESH = { kind: null, fails: 0, oks: 0, since: null, rang: null, rangAt: null };

// "TAQAT_STREAM_DOWN: low fps 12" → quality. Without WATCH_STREAM any answer of the control server counts as fine.
function kindOf(text) {
  if (!text.startsWith('TAQAT_STREAM_')) return 'server';
  if (!WATCH || text.startsWith('TAQAT_STREAM_OK')) return null;
  return text.includes('stopped') ? 'stopped' : text.includes('low fps') ? 'quality' : 'stream';
}

(async () => {
  if (process.argv[2] === '--test') {   // one real notification to every phone that follows this monitor
    const r = await push.sendAs(KEY, { kind: 'test', phase: 'test', level: 'info', title: '🔔 المراقبة تعمل', body: 'هذا إشعار تجريبي من مراقب البث.' }, 'taqat_watch');
    console.log(r.ok ? 'sent' : 'NOT SENT: ' + r.error); process.exit(r.ok ? 0 : 1);
  }
  let st = { ...FRESH }; try { st = { ...st, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; } catch {}
  if (st.rang === true) st = { ...st, kind: 'server', rang: 'server', rangAt: st.since };   // the file of an older version
  let kind = 'server', why = '';
  try { const r = await fetch(URL_, { signal: AbortSignal.timeout(15000) }); const t = (await r.text()).slice(0, 200); kind = kindOf(t); why = 'HTTP ' + r.status + (t.startsWith('TAQAT_') ? ' ' + t : ''); } catch (e) { why = (e.cause && e.cause.code) || e.name; }
  if (kind === 'server' && !process.env.SKIP_ONLINE_CHECK) {
    // no internet here is not a dead server there
    const online = await fetch('https://www.gstatic.com/generate_204', { signal: AbortSignal.timeout(10000) }).then(() => true, () => false);
    if (!online) { console.log(new Date().toISOString(), 'this machine is offline, not counting'); return; }
  }
  const send = async (k, n) => { const r = await push.sendAs(KEY, { ...n, kind: k }, TOPIC[k]); console.log(new Date().toISOString(), k, n.phase, r.ok ? 'sent' : 'NOT SENT: ' + r.error); return !!r.ok; };
  const back = k => { const [title, body] = BACK[k], min = Math.max(1, Math.round((Date.now() - st.rangAt) / 60000)); return send(k, { phase: 'down', level: 'info', title, body: `${body} بعد ${min} دقيقة.` }); };

  if (!kind) {
    st.oks++; st.kind = null; st.fails = 0;
    // one good minute inside a crash loop is not "back"; a "back" that could not be sent is tried again next run
    if (!st.rang) st = { ...FRESH };
    else if (st.oks >= (st.rang === 'server' ? 1 : OKS) && await back(st.rang)) st = { ...FRESH };
  } else {
    st.fails = st.kind === kind ? st.fails + 1 : 1; st.kind = kind; st.oks = 0; st.since = st.since || Date.now();
    console.log(new Date().toISOString(), kind, st.fails, why);
    if (st.rang !== kind && st.fails >= (kind === 'server' ? FAILS : STREAM_FAILS)) {
      // the server is back but its stream is not: the phones that only follow the server hear the first half
      if (st.rang === 'server' && await back('server')) st.rang = null;
      const [level, title, body] = RING[kind];
      if (await send(kind, { phase: 'up', level, title, body })) { st.rangAt = st.rang ? st.rangAt : Date.now(); st.rang = kind; }
    }
  }
  fs.writeFileSync(STATE + '.tmp', JSON.stringify(st)); fs.renameSync(STATE + '.tmp', STATE);
})().catch(e => { console.error(e.message); process.exit(1); });
