const { app, BrowserWindow, ipcMain, dialog, session, desktopCapturer, shell, Menu, globalShortcut, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const brain = require('./brain');
const claude = require('./claude');
const ingest = require('./ingest');
const { looksLikeInterview } = require('./interview');
const { SpeakerBook } = require('./speakers');
const book = new SpeakerBook();
const secrets = require('./secrets');
const config = require('./config');
const telemetry = require('./telemetry');
const auth = require('./auth');
const updater = require('./updater');
const location = require('./location');
const anthropic = require('./anthropic');
const providers = require('./providers');
const openai = require('./openai');

let win = null, stt = null;
const pending = new Map();
let sttSeq = 1;

// Float above every app, including full-screen Chrome/Zoom, on every desktop. Never hidden from screen capture.
function applyPin(st) {
  if (!win || win.isDestroyed()) return;
  if (st.pinOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  } else {
    win.setAlwaysOnTop(false);
    win.setVisibleOnAllWorkspaces(false);
  }
  win.setOpacity(compact ? Math.min(1, Math.max(0.4, Number(st.opacity) || 1)) : 1);
}

const MAC = process.platform === 'darwin', WINOS = process.platform === 'win32';
let savedBounds = null;
function createWindow() {
  nativeTheme.themeSource = 'system';
  win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 980, minHeight: 640, title: 'Meeting Brain', show: false, icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    titleBarStyle: MAC ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 20, y: 19 },
    titleBarOverlay: WINOS ? { color: '#00000000', symbolColor: '#8e8e93', height: 52 } : undefined,
    vibrancy: MAC ? 'under-window' : undefined, visualEffectState: 'active', backgroundMaterial: WINOS ? 'mica' : undefined,
    backgroundColor: MAC || WINOS ? '#00000000' : '#1c1c1e',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false, spellcheck: false },
  });
  // Deliberately NOT content-protected: this window is visible to screen share and recordings.
  applyPin(store.getSettings()); trackCompactBounds();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

const { Perf } = require('./perf'); const perf = new Perf(); { let last = Date.now(); setInterval(() => { const n = Date.now(); perf.recLag(Math.max(0, n - last - 250)); last = n; }, 250).unref(); }
// Nothing in the app may close it: log and carry on. (A crash inside an AI engine happens in its own process and is handled there.)
process.on('uncaughtException', (e) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} | main | uncaught: ${String(e && e.stack || e).slice(0, 600)}\n`); } catch { /* ignore */ } });
process.on('unhandledRejection', (e) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} | main | rejection: ${String(e && e.stack || e).slice(0, 600)}\n`); } catch { /* ignore */ } });
app.on('child-process-gone', (_e, d) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} | ${d.serviceName || d.name || d.type} | gone: ${d.reason} code ${d.exitCode}\n`); } catch { /* ignore */ } });
const { Proc } = require('./proc'); const { utilityProcess } = require('electron');
const procOpts = () => ({ env: { MB_CACHE: path.join(app.getPath('userData'), 'models') }, logDir: app.getPath('userData'), fork: (f, a, o) => utilityProcess.fork(f, a, o) });
let embw = null; const embPending = new Map(); let embSeq = 1;
function startEmbed() {
  if (embw) return embw;
  embw = new Proc({ ...procOpts(), name: 'voice-engine', file: path.join(__dirname, 'embed-worker.js'),
    onMessage: (r) => { const p = embPending.get(r.id); if (p) { embPending.delete(r.id); p(r.embedding || null); } },
    onDown: ({ off }) => { for (const p of embPending.values()) p(null); embPending.clear(); if (off) push('stt:event', { type: 'status', text: 'The voice engine stopped repeatedly, so speaker names are paused. Transcription keeps working.' }); } });
  return embw;
}
const embedAudio = (audio) => new Promise((resolve) => { const w = startEmbed(); if (w.off) return resolve(null); const id = embSeq++, t0 = Date.now(); embPending.set(id, (v) => { perf.rec('embed', Date.now() - t0); resolve(v); }); if (!w.post({ type: 'embed', id, audio })) { embPending.delete(id); return resolve(null); } setTimeout(() => { if (embPending.has(id)) { embPending.delete(id); resolve(null); } }, 20000); });
function startStt() {
  if (stt) return stt;
  stt = new Proc({ ...procOpts(), name: 'speech-engine', file: path.join(__dirname, 'stt-worker.js'),
    onMessage: (m) => {
      if (m.type === 'result') { const p = pending.get(m.id); if (p) { pending.delete(m.id); p.resolve(m); } }
      else if (m.type === 'bench') {
        perf.bench = m.ms; perf.model = m.model; perf.partialsOk = m.ms <= 900; // fast enough to also transcribe while people are still talking
        const lighter = require('./speed').SpeedGovernor.calibrate(m.model, m.ms);
        if (lighter) { store.setSettings({ whisperAuto: lighter }); push('stt:event', { type: 'status', text: `Tuned for real time: this computer needs the ${lighter} speech model (${m.model} took ${(m.ms / 1000).toFixed(1)} s for 2 s of audio).` }); stt.post({ type: 'load', model: lighter }); }
      } else push('stt:event', m);
    },
    onDown: ({ off }) => { for (const p of pending.values()) p.resolve({ text: '', error: 'The speech engine restarted. Speak again.' }); pending.clear(); push('stt:event', { type: 'status', text: off ? 'The speech engine stopped repeatedly. Close and reopen Meeting Brain; if it happens again, press Account then Copy speed report and send it to me.' : 'The speech engine restarted by itself. Keep talking.' }); } });
  return stt;
}

// Encryption of the long-term archive (and the names index). The key lives in the operating system keychain, never in a file.
function applyCrypt() {
  try {
    const crypt = require('./crypt'), st = store.getSettings(); let key = null; const b = secrets.get('archivekey');
    if (b) key = Buffer.from(b, 'base64'); else if (st.encryptArchive && secrets.available()) { key = crypt.newKey(); secrets.set('archivekey', key.toString('base64')); }
    store.configureCrypt({ key, on: !!(st.encryptArchive && key) });
  } catch {}
}

// Keep the calendar fresh and prepare a brief for meetings in the next two days. Quiet: failures are ignored and retried next hour.
function calendarTick() { const CS = require('./calendarSync'); if (store.getSettings().allowWeb === false) { try { CS.prepareBriefs(); } catch {} return; } CS.refresh().then(() => CS.prepareBriefs()).catch(() => { try { CS.prepareBriefs(); } catch {} }); }

app.whenReady().then(() => {
  setTimeout(calendarTick, 20000); setInterval(calendarTick, 3600000);
  try { setTimeout(() => bridgeStart(), 500); } catch {}
  store.init(location.resolve(app.getPath('userData')));
  secrets.init(app.getPath('userData'), require('electron').safeStorage);
  require('./audit').init(app.getPath('userData')); applyCrypt();
  config.load(app.getPath('userData'));
  providers.init(app.getPath('userData'));
  let st0 = store.getSettings();
  if (!st0.deviceId) st0 = store.setSettings({ deviceId: telemetry.newDeviceId(), firstRun: new Date().toISOString() }), telemetry.track('install', { version: app.getVersion(), platform: process.platform });
  telemetry.init({ config: () => config.get(), settings: () => store.getSettings(), deviceId: () => store.getSettings().deviceId, version: app.getVersion() });
  telemetry.track('app_open', { version: app.getVersion(), platform: process.platform });
  setInterval(() => telemetry.flush(), 60000); app.on('before-quit', () => telemetry.flush());
  // System audio ("the other side of the call") through loopback capture.
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      if (!sources[0]) throw new Error('no screen source (Screen Recording permission missing)');
      cb({ video: sources[0], audio: 'loopback' });
    } catch { try { cb(undefined); } catch {} } // deny cleanly; the app then falls back to microphone only
  }, { useSystemPicker: false });
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'display-capture', 'audioCapture'].includes(perm)));
  Menu.setApplicationMenu(null);
  createWindow();
  updater.init(app, config, (st) => push('update:state', st));
  // Hotkey: show/hide the window from any app (Cmd/Ctrl + Shift + Space).
  globalShortcut.register('CommandOrControl+Shift+Space', () => { if (!win) return; if (win.isVisible() && win.isFocused()) win.hide(); else { win.show(); win.focus(); } });
  startStt();
  // Reminders for planned meetings (while the app is open): 10 minutes before the time you set in Prepare.
  const reminded = new Set();
  setInterval(() => { try { const { Notification } = require('electron'); if (!Notification.isSupported()) return;
    for (const b of store.getBriefs()) { if (!b.when) continue; const key = b.id + '|' + b.when; if (reminded.has(key)) continue; const d = Date.parse(b.when) - Date.now(); if (d > 10 * 60000 || d < -5 * 60000) continue; reminded.add(key);
      const n = new Notification({ title: `${b.name || b.title || 'Meeting'} ${d > 60000 ? 'starts in ' + Math.round(d / 60000) + ' min' : 'is starting now'}`, body: b.generated ? 'Your briefing is ready. Open Meeting Brain and press Start.' : 'Open Meeting Brain to prepare or start.' });
      n.on('click', () => { if (win) { win.show(); win.focus(); } }); n.show(); } } catch {} }, 30000);
  // Weekly housekeeping: shrink old meetings in the background (only when Claude is reachable).
  setTimeout(async () => { try { const f = path.join(app.getPath('userData'), 'last-compact.txt'); const last = fs.existsSync(f) ? +fs.readFileSync(f, 'utf8') : 0; if (Date.now() - last > 86400000) { await require('./compaction').run({ store, makeNotes: brain.notes, summarize: brain.summarize }, Date.now(), { retentionDays: store.getSettings().retentionDays }); fs.writeFileSync(f, String(Date.now())); } } catch {} }, 60000);
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (stt) stt.terminate(); app.quit(); });

const h = (ch, fn) => ipcMain.handle(ch, async (_e, a) => { try { return { ok: true, data: await fn(a || {}) }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
const push = (ch, p) => { if (win && !win.isDestroyed()) win.webContents.send(ch, p); };

let compact = false, boundsTimer = null;
const onScreen = (b) => b && screen.getAllDisplays().some((d) => { const w = d.workArea; return b.x + 80 < w.x + w.width && b.x + b.width - 80 > w.x && b.y + 20 < w.y + w.height && b.y > w.y - 20; });
function enterCompact() {
  if (!win || compact) return; compact = true; savedBounds = win.getBounds();
  const wa = screen.getDisplayMatching(savedBounds).workArea, cb = store.getSettings().compactBounds;
  const w = 460, hh = Math.min(700, wa.height - 80);
  win.setMinimumSize(340, 400);
  win.setBounds(onScreen(cb) ? cb : { width: w, height: hh, x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - hh) / 2) }, true);
  win.setAlwaysOnTop(true, 'screen-saver'); applyPin({ ...store.getSettings(), pinOnTop: true });
}
function leaveCompact() {
  if (!win || !compact) return; compact = false; win.setMinimumSize(980, 640);
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  win.setBounds(onScreen(savedBounds) && savedBounds.width >= 980 ? savedBounds : { width: Math.min(1240, wa.width - 60), height: Math.min(820, wa.height - 60), x: wa.x + 30, y: wa.y + 30 }, true);
  applyPin(store.getSettings());
}
function trackCompactBounds() { const save = () => { if (!compact || !win || win.isDestroyed()) return; clearTimeout(boundsTimer); boundsTimer = setTimeout(() => store.setSettings({ compactBounds: win.getBounds() }), 400); }; win.on('resized', save); win.on('moved', save); }
h('win:overlay', ({ on }) => { if (!win) return false; if (on) enterCompact(); else leaveCompact(); return true; });
h('claude:check', () => claude.check());
h('claude:status', () => ({ ...providers.get(), cli: !!claude.findClaude(true), canStoreKey: secrets.available() }));
h('claude:saveKey', async ({ key }) => {
  if (providers.locked()) throw new Error('Your company has set the AI for this app. Ask your admin to change it.');
  key = String(key || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(key)) throw new Error('That does not look like an Anthropic API key. It starts with sk-ant-.');
  const had = secrets.get('anthropic'); secrets.set('anthropic', key); const prev = providers.get().mode; providers.save({ mode: 'anthropic' });
  const c = await anthropic.check();
  if (!c.ok) { if (had) secrets.set('anthropic', had); else secrets.del('anthropic'); providers.save({ mode: prev }); throw new Error(c.error); }
  telemetry.track('claude_connected'); return { mode: 'anthropic' };
});
h('claude:removeKey', () => { if (providers.locked()) throw new Error('Your company has set the AI for this app.'); secrets.del('anthropic'); providers.save({ mode: 'cli' }); return { mode: 'cli' }; });
h('codex:status', () => require('./codex').status());
let setupBusy = false;
const oneClick = (fn) => async () => {
  if (providers.locked()) throw new Error('Your company has set the AI for this app.');
  if (setupBusy) throw new Error('Already connecting. Finish the sign-in in your browser.');
  setupBusy = true;
  try { await fn((e) => push('setup:progress', e)); telemetry.track('ai_connected'); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message, needsNode: !!e.needsNode }; }
  finally { setupBusy = false; }
};
h('setup:claude', oneClick((emit) => require('./setup').connectClaude(emit)));
h('setup:codex', oneClick((emit) => require('./setup').connectCodex(emit)));
h('setup:openNode', () => { shell.openExternal('https://nodejs.org/en/download'); return true; });
h('setup:openAuth', ({ url }) => { if (!require('./setup').AUTH_HOSTS.test(String(url))) throw new Error('Blocked link'); shell.openExternal(url); return true; });
h('claude:cliStatus', () => ({ found: !!claude.findClaude(true) }));
h('provider:useCodex', () => { if (providers.locked()) throw new Error('Your company has set the AI for this app.'); const st = require('./codex').status(); if (!st.installed) throw new Error('The Codex tool is not installed yet. Follow step 1.'); if (!st.loggedIn) throw new Error('Not signed in to ChatGPT yet. Follow step 2.'); providers.save({ mode: 'codex' }); telemetry.track('ai_connected'); return providers.get(); });
h('provider:useCli', () => { if (providers.locked()) throw new Error('Your company has set the AI for this app.'); providers.save({ mode: 'cli' }); return providers.get(); });
h('provider:saveOpenai', async ({ baseUrl, model, fastModel, key }) => {
  if (providers.locked()) throw new Error('Your company has set the AI for this app. Ask your admin to change it.');
  baseUrl = openai.cleanBase(baseUrl); model = String(model || '').trim(); if (!model) throw new Error('Enter the model name.');
  const had = secrets.get('openai'), prev = { ...providers.get() };
  if (key && String(key).trim()) secrets.set('openai', String(key).trim());
  const next = { mode: 'openai', baseUrl, model, fastModel: String(fastModel || '').trim() }; providers.save(next);
  const c = await openai.check(providers.openaiCfg());
  if (!c.ok) { providers.save({ mode: prev.mode, baseUrl: prev.baseUrl, model: prev.model, fastModel: prev.fastModel }); if (key) { if (had) secrets.set('openai', had); else secrets.del('openai'); } throw new Error(c.error); }
  telemetry.track('ai_connected'); return providers.get();
});
h('provider:removeOpenai', () => { if (providers.locked()) throw new Error('Your company has set the AI for this app.'); secrets.del('openai'); providers.save({ mode: 'cli', baseUrl: '', model: '', fastModel: '' }); return providers.get(); });
h('data:info', () => { const d = location.resolve(app.getPath('userData')); let bytes = 0; const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); try { e.isDirectory() ? walk(f) : (bytes += fs.statSync(f).size); } catch {} } }; try { walk(d); } catch {} return { path: d, bytes, custom: d !== app.getPath('userData'), local: app.getPath('userData') }; });
h('usage:get', () => { const st = store.getSettings(); let installedAt = st.installedAt; if (!installedAt) { installedAt = new Date().toISOString(); store.setSettings({ installedAt }); } const a = auth.status(); return require('./usage').compute({ installedAt, sessions: store.listSessions(), owner: !!(a && a.email && a.email.toLowerCase() === 'gokuldhamodaran6@gmail.com') }); });
function bridgeToken() { let t = store.getSettings().bridgeToken; if (!t) { t = 'mbx_' + require('crypto').randomBytes(18).toString('hex'); store.setSettings({ bridgeToken: t }); } return t; }
function bridgeStart() { const bridge = require('./bridge'), email = require('./email'); if (store.getSettings().bridgeOn === false) return bridge.stop(); bridge.start({ version: () => app.getVersion(), aiReady: async () => (await claude.check()).ok === true, draft: (x) => email.draftEmail(x) }, bridgeToken()); }
h('bridge:info', () => ({ on: store.getSettings().bridgeOn !== false, running: require('./bridge').running(), port: require('./bridge').PORT, token: bridgeToken() }));
h('bridge:set', ({ on }) => { store.setSettings({ bridgeOn: !!on }); bridgeStart(); return true; });
h('bridge:reset', () => { store.setSettings({ bridgeToken: '' }); bridgeStart(); return { token: bridgeToken() }; });
h('data:open', () => shell.openPath(location.resolve(app.getPath('userData'))));
h('storage:choose', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose a folder in your cloud storage (iCloud Drive, Dropbox, OneDrive, Google Drive) or any folder', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
const relaunchSoon = () => setTimeout(() => { app.relaunch(); app.exit(0); }, 700);
h('storage:use', ({ parent }) => { const r = location.use(app.getPath('userData'), parent); relaunchSoon(); return r; });
h('storage:local', () => { const r = location.useLocal(app.getPath('userData')); relaunchSoon(); return r; });
h('auth:status', () => auth.status());
h('auth:sendCode', ({ email }) => auth.sendCode(email));
h('auth:verify', async ({ email, code }) => { const s = await auth.verify(email, code); telemetry.track('signed_in'); return s; });
h('auth:signOut', () => auth.signOut());
h('update:state', () => updater.getState());
h('telemetry:track', ({ name, props }) => { telemetry.track(name, props); return true; });
h('update:check', () => updater.check());
h('app:info', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, data: app.getPath('userData') }));
h('update:install', () => { updater.install({ app, shell }); return updater.getState(); });
h('update:manual', () => updater.openManual(shell));
function safeMailto(u) { if (!/^mailto:[A-Za-z0-9%@.,_+\-=&?!*'()~:;\/]{0,1900}$/i.test(u)) return false; const q = u.indexOf('?'); if (q < 0) return true; return u.slice(q + 1).split('&').every((kv) => /^(?:subject|body|to|cc)=/i.test(kv) || kv === ''); }
h('open:url', ({ url }) => { if (safeMailto(String(url))) { if (store.getSettings().emailDisabled) throw new Error('Email drafts are turned off by your organisation.'); shell.openExternal(String(url)); return true; } /* opens a draft in the mail app; nothing is sent */ if (!/^https:\/\/(meeting-brain\.pages\.dev|github\.com\/gokuldhamodaran6\/meeting-brain)(\/|$|#|\?)/.test(String(url))) throw new Error('Blocked link'); shell.openExternal(url); return true; });
h('settings:get', () => store.getSettings());
h('settings:set', (p) => { if ('whisper' in p) p = { ...p, whisperAuto: '' }; /* a new choice is timed again */ const s = store.setSettings(p); if ('encryptArchive' in p) applyCrypt(); if ('pinOnTop' in p || 'opacity' in p) applyPin(s); return s; });

h('stt:load', ({ model }) => { startStt(); stt.post({ type: 'load', model: require('./speed').SpeedGovernor.pick(model, store.getSettings().whisperAuto) }); return true; });
h('perf:report', ({ ui } = {}) => perf.report({ platform: process.platform, arch: process.arch, cores: require('os').cpus().length, mem: Math.round(require('os').totalmem() / 1073741824), version: app.getVersion(), crashes: (() => { try { return fs.readFileSync(path.join(app.getPath('userData'), 'crash.log'), 'utf8').trim().split('\n').slice(-6).join('\n'); } catch { return ''; } })() }, ui || {}));
h('speaker:expected', ({ n }) => { book.setExpected(n || 0); return true; });
h('speaker:reset', () => { book.reset(store.getVoices()); return book.names(); });
h('speaker:name', ({ idx, name }) => { const v = book.setName(idx, name); if (v) store.saveVoice(v); return book.names(); });
h('speaker:voices', () => store.getVoices().map((v) => ({ name: v.name, n: v.n })));
h('speaker:forget', ({ name }) => { store.deleteVoice(name); return true; });
const { SpeedGovernor } = require('./speed'); const gov = new SpeedGovernor(); let sttWarm = false;
h('stt:transcribe', async ({ audio, model, language, embed, instant, snrDb, partial }) => {
  startStt();
  if (partial) { // live words while someone is still speaking: only when the engine is idle and fast enough, never queued, never touches speakers
    if (!perf.partialsOk || pending.size > 0 || embPending.size > 1) { perf.drops.partial++; return { skipped: true, text: '' }; }
    const pid = sttSeq++, p0 = Date.now(), pm = SpeedGovernor.pick(model || store.getSettings().whisper, store.getSettings().whisperAuto);
    const r = await new Promise((resolve) => { pending.set(pid, { resolve }); if (!stt.post({ type: 'transcribe', id: pid, audio, model: pm, language, embed: false, instant: false })) { pending.delete(pid); return resolve({ text: '' }); } setTimeout(() => { if (pending.has(pid)) { pending.delete(pid); resolve({ text: '' }); } }, 8000); });
    perf.rec('partial', Date.now() - p0); return { text: r.text || '', partial: true };
  }
  const st = store.getSettings(), useModel = SpeedGovernor.pick(model || st.whisper, st.whisperAuto), id = sttSeq++, t0 = Date.now(), backlog = pending.size;
  const stt1 = new Promise((resolve) => { pending.set(id, { resolve }); if (!stt.post({ type: 'transcribe', id, audio, model: useModel, language, embed: false, instant: !!instant })) { pending.delete(id); return resolve({ text: '', error: 'The speech engine is not running. Close and reopen Meeting Brain.' }); } setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ text: '', error: 'timeout' }); } }, 60000); });
  // voice analysis runs beside the transcription, but never queues up behind itself: if it is still busy, this phrase keeps the previous speaker
  const wantVoice = !!embed && audio.length >= 16000 * 1.3 && embPending.size === 0 && backlog < 2;
  if (embed && !wantVoice && audio.length >= 16000 * 1.3) perf.drops.embed++;
  const [t, embedding] = await Promise.all([stt1, wantVoice ? embedAudio(audio) : Promise.resolve(null)]);
  perf.rec('stt', Date.now() - t0); perf.recRtf((Date.now() - t0) / 1000, audio.length / 16000); perf.model = useModel;
  if (t.error && !t.text) throw new Error(t.error);
  let speedNote = null;
  if (sttWarm) { const lighter = gov.record(useModel, (Date.now() - t0) / 1000, audio.length / 16000, backlog); if (lighter) { store.setSettings({ whisperAuto: lighter }); speedNote = `This computer is busy, so I switched to a lighter speech model (${lighter}) to keep up in real time.`; } } sttWarm = true; // the first result includes loading the model
  let speaker = null, seg = null, labels = null;
  if (embed && t.text) { const a0 = process.hrtime.bigint(); speaker = book.assign(embedding, audio.length / 16000, snrDb); perf.rec('assign', Number(process.hrtime.bigint() - a0) / 1e6); seg = book.seg(); labels = book.labels; }
  return { text: t.text, english: t.english || '', speaker, seg, labels, count: book.count, names: book.names(), speedNote, model: useModel };
});

h('interview:check', ({ lines }) => looksLikeInterview(lines));
h('brain:analyze', ({ text, ctx }) => brain.analyze(text, ctx));
h('script:open', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Script', extensions: ['txt', 'md', 'docx', 'pdf'] }] }); if (r.canceled) return null; return await ingest.readFile(r.filePaths[0]); });
h('brief:list', () => store.getBriefs().map((b) => ({ id: b.id, when: b.when || '', files: (b.files || []).length, ready: !!b.generated, title: b.name || (b.generated && b.generated.title) || (b.description || 'New meeting').slice(0, 60), updatedAt: b.updatedAt })));
h('brief:get', ({ id }) => store.getBrief(id));
h('brief:save', ({ brief }) => { const b = { id: brief.id || 'b' + Date.now().toString(36), createdAt: brief.createdAt || new Date().toISOString(), name: String(brief.name || '').slice(0, 80), when: brief.when || '', description: String(brief.description || '').slice(0, 6000), calendarUid: brief.calendarUid || '', files: brief.files || [], updates: brief.updates || [], generated: brief.generated || null, generatedAt: brief.generatedAt || null }; return store.saveBrief(b); });
h('brief:addFiles', async ({ id }) => {
  const b = store.getBrief(id); if (!b) throw new Error('Save the meeting description first.');
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents and data', extensions: ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'html'] }] });
  if (r.canceled) return { brief: b, errors: [] };
  const errors = [];
  for (const p of r.filePaths) { try { const t = await ingest.readFile(p); if (t.trim().length < 5) throw new Error('no readable text'); b.files = [...(b.files || []).filter((f) => f.name !== path.basename(p)), { name: path.basename(p), text: t.slice(0, 200000), addedAt: new Date().toISOString() }]; } catch (e) { errors.push(`${path.basename(p)}: ${e.message}`); } }
  return { brief: store.saveBrief(b), errors };
});
h('brief:generate', ({ id }) => brain.prepareBrief(id));
h('brief:delete', ({ id }) => { store.deleteBrief(id); if (store.getSettings().activeBrief === id) store.setSettings({ activeBrief: '' }); return true; });
h('profile:get', () => store.getProfile());
h('profile:build', () => brain.buildProfile());
h('profile:addFact', ({ text }) => { if (!text || text.trim().length < 5) throw new Error('Write the fact in a full sentence.'); return store.addFact(text); });
h('brain:ask', ({ question, reqId, lines, sessionId }) => brain.ask(question, (_d, full) => push('brain:delta', { reqId, text: full }), { lines: (lines || []).slice(-600), sessionId }));
h('brain:find', ({ question, sessionId }) => brain.find(question, { sessionId }));
h('session:compact', () => ({ kept: true })); // nothing is deleted any more: old meetings move to the lossless archive (compaction.js)
h('email:followup', ({ sessionId, extra }) => { if (store.getSettings().emailDisabled) throw new Error('Your company has turned off email drafting.'); return require('./email').followUp(sessionId, extra); });
h('brain:answer', ({ question, lines, reqId, sessionId, refine, previous }) => brain.answer({ question, lines, sessionId, refine, previous, onDelta: (_d, full) => push('brain:delta', { reqId, text: full }) }));
h('brain:define', (a) => brain.define(a));
h('brain:defineLocal', (a) => brain.defineLocal(a));
h('brain:s60', ({ id, ai }) => brain.s60(id, { ai: !!ai }));
const LI = require('./liveIntel');
h('brain:notes', async ({ lines, sessionId }) => { let n; try { n = await brain.notes(lines); } catch (e) { if (!sessionId) throw e; const c = LI.toNotes(sessionId); if (!(c.actionItems.length || c.decisions.length || (c.openQuestions || []).length)) throw e; n = { title: 'Meeting notes', summary: '', actionItems: [], decisions: [], openQuestions: [], offline: true }; }
  return sessionId ? LI.mergeNotes(n, LI.toNotes(sessionId)) : n; });
h('live:feed', ({ sessionId, briefId, line, who }) => LI.feed({ sessionId: String(sessionId || 'live'), briefId, line, who }));
h('live:act', ({ sessionId, op, id, patch }) => { if (!['confirm', 'dismiss', 'edit'].includes(op)) throw new Error('Unknown action'); LI.act(String(sessionId || 'live'), op, id, patch); return LI.list(String(sessionId || 'live')); });
h('brain:practice', ({ mode, role, question, answerText, history, reqId }) => brain.practice({ mode, role, question, answerText, history, onDelta: (_d, full) => push('brain:delta', { reqId, text: full }) }));

h('kb:list', () => store.getDocs().map((d) => ({ id: d.id, name: d.name, kind: d.kind, chars: d.text.length, addedAt: d.addedAt })));
h('kb:remove', ({ id }) => { store.removeDoc(id); return true; });
h('kb:addText', ({ name, text }) => { if (!text || text.trim().length < 20) throw new Error('Add a bit more text.'); return store.addDoc(name || 'Pasted note', 'text', text); });
h('kb:addUrl', async ({ url }) => { const t = await ingest.readUrl(url); return store.addDoc(url, 'link', t); });
h('kb:addFiles', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents', extensions: ['pdf', 'docx', 'txt', 'md', 'csv', 'html'] }] });
  if (r.canceled) return { added: [], errors: [] };
  const added = [], errors = [];
  for (const p of r.filePaths) { try { const t = await ingest.readFile(p); if (t.trim().length < 20) throw new Error('no readable text'); store.addDoc(path.basename(p), 'file', t); added.push(path.basename(p)); } catch (e) { errors.push(`${path.basename(p)}: ${e.message}`); } }
  return { added, errors };
});

const X = require('./exec');
h('exec:open', () => X.open(X.collect(store.allSessions()), store.getLedger()));
h('exec:done', ({ id, done }) => { store.setItemDone(String(id), !!done); return true; });
h('exec:people', () => X.people(store.allSessions()).slice(0, 80));
h('exec:person', ({ name }) => X.person(String(name || ''), store.allSessions(), X.collect(store.allSessions()), store.getLedger()));
h('exec:weekly', ({ days }) => { const ss = store.allSessions(); return X.weekly(ss, X.collect(ss), store.getLedger(), Date.now(), Math.min(60, Math.max(1, +days || 7))); });
h('digest:get', () => {
  const D = require('./digest'), ss = store.allSessions(), items = X.collect(ss), st = store.getSettings(), now = Date.now();
  let events = []; try { events = require('./calendarSync').upcomingNow(now, 24); } catch {}
  const d = D.build({ sessions: ss, items, state: store.getLedger(), events, now });
  return { headline: d.headline, counts: d.counts, text: D.toText(d), html: D.toHtml(d), mailto: D.toMailto(d, {}), isNew: D.shouldShow(st.lastDigest, now) };
});
h('digest:seen', () => { store.setSettings({ lastDigest: new Date().toISOString() }); return true; });
const CS = require('./calendarSync');
h('calendar:status', () => CS.status());
h('calendar:connect', async ({ url }) => { if (store.getSettings().allowWeb === false) throw new Error('Web access is turned off, so a calendar address cannot be fetched. Import an .ics file instead.'); const n = await CS.connect(String(url || '').trim()); const made = CS.prepareBriefs(); return { count: n, briefs: made.length }; });
h('calendar:importFile', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Calendar', extensions: ['ics'] }] }); if (r.canceled) return null; const n = CS.importText(fs.readFileSync(r.filePaths[0], 'utf8')); const made = CS.prepareBriefs(); return { count: n, briefs: made.length }; });
h('calendar:disconnect', () => { CS.disconnect(); return true; });
h('calendar:prepare', () => ({ briefs: CS.prepareBriefs().length }));
h('memory:usage', () => store.usage());
h('trust:info', () => {
  const pol = require('./policy'), P = pol.get(), st = store.getSettings(), pv = providers.get(), au = require('./audit');
  return { org: P.orgName || '', provider: pv.mode, providerLocked: providers.locked(), baseUrl: pv.baseUrl || '', webSearch: !!st.allowWeb, telemetry: st.telemetry !== false, autoUpdate: !!st.autoUpdate, retentionDays: st.retentionDays || 0, encryptArchive: !!st.encryptArchive, encryptAvailable: secrets.available(), locked: pol.lockedKeys(), policyFiles: pol.files(), audit: au.summary(30) };
});
h('audit:export', async () => { const r = await dialog.showSaveDialog(win, { defaultPath: 'meeting-brain-ai-audit.log' }); if (r.canceled) return false; fs.writeFileSync(r.filePath, require('./audit').read()); return r.filePath; });
h('memory:compact', () => require('./compaction').run({ store, makeNotes: brain.notes, summarize: brain.summarize }, Date.now(), { retentionDays: store.getSettings().retentionDays }));
h('session:save', (s) => { store.saveSession(s); return true; });
h('session:list', () => store.listSessions());
h('session:get', ({ id }) => store.getSession(id));
h('session:delete', ({ id }) => { store.deleteSession(id); return true; });
h('session:deleteAll', ({ confirm }) => { if (confirm !== 'ERASE') throw new Error('Not confirmed.'); const all = store.listSessions(); all.forEach((x) => store.deleteSession(x.id)); return all.length; });
h('session:export', async ({ id }) => {
  const s = store.getSession(id); if (!s) throw new Error('Not found');
  const r = await dialog.showSaveDialog(win, { defaultPath: `${(s.title || 'meeting').replace(/[^\w -]/g, '')}.md` });
  if (r.canceled) return false;
  const n = s.notes || {};
  const md = [`# ${s.title || 'Meeting'}`, `${s.startedAt}`, '', n.summary || '', '', '## Decisions', ...(n.decisions || []).map((x) => `- ${x}`), '', '## Action items', ...(n.actionItems || []).map((a) => `- ${a.who}: ${a.what} ${a.when || ''}`), '', '## Transcript', ...(s.lines || []).map((l) => `**${l.who}** (${l.lang || ''}): ${l.text}${l.translation && l.translation !== l.text ? `\n> ${l.translation}` : ''}`)].join('\n');
  fs.writeFileSync(r.filePath, md); return true;
});
