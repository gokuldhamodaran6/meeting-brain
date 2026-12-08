// Update checks through electron-updater. Needs a feed URL (config.updateUrl) and signed builds to apply updates.
let au = null, push = () => {}, state = { state: 'idle' };
function init(app, config, pushFn) {
  push = (s) => { state = s; pushFn(s); };
  const cfg = config.get();
  if (!app.isPackaged) { state = { state: 'dev' }; return; }
  if (!cfg.updateUrl) { state = { state: 'off' }; return; }
  try {
    au = require('electron-updater').autoUpdater;
    au.setFeedURL({ provider: 'generic', url: cfg.updateUrl });
    au.autoDownload = true; au.autoInstallOnAppQuit = true;
    au.on('checking-for-update', () => push({ state: 'checking' }));
    au.on('update-available', (i) => push({ state: 'downloading', version: i.version }));
    au.on('update-not-available', () => push({ state: 'current' }));
    au.on('update-downloaded', (i) => push({ state: 'ready', version: i.version }));
    au.on('error', (e) => push({ state: 'error', note: String(e.message || e).slice(0, 160) }));
    setTimeout(() => au.checkForUpdates().catch(() => {}), 15000);
    setInterval(() => au.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
  } catch (e) { state = { state: 'off', note: 'Updater not available.' }; }
}
const getState = () => state;
const check = () => { if (au) au.checkForUpdates().catch(() => {}); return state; };
const install = () => { if (au && state.state === 'ready') au.quitAndInstall(); return true; };
module.exports = { init, getState, check, install };
