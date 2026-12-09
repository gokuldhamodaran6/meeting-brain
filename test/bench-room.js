// node test/bench-room.js : boardroom-size, noisy meetings (8-20 people) on synthetic voices.
const { world, score } = require('./support/sim-voices'); const { SpeakerBook } = require('../src/main/speakers');
const profiles = { quiet: { common: 0.837, personal: 0.447, noise: 0.316 }, noisy: { common: 0.82, personal: 0.42, noise: 0.5 }, loud: { common: 0.84, personal: 0.4, noise: 0.6 } };
const N = +process.env.N || 25, T = +process.env.T || 200; const out = {};
for (const [name, p] of Object.entries(profiles)) for (const sp of [8, 12, 16, 20]) {
  let acc = 0, off = 0, ms = 0, worst = 0;
  for (let seed = 1; seed <= N; seed++) { const w = world({ seed, speakers: sp, ...p }), m = w.meeting(T, 0.45), b = new SpeakerBook(process.env.EXP ? { expected: sp } : {});
    m.forEach((c) => { const t = process.hrtime.bigint(); b.assign(c.emb, c.sec); const d = Number(process.hrtime.bigint() - t) / 1e6; ms += d; worst = Math.max(worst, d); });
    const s = score(m.map((c) => c.truth), b.labels); acc += s.accuracy; off += Math.abs(s.clusters - new Set(m.map((c) => c.truth)).size); }
  console.log(`${name.padEnd(5)} ${String(sp).padStart(2)} people: acc ${(acc / N * 100).toFixed(1)}%  people-count off by ${(off / N).toFixed(1)}  ${(ms / N / T).toFixed(1)}ms/clip worst ${worst.toFixed(0)}ms`);
}
