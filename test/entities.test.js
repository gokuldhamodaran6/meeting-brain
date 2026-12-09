const test = require('node:test'); const assert = require('node:assert');
const { EntityBook, spans, spanAround } = require('../src/main/entities');
const S = (id, day, lines) => ({ id, title: 'Meeting ' + id, startedAt: `2026-11-${day}T10:00:00Z`, lines: lines.map((t) => ({ who: 'Them', text: t })) });
test('full names are found as one phrase', () => {
  assert.deepEqual(spans('We spoke to Mark Zuckerberg about Meta and NVIDIA yesterday').map((x) => x.name), ['Mark Zuckerberg', 'Meta', 'NVIDIA']);
  assert.deepEqual(spans('Bank of America deal closed').map((x) => x.name), ['Bank of America']);
  assert.deepEqual(spans('Okay so tell me about it').map((x) => x.name), []);
});
test('clicking either part of a name gives the whole name', () => {
  const t = 'I met Mark Zuckerberg last week'; const toks = t.split(' ');
  for (const w of ['Mark', 'Zuckerberg']) { const sp = spanAround(t, toks.indexOf(w), null); assert.equal(sp.phrase, 'Mark Zuckerberg'); assert.equal(sp.from, 2); assert.equal(sp.to, 3); }
});
test('a name from a meeting 30 days ago is recognised when only part of it is said', () => {
  const b = EntityBook.build([S('a', '01', ['We should invite Priya Raman to the review', 'Priya Raman owns the Zeta migration'])]);
  const hit = b.find('Priya'); assert.equal(hit.partOf, 'Priya Raman'); assert.equal(hit.meetings.length, 1); assert.ok(hit.snips[0].t.includes('Priya Raman'));
  const sp = spanAround('did Priya send the numbers', 1, b); assert.equal(sp.phrase, 'Priya'); assert.equal(spanAround('is Priya Raman there', 2, b).source, 'name');
  assert.deepEqual(spans('Did Mark Zuckerberg send it').map((x) => x.name), ['Mark Zuckerberg']);
});
test('two different people sharing a first name are reported as ambiguous, not guessed', () => {
  const b = EntityBook.build([S('a', '01', ['Mark Zuckerberg joined', 'then Mark Cuban joined'])]);
  const hit = b.find('Mark'); assert.ok(hit.ambiguous); assert.deepEqual(hit.candidates.map((c) => c.name).sort(), ['Mark Cuban', 'Mark Zuckerberg']);
});
test('adding the same meeting twice does not double count, new lines are added', () => {
  const s = S('a', '01', ['Talk to Jensen Huang']); const b = new EntityBook(); b.addMeeting(s); b.addMeeting(s);
  assert.equal(b.find('Jensen Huang').n, 1); s.lines.push({ who: 'Them', text: 'Jensen Huang agreed' }); b.addMeeting(s); assert.equal(b.find('Jensen Huang').n, 2);
  const again = new EntityBook(JSON.parse(JSON.stringify(b))); again.addMeeting(s); assert.equal(again.find('Jensen Huang').n, 2);
});
test('sentence-start words and months are not names', () => {
  assert.deepEqual(spans('Today we start. Yesterday was Monday in November').map((x) => x.name), []);
});
