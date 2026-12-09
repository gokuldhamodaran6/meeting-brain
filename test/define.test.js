const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const claude = require('../src/main/claude'); const brain = require('../src/main/brain');
test('clicking Mark in "Mark Zuckerberg" explains the whole name, with the earlier meeting', async () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mbd-')));
  store.saveSession({ id: 's1', title: 'Platform review', startedAt: '2026-11-02T10:00:00Z', lines: [{ who: 'Them', text: 'Mark Zuckerberg wants the headset numbers' }] });
  let seen = ''; const run = claude.run; claude.run = async (p) => { seen = p; return JSON.stringify({ phrase: 'Mark Zuckerberg', kind: 'person', meaning: 'Co-founder and CEO of Meta.', inContext: 'The person who wants the numbers.', who: 'CEO of Meta', memory: 'Came up on 2 Nov in Platform review.', parts: [], alternatives: [], sure: true }); };
  try {
    const d = await brain.define({ line: 'Then Mark Zuckerberg called us', i: 1, prev: ['Good morning'], next: ['He was fast'], terms: [], sid: 'now' });
    assert.equal(d.phrase, 'Mark Zuckerberg'); assert.equal(d.from, 1); assert.equal(d.to, 2); assert.equal(d.kind, 'person');
    assert.equal(d.mem.length, 1); assert.equal(d.mem[0].title, 'Platform review'); assert.ok(seen.includes('LOCAL GUESS OF THE FULL TERM: Mark Zuckerberg')); assert.ok(seen.includes('headset numbers'));
    const loc = brain.defineLocal({ line: 'Did Mark send it', i: 1, prev: [], next: [], terms: [], sid: 'now' }); assert.equal(loc.likely, 'Mark Zuckerberg'); assert.equal(loc.mem.length, 1);
  } finally { claude.run = run; }
});
test('a name split across two captions is joined', () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mbd-')));
  const a = brain.defineLocal({ line: 'we spoke to Mark', i: 3, prev: [], next: ['Zuckerberg about it'], terms: [], sid: 'x' }); assert.equal(a.phrase, 'Mark Zuckerberg');
  const b = brain.defineLocal({ line: 'Zuckerberg about it', i: 0, prev: ['we spoke to Mark.'], next: [], terms: [], sid: 'x' }); assert.equal(b.phrase, 'Mark Zuckerberg');
});
test('lower-case compounds are passed to the AI with their sentence', async () => {
  store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mbd-'))); let seen = ''; const run = claude.run;
  claude.run = async (p) => { seen = p; return '{"phrase":"phone calls","kind":"phrase","meaning":"Calls made by telephone.","parts":[],"alternatives":[]}'; };
  try { const d = await brain.define({ line: 'answering emails, phone calls, clients', i: 2, prev: [], next: [], terms: [] }); assert.equal(d.phrase, 'phone calls'); assert.ok(seen.includes('>>> answering emails, phone calls, clients')); } finally { claude.run = run; }
});
