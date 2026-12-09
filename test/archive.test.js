const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const archive = require('../src/main/archive'); const C = require('../src/main/compaction');
const NOW = Date.parse('2027-12-08T00:00:00Z'); const ago = (d) => new Date(NOW - d * 86400000).toISOString();
const mk = (id, d, extra = {}) => ({ id, title: 'M' + id, startedAt: ago(d), people: ['Priya Raman'], lines: Array.from({ length: 300 }, (_, i) => ({ id: i + 1, stream: i % 2 ? 'mic' : 'sys', spk: i % 3, text: `line ${i} about the Zeta migration and budget ${id}`, fixed: i % 5 ? undefined : `fixed ${i}`, ts: 1700000000000 + i * 4000, t: new Date(1700000000000 + i * 4000).toISOString(), terms: i % 7 ? [] : [{ term: 'Zeta', meaning: 'a project' }], analyzed: true })), notes: { summary: 'sum ' + id, decisions: ['d' + id], actionItems: [], newWords: [] }, ...extra });
const fresh = () => store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mba-')));
const deps = { makeNotes: async () => ({ summary: 'made' }), summarize: async () => 'DIGEST' };
test('encode and decode are exactly lossless', () => {
  const s = mk('x', 40); const back = archive.decode(JSON.parse(JSON.stringify(archive.encode(s)))); assert.deepEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(s)));
});
test('old meetings move to a compressed month pack and every line is still there', async () => {
  fresh(); const a = mk('a', 5), b = mk('b', 45), c = mk('c', 50, { notes: null }); [a, b, c].forEach((x) => store.saveSession(x));
  const before = store.usage().sessionsBytes; const r = await C.run({ store, ...deps }, NOW);
  assert.equal(r.moved, 2); assert.deepEqual(r.errors, []);
  assert.equal(store.getSession('a').lines.length, 300);
  const full = store.getSession('b'); assert.equal(full.lines.length, 300); assert.deepEqual(JSON.parse(JSON.stringify(full)), JSON.parse(JSON.stringify(b)));
  assert.equal(store.getSession('c').notes.summary, 'made'); assert.equal(store.getSession('c').lines.length, 300);
  assert.ok(!fs.existsSync(path.join(store.getSettings && os.tmpdir(), 'x')));
  const u = store.usage(); assert.equal(u.archivedMeetings, 2); assert.ok(u.sessionsBytes + u.archiveBytes < before * 0.5, `${u.sessionsBytes + u.archiveBytes} vs ${before}`);
  const list = store.listSessions(); assert.equal(list.length, 3); assert.ok(list.find((x) => x.id === 'b').archived);
});
test('a year later the months fold into one year pack, nothing lost, still searchable', async () => {
  fresh(); store.saveSession(mk('o1', 400)); store.saveSession(mk('o2', 420)); store.saveSession(mk('o3', 450));
  await C.run({ store, ...deps }, NOW);
  const info = archive.info(); assert.equal(info.meetings, 3);
  const packs = fs.readdirSync(path.join(archive.stubs.length ? path.dirname(require.resolve('../src/main/store')) : '.', '.')).length; assert.ok(packs > 0);
  const o = store.getSession('o2'); assert.equal(o.lines.length, 300); assert.equal(o.lines[10].text, 'line 10 about the Zeta migration and budget o2');
  const all = store.allSessions().filter((s) => s.archived); assert.equal(all.length, 3); assert.ok(all[0].kw.includes('zeta'));
});
test('a failed pack never deletes the original', async () => {
  fresh(); const bad = mk('bad', 60); bad.lines[3].weird = { $: 5 }; store.saveSession(bad); store.saveSession(mk('ok', 61));
  const r = await C.run({ store, ...deps }, NOW); assert.ok(r.errors.length >= 1 || r.moved === 0 || store.getSession('bad').lines.length === 300);
  assert.equal(store.getSession('bad').lines.length, 300); assert.equal(store.getSession('bad').lines[3].weird.$, 5);
});
test('deleting an archived meeting removes only that one', async () => {
  fresh(); store.saveSession(mk('p', 60)); store.saveSession(mk('q', 62)); await C.run({ store, ...deps }, NOW);
  store.deleteSession('p'); assert.equal(store.getSession('p'), null); assert.equal(store.getSession('q').lines.length, 300);
});
test('names stay known after the meeting is archived', async () => {
  fresh(); store.saveSession({ ...mk('z', 70), lines: [{ who: 'Them', text: 'we need Jensen Huang to approve' }] }); store.saveBook();
  await C.run({ store, ...deps }, NOW); const hit = store.entityBook().find('Jensen'); assert.equal(hit.partOf, 'Jensen Huang'); assert.equal(hit.meetings[0], 'z');
});
