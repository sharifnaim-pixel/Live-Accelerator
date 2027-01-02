// «التأخير والقطع» on the stream page, and the emergency button in the top bar. State comes with /api/status.
(() => {
'use strict';
const { api, post, ask, toast, fail, mk } = window.Dash, $ = id => document.getElementById(id);
let d = null, skew = 0, minDirty = false;       // d: server state; skew: server clock − this clock
let cur = null, a = null, b = null;             // the shown moment, and the part being chosen (server time, ms)
const now = () => Date.now() + skew, edge = () => Math.max(d.edge, now() - d.minutes * 60000);
const hms = t => new Date(t).toLocaleTimeString('en-GB', { hour12: false });
const words = ms => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); return m ? `${m}:${String(s % 60).padStart(2, '0')} د` : `${s} ث`; };
const mins = m => m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
const open = () => d && d.cuts.find(c => !c.to);

function take(s) { if (!s) return; d = s; skew = s.now - Date.now(); render(); }
addEventListener('taqat-status', e => take(e.detail.delay));

function render() {
  const on = d.minutes > 0, o = open();
  $('dlOn').hidden = !on; $('topCut').hidden = !on;
  if (!minDirty) { $('dlMin').value = d.minutes; paintSeg(); }
  $('dlSub').textContent = !on ? 'البث يصل إلى يوتيوب مباشرة، فلا يمكن قطع شيء قبل وصوله' : d.starting ? 'التأخير يبدأ خلال ثوانٍ، والبث ما زال مباشراً' : `يوتيوب متأخر عن القاعة ${mins(d.minutes)}`;
  const p = !on ? ['', 'بدون تأخير'] : d.starting ? ['gold', 'يبدأ الآن'] : d.waiting ? ['red', 'يُجهَّز فيديو التغطية'] : d.filling ? ['gold', 'يوتيوب يعرض فيديو الاستراحة'] : d.recording ? ['ok', 'يعمل'] : ['red', 'لا يوجد تسجيل الآن'];
  $('dlPill').className = 'pill ' + p[0]; $('dlPill').textContent = p[1];
  $('dlHint').textContent = !on ? 'عند التفعيل يعرض يوتيوب «نعود قريباً» ثم فيديوهات الاستراحة حتى تمر مدة التأخير، وينقطع الإرسال ثوانٍ قليلة.'
    : `المقطع المقصوص يُحذف ويكمل البث بعده مباشرة، ولذلك يقصر التأخير بقدر ما قُطع. فقط القطع المستمر («اقطع آخر دقيقة») يُغطّى بـ«نعود قريباً» حتى تضغط «انتهى الخلل».${d.filler.building && d.filler.ready < d.filler.wanted ? ` يُجهَّز ${d.filler.ready} من ${d.filler.wanted}…` : ''}`;
  for (const x of ['dlEmg', 'topCut']) { $(x).textContent = o ? 'انتهى الخلل' : 'اقطع آخر دقيقة'; $(x).classList.toggle('red', !o); $(x).classList.toggle('gold', !!o); }
  $('dlEmgT').textContent = o ? `القطع مستمر منذ ${hms(o.from)}` : 'حصل خلل في القاعة؟';
  $('dlEmgS').textContent = o ? 'كل ما يحدث الآن لن يظهر على يوتيوب حتى تضغط «انتهى الخلل».' : 'يقطع آخر دقيقة وكل ما بعدها حتى تضغط «انتهى الخلل».';
  if (on) { list(); draw(); }
}
const paintSeg = () => document.querySelectorAll('#dlSeg button').forEach(x => x.classList.toggle('on', x.dataset.v === String(+$('dlMin').value)));

// ---------- the bar: left = on YouTube now, right = in the hall now ----------
function draw() {
  if (!d || !d.minutes) return;
  const e = edge(), n = now(), w = Math.max(1, n - e), bar = $('dlBar');
  if (a !== null && b !== null && b <= e) a = b = null;
  const piece = (cls, x, y) => { const l = Math.max(0, (x - e) / w), r = Math.min(1, (y - e) / w); if (r <= l) return null; const i = mk('i', cls); i.style.left = l * 100 + '%'; i.style.width = (r - l) * 100 + '%'; return i; };
  const parts = [...d.ranges.map((r, i) => piece('rec', r[0], i === d.ranges.length - 1 && d.recording ? n : r[1])), ...d.cuts.map(c => piece('cut', c.from, c.to || n)), a !== null && b !== null && b > a ? piece('sel', a, b) : null].filter(Boolean);
  if (cur !== null && cur >= e) { const i = mk('i', 'cur'); i.style.left = (cur - e) / w * 100 + '%'; parts.push(i); }
  bar.replaceChildren(...parts);
  $('dlFrom').textContent = hms(e); $('dlTo').textContent = hms(n); $('dlAt').textContent = cur === null ? '—' : hms(cur);
  bar.setAttribute('aria-valuetext', cur === null ? 'لم تُختر لحظة' : hms(cur));
  const ok = a !== null && b !== null && b > a;
  $('dlCut').disabled = !ok; $('dlLen').textContent = ok ? `طوله ${words(b - a)}، يصل يوتيوب بعد ${words(a - e)}` : a !== null && b !== null ? 'النهاية قبل البداية' : 'حدّد البداية والنهاية، أو اسحب على الشريط';
}
setInterval(() => { if (d && !document.hidden && d.minutes) draw(); }, 1000);

let shot = 0;
function show(t) {
  cur = Math.max(edge() + 1000, Math.min(now() - 5000, t)); draw();
  $('dlVid').pause(); $('dlVid').hidden = true;
  clearTimeout(shot);
  shot = setTimeout(async function load(again) {
    const at = cur;
    try {
      const r = await fetch('/api/delay/frame?t=' + Math.round(at));
      if (at !== cur) return;
      if (r.status === 429) { shot = setTimeout(load, 400); return; }
      if (!r.ok) throw 0;
      const old = $('dlImg').src; $('dlImg').src = URL.createObjectURL(await r.blob()); if (old) URL.revokeObjectURL(old);
      $('dlNone').textContent = '';
    } catch { $('dlImg').removeAttribute('src'); $('dlNone').textContent = 'لا يوجد تسجيل لهذه اللحظة'; }
  }, 200);
}
const setPart = (x, y) => { a = x; b = y; if (x !== null) $('dlA').value = hms(x); if (y !== null) $('dlB').value = hms(y); draw(); };
let drag = null;
const at = ev => { const r = $('dlBar').getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), e = edge(); return e + f * (now() - e); };
$('dlBar').onpointerdown = ev => { $('dlBar').setPointerCapture(ev.pointerId); drag = { x: ev.clientX, t: at(ev), moved: false }; };
$('dlBar').onpointermove = ev => { if (!drag) return; if (Math.abs(ev.clientX - drag.x) > 6) drag.moved = true; if (drag.moved) { const t = at(ev); setPart(Math.min(t, drag.t), Math.max(t, drag.t)); } };
$('dlBar').onpointerup = ev => { if (!drag) return; const g = drag; drag = null; show(g.moved ? a : at(ev)); };
$('dlBar').onpointercancel = () => { drag = null; };
$('dlBar').onkeydown = ev => { const s = { ArrowLeft: -2, ArrowRight: 2, PageDown: -10, PageUp: 10 }[ev.key]; if (s) { ev.preventDefault(); show((cur === null ? edge() : cur) + s * 1000); } };
document.querySelectorAll('[data-step]').forEach(x => { x.onclick = () => show((cur === null ? edge() : cur) + x.dataset.step * 1000); });
$('dlSetA').onclick = () => { if (cur === null) return toast('اختر لحظة من الشريط أولاً', true); setPart(cur, b); };
$('dlSetB').onclick = () => { if (cur === null) return toast('اختر لحظة من الشريط أولاً', true); setPart(a, cur); };
// a typed time means the nearest such moment (also around midnight)
function typed(v) {
  if (!v) return null;
  const [h, m, s] = v.split(':').map(Number), x = new Date(now()); x.setHours(h, m, s || 0, 0);
  if (x - now() > 12 * 36e5) x.setDate(x.getDate() - 1);
  return +x;
}
$('dlA').onchange = () => { a = typed($('dlA').value); draw(); }; $('dlB').onchange = () => { b = typed($('dlB').value); draw(); };
$('dlPlay').onclick = async () => {
  if (cur === null) return toast('اختر لحظة من الشريط أولاً', true);
  $('dlPlay').disabled = true;
  try {
    const r = await fetch('/api/delay/clip?t=' + Math.round(cur)); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'تعذّر التشغيل');
    const v = $('dlVid'); if (v.src) URL.revokeObjectURL(v.src); v.src = URL.createObjectURL(await r.blob()); v.hidden = false; $('dlNone').textContent = ''; v.play().catch(() => {});
  } catch (e) { fail(e); }
  $('dlPlay').disabled = false;
};

// ---------- actions ----------
const cutDone = r => { take(r); const l = r.cut.late; toast(l > 2500 ? `قُطع، لكن أول ${words(l)} كانت قد وصلت إلى يوتيوب` : 'قُطع المقطع ولن يظهر على يوتيوب'); };
$('dlCut').onclick = () => post('/api/delay/cut', { from: a, to: b }).then(r => { a = b = null; $('dlA').value = $('dlB').value = ''; cutDone(r); }).catch(fail);
// one press, no question: speed matters, and it can be undone
async function emergency() {
  const o = open();
  try { if (o) { take(await post('/api/delay/cut/end', { id: o.id })); toast('انتهى القطع، وما يحدث بعد 10 ثوانٍ من الآن سيظهر على يوتيوب'); } else cutDone(await post('/api/delay/cut', { last: 60 })); } catch (e) { fail(e); }
}
$('dlEmg').onclick = $('topCut').onclick = emergency;
let listKey = '';
function list() {
  const e = edge(), rows = d.cuts.slice().reverse().slice(0, 12), box = $('dlList');
  const label = c => c.to && c.to <= e ? ['', 'مرّ وقته ولم يظهر'] : c.from <= e ? ['gold', 'مكانه الآن فيديو الاستراحة'] : ['red', `يحين بعد ${words(c.from - e)}`];
  const key = rows.map(c => c.id + c.to + (c.to && c.to <= e)).join();
  if (key !== listKey || !box.children.length) {
    listKey = key;
    box.replaceChildren(...(rows.length ? rows.map(c => {
      const r = mk('div', 'dl-row'); r.append(mk('b', null, c.to ? `من ${hms(c.from)} إلى ${hms(c.to)}` : `من ${hms(c.from)} حتى الآن`), mk('span', null, c.to ? words(c.to - c.from) : ''), mk('span', 'pill'));
      if (!(c.to && c.to <= e)) { const u = mk('button', 'btn sm', 'تراجع'); u.type = 'button'; u.onclick = async () => {
        if (!await ask('إلغاء القطع؟', 'سيظهر هذا المقطع على يوتيوب عندما يحين وقته.', { ok: 'أظهره', danger: true })) return;
        api('/api/delay/cut', { method: 'DELETE', body: JSON.stringify({ id: c.id }) }).then(s => { take(s); toast('أُلغي القطع'); }).catch(fail); }; r.append(u); }
      return r;
    }) : [mk('div', 'hint', 'لا يوجد قطع.')]));
  }
  rows.forEach((c, i) => { const p = box.children[i].querySelector('.pill'), l = label(c); p.className = 'pill ' + l[0]; p.textContent = l[1]; });
}
$('dlSeg').onclick = e => { const x = e.target.closest('button'); if (x) { $('dlMin').value = x.dataset.v; minDirty = true; paintSeg(); } };
$('dlMin').oninput = () => { minDirty = true; paintSeg(); };
$('dlApply').onclick = async () => {
  const v = $('dlMin').value, m = v === '' ? NaN : +v;
  if (!Number.isInteger(m) || m < 0 || m > d.max) return toast(`اكتب رقماً صحيحاً من 0 إلى ${d.max}`, true);
  if (m === d.minutes) { minDirty = false; return toast('هذه هي المدة الحالية'); }
  if (m < d.minutes && !await ask(m ? 'تقليل التأخير؟' : 'إلغاء التأخير؟', m ? `ينتقل يوتيوب مباشرة إلى ما حدث قبل ${mins(m)}، وما بينهما (${mins(d.minutes - m)}) لن يظهر.` : 'يصبح البث مباشراً، وما كان ينتظر العرض لن يظهر، ولن تستطيع القطع.', { ok: m ? 'قلّل التأخير' : 'ألغِ التأخير', danger: true })) return;
  $('dlApply').disabled = true;
  try { const r = await post('/api/delay', { minutes: m }); minDirty = false; take(r); toast(m ? `التأخير الآن ${mins(m)}` : 'أُلغي التأخير'); } catch (e) { fail(e); }
  $('dlApply').disabled = false;
};
})();
