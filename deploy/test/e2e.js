// node deploy/test/e2e.js      about a minute: the real control.js + pretend ffmpeg, camera and Google (fake-server.js).
// Four copies run side by side, one scenario each.
const assert = require('node:assert'), start = require('./fake-server');
const wait = s => new Promise(r => setTimeout(r, s * 1000)), T = 'x'.repeat(60);
const LIMITS = { downAfter: 20, cameraAfter: 20, lowAfter: 30, cooldown: 0, restartMax: 5, restartMin: 5 };   // the shortest allowed

async function rig(port) {
  const s = await start({ port, quick: true, limits: LIMITS });
  s.cookie = '';
  s.api = async (method, p, body, h = {}) => { const r = await fetch(s.url + p, { method, headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Taqat': '1', cookie: s.cookie, ...h }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), cookie: r.headers.get('set-cookie') }; };
  s.login = async () => { const l = await s.api('POST', '/api/login', { user: 'admin', password: 'taqat-test-1234', remember: true }); assert.equal(l.status, 200); s.cookie = l.cookie.split(';')[0]; };
  s.got = () => s.google.sent.map(m => m.data.kind + ':' + m.data.phase).filter(k => k !== 'test:test');
  s.until = async (what, max) => { const t = Date.now(); while (!s.got().includes(what)) { if (Date.now() - t > max * 1000) throw new Error(`no ${what} in ${max} s; got ${s.got()}`); await wait(0.5); } };
  s.phone = async () => { await s.login(); const d = await s.api('POST', '/api/push/devices', { token: T, name: 'هاتف التجربة' }); assert.equal(d.status, 200); return d.body.id; };
  return s;
}
const scenarios = {
  async 'login, registration, removal, camera'(s) {
    for (const [m, p] of [['GET', '/api/push'], ['GET', '/api/alerts'], ['POST', '/api/push/devices'], ['DELETE', '/api/push/devices'], ['POST', '/api/push/test'], ['POST', '/api/alerts/config']]) assert.equal((await s.api(m, p, m === 'GET' ? null : {})).status, 401, p);
    const id = await s.phone();
    assert.equal((await s.api('POST', '/api/push/devices', { token: T }, { 'X-Taqat': '' })).status, 403);
    const info = (await s.api('GET', '/api/push')).body; assert.equal(info.ready, true); assert.ok(!JSON.stringify(info).includes('PRIVATE'));
    assert.equal((await s.api('POST', '/api/push/devices', { token: 'bad' })).status, 400);
    assert.equal((await s.api('POST', '/api/push/test', { id })).status, 200); assert.equal(s.google.sent.length, 1);
    await wait(23); assert.deepEqual(s.got(), []); s.setScene({ camera: 0 }); await s.until('camera:up', 40); s.setScene({ camera: 1 }); await s.until('camera:down', 25);
    assert.equal((await s.api('DELETE', '/api/push/devices', { token: T })).status, 200);
    s.setScene({ camera: 0 }); await wait(32); assert.equal((await s.api('GET', '/api/alerts')).body.active.length, 1); assert.equal(s.got().length, 2, 'a removed phone gets nothing');
  },
  async 'healthy is silent, then low fps'(s) {
    await s.phone(); await wait(30); assert.deepEqual(s.got(), []); const st = (await s.api('GET', '/api/status')).body;
    assert.ok(Math.abs(st.now.fps - 60) < 4 && Math.abs(st.now.kbps - 12000) < 900, JSON.stringify(st.now)); assert.equal((await fetch(s.url + '/healthz')).status, 200);
    s.setScene({ fps: 20 }); await s.until('fps:up', 65); s.setScene({ fps: 60 }); await s.until('fps:down', 45); assert.deepEqual(s.got(), ['fps:up', 'fps:down']);
  },
  async 'crash loop: one alert, also across a container restart'(s) {
    await s.phone(); await wait(25); s.setScene({ down: 1 }); await s.until('stream:up', 40); assert.equal((await s.api('GET', '/api/alerts')).body.active[0].kind, 'stream');
    await s.restart(); await wait(12); s.setScene({ down: 0 }); await s.until('stream:down', 45); assert.deepEqual(s.got(), ['stream:up', 'stream:down']);
  },
  async 'stop and start from the app'(s) {
    await s.phone(); await wait(15); assert.equal((await s.api('POST', '/api/stop')).status, 200); await s.until('stopped:up', 12);
    assert.equal((await fetch(s.url + '/healthz')).status, 503); await s.api('POST', '/api/start'); await s.until('stopped:down', 45); assert.deepEqual(s.got(), ['stopped:up', 'stopped:down']);
  }
};
(async () => {
  let bad = 0;
  await Promise.all(Object.entries(scenarios).map(async ([name, f], i) => {
    const t = Date.now(), s = await rig(18380 + i * 10);
    try {
      await f(s); assert.ok(!s.log().includes('PRIVATE KEY') && !s.log().includes(T), 'no secrets in the log'); assert.ok(!/watchdog error|\berror\b/.test(s.log()), s.log());
      console.log('ok  ', name, '|', s.got().join(' '), '|', Math.round((Date.now() - t) / 1000) + ' s');
    } catch (e) { bad++; console.error('FAIL', name, e, '\n' + s.log().slice(-1500)); }
    await s.stop();
  }));
  process.exit(bad ? 1 : 0);
})();
