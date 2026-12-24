#!/usr/bin/env node
// Watches the stream's server from ANOTHER machine and rings the owners' app when the whole server is off,
// the one case the server's own watchdog cannot report. Setup: docs/MONITOR.md, "المراقب الخارجي".
//
//   * * * * *  HEALTH_URL=https://<domain>/healthz SERVICE_ACCOUNT=/home/me/firebase-service-account.json node healthz-watch.js
//
// Any answer of the control server ("TAQAT_STREAM_…") means it is alive and reports its own problems, so this stays
// quiet and nobody gets the same alert twice. Alone in its folder it needs push.js beside it (cp ../control/push.js .).
const fs = require('fs'), os = require('os'), path = require('path');
const URL_ = process.env.HEALTH_URL, KEY = process.env.SERVICE_ACCOUNT, FAILS = Math.max(1, +process.env.FAILS || 3);
const STATE = process.env.STATE_FILE || path.join(os.homedir(), '.taqat-healthz.json');
if (!URL_ || !KEY) { console.error('HEALTH_URL and SERVICE_ACCOUNT are required'); process.exit(2); }
const push = require(fs.existsSync(path.join(__dirname, 'push.js')) ? './push.js' : '../control/push.js');

(async () => {
  let st = { fails: 0, since: null, rang: false }; try { st = { ...st, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; } catch {}
  let alive = false, why = '';
  try { const r = await fetch(URL_, { signal: AbortSignal.timeout(15000) }); alive = (await r.text()).startsWith('TAQAT_STREAM_'); why = 'HTTP ' + r.status; } catch (e) { why = (e.cause && e.cause.code) || e.name; }
  if (!alive) {
    // no internet here is not a dead server there
    const online = await fetch('https://www.gstatic.com/generate_204', { signal: AbortSignal.timeout(10000) }).then(() => true, () => false);
    if (!online && !process.env.SKIP_ONLINE_CHECK) { console.log('this machine is offline, not counting'); return; }
  }
  const send = async n => { const r = await push.sendAs(KEY, { ...n, kind: 'server' }); console.log(n.phase, r.ok ? 'sent' : 'NOT SENT: ' + r.error); return !!r.ok; };
  if (alive) {
    // "back" is kept for the next run if it could not be sent
    if (st.rang && !await send({ phase: 'down', level: 'info', title: '🟢 السيرفر رجع', body: `السيرفر يرد من جديد بعد ${Math.max(1, Math.round((Date.now() - st.since) / 60000))} دقيقة.` })) { console.log('will try again'); return; }
    st = { fails: 0, since: null, rang: false };
  } else {
    st.fails++; st.since = st.since || Date.now(); console.log('no answer', st.fails, why);
    if (st.fails >= FAILS && !st.rang) st.rang = await send({ phase: 'up', level: 'critical', title: '🔴 السيرفر لا يرد', body: 'السيرفر كله غير متاح من خارجه، والبث متوقف على الأغلب.' });
  }
  fs.writeFileSync(STATE + '.tmp', JSON.stringify(st)); fs.renameSync(STATE + '.tmp', STATE);
})().catch(e => { console.error(e.message); process.exit(1); });
