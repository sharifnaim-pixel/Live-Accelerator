const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { execFile } = require('child_process');
const fakeGoogle = require('./fake-google');
test('external monitor: three misses ring once, a 503 of the server itself does not, back rings once', async t => {
  const g = await fakeGoogle(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-')); t.after(() => g.close());
  let answer = [200, 'TAQAT_STREAM_OK']; const web = http.createServer((q, r) => { r.writeHead(answer[0]); r.end(answer[1]); }); await new Promise(r => web.listen(0, '127.0.0.1', r)); t.after(() => web.close());
  fs.writeFileSync(path.join(dir, 'k.json'), JSON.stringify(g.serviceAccount));
  const env = { ...process.env, FCM_BASE: g.url, HEALTH_URL: `http://127.0.0.1:${web.address().port}/healthz`, SERVICE_ACCOUNT: path.join(dir, 'k.json'), STATE_FILE: path.join(dir, 's.json'), SKIP_ONLINE_CHECK: '1' };
  const run = () => new Promise((ok, bad) => execFile(process.execPath, [path.join(__dirname, '../external-monitor/healthz-watch.js')], { env }, (e, out) => e ? bad(e) : ok(out)));
  await run(); answer = [503, 'TAQAT_STREAM_DOWN: no frames']; for (let i = 0; i < 4; i++) await run(); assert.equal(g.sent.length, 0);
  answer = [502, '']; await run(); await run(); assert.equal(g.sent.length, 0); await run(); await run(); assert.equal(g.sent.length, 1); assert.equal(g.sent[0].topic, 'taqat_server'); assert.equal(g.sent[0].data.phase, 'up');
  answer = [200, 'TAQAT_STREAM_OK']; await run(); await run(); assert.deepEqual(g.sent.map(m => m.data.phase), ['up', 'down']);
});

test('external monitor with WATCH_STREAM: down, flapping, a worse problem, stopped by hand, server off', async t => {
  const g = await fakeGoogle(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-')); t.after(() => g.close());
  let body = 'TAQAT_STREAM_OK'; const web = http.createServer((q, r) => { r.writeHead(body === 'TAQAT_STREAM_OK' ? 200 : 503); r.end(body); }); await new Promise(r => web.listen(0, '127.0.0.1', r)); t.after(() => web.close());
  fs.writeFileSync(path.join(dir, 'k.json'), JSON.stringify(g.serviceAccount));
  const env = { ...process.env, FCM_BASE: g.url, HEALTH_URL: `http://127.0.0.1:${web.address().port}/healthz`, SERVICE_ACCOUNT: path.join(dir, 'k.json'), STATE_FILE: path.join(dir, 's.json'), SKIP_ONLINE_CHECK: '1', WATCH_STREAM: '1' };
  const run = (...args) => new Promise((ok, bad) => execFile(process.execPath, [path.join(__dirname, '../external-monitor/healthz-watch.js'), ...args], { env }, (e, out) => e ? bad(e) : ok(out)));
  const see = async (b, n) => { body = b; for (let i = 0; i < n; i++) await run(); return g.sent.splice(0).map(m => `${m.topic}:${m.data.kind}:${m.data.phase}`); };
  const OK = 'TAQAT_STREAM_OK', DOWN = 'TAQAT_STREAM_DOWN: ';
  assert.deepEqual(await see(OK, 2), []);
  assert.deepEqual(await see(DOWN + 'no frames', 1), []);                                   // one bad minute is not an alert
  assert.deepEqual(await see(OK, 1), []);
  assert.deepEqual(await see(DOWN + 'encoder not running', 4), ['taqat_watch:stream:up']);  // once
  assert.deepEqual(await see(OK, 1), []);                                                   // crash loop: not back yet
  assert.deepEqual(await see(DOWN + 'no frames', 3), []);
  assert.deepEqual(await see(OK, 4), ['taqat_watch:stream:down']);
  assert.deepEqual(await see(DOWN + 'low fps 12', 3), ['taqat_watch:quality:up']);
  assert.deepEqual(await see(DOWN + 'no frames', 3), ['taqat_watch:stream:up']);            // it got worse
  assert.deepEqual(await see(OK, 3), ['taqat_watch:stream:down']);
  assert.deepEqual(await see(DOWN + 'stopped from dashboard', 3), ['taqat_watch:stopped:up']);
  assert.deepEqual(await see('<html>502', 4), ['taqat_server:server:up']);
  assert.deepEqual(await see(DOWN + 'no frames', 3), ['taqat_server:server:down', 'taqat_watch:stream:up']);
  assert.deepEqual(await see(OK, 3), ['taqat_watch:stream:down']);
  g.sent.length = 0; assert.match(await run('--test'), /sent/); assert.equal(g.sent[0].topic, 'taqat_watch');
});
