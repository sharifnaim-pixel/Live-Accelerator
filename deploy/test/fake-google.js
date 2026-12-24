// A stand-in for Google's login and FCM, for the tests only. It checks the signature like the real one.
const http = require('http'), crypto = require('crypto');
module.exports = async function fakeGoogle() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const g = { sent: [], logins: 0, badJwt: 0, answer: {} };     // answer[token] = [status, body] for a chosen phone
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c).on('end', () => {
      const out = (s, j) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (req.url === '/token') {
        const [h, p, s] = String(new URLSearchParams(b).get('assertion')).split('.');
        const claims = JSON.parse(Buffer.from(p, 'base64url'));
        const ok = crypto.verify('RSA-SHA256', Buffer.from(h + '.' + p), publicKey, Buffer.from(s, 'base64url')) && claims.scope.endsWith('/firebase.messaging') && claims.aud === g.url + '/token' && claims.exp > Date.now() / 1000;
        if (!ok) { g.badJwt++; return out(400, { error: 'invalid_grant' }); }
        g.logins++; return out(200, { access_token: 'good', expires_in: 3600 });
      }
      if (req.headers.authorization !== 'Bearer good') return out(401, { error: { status: 'UNAUTHENTICATED' } });
      const m = JSON.parse(b).message, a = g.answer[m.token];
      if (a) { const r = typeof a === 'function' ? a() : a; if (r) return out(...r); }
      g.sent.push({ url: req.url, ...m }); out(200, { name: 'projects/x/messages/1' });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  g.url = 'http://127.0.0.1:' + server.address().port;
  g.serviceAccount = { type: 'service_account', project_id: 'taqat-test', private_key_id: 'k1', client_email: 'push@taqat-test.iam', token_uri: g.url + '/token', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  g.googleServices = { project_info: { project_number: '123456789012', project_id: 'taqat-test' }, client: [{ client_info: { mobilesdk_app_id: '1:123456789012:android:abc', android_client_info: { package_name: 'com.taqat.monitor' } }, api_key: [{ current_key: 'FAKE-CLIENT-KEY' }] }] };
  g.close = () => { server.closeAllConnections(); server.close(); };
  return g;
};
