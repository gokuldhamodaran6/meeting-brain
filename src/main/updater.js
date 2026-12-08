// Update check against our GitHub releases. Works for unsigned builds: it tells the user a new version exists
// and sends them to the installer download (macOS cannot silently replace an unsigned app anyway).
const https = require('https');
const REPO = 'gokuldhamodaran6/meeting-brain';
let push = () => {}, state = { state: 'idle', current: '' }, current = '', packaged = false, fetchJson = null, timer = null;

const parse = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function newer(a, b) { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
const installerUrl = (plat) => `https://github.com/${REPO}/releases/latest/download/` + (plat === 'darwin' ? 'Meeting-Brain-mac-arm64.dmg' : 'Meeting-Brain-windows-x64.exe');

function defaultFetch() {
  return new Promise((resolve, reject) => {
    const req = https.get({ host: 'api.github.com', path: `/repos/${REPO}/releases/latest`, headers: { 'user-agent': 'meeting-brain', accept: 'application/vnd.github+json' }, timeout: 10000 }, (res) => {
      let b = ''; res.on('data', (d) => (b += d));
      res.on('end', () => { try { if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode)); resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject);
  });
}
const set = (s) => { state = { current, ...s }; push(state); return state; };

async function check() {
  if (!packaged) return set({ state: 'dev' });
  set({ state: 'checking' });
  try {
    const rel = await (fetchJson || defaultFetch)();
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    if (!latest) throw new Error('No release found');
    return newer(latest, current) ? set({ state: 'available', version: latest, notes: String(rel.body || '').slice(0, 600), url: rel.html_url }) : set({ state: 'current', version: latest });
  } catch (e) { return set({ state: 'error', note: String(e.message || e).slice(0, 120) }); }
}
function init(app, config, pushFn, opts = {}) {
  push = pushFn || (() => {}); current = app.getVersion(); packaged = opts.force || app.isPackaged; fetchJson = opts.fetch || null;
  state = { state: packaged ? 'idle' : 'dev', current };
  if (!packaged) return;
  setTimeout(() => { check(); }, 8000);
  timer = setInterval(() => { check(); }, 6 * 3600 * 1000); if (timer.unref) timer.unref();
}
const getState = () => state;
function install(shell, plat = process.platform) { (shell || require('electron').shell).openExternal(installerUrl(plat)); return true; }
module.exports = { init, getState, check, install, newer, installerUrl };
