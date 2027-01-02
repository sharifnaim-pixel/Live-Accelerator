// The events / challenges shown on the screen, read from the accelerator website (its public pages).
// Fetched once a day late in the evening (Gaza time) and whenever the dashboard's button asks; the last good copy is kept
// in data/agenda.json, so a site that is down never empties the screen. Nothing secret is involved: these are public pages.
const fs = require('fs'), path = require('path');

const TZ = 'Asia/Gaza';
const BASE = (process.env.AGENDA_URL || 'https://accelerator.brightgaza.com/ar').replace(/\/+$/, '');
const EVENING_HOUR = 22;   // the daily refresh, after this hour (Gaza time)

const ent = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&nbsp;': ' ' };
const text = h => String(h || '').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|nbsp|#x27|#39);/g, m => ent[m]).replace(/\s+/g, ' ').trim();

// Every card on a list page is a link to /ar/<kind>/<id>. Title, description, date and time are read from inside it.
function parse(html, kind) {
  const out = [], re = new RegExp(`<a\\b[^>]*href="/(?:ar|en)/${kind}/([\\w-]+)"[^>]*>([\\s\\S]*?)</a>`, 'g');
  for (let m; (m = re.exec(html));) {
    if (m[1] === 'suggest') continue;
    const b = m[2], pick = r => { const x = b.match(r); return x ? text(x[1]) : ''; };
    const title = pick(/role="heading"[^>]*>([\s\S]*?)<\/span>/);
    if (!title) continue;
    out.push({
      id: m[1], title,
      desc: pick(/line-clamp-\d[^>]*>([\s\S]*?)<\/span>/),
      at: (b.match(/dateTime="([^"]+)"/) || [])[1] || '',
      when: pick(/lucide-clock[^>]*>[\s\S]*?<\/svg>([^<]+)</).replace(/\s*بتوقيت غزة\s*/, ''),
      status: pick(/rounded-full bg-white[^>]*>([^<]+)</)
    });
  }
  return out;
}

const ymd = (d, o = {}) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', ...o }).format(d);
const hour = d => +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(d) % 24;
const arMonth = d => new Intl.DateTimeFormat('ar', { timeZone: TZ, month: 'long', numberingSystem: 'latn' }).format(d);
const arDay = d => new Intl.DateTimeFormat('ar', { timeZone: TZ, day: '2-digit', numberingSystem: 'latn' }).format(d);
const ended = e => /منتهي/.test(e.status);

// What the screen shows, worked out when asked (so the day rolls over without a new fetch)
function view(saved, now = new Date()) {
  const today = ymd(now), ev = saved.events || [], ch = saved.challenges || [];
  const day = e => (e.at ? ymd(new Date(e.at)) : '');
  const byTime = (a, b) => (a.at || '').localeCompare(b.at || '');
  return {
    fetchedAt: saved.fetchedAt || 0, error: saved.error || '', source: BASE,
    today: ev.filter(e => day(e) === today && !ended(e)).sort(byTime).map(e => ({ time: e.when, title: e.title, sub: e.desc })),
    challenges: ch.filter(c => !ended(c) && (!c.at || day(c) >= today)).sort(byTime).map(c => ({ time: c.at && day(c) === today ? 'حتى ' + c.when : (c.at ? arDay(new Date(c.at)) + ' ' + arMonth(new Date(c.at)) : ''), title: c.title, sub: c.desc })),
    upcoming: ev.filter(e => day(e) > today && !ended(e)).sort(byTime).map(e => ({ day: arDay(new Date(e.at)), mon: arMonth(new Date(e.at)), title: e.title, sub: e.desc })),
    counts: { events: ev.length, challenges: ch.length }
  };
}

function create({ dir, log = () => {}, fetchFn = fetch }) {
  const FILE = path.join(dir, 'agenda.json');
  let saved = {}; try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  let busy = null, tried = 0;
  const store = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(saved)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('agenda: cannot save', e.message); } };
  const page = async kind => {
    const r = await fetchFn(`${BASE}/${kind}`, { headers: { 'User-Agent': 'TAQAT-screen', 'Accept-Language': 'ar' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${kind}: HTTP ${r.status}`);
    return parse(await r.text(), kind);
  };
  // On failure the previous copy stays and only the error is recorded
  function refresh() {
    if (busy) return busy;
    tried = Date.now();
    return busy = (async () => {
      try {
        const [events, challenges] = await Promise.all([page('events'), page('challenges')]);
        saved = { events, challenges, fetchedAt: Date.now(), error: '' }; store();
        log('agenda: read', events.length, 'events,', challenges.length, 'challenges');
      } catch (e) { saved = { ...saved, error: e.message }; store(); log('agenda: cannot read the site:', e.message); }
      finally { busy = null; }
      return view(saved);
    })();
  }
  // Late evening, once a day; and right away when there is no copy or it is over two days old
  function tick(now = new Date()) {
    if (busy || now - tried < 30 * 60e3) return;   // a failure is retried every half hour, not every minute
    const lastDay = saved.fetchedAt ? ymd(new Date(saved.fetchedAt)) : '';
    if (!saved.fetchedAt || now - saved.fetchedAt > 2 * 86400e3 || (hour(now) >= EVENING_HOUR && lastDay !== ymd(now))) refresh();
  }
  return { refresh, view: now => view(saved, now), tick, _set: s => { saved = s; } };
}

module.exports = { create, parse, view };
