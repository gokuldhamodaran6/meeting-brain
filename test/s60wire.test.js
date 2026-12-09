const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const claude = require('../src/main/claude'); const brain = require('../src/main/brain');
test('60-second read: instant from notes, AI version is kept with the meeting, AI failure falls back', async () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mb60-')));
  store.saveSession({ id: 'a', title: 'Vendor review', startedAt: '2026-12-01T10:00:00Z', people: ['Priya Raman'], notes: { title: 'Vendor review', summary: 'We chose vendor B. Budget is tight.', decisions: ['Go with vendor B'], actionItems: [{ who: 'Priya Raman', what: 'send plan', when: 'Friday' }], openQuestions: ['Who pays for migration?'], keyPoints: [] } });
  const first = await brain.s60('a', { ai: false }); assert.equal(first.source, 'notes'); assert.ok(first.text.includes('vendor B')); assert.ok(first.html.includes('s60'));
  const run = claude.run; let calls = 0;
  claude.run = async () => { calls++; return JSON.stringify({ headline: 'Vendor B chosen', outcome: 'Vendor B was chosen.', decisions: ['Go with vendor B'], risks: ['Migration cost owner unclear'], asks: [], next: [{ who: 'Priya', what: 'send plan', when: 'Friday' }] }); };
  try {
    const ai = await brain.s60('a', { ai: true }); assert.equal(ai.source, 'ai'); assert.equal(calls, 1);
    const again = await brain.s60('a', { ai: true }); assert.equal(again.source, 'ai'); assert.equal(calls, 1); // kept, no second AI call
    assert.equal(store.getS60('a').source, 'ai'); assert.equal(store.getSession('a').s60, undefined); // cached beside the meeting, never inside it
    store.saveSession({ id: 'b', title: 'x', startedAt: '2026-12-02T10:00:00Z', notes: { title: 'x', summary: 'Short.', decisions: [], actionItems: [], openQuestions: [], keyPoints: [] } });
    claude.run = async () => { throw new Error('offline'); }; const f = await brain.s60('b', { ai: true }); assert.equal(f.source, 'notes');
  } finally { claude.run = run; }
});
