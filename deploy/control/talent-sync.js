// Every morning: read each member's Bright Gaza talent page and bring their photo and English name up to date
// in the screen data (data.json). The dashboard can also run it now (POST /api/talent-sync).
//
// What changes, and what never does:
// - photo: updated when the member's photo is empty or comes from Bright Gaza. A photo uploaded from the
//   dashboard (media/member-…) or another site is the team's choice and stays.
// - English name: updated when Bright Gaza's name is in Latin letters and differs other than in capitals.
// - nothing else is touched; a member whose page is gone (404) or unreachable stays as is.
const fs = require('fs');
const talent = require('./talent');

const HOUR = 7;                       // in the container's TZ (Asia/Gaza in docker-compose)
const GAP_MS = 1500;                  // between pages: one request at a time, gently
const BG_IMG = /^https:\/\/(?:bright-gaza-eu\.s3\.eu-central-1\.amazonaws\.com|(?:www\.)?brightgaza\.com)\//;
let DATA_FILE, STATE_FILE, log = () => {};
let state = { last: null, running: false, checked: 0, total: 0, updated: [], failed: [] };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const saveState = () => { try { fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify({ ...state, running: false })); fs.renameSync(STATE_FILE + '.tmp', STATE_FILE); } catch {} };

// what should change for one member, given their talent page
function diff(m, t) {
  const ch = {};
  const img = m.img || '';
  if (t.img && t.img !== img && (!img || BG_IMG.test(img))) ch.img = t.img;
  if (t.en && /[A-Za-z]/.test(t.en) && !/[؀-ۿ]/.test(t.en) && t.en.trim().toLowerCase() !== (m.en || '').trim().toLowerCase()) ch.en = t.en.trim();
  return ch;
}

async function run(why) {
  if (state.running) return false;
  let data;
  try { data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return false; }
  const list = (data.members || []).map((m, i) => ({ i, url: m.url })).filter(x => talent.talentId(x.url));
  state = { last: state.last, running: true, started: new Date().toISOString(), why, checked: 0, total: list.length, updated: [], failed: [] };
  const found = new Map();   // url → { img, en }
  for (const x of list) {
    const r = await talent.lookup(x.url, true);
    state.checked++;
    if (r.status === 200) found.set(x.url, r.body); else state.failed.push({ url: x.url, error: r.body.error });
    await sleep(GAP_MS);
  }
  // apply to the file as it is now: the team may have edited members while the pages were read
  try {
    const cur = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    for (const m of cur.members || []) {
      const t = found.get(m.url); if (!t) continue;
      const ch = diff(m, t);
      if (Object.keys(ch).length) { Object.assign(m, ch); state.updated.push({ n: m.n, fields: Object.keys(ch) }); }
    }
    if (state.updated.length) { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(cur)); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); }
  } catch (e) { state.failed.push({ url: '', error: 'لم يُحفظ: ' + e.message }); }
  state.running = false; state.last = new Date().toISOString(); state.day = today();
  saveState();
  const photos = state.updated.filter(u => u.fields.includes('img')).length;
  log(state.updated.length
    ? `تحديث الأعضاء من Bright Gaza: ${state.updated.length} عضو تغيّر (${photos} صورة)`
    : `تحديث الأعضاء من Bright Gaza: لا جديد (${found.size} من ${list.length})`);
  return true;
}

function init(dataFile, stateFile, onLog) {
  DATA_FILE = dataFile; STATE_FILE = stateFile; if (onLog) log = onLog;
  try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')), running: false }; } catch {}
  // once a day, from HOUR on (also catches up after a restart that missed the morning)
  const tick = () => { if (new Date().getHours() >= HOUR && state.day !== today()) run('daily').catch(() => {}); };
  setInterval(tick, 10 * 60000).unref(); setTimeout(tick, 60000).unref();
}

const status = () => ({ ...state, hour: HOUR });
module.exports = { init, run, status, diff, HOUR };
