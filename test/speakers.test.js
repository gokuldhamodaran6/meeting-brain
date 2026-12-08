const test = require('node:test'); const assert = require('node:assert'); const { SpeakerBook } = require('../src/main/speakers');
const vec = (k) => Array.from({ length: 16 }, (_, i) => (i === k ? 1 : 0.02));
test('known voices are recognised in a new meeting', () => {
  const a = new SpeakerBook(); a.assign(vec(1), 3); a.assign(vec(5), 3); const v = a.setName(1, 'Priya'); assert.equal(v.name, 'Priya');
  const b = new SpeakerBook(); b.reset([v]); const idx = b.assign(vec(5), 3); assert.equal(idx, 0); assert.equal(b.names()[0], 'Priya');
  const other = b.assign(vec(9), 3); assert.equal(other, 1); assert.equal(b.names()[1], undefined);
});
test('naming nothing returns null', () => { const a = new SpeakerBook(); a.assign(vec(2), 3); assert.equal(a.setName(0, '  '), null); });
