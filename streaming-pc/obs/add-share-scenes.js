// Adds the screen-share scenes to an OBS scene collection and points «التقاط الشاشة» at the primary screen
// (OBS must be closed: it rewrites the file when it exits). start-obs.cmd runs it before opening OBS.
//   node add-share-scenes.js [scene-collection.json]
// Default: the collection OBS opens (see activeFile). A backup goes to the folder scenes-backup beside
// scenes: OBS lists every .json in scenes as a collection, and a copy there named "TAQAT Camera" gets opened instead.
// Scenes added (once; running it again changes nothing). OBS needs every source and scene name to differ:
//   «شاشة اللابتوب»        the whole screen of this PC, with its sound
//   «الشاشة + الكاميرا»   the screen, and the hall camera small in the corner
const fs = require('fs'), path = require('path'), crypto = require('crypto');
// Default: the collection OBS opens (user.ini > SceneCollectionFile), else TAQAT_Camera.json.
const obsDir = path.join(process.env.APPDATA || '', 'obs-studio'), scenesDir = path.join(obsDir, 'basic', 'scenes');
const activeFile = () => {
  for (const ini of ['user.ini', 'global.ini']) {
    try {
      const m = fs.readFileSync(path.join(obsDir, ini), 'utf8').match(/^SceneCollectionFile=(.+?)\s*$/m);
      if (m && fs.existsSync(path.join(scenesDir, m[1]))) return path.join(scenesDir, m[1]);
    } catch {}
  }
  return path.join(scenesDir, 'TAQAT_Camera.json');
};
const file = process.argv[2] || activeFile();
// the canvas of the TAQAT Camera profile on this PC (1920x1080 in streaming-pc/obs/profile-TAQAT_Camera; older setups 1280x720)
const [W, H] = (() => {
  try {
    const ini = fs.readFileSync(path.join(path.dirname(file), '..', 'profiles', 'TAQAT_Camera', 'basic.ini'), 'utf8');
    const w = +(ini.match(/^BaseCX=(\d+)/m) || [])[1], h = +(ini.match(/^BaseCY=(\d+)/m) || [])[1];
    if (w && h) return [w, h];
  } catch {}
  return [1920, 1080];
})();

if (!process.argv[2] && process.platform === 'win32') {
  const running = require('child_process').execSync('tasklist /FI "IMAGENAME eq obs64.exe" /NH').toString().includes('obs64.exe');
  if (running) { console.error('OBS is open: close it first (it rewrites this file when it exits), then run this again.'); process.exit(1); }
}
const raw = fs.readFileSync(file, 'utf8'), j = JSON.parse(raw);
const byName = n => j.sources.find(s => s.name === n);
const camera = j.sources.find(s => s.id === 'dshow_input');
if (!camera) { console.error('No camera source (dshow_input) in ' + file); process.exit(1); }

const base = (name, id, settings, extra = {}) => ({
  prev_ver: 553648131, name, uuid: crypto.randomUUID(), id, versioned_id: id, settings,
  mixers: 255, sync: 0, flags: 0, volume: 1, balance: 0.5, enabled: true, muted: false,
  'push-to-mute': false, 'push-to-mute-delay': 0, 'push-to-talk': false, 'push-to-talk-delay': 0,
  hotkeys: {}, deinterlace_mode: 0, deinterlace_field_order: 0, monitoring_type: 0, private_settings: {}, ...extra
});
const need = (name, id, settings) => byName(name) || (j.sources.push(base(name, id, settings)), byName(name));

const bg = need('خلفية', 'color_source_v3', { color: 4281341450, width: W, height: H });   // TAQAT navy
// OBS picks the screen by monitor_id (the monitor's device path); without it the capture stays blank.
const monitorId = () => {
  if (process.platform !== 'win32') return '';
  try {
    return require('child_process').execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'primary-monitor.ps1')]).toString().trim();
  } catch { return ''; }
};
const mid = monitorId();
// method 1 = DXGI. "Automatic" picks WGC at some starts, and on the hall laptop WGC then shows nothing.
const screen = need('التقاط الشاشة', 'monitor_capture', { method: 1, monitor_id: mid, capture_cursor: true });
// Point the capture at the current primary screen. On the hall laptop the same screen's id changes between starts
// (APPA019 / GSM0001), and OBS shows nothing for an id it cannot find: start OBS with start-obs.cmd to refresh it.
let fixed = false;
if (mid && screen.settings.monitor_id !== mid) { screen.settings.monitor_id = mid; delete screen.settings.monitor; fixed = true; }
if (!screen.settings.method) { screen.settings.method = 1; fixed = true; }
if (!mid) console.warn('Could not read the monitor id: in OBS, open «التقاط الشاشة» > Properties and choose the display.');
const sound = need('صوت الجهاز', 'wasapi_output_capture', { device_id: 'default' });

// one item of a scene: the source fitted inside a box (bounds_type 2 = scale to inner bounds, keeps the ratio)
const item = (src, id, x, y, w, h) => ({
  name: src.name, source_uuid: src.uuid, visible: true, locked: false, rot: 0, scale_ref: { x: W, y: H },
  align: 5, bounds_type: 2, bounds_align: 0, bounds_crop: false, crop_left: 0, crop_top: 0, crop_right: 0, crop_bottom: 0,
  id, group_item_backup: false, pos: { x, y }, scale: { x: 1, y: 1 }, bounds: { x: w, y: h }, scale_filter: 'disable',
  blend_method: 'default', blend_type: 'normal', show_transition: { duration: 0 }, hide_transition: { duration: 0 }, private_settings: {}
});
const scene = (name, items) => {
  if (byName(name)) return false;
  j.sources.push(base(name, 'scene', { id_counter: items.length, custom_size: false, items }, { mixers: 0 }));
  j.scene_order.push({ name });
  return true;
};
// A scene's sound sources are heard only while that scene is on air, so the PC's sound is off in the camera scenes.
const PW = Math.round(W / 4), PH = Math.round(H / 4), M = Math.round(W / 64);
const added = [
  scene('شاشة اللابتوب', [item(bg, 1, 0, 0, W, H), item(screen, 2, 0, 0, W, H), item(sound, 3, 0, 0, W, H)]) && 'شاشة اللابتوب',
  scene('الشاشة + الكاميرا', [item(bg, 1, 0, 0, W, H), item(screen, 2, 0, 0, W, H), item(camera, 3, W - PW - M, H - PH - M, PW, PH), item(sound, 4, 0, 0, W, H)]) && 'الشاشة + الكاميرا'
].filter(Boolean);

if (fixed) added.push('إعدادات «التقاط الشاشة» (الشاشة الرئيسية، DXGI)');
if (!added.length) { console.log('Nothing to add: the scenes are already in ' + file); process.exit(0); }
const backupDir = path.join(path.dirname(file), '..', 'scenes-backup');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, path.basename(file, '.json') + '.before-share-' + Date.now() + '.json');
fs.copyFileSync(file, backup);
const old = fs.readdirSync(backupDir).filter(n => n.startsWith(path.basename(file, '.json') + '.before-share-')).sort();
for (const n of old.slice(0, -5)) fs.unlinkSync(path.join(backupDir, n));   // keep the last 5
const out = JSON.stringify(j, null, 4);
fs.writeFileSync(file, raw.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out);   // keep the file's line endings
console.log('Added: ' + added.join('، ') + '\nFile: ' + file + '\nBackup: ' + backup);
