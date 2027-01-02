const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const agenda = require('../control/agenda');

const card = (kind, id, title, desc, at, when, status) => `<a class="x" href="/ar/${kind}/${id}"><span><time dateTime="${at}"><span>1</span></time><span class="rounded-full bg-white px-3">${status}</span></span><span role="heading" aria-level="3"><bdi>${title}</bdi></span><span class="line-clamp-3 text-muted">${desc}</span><span><svg class="lucide lucide-clock size-4"><circle></circle></svg>${when} بتوقيت غزة</span></a>`;
const page = (...c) => `<html><body>${c.join('')}<a href="/ar/challenges/suggest">اقترح</a></body></html>`;

test('parse reads id, title, description, date, time and status of each card', () => {
  const r = agenda.parse(page(card('events', 'abc', 'يوم &amp; مفتوح', 'وصف', '2026-12-29T11:30:00.000Z', '1:30 م', 'منتهية')), 'events');
  assert.deepStrictEqual(r, [{ id: 'abc', title: 'يوم & مفتوح', desc: 'وصف', at: '2026-12-29T11:30:00.000Z', when: '1:30 م', status: 'منتهية' }]);
});
test('the suggest link is not a challenge, and a page with no cards gives nothing', () => {
  assert.deepStrictEqual(agenda.parse(page(), 'challenges'), []);
});
test('view: today, upcoming by Gaza date; ended ones are left out', () => {
  const now = new Date('2027-01-02T10:00:00Z');
  const s = { events: [
    { id: 1, title: 'اليوم', desc: 'د', at: '2027-01-02T11:00:00Z', when: '1:00 م', status: '' },
    { id: 2, title: 'قادمة', desc: 'د', at: '2027-01-05T11:00:00Z', when: '1:00 م', status: '' },
    { id: 3, title: 'خلصت', desc: 'د', at: '2026-12-29T11:00:00Z', when: '1:00 م', status: 'منتهية' },
    { id: 4, title: 'اليوم منتهية', desc: 'د', at: '2027-01-02T07:00:00Z', when: '9:00 ص', status: 'منتهية' }],
    challenges: [{ id: 9, title: 'تحدي', desc: 'و', at: '2027-01-02T20:00:00Z', when: '10:00 م', status: '' }], fetchedAt: 1 };
  const v = agenda.view(s, now);
  assert.deepStrictEqual(v.today.map(x => x.title), ['اليوم']);
  assert.deepStrictEqual(v.upcoming.map(x => [x.day, x.title]), [['05', 'قادمة']]);
  assert.deepStrictEqual(v.challenges.map(x => x.title), ['تحدي']);
  assert.match(v.challenges[0].time, /^حتى /);
});
test('refresh keeps the last good copy when the site fails, and records the error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-'));
  let fail = false;
  const a = agenda.create({ dir, fetchFn: async u => fail ? { ok: false, status: 503 } : { ok: true, text: async () => page(card(/events/.test(u) ? 'events' : 'challenges', 'z', 'عنوان', 'د', '2099-01-01T10:00:00Z', '1:00 م', '')) } });
  let v = await a.refresh(); assert.strictEqual(v.counts.events, 1); assert.strictEqual(v.error, '');
  fail = true; v = await a.refresh(); assert.strictEqual(v.counts.events, 1); assert.match(v.error, /503/);
  assert.strictEqual(agenda.create({ dir }).view().counts.events, 1);   // and it survives a restart
});
