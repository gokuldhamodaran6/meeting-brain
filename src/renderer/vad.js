// Speech segmenter: feeds 16 kHz mono frames, emits one Float32Array per spoken phrase.
// Pure JS so it can be unit tested in Node.
(function (root) {
  class Segmenter {
    constructor(opts = {}) {
      this.rate = opts.rate || 16000;
      this.minSpeech = (opts.minSpeechMs || 350) / 1000 * this.rate;
      this.endSilence = (opts.endSilenceMs || 380) / 1000 * this.rate;
      this.maxLen = (opts.maxMs || 7000) / 1000 * this.rate;
      this.preRoll = (opts.preRollMs || 300) / 1000 * this.rate;
      this.floor = 0.004; this.minRms = opts.minRms || 0.012;
      this.onPartial = opts.onPartial || null; this.partialEvery = (opts.partialMs || 1200) / 1000 * this.rate; this.lastPartial = 0;
      this.gate = opts.gate || null; this.snrSum = 0; this.snrN = 0;
      this.onSegment = opts.onSegment || (() => {});
      this.onLevel = opts.onLevel || (() => {});
      this.reset();
    }
    reset() { this.lastPartial = 0; this.snrSum = 0; this.snrN = 0; this.pre = []; this.preLen = 0; this.cur = []; this.curLen = 0; this.speech = 0; this.silence = 0; this.active = false; }
    static rms(f) { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; return Math.sqrt(s / Math.max(1, f.length)); }
    feed(frame, feat, clean) {
      const r = Segmenter.rms(frame);
      this.onLevel(r, this.active);
      let voiced;
      if (feat && this.gate) { voiced = this.gate.decide(frame, feat); if (voiced) { this.snrSum += Math.min(40, 10 * Math.log10(Math.max(1, feat.snr))); this.snrN++; } }
      else { const thr = Math.max(this.minRms, this.floor * 3.2); voiced = r > thr; if (!voiced) this.floor = this.floor * 0.97 + r * 0.03; } // old energy rule: learn the room noise only from non-speech
      if (clean) frame = clean; // what is kept for transcription may be the denoised signal; detection used the features above
      if (!this.active) {
        this.pre.push(frame); this.preLen += frame.length;
        while (this.preLen > this.preRoll && this.pre.length > 1) this.preLen -= this.pre.shift().length;
        if (voiced) { this.active = true; this.cur = this.pre.slice(); this.curLen = this.preLen; this.pre = []; this.preLen = 0; this.speech = frame.length; this.silence = 0; }
        return;
      }
      this.cur.push(frame); this.curLen += frame.length;
      if (voiced) { this.speech += frame.length; this.silence = 0; } else this.silence += frame.length;
      if (this.silence >= this.endSilence || this.curLen >= this.maxLen) { this.flush(); return; }
      // still talking: every ~1.2 s hand over what has been said so far, so words can appear before the phrase ends
      if (this.onPartial && this.speech >= 0.8 * this.rate && this.silence === 0 && this.curLen - this.lastPartial >= this.partialEvery) {
        this.lastPartial = this.curLen; const out = new Float32Array(this.curLen); let o = 0; for (const f of this.cur) { out.set(f, o); o += f.length; } this.onPartial(out);
      }
    }
    flush() {
      if (this.active && this.speech >= this.minSpeech) {
        const out = new Float32Array(this.curLen); let o = 0;
        for (const f of this.cur) { out.set(f, o); o += f.length; }
        this.onSegment(out, { snrDb: this.snrN ? this.snrSum / this.snrN : null });
      }
      this.reset();
    }
  }
  // Decides, chunk by chunk, whether someone is speaking, from the denoiser's features (speech-band signal-to-noise and pitch).
  // Two thresholds (hysteresis): it takes a clear voice to start, a little less to keep going, so word endings are not cut.
  class VoiceGate {
    constructor(o = {}) {
      Object.assign(this, { start: 4, keep: 2.2, perMin: 0.35, loud: 9, minRms: 0.0015, impMax: 6, relMin: 0.12, hist: [], on: false }, o);
    }
    decide(frame, f) {
      if (!f) return false;
      let s = 0; for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i]; const rms = Math.sqrt(s / frame.length);
      const thr = this.on ? this.keep : this.start;
      let voiced = rms > this.minRms && f.snr > thr && (f.per > this.perMin || f.snr > this.loud);
      if (voiced && f.imp > this.impMax && f.per < this.perMin + 0.1) voiced = false; // a click, not a voice
      if (voiced && this.hist.length >= 20) { const h = this.hist.slice().sort((a, b) => a - b), ref = h[Math.floor(h.length * 0.85)]; if (rms < ref * this.relMin) voiced = false; } // far below whoever is talking: background chatter
      if (voiced && f.snr > this.start) { this.hist.push(rms); if (this.hist.length > 400) this.hist.shift(); }
      this.on = voiced; return voiced;
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { Segmenter, VoiceGate };
  else { root.Segmenter = Segmenter; root.VoiceGate = VoiceGate; }
})(typeof window !== 'undefined' ? window : globalThis);
