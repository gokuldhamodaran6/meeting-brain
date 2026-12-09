const test = require('node:test'); const assert = require('node:assert');
const { detect, Tracker } = require('../src/main/capture');
const WED = Date.parse('2026-12-09T15:00:00Z'); // a Wednesday
const L = (text, extra = {}) => ({ id: 'l' + Math.random().toString(36).slice(2, 7), stream: 'sys', spk: 1, text, ts: WED, t: new Date(WED).toISOString(), ...extra });
const one = (text, who = 'Sam', extra) => { const r = detect(L(text, extra), { who, now: WED }); assert.equal(r.length, 1, text + ' -> ' + JSON.stringify(r)); return r[0]; };
const none = (text, who = 'Sam') => assert.deepEqual(detect(L(text), { who, now: WED }), [], text);

test('first person commitments belong to the speaker, with a clean what and a due date', () => {
  const c = one("I'll send the Zeta budget by Friday.", 'Priya');
  assert.equal(c.kind, 'action'); assert.equal(c.who, 'Priya'); assert.equal(c.what, 'Send the Zeta budget'); assert.equal(c.whenText, 'by Friday'); assert.equal(c.due, '2026-12-11'); assert.ok(c.confidence >= 0.8); assert.ok(c.quote.includes('Zeta'));
  assert.equal(one('I will draft the memo tomorrow').who, 'Sam'); assert.equal(one('I will draft the memo tomorrow').due, '2026-12-10');
  assert.equal(one("Let me follow up with legal on the NDA").what, 'Follow up with legal on the NDA');
  assert.equal(one("I'm going to book the offsite venue next week").due, '2026-12-18');
  assert.equal(one("Okay, I'll circulate the notes after this", 'You').what, 'Circulate the notes after this');
});
test('lineId, stream default speaker and fixed text are used', () => {
  const r = detect({ id: 'x9', stream: 'mic', spk: null, text: 'ill sent the deck', fixed: "I'll send the deck Monday", ts: WED, t: '' }, { now: WED });
  assert.equal(r.length, 1); assert.equal(r[0].who, 'You'); assert.equal(r[0].lineId, 'x9'); assert.equal(r[0].due, '2026-12-14');
  assert.equal(detect({ id: 'y', stream: 'sys', text: "I'll send the deck", ts: WED }, {})[0].who, 'Them');
});
test('requests go to the named addressee, else Unassigned', () => {
  let c = one('Priya, can you review the contract before the board meeting?'); assert.equal(c.who, 'Priya'); assert.equal(c.what, 'Review the contract'); assert.equal(c.whenText, 'before the board meeting'); assert.equal(c.due, null);
  c = one('Please send the deck, Priya.'); assert.equal(c.who, 'Priya');
  c = one('Could you send me the deck tomorrow?'); assert.equal(c.who, 'Unassigned'); assert.equal(c.due, '2026-12-10');
  assert.equal(one('Please update the pricing sheet by Thursday').who, 'Unassigned');
  assert.equal(one('Sam, could you take a look at the contract').who, 'Sam');
});
test('named owners: "Priya will", "Priya, you take"', () => {
  let c = one('Priya will update the deck next week'); assert.equal(c.who, 'Priya'); assert.equal(c.what, 'Update the deck'); assert.equal(c.due, '2026-12-18');
  c = one("Priya, you'll own the vendor follow-up by Friday"); assert.equal(c.who, 'Priya'); assert.equal(c.what, 'Own the vendor follow-up');
  c = one('Priya, you take the Zeta budget'); assert.equal(c.who, 'Priya'); assert.match(c.what, /^Take the Zeta budget/);
  assert.equal(one('Marcus is going to call the bank on Monday').who, 'Marcus');
});
test('we / let\'s become Team and need a concrete verb or a date', () => {
  assert.equal(one("We'll send the proposal by end of month").who, 'Team'); assert.equal(one("We'll send the proposal by end of month").due, '2026-12-31');
  assert.equal(one("Let's schedule a follow-up call").who, 'Team');
  assert.equal(one("Let's meet with Dana Tuesday").due, '2026-12-15');
  none("Let's get started"); none("Let's move on to the next topic"); none('We will have lunch'); none("We'll see how it goes");
});
test('decisions', () => {
  for (const [t, what] of [['We decided to go with vendor B.', 'Go with vendor B'], ["Let's go with vendor B", 'Go with vendor B'], ["We're going with the annual plan", 'Go with the annual plan'], ["We'll go ahead with the London office", 'Go with the London office'], ['The decision is to freeze hiring until Q2', 'Freeze hiring until Q2'], ['Agreed, we ship the beta on the 15th of January', 'Agreed: we ship the beta on the 15th of January'.replace(' on the 15th of January', '')]]) {
    const c = one(t); assert.equal(c.kind, 'decision', t); assert.equal(c.who, 'Team'); if (!t.startsWith('Agreed')) assert.equal(c.what, what, t);
  }
  assert.equal(one('The Q1 budget is approved').what, 'Approved: Q1 budget'); assert.equal(one('Approved, go ahead with the hire').kind, 'decision');
  assert.ok(one('We decided to go with vendor B.').confidence >= 0.8);
});
test('decision negatives: bare agreed, past recap of agreement, questions, hedges', () => {
  none('Agreed.'); none('Agreed, yes'); none('As agreed last week'); none('Did we decide on vendor B?'); none('Should we go with vendor B?'); none('Maybe we should go with vendor B'); none("We haven't decided yet"); none('If we decided to go with vendor B it would cost more');
});
test('open questions', () => {
  let c = one('We need to find out whether legal has signed off'); assert.equal(c.kind, 'question'); assert.equal(c.who, 'Team'); assert.equal(c.what, 'Find out whether legal has signed off');
  c = one('Someone needs to check the pricing before the board meeting'); assert.equal(c.kind, 'question'); assert.equal(c.who, 'Unassigned'); assert.equal(c.whenText, 'before the board meeting');
  c = one('Open question: who approves the vendor contract'); assert.equal(c.kind, 'question'); assert.equal(c.what, 'Who approves the vendor contract');
  c = one('Who owns the vendor contract?'); assert.equal(c.kind, 'question'); assert.equal(c.what, 'Who owns the vendor contract');
  assert.equal(one("who's responsible for the Zeta rollout?").kind, 'question');
  assert.equal(one('We still need to figure out the rollout plan').kind, 'question');
});
test('due phrases', () => {
  const d = (t) => { const c = one(t); return [c.whenText, c.due, c.what]; };
  assert.deepEqual(d("I'll send the report by Friday"), ['by Friday', '2026-12-11', 'Send the report']);
  assert.deepEqual(d("I'll send the report next week"), ['next week', '2026-12-18', 'Send the report']);
  assert.deepEqual(d("I'll send the report by end of month"), ['by end of month', '2026-12-31', 'Send the report']);
  assert.deepEqual(d("I'll send the report tomorrow"), ['tomorrow', '2026-12-10', 'Send the report']);
  assert.deepEqual(d("I'll send the report in 3 days"), ['in 3 days', '2026-12-12', 'Send the report']);
  assert.deepEqual(d("I'll send the report by Dec 15"), ['by Dec 15', '2026-12-15', 'Send the report']);
  assert.deepEqual(d("I'll send the report before the board meeting"), ['before the board meeting', null, 'Send the report']);
  assert.deepEqual(d("By the end of the week I'll send the report"), ['By the end of the week', '2026-12-11', 'Send the report']);
  const c = one("I'll send the report"); assert.equal(c.whenText, ''); assert.equal(c.due, null);
});
test('hedged and hypothetical talk is never an action', () => {
  for (const t of ['Maybe we could send the report next week', 'If we were to hire a CFO we would need a plan', 'I would love to ship it by Friday', "I'd love to visit the London team", 'Someone should probably fix that someday', "I'll probably send it Friday", 'I think I will send it Friday', "I might send the deck", 'Hopefully I will finish by Friday', 'We could send the proposal on Monday', "I'll send it if the budget is approved", 'Ideally we would launch in March']) none(t);
});
test('past tense and reports are not actions', () => {
  for (const t of ['I sent it yesterday', 'I already sent the budget to Priya', 'We sent the proposal last week', 'Priya sent the deck on Monday', 'I have sent it', 'She said she will send it']) none(t);
});
test('questions and chatter directed at the room are not actions', () => {
  for (const t of ['Can you hear me?', 'Can you see my screen?', 'Could you repeat that?', 'Can you explain the pricing model?', 'Please hold on a second', 'Can you give me a minute?', 'Will you be at the offsite?', 'Let me share my screen', 'Let me know if you have questions', 'Let me think about that', "I'll be honest, it was a hard quarter", 'Will I send the report?']) none(t);
});
test('speech-recognition noise: bare "ill", repeated words, fillers, curly apostrophes', () => {
  none('ill send the report Friday'); none('Ill send the budget tomorrow');
  assert.equal(one("I'll I'll send the budget by Friday").what, 'Send the budget');
  assert.equal(one('um I will uh send the budget tomorrow').what, 'Send the budget');
  assert.equal(one('I’ll send the budget tomorrow').what, 'Send the budget');
  assert.equal(one("Yeah, sure, I'll update the roadmap by Monday").what, 'Update the roadmap');
});
test('what is clean: verb first, sentence case, no trailing punctuation, <= 120 chars', () => {
  const c = one("I'll send the Zeta budget by Friday, ok?"); assert.equal(c.what, 'Send the Zeta budget');
  const long = one("I'll send " + 'the very detailed quarterly planning document for every region '.repeat(5) + 'by Friday');
  assert.ok(long.what.length <= 120 && /^Send/.test(long.what) && !/[ ,.]$/.test(long.what));
  assert.equal(one("I'll just go ahead and email the signed contract to Dana").what, 'Email the signed contract to Dana');
  assert.equal(one("I'll try to finish the audit by Thursday").what, 'Finish the audit');
  none("I'll send it"); none("I'll send"); none('I need to go');
});
test('several commitments in one line each become a candidate', () => {
  const r = detect(L("I'll send the notes in 3 days and Sam will book the room Dec 15"), { who: 'Priya', now: WED });
  assert.deepEqual(r.map((c) => [c.who, c.what, c.due]), [['Priya', 'Send the notes', '2026-12-12'], ['Sam', 'Book the room', '2026-12-15']]);
});
test('precision: 30 ordinary sentences produce zero candidates', () => {
  const block = ["Good morning everyone, thanks for joining.", "Can everyone see the slides?", "Hi Priya, how was your weekend?", "The quarter was really strong for the EMEA team.", "Revenue grew twelve percent over last year.", "I was in Berlin last week meeting customers.", "We talked to the vendor on Tuesday.", "That is a great question.", "I don't know the answer to that.", "What do you think about the timeline?", "The deck is on the shared drive.", "Honestly the onboarding flow feels slow.", "We shipped the beta in October.", "Sam sent the invoice yesterday.", "I agree with that point.", "It depends on the budget.", "Sorry, you are on mute.", "Thanks, that is helpful.", "Let's get started.", "Let me know if you have questions.", "Can you hear me okay?", "I think the numbers look fine.", "We could look at pricing again at some point.", "Marketing has been busy with the launch.", "How many seats did we sign last month?", "The customer was happy with the demo.", "I'll be honest, I was surprised.", "We will see what happens.", "Is that the latest version?", "Okay, next slide please."];
  assert.equal(block.length, 30);
  for (const s of block) assert.deepEqual(detect(L(s), { who: 'Sam', now: WED }), [], s);
});
const MEETING = [
  ['Priya', "Good morning, let's get started."], ['Priya', "I'll send the Zeta budget by Friday."], ['Sam', "Can you hear me?"], ['Sam', 'We decided to go with vendor B.'],
  ['Priya', 'Yes I will send the Zeta budget, I mean by end of week.'], ['Dana', 'Who owns the vendor contract?'], ['Sam', "Let's go with vendor B."], ['Dana', "Maybe we could hire a CFO someday."],
  ['Sam', 'Dana, can you review the vendor contract before the board meeting?'], ['Dana', "Sure, I'll review the vendor contract."], ['Sam', 'We need to find out whether legal has signed off.'], ['Priya', 'Thanks everyone.'],
];
const run = () => { const t = new Tracker(), added = []; MEETING.forEach(([who, text], i) => added.push(t.add(L(text, { id: 'm' + i }), { who, now: WED }))); return { t, added }; };
test('tracker: new candidates only, restatements merged, nothing duplicated', () => {
  const { t, added } = run(), items = t.list();
  assert.deepEqual(items.map((i) => i.id), items.map((_, k) => 'c' + (k + 1)));
  assert.equal(items.filter((i) => i.kind === 'action' && i.who === 'Priya').length, 1); assert.equal(items.filter((i) => i.kind === 'decision').length, 1);
  assert.equal(added[4].length, 0, 'restated promise returns nothing new'); assert.equal(added[6].length, 0, 'restated decision returns nothing new');
  const budget = items.find((i) => /Zeta budget/.test(i.what)); assert.equal(budget.mentions, 2); assert.equal(budget.due, '2026-12-11');
  assert.equal(items.filter((i) => i.who === 'Dana' && /vendor contract/.test(i.what) && i.kind === 'action').length, 1);
  assert.equal(items.length, 5); // action x2 (Priya, Dana), decision, 2 questions
});
test('tracker: a later restatement fills in a missing date and an unassigned owner', () => {
  const t = new Tracker(); t.add(L('Please update the pricing sheet', { id: 'a' }), { who: 'Sam', now: WED });
  assert.equal(t.list()[0].who, 'Unassigned'); assert.equal(t.list()[0].due, null);
  assert.equal(t.add(L('Priya will update the pricing sheet by Thursday', { id: 'b' }), { who: 'Sam', now: WED }).length, 0);
  const i = t.list()[0]; assert.equal(i.who, 'Priya'); assert.equal(i.due, '2026-12-10'); assert.equal(i.whenText, 'by Thursday');
});
test('tracker: different people or different things are not merged', () => {
  const t = new Tracker(); t.add(L("I'll send the Zeta budget by Friday"), { who: 'Priya', now: WED }); t.add(L("I'll send the Zeta budget by Friday"), { who: 'Sam', now: WED }); t.add(L("I'll send the Orion contract by Friday"), { who: 'Priya', now: WED });
  assert.equal(t.list().length, 3);
});
test('tracker: dismiss, confirm and edit', () => {
  const { t } = run(); const a = t.list().find((i) => i.kind === 'action' && i.who === 'Priya');
  assert.equal(t.dismiss(a.id).status, 'dismissed'); assert.equal(t.add(L("I'll send the Zeta budget by Friday"), { who: 'Priya', now: WED }).length, 0, 'a dismissed item does not come back');
  assert.equal(t.list().length, 5); assert.equal(t.list().find((i) => i.id === a.id).status, 'dismissed');
  const d = t.list().find((i) => i.kind === 'decision'); assert.equal(t.confirm(d.id).status, 'confirmed');
  const e = t.list().find((i) => i.who === 'Dana' && i.kind === 'action');
  const r = t.edit(e.id, { who: 'Dana Lee', what: 'review the vendor contract and redlines.', whenText: 'by Monday' });
  assert.equal(r.who, 'Dana Lee'); assert.equal(r.what, 'Review the vendor contract and redlines'); assert.equal(r.due, '2026-12-14');
  assert.equal(t.edit(e.id, { whenText: 'before the board meeting' }).due, null); assert.equal(t.edit(e.id, { whenText: 'Dec 20' }).due, '2026-12-20');
  assert.equal(t.dismiss('nope'), null); assert.equal(t.confirm('nope'), null); assert.equal(t.edit('nope', {}), null);
});
test('tracker: toNotes has the meeting-notes shape and skips dismissed items', () => {
  const { t } = run(); let n = t.toNotes();
  assert.deepEqual(Object.keys(n).sort(), ['actionItems', 'decisions', 'openQuestions']);
  assert.deepEqual(n.actionItems[0], { who: 'Priya', what: 'Send the Zeta budget', when: 'by Friday' });
  assert.equal(n.actionItems.length, 2); assert.deepEqual(n.decisions, ['Go with vendor B']); assert.equal(n.openQuestions.length, 2);
  t.dismiss(t.list()[0].id); n = t.toNotes(); assert.equal(n.actionItems.length, 1);
  assert.deepEqual(new Tracker().toNotes(), { actionItems: [], decisions: [], openQuestions: [] });
});
test('tracker: low-confidence items stay out of the notes until confirmed', () => {
  const t = new Tracker(); t.add(L("We'll send the follow-up"), { who: 'Sam', now: WED }); // team, strong verb, no date -> 0.65
  assert.equal(t.list().length, 1); t.list()[0].confidence = 0.5; t.items[0].confidence = 0.5;
  assert.equal(t.toNotes().actionItems.length, 0); t.confirm(t.list()[0].id); assert.equal(t.toNotes().actionItems.length, 1);
});
