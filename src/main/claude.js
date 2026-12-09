// Bridge to the user's own Claude login through the local `claude` CLI (Claude Code).
// No API key: it uses whatever the user signed in with (`claude` then /login).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WIN = process.platform === 'win32';
const WORKDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'meeting-brain-'));
let sysCounter = 0;

// Find the Claude CLI even when the app was started from a shell/launcher whose PATH does not include it.
function candidateDirs() {
  const h = os.homedir(), sep = path.delimiter;
  const fromPath = (process.env.PATH || '').split(sep).filter(Boolean);
  const extra = WIN
    ? [path.join(process.env.APPDATA || '', 'npm'), path.join(h, '.local', 'bin'), path.join(h, '.claude', 'local'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'claude')]
    : [path.join(h, '.local', 'bin'), path.join(h, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin', path.join(h, '.npm-global', 'bin'), path.join(h, '.volta', 'bin'), path.join(h, '.bun', 'bin'), '/usr/bin'];
  return [...fromPath, ...extra];
}
let claudeBin = null;
function findClaude(force) {
  if (claudeBin && !force) return claudeBin;
  if (process.env.CLAUDE_PATH && fs.existsSync(process.env.CLAUDE_PATH)) return (claudeBin = process.env.CLAUDE_PATH);
  const names = WIN ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const d of candidateDirs()) for (const n of names) { const f = path.join(d, n); try { if (fs.statSync(f).isFile()) return (claudeBin = f); } catch {} }
  // nvm installs live under versioned folders
  try { const nvm = path.join(os.homedir(), '.nvm', 'versions', 'node'); for (const v of fs.readdirSync(nvm)) { const f = path.join(nvm, v, 'bin', 'claude'); if (fs.existsSync(f)) return (claudeBin = f); } } catch {}
  return null;
}

function sysFile(text) {
  const f = path.join(WORKDIR, `sys-${sysCounter++ % 50}-${Date.now()}.txt`);
  fs.writeFileSync(f, text);
  return f;
}

function buildArgs({ model, systemFile, tools }) {
  const a = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--no-session-persistence', '--system-prompt-file', systemFile];
  if (model) a.push('--model', model);
  if (tools && tools.length) a.push('--tools', tools.join(','), '--allowedTools', ...tools);
  else a.push('--tools', '');
  return a;
}

// Parse one stream-json line. Returns {delta?, final?, error?}
function parseLine(line) {
  line = line.trim();
  if (!line || line[0] !== '{') return {};
  let o;
  try { o = JSON.parse(line); } catch { return {}; }
  if (o.type === 'stream_event' && o.event && o.event.type === 'content_block_delta' &&
      o.event.delta && o.event.delta.type === 'text_delta') return { delta: o.event.delta.text };
  if (o.type === 'result') {
    if (o.is_error) return { error: String(o.result || o.subtype || 'Claude error') };
    return { final: String(o.result || '') };
  }
  return {};
}

/**
 * Run one Claude request. Resolves with the full text.
 * opts: { model, system, tools, onDelta, signal, timeoutMs }
 */
function run(prompt, opts = {}) {
  const t0 = Date.now(), prov0 = require('./providers').mode();
  const done = (ok) => require('./audit').log({ kind: 'ai', provider: prov0, model: opts.model || '', chars: String(prompt).length + String(opts.system || '').length, ms: Date.now() - t0, ok, purpose: opts.purpose || '' });
  return run0(prompt, opts).then((r) => { done(true); return r; }, (e) => { done(false); throw e; });
}
function run0(prompt, opts = {}) {
  const prov = require('./providers');
  const m = prov.mode();
  if (m === 'openai') return require('./openai').run(prompt, opts, prov.openaiCfg());
  if (m === 'codex') return require('./codex').run(prompt, opts);
  const api = require('./anthropic');
  if (m === 'anthropic' && api.enabled()) return api.run(prompt, opts);
  return new Promise((resolve, reject) => {
    const systemFile = sysFile(opts.system || 'You are a helpful assistant.');
    const args = buildArgs({ model: opts.model, systemFile, tools: opts.tools });
    const bin = findClaude(true);
    if (!bin) { try { fs.unlinkSync(systemFile); } catch {} return reject(new Error('Claude CLI not found. Install it with: curl -fsSL https://claude.ai/install.sh | bash   (Windows PowerShell: irm https://claude.ai/install.ps1 | iex), then run `claude` once to sign in, and restart Meeting Brain.')); }
    const env = { ...process.env, PATH: [path.dirname(bin), ...candidateDirs()].join(path.delimiter) };
    const child = spawn(bin, args, { cwd: WORKDIR, shell: WIN && /\.cmd$/i.test(bin), windowsHide: true, env });
    let buf = '', text = '', final = null, err = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Claude timed out')); }, opts.timeoutMs || 60000);
    if (opts.signal) opts.signal.addEventListener('abort', () => { child.kill(); clearTimeout(timer); reject(new Error('aborted')); });
    child.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const r = parseLine(line);
        if (r.delta) { text += r.delta; if (opts.onDelta) opts.onDelta(r.delta, text); }
        if (r.final !== undefined && r.final !== '') final = r.final;
        if (r.error) err = r.error;
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT'
        ? 'Claude CLI not found. Install it (Mac: curl -fsSL https://claude.ai/install.sh | bash. Windows PowerShell: irm https://claude.ai/install.ps1 | iex) and sign in by running `claude` once.'
        : e.message));
    });
    child.on('close', () => {
      clearTimeout(timer);
      try { fs.unlinkSync(systemFile); } catch {}
      if (err) return reject(new Error(err));
      const out = final !== null ? final : text;
      if (!out) return reject(new Error(stderr.trim().slice(0, 300) || 'Empty reply from Claude. Are you signed in? Run `claude` once in a terminal.'));
      resolve(out);
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

function extractJson(s) {
  if (!s) return null;
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

async function check() {
  const prov = require('./providers'), m = prov.mode();
  if (m === 'openai') return require('./openai').check(prov.openaiCfg());
  if (m === 'codex') return require('./codex').check();
  if (m === 'anthropic' && require('./anthropic').enabled()) return require('./anthropic').check();
  try { await run('Reply with the single word: ok', { model: 'haiku', system: 'Reply exactly as asked.', timeoutMs: 45000 }); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
}

module.exports = { candidateDirs, findClaude, run, parseLine, extractJson, buildArgs, check };
