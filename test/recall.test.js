const test = require('node:test'); const assert = require('node:assert');
const { parseRecall, buildContext } = require('../src/main/recall');
const DAY = 86400000, now = Date.parse('2026-12-08T12:00:00Z');
test('last 30 days', () => { const r = parseRecall('What did we discuss in the last 30 days?', now); assert.equal(r.scope, 'range'); assert(r.to > now); assert(Math.round((new Date(now).setHours(0, 0, 0, 0) - r.from) / DAY) === 30); });
test('30 days back finds a window around that date', () => { const r = parseRecall('what did we discuss 30 days back in that meeting', now); assert.equal(r.scope, 'range'); const mid = new Date(now).setHours(0, 0, 0, 0) - 30 * DAY; assert(r.from < mid && r.to > mid); });
test('a month ago', () => { const r = parseRecall('what did we talk about a month ago', now); assert.equal(r.scope, 'range'); assert(/month/.test(r.label)); });
test('when did we discuss searches all meetings', () => { assert.equal(parseRecall('when did we discuss pricing?', now).scope, 'search'); });
test('unrelated question is not a recall', () => { assert.equal(parseRecall('write a sentence about 3 days ago being sunny', now), null); });
const mk = (id, title, daysAgo, text) => ({ id, title, startedAt: new Date(now - daysAgo * DAY).toISOString(), lines: [{ who: 'Them', text }], notes: { summary: text } });
test('picks the CEO meeting from 30 days ago, not other meetings', () => {
  const sessions = [mk('a', 'Weekly with CEO', 30, 'We agreed the CRM migration moves to March and hiring is paused.'), mk('b', 'Team standup', 29, 'Sprint planning only.'), mk('c', 'Weekly with CEO', 5, 'Budget review.')];
  const q = 'What did we discuss with the CEO 30 days back?'; const r = parseRecall(q, now); const ctx = buildContext(r, { currentLines: [], sessions, digests: [], question: q });
  assert(ctx.includes('CRM migration')); assert(!ctx.includes('Budget review'));
});
test('search ranks by topic across all history', () => {
  const sessions = [mk('a', 'Q1 planning', 90, 'Pricing tiers were debated at length.'), mk('b', 'Standup', 3, 'Nothing about money.')];
  const q = 'when did we discuss pricing?'; const ctx = buildContext(parseRecall(q, now), { currentLines: [], sessions, digests: [], question: q }); assert(ctx.includes('Pricing tiers')); assert(!ctx.includes('Nothing about money'));
});
const { pick } = require('../src/main/recall');
test('summary-only meetings are found by day and by topic', () => {
  const day = (d) => new Date(d).toISOString();
  const sess = [{ id: 'a', title: 'CRM sync', startedAt: day('2026-12-01T10:00:00Z'), notes: { summary: 'CRM migration blocked on data mapping', keyPoints: ['data mapping'] }, lines: [], compacted: true }, { id: 'b', title: 'Pricing', startedAt: day('2026-12-02T10:00:00Z'), notes: { summary: 'Team tier agreed' }, lines: [] }];
  const r = require('../src/main/recall').parseRecall('what did we discuss about CRM', Date.parse('2026-12-08T10:00:00Z'));
  const hit = pick({ scope: 'search', from: 0, to: 9e15, label: 'x' }, { sessions: sess, currentId: null, question: 'what did we discuss about CRM migration' });
  assert.deepEqual(hit.map((s) => s.id), ['a']);
});
