const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const C = require('../src/main/compaction');
const NOW = Date.parse('2027-12-08T00:00:00Z'); const ago = (d) => new Date(NOW - d * 86400000).toISOString();
const mk = (id, d, extra = {}) => ({ id, title: 'M' + id, startedAt: ago(d), lines: Array.from({ length: 200 }, (_, i) => ({ who: 'Them', text: 'long line number ' + i + ' '.repeat(50) })), notes: { summary: 'sum ' + id, decisions: ['d' + id], actionItems: [], newWords: [] }, ...extra });
test('plan picks the right tier by age', () => {
  const p = C.plan([mk('new', 5), mk('mid', 45), mk('nonotes', 60, { notes: null }), mk('old1', 300, { compacted: true, lines: [] })], [{ id: 'mx', level: 'month', key: '2025-03' }], NOW);
  assert.deepEqual(p.dropRaw.sort(), ['mid', 'nonotes']); assert.deepEqual(p.needNotes, ['nonotes']);
  assert.equal(p.monthly.length, 1); assert.deepEqual(p.yearly, [{ key: '2025', ids: ['mx'] }]);
});
test('run shrinks storage and keeps facts searchable', async () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mbc-')));
  store.saveSession(mk('a', 5)); store.saveSession(mk('b', 60)); store.saveSession(mk('c', 300, { compacted: true, lines: [] })); store.saveSession(mk('d', 310, { compacted: true, lines: [] }));
  const before = store.usage().sessionsBytes;
  const r = await C.run({ store, makeNotes: async () => ({ summary: 'made' }), summarize: async (p) => 'DIGEST of ' + (p.match(/Meeting "/g) || []).length + ' meetings' }, NOW);
  const u = store.usage();
  assert.equal(r.droppedRaw, 1); assert.equal(r.monthly, 1); assert.equal(r.errors.length, 0);
  assert.equal(store.getSession('b').lines.length, 0); assert.equal(store.getSession('b').notes.summary, 'sum b'); assert.equal(store.getSession('a').lines.length, 200);
  assert.equal(store.getSession('c'), null); assert.ok(store.getDigests()[0].text.includes('2 meetings'));
  assert.ok(u.sessionsBytes < before * 0.55, `${u.sessionsBytes} vs ${before}`);
});
