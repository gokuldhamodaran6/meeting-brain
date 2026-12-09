const test = require('node:test'); const assert = require('node:assert');
const X = require('../src/main/exec');
const WED = Date.parse('2026-12-09T15:00:00Z'); // a Wednesday
test('due dates are read relative to the day they were said', () => {
  const d = (t) => X.parseDue(t, WED);
  assert.equal(d('by Friday'), '2026-12-11'); assert.equal(d('Monday'), '2026-12-14'); assert.equal(d('next Monday'), '2026-12-14'); assert.equal(d('tomorrow'), '2026-12-10');
  assert.equal(d('end of month'), '2026-12-31'); assert.equal(d('in 3 days'), '2026-12-12'); assert.equal(d('Dec 15'), '2026-12-15'); assert.equal(d('15th of January'), '2027-01-15');
  assert.equal(d('end of the week'), '2026-12-11'); assert.equal(d('next week'), '2026-12-18'); assert.equal(d('2027-02-03'), '2027-02-03'); assert.equal(d('when ready'), null); assert.equal(d(''), null);
});
const S = (id, day, who, what, when, extra = {}) => ({ id, title: 'Review ' + id, startedAt: `2026-11-${day}T10:00:00Z`, people: [who], notes: { summary: 'sum ' + id, decisions: ['Go with vendor B'], actionItems: [{ who, what, when }] }, ...extra });
test('the same promise in two meetings is one open item that is marked as slipping', () => {
  const items = X.collect([S('a', '03', 'Priya Raman', 'Send the Zeta budget', 'Friday'), S('b', '17', 'Priya Raman', 'send the Zeta budget', 'next week')]);
  assert.equal(items.length, 1); assert.equal(items[0].mentions, 2); const o = X.open(items, {}, WED); assert.ok(o[0].slipping); assert.ok(o[0].overdue); assert.equal(o[0].due, '2026-11-06');
});
test('done items leave the list, overdue comes first', () => {
  const items = X.collect([S('a', '03', 'Ann', 'Hire a CFO', 'Friday'), S('b', '30', 'Bob', 'Ship the pilot', 'Dec 20'), S('c', '30', 'Cy', 'Call the bank', 'Dec 10')]);
  let o = X.open(items, {}, WED); assert.deepEqual(o.map((i) => i.who), ['Ann', 'Cy', 'Bob']); assert.ok(o[0].overdue && o[1].dueSoon && !o[2].dueSoon);
  o = X.open(items, { done: { [items[0].id]: { at: 'x' } } }, WED); assert.equal(o.length, 2);
});
test('people are merged by first name only when unambiguous, and a person card shows open items', () => {
  const ss = [S('a', '03', 'Priya Raman', 'Send budget', 'Friday'), S('b', '10', 'Priya', 'Review deck', 'Monday', { lines: [{ who: 'Priya', text: 'hello' }] }), S('c', '12', 'Mark Cuban', 'x', 'Friday'), S('d', '13', 'Mark Zuckerberg', 'y', 'Friday')];
  const ps = X.people(ss).map((p) => p.name).sort(); assert.deepEqual(ps, ['Mark Cuban', 'Mark Zuckerberg', 'Priya Raman']);
  const c = X.person('Priya', ss, X.collect(ss), {}, WED); assert.equal(c.name, 'Priya Raman'); assert.equal(c.meetings, 2); assert.equal(c.open.length, 2); assert.equal(c.decisions[0].text, 'Go with vendor B');
});
test('weekly digest and brief context', () => {
  const ss = [S('a', '03', 'Ann', 'Hire a CFO', 'Friday'), S('b', '30', 'Priya Raman', 'Send budget', 'Dec 10')]; const items = X.collect(ss);
  const w = X.weekly(ss, items, {}, WED, 14); assert.equal(w.meetings, 1); assert.equal(w.decisions.length, 1); assert.equal(w.overdue.length, 1); assert.equal(w.dueSoon.length, 1);
  const b = X.briefContext('Prep for call with Priya tomorrow', ss, items, {}, WED); assert.ok(b.includes('Priya Raman') && b.includes('Send budget') && b.includes('due 2026-12-10'));
  assert.equal(X.briefContext('Nothing here', ss, items, {}, WED), '');
});
