// Online speaker clustering for the "Them" stream. Each speech segment gets a voice embedding;
// we assign it to the closest known speaker, or open a new one. Not perfect (overlap and very short clips are hard),
// so labels are renamable and short clips inherit the previous speaker instead of guessing.
const norm = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

class SpeakerBook {
  constructor({ threshold = 0.82, max = 8, minSeconds = 1.3 } = {}) { Object.assign(this, { threshold, max, minSeconds }); this.reset(); }
  reset() { this.spk = []; this.last = null; }
  /** emb: embedding or null; seconds: segment length. Returns speaker index (0-based) or null when unknown. */
  assign(emb, seconds) {
    if (!emb || seconds < this.minSeconds) return this.last;
    const e = norm(emb);
    let best = -1, bs = -1;
    this.spk.forEach((s, i) => { const c = cos(e, s.centroid); if (c > bs) { bs = c; best = i; } });
    if (best >= 0 && bs >= this.threshold) {
      const s = this.spk[best]; s.n++;
      const w = Math.min(0.25, 1 / s.n); // slow-moving average keeps a voice stable
      s.centroid = norm(Float32Array.from(s.centroid, (c, i) => c * (1 - w) + e[i] * w));
      return (this.last = best);
    }
    if (this.spk.length >= this.max) return (this.last = best >= 0 ? best : this.last);
    this.spk.push({ centroid: e, n: 1 });
    return (this.last = this.spk.length - 1);
  }
}
module.exports = { SpeakerBook, cos, norm };
