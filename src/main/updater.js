// In-app updates from our GitHub releases. No website, no drag-and-drop.
// Flow: check -> (user taps Update now) -> download -> verify SHA-512 against the release's latest*.yml -> install -> restart.
// An update is offered only when the release really has the installer attached (a release is public a few minutes
// before the build finishes uploading files; offering it earlier gave a 404).
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const REPO = 'gokuldhamodaran6/meeting-brain';
let push = () => {}, state = { state: 'idle', current: '' }, current = '', packaged = false, io = null, timer = null, busy = false;

const parse = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function newer(a, b) { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
const wanted = (plat) => (plat === 'darwin' ? { file: 'Meeting-Brain-mac-arm64.dmg', yml: 'latest-mac.yml' } : { file: 'Meeting-Brain-windows-x64.exe', yml: 'latest.yml' });
const installerUrl = (plat) => `https://github.com/${REPO}/releases/latest/download/` + wanted(plat).file;
const set = (s) => { state = { current, ...s }; push(state); return state; };

// ---- network (injectable for tests) ----
function request(url, { headers = {}, maxRedirects = 6 } = {}) {
  return new Promise((resolve, reject) => {
    const go = (u, left) => {
      const req = https.get(u, { headers: { 'user-agent': 'meeting-brain', ...headers }, timeout: 20000 }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); if (left <= 0) return reject(new Error('Too many redirects')); return go(new URL(res.headers.location, u).toString(), left - 1); }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        resolve(res);
      });
      req.on('timeout', () => req.destroy(new Error('Connection timed out'))); req.on('error', reject);
    };
    go(url, maxRedirects);
  });
}
const text = async (url, headers) => { const res = await request(url, { headers }); let b = ''; res.setEncoding('utf8'); for await (const c of res) b += c; return b; };
const defaultIO = {
  release: async () => JSON.parse(await text(`https://api.github.com/repos/${REPO}/releases/latest`, { accept: 'application/vnd.github+json' })),
  text,
  download: async (url, dest, onProgress) => {
    const res = await request(url); const total = +res.headers['content-length'] || 0; let got = 0; const h = crypto.createHash('sha512');
    await new Promise((resolve, reject) => { const out = fs.createWriteStream(dest); res.on('data', (c) => { got += c.length; h.update(c); if (total) onProgress(got / total); }); res.on('error', reject); out.on('error', reject); out.on('finish', resolve); res.pipe(out); });
    return { sha512: h.digest('base64'), bytes: got };
  },
};

function expectedHash(yml, file) {
  const lines = String(yml).split('\n'); let inFile = false;
  for (const l of lines) {
    const m = /^\s*-?\s*url:\s*(.+)$/.exec(l); if (m) inFile = m[1].trim() === file;
    const s = /^\s*sha512:\s*(\S+)/.exec(l); if (s && inFile) return s[1];
  }
  const top = /^path:\s*(.+)$/m.exec(yml), sha = /^sha512:\s*(\S+)/m.exec(yml);
  return top && sha && top[1].trim() === file ? sha[1] : null;
}

async function check(plat = process.platform) {
  if (!packaged) return set({ state: 'dev' });
  if (busy) return state;
  set({ state: 'checking' });
  try {
    const rel = await (io.release)();
    const latest = String(rel.tag_name || '').replace(/^v/i, ''); if (!latest) throw new Error('No release found');
    if (!newer(latest, current)) return set({ state: 'current', version: latest });
    const w = wanted(plat), assets = rel.assets || [];
    const inst = assets.find((a) => a.name === w.file), yml = assets.find((a) => a.name === w.yml);
    if (!inst || !yml) return set({ state: 'current', version: latest, note: 'A newer version is being published. Check again in a few minutes.' });
    return set({ state: 'available', version: latest, notes: String(rel.body || '').slice(0, 600), size: inst.size || 0, url: inst.browser_download_url, ymlUrl: yml.browser_download_url, file: w.file });
  } catch (e) { return set({ state: 'error', note: String(e.message || e).slice(0, 120) }); }
}

function macScript(dmg, appPath, pid) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  return `#!/bin/bash
DMG=${q(dmg)}; APP=${q(appPath)}; PID=${Number(pid) || 0}
for i in $(seq 1 80); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
MP=$(mktemp -d /tmp/mbmount.XXXXXX)
if ! hdiutil attach "$DMG" -nobrowse -readonly -mountpoint "$MP" -quiet; then open "$DMG"; exit 1; fi
SRC=$(ls -d "$MP"/*.app 2>/dev/null | head -1)
if [ -z "$SRC" ]; then hdiutil detach "$MP" -quiet -force; open "$DMG"; exit 1; fi
rm -rf "$APP.new"
if ditto "$SRC" "$APP.new" && rm -rf "$APP" && mv "$APP.new" "$APP"; then
  xattr -cr "$APP" 2>/dev/null
  hdiutil detach "$MP" -quiet -force
  rm -f "$DMG"
  open "$APP"
else
  rm -rf "$APP.new"; hdiutil detach "$MP" -quiet -force; open "$DMG"; exit 1
fi
`;
}

// Download, verify, install, restart. ctx: { app, shell, plat, spawn }
async function install(ctx = {}) {
  const plat = ctx.plat || process.platform, sp = ctx.spawn || spawn;
  if (busy) return state; if (state.state !== 'available') await check(plat);
  if (state.state !== 'available') return state;
  const u = state; busy = true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-update-')), dest = path.join(dir, u.file);
  try {
    set({ ...u, state: 'downloading', percent: 0 });
    let last = 0;
    const r = await io.download(u.url, dest, (p) => { const pc = Math.round(p * 100); if (pc !== last) { last = pc; set({ ...u, state: 'downloading', percent: pc }); } });
    set({ ...u, state: 'verifying' });
    const want = expectedHash(await io.text(u.ymlUrl), u.file);
    if (!want) throw new Error('This update has no checksum, so it was not installed.');
    if (want !== r.sha512) throw new Error('The download did not match its checksum, so it was not installed.');
    set({ ...u, state: 'installing' });
    if (plat === 'darwin') {
      const exe = ctx.app ? ctx.app.getPath('exe') : process.execPath; const appPath = path.resolve(exe, '..', '..', '..');
      if (!/\.app$/.test(appPath)) throw new Error('Could not find the app to replace.');
      const sh = path.join(dir, 'update.sh'); fs.writeFileSync(sh, macScript(dest, appPath, process.pid), { mode: 0o755 });
      sp('/bin/bash', [sh], { detached: true, stdio: 'ignore' }).unref();
    } else {
      sp(dest, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    }
    busy = false; set({ ...u, state: 'restarting' });
    if (ctx.app && ctx.app.quit) setTimeout(() => ctx.app.quit(), 800);
    return state;
  } catch (e) {
    busy = false; try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    return set({ ...u, state: 'error', note: String(e.message || e).slice(0, 160), manual: true });
  }
}

function init(app, config, pushFn, opts = {}) {
  push = pushFn || (() => {}); current = app.getVersion(); packaged = opts.force || app.isPackaged; io = { ...defaultIO, ...(opts.io || {}) };
  state = { state: packaged ? 'idle' : 'dev', current };
  if (!packaged) return;
  setTimeout(() => { check(); }, 8000);
  timer = setInterval(() => { check(); }, 3 * 3600 * 1000); if (timer.unref) timer.unref();
}
const getState = () => state;
const openManual = (shell, plat = process.platform) => { shell.openExternal(installerUrl(plat)); return true; };
module.exports = { init, getState, check, install, openManual, newer, installerUrl, expectedHash, macScript, wanted };
