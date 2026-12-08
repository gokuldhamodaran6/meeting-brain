// Use a ChatGPT subscription (Plus, Pro, Business) through OpenAI's Codex CLI sign-in. No API key.
// The user installs the Codex CLI once and signs in with ChatGPT (`codex login`); we run `codex exec` for each request.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WIN = process.platform === 'win32';
const WORKDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'meeting-brain-codex-'));

function dirs() {
  const h = os.homedir();
  const extra = WIN ? [path.join(process.env.APPDATA || '', 'npm'), path.join(h, '.local', 'bin')]
    : ['/opt/homebrew/bin', '/usr/local/bin', path.join(h, '.local', 'bin'), path.join(h, '.npm-global', 'bin'), path.join(h, '.volta', 'bin'), path.join(h, '.bun', 'bin'), '/usr/bin'];
  return [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...extra];
}
function find(force) {
  if (process.env.CODEX_PATH && fs.existsSync(process.env.CODEX_PATH)) return process.env.CODEX_PATH;
  const names = WIN ? ['codex.exe', 'codex.cmd'] : ['codex'];
  for (const d of dirs()) for (const n of names) { const f = path.join(d, n); try { if (fs.statSync(f).isFile()) return f; } catch {} }
  try { const nvm = path.join(os.homedir(), '.nvm', 'versions', 'node'); for (const v of fs.readdirSync(nvm)) { const f = path.join(nvm, v, 'bin', 'codex'); if (fs.existsSync(f)) return f; } } catch {}
  return null;
}
const env = (bin) => ({ ...process.env, PATH: [path.dirname(bin), ...dirs()].join(path.delimiter) });

// { installed, loggedIn, path }
function status() {
  const bin = find(); if (!bin) return { installed: false, loggedIn: false };
  try {
    const r = spawnSync(bin, ['login', 'status'], { encoding: 'utf8', timeout: 12000, env: env(bin), shell: WIN && /\.cmd$/i.test(bin), windowsHide: true });
    const out = `${r.stdout || ''}${r.stderr || ''}`.toLowerCase();
    return { installed: true, loggedIn: r.status === 0 && !/not logged in|not signed in/.test(out), path: bin, detail: out.trim().slice(0, 120) };
  } catch (e) { return { installed: true, loggedIn: false, path: bin, detail: String(e.message).slice(0, 120) }; }
}

function run(prompt, opts = {}) {
  return new Promise((resolve, reject) => {
    const bin = find(); if (!bin) return reject(new Error('The ChatGPT connection is not set up yet. Open Account, Which AI to use, and follow the steps.'));
    const full = `${opts.system ? `INSTRUCTIONS (follow exactly, reply with the answer only):\n${opts.system}\n\n` : ''}${prompt}`;
    const child = spawn(bin, ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '-'], { cwd: WORKDIR, env: env(bin), shell: WIN && /\.cmd$/i.test(bin), windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('ChatGPT took too long to answer.')); }, opts.timeoutMs || 90000);
    if (opts.signal) opts.signal.addEventListener('abort', () => { child.kill(); clearTimeout(timer); reject(new Error('aborted')); });
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(e.code === 'ENOENT' ? 'The Codex tool was not found.' : e.message)); });
    child.on('close', (code) => {
      clearTimeout(timer); const text = out.trim();
      if (!text) return reject(new Error(/login|auth|sign/i.test(err) ? 'ChatGPT is not signed in. Run: codex login' : (err.trim().slice(-200) || 'Empty reply from ChatGPT.')));
      if (opts.onDelta) opts.onDelta(text, text); resolve(text);
    });
    child.stdin.write(full); child.stdin.end();
  });
}
async function check() { const s = status(); if (!s.installed) return { ok: false, error: 'The Codex tool is not installed yet.' }; if (!s.loggedIn) return { ok: false, error: 'Not signed in to ChatGPT yet.' }; return { ok: true }; }
module.exports = { find, status, run, check };
