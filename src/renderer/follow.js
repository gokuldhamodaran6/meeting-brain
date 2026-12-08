// Follows the user reading a script aloud: matches what the microphone heard against the script and moves a pointer forward.
(function (root) {
  const norm = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  function lev1(a, b) { // true if edit distance <= 1
    if (a === b) return true; const la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    let i = 0, j = 0, d = 0; while (i < la && j < lb) { if (a[i] === b[j]) { i++; j++; } else { if (++d > 1) return false; if (la > lb) i++; else if (lb > la) j++; else { i++; j++; } } }
    return d + (la - i) + (lb - j) <= 1;
  }
  const eq = (a, b) => a === b || (a.length > 4 && b.length > 4 && lev1(a, b)) || (a.length > 5 && b.length > 5 && (a.startsWith(b) || b.startsWith(a)));

  class ScriptFollower {
    constructor(text) {
      this.words = []; const re = /\S+/g; let m;
      while ((m = re.exec(text))) this.words.push({ raw: m[0], n: norm(m[0]), at: m.index });
      this.ptr = 0;
    }
    get done() { return this.ptr >= this.words.length; }
    setPos(i) { this.ptr = Math.max(0, Math.min(this.words.length, i)); }
    /** spoken: text the microphone just heard. Returns the new pointer (index of the next word to read). */
    feed(spoken) {
      const q = String(spoken || '').split(/\s+/).map(norm).filter(Boolean).slice(-8); if (!q.length || !this.words.length) return this.ptr;
      const n = this.words.length, lo = Math.max(0, this.ptr - 4), hi = Math.min(n, this.ptr + 70);
      let best = null;
      for (let start = lo; start < hi; start++) {
        let j = 0, matches = 0, last = -1;
        for (let i = start; i < Math.min(n, start + q.length + 8) && j < q.length; i++) {
          const w = this.words[i].n; if (!w) continue;
          if (eq(w, q[j])) { matches++; last = i; j++; }
          else if (j + 1 < q.length && eq(w, q[j + 1])) { matches++; last = i; j += 2; }
        }
        if (matches < Math.min(2, q.length)) continue;
        const score = matches / q.length - Math.abs(start - this.ptr) * 0.002;
        if (!best || score > best.score) best = { score, last, matches };
      }
      if (best && best.matches / q.length >= 0.5) this.ptr = Math.max(this.ptr, best.last + 1);
      return this.ptr;
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { ScriptFollower };
  else root.ScriptFollower = ScriptFollower;
})(typeof window !== 'undefined' ? window : globalThis);
