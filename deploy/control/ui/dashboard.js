// TAQAT control dashboard: stream control (controller API) + screen content (/data of the TAQAT app).
(() => {
'use strict';
const $ = id => document.getElementById(id);
const root = document.documentElement;
const LOC = 'ar-u-nu-latn';
const noMarks = s => String(s).replace(/[\u200e\u200f\u061c]/g, '');   // bidi marks break text inside the LTR chart SVG
const NUM = new Intl.NumberFormat('en-US');
const n = v => v == null || isNaN(v) ? '—' : NUM.format(v);
const money = v => '$' + NUM.format(Math.round(v || 0));
const dur = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map(x => String(x).padStart(2, '0')).join(':'); };
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'الآن' : s < 3600 ? `منذ ${Math.floor(s / 60)} د` : s < 86400 ? `منذ ${Math.floor(s / 3600)} س` : new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'short' }); };
const icon = (name, cls = 'ic') => `<svg class="${cls}"><use href="#i-${name}"/></svg>`;
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const CATS = ['تقنية وتطوير', 'تصميم', 'تسويق ومحتوى'];

// ---------------- api, toasts, confirm ----------------
async function api(p, o = {}) {
  const r = await fetch(p, { ...o, headers: { 'X-Taqat': '1', ...(o.body && typeof o.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) } });
  if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent('/admin' + location.hash); throw new Error('انتهت الجلسة'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'خطأ ' + r.status);
  return j;
}
const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) });
function toast(text, err) {
  const t = mk('div', 'toast' + (err ? ' err' : ''));
  t.innerHTML = icon(err ? 'alert' : 'check'); t.append(text);
  $('toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, err ? 4500 : 2600);
}
const fail = e => toast(e.message || String(e), true);
function ask(title, text, { ok = 'متابعة', danger = false } = {}) {
  return new Promise(done => {
    $('mTitle').textContent = title; $('mText').textContent = text; $('mYes').textContent = ok;
    $('mYes').className = 'btn ' + (danger ? 'red' : 'gold'); $('mIc').className = 'm-ic' + (danger ? ' red' : '');
    const m = $('modal'); m.classList.add('on'); setTimeout(() => $('mYes').focus(), 50);
    const close = v => { m.classList.remove('on'); $('mYes').onclick = $('mNo').onclick = m.onclick = null; document.removeEventListener('keydown', key); done(v); };
    const key = e => { if (e.key === 'Escape') close(false); };
    $('mYes').onclick = () => close(true); $('mNo').onclick = () => close(false);
    m.onclick = e => { if (e.target === m) close(false); };
    document.addEventListener('keydown', key);
  });
}

window.Dash = { api, post, ask, toast, fail, mk, icon };   // for delay.js

// ---------------- shell: theme, sidebar, drawer, router, user menu ----------------
const setThemeIcon = () => { $('themeBtn').innerHTML = icon(root.dataset.theme === 'light' ? 'moon' : 'sun'); };
setThemeIcon();
$('themeBtn').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('taqat-theme', root.dataset.theme); } catch {}
  setThemeIcon(); drawCharts();
};
$('collapse').onclick = () => {
  root.classList.toggle('mini');
  try { localStorage.setItem('taqat-mini', root.classList.contains('mini') ? '1' : '0'); } catch {}
  paintCollapse();
};
const paintCollapse = () => { const t = root.classList.contains('mini') ? 'توسيع القائمة' : 'طي القائمة'; $('collapse').setAttribute('aria-label', t); $('collapse').title = t; };
paintCollapse();
$('burger').onclick = () => root.classList.add('drawer');
$('scrim').onclick = () => root.classList.remove('drawer');
// labels as tooltips while the sidebar is collapsed
const tip = $('tip');
document.querySelectorAll('.nav a').forEach(a => {
  a.addEventListener('mouseenter', () => {
    if (!root.classList.contains('mini') || innerWidth <= 1024) return;
    const r = a.getBoundingClientRect(); tip.textContent = a.querySelector('.t').textContent;
    tip.style.top = (r.top + r.height / 2 - 16) + 'px';
    tip.style.left = ''; tip.style.right = (innerWidth - r.left + 10) + 'px';
    tip.classList.add('on');
  });
  a.addEventListener('mouseleave', () => tip.classList.remove('on'));
});
const PAGES = [...document.querySelectorAll('.page')].map(p => p.dataset.page);
let page = '';
function route() {
  const want = location.hash.slice(1);
  page = PAGES.includes(want) ? want : 'overview';
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.dataset.page === page));
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.page === page));
  const pg = document.querySelector(`.page[data-page="${page}"]`);
  $('pgTitle').textContent = pg.dataset.title; $('pgSub').textContent = pg.dataset.sub || '';
  document.title = 'TAQAT · ' + pg.dataset.title;
  root.classList.remove('drawer'); $('userMenu').classList.remove('on'); $('content').scrollTop = 0;
  if (page === 'overview') { loadMetrics(); requestAnimationFrame(drawCharts); }
  if (page === 'media') loadFiles();
  if (page === 'settings') loadAccount();
  if (page === 'devices') loadDevices();
  if (page === 'bookings') loadBookings();
  if (page === 'members') loadBgSync();
  if (page === 'overview' || page === 'stream') startPreview();
}
addEventListener('hashchange', route);
$('userBtn').onclick = e => { e.stopPropagation(); $('userMenu').classList.toggle('on'); };
document.addEventListener('click', e => { if (!$('userMenu').contains(e.target)) $('userMenu').classList.remove('on'); });
async function logout() {
  if (!await ask('تسجيل الخروج؟', 'ستحتاج إلى كلمة السر للدخول مرة أخرى. البث لن يتأثر.', { ok: 'تسجيل الخروج' })) return;
  await post('/api/logout').catch(() => {});
  location.href = '/login?out=1';
}
$('logoutBtn').onclick = logout; $('logout2').onclick = logout;

// ---------------- stream status (controller) ----------------
let S = {}, cfgLoaded = false;
function stateOf() { return S.live ? 'on' : S.want ? 'wait' : 'off'; }
function renderStatus() {
  const st = stateOf(), y = S.youtube || {}, c = S.camera || {};
  const label = { on: 'البث مباشر الآن', wait: 'يعيد الاتصال…', off: 'البث متوقف' }[st];
  // topbar + sidebar
  $('livePill').className = 'live-pill' + (st === 'on' ? ' on' : st === 'wait' ? ' wait' : '');
  $('pillDot').className = 'dot' + (st === 'on' ? ' on' : st === 'wait' ? ' wait' : '');
  $('pillTx').textContent = st === 'on' ? 'مباشر' : st === 'wait' ? 'يعيد الاتصال' : 'متوقف';
  $('sideDot').className = $('pillDot').className; $('sideTx').textContent = label;
  $('nb-live').className = 'badge' + (st === 'on' ? ' live' : ''); $('nb-live').textContent = st === 'on' ? 'LIVE' : '';
  // hero
  $('heroDot').className = $('pillDot').className; $('heroTx').textContent = label;
  $('heroSub').textContent = st === 'on' ? 'كل شيء يعمل. الشاشة تُرسل إلى المنصة الآن.' : st === 'wait' ? 'السيرفر يحاول إعادة الإرسال تلقائياً.' : S.hasKey ? 'المفتاح محفوظ. اضغط «ابدأ البث» للإرسال.' : 'ضع مفتاح البث من صفحة البث المباشر أولاً.';
  $('heroCam').textContent = c.ready ? 'كاميرا القاعة متصلة' : 'الكاميرا غير متصلة';
  $('heroQ').textContent = S.quality ? `${S.quality.height}p · ${S.quality.fps} fps · ${n(S.bitrate)} kbps` : '—';
  $('heroYt').textContent = !y.hasKey ? 'دردشة يوتيوب غير مفعّلة' : y.connected ? 'دردشة يوتيوب متصلة' : 'تبحث عن البث…';
  for (const id of ['heroStart', 'startBtn']) $(id).disabled = !!S.want;
  for (const id of ['heroStop', 'stopBtn']) $(id).disabled = !S.want;
  // KPI from youtube
  $('kViewers').innerHTML = y.viewers != null ? `${n(y.viewers)} <small>مشاهد</small>` : '—';
  $('kViewersF').textContent = y.connected ? 'من يوتيوب مباشرة' : y.hasKey ? (y.error || 'بانتظار اتصال الدردشة') : 'فعّل مفتاح YouTube API لترى العدد';
  $('mLikes').textContent = n(y.likes);
  // stream page
  $('sFps').textContent = S.stats ? S.stats.fps : '—'; $('sBr').textContent = S.stats ? S.stats.bitrate : '—'; $('sSp').textContent = S.stats ? S.stats.speed : '—';
  $('prevUpd').title = S.delay && S.delay.minutes ? 'هذه الشاشة الآن، وتصل يوتيوب بعد مدة التأخير' : '';
  $('prevTag').className = 'tag' + (st === 'on' ? '' : ' off'); $('prevTag').textContent = st === 'on' ? (S.delay && S.delay.minutes ? `الآن في القاعة · يوتيوب بعد ${S.delay.minutes} د` : '● LIVE') : st === 'wait' ? 'يعيد الاتصال' : 'متوقف';
  $('ctlSub').textContent = S.restarts ? `أعيد الاتصال ${S.restarts} مرة منذ البدء` : label;
  $('keyState').className = 'state ' + (S.hasKey ? 'ok' : 'no'); $('keyState').textContent = S.hasKey ? '✓ محفوظ' : 'غير محفوظ';
  $('log').textContent = (S.log || []).join('\n') || '—';
  const checks = [
    ['monitor', 'شاشة المشاهد', S.viewer ? 'تعمل على السيرفر' : 'تبدأ الآن…', S.viewer],
    ['radio', 'الإرسال إلى المنصة', S.live ? (S.stats ? `${S.stats.fps} fps · ${S.stats.bitrate}` : 'يعمل') : S.want ? 'يعيد المحاولة' : 'متوقف', S.live],
    ['cam', 'كاميرا القاعة (OBS)', c.ready ? 'متصلة منذ ' + ago(c.since).replace('منذ ', '') : 'غير متصلة: الشاشة تعرض الاستراحة', c.ready],
    ['yt', 'دردشة يوتيوب', !y.hasKey ? 'غير مفعّلة' : y.connected ? `متصلة · ${n(y.messages)} رسالة` : (y.error || 'تبحث عن البث'), y.connected]
  ];
  $('checks').replaceChildren(...checks.map(([ic, t, s, ok]) => {
    const r = mk('div', 'check-row'); r.innerHTML = icon(ic); const d = mk('div', 't'); d.append(mk('b', null, t), mk('small', null, s));
    r.append(d, mk('span', 'pill ' + (ok ? 'ok' : ''), ok ? 'يعمل' : '—')); return r;
  }));
  renderStorage();
  // chat page
  $('ytKeyState').className = 'state ' + (y.hasKey ? 'ok' : 'no'); $('ytKeyState').textContent = y.hasKey ? '✓ محفوظ' : 'غير محفوظ';
  $('ytState').textContent = !y.hasKey ? 'غير مفعّلة: ضع مفتاح API' : y.connected ? `✓ متصلة${y.viewers != null ? ' · ' + n(y.viewers) + ' مشاهد' : ''}${y.likes != null ? ' · ' + n(y.likes) + ' إعجاب' : ''} · ${n(y.messages)} رسالة` : (y.error || 'تبحث عن البث المباشر…');
  $('ytState').style.color = y.connected ? 'var(--green)' : y.error ? 'var(--red)' : '';
  if (!cfgLoaded && S.server) {
    cfgLoaded = true;
    $('ytVideo').value = y.video || ''; $('ytChannel').value = y.channel || '';
    const known = [...$('svc').options].some(o => o.value === S.server);
    $('svc').value = known ? S.server : 'custom'; $('server').value = S.server; $('customBox').hidden = known;
    $('bitrate').value = S.bitrate;
    if (S.quality) $('qHint').textContent = `الجودة ${S.quality.height}p بـ ${S.quality.fps} فريم (تُغيَّر من deploy/.env). المقترح ${S.quality.bitrateDefault} kbps.`;
  }
  tick();
  dispatchEvent(new CustomEvent('taqat-status', { detail: S }));
}
function tick() {
  const t = S.live && S.since ? dur(Date.now() - S.since) : '00:00:00';
  $('pillClock').textContent = S.live ? t : ''; $('heroClock').textContent = t; $('sUp').textContent = S.live ? t : '—';
  $('sideSub').textContent = S.live ? t : (S.camera && S.camera.ready ? 'الكاميرا متصلة' : '—');
}
let offline = false;
const poll = () => api('/api/status').then(s => { S = s; renderStatus(); if (offline) { offline = false; toast('عاد الاتصال بالسيرفر'); } })
  .catch(e => { if (!offline && e.message !== 'انتهت الجلسة') { offline = true; toast('لا اتصال بالسيرفر', true); } });
setInterval(() => { if (!document.hidden) poll(); }, 2000); poll();
setInterval(tick, 1000);

async function start() { try { S = await post('/api/start'); renderStatus(); toast('جارٍ بدء البث…'); } catch (e) { fail(e); } }
async function stop() {
  if (!await ask('إيقاف البث المباشر؟', 'سيتوقف الإرسال إلى المنصة فوراً، وقد ينتهي البث على يوتيوب.', { ok: 'أوقف البث', danger: true })) return;
  try { S = await post('/api/stop'); renderStatus(); toast('تم إيقاف البث'); } catch (e) { fail(e); }
}
$('heroStart').onclick = $('startBtn').onclick = start;
$('heroStop').onclick = $('stopBtn').onclick = stop;
$('reloadBtn').onclick = () => post('/api/reload-viewer').then(() => toast('يعاد تحميل الشاشة…')).catch(fail);
$('svc').onchange = () => { $('customBox').hidden = $('svc').value !== 'custom'; };
const saveCfg = body => post('/api/config', body).then(s => { S = s; renderStatus(); toast('تم الحفظ'); return s; });
$('saveBtn').onclick = () => saveCfg({ server: $('svc').value === 'custom' ? $('server').value : $('svc').value, key: $('key').value, bitrate: +$('bitrate').value })
  .then(() => { $('key').value = ''; }).catch(fail);
$('clearKey').onclick = async () => { if (await ask('مسح مفتاح البث؟', 'سيُحذف المفتاح من السيرفر ولن يمكن البث حتى تضع مفتاحاً جديداً.', { ok: 'مسح', danger: true })) saveCfg({ clearKey: true }).catch(fail); };
$('ytSave').onclick = () => saveCfg({ ytKey: $('ytKey').value, ytVideo: $('ytVideo').value, ytChannel: $('ytChannel').value }).then(() => { $('ytKey').value = ''; }).catch(fail);
$('ytClear').onclick = async () => { if (await ask('مسح مفتاح YouTube API؟', 'ستتوقف الدردشة الحقيقية على الشاشة.', { ok: 'مسح', danger: true })) saveCfg({ clearYtKey: true }).catch(fail); };

// live screenshot, only while a page that shows it is open (each one costs the server an ffmpeg run)
let prevBusy = false;
function startPreview() {
  if (prevBusy || document.hidden || (page !== 'overview' && page !== 'stream')) return;
  prevBusy = true;
  const img = new Image();
  img.onload = () => { $('prev').src = $('heroShot').src = img.src; $('prevUpd').textContent = 'آخر تحديث ' + new Date().toLocaleTimeString(LOC); prevBusy = false; setTimeout(startPreview, 3000); };
  img.onerror = () => { prevBusy = false; setTimeout(startPreview, 6000); };
  img.src = '/api/preview?t=' + Date.now();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { poll(); startPreview(); } });

// ---------------- screen content (/data, saved by the TAQAT app) ----------------
let D = null, dirty = false, dataLoaded = false;
function defaults() {
  return { theme: 'light', lang: 'ar', mode: 'auto', start: '09:00', end: '17:00', youtubeId: '', earned: 0, contracts: 0,
    startDate: new Date().toISOString().slice(0, 10), programDays: 90, hireLink: '', liveSince: Date.now(), msgs: [], list: [], logos: [], alert: null, members: [] };
}
// Screen content is saved with one request: changes collect until «حفظ التعديلات» (the bar at the bottom).
// save(true) is for actions that apply at once (reset the counter, a member's «حفظ»).
function save(now) { if (now) return postData(); dirty = true; paintDirty(); }
const paintDirty = () => { $('saveBar').hidden = !dirty; };
async function postData(quiet) {
  try {
    const r = await fetch('/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(D) });
    if (r.status === 401) { api('/api/status').catch(() => {}); return false; }
    if (!r.ok) throw 0;
    dirty = false; paintDirty(); if (!quiet) toast('✓ حُفظ، يظهر على الشاشة خلال ثوانٍ');
    cleanLogoFiles();
    return true;
  } catch { toast('لم يُحفظ: تأكد أن السيرفر يعمل', true); return false; }
}
$('sbSave').onclick = async () => { $('sbSave').disabled = true; await postData(); $('sbSave').disabled = false; };
$('sbUndo').onclick = async () => { if (await ask('تراجع عن التعديلات؟', 'ترجع كل الحقول إلى آخر نسخة محفوظة.', { ok: 'تراجع', danger: true })) { dirty = false; paintDirty(); loadData(); } };
window.addEventListener('beforeunload', e => { if (dirty || meDirty()) { e.preventDefault(); e.returnValue = ''; } });
async function loadData() {
  let saved = {};
  try { const r = await fetch('/data'); if (r.status === 401) return api('/api/status'); saved = await r.json(); dataLoaded = true; } catch { toast('تعذّر تحميل بيانات الشاشة', true); }
  D = { ...defaults(), ...saved };
  for (const k of ['msgs', 'list', 'logos', 'members']) if (!Array.isArray(D[k])) D[k] = [];
  document.querySelectorAll('[data-k]').forEach(e => { e.value = D[e.dataset.k] ?? ''; });
  document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === D.mode; });
  document.querySelectorAll('input[name=vtheme]').forEach(r => { r.checked = r.value === D.theme; });
  document.querySelectorAll('#langSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === D.lang));
  D.logos = D.logos.map(logoItem).filter(Boolean);
  renderLogos();
  renderData();
}
function renderData() {
  if (!D) return;
  const V = D.members.filter(m => !m.off), hired = V.filter(m => m.h).length;
  // overview KPIs
  $('kHired').innerHTML = `${n(hired)} <small>من ${n(V.length)}</small>`;
  $('kHiredF').textContent = V.length ? `باقي ${n(V.length - hired)} عضو` : 'أضف الأعضاء من صفحة الأعضاء';
  Charts.ring($('kHiredRing'), V.length ? hired / V.length : 0, '--c-2');
  const days = Math.max(1, +D.programDays || 90), start = Date.parse(D.startDate);
  const day = isNaN(start) ? null : Math.floor((Date.now() - start) / 864e5) + 1;
  const dshow = day == null ? null : Math.max(0, Math.min(days, day));
  $('kDay').innerHTML = dshow == null ? '—' : `${n(dshow)} <small>من ${n(days)}</small>`;
  $('kDayF').textContent = day == null ? 'حدّد تاريخ البدء' : day < 1 ? `يبدأ بعد ${n(1 - day)} يوم` : day > days ? 'انتهى البرنامج' : `باقي ${n(days - day)} يوم`;
  Charts.ring($('kDayRing'), dshow == null ? 0 : dshow / days, '--c-1');
  const fl = +D.contracts || 0;
  $('kFl').innerHTML = `${n(fl)} <small>مشروع</small>`;
  $('kFlF').replaceChildren('بقيمة ', Object.assign(mk('bdi', null, money(D.earned)), { dir: 'ltr' }));
  $('mEarned').textContent = money(D.earned); $('mContracts').textContent = fl ? money(Math.round((+D.earned || 0) / fl)) : '—';
  $('liveSinceHint').textContent = D.liveSince ? 'العدّاد يحسب منذ ' + new Date(D.liveSince).toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  $('nb-members').textContent = V.length ? n(V.length) : '';
  drawMembers(); renderMembers(); renderPlaylist();
}
document.addEventListener('change', e => {
  const t = e.target, k = t.dataset && t.dataset.k;
  if (!D) return;
  if (k) { D[k] = t.type === 'number' ? Math.max(0, +t.value || 0) : t.value.trim(); save(); renderData(); }
  else if (t.name === 'mode') { D.mode = t.value; save(); }
  else if (t.name === 'vtheme') { D.theme = t.value; save(); }
});
$('langSeg').onclick = e => { const b = e.target.closest('button'); if (!b || !D) return; D.lang = b.dataset.v; document.querySelectorAll('#langSeg button').forEach(x => x.classList.toggle('on', x === b)); save(); };
$('restart').onclick = async () => { if (await ask('تصفير عدّاد وقت البث؟', 'يبدأ العدّاد على الشاشة من الصفر الآن.', { ok: 'تصفير' })) { D.liveSince = Date.now(); save(true); renderData(); } };

// ---------------- companies (the logo strip on the screen) ----------------
// Each company is { n: name (required), img?: 'media/logo-….png' or an https link }. Old data was a plain
// list of names: a string becomes { n }. On the screen a company with a logo shows the logo alone.
const logoImg = src => /^https:\/\/\S+$/.test(src || '') || /^media\/logo-[\w.-]+\.png$/.test(src || '') ? src : '';
function logoItem(x) {
  if (typeof x === 'string') return x.trim() ? { n: x.trim() } : null;
  if (!x || typeof x !== 'object') return null;
  const o = { n: String(x.n || '').trim() }, img = logoImg(x.img);
  if (!o.n) return null;
  if (img) o.img = img;
  return o;
}
// rows still being filled (no name yet) live only here; D.logos holds the rows that have a name
let logoRows = [];
const syncLogos = () => { D.logos = logoRows.filter(r => r.n.trim()).map(r => (r.img ? { n: r.n.trim(), img: r.img } : { n: r.n.trim() })); save(); };
function renderLogos() {
  logoRows = D.logos.map(x => ({ ...x }));
  drawLogos();
}
function drawLogos() {
  const box = $('logoList'); box.replaceChildren();
  if (!logoRows.length) box.append(mk('div', 'empty', 'لا توجد شركات بعد. أضف أول شركة.'));
  logoRows.forEach((r, i) => {
    const row = mk('div', 'logo-row');
    // the logo: click to choose a file; uploaded at once (as PNG, keeps a transparent background)
    const pic = mk('label', 'logo-pic'); pic.title = r.img ? 'تغيير الشعار' : 'إضافة شعار (اختياري)';
    if (r.img) { const im = new Image(); im.src = r.img; im.alt = ''; pic.append(im); } else pic.innerHTML = icon('image') + '<span>شعار</span>';
    const file = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true });
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      pic.classList.add('busy');
      try { r.img = await uploadLogo(f); syncLogos(); drawLogos(); toast('رُفع الشعار. اضغط «حفظ التعديلات» ليظهر على الشاشة'); }
      catch (e) { toast(e.message || 'تعذّر رفع الشعار', true); pic.classList.remove('busy'); }
    };
    pic.append(file);
    const name = mk('input', 'input'); name.placeholder = 'اسم الشركة (مطلوب)'; name.value = r.n; name.maxLength = 60;
    name.classList.toggle('bad', !r.n.trim());
    name.oninput = () => { r.n = name.value; name.classList.toggle('bad', !r.n.trim()); syncLogos(); };
    const acts = mk('div', 'logo-acts');
    if (r.img) {
      const no = mk('button', 'btn sm ghost'); no.type = 'button'; no.title = 'إزالة الشعار، ويظهر الاسم'; no.innerHTML = icon('x');
      no.onclick = () => { delete r.img; syncLogos(); drawLogos(); }; acts.append(no);
    }
    const up = mk('button', 'btn sm ghost'); up.type = 'button'; up.title = 'تحريك للأعلى'; up.innerHTML = icon('up'); up.disabled = !i;
    up.onclick = () => { [logoRows[i - 1], logoRows[i]] = [logoRows[i], logoRows[i - 1]]; syncLogos(); drawLogos(); };
    const del = mk('button', 'btn sm ghost danger'); del.type = 'button'; del.title = 'حذف الشركة'; del.innerHTML = icon('trash');
    del.onclick = () => { logoRows.splice(i, 1); syncLogos(); drawLogos(); };
    acts.append(up, del);
    row.append(pic, name, acts); box.append(row);
  });
}
$('logoAdd').onclick = () => {
  logoRows.push({ n: '' }); drawLogos();
  const ins = $('logoList').querySelectorAll('.logo-row input.input'); ins[ins.length - 1].focus();
};
// made at most 600×200 here, so the screen never loads a huge file
async function uploadLogo(f) {
  let blob;
  try {
    const bmp = await createImageBitmap(f), k = Math.min(1, 600 / bmp.width, 200 / bmp.height);
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
  } catch { throw new Error('تعذّرت قراءة الصورة. جرّب PNG أو JPG'); }
  const name = `logo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`;
  const r = await fetch('/api/media?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'X-Taqat': '1', 'Content-Type': 'image/png' }, body: blob });
  if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent('/admin#screen'); throw new Error('انتهت الجلسة'); }
  if (!r.ok) throw new Error('لم يُرفع الشعار: ' + ((await r.json().catch(() => ({}))).error || r.status));
  return 'media/' + name;
}
// uploaded logos that no saved company uses any more are deleted after a save
async function cleanLogoFiles() {
  if (!dataLoaded || !D) return;
  try {
    const used = new Set(D.logos.map(x => (x.img || '').replace(/^media\//, '')));
    for (const f of await api('/api/media')) if (/^logo-/.test(f.name) && !used.has(f.name)) await api('/api/media?name=' + encodeURIComponent(f.name), { method: 'DELETE' });
  } catch {}
}

// ---------------- members ----------------
let mFilter = 'all';
$('mCat').innerHTML = '<option value="">كل الأقسام</option>' + CATS.map((c, i) => `<option value="${i}">${c}</option>`).join('');
$('mFilter').onclick = e => { const b = e.target.closest('button'); if (!b) return; mFilter = b.dataset.f; document.querySelectorAll('#mFilter button').forEach(x => x.classList.toggle('on', x === b)); renderMembers(); };
$('q').oninput = $('mCat').onchange = () => renderMembers();
function renderMembers() {
  if (!D) return;
  const all = D.members, V = all.filter(m => !m.off), hired = V.filter(m => m.h).length;
  $('mbTotal').textContent = n(all.length); $('mbShown').textContent = $('mShown').textContent = n(V.length); $('mbHired').textContent = n(hired); $('mbLeft').textContent = n(V.length - hired);
  const q = $('q').value.trim().toLowerCase(), cat = $('mCat').value;
  const tb = $('members'); tb.replaceChildren();
  all.forEach((m, i) => {
    if (q && !`${m.n} ${m.en || ''} ${m.r || ''}`.toLowerCase().includes(q)) return;
    if (cat !== '' && String(m.c) !== cat) return;
    if (mFilter === 'hired' && !m.h || mFilter === 'left' && (m.h || m.off) || mFilter === 'off' && !m.off) return;
    const tr = document.createElement('tr'); tr.className = 'clickable ' + (m.h ? 'hired ' : '') + (m.off ? 'off' : '');
    tr.onclick = e => { if (!e.target.closest('a')) openMember(i); };
    const td = () => tr.insertCell();
    td().append(mk('span', 'num', i + 1));
    const p = mk('div', 'person'), av = mk('span', 'av'), nm = mk('div', 'pn');
    paintAv(av, memberImg(m.img), m.n);
    nm.append(mk('b', null, m.n || '—')); if (m.en) { const e = mk('small', null, m.en); e.dir = 'ltr'; nm.append(e); }
    p.append(av, nm); td().append(p);
    td().append(mk('span', null, m.r || '—'));
    td().append(mk('span', null, CATS[m.c] || '—'));
    const st = td(); st.append(mk('span', 'pill ' + (m.h ? 'ok' : ''), m.h ? 'تم توظيفه' : 'باقٍ')); if (m.off) st.append(' ', mk('span', 'pill', 'مخفي'));
    const act = td(); act.className = 'acts';
    if (/^https:\/\//.test(m.url || '')) { const a = mk('a', 'btn sm ghost'); a.href = m.url; a.target = '_blank'; a.rel = 'noopener'; a.title = 'الملف الشخصي'; a.innerHTML = icon('ext'); act.append(a); }
    const ed = mk('button', 'btn sm'); ed.type = 'button'; ed.innerHTML = icon('edit'); ed.append(' تعديل'); act.append(ed);
    tb.append(tr);
  });
  if (!tb.children.length) { const r = tb.insertRow(), c = r.insertCell(); c.colSpan = 6; c.innerHTML = `<div class="empty">${icon('search')}لا يوجد أعضاء بهذا البحث</div>`; }
}
$('mAdd').onclick = () => openMember(-1);

// ---- member editor: nothing is saved until «حفظ» ----
// a photo is either an https link or a file we uploaded to the server's media folder (media/member-….jpg)
const memberImg = src => /^https:\/\/\S+$/.test(src || '') || /^media\/member-[\w.-]+\.jpg$/.test(src || '') ? src : '';
function paintAv(el, src, name) {
  el.style.backgroundImage = src ? `url(${JSON.stringify(src)})` : '';
  el.textContent = src ? '' : (name || '?').trim().charAt(0);
}
let meIdx = -1, meBlob = null, mePreview = null, meBusy = false;
$('meC').innerHTML = CATS.map((c, i) => `<option value="${i}">${c}</option>`).join('');
const meErr = t => { $('meErr').textContent = t || ''; };
function meShowImg() {
  if (mePreview) { URL.revokeObjectURL(mePreview); mePreview = null; }
  if (meBlob) mePreview = URL.createObjectURL(meBlob);
  paintAv($('meAv'), mePreview || memberImg($('meImg').value.trim()), $('meN').value);
}
function openMember(i) {
  meIdx = i; meBlob = null; meErr();
  const m = i < 0 ? { n: '', en: '', r: '', c: 0, url: '', img: '', bio: '', h: false, off: false } : D.members[i];
  $('meTitle').textContent = i < 0 ? 'عضو جديد' : 'تعديل ' + (m.n || 'عضو');
  $('meN').value = m.n || ''; $('meEn').value = m.en || ''; $('meR').value = m.r || ''; $('meC').value = String(m.c || 0);
  $('meUrl').value = m.url || ''; $('meImg').value = m.img || ''; $('meBio').value = m.bio || '';
  $('meH').checked = !!m.h; $('meOn').checked = !m.off;
  $('meDel').hidden = i < 0; $('meFile').value = ''; talentSeq++; $('meUrlHint').textContent = URL_HINT; $('meUrlHint').style.color = '';
  if (!m.img && TALENT_URL.test(m.url || '')) fetchTalentPhoto();   // no photo yet: show the one from Bright Gaza
  meShowImg();
  $('mSheet').classList.add('on'); document.body.classList.add('sheet-open');
  setTimeout(() => $('meN').focus(), 60);
}
async function closeMember(force) {
  if (!force && meDirty() && !await ask('إغلاق بدون حفظ؟', 'التعديلات على هذا العضو لن تُحفظ.', { ok: 'إغلاق بدون حفظ', danger: true })) return;
  $('mSheet').classList.remove('on'); document.body.classList.remove('sheet-open');
  meBlob = null; meShowImg();
}
function meValues() {
  return { n: $('meN').value.trim(), en: $('meEn').value.trim(), r: $('meR').value.trim(), c: +$('meC').value || 0, url: $('meUrl').value.trim(),
    img: $('meImg').value.trim(), bio: $('meBio').value.trim(), h: $('meH').checked, off: !$('meOn').checked };
}
function meDirty() {
  if (!$('mSheet').classList.contains('on')) return false;
  if (meBlob) return true;
  const v = meValues(), m = meIdx < 0 ? { c: 0, h: false, off: false } : D.members[meIdx];
  return Object.keys(v).some(k => (typeof v[k] === 'string' ? (m[k] || '') : (k === 'c' ? +m[k] || 0 : !!m[k])) !== v[k]);
}
$('meN').oninput = () => { if (!memberImg($('meImg').value.trim()) && !meBlob) meShowImg(); };
$('meImg').oninput = () => { meBlob = null; meShowImg(); };
// a Bright Gaza talent link brings that talent's photo (and English name, if empty) by default
const TALENT_URL = /^https?:\/\/(?:www\.)?brightgaza\.com\/(?:(?:ar|en)\/)?talents\/\d+\/?(?:[?#].*)?$/i;
const URL_HINT = $('meUrlHint').textContent;
let talentSeq = 0, talentPending = null;
const fetchTalentPhoto = () => (talentPending = talentPhoto().finally(() => { talentPending = null; }));
async function talentPhoto() {
  const u = $('meUrl').value.trim(), hint = $('meUrlHint'), seq = ++talentSeq;
  if (!TALENT_URL.test(u)) { hint.textContent = URL_HINT; hint.style.color = ''; return; }
  hint.textContent = 'جارٍ جلب الصورة من Bright Gaza…'; hint.style.color = '';
  let r, j;
  try { r = await fetch('/api/talent?url=' + encodeURIComponent(u)); j = await r.json(); } catch { j = { error: 'تعذّر الوصول إلى السيرفر' }; }
  if (seq !== talentSeq || u !== $('meUrl').value.trim()) return;   // the link changed again meanwhile
  if (!r || !r.ok) { hint.textContent = (j && j.error) || 'لم تُجلب الصورة'; hint.style.color = 'var(--red)'; return; }
  if (!j.img) {   // the talent has no photo on Bright Gaza
    if (!$('meEn').value.trim() && j.en) $('meEn').value = j.en;
    hint.textContent = 'لا توجد صورة لهذه الموهبة على Bright Gaza. ارفع صورة من جهازك'; hint.style.color = ''; return;
  }
  meBlob = null; $('meFile').value = ''; $('meImg').value = j.img;
  if (!$('meEn').value.trim() && j.en) $('meEn').value = j.en;
  meShowImg(); hint.textContent = '✓ جُلبت صورته من Bright Gaza'; hint.style.color = 'var(--green)';
}
$('meUrl').onchange = fetchTalentPhoto;
$('meUrl').onpaste = () => setTimeout(fetchTalentPhoto, 0);
$('meNoImg').onclick = () => { meBlob = null; $('meImg').value = ''; $('meFile').value = ''; meShowImg(); };
// the photo is cropped square and made small here, then uploaded only when «حفظ» is pressed
$('meFile').onchange = async () => {
  const f = $('meFile').files[0]; if (!f) return;
  try {
    const bmp = await createImageBitmap(f), s = Math.min(bmp.width, bmp.height), N = Math.min(480, s);
    const c = Object.assign(document.createElement('canvas'), { width: N, height: N });
    c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, N, N);
    meBlob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.88));
    $('meImg').value = ''; meErr(); meShowImg();
  } catch { meErr('تعذّرت قراءة الصورة. جرّب صورة JPG أو PNG'); }
};
async function uploadMemberPhoto(blob) {
  const name = `member-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  const r = await fetch('/api/media?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'X-Taqat': '1', 'Content-Type': 'image/jpeg' }, body: blob });
  if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent('/admin#members'); throw new Error('انتهت الجلسة'); }
  if (!r.ok) throw new Error('لم تُرفع الصورة: ' + ((await r.json().catch(() => ({}))).error || r.status));
  return 'media/' + name;
}
$('mForm').onsubmit = async e => {
  e.preventDefault(); if (meBusy) return;
  // «حفظ» right after typing the link: wait for its photo; a talent link and no photo: fetch it now
  if (talentPending) await talentPending;
  else if (!meBlob && !$('meImg').value.trim() && TALENT_URL.test($('meUrl').value.trim())) await fetchTalentPhoto();
  const v = meValues();
  if (!v.n) return meErr('اكتب اسم العضو بالعربي');
  if (!v.r) return meErr('اكتب التخصص');
  if (v.url && !/^https:\/\/\S+$/.test(v.url)) return meErr('رابط الملف الشخصي يجب أن يبدأ بـ https://');
  if (v.img && !meBlob && !memberImg(v.img)) return meErr('رابط الصورة يجب أن يبدأ بـ https://');
  meBusy = true; $('meSave').disabled = true; meErr();
  try {
    if (meBlob) v.img = await uploadMemberPhoto(meBlob);
    if (!v.bio) delete v.bio;
    const before = D.members.slice();
    if (meIdx < 0) D.members.push(v); else D.members[meIdx] = { ...D.members[meIdx], ...v, ...(v.bio ? {} : { bio: undefined }) };
    if (!await postData(true)) { D.members = before; return meErr('لم يُحفظ: تأكد أن السيرفر يعمل'); }
    toast(meIdx < 0 ? 'أُضيف ' + v.n : 'حُفظ ' + v.n);
    if (meIdx < 0) { $('q').value = ''; mFilter = 'all'; document.querySelectorAll('#mFilter button').forEach(x => x.classList.toggle('on', x.dataset.f === 'all')); }
    renderData(); closeMember(true); cleanMemberPhotos();
  } catch (err) { meErr(err.message); }
  finally { meBusy = false; $('meSave').disabled = false; }
};
$('meDel').onclick = async () => {
  const m = D.members[meIdx]; if (!m) return;
  if (!await ask('حذف ' + m.n + '؟', 'يُحذف من القائمة ومن الشاشة، ومعه صورته إن كانت مرفوعة.', { ok: 'حذف العضو', danger: true })) return;
  const before = D.members.slice(); D.members.splice(meIdx, 1);
  if (!await postData(true)) { D.members = before; return meErr('لم يُحذف: تأكد أن السيرفر يعمل'); }
  toast('حُذف ' + m.n); renderData(); closeMember(true); cleanMemberPhotos();
};
$('meClose').onclick = $('meCancel').onclick = () => closeMember();
$('mSheet').addEventListener('mousedown', e => { if (e.target === $('mSheet')) closeMember(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('mSheet').classList.contains('on') && !$('modal').classList.contains('on')) closeMember(); });
// uploaded photos that no member uses any more (replaced, removed, or a cancelled edit) are deleted after a save
async function cleanMemberPhotos() {
  if (!dataLoaded) return;   // never on a page that failed to load the members
  try {
    const used = new Set(D.members.map(m => (m.img || '').replace(/^media\//, '')));
    for (const f of await api('/api/media')) if (/^member-/.test(f.name) && !used.has(f.name)) await api('/api/media?name=' + encodeURIComponent(f.name), { method: 'DELETE' });
  } catch {}
}

// ---------------- playlist + media ----------------
function renderPlaylist() {
  const ul = $('plList'); ul.replaceChildren();
  if (!D.list.length) { ul.innerHTML = `<li class="empty" style="background:none;border:0">${icon('film')}القائمة فارغة: تظهر «نعود قريباً»</li>`; return; }
  D.list.forEach((p, i) => {
    const li = mk('li'); li.append(mk('span', 'n', i + 1));
    const ic = mk('span'); ic.innerHTML = icon(p.type === 'image' ? 'image' : 'film'); li.append(ic, mk('span', 'u', p.url));
    if (p.type === 'image') li.append(mk('span', 'pill', (p.dur || 8) + ' ث'));
    const b = (name, title, fn, dis) => { const x = mk('button', 'btn sm ghost'); x.innerHTML = icon(name); x.title = title; x.disabled = !!dis; x.onclick = fn; return x; };
    li.append(b('up', 'لأعلى', () => { [D.list[i - 1], D.list[i]] = [D.list[i], D.list[i - 1]]; save(); renderPlaylist(); }, i === 0),
      b('down', 'لأسفل', () => { [D.list[i + 1], D.list[i]] = [D.list[i], D.list[i + 1]]; save(); renderPlaylist(); }, i === D.list.length - 1),
      b('x', 'حذف من القائمة', () => { D.list.splice(i, 1); save(); renderPlaylist(); }));
    ul.append(li);
  });
}
const addToList = (url, type, dur) => { D.list.push({ type, url, dur: dur || 8 }); save(); renderPlaylist(); toast('أُضيف إلى قائمة التشغيل'); };
$('plAdd').onclick = () => { const url = $('plUrl').value.trim(); if (!url) return; addToList(url, $('plType').value, +$('plDur').value || 8); $('plUrl').value = ''; };
// ---- S3 storage for the media library ----
let s3Filled = false;
function renderStorage() {
  const st = S && S.storage; if (!st) return;
  $('s3State').className = 'state ' + (st.configured ? 'ok' : 'no'); $('s3State').textContent = st.configured ? '✓ متصل' : 'غير مربوط';
  $('s3SecState').className = 'state ' + (st.configured ? 'ok' : 'no'); $('s3SecState').textContent = st.configured ? '✓ محفوظ' : 'غير محفوظ';
  $('s3Clear').hidden = !st.configured;
  $('upDest').textContent = st.configured ? 'تُرفع إلى الـ bucket ' + st.bucket + ' مباشرة من متصفحك' : 'تُرفع إلى السيرفر مباشرة';
  if (!s3Filled && (st.configured || st.bucket)) { s3Filled = true; $('s3Bucket').value = st.bucket; $('s3Region').value = st.region || 'eu-central-1'; $('s3Prefix').value = st.prefix || 'taqat/media/'; }
}
(function s3Help() {
  const code = (id, text) => {
    const box = mk('div', 'code'), c = mk('code', null, text), b = mk('button', 'btn sm ghost'); c.style.whiteSpace = 'pre'; c.style.overflowX = 'auto';
    b.type = 'button'; b.title = 'نسخ'; b.innerHTML = icon('copy'); b.onclick = () => navigator.clipboard.writeText(text).then(() => toast('نُسخ'), () => toast('انسخه يدوياً', true));
    box.append(c, b); $(id).replaceChildren(box);
  };
  code('s3Cors', JSON.stringify([{ AllowedOrigins: [location.origin], AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3000 }], null, 2));
  code('s3Iam', JSON.stringify({ Version: '2012-10-17', Statement: [
    { Effect: 'Allow', Action: ['s3:ListBucket'], Resource: 'arn:aws:s3:::BUCKET', Condition: { StringLike: { 's3:prefix': ['taqat/media/*'] } } },
    { Effect: 'Allow', Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], Resource: 'arn:aws:s3:::BUCKET/taqat/media/*' }] }, null, 2));
})();
$('s3Save').onclick = async () => {
  $('s3Save').disabled = true;
  try {
    S = await post('/api/storage', { bucket: $('s3Bucket').value, region: $('s3Region').value, prefix: $('s3Prefix').value, accessKey: $('s3Key').value, secret: $('s3Secret').value });
    $('s3Secret').value = ''; $('s3Key').value = ''; s3Filled = true; renderStatus(); loadFiles(); toast('تم الاتصال بالـ bucket وحُفظت الإعدادات');
  } catch (e) { fail(e); } finally { $('s3Save').disabled = false; }
};
$('s3Clear').onclick = async () => {
  if (await ask('فصل تخزين S3؟', 'تبقى الملفات في الـ bucket ولا تُحذف، لكن الشاشة لن تجدها حتى تربطه من جديد.', { ok: 'فصل', danger: true })) api('/api/storage', { method: 'DELETE' }).then(s => { S = s; s3Filled = false; renderStatus(); loadFiles(); toast('فُصل التخزين'); }).catch(fail);
};
const fsize = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(1) + ' MB';
async function loadFiles() {
  let list; try { list = await api('/api/media'); } catch { return; }
  list = list.filter(f => !/^member-/.test(f.name));   // members' photos live there too, managed from the members page
  const box = $('files'); box.replaceChildren();
  if (!list.length) { box.innerHTML = `<div class="empty" style="grid-column:1/-1">${icon('film')}لا توجد ملفات بعد</div>`; return; }
  for (const f of list) {
    const isImg = /\.(jpe?g|png)$/i.test(f.name), url = 'media/' + f.name;
    const c = mk('div', 'file'), th = mk('div', 'th');
    if (isImg) th.style.backgroundImage = `url(${JSON.stringify('/media/' + encodeURIComponent(f.name))})`;
    else { const v = mk('video'); v.src = '/media/' + encodeURIComponent(f.name) + '#t=1'; v.muted = true; v.preload = 'metadata'; th.append(v); }
    const fb = mk('div', 'fb'); fb.append(mk('div', 'fn', f.name));
    const fm = mk('div', 'fm'); fm.append(mk('small', null, fsize(f.size)));
    const inList = D && D.list.some(p => p.url === url);
    const add = mk('button', 'btn sm'); add.innerHTML = icon(inList ? 'check' : 'plus') + (inList ? 'في القائمة' : 'للقائمة'); add.disabled = inList;
    add.onclick = () => { addToList(url, isImg ? 'image' : 'video', 8); loadFiles(); };
    const del = mk('button', 'btn sm danger'); del.innerHTML = icon('trash'); del.title = 'حذف الملف';
    del.onclick = async () => { if (await ask('حذف ' + f.name + '؟', 'سيُحذف الملف نهائياً.', { ok: 'حذف', danger: true })) api('/api/media?name=' + encodeURIComponent(f.name), { method: 'DELETE' }).then(() => { toast('حُذف الملف'); loadFiles(); }).catch(fail); };
    fm.append(add, del); fb.append(fm); c.append(th, fb); box.append(c);
  }
}
async function upload(files) {
  const toBucket = !!(S && S.storage && S.storage.configured);
  for (const f of files) {
    let target = null;
    if (toBucket) {   // a signed address from the server; the file itself goes straight to S3
      try { target = await post('/api/media/sign', { name: f.name, size: f.size }); } catch (e) { fail(e); continue; }
    }
    await new Promise(done => {
      const x = new XMLHttpRequest();
      if (target) x.open('PUT', target.url); else { x.open('POST', '/api/media?name=' + encodeURIComponent(f.name)); x.setRequestHeader('X-Taqat', '1'); }
      $('upWrap').hidden = false; $('upTx').textContent = 'يرفع ' + f.name + '…';
      x.upload.onprogress = e => { $('upBar').style.width = (e.loaded / e.total * 100) + '%'; };
      x.onload = () => {
        if (x.status === 200) { toast('تم رفع ' + f.name); if (target) post('/api/media/uploaded', { name: target.name }).catch(() => {}); }
        else toast('فشل رفع ' + f.name + (target ? ' (' + x.status + '): راجع إعداد الـ bucket أسفل الصفحة' : ''), true);
        done();
      };
      x.onerror = () => { toast('فشل رفع ' + f.name + (target ? ': غالباً CORS غير مضبوط على الـ bucket (التعليمات أسفل الصفحة)' : ''), true); done(); };
      x.send(f);
    });
  }
  $('upWrap').hidden = true; $('upBar').style.width = 0; $('upTx').textContent = ''; $('file').value = ''; loadFiles();
}
$('file').onchange = () => upload([...$('file').files]);
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => upload([...e.dataTransfer.files]));

// ---------------- metrics + charts (overview) ----------------
let range = '24h', MX = null, showTable = {};
const fmtT = t => new Date(t).toLocaleString(LOC, range === '1h' ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : range === '24h' ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtAxisT = t => noMarks(new Date(t).toLocaleString(LOC, range === '1h' || range === '24h' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }));
$('range').onclick = e => { const b = e.target.closest('button'); if (!b) return; range = b.dataset.r; document.querySelectorAll('#range button').forEach(x => x.classList.toggle('on', x === b)); loadMetrics(); };
async function loadMetrics() {
  document.querySelectorAll('.chart').forEach(c => c.classList.add('loading'));
  try { MX = await api('/api/metrics?range=' + range); } catch { return; }
  finally { document.querySelectorAll('.chart').forEach(c => c.classList.remove('loading')); }
  const T = MX.totals;
  const pct = v => v == null ? '—' : v + '%';
  $('totals').innerHTML = '';
  for (const [k, v] of [['على الهواء', pct(T.uptime)], ['الكاميرا', pct(T.camera)], ['أعلى مشاهدة', n(T.peakViewers)], ['متوسط البت', T.avgKbps ? n(T.avgKbps) + ' kbps' : '—'], ['انقطاعات', n(T.drops)], ...(T.chat != null ? [['رسائل', n(T.chat)]] : [])]) {
    const s = mk('span'); s.append(k + ' '); s.append(mk('b', null, v)); $('totals').append(s);
  }
  renderFeed(); drawCharts();
  Charts.spark($('kViewersSpark'), MX.points.map(p => p.viewers), '--c-1');
}
let mxTick = 0;
setInterval(() => { if (page === 'overview' && !document.hidden && (range === '1h' || ++mxTick % 3 === 0)) loadMetrics(); }, 10000);
const KIND_IC = { live: 'radio', stop: 'stop', warn: 'alert', camera: 'cam', media: 'film', config: 'gear', login: 'shield', chat: 'chat', device: 'key', members: 'sync', booking: 'cal' };
function renderFeed() {
  const ul = $('feed'); ul.replaceChildren();
  if (!MX.events.length) { ul.innerHTML = `<li class="empty">${icon('pulse')}لا نشاطات بعد</li>`; return; }
  for (const e of MX.events.slice(0, 40)) {
    const li = mk('li', 'k-' + e.kind), ic = mk('span', 'f-ic'); ic.innerHTML = icon(KIND_IC[e.kind] || 'pulse');
    const d = mk('div'); d.append(mk('p', null, e.text), mk('small', null, ago(e.t))); d.title = new Date(e.t).toLocaleString(LOC);
    li.append(ic, d); ul.append(li);
  }
}
function card(id) { return $(id).closest('.card'); }
function drawCharts() {
  if (page !== 'overview') return;
  drawMembers();
  if (!MX) return;
  const P = MX.points, base = { from: MX.from, to: MX.to, step: MX.step, fmtT, fmtAxisT };
  const tbl = (key, host, head, rows, draw) => showTable[key] ? Charts.table(host, head, rows) : (host.querySelector('.tbl-wrap') && host.replaceChildren(), draw());
  const rowsOf = f => P.slice().reverse().filter(p => p[f] != null).slice(0, 300).map(p => [fmtT(p.t), n(p[f])]);
  tbl('viewers', $('chViewers'), ['الوقت', 'المشاهدون'], rowsOf('viewers'), () => Charts.line($('chViewers'), { ...base, name: 'مشاهد', color: '--c-1',
    points: P.map(p => ({ t: p.t, v: p.viewers })), fmt: n, empty: 'لا أرقام مشاهدة بعد: تحتاج مفتاح YouTube API وبثاً عاماً' }));
  tbl('kbps', $('chKbps'), ['الوقت', 'kbps'], rowsOf('kbps'), () => Charts.line($('chKbps'), { ...base, name: 'kbps', color: '--c-1',
    points: P.map(p => ({ t: p.t, v: p.live ? p.kbps : null })), fmt: v => n(Math.round(v)) + ' kbps', ref: { v: MX.target.kbps, label: 'المضبوط ' + n(MX.target.kbps) }, empty: 'لم يكن البث يعمل في هذه الفترة' }));
  tbl('fps', $('chFps'), ['الوقت', 'fps'], rowsOf('fps'), () => Charts.line($('chFps'), { ...base, name: 'fps', color: '--c-1', yMax: Math.ceil(MX.target.fps * 1.2 / 10) * 10,
    points: P.map(p => ({ t: p.t, v: p.live ? p.fps : null })), fmt: v => v.toFixed(1) + ' fps', ref: { v: MX.target.fps, label: 'الهدف ' + MX.target.fps }, empty: 'لم يكن البث يعمل في هذه الفترة' }));
  const dayLbl = d => { const [, m, dd] = d.split('-'); return +dd + '/' + +m; };
  tbl('uptime', $('chUptime'), ['اليوم', 'على الهواء', 'الكاميرا', 'أعلى مشاهدة'], MX.daily.slice().reverse().map(d => [dayLbl(d.day), d.uptime == null ? '—' : d.uptime + '%', d.camera == null ? '—' : d.camera + '%', n(d.peak)]),
    () => Charts.columns($('chUptime'), { name: 'على الهواء', color: '--c-1', max: 100, fmt: v => v + '%', fmtAxis: v => v + '%',
      items: MX.daily.map(d => ({ label: dayLbl(d.day), v: d.uptime, title: new Date(d.day + 'T12:00').toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }),
        extra: d.uptime == null ? [] : [{ value: d.camera + '%', name: 'الكاميرا متصلة' }, { value: n(d.peak), name: 'أعلى مشاهدة' }] })) }));
}
function drawMembers() {
  if (!D || page !== 'overview') return;
  const V = D.members.filter(m => !m.off);
  const rows = CATS.map((c, i) => { const inCat = V.filter(m => m.c === i), h = inCat.filter(m => m.h).length; return { label: c, parts: [h, inCat.length - h] }; });
  if (showTable.members) return Charts.table($('chMembers'), ['القسم', 'تم توظيفهم', 'باقون'], rows.map(r => [r.label, r.parts[0], r.parts[1]]));
  if (!V.length) { $('chMembers').innerHTML = `<div class="empty">${icon('id')}لا أعضاء ظاهرون بعد</div>`; return; }
  Charts.stackRows($('chMembers'), { rows, series: [{ name: 'تم توظيفهم', color: '--c-2' }, { name: 'باقون', color: '--c-1' }], fmtTotal: r => `${r.parts[0]} / ${r.parts[0] + r.parts[1]}` });
}
document.querySelectorAll('[data-tbl]').forEach(b => b.onclick = () => {
  const key = b.closest('[data-chart]').dataset.chart; showTable[key] = !showTable[key];
  b.innerHTML = icon(showTable[key] ? 'chart' : 'table') + (showTable[key] ? 'رسم' : 'جدول');
  drawCharts();
});

// ---------------- account / settings ----------------
// ---------- streaming devices: SSH public keys for the camera tunnel ----------
const PRIVATE_RX = /-----BEGIN|PRIVATE KEY|PuTTY-User-Key-File/i;
const DEV_HINT = $('devHint').innerHTML;
const devHint = (msg, bad) => { const h = $('devHint'); if (msg) h.textContent = msg; else h.innerHTML = DEV_HINT; h.style.color = bad ? 'var(--red)' : ''; };
const fmtDate = t => new Date(t).toLocaleString('ar', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// a private key is caught here before it leaves the browser (the server refuses it too)
$('devKey').oninput = () => {
  const v = $('devKey').value;
  if (PRIVATE_RX.test(v)) { $('devKey').value = ''; devHint('هذا هو المفتاح الخاص. الصق محتوى ملف .pub (المفتاح العام). مُسح النص ولم يُرسل.', true); }
  else devHint();
};
$('devForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('devName').value.trim(), key = $('devKey').value.trim();
  if (!name) return devHint('اكتب اسماً للجهاز، مثل: جهاز القاعة', true);
  if (!key) return devHint('الصق المفتاح العام', true);
  if (PRIVATE_RX.test(key)) { $('devKey').value = ''; return devHint('هذا هو المفتاح الخاص. الصق محتوى ملف .pub (المفتاح العام).', true); }
  $('devAdd').disabled = true;
  try { const d = await post('/api/devices', { name, key }); $('devForm').reset(); devHint(); toast('أُضيف ' + d.name + '. يستطيع الاتصال خلال دقيقة'); loadDevices(); }
  catch (err) { devHint(err.message, true); }
  finally { $('devAdd').disabled = false; }
};
async function loadDevices() {
  let r; try { r = await api('/api/devices'); } catch (e) { return fail(e); }
  $('devCount').textContent = r.devices.length + ' / ' + r.max; $('nb-dev').textContent = r.devices.length || '';
  const list = $('devList'); list.replaceChildren();
  if (!r.devices.length) { list.append(mk('div', 'dev-empty', 'لا يوجد جهاز بعد. أضف جهاز القاعة بمفتاحه العام حتى يبعث الكاميرا.')); return; }
  for (const d of r.devices) {
    const row = mk('div', 'dev-row'), ic = mk('span', 'chip-ic'); ic.innerHTML = icon('monitor');
    const t = mk('div', 't'), top = mk('div', 'dev-top');
    top.append(mk('b', null, d.name), mk('span', 'pill', d.type === 'ssh-ed25519' ? 'ED25519' : 'RSA ' + d.bits));
    const fp = mk('span', 'fp', d.fingerprint); fp.title = d.fingerprint;
    t.append(top, fp, mk('small', null, 'أُضيف ' + fmtDate(d.added) + ' · ' + (d.lastSeen ? 'آخر اتصال ' + fmtDate(d.lastSeen) : 'لا يُعرف آخر اتصال')));
    const del = mk('button', 'btn sm danger'); del.type = 'button'; del.innerHTML = icon('trash'); del.append(' حذف');
    del.onclick = async () => {
      if (!await ask('حذف ' + d.name + '؟', 'لن يستطيع هذا الجهاز فتح نفق الكاميرا بعد الآن. إن كان متصلاً الآن يبقى اتصاله الحالي حتى ينقطع.', { ok: 'حذف الجهاز', danger: true })) return;
      try { await api('/api/devices/' + encodeURIComponent(d.id), { method: 'DELETE' }); toast('حُذف ' + d.name); loadDevices(); } catch (e) { fail(e); }
    };
    row.append(ic, t, del); list.append(row);
  }
}
// setup steps for the device, by its system; the server address is this dashboard's host
function devSteps(os) {
  const host = 'stream@' + location.hostname, ol = $('devSteps'); ol.replaceChildren();
  document.querySelectorAll('#devOs button').forEach(b => { b.classList.toggle('on', b.dataset.os === os); b.setAttribute('aria-selected', b.dataset.os === os); });
  const code = text => {
    const box = mk('div', 'code'), c = mk('code', null, text), b = mk('button', 'btn sm ghost'); b.type = 'button'; b.title = 'نسخ'; b.innerHTML = icon('copy');
    b.onclick = () => navigator.clipboard.writeText(text).then(() => toast('نُسخ'), () => toast('انسخه يدوياً', true));
    box.append(c, b); return box;
  };
  const words = text => { const sp = mk('span'); text.split(/`([^`]+)`/).forEach((part, i) => { if (i % 2 === 0) sp.append(part); else { const b = mk('bdi', 'kbd', part); b.dir = 'ltr'; sp.append(b); } }); return sp; };
  const step = (text, ...codes) => { const li = mk('li'); li.append(words(text), ...codes.map(c => typeof c === 'string' ? code(c) : c)); ol.append(li); };
  const dl = mk('button', 'btn gold sm dev-dl'); dl.type = 'button'; dl.innerHTML = icon('download'); dl.append(' تحميل ملف التجهيز');
  dl.onclick = downloadSetup;
  const S = {
    win: [
      ['حمّل ملف التجهيز وافتحه بنقرتين على الجهاز الذي سيبث. يُنشئ مفتاح الجهاز ويضيفه هنا وحده، ويثبّت OBS إن لم يكن موجوداً ويضبطه كاملاً على منفذ TAQAT بدقة 720p و30 فريم (الكاميرا والشاشة وترميز كرت الشاشة)، ويضع اختصارين على سطح المكتب. صالح 30 دقيقة ولجهاز واحد.', dl],
      ['بعد التجهيز يفتح النفق وOBS ويبدأ الإرسال وحده، وكذلك بعد كل إعادة تشغيل. اترك نافذة النفق مفتوحة (تصغيرها لا بأس).'],
      ['اختصارا `TAQAT Camera Tunnel` و`TAQAT OBS` على سطح المكتب لفتحهما من جديد إذا أُغلقا.']
    ],
    winManual: [
      ['افتح `PowerShell` وأنشئ المفتاح. اضغط `Enter` عند سؤال كلمة السر مرتين: النفق يعمل وحده بلا كلمة سر.', 'ssh-keygen -t ed25519 -f "$env:USERPROFILE\\.ssh\\taqat_stream"'],
      ['انسخ المفتاح العام، ثم الصقه في الخانة هنا واضغط «إضافة الجهاز».', 'Get-Content "$env:USERPROFILE\\.ssh\\taqat_stream.pub" | Set-Clipboard'],
      ['في مجلد `streaming-pc` انسخ `tunnel-config.example.cmd` باسم `tunnel-config.cmd` وضع فيه هذين السطرين، ثم شغّل `camera-tunnel.cmd`. أول مرة اكتب `yes` لقبول بصمة السيرفر.', `set TAQAT_SERVER=${host}\r\nset TAQAT_SSH_OPTS=-i "%USERPROFILE%\\.ssh\\taqat_stream"`],
      ['في OBS: الخادم `rtmp://127.0.0.1:19350/` والمفتاح `cam`، ثم `Start Streaming`.']
    ],
    mac: [
      ['افتح `Terminal` وأنشئ المفتاح. اضغط `Enter` عند سؤال كلمة السر مرتين.', 'ssh-keygen -t ed25519 -f ~/.ssh/taqat_stream'],
      ['انسخ المفتاح العام، ثم الصقه في الخانة هنا واضغط «إضافة الجهاز».', 'pbcopy < ~/.ssh/taqat_stream.pub'],
      ['افتح نفق الكاميرا واترك النافذة مفتوحة. أول مرة اكتب `yes` لقبول بصمة السيرفر.', `ssh -N -o ServerAliveInterval=15 -i ~/.ssh/taqat_stream -L 19350:127.0.0.1:1935 ${host}`],
      ['في OBS: الخادم `rtmp://127.0.0.1:19350/` والمفتاح `cam`، ثم `Start Streaming`.']
    ],
    linux: [
      ['افتح الطرفية وأنشئ المفتاح. اضغط `Enter` عند سؤال كلمة السر مرتين.', 'ssh-keygen -t ed25519 -f ~/.ssh/taqat_stream'],
      ['اعرض المفتاح العام وانسخ السطر كله، ثم الصقه في الخانة هنا واضغط «إضافة الجهاز».', 'cat ~/.ssh/taqat_stream.pub'],
      ['افتح نفق الكاميرا واترك النافذة مفتوحة. أول مرة اكتب `yes` لقبول بصمة السيرفر.', `ssh -N -o ServerAliveInterval=15 -i ~/.ssh/taqat_stream -L 19350:127.0.0.1:1935 ${host}`],
      ['في OBS: الخادم `rtmp://127.0.0.1:19350/` والمفتاح `cam`، ثم `Start Streaming`.']
    ]
  };
  for (const [text, ...c] of S[os]) step(text, ...c);
  if (os === 'win') {   // the same by hand, for a PC that cannot run the file
    const more = mk('details', 'dev-manual'), sum = mk('summary', null, 'بدون الملف: التجهيز يدوياً'), inner = mk('ol', 'dev-steps');
    more.append(sum, inner); ol.after(more);
    for (const [text, ...c] of S.winManual) { const li = mk('li'); li.append(words(text), ...c.map(code)); inner.append(li); }
  } else document.querySelectorAll('.dev-manual').forEach(d => d.remove());
}
// downloads TAQAT-setup.cmd (fresh one-time code), then watches the list for the device to appear
async function downloadSetup() {
  try {
    const r = await fetch('/api/devices/setup', { method: 'POST', headers: { 'X-Taqat': '1' } });
    if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent('/admin' + location.hash); return; }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'خطأ ' + r.status);
    const a = mk('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'TAQAT-setup.cmd';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('نزل الملف. افتحه على الجهاز خلال 30 دقيقة');
    let n = 0; clearInterval(downloadSetup.t);
    downloadSetup.t = setInterval(() => { if (++n > 36 || page !== 'devices') clearInterval(downloadSetup.t); else loadDevices(); }, 5000);
  } catch (e) { fail(e); }
}
document.querySelectorAll('#devOs button').forEach(b => { b.onclick = () => devSteps(b.dataset.os); });
devSteps(/Mac/i.test(navigator.platform) ? 'mac' : /Linux|X11/i.test(navigator.platform) && !/Android/i.test(navigator.userAgent) ? 'linux' : 'win');
// ---------- bookings: read from the TAQAT Google Calendar (secret iCal address), refreshed on the server ----------
let BK = null, bkView = 'up';
const bkDay = t => new Date(t).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long' });
const bkTime = t => new Date(t).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function bkWhen(b, now) {
  if (b.cancelled) return ['ملغى', 'red'];
  if (now >= b.start && now < b.end) return ['جارٍ الآن', 'green'];
  if (now >= b.end) return ['انتهى', ''];
  const m = Math.round((b.start - now) / 60000);
  if (m < 60) return ['بعد ' + m + ' دقيقة', 'gold'];
  if (m < 24 * 60 && sameDay(b.start, now)) return ['بعد ' + Math.round(m / 60) + ' ساعة', 'gold'];
  return ['قادم', 'blue'];
}
async function loadBookings(force) {
  try { BK = await api('/api/bookings' + (force ? '?refresh=1' : '')); } catch (e) { return fail(e); }
  drawBookings();
}
function drawBookings() {
  if (!BK) return;
  const now = Date.now(), items = BK.items || [];
  $('bkPage').value = document.activeElement === $('bkPage') ? $('bkPage').value : BK.bookPage || '';
  $('bkIcsState').className = 'state ' + (BK.configured ? 'ok' : 'no'); $('bkIcsState').textContent = BK.configured ? '✓ محفوظ' : 'غير محفوظ';
  $('bkState').textContent = !BK.configured ? 'لم يُربط بعد. ضع العنوان السري لنبدأ القراءة.' : BK.error ? 'تعذّرت القراءة: ' + BK.error : 'متصل. يُقرأ كل دقيقتين.';
  $('bkState').style.color = BK.configured && BK.error ? 'var(--red)' : '';
  const live = items.filter(b => !b.cancelled), up = live.filter(b => b.end > now).sort((a, b) => a.start - b.start);
  $('bkToday').textContent = live.filter(b => sameDay(b.start, now)).length;
  $('bkUp').textContent = up.length; $('nb-book').textContent = up.length || '';
  $('bkNext').textContent = up[0] ? (sameDay(up[0].start, now) ? 'اليوم ' : bkDay(up[0].start).split('،')[0] + ' ') + bkTime(up[0].start) : '—';
  $('bkAt').textContent = BK.updatedAt ? bkTime(BK.updatedAt) : '—';
  const q = $('bkQ').value.trim().toLowerCase();
  let L = items.filter(b => bkView === 'all' || (bkView === 'up' ? b.end > now : b.end <= now));
  if (q) L = L.filter(b => [b.name, b.email, b.title, ...(b.guests || []).map(g => g.n + ' ' + g.e)].join(' ').toLowerCase().includes(q));
  L.sort((a, b) => bkView === 'past' ? b.start - a.start : a.start - b.start);
  const list = $('bkList'); list.replaceChildren();
  if (!BK.configured) { list.append(mk('div', 'dev-empty', 'اربط كالندر طاقات من الخانة الجانبية لتظهر هنا الحجوزات: الاسم والإيميل والوقت ورابط Google Meet.')); return; }
  if (!L.length) { list.append(mk('div', 'dev-empty', q ? 'لا نتائج لهذا البحث' : bkView === 'past' ? 'لا حجوزات سابقة' : 'لا حجوزات قادمة بعد')); return; }
  let day = '';
  for (const b of L) {
    const d = bkDay(b.start);
    if (d !== day) { day = d; list.append(mk('div', 'bk-day', sameDay(b.start, now) ? 'اليوم · ' + d : d)); }
    const row = mk('div', 'bk-row' + (b.cancelled ? ' off' : '') + (b.end <= now ? ' past' : ''));
    const tm = mk('div', 'bk-time'); tm.append(mk('b', null, bkTime(b.start)), mk('small', null, bkTime(b.end)));
    const who = mk('div', 'bk-who'), top = mk('div', 'dev-top'), [wl, wc] = bkWhen(b, now);
    top.append(mk('b', null, b.name || b.email || 'بدون اسم'), mk('span', 'pill ' + wc, wl));
    who.append(top);
    if (b.email) { const e = mk('a', 'bk-mail', b.email); e.href = 'mailto:' + b.email; e.dir = 'ltr'; who.append(e); }
    const extra = (b.guests || []).filter(g => g.e !== b.email);
    if (extra.length) who.append(mk('small', null, 'مع: ' + extra.map(g => g.n || g.e).join('، ')));
    if (b.title) who.append(mk('small', null, b.title));
    const acts = mk('div', 'bk-acts');
    if (b.meet) { const m = mk('a', 'btn sm' + (b.end > now ? ' gold' : ' ghost')); m.href = b.meet; m.target = '_blank'; m.rel = 'noopener'; m.innerHTML = icon('cam'); m.append(' Meet'); acts.append(m); }
    if (b.email) { const c = mk('button', 'btn sm ghost'); c.type = 'button'; c.title = 'نسخ الإيميل'; c.innerHTML = icon('copy'); c.onclick = () => navigator.clipboard.writeText(b.email).then(() => toast('نُسخ الإيميل'), () => toast('انسخه يدوياً', true)); acts.append(c); }
    row.append(tm, who, acts); list.append(row);
  }
}
document.querySelectorAll('#bkSeg button').forEach(b => { b.onclick = () => { bkView = b.dataset.v; document.querySelectorAll('#bkSeg button').forEach(x => x.classList.toggle('on', x === b)); drawBookings(); }; });
$('bkQ').oninput = drawBookings;
$('bkRefresh').onclick = () => loadBookings(true).then(() => toast('حُدّثت الحجوزات'));
$('bkSave').onclick = async () => {
  const body = { calPage: $('bkPage').value.trim() };
  if ($('bkIcs').value.trim()) body.calIcs = $('bkIcs').value.trim();
  try { await post('/api/config', body); $('bkIcs').value = ''; toast('تم الحفظ'); loadBookings(true); } catch (e) { fail(e); }
};
$('bkClear').onclick = async () => {
  if (!await ask('فصل الكالندر؟', 'يُحذف العنوان السري من السيرفر وتختفي الحجوزات من هنا. الكالندر نفسه لا يتأثر.', { ok: 'فصل', danger: true })) return;
  try { await post('/api/config', { clearCal: true }); toast('فُصل الكالندر'); loadBookings(); } catch (e) { fail(e); }
};
// every minute while the page is open (the server reads the calendar every 2 minutes); the list's "in 5 minutes" stays fresh
setInterval(() => { if (page === 'bookings' && !document.hidden) loadBookings(); }, 60000);
async function loadAccount() {
  let a; try { a = await api('/api/account'); } catch { return; }
  const u = a.user || 'admin';
  $('userNm').textContent = $('menuUser').textContent = u; $('pwUser').value = u;
  $('avatar').textContent = u.charAt(0).toUpperCase();
  $('menuSince').textContent = a.since ? 'دخلت ' + ago(a.since) : '';
  const h = new Date().getHours();
  $('greet').textContent = (h < 12 ? 'صباح الخير' : 'مساء الخير') + '، ' + u;
  const rows = [
    ['shield', 'الجلسة الحالية', a.expires ? 'تنتهي ' + new Date(a.expires).toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }) : '—'],
    ['users', 'الأجهزة المسجّلة', n(a.sessions) + (a.sessions > 1 ? ' أجهزة' : ' جهاز')],
    ['key', 'آخر تغيير لكلمة السر', a.passwordUpdated ? new Date(a.passwordUpdated).toLocaleDateString(LOC, { dateStyle: 'medium' }) : '—']
  ];
  $('acct').replaceChildren(...rows.map(([ic, t, s]) => { const r = mk('div', 'check-row'); r.innerHTML = icon(ic); const d = mk('div', 't'); d.append(mk('b', null, t), mk('small', null, s)); r.append(d); return r; }));
}
$('pwForm').onsubmit = async e => {
  e.preventDefault();
  if ($('pwNew').value !== $('pwNew2').value) return toast('كلمتا السر الجديدتان غير متطابقتين', true);
  try { await post('/api/account/password', { current: $('pwCur').value, next: $('pwNew').value }); toast('تغيّرت كلمة السر، وسُجّل خروج الأجهزة الأخرى'); $('pwForm').reset(); loadAccount(); } catch (err) { fail(err); }
};
$('outOthers').onclick = async () => { if (await ask('تسجيل خروج الأجهزة الأخرى؟', 'كل من دخل اللوحة من جهاز آخر سيحتاج كلمة السر من جديد.', { ok: 'تسجيل خروجهم' })) post('/api/account/logout-others').then(() => { toast('تم'); loadAccount(); }).catch(fail); };

// ---------------- boot ----------------
route();
loadAccount();
loadData();

// ---------------- selects ----------------
// Every <select class="select"> gets our own dropdown (the browser's list can't be styled). The native select stays
// as the value's home: code keeps reading/setting .value and listening to "change", and the button follows it.
(function () {
  const VAL = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const IDX = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  let open = null;   // { sel, menu, btn }
  const close = (focus) => {
    if (!open) return; const o = open; open = null;
    o.menu.remove(); o.btn.setAttribute('aria-expanded', 'false'); o.btn.classList.remove('on');
    if (focus) o.btn.focus();
  };
  const pick = (sel, i) => {
    if (i < 0 || i >= sel.options.length || sel.options[i].disabled) return;
    const changed = IDX.get.call(sel) !== i;
    IDX.set.call(sel, i); sel._dd.paint();
    if (changed) { sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  function openMenu(sel) {
    close(); const btn = sel._dd.btn, r = btn.getBoundingClientRect();
    const menu = document.createElement('div'); menu.className = 'dd-menu'; menu.setAttribute('role', 'listbox'); menu.dir = document.documentElement.dir || 'rtl';
    [...sel.options].forEach((o, i) => {
      const it = document.createElement('div'); it.className = 'dd-opt' + (o.selected ? ' sel' : '') + (o.disabled ? ' dis' : '');
      it.setAttribute('role', 'option'); it.setAttribute('aria-selected', o.selected); it.dataset.i = i;
      it.innerHTML = '<span></span><svg class="ic"><use href="#i-tick"/></svg>'; it.firstChild.textContent = o.textContent;
      it.onmousedown = e => e.preventDefault();
      it.onclick = () => { pick(sel, i); close(true); };
      it.onmousemove = () => hl(i);
      menu.append(it);
    });
    document.body.append(menu);
    const below = innerHeight - r.bottom - 12, above = r.top - 12, h = Math.min(menu.scrollHeight, 320);
    const up = below < h && above > below;
    Object.assign(menu.style, { minWidth: r.width + 'px', maxHeight: Math.max(120, Math.min(320, up ? above : below)) + 'px',
      top: (up ? r.top - Math.min(h, above) - 6 : r.bottom + 6) + 'px', left: Math.min(Math.max(8, r.right - Math.max(r.width, menu.offsetWidth)), innerWidth - menu.offsetWidth - 8) + 'px' });
    if (menu.dir === 'ltr') menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + 'px';
    open = { sel, menu, btn, hi: IDX.get.call(sel) };
    btn.setAttribute('aria-expanded', 'true'); btn.classList.add('on');
    hl(open.hi, true);
  }
  function hl(i, scroll) {
    if (!open) return; open.hi = i;
    open.menu.querySelectorAll('.dd-opt').forEach(x => x.classList.toggle('hi', +x.dataset.i === i));
    if (scroll) open.menu.querySelector('.dd-opt.hi')?.scrollIntoView({ block: 'nearest' });
  }
  const step = (sel, from, d) => { for (let i = from + d; i >= 0 && i < sel.options.length; i += d) if (!sel.options[i].disabled) return i; return from; };
  function enhance(sel) {
    if (sel._dd) return;
    const wrap = document.createElement('div'); wrap.className = 'dd';
    if (sel.getAttribute('style')) { wrap.setAttribute('style', sel.getAttribute('style')); wrap.classList.add('inline'); sel.removeAttribute('style'); }
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'select dd-btn';
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="dd-t"></span><svg class="ic dd-c"><use href="#i-chev"/></svg>';
    sel.parentNode.insertBefore(wrap, sel); wrap.append(sel, btn);
    sel.classList.add('dd-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    const lab = sel.id && document.querySelector('label[for="' + sel.id + '"]');
    if (lab) { lab.id = lab.id || sel.id + 'Lbl'; btn.setAttribute('aria-labelledby', lab.id + ' ' + (btn.id = sel.id + 'Btn')); lab.htmlFor = btn.id; }
    const paint = () => { const o = sel.options[IDX.get.call(sel)]; btn.querySelector('.dd-t').textContent = o ? o.textContent : ''; btn.disabled = sel.disabled; };
    sel._dd = { btn, paint };
    // .value / .selectedIndex set from code, options replaced (innerHTML), disabled toggled: repaint
    Object.defineProperty(sel, 'value', { get() { return VAL.get.call(this); }, set(v) { VAL.set.call(this, v); paint(); } });
    Object.defineProperty(sel, 'selectedIndex', { get() { return IDX.get.call(this); }, set(v) { IDX.set.call(this, v); paint(); } });
    new MutationObserver(paint).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    sel.addEventListener('change', paint);
    btn.onclick = () => (open && open.sel === sel ? close() : openMenu(sel));
    btn.onkeydown = e => {
      const isOpen = open && open.sel === sel, k = e.key;
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); const d = k === 'ArrowDown' ? 1 : -1;
        if (!isOpen) { if (e.altKey) return openMenu(sel); return pick(sel, step(sel, IDX.get.call(sel), d)); }
        hl(step(sel, open.hi, d), true); }
      else if (k === 'Home' || k === 'End') { e.preventDefault(); const i = k === 'Home' ? step(sel, -1, 1) : step(sel, sel.options.length, -1); isOpen ? hl(i, true) : pick(sel, i); }
      else if (k === 'Enter' || k === ' ') { e.preventDefault(); if (isOpen) { pick(sel, open.hi); close(true); } else openMenu(sel); }
      else if (k === 'Escape' && isOpen) { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (k === 'Tab' && isOpen) close();
      else if (k.length === 1 && /\S/.test(k)) {   // type to jump
        const from = isOpen ? open.hi : IDX.get.call(sel), n = sel.options.length;
        for (let j = 1; j <= n; j++) { const i = (from + j) % n; if (sel.options[i].textContent.trim().toLowerCase().startsWith(k.toLowerCase())) { isOpen ? hl(i, true) : pick(sel, i); break; } }
      }
    };
    paint();
  }
  document.querySelectorAll('select.select').forEach(enhance);
  document.addEventListener('mousedown', e => { if (open && !open.menu.contains(e.target) && !open.btn.contains(e.target)) close(); }, true);
  addEventListener('resize', () => close());
  document.addEventListener('scroll', e => { if (open && !open.menu.contains(e.target)) close(); }, true);
  addEventListener('hashchange', () => close());
})();

// ---------------- the screen's events and challenges, read from the accelerator website ----------------
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const agRow = (k, r) => `<div class="hint" style="display:flex;gap:10px;padding:4px 0"><b style="min-width:84px">${k}</b><span>${esc(r.day ? r.day + ' ' + r.mon : r.time || '')} · ${esc(r.title)}</span></div>`;
async function loadAgenda() {
  let v; try { v = await api('/api/agenda'); } catch { return; }
  const when = v.fetchedAt ? syncAgo(new Date(v.fetchedAt).toISOString()) : '';
  $('agStatus').textContent = (v.fetchedAt ? `آخر قراءة من الموقع: ${when}. ` : 'لم تُقرأ بعد. ') + (v.error ? `تعذّرت آخر محاولة (${v.error}) والشاشة تعرض آخر نسخة ناجحة. ` : '') + `التالي تلقائياً في آخر النهار (الساعة 10 مساءً بتوقيت غزة).`;
  const rows = [...v.today.map(r => agRow('اليوم', r)), ...v.challenges.map(r => agRow('تحدٍّ', r)), ...v.upcoming.map(r => agRow('قادمة', r))];
  $('agList').innerHTML = rows.join('') || '<p class="hint">لا يوجد شيء معلن على الموقع الآن، فلن تظهر بطاقة الفعاليات على الشاشة.</p>';
}
$('agRefresh').onclick = async () => {
  const b = $('agRefresh'); b.disabled = true;
  try { const v = await post('/api/agenda/refresh'); toast(v.error ? 'تعذّرت القراءة من الموقع: ' + v.error : `تمّ: ${v.counts.events} فعالية و${v.counts.challenges} تحدٍّ على الموقع`, !!v.error); } catch (e) { toast(e.message, true); }
  b.disabled = false; loadAgenda();
};
loadAgenda();

// ---------------- members: daily update from Bright Gaza ----------------
// The server reads every member's talent page each morning and updates photo and English name (talent-sync.js).
let bgPoll = null;
const syncAgo = iso => { const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 90) return 'قبل لحظات'; if (s < 3600) return 'قبل ' + Math.round(s / 60) + ' د';
  const t = d.toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? 'اليوم ' + t : d.toLocaleDateString('ar', { weekday: 'long' }) + ' ' + t; };
async function loadBgSync() {
  let s; try { s = await api('/api/talent-sync'); } catch { return; }
  const el = $('bgSync'), btn = $('bgSyncBtn');
  btn.disabled = s.running;
  if (s.running) {
    el.textContent = `جارٍ التحديث من Bright Gaza… ${s.checked} من ${s.total}`;
    clearTimeout(bgPoll); bgPoll = setTimeout(loadBgSync, 2500); return;
  }
  const hour = s.hour + (s.hour < 12 ? ' صباحاً' : ' مساءً');
  if (!s.last) { el.textContent = `يُحدَّث الأعضاء من Bright Gaza كل يوم الساعة ${hour} (الصورة والاسم بالإنجليزي).`; return; }
  const ch = s.updated || [], bad = (s.failed || []).length;
  el.textContent = `آخر تحديث من Bright Gaza: ${syncAgo(s.last)}، ` + (ch.length ? `تغيّر ${ch.length}: ${ch.slice(0, 4).map(u => u.n).join('، ')}${ch.length > 4 ? '…' : ''}` : 'لا جديد')
    + (bad ? `. تعذّر ${bad}` : '') + `. التالي غداً الساعة ${hour}.`;
  el.title = (s.failed || []).map(f => f.url + ' : ' + f.error).join('\n');
  if (bgPoll && ch.length && !dirty && !meDirty()) loadData();   // a run from here just finished: show its changes
  bgPoll = null;
}
$('bgSyncBtn').onclick = async () => {
  try { await api('/api/talent-sync', { method: 'POST' }); } catch (e) { return toast(e.message, true); }
  bgPoll = 1; loadBgSync();
};
})();
