// Which AI the app talks to. Modes: 'cli' (Claude CLI you signed in to), 'anthropic' (your Anthropic key),
// 'openai' (any OpenAI-compatible endpoint: OpenAI, Azure, company gateway, local model).
// A company can lock the choice with provider.json placed in the app data folder: { "locked": true, "mode": "openai", "baseUrl": "...", "model": "..." }
const fs = require('fs');
const path = require('path');
const secrets = require('./secrets');
let DIR = null, cfg = {};
function init(dir) { DIR = dir; try { cfg = JSON.parse(fs.readFileSync(path.join(dir, 'provider.json'), 'utf8')); } catch { cfg = {}; } }
function save(next) { cfg = { ...cfg, ...next }; if (DIR) fs.writeFileSync(path.join(DIR, 'provider.json'), JSON.stringify(cfg, null, 2)); }
function mode() {
  if (cfg.mode === 'openai' && cfg.baseUrl) return 'openai';
  if (cfg.mode === 'cli') return 'cli';
  if (cfg.mode === 'codex') return 'codex';
  if (cfg.mode === 'anthropic' || secrets.get('anthropic')) return secrets.get('anthropic') ? 'anthropic' : 'cli';
  return 'cli';
}
const openaiCfg = () => ({ baseUrl: cfg.baseUrl, model: cfg.model, fastModel: cfg.fastModel });
const locked = () => !!cfg.locked;
const get = () => ({ mode: mode(), locked: locked(), baseUrl: cfg.baseUrl || '', model: cfg.model || '', fastModel: cfg.fastModel || '', hasOpenaiKey: !!secrets.get('openai'), hasAnthropicKey: !!secrets.get('anthropic') });
module.exports = { init, save, mode, openaiCfg, locked, get };
