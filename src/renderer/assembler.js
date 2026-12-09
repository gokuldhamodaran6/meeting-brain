// Joins phrases that belong to the same spoken sentence. People pause mid-sentence; a pause is not the end of a thought.
// A thought is committed only after `holdMs` of silence from that speaker, or immediately when the speaker changes.
(function (root) {
  class Assembler {
    constructor({ holdMs = 1700, sentenceHoldMs = 1100, maxMs = 25000, onPartial, onCommit, now = () => Date.now(), setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (id) => clearTimeout(id) } = {}) {
      Object.assign(this, { holdMs, sentenceHoldMs, maxMs, onPartial, onCommit, now, setTimer, clearTimer });
      this.open = new Map(); // key -> {key, who, stream, text, started, last, timer}
    }
    /** Whisper sometimes repeats itself ("Tell me about yourself. Tell me about yourself."). Collapse exact repeats. */
    static dedupe(text) {
      let t = String(text || '').replace(/\s+/g, ' ').trim();
      const sents = t.split(/(?<=[.?!])\s+/); const out = [];
      const key = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
      for (const s of sents) if (!out.length || key(s) !== key(out[out.length - 1])) out.push(s);
      t = out.join(' ');
      return t.replace(/\b(\p{L}[\p{L}\p{N}'’ ]{9,}?)(?:[,.]?\s+)\1\b/giu, '$1');
    }
    static join(a, b) {
      a = (a || '').trim(); b = (b || '').trim();
      if (!a) return b; if (!b) return a;
      // Whisper often ends a phrase with a period at a pause; drop it when the thought clearly continues.
      if (/[.]$/.test(a) && /^[a-z]/.test(b)) a = a.replace(/\.$/, '');
      return a + ' ' + b;
    }
    add({ key, who, stream, text, spk, seg }) {
      // a different speaker on the same stream closes the previous speaker's thought at once
      for (const [k, o] of this.open) if (o.stream === stream && k !== key) this.commit(k);
      let o = this.open.get(key);
      if (!o) { o = { key, who, stream, text: '', started: this.now(), last: 0, timer: null }; this.open.set(key, o); }
      o.who = who; o.spk = spk == null ? o.spk : spk; if (seg != null) o.seg = seg; o.text = Assembler.join(o.text, text); o.last = this.now();
      if (this.onPartial) this.onPartial(o);
      this.clearTimer(o.timer);
      const done = /[.?!…]["')\]]?$/.test(o.text);
      const wait = this.now() - o.started > this.maxMs ? 0 : (done ? this.sentenceHoldMs : this.holdMs);
      o.timer = this.setTimer(() => this.commit(key), wait);
    }
    commit(key) {
      const o = this.open.get(key); if (!o) return;
      this.clearTimer(o.timer); this.open.delete(key);
      const text = o.text.trim(); if (text) this.onCommit({ key: o.key, who: o.who, stream: o.stream, spk: o.spk == null ? null : o.spk, seg: o.seg == null ? null : o.seg, text, started: o.started, ended: o.last });
    }
    flushAll() { for (const k of [...this.open.keys()]) this.commit(k); }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { Assembler };
  else root.Assembler = Assembler;
})(typeof window !== 'undefined' ? window : globalThis);
