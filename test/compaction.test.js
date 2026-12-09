const test = require('node:test'); const assert = require('node:assert');
const C = require('../src/main/compaction');
const NOW = Date.parse('2027-12-08T00:00:00Z'); const ago = (d) => new Date(NOW - d * 86400000).toISOString();
test('plan moves only meetings older than 30 days, and asks for notes first when missing', () => {
  const mk = (id, d, extra = {}) => ({ id, startedAt: ago(d), lines: [{}, {}], notes: { summary: 's' }, ...extra });
  const p = C.plan([mk('new', 5), mk('mid', 45), mk('nonotes', 60, { notes: null }), mk('done', 90, { archived: true })], NOW);
  assert.deepEqual(p.move.sort(), ['mid', 'nonotes']); assert.deepEqual(p.needNotes, ['nonotes']);
});
