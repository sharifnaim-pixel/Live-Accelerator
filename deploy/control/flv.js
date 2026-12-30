// Joins separately recorded FLV files into one endless FLV stream: timestamps keep counting up over every seam,
// whatever each file starts at. Only what our own ffmpeg writes (H.264 + AAC) has to be understood here.
const HEADER = Buffer.from([0x46, 0x4c, 0x56, 1, 5, 0, 0, 0, 9, 0, 0, 0, 0]);   // "FLV", audio + video
const AUDIO = 8, VIDEO = 9, SCRIPT = 18;

function* tags(buf) {
  let p = 13;
  while (p + 15 <= buf.length) {
    const size = buf.readUIntBE(p + 1, 3), end = p + 11 + size + 4;
    if (end > buf.length) return;                       // cut short (the recorder was killed): keep what is whole
    yield { type: buf[p], ts: ((buf[p + 7] << 24) | buf.readUIntBE(p + 4, 3)) >>> 0, tag: buf.subarray(p, end), body: buf.subarray(p + 11, end - 4) };
    p = end;
  }
}
const kindOf = t => {
  if (t.type === SCRIPT) return 'script';
  if (t.type !== AUDIO && t.type !== VIDEO || t.body.length < 2) return 'skip';
  if (t.type === VIDEO && (t.body[0] & 15) === 7) return ['config', 'data', 'skip'][t.body[1]] || 'skip';   // 2 = end of sequence
  if (t.type === AUDIO && t.body[0] >> 4 === 10) return t.body[1] ? 'data' : 'config';
  return 'data';
};

// the picture in one file: when its first frame is, and how long it lasts
function measure(buf) {
  const v = [...tags(buf)].filter(t => t.type === VIDEO && kindOf(t) === 'data');
  if (v.length < 2) return null;
  const first = v[0].ts, last = v[v.length - 1].ts;
  return { first, ms: Math.round((last - first) * v.length / (v.length - 1)) };
}

class Joiner {
  constructor() { this.started = false; this.end = 0; this.off = null; this.last = { [AUDIO]: -1, [VIDEO]: -1 }; this.config = {}; }
  // → { data: bytes to send, ms: how much picture they hold }
  add(buf) {
    const list = [...tags(buf)].map(t => ({ ...t, kind: kindOf(t) }));
    const v = list.filter(t => t.type === VIDEO && t.kind === 'data');
    const out = this.started ? [] : [HEADER];
    if (!v.length) return { data: Buffer.alloc(0), ms: 0 };
    const frame = v.length > 1 ? (v[v.length - 1].ts - v[0].ts) / (v.length - 1) : 33, ms = v[v.length - 1].ts - v[0].ts + frame;
    // The next file of the same recording already continues where this one ended: keep the offset, so sound has no
    // seam. Anything else (filler, after a cut) is moved to where the picture ended.
    if (this.off === null || Math.abs(v[0].ts + this.off - this.end) > 50) this.off = Math.round(this.end) - v[0].ts;
    for (const t of list) {
      if (t.kind === 'skip' || t.kind === 'script' && this.started) continue;
      let ts = Math.max(0, t.ts + this.off);
      if (t.kind === 'config') {
        if (this.config[t.type] && this.config[t.type].equals(t.body)) continue;
        this.config[t.type] = Buffer.from(t.body); ts = Math.max(0, this.last[t.type], Math.round(this.end));
      } else if (t.kind === 'script') ts = 0;
      else {
        if (ts <= this.last[t.type]) { if (t.type === AUDIO) continue; ts = this.last[t.type] + 1; }   // sound overlapping the seam
        this.last[t.type] = ts;
      }
      const b = Buffer.from(t.tag); b.writeUIntBE(ts & 0xffffff, 4, 3); b[7] = (ts >>> 24) & 255; out.push(b);
    }
    this.started = true; this.end = v[0].ts + this.off + ms;
    return { data: Buffer.concat(out), ms };
  }
}
module.exports = { Joiner, measure, tags, kindOf, AUDIO, VIDEO };
