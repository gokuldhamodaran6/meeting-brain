// Anonymous product events for the funnel. Never includes transcript text, audio, file contents or replies.
// Off when the user turns it off, or when no backend is configured.
const crypto = require('crypto');
const ALLOWED = new Set(['install', 'app_open', 'onboarded', 'brief_generated', 'meeting_started', 'meeting_ended', 'reply_used', 'script_used', 'practice_used', 'claude_connected', 'ai_connected', 'update_installed', 'signed_in']);
const PROPS = new Set(['version', 'platform', 'stt', 'minutes', 'lang_count']);
function clean(name, props = {}) {
  if (!ALLOWED.has(name)) return null;
  const p = {};
  for (const k of Object.keys(props)) if (PROPS.has(k) && (typeof props[k] === 'number' || (typeof props[k] === 'string' && props[k].length <= 32))) p[k] = props[k];
  return { name, props: p };
}
let ctx = null, queue = [];
function init(c) { ctx = c; }
function track(name, props) {
  const e = clean(name, props); if (!e || !ctx) return;
  const cfg = ctx.config(), st = ctx.settings();
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || st.telemetry === false) return;
  queue.push({ ...e, at: new Date().toISOString(), device: ctx.deviceId(), version: ctx.version, platform: process.platform });
  if (queue.length >= 10) flush();
}
async function flush() {
  if (!ctx || !queue.length) return;
  const cfg = ctx.config(), batch = queue.splice(0, 50);
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/events`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.supabaseAnonKey, Prefer: 'return=minimal' }, body: JSON.stringify(batch.map((e) => ({ device_id: e.device, name: e.name, props: e.props, app_version: e.version, platform: e.platform, at: e.at }))) });
    if (!r.ok) queue.unshift(...batch.slice(0, 20));
  } catch { queue.unshift(...batch.slice(0, 20)); }
}
const newDeviceId = () => crypto.randomUUID();
module.exports = { init, track, flush, clean, newDeviceId, ALLOWED };
