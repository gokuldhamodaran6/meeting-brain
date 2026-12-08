// Speech segmenter: feeds 16 kHz mono frames, emits one Float32Array per spoken phrase.
// Pure JS so it can be unit tested in Node.
(function (root) {
  class Segmenter {
    constructor(opts = {}) {
      this.rate = opts.rate || 16000;
      this.minSpeech = (opts.minSpeechMs || 350) / 1000 * this.rate;
      this.endSilence = (opts.endSilenceMs || 480) / 1000 * this.rate;
      this.maxLen = (opts.maxMs || 9000) / 1000 * this.rate;
      this.preRoll = (opts.preRollMs || 300) / 1000 * this.rate;
      this.floor = 0.004; this.minRms = opts.minRms || 0.012;
      this.onSegment = opts.onSegment || (() => {});
      this.onLevel = opts.onLevel || (() => {});
      this.reset();
    }
    reset() { this.pre = []; this.preLen = 0; this.cur = []; this.curLen = 0; this.speech = 0; this.silence = 0; this.active = false; }
    static rms(f) { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; return Math.sqrt(s / Math.max(1, f.length)); }
    feed(frame) {
      const r = Segmenter.rms(frame);
      this.onLevel(r, this.active);
      const thr = Math.max(this.minRms, this.floor * 3.2);
      const voiced = r > thr;
      if (!voiced) this.floor = this.floor * 0.97 + r * 0.03; // learn the room noise only from non-speech
      if (!this.active) {
        this.pre.push(frame); this.preLen += frame.length;
        while (this.preLen > this.preRoll && this.pre.length > 1) this.preLen -= this.pre.shift().length;
        if (voiced) { this.active = true; this.cur = this.pre.slice(); this.curLen = this.preLen; this.pre = []; this.preLen = 0; this.speech = frame.length; this.silence = 0; }
        return;
      }
      this.cur.push(frame); this.curLen += frame.length;
      if (voiced) { this.speech += frame.length; this.silence = 0; } else this.silence += frame.length;
      if (this.silence >= this.endSilence || this.curLen >= this.maxLen) this.flush();
    }
    flush() {
      if (this.active && this.speech >= this.minSpeech) {
        const out = new Float32Array(this.curLen); let o = 0;
        for (const f of this.cur) { out.set(f, o); o += f.length; }
        this.onSegment(out);
      }
      this.reset();
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { Segmenter };
  else root.Segmenter = Segmenter;
})(typeof window !== 'undefined' ? window : globalThis);
