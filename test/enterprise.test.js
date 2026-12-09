const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const crypt = require('../src/main/crypt'); const policy = require('../src/main/policy'); const store = require('../src/main/store');
const archive = require('../src/main/archive'); const C = require('../src/main/compaction'); const audit = require('../src/main/audit');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mbe-'));
const NOW = Date.parse('2027-12-08T00:00:00Z'); const ago = (d) => new Date(NOW - d * 86400000).toISOString();
const mk = (id, d) => ({ id, title: 'M' + id, startedAt: ago(d), lines: Array.from({ length: 50 }, (_, i) => ({ who: 'Them', text: 'secret merger plan number ' + i })), notes: { summary: 's' } });
test('sealing round-trips, detects tampering, and plain files still open', () => {
  const k = crypt.newKey(), b = Buffer.from('hello world '.repeat(20)); const s = crypt.seal(b, k);
  assert.ok(crypt.isSealed(s)); assert.ok(!s.includes('hello')); assert.deepEqual(crypt.open(s, k), b); assert.deepEqual(crypt.open(b, null), b);
  s[s.length - 1] ^= 1; assert.throws(() => crypt.open(s, k)); assert.throws(() => crypt.open(crypt.seal(b, k), null), /encrypted/);
});
test('encrypted archive hides the text on disk and still opens with the key', async () => {
  const dir = tmp(); store.init(dir); const k = crypt.newKey(); store.configureCrypt({ key: k, on: true });
  store.saveSession(mk('a', 60)); await C.run({ store }, NOW);
  const f = fs.readdirSync(path.join(dir, 'archive')).find((x) => x.endsWith('.mbz')); const raw = fs.readFileSync(path.join(dir, 'archive', f));
  assert.ok(crypt.isSealed(raw)); assert.ok(!raw.includes('secret merger')); assert.equal(store.getSession('a').lines.length, 50);
  archive._reset(); store.configureCrypt({ key: null, on: false }); assert.throws(() => archive.get('a'), /encrypted/);
  store.configureCrypt({ key: k, on: false }); archive._reset(); assert.equal(archive.get('a').lines[3].text, 'secret merger plan number 3');
});
test('company policy overrides settings and cannot be changed from the app', () => {
  const f = path.join(tmp(), 'policy.json'); fs.writeFileSync(f, JSON.stringify({ disableWeb: true, disableTelemetry: true, retentionDays: 90, provider: { mode: 'openai', baseUrl: 'https://llm.corp/v1', model: 'm' }, allowedProviders: ['openai'] }));
  process.env.MB_POLICY = f; policy.load();
  try {
    store.init(tmp()); store.setSettings({ allowWeb: true, telemetry: true, target: 'Hindi' });
    const s = store.getSettings(); assert.equal(s.allowWeb, false); assert.equal(s.telemetry, false); assert.equal(s.retentionDays, 90); assert.equal(s.target, 'Hindi');
    const prov = require('../src/main/providers'); assert.equal(prov.mode(), 'openai'); assert.equal(prov.openaiCfg().baseUrl, 'https://llm.corp/v1'); assert.ok(prov.locked());
    assert.throws(() => prov.save({ mode: 'cli' }), /company/);
  } finally { delete process.env.MB_POLICY; policy.load(); }
});
test('retention policy deletes expired meetings everywhere, keeps the rest', async () => {
  store.init(tmp()); store.saveSession(mk('old', 200)); store.saveSession(mk('mid', 60)); store.saveSession(mk('new', 3));
  await C.run({ store }, NOW); const r = await C.run({ store }, NOW, { retentionDays: 90 });
  assert.equal(r.expired, 1); assert.equal(store.getSession('old'), null); assert.ok(store.getSession('mid')); assert.ok(store.getSession('new'));
});
test('audit log records requests without their content', () => {
  const d = tmp(); audit.init(d); audit.log({ kind: 'ai', provider: 'cli', model: 'haiku', chars: 1200, ms: 800, ok: true }); audit.log({ kind: 'ai', provider: 'cli', chars: 10, ok: false });
  const sum = audit.summary(); assert.equal(sum.calls, 2); assert.equal(sum.failed, 1); assert.equal(sum.chars, 1210); assert.ok(!audit.read().includes('secret'));
});
