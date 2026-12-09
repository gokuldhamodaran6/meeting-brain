const { world, score, rng } = require('./support/sim-voices'); const { SpeakerBook } = require('../src/main/speakers');
function run(opts, sp, seed) { const w = world({ seed, speakers: sp, common: 0.82, personal: 0.42, noise: 0.5 }), r = rng(seed * 99);
  // board style: weights fall off steeply, so the last few people speak only 2-4 times in the whole meeting
  const wt = Array.from({ length: sp }, (_, i) => 1 / (i + 1) ** 1.3), tot = wt.reduce((a, b) => a + b, 0); const truth = [], emb = []; let cur = 0;
  for (let i = 0; i < 160; i++) { if (r() > 0.4) { let x = r() * tot; cur = 0; while (x > wt[cur]) { x -= wt[cur]; cur++; } } const sec = 1.5 + r() * 5; truth.push(cur); emb.push({ e: w.clip(cur, sec < 2.5 ? 0.7 : 1), sec }); }
  const b = new SpeakerBook(opts); emb.forEach((c) => b.assign(c.e, c.sec));
  const rare = new Set(); const cnt = {}; truth.forEach((t) => cnt[t] = (cnt[t] || 0) + 1); Object.keys(cnt).forEach((k) => { if (cnt[k] <= 4) rare.add(+k); });
  let okRare = 0, nRare = 0; const s = score(truth, b.labels); truth.forEach((t, i) => { if (rare.has(t)) nRare++; });
  // a rare person counts as found when most of their clips share one label that no other person owns
  const owner = {}; truth.forEach((t, i) => { const l = b.labels[i]; owner[l] = owner[l] || {}; owner[l][t] = (owner[l][t] || 0) + 1; });
  rare.forEach((t) => { const mine = truth.map((x, i) => x === t ? b.labels[i] : null).filter((x) => x != null); const mode = mine.sort((a, c) => mine.filter((v) => v === a).length - mine.filter((v) => v === c).length).pop(); const o = owner[mode]; const top = Object.keys(o).sort((a, c) => o[c] - o[a])[0]; if (+top === t) okRare++; });
  return { acc: s.accuracy, rare: rare.size ? okRare / rare.size : 1, nrare: rare.size };
}
// node test/bench-rare.js : board-style meetings where the last few people speak only a handful of times.
for (const [name, o] of [['minCluster 3 (now)', {}], ['minCluster 2', { minCluster: 2 }], ['minCluster 1', { minCluster: 1 }]]) { let a = 0, r = 0, n = 0; for (let seed = 1; seed <= 30; seed++) for (const sp of [10, 14]) { const x = run(o, sp, seed); a += x.acc; r += x.rare; n++; } console.log(name.padEnd(20), 'overall', (a / n * 100).toFixed(1) + '%', 'rare speakers found', (r / n * 100).toFixed(0) + '%'); }
