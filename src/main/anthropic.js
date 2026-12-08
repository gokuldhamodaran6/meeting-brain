// Direct Anthropic Messages API (your own API key). Same shape as claude.run so the rest of the app is unchanged.
const secrets = require('./secrets');
const MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
const modelId = (m) => MODELS[m] || (/^claude-/.test(m || '') ? m : MODELS.sonnet);
const enabled = () => !!secrets.get('anthropic');

// Parse server-sent events incrementally. Returns the remaining buffer and the text deltas found.
function parseSse(buf, chunk) {
  buf += chunk;
  const deltas = []; let err = null, done = false, i;
  while ((i = buf.indexOf('\n\n')) >= 0) {
    const block = buf.slice(0, i); buf = buf.slice(i + 2);
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (!data) continue;
    let o; try { o = JSON.parse(data); } catch { continue; }
    if (o.type === 'content_block_delta' && o.delta && o.delta.type === 'text_delta') deltas.push(o.delta.text);
    else if (o.type === 'error') err = (o.error && o.error.message) || 'Claude error';
    else if (o.type === 'message_stop') done = true;
  }
  return { buf, deltas, err, done };
}

function friendly(status, msg) {
  if (status === 401) return 'Your Claude API key was not accepted. Check it in Settings, Connect Claude.';
  if (status === 403) return 'This API key is not allowed to use that model.';
  if (status === 429) return 'Claude is rate limiting this key. Wait a moment and try again.';
  if (status === 529 || status >= 500) return 'Claude is busy right now. Try again in a moment.';
  return msg || `Claude returned an error (${status}).`;
}

async function run(prompt, opts = {}) {
  const key = secrets.get('anthropic');
  if (!key) throw new Error('No Claude API key saved.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 60000);
  if (opts.signal) opts.signal.addEventListener('abort', () => ctl.abort());
  const body = { model: modelId(opts.model), max_tokens: opts.maxTokens || 1500, stream: true, system: opts.system || 'You are a helpful assistant.', messages: [{ role: 'user', content: prompt }] };
  if (opts.tools && /web/i.test(String(opts.tools))) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }];
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) });
  } catch (e) { clearTimeout(timer); throw new Error(e.name === 'AbortError' ? 'Claude timed out' : 'Could not reach Claude. Check your internet connection.'); }
  if (!res.ok) { clearTimeout(timer); let m = ''; try { m = (await res.json()).error.message; } catch {} throw new Error(friendly(res.status, m)); }
  const dec = new TextDecoder(); let buf = '', text = '';
  try {
    for await (const part of res.body) {
      const r = parseSse(buf, dec.decode(part, { stream: true })); buf = r.buf;
      for (const d of r.deltas) { text += d; if (opts.onDelta) opts.onDelta(d, text); }
      if (r.err) throw new Error(r.err);
    }
  } finally { clearTimeout(timer); }
  if (!text) throw new Error('Empty reply from Claude.');
  return text;
}

async function check() {
  try { await run('Reply with the single word: ok', { model: 'haiku', system: 'Reply exactly as asked.', maxTokens: 8, timeoutMs: 20000 }); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
}
module.exports = { run, check, enabled, parseSse, modelId, friendly };
