// Dashboard login: one admin account (scrypt hash) + cookie sessions, both kept in the data volume.
// Replaces the old Caddy basic_auth popup, so the login page can be our own.
//
// Set or change the password on the server (the person types it, it is never written in a command):
//   bash deploy/caddy/set-password.sh
// which runs:  node /app/control/auth.js set   (reads "user\npassword" on stdin)
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DATA = process.env.TAQAT_DATA || '/app/data';
const AUTH = path.join(DATA, 'auth.json'), SESS = path.join(DATA, 'sessions.json');
const COOKIE = 'taqat_sid';
const DAY = 864e5, SHORT = 12 * 36e5, LONG = 30 * DAY;
const MIN_LEN = 10;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); fs.renameSync(t, f); };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) => crypto.scryptSync(String(pw).normalize('NFC'), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');

let account = readJson(AUTH, null);
let sessions = readJson(SESS, {});
// set-password.sh writes auth.json from another process (docker exec): pick the change up on the next request.
// A new password there also emptied sessions.json, so reload that too (everyone signs in again).
let authMtime = 0; try { authMtime = fs.statSync(AUTH).mtimeMs; } catch {}
function sync() {
  let m = 0; try { m = fs.statSync(AUTH).mtimeMs; } catch {}
  if (m === authMtime) return;
  authMtime = m;
  const a = readJson(AUTH, null);
  if (!a || !account || a.updated !== account.updated) sessions = readJson(SESS, {});
  account = a;
}
const saveSessions = () => { try { writeJson(SESS, sessions); } catch {} };
// drop expired sessions now and then
setInterval(() => { const n = Date.now(); let ch = false; for (const k in sessions) if (sessions[k].exp < n) { delete sessions[k]; ch = true; } if (ch) saveSessions(); }, 36e5).unref();

function setPassword(user, pw) {
  user = String(user || '').trim() || 'admin';
  if (String(pw || '').length < MIN_LEN) throw new Error(`كلمة السر ${MIN_LEN} أحرف على الأقل`);
  const salt = crypto.randomBytes(16).toString('hex');
  account = { user, salt, hash: scrypt(pw, salt), updated: Date.now(), lastLogin: account && account.lastLogin || null };
  writeJson(AUTH, account);
  sessions = {}; saveSessions();     // a new password signs everyone out
}
function checkPassword(user, pw) {
  if (!account) return false;
  const a = Buffer.from(scrypt(pw, account.salt), 'hex'), b = Buffer.from(account.hash, 'hex');
  const okUser = crypto.timingSafeEqual(Buffer.from(sha(String(user || '').trim().toLowerCase())), Buffer.from(sha(account.user.toLowerCase())));
  return crypto.timingSafeEqual(a, b) && okUser;
}

// ---- brute-force guard: per client IP, 8 wrong tries → locked 15 minutes ----
const tries = new Map();
const LIMIT = 8, WINDOW = 15 * 6e4;
const lockedFor = ip => { const t = tries.get(ip); return t && t.n >= LIMIT && Date.now() - t.first < WINDOW ? WINDOW - (Date.now() - t.first) : 0; };
function failed(ip) { const t = tries.get(ip); if (!t || Date.now() - t.first > WINDOW) tries.set(ip, { n: 1, first: Date.now() }); else t.n++; }

// Caddy is the only thing in front of us and sets X-Forwarded-For; its first hop is the browser.
const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().replace(/^::ffff:/, '');
// Not through Caddy: the screen's Chromium inside the container, or `curl localhost:15177` on the server
// (the port is published on the host's 127.0.0.1 only). Caddy always adds X-Forwarded-For.
const isInternal = req => !req.headers['x-forwarded-for'] && !req.headers['x-forwarded-host'] &&
  /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/.test(req.socket.remoteAddress || '');
const isHttps = req => req.headers['x-forwarded-proto'] === 'https';

function cookies(req) {
  const o = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return o;
}
function session(req) {
  sync();
  const tok = cookies(req)[COOKIE];
  if (!tok || !account) return null;
  const s = sessions[sha(tok)];
  if (!s || s.exp < Date.now()) return null;
  return s;
}
const cookieHeader = (req, val, maxAge) =>
  `${COOKIE}=${val}; Path=/; HttpOnly; SameSite=Strict${isHttps(req) ? '; Secure' : ''}${maxAge != null ? '; Max-Age=' + Math.floor(maxAge / 1000) : ''}`;

function login(req, { user, password, remember }) {
  sync();
  const ip = clientIp(req), wait = lockedFor(ip);
  if (wait) return { status: 429, body: { error: `محاولات كثيرة. حاول بعد ${Math.ceil(wait / 6e4)} دقيقة`, wait } };
  if (!account) return { status: 503, body: { error: 'لم تُضبط كلمة سر للوحة بعد. شغّل deploy/caddy/set-password.sh على السيرفر', setup: true } };
  if (!checkPassword(user, password)) {
    failed(ip);
    const left = LIMIT - (tries.get(ip) || { n: 0 }).n;
    return { status: 401, body: { error: left > 0 && left <= 3 ? `بيانات الدخول غير صحيحة. بقيت ${left} محاولات` : 'بيانات الدخول غير صحيحة' } };
  }
  tries.delete(ip);
  const tok = crypto.randomBytes(32).toString('base64url'), life = remember ? LONG : SHORT;
  const prev = { at: account.lastLogin, ip: account.lastIp };
  sessions[sha(tok)] = { user: account.user, created: Date.now(), exp: Date.now() + life, ip, ua: String(req.headers['user-agent'] || '').slice(0, 160) };
  saveSessions();
  account.lastLogin = Date.now(); account.lastIp = ip; writeJson(AUTH, account);
  return { status: 200, body: { ok: true, user: account.user, previous: prev }, cookie: cookieHeader(req, tok, life) };
}
function logout(req) {
  const tok = cookies(req)[COOKIE];
  if (tok) { delete sessions[sha(tok)]; saveSessions(); }
  return cookieHeader(req, '', 0);
}
function changePassword(req, { current, next }) {
  const s = session(req);
  if (!s) return { status: 401, body: { error: 'سجّل الدخول أولاً' } };
  if (!checkPassword(account.user, current)) { failed(clientIp(req)); return { status: 400, body: { error: 'كلمة السر الحالية غير صحيحة' } }; }
  try { setPassword(account.user, next); } catch (e) { return { status: 400, body: { error: e.message } }; }
  return login(req, { user: account.user, password: next, remember: true });
}
const info = req => {
  sync();
  const s = session(req);
  return { user: account && account.user, since: s && s.created, expires: s && s.exp, lastLogin: account && account.lastLogin,
    passwordUpdated: account && account.updated, sessions: Object.values(sessions).filter(x => x.exp > Date.now()).length };
};
function logoutOthers(req) {
  const tok = cookies(req)[COOKIE], keep = tok && sha(tok);
  for (const k in sessions) if (k !== keep) delete sessions[k];
  saveSessions();
}

// Routes reachable without a login. Everything else needs a session (or comes from inside the container).
const PUBLIC = [/^\/healthz$/, /^\/login$/, /^\/api\/login$/, /^\/(api\/)?join\/[\w-]{20,64}$/, /^\/api\/join\/[\w-]{20,64}\/share$/, /^\/assets\/[\w.-]+$/, /^\/ui\/login\.[a-z]+$/, /^\/ui\/fonts\//, /^\/favicon\.(ico|svg)$/];
function gate(req, res, p) {
  if (isInternal(req) || PUBLIC.some(r => r.test(p))) return true;
  if (session(req)) return true;
  if (p.startsWith('/api/') || req.method !== 'GET' || p === '/data') {
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'انتهت الجلسة، سجّل الدخول من جديد', login: true }));
  } else {
    const next = p === '/' ? '' : '?next=' + encodeURIComponent(p);
    res.writeHead(302, { Location: '/login' + next, 'Cache-Control': 'no-store' }); res.end();
  }
  return false;
}

module.exports = { isInternal, gate, login, logout, changePassword, info, logoutOthers, session, hasAccount: () => !!account, COOKIE };

// CLI: node auth.js set   (stdin: first line user, second line password)
if (require.main === module && process.argv[2] === 'set') {
  let input = '';
  process.stdin.on('data', c => input += c).on('end', () => {
    const [user, pw] = input.replace(/\r/g, '').split('\n');
    try { setPassword(user, pw); console.log('OK: password saved for ' + account.user + ' (all sessions signed out)'); }
    catch (e) { console.error('ERROR: ' + e.message); process.exit(1); }
  });
}
