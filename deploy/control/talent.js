// A member's photo (and English name) from their Bright Gaza talent page, so the dashboard can fill them
// in when the profile link is set. Only brightgaza.com talent pages are read, and only an image hosted by
// Bright Gaza is returned.
const TALENT = /^https?:\/\/(?:www\.)?brightgaza\.com\/(?:(?:ar|en)\/)?talents\/(\d{1,9})\/?(?:[?#].*)?$/i;
const IMG_HOST = /^https:\/\/(?:bright-gaza-eu\.s3\.eu-central-1\.amazonaws\.com|(?:www\.)?brightgaza\.com)\//;
const cache = new Map();   // id → { t, v }: a page is read at most once every 10 minutes

const talentId = url => { const m = TALENT.exec(String(url || '').trim()); return m ? m[1] : null; };

// the page carries the talent as JSON inside the page script: {"id":2733,"name":"…","image":"https://…"}
function extract(html, id) {
  const s = html.replace(/\\"/g, '"').replace(/\\u0026/g, '&');
  const m = new RegExp(`"id":${id},"name":"((?:[^"\\\\]|\\\\.)*)","image":(?:"(https://[^"]+)"|null)`).exec(s);
  // a talent without a photo gets a generic logo from another host: that is "no photo" (img ''), not an error
  if (m) return { img: m[2] && IMG_HOST.test(m[2]) ? m[2] : '', en: m[1].replace(/\\(.)/g, '$1').trim() };
  // older layout: the first freelancer photo on the page is the talent's own
  const f = /https:\/\/bright-gaza-eu\.s3\.eu-central-1\.amazonaws\.com\/uploads\/freelancers\/\d+\/[\w.-]+\.(?:webp|jpe?g|png)/.exec(s);
  return f ? { img: f[0], en: '' } : null;
}

async function lookup(url, fresh) {
  const id = talentId(url);
  if (!id) return { status: 400, body: { error: 'ليس رابط موهبة من Bright Gaza (brightgaza.com/talents/…)' } };
  const hit = cache.get(id);
  if (hit && !fresh && Date.now() - hit.t < 10 * 60000) return hit.v;
  let v;
  try {
    const r = await fetch(`https://brightgaza.com/en/talents/${id}`, { headers: { 'User-Agent': 'TAQAT-dashboard/1.0', 'Accept': 'text/html' }, signal: AbortSignal.timeout(12000) });
    if (r.status === 404) v = { status: 404, body: { error: 'لا توجد موهبة بهذا الرابط على Bright Gaza' } };
    else if (!r.ok) v = { status: 502, body: { error: 'Bright Gaza لم يرد (' + r.status + ')' } };
    else {
      const html = (await r.text()).slice(0, 4e6), got = extract(html, id);
      v = got && (got.img || got.en) ? { status: 200, body: { id: +id, ...got } } : { status: 404, body: { error: 'لم أجد صورة في صفحة الموهبة' } };
    }
  } catch { v = { status: 504, body: { error: 'تعذّر الوصول إلى Bright Gaza الآن' } }; }
  if (v.status === 200 || v.status === 404) cache.set(id, { t: Date.now(), v });
  return v;
}

module.exports = { lookup, talentId, extract };
