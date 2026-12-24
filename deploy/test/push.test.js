const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const fakeGoogle = require('./fake-google');
const T = c => c.repeat(40);

test('push', async t => {
  const g = await fakeGoogle(); t.after(() => g.close());
  process.env.FCM_BASE = g.url;
  const push = require('../control/push'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-')), logs = [];
  const put = (n, v) => fs.writeFileSync(path.join(dir, n), typeof v === 'string' ? v : JSON.stringify(v));
  push.init(dir, (...a) => logs.push(a.join(' ')));

  await t.test('without Firebase: says what is missing, phones still register, nothing throws', async () => {
    assert.match(push.info().problem, /firebase-service-account/); assert.equal(push.info().client, null);
    const d = push.register({ token: T('a'), name: 'هاتف أ' }); assert.ok(d.id); assert.equal(d.token, undefined);
    assert.deepEqual(await push.notify({ kind: 'stream', groups: ['stream'], title: 'x', body: 'y' }), { sent: 0, to: 1 });
    put('firebase-service-account.json', '{"private_key":"SECRETSECRET'); assert.match(push.info().problem, /غير صالح/);
    assert.ok(!JSON.stringify([push.info(), logs]).includes('SECRET'));
  });
  await t.test('files are picked up without a restart; the private key never leaves', () => {
    put('firebase-service-account.json', g.serviceAccount); assert.match(push.info().problem, /google-services/);
    put('google-services.json', g.googleServices);
    const i = push.info(); assert.equal(i.problem, null); assert.equal(i.client.android.projectId, 'taqat-test'); assert.ok(!JSON.stringify(i).includes('PRIVATE'));
  });
  await t.test('sends a message the phone shows by itself, logs in once', async () => {
    push.register({ token: T('b'), name: 'ب', prefs: { camera: false } });
    assert.deepEqual(await push.notify({ kind: 'stream', phase: 'up', level: 'critical', groups: ['stream'], title: 'توقف', body: 'نص' }), { sent: 2, to: 2 });
    await push.notify({ kind: 'stream', phase: 'down', level: 'info', groups: ['stream', 'recovered'], title: 'رجع', body: 'نص' });
    assert.equal(g.logins, 1); assert.equal(g.badJwt, 0); assert.equal(g.sent.length, 4);
    const m = g.sent[0]; assert.equal(m.url, '/v1/projects/taqat-test/messages:send'); assert.equal(m.notification.title, 'توقف');
    assert.equal(m.android.priority, 'HIGH'); assert.equal(m.android.notification.channel_id, 'taqat_critical'); assert.equal(m.android.notification.tag, 'taqat_stream');
    for (const v of Object.values(m.data)) assert.equal(typeof v, 'string');
  });
  await t.test('each phone gets only what it asked for', async () => {
    g.sent.length = 0; await push.notify({ kind: 'camera', groups: ['camera'], title: 'x', body: 'y' }); assert.deepEqual(g.sent.map(m => m.token), [T('a')]);
    push.register({ token: T('a'), prefs: { recovered: false } }); g.sent.length = 0;
    await push.notify({ kind: 'camera', groups: ['camera', 'recovered'], title: 'x', body: 'y' }); assert.equal(g.sent.length, 0);
  });
  await t.test('an uninstalled phone is removed, another error is not', async () => {
    g.answer[T('b')] = [404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }]; g.answer[T('a')] = [400, { error: { status: 'INVALID_ARGUMENT' } }];
    await push.notify({ kind: 'stream', groups: ['stream'], title: 'x', body: 'y' });
    const d = push.info().devices; assert.deepEqual(d.map(x => x.name), ['هاتف أ']); assert.match(d[0].lastError, /FCM 400/);
  });
  await t.test('a busy FCM is tried again', async () => {
    let n = 0; g.answer[T('a')] = () => n++ === 0 ? [503, { error: { status: 'UNAVAILABLE' } }] : null; g.sent.length = 0;
    await push.notify({ kind: 'stream', groups: ['stream'], title: 'x', body: 'y' }); assert.equal(g.sent.length, 0);
    const until = Date.now() + 5000; while (!g.sent.length && Date.now() < until) await new Promise(r => setTimeout(r, 100));
    assert.equal(g.sent.length, 1);
  });
  await t.test('new token replaces the old, list survives a restart, file is private', () => {
    const id = push.info().devices[0].id; push.register({ token: T('c'), replaces: id }); assert.equal(push.info().devices.length, 1); assert.equal(push.info().devices[0].id, id);
    push.init(dir); assert.equal(push.info().devices[0].id, id); assert.equal(push.info().devices[0].prefs.recovered, false);
    assert.equal(fs.statSync(path.join(dir, 'push_devices.json')).mode & 0o777, 0o600);
  });
  await t.test('test message, removal, bad tokens, the limit', async () => {
    const id = push.info().devices[0].id; assert.deepEqual(await push.test(id), { ok: true }); await assert.rejects(push.test('nope'), push.PushError);
    assert.ok(push.remove({ token: T('c') })); assert.equal(push.remove({ token: T('c') }), null); assert.equal(push.remove({}), null);
    for (const bad of ['', 'short', T('a') + ' x', null]) assert.throws(() => push.register({ token: bad }), push.PushError);
    for (let i = 0; i < 30; i++) push.register({ token: T('d') + i }); assert.throws(() => push.register({ token: T('e') }), push.PushError);
  });
});
