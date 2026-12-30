// S3 storage for the media library (videos and pictures of the break playlist).
// The browser uploads straight to the bucket with a short-lived signed address, so the stream server never carries
// the file; the screen plays it from the bucket through a redirect (see /media/ in control.js).
// No AWS SDK: AWS Signature V4 is a few lines with crypto. Keys and the secret live in deploy/data (stream.json) only.
const crypto = require('crypto');

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const sha = d => crypto.createHash('sha256').update(d).digest('hex');
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encKey = k => String(k).split('/').map(enc).join('/');
const hostOf = c => c.host || `${c.bucket}.s3.${c.region}.amazonaws.com`;
const stamp = d => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const signingKey = (c, date) => hmac(hmac(hmac(hmac('AWS4' + c.secret, date), c.region), 's3'), 'aws4_request');
const canonQuery = q => Object.keys(q).sort().map(k => enc(k) + '=' + enc(q[k])).join('&');

class S3Error extends Error {}

// Signed address for one object. method GET (play) or PUT (upload). `now` is rounded to the hour by the caller
// when the same address should be reused (the browser can then keep the file in its cache).
function presign(c, method, key, { expires = 3600, now = new Date(), query = {} } = {}) {
  const amz = stamp(now), date = amz.slice(0, 8), scope = `${date}/${c.region}/s3/aws4_request`, h = hostOf(c);
  const q = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${c.accessKey}/${scope}`, 'X-Amz-Date': amz,
    'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': 'host', ...query };
  const cq = canonQuery(q);
  const canon = `${method}\n/${encKey(key)}\n${cq}\nhost:${h}\n\nhost\nUNSIGNED-PAYLOAD`;
  const sts = `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha(canon)}`;
  const sig = hmac(signingKey(c, date), sts).toString('hex');
  return `https://${h}/${encKey(key)}?${cq}&X-Amz-Signature=${sig}`;
}

// A request signed with headers (list, delete). Returns { status, text }.
async function call(c, method, key, query = {}) {
  const now = new Date(), amz = stamp(now), date = amz.slice(0, 8), scope = `${date}/${c.region}/s3/aws4_request`, h = hostOf(c);
  const body = sha(''), cq = canonQuery(query);
  const canon = `${method}\n/${encKey(key)}\n${cq}\nhost:${h}\nx-amz-content-sha256:${body}\nx-amz-date:${amz}\n\nhost;x-amz-content-sha256;x-amz-date\n${body}`;
  const sig = hmac(signingKey(c, date), `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha(canon)}`).toString('hex');
  const r = await fetch(`https://${h}/${encKey(key)}${cq ? '?' + cq : ''}`, {
    method, signal: AbortSignal.timeout(15000),
    headers: { 'x-amz-date': amz, 'x-amz-content-sha256': body,
      Authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKey}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${sig}` }
  });
  return { status: r.status, text: await r.text() };
}

const MSG = {
  InvalidAccessKeyId: 'مفتاح الوصول (Access key) غير صحيح',
  SignatureDoesNotMatch: 'السر (Secret) غير صحيح',
  NoSuchBucket: 'اسم الـ bucket غير موجود',
  AccessDenied: 'هذا المستخدم لا يملك صلاحية على الـ bucket (راجع سياسة IAM في الأسفل)',
  AuthorizationHeaderMalformed: 'المنطقة (Region) غير صحيحة لهذا الـ bucket',
  PermanentRedirect: 'المنطقة (Region) غير صحيحة لهذا الـ bucket',
  IllegalLocationConstraintException: 'المنطقة (Region) غير صحيحة لهذا الـ bucket'
};
const fromXml = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function fail(r) {
  const code = (/<Code>([^<]+)<\/Code>/.exec(r.text) || [])[1];
  throw new S3Error(MSG[code] || `رفض S3 الطلب (${code || r.status})`);
}

// the files under the prefix: [{ name, size }]
async function list(c) {
  const out = []; let token = '';
  do {
    const q = { 'list-type': '2', prefix: c.prefix };
    if (token) q['continuation-token'] = token;
    const r = await call(c, 'GET', '', q);
    if (r.status !== 200) fail(r);
    for (const m of r.text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = fromXml((/<Key>([^<]*)<\/Key>/.exec(m[1]) || [])[1] || ''), size = Number((/<Size>(\d+)<\/Size>/.exec(m[1]) || [])[1] || 0);
      const name = key.slice(c.prefix.length);
      if (name && !name.includes('/')) out.push({ name, size });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(r.text) ? fromXml((/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(r.text) || [])[1] || '') : '';
  } while (token);
  return out;
}
// proves the bucket, region and keys work before they are saved
async function check(c) {
  const r = await call(c, 'GET', '', { 'list-type': '2', prefix: c.prefix, 'max-keys': '1' });
  if (r.status !== 200) fail(r);
}
async function remove(c, name) {
  const r = await call(c, 'DELETE', c.prefix + name);
  if (r.status !== 204 && r.status !== 200) fail(r);
}

module.exports = { presign, list, check, remove, S3Error };
