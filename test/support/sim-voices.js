// Synthetic speaker embeddings for benchmarking diarisation without audio.
// Mimics a one-microphone room: every voice shares a big common component (the room and microphone),
// each person adds a smaller personal part, and every short clip adds noise.
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const unit = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map((x) => x / s); };
function world({ seed = 1, speakers = 4, dim = 96, common = 0.837, personal = 0.447, noise = 0.316 } = {}) {
  const r = rng(seed); const u = unit(Array.from({ length: dim }, () => gauss(r)));
  const centers = Array.from({ length: speakers }, () => unit(Array.from({ length: dim }, () => gauss(r))));
  const clip = (s, quality = 1) => unit(Array.from({ length: dim }, (_, i) => common * u[i] + personal * centers[s][i] + (noise / quality) * gauss(r) / Math.sqrt(dim)));
  // a meeting: people take turns, the same person often keeps talking, clips are 1 to 7 seconds
  function meeting(n = 80, stay = 0.55) { const out = []; let cur = Math.floor(r() * speakers);
    for (let i = 0; i < n; i++) { if (r() > stay) cur = Math.floor(r() * speakers); const sec = 1 + r() * 6; out.push({ truth: cur, emb: clip(cur, sec < 2 ? 0.7 : 1), sec }); } return out; }
  return { meeting, clip, centers };
}
// accuracy after matching each real person to ONE cluster (greedy, largest overlap first), so splitting one person into many counts as errors
function score(truth, pred) {
  const cnt = new Map(); truth.forEach((t, i) => { const p = pred[i]; if (p == null) return; const k = t + '|' + p; cnt.set(k, (cnt.get(k) || 0) + 1); });
  const pairs = [...cnt].map(([k, v]) => ({ t: k.split('|')[0], p: k.split('|')[1], v })).sort((x, y) => y.v - x.v); const ut = new Set(), up = new Set(); let ok = 0;
  for (const q of pairs) { if (ut.has(q.t) || up.has(q.p)) continue; ut.add(q.t); up.add(q.p); ok += q.v; }
  return { accuracy: ok / truth.length, clusters: new Set(pred.filter((x) => x != null)).size };
}
module.exports = { world, score, rng };
