// Bookings from the TAQAT Google Calendar: the dashboard stores the calendar's secret iCal address
// (Google Calendar → Settings → the calendar → "Secret address in iCal format"); we read it every 2 minutes
// and keep the events that have a guest: who booked (name, email), when, and the Google Meet link.
// The address is a secret: it is never sent back to the browser and never logged.
const REFRESH_MS = 2 * 60000, MIN_GAP_MS = 10000, MAX_BYTES = 8 * 1024 * 1024;
const PAST_MS = 60 * 864e5, AHEAD_MS = 180 * 864e5, MAX_ITEMS = 600;
const DEFAULT_TZ = process.env.TZ_BOOKINGS || 'Asia/Gaza';

const state = { url: '', items: [], updatedAt: 0, error: null, busy: null, lastTry: 0, known: null };
let onNew = () => {};

// ---------- address check: https only, no local or private hosts ----------
function cleanUrl(input) {
  let s = String(input || '').trim().replace(/^webcal:\/\//i, 'https://');
  let u; try { u = new URL(s); } catch { throw new Error('الرابط غير صحيح'); }
  if (u.protocol !== 'https:') throw new Error('الرابط يجب أن يبدأ بـ https://');
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':'))
    throw new Error('عنوان الكالندر يجب أن يكون رابطاً عاماً');
  if (/calendar\.app\.google|\/appointments\//i.test(s))
    throw new Error('هذا رابط صفحة الحجز. الحجوزات تُقرأ من «العنوان السري بتنسيق iCal» في إعدادات الكالندر');
  return u.toString();
}

// ---------- iCalendar parsing (RFC 5545, the parts Google uses) ----------
const unescape = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
function parseLine(line) {
  // NAME;P1=a;P2="b:c":value — the first ':' outside quotes ends the parameters
  let i = 0, q = false;
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) break; }
  const head = line.slice(0, i), value = line.slice(i + 1), parts = head.match(/(?:[^;"]|"[^"]*")+/g) || [''];
  const params = {};
  for (const p of parts.slice(1)) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
  return { name: parts[0].toUpperCase(), params, value };
}
// offset of a time zone at instant t, in ms (Intl, no tz database needed)
function tzOffset(t, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
}
function toTime(prop, calTz) {
  const m = String(prop.value).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return NaN;
  const wall = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  if (m[7]) return wall;
  let tz = prop.params.TZID || calTz || DEFAULT_TZ;
  try { tzOffset(0, tz); } catch { tz = calTz || DEFAULT_TZ; }
  let t = wall - tzOffset(wall, tz);
  return wall - tzOffset(t, tz);   // second pass for times next to a DST change
}
const mailOf = v => (String(v).match(/^mailto:(.+)$/i) || [])[1]?.trim().toLowerCase() || '';
const isRoom = e => /@(group|resource)\.calendar\.google\.com$|@import\.calendar\.google\.com$/.test(e);

function parse(text) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let calTz = '', owner = '', ev = null;
  const out = [];
  for (const raw of lines) {
    if (!raw) continue;
    const p = parseLine(raw);
    if (!ev) {
      if (p.name === 'X-WR-TIMEZONE') calTz = p.value.trim();
      else if (p.name === 'X-WR-CALNAME' && p.value.includes('@')) owner = p.value.trim().toLowerCase();
      else if (p.name === 'BEGIN' && p.value === 'VEVENT') ev = { att: [] };
      continue;
    }
    if (p.name === 'END' && p.value === 'VEVENT') { out.push(ev); ev = null; continue; }
    if (p.name === 'BEGIN') { ev.skip = (ev.skip || 0) + 1; continue; }   // VALARM inside the event
    if (p.name === 'END') { ev.skip--; continue; }
    if (ev.skip) continue;
    if (p.name === 'ATTENDEE') ev.att.push({ e: mailOf(p.value), n: p.params.CN || '', st: (p.params.PARTSTAT || '').toUpperCase(), cu: (p.params.CUTYPE || '').toUpperCase() });
    else if (p.name === 'ORGANIZER') ev.org = mailOf(p.value);
    else if (['DTSTART', 'DTEND', 'UID', 'SUMMARY', 'DESCRIPTION', 'LOCATION', 'STATUS', 'X-GOOGLE-CONFERENCE', 'RECURRENCE-ID', 'DURATION'].includes(p.name)) ev[p.name] = p;
  }
  const now = Date.now(), items = [];
  for (const e of out) {
    if (!e.DTSTART) continue;
    const start = toTime(e.DTSTART, calTz);
    let end = e.DTEND ? toTime(e.DTEND, calTz) : NaN;
    if (!Number.isFinite(end)) { const d = e.DURATION && e.DURATION.value.match(/PT?(?:(\d+)H)?(?:(\d+)M)?/); end = start + (d ? ((+d[1] || 0) * 60 + (+d[2] || 0)) * 60000 : 30 * 60000); }
    if (!Number.isFinite(start) || start < now - PAST_MS || start > now + AHEAD_MS) continue;
    const desc = e.DESCRIPTION ? unescape(e.DESCRIPTION.value) : '', loc = e.LOCATION ? unescape(e.LOCATION.value) : '';
    // Google's appointment pages write "Booked by\nName\nemail" in the description
    const by = desc.match(/(?:Booked by|تم الحجز بواسطة|حجز بواسطة)\s*\n\s*([^\n]+?)\s*\n\s*([^\s@]+@[^\s]+)/i);
    const host = new Set([e.org, owner].filter(Boolean));
    const guests = e.att.filter(a => a.e && !host.has(a.e) && !isRoom(a.e) && a.cu !== 'ROOM' && a.cu !== 'RESOURCE')
      .map(a => ({ n: a.n && a.n.toLowerCase() !== a.e ? a.n : '', e: a.e, st: a.st }));
    if (by && !guests.some(g => g.e === by[2].toLowerCase())) guests.unshift({ n: by[1].trim(), e: by[2].toLowerCase(), st: '' });
    if (!guests.length) continue;   // events without a guest are TAQAT's own, not bookings
    const main = (by && guests.find(g => g.e === by[2].toLowerCase())) || guests[0];
    const meet = (e['X-GOOGLE-CONFERENCE'] && e['X-GOOGLE-CONFERENCE'].value.trim()) ||
      ((desc + '\n' + loc).match(/https:\/\/(?:meet\.google\.com\/[a-z0-9-]+|[\w.-]*zoom\.us\/j\/[\w?=&.-]+|teams\.microsoft\.com\/l\/meetup-join\/\S+)/i) || [])[0] || '';
    const cancelled = (e.STATUS && /CANCELLED/i.test(e.STATUS.value)) || main.st === 'DECLINED';
    const uid = (e.UID ? e.UID.value : '') + (e['RECURRENCE-ID'] ? '#' + e['RECURRENCE-ID'].value : '') || String(start);
    items.push({ id: uid, start, end, title: e.SUMMARY ? unescape(e.SUMMARY.value).slice(0, 160) : '', name: (main.n || (by && by[1]) || '').slice(0, 100),
      email: main.e, guests: guests.slice(0, 12).map(({ n, e }) => ({ n, e })), meet: /^https:\/\//.test(meet) ? meet : '', cancelled: !!cancelled });
  }
  // a moved booking can appear twice (old + new instance): keep the latest per id
  const byId = new Map(); for (const it of items) byId.set(it.id, it);
  return [...byId.values()].sort((a, b) => a.start - b.start).slice(-MAX_ITEMS);
}

// ---------- fetching ----------
async function fetchIcs(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'follow', headers: { Accept: 'text/calendar' } });
  if (r.status === 404 || r.status === 403 || r.status === 401) throw new Error('الرابط غير صحيح أو أُعيد تعيينه من إعدادات الكالندر');
  if (!r.ok) throw new Error('رد الكالندر ' + r.status);
  const len = +r.headers.get('content-length'); if (len > MAX_BYTES) throw new Error('الكالندر أكبر من المسموح');
  const text = await r.text();
  if (text.length > MAX_BYTES) throw new Error('الكالندر أكبر من المسموح');
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('الرابط لا يعطي كالندر بصيغة iCal');
  return text;
}
function refresh(force) {
  if (!state.url) return Promise.resolve();
  if (state.busy) return state.busy;
  if (!force && Date.now() - state.lastTry < MIN_GAP_MS) return Promise.resolve();
  state.lastTry = Date.now();
  const url = state.url;
  state.busy = fetchIcs(url).then(text => {
    if (url !== state.url) return;
    const items = parse(text);
    // report bookings that appeared since the last read (not on the first read after start)
    if (state.known) for (const it of items) if (!state.known.has(it.id) && !it.cancelled && it.end > Date.now()) onNew(it);
    state.known = new Set(items.map(i => i.id));
    state.items = items; state.updatedAt = Date.now(); state.error = null;
  }).catch(e => { if (url === state.url) state.error = e.name === 'TimeoutError' ? 'انتهت مهلة الاتصال بالكالندر' : e.message; })
    .finally(() => { state.busy = null; });
  return state.busy;
}

module.exports = {
  cleanUrl, parse,
  init(url, newBooking) { onNew = newBooking || onNew; this.set(url); setInterval(() => refresh(true), REFRESH_MS).unref(); },
  set(url) { if (url === state.url) return; Object.assign(state, { url: url || '', items: [], updatedAt: 0, error: null, known: null, lastTry: 0 }); refresh(true); },
  async get(force) { if (force) await refresh(false); return { configured: !!state.url, items: state.items, updatedAt: state.updatedAt, error: state.error }; }
};
