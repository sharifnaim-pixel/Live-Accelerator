// One-click setup of a streaming device (Windows). The dashboard downloads device-setup.cmd filled in for this
// server and a one-time code; run on the device, it makes the SSH key there, sends only the PUBLIC key back with
// the code (POST /api/devices/enroll, no login), and writes the camera tunnel. See devices.js for what a key may do.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const TTL = 30 * 60000, MAX_OPEN = 20;
const codes = new Map();   // code -> expiry time; in memory: a restart only voids codes nobody used yet
const prune = () => { const now = Date.now(); for (const [c, t] of codes) if (t < now) codes.delete(c); };

function newCode() {
  prune();
  if (codes.size >= MAX_OPEN) codes.delete(codes.keys().next().value);   // the oldest goes first
  const c = crypto.randomBytes(24).toString('base64url');
  codes.set(c, Date.now() + TTL);
  return c;
}
const valid = c => { prune(); return typeof c === 'string' && codes.has(c); };
const use = c => codes.delete(c);

// the host the device's SSH goes to: TUNNEL_HOST, else the host the dashboard was opened on
const HOST_RX = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
function host(req) {
  const h = (process.env.TUNNEL_HOST || String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]).trim().replace(/:\d+$/, '');
  return HOST_RX.test(h) ? h.toLowerCase() : '';
}
function origin(req, h) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'http' ? 'http' : 'https';
  const fwd = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return proto + '://' + (/^[a-z0-9.-]+(:\d+)?$/i.test(fwd) ? fwd : h);
}

// streaming-pc/obs from the repo: copied next to this file in the image (Dockerfile), read from the repo when run from it
const OBS = [path.join(__dirname, 'obs'), path.join(__dirname, '..', '..', 'streaming-pc', 'obs')].find(d => fs.existsSync(path.join(d, 'scenes'))) || path.join(__dirname, 'obs');
const USER_RX = /^[a-z_][a-z0-9_-]{0,31}$/;
// the filled-in file, or null when the host is unknown; CRLF line endings, which cmd needs
function build(req) {
  const h = host(req);
  if (!h) return null;
  const user = USER_RX.test(process.env.TUNNEL_USER || '') ? process.env.TUNNEL_USER : 'stream';
  const b64 = p => fs.readFileSync(path.join(OBS, p)).toString('base64');
  const fill = { __ORIGIN__: origin(req, h), __HOST__: h, __USER__: user, __TOKEN__: newCode(),
    __OBS_BASIC__: b64('profile-TAQAT_Camera/basic.ini'), __OBS_SERVICE__: b64('profile-TAQAT_Camera/service.json'),
    __OBS_ENCODER__: b64('profile-TAQAT_Camera/streamEncoder.json'), __OBS_SCENES__: b64('scenes/TAQAT_Camera.json') };
  const text = fs.readFileSync(path.join(__dirname, 'device-setup.cmd'), 'utf8').replace(/__(ORIGIN|HOST|USER|TOKEN|OBS_[A-Z]+)__/g, m => fill[m]);
  return text.replace(/\r?\n/g, '\r\n');
}

module.exports = { build, valid, use, TTL };
