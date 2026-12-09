const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { lint, autofix, repairNote } = require('../src/main/answerlint');
const rules = (b, o) => lint(b, o).violations.map((x) => x.rule);
test('a plain spoken reply passes clean', () => {
  assert.deepEqual(rules(['I run the reporting team.', 'Last year we cut report time from three days to four hours.', 'People now spend that time on analysis.']), []);
});
test('catches the usual AI and corporate tells', () => {
  const r = rules(["I'm excited to leverage our robust platform; it drives growth."]); for (const x of ['banned-phrase', 'semicolon']) assert.ok(r.includes(x), x);
  assert.ok(rules(['As an AI I cannot say.']).includes('ai-talk')); assert.ok(rules(['Hello [your name] here.']).includes('placeholder'));
  assert.ok(rules(['**Point one**']).includes('markdown')); assert.ok(rules(['We did it — fast.']).includes('dash')); assert.ok(rules(['I am Gokul, a data lead who builds things.']).includes('formula-opening'));
  assert.ok(rules(['Great question. We moved in March.']).includes('filler-opening'));
});
test('an invented number is flagged, a sourced one is not', () => {
  assert.ok(rules(['Revenue grew 45% last year.'], { sources: 'Revenue grew 12% last year' }).includes('ungrounded-number'));
  assert.ok(!rules(['Revenue grew 12% last year.'], { sources: 'Revenue grew 12% last year' }).includes('ungrounded-number'));
  assert.ok(!rules(['We saved 1,200 hours.'], { sources: 'saved 1200 hours a year' }).includes('ungrounded-number')); // 1,200 and 1200 are the same
  assert.ok(!rules(['A simple example: 100 rupees at 10 percent gives 110.'], { explainer: true, sources: '' }).includes('ungrounded-number')); // teaching examples are not claims about the user
});
test('autofix removes what code can remove, and keeps the words', () => {
  assert.deepEqual(autofix(['Great question! We cut cost — by a lot; then we scaled.', '**Bold** point 🙂']), ['We cut cost, by a lot. Then we scaled.', 'Bold point']);
  assert.equal(lint(autofix(['Sure, we shipped it — on time; no drama.'])).violations.length, 0);
});
test('long sentences and repeated openings are soft warnings, not blockers', () => {
  const l = lint(['We looked at the data and then we talked to the team and then we changed the process and then we measured the result again and again until it was stable for a whole month.']); assert.ok(l.violations.some((x) => x.rule === 'long-sentence') && !l.hard);
  assert.ok(rules(['We shipped it. We tested it. We kept it.']).includes('repeated-opening'));
});
test('repair note lists each problem once, precisely', () => { const n = repairNote(lint(['We grew 45%; robust.'], { sources: '' }).violations); assert.ok(/45/.test(n) && /robust/.test(n) && /semicolon/.test(n)); });
test('end to end: a bad draft is repaired once and the figure check warns when a number cannot be sourced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbg-')); const store = require('../src/main/store'); store.init(dir);
  store.setSettings({ allowWeb: false }); const claude = require('../src/main/claude'); const brain = require('../src/main/brain'); const calls = [];
  const orig = claude.run;
  claude.run = async (prompt) => { calls.push(prompt); const refine = /REFINE:/.test(prompt);
    return JSON.stringify({ beats: refine ? ['We moved the migration to March.', 'It lifted adoption by about a third.'] : ['I will leverage our robust platform — we grew 45%.', 'It was a game-changer.'], key: [], points: [], push: '', missing: [] }); };
  try {
    const out = await brain.answer({ question: 'How did the migration go for you this quarter?', lines: [{ who: 'Them', text: 'How did the migration go?' }] });
    assert.equal(out.repaired, true, 'second pass happened'); assert.equal(calls.length, 2); assert.ok(!/leverage|robust|game-changer|—/.test(out.say), out.say);
    assert.ok(/refine|fix these/i.test(calls[1]));
    // a clean first draft costs exactly one call
    calls.length = 0; claude.run = async (p) => { calls.push(p); return JSON.stringify({ beats: ['We moved it to March.', 'Adoption went up.'], key: [], points: [], push: '', missing: [] }); };
    const ok = await brain.answer({ question: 'And what about the rollout plan after that?', lines: [] }); assert.equal(calls.length, 1); assert.equal(ok.repaired, false);
    // the second pass still invents a number: the user is told to check it
    calls.length = 0; claude.run = async (p) => { calls.push(p); return JSON.stringify({ beats: ['We grew 77% in a year.'], key: [], points: [], push: '', missing: [] }); };
    const bad = await brain.answer({ question: 'What results did the pilot deliver for you overall?', lines: [] }); assert.ok(bad.missing.some((m) => /77%/.test(m)), JSON.stringify(bad.missing));
  } finally { claude.run = orig; }
});
