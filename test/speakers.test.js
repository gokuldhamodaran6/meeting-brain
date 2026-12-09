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
test('boardroom: 12 and 16 people in a noisy room', () => {
  for (const [sp, floor] of [[12, 0.93], [16, 0.9]]) { let tot = 0; for (let seed = 1; seed <= 6; seed++) tot += run({ seed, speakers: sp, dim: 96, common: 0.82, personal: 0.42, noise: 0.5 }, 220).accuracy; assert.ok(tot / 6 > floor, `${sp} people: ${(tot / 6).toFixed(3)}`); }
});
test('a two-hour meeting stays fast and accurate', () => {
  const w = world({ seed: 2, speakers: 12, dim: 512, noise: 0.5 }), m = w.meeting(1500, 0.45), b = new SpeakerBook(); let worst = 0;
  m.forEach((c, i) => { const t = process.hrtime.bigint(); b.assign(c.emb, c.sec); if (i > 1000) worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6); });
  assert.ok(worst < 120, 'worst ms ' + worst.toFixed(0)); assert.ok(score(m.map((c) => c.truth), b.labels).accuracy > 0.93);
});
test('a head-count from the user is respected and a noisy clip does not make a person', () => {
  const w = world({ seed: 3, speakers: 6, dim: 96 }), m = w.meeting(120), b = new SpeakerBook({ expected: 6 }); m.forEach((c) => b.assign(c.emb, c.sec)); assert.ok(b.count <= 6);
  const n = b.count; b.assign(w.clip(1, 0.2), 4, -3); assert.equal(b.count, n);
});
test('people who speak only a few times in a big meeting are still found', () => {
  const { rng } = require('./support/sim-voices'); let found = 0, total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const sp = 12, w = world({ seed, speakers: sp, common: 0.82, personal: 0.42, noise: 0.5 }), r = rng(seed * 99), wt = Array.from({ length: sp }, (_, i) => 1 / (i + 1) ** 1.3), tot = wt.reduce((a, b) => a + b, 0), truth = [], b = new SpeakerBook(); let cur = 0;
    for (let i = 0; i < 160; i++) { if (r() > 0.4) { let x = r() * tot; cur = 0; while (x > wt[cur]) { x -= wt[cur]; cur++; } } const sec = 1.5 + r() * 5; truth.push(cur); b.assign(w.clip(cur, sec < 2.5 ? 0.7 : 1), sec); }
    const cnt = {}; truth.forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; });
    for (const t of Object.keys(cnt)) { if (cnt[t] > 4 || cnt[t] < 2) continue; total++; const mine = truth.map((x, i) => (x === +t ? b.labels[i] : null)).filter((x) => x != null); const l = mine.sort((a, c) => mine.filter((v) => v === a).length - mine.filter((v) => v === c).length).pop(); const owners = truth.filter((x, i) => b.labels[i] === l); if (owners.filter((x) => x === +t).length >= owners.length * 0.5) found++; }
  }
  assert.ok(total > 5 && found / total > 0.65, `rare speakers found ${found}/${total}`);
});
