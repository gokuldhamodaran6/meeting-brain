// Synthetic audio for testing the front end: voice-like signals (pitch + vowel resonances + syllable rhythm) and room noises.
const { rng } = require('./sim-voices');
const R = 16000;
function voice(sec, { seed = 1, f0 = 120, gaps = true } = {}) {
  const r = rng(seed), n = Math.floor(sec * R), x = new Float32Array(n), mask = new Uint8Array(n); let ph = 0, t = 0;
  // syllable bursts of 150-350 ms with 80-250 ms of silence; speech runs in phrases
  while (t < n) {
    const len = Math.floor((0.15 + r() * 0.2) * R), rest = gaps ? Math.floor((0.08 + r() * 0.17) * R) : 0, form = [450 + r() * 300, 1200 + r() * 600, 2400 + r() * 400], f = f0 * (0.9 + r() * 0.25);
    for (let i = 0; i < len && t + i < n; i++) {
      const env = Math.sin(Math.PI * i / len) ** 0.6; ph += 2 * Math.PI * f / R; let s = 0;
      for (let h = 1; h <= 30; h++) { const fh = h * f, g = form.reduce((a, c) => a + Math.exp(-((fh - c) ** 2) / (2 * 150 * 150)), 0.04); s += g / h * Math.sin(h * ph); }
      x[t + i] = 0.35 * env * s; mask[t + i] = 1;
    }
    t += len + rest;
  }
  return { x, mask };
}
function noise(kind, sec, { seed = 9 } = {}) {
  const r = rng(seed), n = Math.floor(sec * R), x = new Float32Array(n), g = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  if (kind === 'white') for (let i = 0; i < n; i++) x[i] = g();
  else if (kind === 'pink') { let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { const w = g(); a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; x[i] = a + b + c + w * 0.1848; } }
  else if (kind === 'fan') { let l = 0; for (let i = 0; i < n; i++) { l = 0.97 * l + 0.03 * g(); x[i] = 6 * l + 0.2 * g(); } }
  else if (kind === 'hum') for (let i = 0; i < n; i++) { const t = i / R; x[i] = Math.sin(2 * Math.PI * 60 * t) + 0.5 * Math.sin(2 * Math.PI * 120 * t) + 0.3 * Math.sin(2 * Math.PI * 180 * t) + 0.05 * g(); }
  else if (kind === 'keys') { for (let i = 0; i < n; i++) x[i] = 0.01 * g(); for (let c = 0; c < sec * 4; c++) { const at = Math.floor(r() * (n - 800)); for (let i = 0; i < 700; i++) x[at + i] += g() * Math.exp(-i / 90) * 6; } }
  else if (kind === 'babble') { for (let s = 0; s < 6; s++) { const v = voice(sec, { seed: seed * 7 + s, f0: 95 + s * 22 }).x; for (let i = 0; i < n; i++) x[i] += v[i]; } }
  return x;
}
const power = (x) => { let s = 0; for (const v of x) s += v * v; return s / Math.max(1, x.length); };
// scale the noise so that speech-to-noise ratio, measured over the speech samples only, is `snrDb`
function mix(v, nz, snrDb) {
  let ps = 0, c = 0; for (let i = 0; i < v.x.length; i++) if (v.mask[i]) { ps += v.x[i] * v.x[i]; c++; } ps /= Math.max(1, c);
  const g = Math.sqrt(ps / (power(nz) * 10 ** (snrDb / 10))); const out = new Float32Array(v.x.length); for (let i = 0; i < out.length; i++) out[i] = v.x[i] + g * nz[i % nz.length];
  return out;
}
module.exports = { voice, noise, mix, power, R };
