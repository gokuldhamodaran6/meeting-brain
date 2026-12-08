// Any OpenAI-compatible chat endpoint: OpenAI, Azure OpenAI (v1 route), a company AI gateway, LiteLLM, Ollama, LM Studio.
// Same shape as claude.run so the rest of the app is unchanged.
const secrets = require('./secrets');

function parseSse(buf, chunk) {
  buf += chunk;
  const deltas = []; let err = null, done = false, i;
  while ((i = buf.indexOf('\n\n')) >= 0) {
    const block = buf.slice(0, i); buf = buf.slice(i + 2);
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (!data) continue;
    if (data === '[DONE]') { done = true; continue; }
    let o; try { o = JSON.parse(data); } catch { continue; }
    if (o.error) err = o.error.message || 'AI error';
    const c = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content;
    if (c) deltas.push(c);
  }
  return { buf, deltas, err, done };
}

function friendly(status, msg) {
  if (status === 401) return 'Your AI key was not accepted. Check it in Settings, Account.';
  if (status === 403) return 'This key is not allowed to use that model.';
  if (status === 404) return 'The AI address or model name was not found. Check both in Settings, Account.';
  if (status === 429) return 'Your AI is rate limiting this key. Wait a moment and try again.';
  if (status >= 500) return 'Your AI is busy right now. Try again in a moment.';
  return msg || `Your AI returned an error (${status}).`;
}

function cleanBase(u) {
  u = String(u || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(u)) throw new Error('The AI address must start with https:// (or http:// for a model on your own computer).');
  return u.replace(/\/chat\/completions$/, '');
}

// cfg: { baseUrl, model, fastModel? }  Key is read from the keychain (optional for local models).
async function run(prompt, opts = {}, cfg) {
  const base = cleanBase(cfg.baseUrl);
  const key = secrets.get('openai');
  const model = (opts.model === 'haiku' && cfg.fastModel) ? cfg.fastModel : cfg.model;
  if (!model) throw new Error('No model name set. Add it in Settings, Account.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 60000);
  if (opts.signal) opts.signal.addEventListener('abort', () => ctl.abort());
  const headers = { 'content-type': 'application/json' };
  if (key) { headers.authorization = 'Bearer ' + key; headers['api-key'] = key; }
  const body = { model, stream: true, max_tokens: opts.maxTokens || 1500, messages: [{ role: 'system', content: opts.system || 'You are a helpful assistant.' }, { role: 'user', content: prompt }] };
  let res;
  try { res = await fetch(base + '/chat/completions', { method: 'POST', signal: ctl.signal, headers, body: JSON.stringify(body) }); }
  catch (e) { clearTimeout(timer); throw new Error(e.name === 'AbortError' ? 'Your AI timed out' : 'Could not reach your AI. Check the address and your connection.'); }
  if (!res.ok) { clearTimeout(timer); let m = ''; try { m = (await res.json()).error.message; } catch {} throw new Error(friendly(res.status, m)); }
  const dec = new TextDecoder(); let buf = '', text = '';
  try {
    for await (const part of res.body) {
      const r = parseSse(buf, dec.decode(part, { stream: true })); buf = r.buf;
      for (const d of r.deltas) { text += d; if (opts.onDelta) opts.onDelta(d, text); }
      if (r.err) throw new Error(r.err);
    }
  } finally { clearTimeout(timer); }
  if (!text) throw new Error('Empty reply from your AI.');
  return text;
}
async function check(cfg) {
  try { await run('Reply with the single word: ok', { system: 'Reply exactly as asked.', maxTokens: 8, timeoutMs: 25000 }, cfg); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
}
module.exports = { run, check, parseSse, cleanBase, friendly };
