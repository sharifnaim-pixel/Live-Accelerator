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
