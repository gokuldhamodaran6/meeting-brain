// One-click AI setup: installs and signs in the Claude (or ChatGPT) command-line tool for the user,
// so nobody has to open a terminal. Progress is reported through emit().
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');
const claude = require('./claude');
const codex = require('./codex');
const providers = require('./providers');
const WIN = process.platform === 'win32';

function exec(bin, args, { timeout = 300000, onOut, env } = {}) {
  return new Promise((resolve) => {
    let out = '', done = false, c;
    const shell = WIN && /\.(cmd|bat)$/i.test(bin);
    const fin = (code) => { if (done) return; done = true; clearTimeout(t); resolve({ code, out }); };
    try { c = spawn(bin, args, { shell, windowsHide: true, env: env || process.env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return resolve({ code: -1, out: String(e.message) }); }
    const t = setTimeout(() => { try { c.kill(); } catch {} fin(-2); }, timeout);
    const add = (d) => { const s = d.toString('utf8'); out += s; if (onOut) onOut(s); };
    c.stdout.on('data', add); c.stderr.on('data', add);
    c.on('error', (e) => { out += e.message; fin(-1); });
    c.on('close', (code) => fin(code));
  });
}
const pathEnv = () => ({ ...process.env, PATH: claude.candidateDirs().join(path.delimiter) });
const tail = (s) => String(s || '').trim().split('\n').slice(-2).join(' ').slice(0, 200);
function findNpm() {
  const names = WIN ? ['npm.cmd'] : ['npm'];
  for (const d of claude.candidateDirs()) for (const n of names) { try { if (require('fs').statSync(path.join(d, n)).isFile()) return path.join(d, n); } catch {} }
  return null;
}
const loginWatcher = (emit, text) => { let sent = false; return (s) => { const m = /https:\/\/[^\s"'<>]+/.exec(s); if (m && !sent) { sent = true; emit({ step: 'login', text, url: m[0] }); } }; };

async function connectClaude(emit) {
  emit({ step: 'look', text: 'Looking for Claude on this computer…' });
  let bin = claude.findClaude(true);
  if (!bin) {
    emit({ step: 'install', text: 'Installing Claude on this computer. This takes about a minute…' });
    const r = WIN ? await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'], { env: pathEnv() })
      : await exec('/bin/bash', ['-c', 'curl -fsSL https://claude.ai/install.sh | bash'], { env: pathEnv() });
    bin = claude.findClaude(true);
    if (!bin) throw new Error('Could not install Claude automatically (' + (tail(r.out) || 'no internet?') + '). Check your internet and try again, or use an API key instead.');
  }
  const loggedIn = async () => (await exec(bin, ['auth', 'status'], { timeout: 25000, env: pathEnv() })).code === 0;
  if (!(await loggedIn())) {
    emit({ step: 'login', text: 'Your browser is opening. Sign in with your Claude account and press Allow, then come back here.' });
    await exec(bin, ['auth', 'login'], { timeout: 300000, env: pathEnv(), onOut: loginWatcher(emit, 'If the browser did not open, press Open sign-in page.') });
    if (!(await loggedIn())) throw new Error('Sign-in was not finished. Press Connect again and approve it in the browser. (A Claude Pro, Max, Team or Enterprise plan is needed.)');
  }
  providers.save({ mode: 'cli' });
}

async function connectCodex(emit) {
  let st = codex.status();
  if (!st.installed) {
    const npm = findNpm();
    if (!npm) { const e = new Error('ChatGPT sign-in needs a small free helper called Node.js. Install it once (accept the defaults), restart Meeting Brain, and press Connect again.'); e.needsNode = true; throw e; }
    emit({ step: 'install', text: 'Installing the ChatGPT connection. This takes a minute…' });
    const args = WIN ? ['install', '-g', '@openai/codex'] : ['install', '-g', '--prefix', path.join(os.homedir(), '.local'), '@openai/codex'];
    const r = await exec(npm, args, { env: pathEnv() });
    st = codex.status();
    if (!st.installed) throw new Error('Could not install it automatically (' + tail(r.out) + ').');
  }
  if (!st.loggedIn) {
    emit({ step: 'login', text: 'Your browser is opening. Sign in with ChatGPT, then come back here.' });
    await exec(st.path || codex.find(), ['login'], { timeout: 300000, env: pathEnv(), onOut: loginWatcher(emit, 'If the browser did not open, press Open sign-in page.') });
    st = codex.status();
    if (!st.loggedIn) throw new Error('Sign-in was not finished. Press Connect again and approve it in the browser.');
  }
  providers.save({ mode: 'codex' });
}
const AUTH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com)(\/|$|\?)/i;
module.exports = { connectClaude, connectCodex, AUTH_HOSTS };
