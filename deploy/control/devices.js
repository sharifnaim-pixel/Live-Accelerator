// Streaming devices: the SSH public keys that may open the camera tunnel (hall PC → server).
// The dashboard adds and removes them; this module keeps a list and writes the authorized_keys file
// that the server's sshd reads for the tunnel user (see docs/DEPLOY.md, "أجهزة البث").
// Public keys only: a private key is refused before anything is stored, and the key text is never logged.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const MAX = 10;
// every line gets this fixed prefix: the key can only forward to the camera port, with no shell and no other ports
const PREFIX = 'restrict,port-forwarding,permitopen="127.0.0.1:1935",command="/bin/false"';
const TYPES = ['ssh-ed25519', 'ssh-rsa'];
const RSA_MIN = 3072;

let dir = '/app/data';
const FILE = () => path.join(dir, 'stream_authorized_keys');   // what sshd reads
const LIST = () => path.join(dir, 'stream_devices.json');      // names and dates for the dashboard
const SEEN = () => path.join(dir, 'stream_devices_seen');      // optional, written by the server side: "SHA256:… <ISO time>" per line

class KeyError extends Error {}
const PRIVATE_MSG = 'هذا هو المفتاح الخاص. الصق محتوى ملف ‎.pub‎ (المفتاح العام).';

// "-----BEGIN OPENSSH PRIVATE KEY-----", "-----BEGIN RSA PRIVATE KEY-----", PuTTY .ppk files…
const looksPrivate = s => /-----BEGIN|PRIVATE KEY|PuTTY-User-Key-File/i.test(s);

// reads an SSH wire-format string (uint32 length + bytes) at offset o
function sshString(buf, o) {
  if (o + 4 > buf.length) throw new KeyError('المفتاح ناقص أو تالف');
  const n = buf.readUInt32BE(o);
  if (o + 4 + n > buf.length) throw new KeyError('المفتاح ناقص أو تالف');
  return [buf.subarray(o + 4, o + 4 + n), o + 4 + n];
}

// checks one pasted public key; returns { type, blob (base64), bits, fingerprint }
function parseKey(text) {
  const s = String(text || '').trim();
  if (!s) throw new KeyError('الصق المفتاح العام');
  if (looksPrivate(s)) throw new KeyError(PRIVATE_MSG);
  if (/^---- BEGIN SSH2 PUBLIC KEY/i.test(s)) throw new KeyError('هذه صيغة PuTTY. صدّر المفتاح بصيغة OpenSSH (سطر يبدأ بـ ssh-ed25519) أو أنشئه بأمر ssh-keygen.');
  if (s.length > 16384) throw new KeyError('النص أطول من مفتاح عام');
  if (/[\r\n]/.test(s)) throw new KeyError('المفتاح سطر واحد فقط. الصق مفتاحاً واحداً من ملف ‎.pub‎');
  // options pasted before the key type (from someone's authorized_keys) are dropped: the server adds its own
  const words = s.split(/\s+/);
  const at = words.findIndex((w, i) => TYPES.includes(w) && /^[A-Za-z0-9+/]+={0,3}$/.test(words[i + 1] || ''));
  if (at < 0) throw new KeyError('المفتاح يجب أن يبدأ بـ ssh-ed25519 أو ssh-rsa');
  const type = words[at], b64 = words[at + 1], blob = Buffer.from(b64, 'base64');
  if (blob.toString('base64').replace(/=+$/, '') !== b64.replace(/=+$/, '')) throw new KeyError('المفتاح تالف (ترميز غير صحيح)');
  let [t, o] = sshString(blob, 0);
  if (t.toString() !== type) throw new KeyError('نوع المفتاح لا يطابق محتواه');
  let bits;
  if (type === 'ssh-ed25519') {
    const [pk, end] = sshString(blob, o);
    if (pk.length !== 32 || end !== blob.length) throw new KeyError('مفتاح ed25519 تالف');
    bits = 256;
  } else {
    let e, n; [e, o] = sshString(blob, o); [n, o] = sshString(blob, o);
    if (!e.length || !n.length || o !== blob.length) throw new KeyError('مفتاح RSA تالف');
    let i = 0; while (i < n.length && n[i] === 0) i++;          // mpint: leading zero byte keeps it positive
    bits = (n.length - i) * 8 - (i < n.length ? Math.clz32(n[i]) - 24 : 8);
    if (bits < RSA_MIN) throw new KeyError(`مفتاح RSA قصير (${bits} بت). المطلوب ${RSA_MIN} بت على الأقل، والأفضل ed25519`);
  }
  const fingerprint = 'SHA256:' + crypto.createHash('sha256').update(blob).digest('base64').replace(/=+$/, '');
  return { type, blob: blob.toString('base64'), bits, fingerprint };
}

// a device name ends up as the key's comment in authorized_keys: one line, no control characters
function cleanName(name) {
  const n = String(name || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!n) throw new KeyError('اكتب اسماً للجهاز، مثل: جهاز القاعة');
  return n;
}

let devices = [];
function load() {
  try { devices = JSON.parse(fs.readFileSync(LIST(), 'utf8')).filter(d => d && d.id && d.blob && TYPES.includes(d.type)); }
  catch { devices = []; }
}
// write-then-rename, so sshd never reads a half-written file
function writeAtomic(file, text, mode) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, { mode });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, file);
}
const line = d => `${PREFIX} ${d.type} ${d.blob} ${d.name}`;
function save() {
  writeAtomic(LIST(), JSON.stringify(devices, null, 1), 0o600);
  writeAtomic(FILE(), devices.map(line).join('\n') + (devices.length ? '\n' : ''), 0o644);
}

function lastSeen() {
  const m = new Map();
  try {
    for (const l of fs.readFileSync(SEEN(), 'utf8').split('\n')) {
      const [fp, t] = l.trim().split(/\s+/);
      if (fp && t && !isNaN(Date.parse(t))) m.set(fp, new Date(t).toISOString());
    }
  } catch {}
  return m;
}

const view = (d, seen) => ({ id: d.id, name: d.name, type: d.type, bits: d.bits, fingerprint: d.fingerprint, added: d.added, lastSeen: seen.get(d.fingerprint) || null });

module.exports = {
  KeyError, MAX, PREFIX, parseKey, cleanName, line,
  // where the files live (tests point it at a temporary folder); also (re)writes the keys file at start-up
  init(dataDir) { if (dataDir) dir = dataDir; load(); try { save(); } catch (e) { console.error('stream devices: cannot write', FILE(), e.message); } },
  list() { const seen = lastSeen(); return devices.map(d => view(d, seen)); },
  add({ name, key }) {
    const k = parseKey(key), n = cleanName(name);
    const same = devices.find(d => d.blob === k.blob);
    if (same) throw new KeyError('هذا المفتاح مضاف من قبل باسم: ' + same.name);
    if (devices.length >= MAX) throw new KeyError(`الحد الأقصى ${MAX} أجهزة. احذف جهازاً قديماً أولاً`);
    const d = { id: crypto.randomBytes(6).toString('base64url'), name: n, type: k.type, bits: k.bits, blob: k.blob, fingerprint: k.fingerprint, added: new Date().toISOString() };
    devices.push(d); save();
    return view(d, lastSeen());
  },
  remove(id) {
    const d = devices.find(x => x.id === id);
    if (!d) return null;
    devices = devices.filter(x => x !== d); save();
    return { id: d.id, name: d.name, fingerprint: d.fingerprint };
  },
  file: FILE
};
