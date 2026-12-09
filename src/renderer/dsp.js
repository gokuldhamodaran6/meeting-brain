// Audio front end, pure JS so it runs in the app and is tested in Node.
//  - Denoiser: streaming spectral noise suppression (minimum-statistics noise tracking + decision-directed Wiener gain).
//  - Per-chunk voice features: signal-to-noise in the speech band and pitch periodicity, so fans, hum, keyboards and
//    air conditioning are not mistaken for people talking.
(function (root) {
  class FFT {
    constructor(n) {
      this.n = n; this.cos = new Float32Array(n / 2); this.sin = new Float32Array(n / 2); this.rev = new Uint32Array(n);
      for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / n); this.sin[i] = -Math.sin(2 * Math.PI * i / n); }
      const bits = Math.log2(n); for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
    }
    transform(re, im, inverse) {
      const n = this.n, rev = this.rev;
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
          const c = this.cos[k], s = inverse ? -this.sin[k] : this.sin[k], a = i + j, b = a + half;
          const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
      if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
  }

  class Denoiser {
    constructor(o = {}) {
      this.rate = o.rate || 16000; this.N = 512; this.H = 256; this.gmin = o.gmin == null ? 0.3 : o.gmin; // gain floor: 0.3 is about -10 dB
      this.fft = new FFT(this.N); this.bins = this.N / 2 + 1;
      this.win = new Float32Array(this.N); for (let i = 0; i < this.N; i++) this.win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.N));
      this.re = new Float32Array(this.N); this.im = new Float32Array(this.N);
      this.inb = new Float32Array(this.N); this.ola = new Float32Array(this.N);
      this.ps = new Float32Array(this.bins); this.noise = new Float32Array(this.bins); this.gPrev = new Float32Array(this.bins).fill(1); this.gammaPrev = new Float32Array(this.bins).fill(1);
      this.cur = new Float32Array(this.bins).fill(Infinity); this.hist = []; this.frames = 0; this.sub = 16;
      this.lo = Math.floor(200 / (this.rate / this.N)); this.hi = Math.ceil(3800 / (this.rate / this.N));
      this.snr = 0; this.rest = new Float32Array(0);
    }
    _hop(x256, out256) {
      const N = this.N, H = this.H, bins = this.bins, re = this.re, im = this.im;
      this.inb.copyWithin(0, H); this.inb.set(x256, N - H);
      for (let i = 0; i < N; i++) { re[i] = this.inb[i] * this.win[i]; im[i] = 0; }
      this.fft.transform(re, im, false);
      const ps = this.ps, noise = this.noise; let sP = 0, sN = 0;
      for (let k = 0; k < bins; k++) {
        const p = re[k] * re[k] + im[k] * im[k]; ps[k] = this.frames === 0 ? p : 0.6 * ps[k] + 0.4 * p;
        if (ps[k] < this.cur[k]) this.cur[k] = ps[k];
      }
      this.frames++;
      if (this.frames % this.sub === 0) { this.hist.push(Float32Array.from(this.cur)); if (this.hist.length > 6) this.hist.shift(); this.cur.fill(Infinity); }
      const warm = this.frames < 24; // the first ~0.4 s is taken to be background
      for (let k = 0; k < bins; k++) {
        let m = this.cur[k]; for (const h of this.hist) if (h[k] < m) m = h[k];
        const est = 1.6 * m; // minimum of a noisy power estimate sits below its mean: compensate
        noise[k] = warm ? (this.frames === 1 ? ps[k] : 0.9 * noise[k] + 0.1 * ps[k]) : Math.max(est, 1e-12);
        if (k >= this.lo && k <= this.hi) { sP += ps[k]; sN += noise[k]; }
      }
      this.snr = sP / Math.max(1e-12, sN);
      for (let k = 0; k < bins; k++) {
        const nz = Math.max(noise[k], 1e-12), gamma = (re[k] * re[k] + im[k] * im[k]) / nz;
        const xi = 0.96 * this.gPrev[k] * this.gPrev[k] * this.gammaPrev[k] + 0.04 * Math.max(gamma - 1, 0);
        let g = xi / (1 + xi); if (g < this.gmin) g = this.gmin;
        this.gPrev[k] = g; this.gammaPrev[k] = gamma; re[k] *= g; im[k] *= g;
        if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      }
      this.fft.transform(re, im, true);
      for (let i = 0; i < N; i++) this.ola[i] += re[i] * this.win[i];
      out256.set(this.ola.subarray(0, H)); this.ola.copyWithin(0, H); this.ola.fill(0, N - H);
    }
    // chunk in, same length out (about 16 ms later). Also leaves chunk-level features in this.feat.
    process(chunk) {
      const H = this.H, n = chunk.length, out = new Float32Array(n); let snrMax = 0, pos = 0;
      let src = chunk; if (this.rest.length) { src = new Float32Array(this.rest.length + n); src.set(this.rest); src.set(chunk, this.rest.length); }
      const tmp = new Float32Array(H); let o = 0;
      for (; pos + H <= src.length; pos += H) { this._hop(src.subarray(pos, pos + H), tmp); if (o + H <= n) { out.set(tmp, o); o += H; } if (this.snr > snrMax) snrMax = this.snr; }
      this.rest = src.slice(pos);
      this.feat = { snr: snrMax, per: Denoiser.periodicity(chunk, this.rate), imp: Denoiser.impulsiveness(chunk) };
      return out;
    }
    // how much of the chunk's energy sits in one tiny moment: a key click or a door slam is 'spiky', speech is spread out
    static impulsiveness(x) {
      const S = 64, k = Math.floor(x.length / S); if (k < 4) return 0; let mx = 0, tot = 0;
      for (let b = 0; b < k; b++) { let e = 0; for (let i = b * S; i < (b + 1) * S; i++) e += x[i] * x[i]; if (e > mx) mx = e; tot += e; }
      return tot > 1e-9 ? mx / (tot / k) : 0;
    }
    // strength of a repeating pitch (80-400 Hz) in this chunk, 0..1: voices have it, fans, hiss and keyboards do not
    static periodicity(x, rate) {
      const n = x.length, lo = Math.floor(rate / 400), hi = Math.min(Math.floor(rate / 80), n - 1);
      let e0 = 0; for (let i = 0; i < n; i++) e0 += x[i] * x[i]; if (e0 < 1e-9) return 0;
      let best = 0;
      for (let lag = lo; lag <= hi; lag += 1) { let c = 0, e1 = 0; for (let i = 0; i + lag < n; i++) { c += x[i] * x[i + lag]; e1 += x[i + lag] * x[i + lag]; } const r = c / Math.sqrt(e0 * e1 + 1e-12); if (r > best) best = r; }
      return Math.max(0, best);
    }
  }
  const api = { FFT, Denoiser };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.Dsp = api; root.Denoiser = Denoiser; root.FFT = FFT; }
})(typeof window !== 'undefined' ? window : globalThis);
