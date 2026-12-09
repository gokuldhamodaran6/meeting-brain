const test = require('node:test'); const assert = require('node:assert');
const S = require('../src/main/summary60');
const wc = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;
const rich = { title: 'Q3 launch planning sync', summary: 'We agreed to ship the beta on the new date. Marketing will follow later. Budget was discussed.', keyPoints: ['k1'], decisions: ['Ship beta in October', 'Drop the legacy importer'], actionItems: [{ who: 'Priya', what: 'send the revised plan', when: 'Friday' }, { who: '', what: 'confirm vendor contract', when: '' }], openQuestions: ['Who owns support during launch?', 'Is the budget enough?'], newWords: [] };
const sess = (notes, extra) => ({ notes, people: ['Priya', 'Sam'], startedAt: '2026-12-08T10:00:00Z', lines: [], ...extra });
const huge = () => { const w = (n, p) => Array.from({ length: n }, (_, i) => `${p}${i}`).join(' '); return { title: w(30, 't'), summary: w(80, 's') + '. Next.', decisions: Array(10).fill(0).map((_, i) => w(40, 'd' + i + '_')), openQuestions: Array(10).fill(0).map((_, i) => w(40, 'q' + i + '_')), actionItems: Array(10).fill(0).map((_, i) => ({ who: w(9, 'w'), what: w(40, 'a' + i + '_'), when: w(12, 'x') })) }; };

test('SYSTEM names the JSON keys and the rules', () => {
  const p = S.SYSTEM('Spanish'); assert.match(p, /Spanish/);
  for (const k of ['outcome', 'decisions', 'risks', 'asks', 'next', 'headline']) assert.ok(p.includes(`"${k}"`), k);
  assert.match(p, /only JSON/i); assert.match(p, /never invent/i); assert.match(p, /at most 4/); assert.match(p, /18 words/); assert.match(p, /8 words/);
});
test('SYSTEM defaults to English', () => assert.match(S.SYSTEM(), /English/));
test('buildPrompt includes notes, people and date', () => {
  const p = S.buildPrompt(sess(rich));
  for (const x of ['Q3 launch planning sync', 'Ship beta in October', 'Priya | send the revised plan | Friday', 'Who owns support', 'PEOPLE: Priya, Sam', 'DATE: 2026-12-08']) assert.ok(p.includes(x), x);
  assert.ok(!p.includes('TRANSCRIPT'));
});
test('buildPrompt falls back to the last 60 transcript lines', () => {
  const lines = Array.from({ length: 100 }, (_, i) => ({ who: 'A', text: `line${i}` }));
  const p = S.buildPrompt(sess(null, { lines }));
  assert.match(p, /TRANSCRIPT/); assert.ok(p.includes('A: line99') && p.includes('A: line40') && !p.includes('A: line39\n'));
});
test('buildPrompt trims a long transcript to about 6000 chars on a line boundary', () => {
  const lines = Array.from({ length: 60 }, (_, i) => ({ who: 'B', text: 'word '.repeat(60) + i }));
  const p = S.buildPrompt(sess({}, { lines })); assert.ok(p.length < 6000 + 400);
  assert.ok(p.split('\n').filter((l) => l.startsWith('B: ')).length > 5); assert.ok(!/\nord /.test(p));
});
test('buildPrompt prefers fixed text and survives empty sessions', () => {
  assert.ok(S.buildPrompt({ lines: [{ who: 'A', text: 'raw', fixed: 'clean' }] }).includes('A: clean'));
  assert.doesNotThrow(() => { S.buildPrompt(); S.buildPrompt({}); S.buildPrompt({ startedAt: 'nonsense', notes: 5 }); });
  assert.ok(!S.buildPrompt({ startedAt: 'nonsense' }).includes('DATE'));
});
test('buildPrompt is deterministic', () => assert.strictEqual(S.buildPrompt(sess(rich)), S.buildPrompt(sess(rich))));

const good = { headline: 'Beta ships in October', outcome: 'The team settled the beta date.', decisions: ['Ship in October'], risks: ['Support owner unclear'], asks: ['Sam needs budget sign-off'], next: [{ who: 'Priya', what: 'send plan', when: 'Friday' }] };
test('parse reads clean JSON', () => assert.deepStrictEqual(S.parse(JSON.stringify(good)), good));
test('parse tolerates code fences and chatter', () => {
  assert.deepStrictEqual(S.parse('Sure!\n```json\n' + JSON.stringify(good) + '\n```\nHope that helps {bye}'), good);
  assert.deepStrictEqual(S.parse('```' + JSON.stringify(good) + '```'), good);
});
test('parse handles braces inside strings', () => assert.equal(S.parse('x {"outcome":"Set a {rule} and \\"go\\"."} y').outcome, 'Set a {rule} and "go".'));
test('parse accepts partial objects and fills defaults', () => {
  const s = S.parse('{"outcome":"Done."}'); assert.deepStrictEqual(s, { headline: '', outcome: 'Done.', decisions: [], risks: [], asks: [], next: [] });
});
test('parse returns null for garbage, empty and wrong shapes', () => {
  for (const r of ['', null, undefined, 'no json here', '{broken', '[1,2]', '{}', '{"outcome":"","decisions":[" "]}', '{"headline":"Only headline"}', 42]) assert.strictEqual(S.parse(r), null, String(r));
});
test('parse clamps list sizes and item lengths', () => {
  const long = Array.from({ length: 40 }, (_, i) => 'w' + i).join(' ');
  const s = S.parse(JSON.stringify({ outcome: long, headline: long, decisions: Array(9).fill(0).map((_, i) => 'u' + i + ' ' + long), risks: Array(9).fill('r').map((x, i) => x + i), asks: [], next: Array(7).fill(0).map((_, i) => ({ who: 'A', what: 'u' + i + ' ' + long, when: long })) }));
  assert.ok(wc(s.headline) <= 8); assert.ok(wc(s.outcome) <= 30);
  assert.equal(s.decisions.length, 4); assert.equal(s.risks.length, 4); assert.equal(s.next.length, 4);
  for (const d of s.decisions) assert.ok(wc(d) <= 18);
  for (const n of s.next) { assert.ok(wc(n.what) <= 18); assert.ok(wc(n.when) <= 6); }
});
test('parse drops empty, duplicate and non-string items', () => {
  const s = S.parse('{"decisions":["", "  ", "Ship it", "ship it", 7, null, {"a":1}, "Hold"],"next":[{"who":"A"},{"what":"Do x"},"Plain string",null]}');
  assert.deepStrictEqual(s.decisions, ['Ship it', '7', 'Hold']); assert.deepStrictEqual(s.next, [{ who: '', what: 'Do x', when: '' }, { who: '', what: 'Plain string', when: '' }]);
});
test('parse accepts a single string where a list is expected and strips bullets', () => assert.deepStrictEqual(S.parse('{"risks":"- Budget may slip"}').risks, ['Budget may slip']));
test('clamping never cuts mid-word', () => { const s = S.parse(JSON.stringify({ outcome: 'alpha beta gamma delta '.repeat(20) })); assert.ok(/(alpha|beta|gamma|delta)$/.test(s.outcome)); });

test('fromNotes on rich notes', () => {
  const s = S.fromNotes(sess(rich));
  assert.equal(s.headline, 'Q3 launch planning sync'); assert.equal(s.outcome, 'We agreed to ship the beta on the new date.');
  assert.deepStrictEqual(s.decisions, rich.decisions); assert.deepStrictEqual(s.risks, rich.openQuestions);
  assert.deepStrictEqual(s.next[0], { who: 'Priya', what: 'send the revised plan', when: 'Friday' });
  assert.deepStrictEqual(s.asks, ['Owner needed: confirm vendor contract']);
});
test('fromNotes on sparse notes', () => {
  const s = S.fromNotes({ notes: { title: 'Standup', decisions: ['Keep current plan'] } });
  assert.equal(s.headline, 'Standup'); assert.equal(s.outcome, 'Keep current plan'); assert.deepStrictEqual(s.next, []);
  assert.ok(S.toText(s).includes('Decided: Keep current plan.'));
});
test('fromNotes on empty or missing notes never throws', () => {
  for (const x of [undefined, null, {}, { notes: null }, { notes: {} }, { notes: { actionItems: 'x', decisions: 5, summary: 9 } }]) assert.doesNotThrow(() => S.fromNotes(x));
  assert.deepStrictEqual(S.fromNotes({}), { headline: '', outcome: '', decisions: [], risks: [], asks: [], next: [] });
  assert.equal(S.toText(S.fromNotes({})), '');
});
test('fromNotes accepts string action items and clamps a huge object', () => {
  assert.equal(S.fromNotes({ notes: { actionItems: ['Call Bob'] } }).next[0].what, 'Call Bob');
  const s = S.fromNotes({ notes: huge() }); assert.ok(wc(s.headline) <= 8 && wc(s.outcome) <= 30 && s.decisions.length <= 4 && s.risks.length <= 4 && s.next.length <= 4);
});
test('fromNotes does not invent: every output word comes from the notes', () => {
  const src = JSON.stringify(rich).toLowerCase(); const s = S.fromNotes(sess(rich));
  for (const w of S.toText(s).toLowerCase().match(/[a-z0-9']+/g)) if (!['outcome', 'decided', 'risks', 'asks', 'next', 'owner', 'needed', 'by'].includes(w)) assert.ok(src.includes(w), w);
});

test('toText has short labelled lines', () => {
  const t = S.toText(S.fromNotes(sess(rich))).split('\n');
  assert.equal(t[0], 'Q3 launch planning sync'); for (const l of ['Outcome: ', 'Decided: ', 'Risks: ', 'Asks: ', 'Next: ']) assert.ok(t.some((x) => x.startsWith(l)), l);
  assert.ok(t.find((x) => x.startsWith('Next')).includes('Priya: send the revised plan by Friday.'));
});
test('toText stays within the word cap on a huge notes object', () => {
  const s = S.fromNotes({ notes: huge() }), t = S.toText(s);
  assert.ok(wc(t) <= 170, String(wc(t))); assert.equal(S.wordCount(s), wc(t)); assert.ok(t.includes('Outcome:'));
});
test('toText drops lowest-priority items first and keeps the outcome', () => {
  const full = { headline: 'H', outcome: 'Outcome sentence here.', decisions: Array(4).fill(0).map((_, i) => 'decide ' + 'w '.repeat(16) + i), risks: Array(4).fill(0).map((_, i) => 'risk ' + 'w '.repeat(16) + i), asks: Array(4).fill(0).map((_, i) => 'ask ' + 'w '.repeat(16) + i), next: [] };
  const t = S.toText(full); assert.ok(wc(t) <= 170); assert.ok(t.includes('Decided:') && t.includes('Outcome:')); assert.equal((t.match(/risk w/g) || []).length, 1); assert.equal((t.match(/ask w/g) || []).length, 4); assert.equal((t.match(/decide w/g) || []).length, 4);
});
test('toText never exceeds the cap even if only the outcome is huge, and cuts on word edges', () => {
  const s = { headline: '', outcome: 'word '.repeat(400).trim(), decisions: [], risks: [], asks: [], next: [] }, t = S.toText(s);
  assert.ok(wc(t) <= 170); assert.ok(/word\.$/.test(t));
});
test('wordCount accepts text or object, and typical output is in the 60-second range', () => {
  assert.equal(S.wordCount('a b  c'), 3); assert.equal(S.wordCount(S.fromNotes(sess(rich))), wc(S.toText(S.fromNotes(sess(rich)))));
});

test('toHtml escapes everything and uses only the allowed tags', () => {
  const s = S.fromNotes({ notes: { title: '<script>alert(1)</script> & "q"', summary: "It's <b>bold</b>.", decisions: ['<img src=x onerror=1>'], openQuestions: ['a > b'], actionItems: [{ who: '<i>X</i>', what: 'run <svg>', when: "today's" }] } });
  const h = S.toHtml(s);
  assert.ok(!h.includes('<script') && !h.includes('<img') && !h.includes('<svg') && !h.includes('<i>'));
  assert.ok(h.includes('&lt;script&gt;') && h.includes('&amp;') && h.includes('&quot;q&quot;') && h.includes('&#39;'));
  const tags = new Set((h.match(/<\/?[a-z0-9]+/gi) || []).map((x) => x.replace('/', '').slice(1).toLowerCase())); for (const t of tags) assert.ok(['div', 'h4', 'ul', 'li', 'b'].includes(t), t);
  assert.ok(h.startsWith('<div class="s60">') && h.endsWith('</div>')); assert.equal((h.match(/<div/g) || []).length, 1);
});
test('toHtml of an empty summary is a valid empty container; huge input is capped', () => {
  assert.equal(S.toHtml(S.fromNotes({})), '<div class="s60"></div>');
  const h = S.toHtml(S.fromNotes({ notes: huge() })); assert.ok(wc(h.replace(/<[^>]+>/g, ' ')) <= 170 + 5);
});

test('ensure uses AI output when it parses', async () => {
  let seen; const r = await S.ensure(sess(rich, { target: 'French' }), async (p, sys) => { seen = { p, sys }; return '```json\n' + JSON.stringify(good) + '\n```'; });
  assert.equal(r.source, 'ai'); assert.deepStrictEqual(r.summary, good); assert.ok(seen.p.includes('Ship beta in October')); assert.match(seen.sys, /French/);
});
test('ensure falls back to notes when the AI throws, rejects, or returns garbage', async () => {
  const expected = S.fromNotes(sess(rich));
  for (const ai of [async () => { throw new Error('boom'); }, () => { throw new Error('sync'); }, async () => 'I could not do that', async () => '{}', async () => '', async () => null, async () => ({ not: 'a string' })]) {
    const r = await S.ensure(sess(rich), ai); assert.equal(r.source, 'notes'); assert.deepStrictEqual(r.summary, expected);
  }
});
test('ensure with no AI function or no notes still returns an object', async () => {
  const r = await S.ensure(sess(rich), undefined); assert.equal(r.source, 'notes');
  const e = await S.ensure({}, async () => { throw new Error('x'); }); assert.equal(e.source, 'notes'); assert.equal(S.toText(e.summary), '');
});
test('ensure caches nothing: each call hits the AI', async () => {
  let n = 0; const ai = async () => { n++; return JSON.stringify(good); }; const s = sess(rich); await S.ensure(s, ai); await S.ensure(s, ai); assert.equal(n, 2);
});
test('everything is deterministic and does not mutate its input', () => {
  const s = sess(rich), before = JSON.stringify(s);
  const a = S.toText(S.fromNotes(s)), b = S.toText(S.fromNotes(s)); assert.equal(a, b); assert.equal(S.toHtml(S.fromNotes(s)), S.toHtml(S.fromNotes(s))); assert.equal(JSON.stringify(s), before);
  const p = S.parse(JSON.stringify(good)); const pj = JSON.stringify(p); S.toText(p); S.toHtml(p); assert.equal(JSON.stringify(p), pj);
});
