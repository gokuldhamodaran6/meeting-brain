const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const LI = require('../src/main/liveIntel');
test('a live meeting: promises are captured, a wrong number is flagged once, and everything merges into the final notes', () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mbli-')));
  store.saveBrief({ id: 'b1', name: 'Q3 review', description: 'Q3 review with the CEO. Revenue grew 12% in Q3. The Zeta budget is $450k.', files: [], updates: [], generated: null });
  const feed = (text, who = 'Priya') => LI.feed({ sessionId: 's1', briefId: 'b1', line: { id: Math.random(), text, stream: 'sys', ts: Date.now() }, who });
  const a = feed('Okay I will send the Zeta budget to finance by Friday.'); assert.ok(a.items.some((i) => i.kind === 'action' && /Zeta budget/i.test(i.what)), JSON.stringify(a.items));
  assert.equal(a.flags.length, 0);
  const b = feed('So the Zeta budget is $900k this year.'); assert.equal(b.flags.length, 1); assert.ok(/450k|450,000/.test(b.flags[0].message), b.flags[0].message);
  assert.equal(feed('Again, the Zeta budget is $900k this year.').flags.length, 0); // same clash is not repeated
  feed('We decided to go with vendor B for the migration.', 'You');
  const all = LI.list('s1'); assert.ok(all.some((i) => i.kind === 'decision'));
  const merged = LI.mergeNotes({ summary: 's', actionItems: [{ who: 'Priya', what: 'send the Zeta budget to finance', when: 'Friday' }], decisions: [] }, LI.toNotes('s1'));
  assert.ok(merged.actionItems.length >= 1 && merged.actionItems.length <= 2); assert.ok(merged.decisions.some((d) => /vendor B/i.test(d)));
  assert.deepEqual(LI.feed({ sessionId: 's2', line: null, who: 'x' }).flags, []); // bad input never throws
});
