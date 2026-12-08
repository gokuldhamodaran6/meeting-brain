const test = require('node:test'); const assert = require('node:assert');
const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const secrets = require('../src/main/secrets');
const openai = require('../src/main/openai');
const providers = require('../src/main/providers');
const claude = require('../src/main/claude');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-prov-'));
const mem = {}; // fake keychain
secrets.init(dir, { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() });
providers.init(dir);

function server(handler) { return new Promise((r) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => r(s)); }); }
const sse = (res, parts) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const p of parts) res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n'); res.end('data: [DONE]\n\n'); };

test('parseSse streams OpenAI deltas across chunk boundaries', () => {
  const a = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] }) + '\n\n';
  const b = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'lo' } }] }) + '\n\ndata: [DONE]\n\n';
  let r = openai.parseSse('', a.slice(0, 15)); assert.deepStrictEqual(r.deltas, []);
  r = openai.parseSse(r.buf, a.slice(15) + b); assert.deepStrictEqual(r.deltas, ['Hel', 'lo']); assert.ok(r.done);
});
test('cleanBase validates and trims the address', () => {
  assert.strictEqual(openai.cleanBase('https://x.com/v1/'), 'https://x.com/v1');
  assert.strictEqual(openai.cleanBase('https://x.com/v1/chat/completions'), 'https://x.com/v1');
  assert.throws(() => openai.cleanBase('x.com'), /https/);
});
test('run streams from an OpenAI-compatible server, sends model, system, key', async () => {
  let seen;
  const s = await server((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { seen = { url: req.url, auth: req.headers.authorization, apikey: req.headers['api-key'], body: JSON.parse(b) }; sse(res, ['Hel', 'lo']); }); });
  secrets.set('openai', 'sk-test-123');
  const cfg = { baseUrl: `http://127.0.0.1:${s.address().port}/v1`, model: 'big', fastModel: 'small' };
  const deltas = []; const out = await openai.run('hi', { system: 'sys', onDelta: (d) => deltas.push(d) }, cfg);
  assert.strictEqual(out, 'Hello'); assert.deepStrictEqual(deltas, ['Hel', 'lo']);
  assert.strictEqual(seen.url, '/v1/chat/completions'); assert.strictEqual(seen.auth, 'Bearer sk-test-123'); assert.strictEqual(seen.apikey, 'sk-test-123');
  assert.strictEqual(seen.body.model, 'big'); assert.strictEqual(seen.body.messages[0].content, 'sys'); assert.strictEqual(seen.body.messages[1].content, 'hi');
  await openai.run('hi', { model: 'haiku' }, cfg); assert.strictEqual(seen.body.model, 'small');
  s.close();
});
test('no key means no auth header (local model)', async () => {
  secrets.del('openai'); let h;
  const s = await server((req, res) => { h = req.headers; sse(res, ['ok']); });
  assert.strictEqual(await openai.run('x', {}, { baseUrl: `http://127.0.0.1:${s.address().port}`, model: 'm' }), 'ok');
  assert.strictEqual(h.authorization, undefined); s.close();
});
test('errors become plain sentences', async () => {
  for (const [code, re] of [[401, /not accepted/], [404, /not found/], [429, /rate/], [500, /busy/]]) {
    const s = await server((req, res) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end('{"error":{"message":"raw"}}'); });
    await assert.rejects(openai.run('x', {}, { baseUrl: `http://127.0.0.1:${s.address().port}`, model: 'm' }), re); s.close();
  }
  await assert.rejects(openai.run('x', {}, { baseUrl: 'http://127.0.0.1:1', model: 'm' }), /Could not reach/);
  await assert.rejects(openai.run('x', {}, { baseUrl: 'http://127.0.0.1:1', model: '' }), /model name/);
});
test('claude.run routes to the chosen provider', async () => {
  const s = await server((req, res) => sse(res, ['routed']));
  providers.save({ mode: 'openai', baseUrl: `http://127.0.0.1:${s.address().port}/v1`, model: 'm' });
  assert.strictEqual(providers.mode(), 'openai');
  assert.strictEqual(await claude.run('x', {}), 'routed');
  assert.deepStrictEqual(await claude.check(), { ok: true });
  s.close();
});
test('mode falls back and persists across restarts', () => {
  providers.save({ mode: 'cli' }); assert.strictEqual(providers.mode(), 'cli');
  providers.save({ mode: 'anthropic' }); assert.strictEqual(providers.mode(), 'cli'); // no key saved, so CLI
  secrets.set('anthropic', 'sk-ant-xxxxxxxxxxxxxxxxxxxx'); assert.strictEqual(providers.mode(), 'anthropic');
  providers.init(dir); assert.strictEqual(providers.mode(), 'anthropic');
  providers.save({ mode: 'openai', baseUrl: '' }); assert.strictEqual(providers.mode(), 'anthropic'); // openai without an address is unusable, so fall back to the saved Claude key
});
test('company lock is read from provider.json', () => {
  fs.writeFileSync(path.join(dir, 'provider.json'), JSON.stringify({ locked: true, mode: 'openai', baseUrl: 'https://ai.corp/v1', model: 'gpt' })); providers.init(dir);
  assert.ok(providers.locked()); assert.strictEqual(providers.mode(), 'openai'); assert.strictEqual(providers.get().baseUrl, 'https://ai.corp/v1');
});
