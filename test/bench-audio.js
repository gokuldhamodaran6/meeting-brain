// node test/bench-audio.js : noise reduction and voice detection on synthetic speech in six kinds of noise.
const { Denoiser } = require('../src/renderer/dsp'); const { voice, noise, mix } = require('./support/sim-audio'); const { VoiceGate } = require('../src/renderer/vad');
const kinds = ['white', 'pink', 'fan', 'hum', 'keys', 'babble'], snrs = [20, 10, 5, 0], C = 1024;
function chunks(x) { const out = []; for (let i = 0; i + C <= x.length; i += C) out.push(x.subarray(i, i + C)); return out; }
function oldVad(ch, floorInit = 0.004) { let floor = floorInit; return ch.map((f) => { let s = 0; for (const v of f) s += v * v; const r = Math.sqrt(s / f.length); const voiced = r > Math.max(0.012, floor * 3.2); if (!voiced) floor = floor * 0.97 + r * 0.03; return voiced; }); }
function f1(truth, pred) { let tp = 0, fp = 0, fn = 0; truth.forEach((t, i) => { if (t === null) return; if (t && pred[i]) tp++; else if (!t && pred[i]) fp++; else if (t && !pred[i]) fn++; }); const p = tp / Math.max(1, tp + fp), r = tp / Math.max(1, tp + fn); return { f1: 2 * p * r / Math.max(1e-9, p + r), fpr: fp / Math.max(1, truth.filter((t) => t === false).length) }; }
const amp = +process.env.AMP || 1; let tot = { oldF: 0, newF: 0, oldFp: 0, newFp: 0, gain: 0, n: 0 };
console.log('noise   SNR   old VAD F1/false  new VAD F1/false   denoiser SNR gain');
for (const k of kinds) for (const snr of snrs) {
  let a = { oldF: 0, newF: 0, oldFp: 0, newFp: 0, gain: 0 }; const S = 4;
  for (let s = 1; s <= S; s++) {
    const v0 = voice(8, { seed: s * 3, f0: 100 + s * 25 }), PAD = 6 * 16000, v = { x: new Float32Array(v0.x.length + 2 * PAD), mask: new Uint8Array(v0.x.length + 2 * PAD) }; v.x.set(v0.x, PAD); v.mask.set(v0.mask, PAD); for (let i = 0; i < v.x.length; i++) v.x[i] *= amp; // 6 s of room noise, 8 s of talking, 6 s of room noise
    const nz = noise(k, 20, { seed: s + 20 }), y = mix(v, nz, snr), cs = chunks(y);
    const truth = cs.map((_, i) => { let m = 0; for (let j = 0; j < C; j++) m += v.mask[i * C + j]; return m / C >= 0.4 ? true : m / C <= 0.05 ? false : null; }); // chunks that are mostly in between are not scored
    // pure-noise lead-in so that the noise floor can be learned in both detectors (same as a real call)
    const d = new Denoiser(), g = new VoiceGate(process.env.GATE ? JSON.parse(process.env.GATE) : {}), pn = []; const out = new Float32Array(y.length);
    cs.forEach((c, i) => { out.set(d.process(c), i * C); pn.push(g.decide(c, d.feat)); });
    const o = f1(truth, oldVad(cs)), n = f1(truth, pn); a.oldF += o.f1; a.newF += n.f1; a.oldFp += o.fpr; a.newFp += n.fpr;
    let ein = 0, eout = 0, es = 0; for (let i = PAD; i < y.length - PAD; i++) if (v.mask[i]) { ein += (y[i] - v.x[i]) ** 2; eout += (out[i + 256] - v.x[i]) ** 2; es += v.x[i] ** 2; }
    a.gain += 10 * Math.log10(ein / eout);
  }
  for (const q in a) a[q] /= S; tot.n++; for (const q in a) tot[q] += a[q];
  console.log(`${k.padEnd(7)} ${String(snr).padStart(3)}dB  ${(a.oldF * 100).toFixed(0).padStart(4)}% /${(a.oldFp * 100).toFixed(0).padStart(3)}%       ${(a.newF * 100).toFixed(0).padStart(4)}% /${(a.newFp * 100).toFixed(0).padStart(3)}%        ${a.gain >= 0 ? '+' : ''}${a.gain.toFixed(1)} dB`);
}
console.log(`ALL     avg   ${(tot.oldF / tot.n * 100).toFixed(1)}% /${(tot.oldFp / tot.n * 100).toFixed(1)}%     ${(tot.newF / tot.n * 100).toFixed(1)}% /${(tot.newFp / tot.n * 100).toFixed(1)}%      ${(tot.gain / tot.n).toFixed(1)} dB`);
