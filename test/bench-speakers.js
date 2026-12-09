// node test/bench-speakers.js : compares the old and new speaker identification on synthetic one-microphone rooms.
const { world, score } = require('./support/sim-voices');
const NEW = require('../src/main/speakers').SpeakerBook; const OLD = require(process.env.OLD || '/tmp/speakers.old.js').SpeakerBook;
function run(Book, opts, w, n) {
  const m = w.meeting(n), b = new Book(opts), pred = [];
  m.forEach((c) => { const i = b.assign(c.emb, c.sec); pred.push(i == null ? null : i); });
  // final answer after merges
  const final = b.labels && b.labels.length === m.length ? b.labels : pred;
  return { ...score(m.map((c) => c.truth), final), speakers: w.centers.length };
}
const profiles = { easy: { common: 0.837, personal: 0.447, noise: 0.316 }, medium: { common: 0.8, personal: 0.45, noise: 0.45 }, hard: { common: 0.84, personal: 0.4, noise: 0.5 } };
for (const [name, p] of Object.entries(profiles)) for (const sp of [2, 4, 6]) {
  const agg = { old: [0, 0], neu: [0, 0] }; const N = 40;
  for (let seed = 1; seed <= N; seed++) { const w = world({ seed, speakers: sp, ...p }); const o = run(OLD, {}, w, 80), nn = run(NEW, {}, world({ seed, speakers: sp, ...p }), 80); agg.old[0] += o.accuracy; agg.old[1] += Math.abs(o.clusters - sp); agg.neu[0] += nn.accuracy; agg.neu[1] += Math.abs(nn.clusters - sp); }
  console.log(`${name.padEnd(6)} ${sp} people  old: acc ${(agg.old[0] / N * 100).toFixed(1)}% off-by ${(agg.old[1] / N).toFixed(1)} | new: acc ${(agg.neu[0] / N * 100).toFixed(1)}% off-by ${(agg.neu[1] / N).toFixed(1)}`);
}
