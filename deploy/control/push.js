// Push notifications to the owners' app through Firebase Cloud Messaging (HTTP v1), without any npm package.
//
// Files in data/ (a person puts the first two there, see docs/MONITOR.md; never in git):
//   firebase-service-account.json   the private key that may send. Read here, never logged, never returned.
//   google-services.json            the Android app's public identifiers. The app gets them after login, so the
//   GoogleService-Info.plist        same APK works with any Firebase project (the .plist is the iOS one, optional).
//   push_devices.json               the registered phones (written here)
// Both are re-read when they change: no restart needed after copying them.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const FCM = process.env.FCM_BASE || 'https://fcm.googleapis.com';   // another address only in the local tests
const MAX = 30;
const TOPIC = 'taqat_server';        // the outside monitor sends here when this whole server is off
const RETRY = [2, 10, 30, 120, 300]; // seconds
const GROUPS = ['stream', 'stopped', 'camera', 'quality', 'restarts', 'recovered'];

let dir = '/app/data', log = () => {}, devices = [], access = null;
const f = n => path.join(dir, n);
const writeJson = (file, v) => { const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1), { mode: 0o600 }); fs.renameSync(t, file); };
const save = () => { try { writeJson(f('push_devices.json'), devices); } catch (e) { log('push: cannot save devices', e.message); throw e; } };

// a file parsed once per change
const cached = new Map();
function read(name, parse) {
  let m = 0; try { m = fs.statSync(f(name)).mtimeMs; } catch { cached.delete(name); return { missing: true }; }
  const hit = cached.get(name);
  if (hit && hit.m === m) return hit.v;
  let v; try { v = { ok: parse(fs.readFileSync(f(name), 'utf8')) }; } catch { v = { bad: true }; }   // the error text could quote the file
  cached.set(name, { m, v });
  return v;
}
function parseAccount(s) {
  const j = JSON.parse(s);
  if (j.type !== 'service_account' || !j.project_id || !j.client_email) throw 0;
  return { project: j.project_id, email: j.client_email, key: crypto.createPrivateKey(j.private_key), tokenUri: j.token_uri || 'https://oauth2.googleapis.com/token', kid: j.private_key_id };
}
const account = () => read('firebase-service-account.json', parseAccount);
const PACKAGE = 'com.taqat.monitor';
const androidClient = () => read('google-services.json', s => {
  const j = JSON.parse(s), c = (j.client || []).find(x => x.client_info.android_client_info && x.client_info.android_client_info.package_name === PACKAGE);
  if (!c) throw 0;
  return { apiKey: c.api_key[0].current_key, appId: c.client_info.mobilesdk_app_id, messagingSenderId: j.project_info.project_number, projectId: j.project_info.project_id };
});
const iosClient = () => read('GoogleService-Info.plist', s => {
  const v = k => { const m = new RegExp(`<key>${k}</key>\\s*<string>([^<]+)</string>`).exec(s); if (!m) throw 0; return m[1]; };
  return { apiKey: v('API_KEY'), appId: v('GOOGLE_APP_ID'), messagingSenderId: v('GCM_SENDER_ID'), projectId: v('PROJECT_ID'), iosBundleId: v('BUNDLE_ID') };
});

// why push does not work yet, in words the app can show; null = ready
function problem() {
  const a = account(), c = androidClient(), i = iosClient();
  if (a.missing) return 'ملف firebase-service-account.json غير موجود على السيرفر';
  if (a.bad) return 'ملف firebase-service-account.json غير صالح';
  if (!c.ok && !i.ok) return c.bad ? `ملف google-services.json غير صالح أو ليس للتطبيق ${PACKAGE}` : 'ملف google-services.json غير موجود على السيرفر';
  for (const x of [c, i]) if (x.ok && x.ok.projectId !== a.ok.project) return 'ملفات Firebase على السيرفر من مشروعين مختلفين';
  return null;
}

// ---- OAuth: a signed JWT for a one-hour access token ----
let login = null;   // many phones at once share one login
const bearer = a => login || (login = getToken(a).finally(() => { login = null; }));
async function getToken(a) {
  if (access && access.email === a.email && access.kid === a.kid && access.exp > Date.now() + 60000) return access.token;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT', kid: a.kid }) + '.' + b64({ iss: a.email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: a.tokenUri, iat: now, exp: now + 3600 });
  const jwt = head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), a.key).toString('base64url');
  const r = await fetch(a.tokenUri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) { const e = new Error('google login ' + r.status + ' ' + (j.error || '')); e.fatal = r.status === 400 || r.status === 401; throw e; }
  access = { email: a.email, kid: a.kid, token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return access.token;
}

// The phone shows this by itself, also when the app is closed: a "notification" message, high priority.
// tag: the "back again" message replaces its alert in the tray instead of piling up.
function message(target, n) {
  const critical = n.level === 'critical';
  return { message: { ...target,
    notification: { title: n.title, body: n.body },
    data: { kind: String(n.kind || ''), phase: String(n.phase || ''), level: String(n.level || 'info'), t: String(Date.now()) },
    android: { priority: 'HIGH', ttl: '86400s', notification: { channel_id: critical ? 'taqat_critical' : n.level === 'info' ? 'taqat_info' : 'taqat_warning', tag: 'taqat_' + (n.kind || 'x'), icon: 'ic_stat_taqat', color: '#F5B800', default_sound: true } },
    apns: { headers: { 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400), 'apns-collapse-id': 'taqat_' + (n.kind || 'x') },
      payload: { aps: { sound: 'default', 'interruption-level': critical ? 'time-sensitive' : 'active' } } }
  } };
}

// one send. → { ok } | { gone } (this phone uninstalled or belongs to another project) | { retry } | { error }
async function post(target, n, a = account()) {
  if (!a.ok) return { error: problem() };
  let r, j;
  try {
    const token = await bearer(a.ok);
    r = await fetch(`${FCM}/v1/projects/${encodeURIComponent(a.ok.project)}/messages:send`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(message(target, n)), signal: AbortSignal.timeout(10000) });
    j = await r.json().catch(() => ({}));
  } catch (e) { return e.fatal ? { error: 'رفضت Google مفتاح الخدمة: ' + e.message } : { retry: true, error: e.message }; }
  if (r.ok) return { ok: true };
  const err = j.error || {}, d = (err.details || []), code = (d.find(x => x.errorCode) || {}).errorCode || err.status || '';
  const badToken = d.some(x => (x.fieldViolations || []).some(v => v.field === 'message.token'));
  if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH' || badToken) return { gone: true, error: code || 'INVALID_ARGUMENT' };
  if (r.status === 401) { access = null; return { retry: true, error: '401' }; }
  return { retry: r.status === 429 || r.status >= 500, error: `FCM ${r.status} ${code}` };
}
function drop(token, why) {
  const d = devices.find(x => x.token === token); if (!d) return;
  devices = devices.filter(x => x !== d); try { save(); } catch {}
  log('push: removed phone', d.name, why);
}
async function deliver(token, n, attempt = 0) {
  const r = await post({ token }, n);
  if (r.ok) { const d = devices.find(x => x.token === token); if (d) { d.lastSent = new Date().toISOString(); d.lastError = null; } return r; }
  if (r.gone) { drop(token, r.error); return r; }
  const d = devices.find(x => x.token === token); if (d) d.lastError = r.error;
  if (r.retry && attempt < RETRY.length) setTimeout(() => { if (devices.some(x => x.token === token)) deliver(token, n, attempt + 1).catch(() => {}); }, RETRY[attempt] * 1000).unref();
  else log('push: not delivered', n.kind, r.error);
  return r;
}

const cleanPrefs = (p, base) => Object.fromEntries(GROUPS.map(g => [g, p && typeof p[g] === 'boolean' ? p[g] : base ? base[g] !== false : true]));
const view = d => ({ id: d.id, name: d.name, platform: d.platform, added: d.added, lastSent: d.lastSent || null, lastError: d.lastError || null, prefs: d.prefs });
class PushError extends Error {}

module.exports = {
  PushError, GROUPS, TOPIC, PACKAGE, problem,
  init(dataDir, logger) {
    if (dataDir) dir = dataDir; if (logger) log = logger;
    try { devices = JSON.parse(fs.readFileSync(f('push_devices.json'), 'utf8')).filter(d => d && d.id && d.token); } catch { devices = []; }
    for (const d of devices) d.prefs = cleanPrefs(d.prefs);
  },
  // for the app: is push ready, and the public identifiers it needs to get a token
  info() { const why = problem(); return { ready: !why, problem: why, topic: TOPIC, client: why ? null : { android: androidClient().ok || null, ios: iosClient().ok || null }, groups: GROUPS, devices: devices.map(view), max: MAX }; },
  register({ token, name, platform, prefs, replaces }) {
    token = String(token || '').trim();
    if (!/^[\w:.\-]{20,4096}$/.test(token)) throw new PushError('رمز الجهاز غير صالح');
    // Firebase gave the phone a new token: same phone, not a second one
    let d = devices.find(x => x.token === token) || (replaces && devices.find(x => x.id === replaces));
    if (!d) {
      if (devices.length >= MAX) throw new PushError(`الحد الأقصى ${MAX} جهازاً. احذف جهازاً قديماً أولاً`);
      d = { id: crypto.randomBytes(6).toString('base64url'), added: new Date().toISOString() }; devices.push(d);
    }
    d.token = token; d.platform = platform === 'ios' ? 'ios' : 'android';
    d.name = String(name || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim().slice(0, 40) || d.name || 'جهاز';
    d.prefs = cleanPrefs(prefs, d.prefs); d.lastError = null;
    save();
    return view(d);
  },
  // by id (from the list in the app) or by the phone's own token (on sign-out)
  remove({ id, token }) {
    const d = devices.find(x => id ? x.id === id : token && x.token === token); if (!d) return null;
    devices = devices.filter(x => x !== d); save(); return view(d);
  },
  // every phone whose owner wants ALL the given groups (a camera recovery needs "camera" and "recovered")
  async notify(n) {
    const to = devices.filter(d => (n.groups || []).every(g => d.prefs[g] !== false));
    if (!to.length) return { sent: 0, to: 0 };
    if (problem()) { log('push: not sent,', problem()); return { sent: 0, to: to.length }; }
    const r = await Promise.all(to.map(d => deliver(d.token, n)));
    return { sent: r.filter(x => x.ok).length, to: to.length };
  },
  async test(id) {
    const d = devices.find(x => x.id === id); if (!d) throw new PushError('الجهاز غير مسجّل');
    if (problem()) throw new PushError(problem());
    const r = await post({ token: d.token }, { kind: 'test', phase: 'test', level: 'info', title: '🔔 إشعار تجريبي', body: 'الإشعارات تصل إلى هذا الجهاز، حتى والتطبيق مغلق.' });
    if (r.gone) drop(d.token, r.error);
    if (!r.ok) throw new PushError(r.gone ? 'هذا الجهاز لم يعد مسجّلاً في Firebase. أعد تفعيل الإشعارات' : 'لم يُرسل: ' + r.error);
    d.lastSent = new Date().toISOString(); d.lastError = null;
    return { ok: true };
  },
  // for the monitor on another machine (deploy/external-monitor): no list of phones there, so it sends to the topic
  sendAs(file, n, topic = TOPIC) {
    let a; try { a = parseAccount(fs.readFileSync(file, 'utf8')); } catch { return Promise.resolve({ error: 'service account file missing or not valid' }); }
    return post({ topic }, n, { ok: a });
  }
};
