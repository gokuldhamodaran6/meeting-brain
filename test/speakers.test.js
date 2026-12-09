const test = require('node:test'); const assert = require('node:assert'); const { SpeakerBook } = require('../src/main/speakers');
const { world, score } = require('./support/sim-voices');
function run(opts, n = 80) {
  const w = world(opts), m = w.meeting(n), b = new SpeakerBook(); m.forEach((c) => b.assign(c.emb, c.sec));
  return { b, m, ...score(m.map((c) => c.truth), b.labels) };
}
test('separates two to six voices on a typical meeting', () => {
  for (const sp of [2, 3, 4, 6]) { let tot = 0; for (let seed = 1; seed <= 8; seed++) tot += run({ seed, speakers: sp, dim: 96 }).accuracy; assert.ok(tot / 8 > 0.9, `${sp} people: ${(tot / 8).toFixed(3)}`); }
});
test('a first-time voice gets a new number and old numbers stay put', () => {
  const w = world({ seed: 4, speakers: 3, dim: 96 }), m = w.meeting(60), b = new SpeakerBook();
  const first = []; m.forEach((c, i) => { b.assign(c.emb, c.sec); if (i === 39) first.push(...b.labels); });
  const agree = first.filter((l, i) => l === b.labels[i]).length / first.length; assert.ok(agree > 0.85, 'labels stable ' + agree);
});
test('short clips do not make a new person', () => {
  const w = world({ seed: 2, speakers: 2, dim: 96 }), m = w.meeting(50), b = new SpeakerBook(); m.forEach((c) => b.assign(c.emb, c.sec));
  const n = b.count; b.assign(w.clip(0), 0.4); assert.equal(b.count, n); assert.notEqual(b.labels[b.labels.length - 1], undefined);
});
test('a named voice is remembered and recognised next meeting', () => {
  const w = world({ seed: 5, speakers: 3, dim: 96 }), m = w.meeting(60), a = new SpeakerBook(); m.forEach((c) => a.assign(c.emb, c.sec));
  const who0 = m[0].truth, lab = a.labels[0], v = a.setName(lab, 'Priya'); assert.equal(v.name, 'Priya');
  const b = new SpeakerBook(); b.reset([v]); const m2 = w.meeting(60); m2.forEach((c) => b.assign(c.emb, c.sec));
  const idx = m2.findIndex((c) => c.truth === who0), nm = b.names(); assert.equal(nm[b.labels[idx]], 'Priya');
});
test('naming nothing returns null', () => { const b = new SpeakerBook(); assert.equal(b.setName(0, '  '), null); });
test('a missing embedding never throws', () => { const b = new SpeakerBook(); assert.doesNotThrow(() => { b.assign(null, 3); b.assign(undefined, 1); }); });
