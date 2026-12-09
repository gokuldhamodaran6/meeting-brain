// Speaker identification for meetings, built for accuracy on ONE shared microphone (a room) as well as on a call.
// Every speech clip gets a voice embedding. After each clip ALL clips so far are clustered again (average-linkage
// agglomerative clustering), so an early mistake is corrected as more is heard, instead of being stuck with.
//  - Room removal: the average of everything heard (the room and the microphone) is subtracted first, which
//    pulls different people apart. With few clips it falls back to plain similarity.
//  - Labels stay stable: a person keeps their number while clusters are recomputed (matched by overlap).
//  - Short clips never decide anything; they take the label of the clip before.
//  - People you named (this meeting or earlier ones) are matched back by voice and keep their names.
const norm = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const cos = (a, b) => dot(norm(a), norm(b));

class SpeakerBook {
  constructor({ threshold = 0.15, rawThreshold = 0.82, centerFrom = 8, pinMatch = 0.8, minCluster = 2, max = 40, expected = 0, minSeconds = 1.3, minSnr = 1.5, cap = 450 } = {}) { Object.assign(this, { threshold, rawThreshold, centerFrom, pinMatch, minCluster, max, expected, minSeconds, minSnr, cap }); this.reset(); }
  /** Start a meeting with voices already named in earlier meetings. voices: [{name, centroid:number[], n}] */
  reset(voices = []) {
    this.pins = (voices || []).filter((v) => v && v.name && v.centroid && v.centroid.length).map((v) => ({ name: v.name, centroid: norm(v.centroid), n: Math.max(3, v.n || 3), label: null }));
    this.nodes = []; this.R = []; this.labels = []; this.next = 0; this.frozen = {}; this.cent = {}; this._names = {};
  }
  get spk() { return Object.keys(this.cent).map(Number); } // kept for callers that only need the count
  get count() { return Object.keys(this.cent).length; }
  setExpected(n) { this.expected = Math.max(0, Math.min(40, n | 0)); if (this.nodes.length) this._recluster(); }
  names() { return { ...this._names }; }
  seg() { return this.nodes.length - 1; }
  /** Name a speaker (a label number). Returns the voiceprint to remember, or null. */
  setName(label, name) {
    const c = this.cent[label]; if (!c) return null; const nm = String(name || '').trim().slice(0, 40);
    this.pins = this.pins.filter((p) => p.label !== label && p.name !== nm); if (!nm) { this._pinNames(); return null; }
    const pin = { name: nm, centroid: c.centroid, n: c.n, label }; this.pins.push(pin); this._pinNames();
    return { name: nm, centroid: Array.from(c.centroid), n: c.n };
  }
  /** emb: embedding or null; seconds: clip length. Returns the person's label (0-based) or null when unknown. */
  assign(emb, seconds, snrDb) { // a clip drowned in noise is labelled but never shapes who a voice is
    const ok = !!emb && seconds >= this.minSeconds && (snrDb == null || snrDb >= this.minSnr),  e = emb ? norm(emb) : null;
    const g = this.nodes.length, row = new Float32Array(g + 1);
    if (e) for (let j = 0; j < g; j++) if (this.nodes[j].e) row[j] = dot(e, this.nodes[j].e);
    this.nodes.push({ e, ok, sec: seconds || 0, fl: null }); this.R.push(row);
    this._recluster(); this._freeze();
    return this.labels[g] == null ? null : this.labels[g];
  }
  _d(i, j) { return i === j ? 1 : i > j ? this.R[i][j] : this.R[j][i]; }
  // A long meeting must not get slower: once there are many clips, each person keeps a handful of their best and latest ones
  // for clustering and the rest are locked to that person (their voice still counts toward the person's saved voiceprint).
  _freeze() {
    const N = this.nodes, active = []; N.forEach((n, i) => { if (n.ok && n.fl == null) active.push(i); });
    if (active.length <= this.cap) return;
    const by = {}; active.forEach((i) => { const l = this.labels[i]; if (l != null) (by[l] = by[l] || []).push(i); });
    const per = Math.max(10, Math.floor((this.cap * 0.6) / Math.max(1, Object.keys(by).length)));
    for (const l of Object.keys(by)) { const ids = by[l]; if (ids.length <= per) continue;
      const keep = new Set(ids.slice(-Math.ceil(per / 2))); ids.slice().sort((a, b) => N[b].sec - N[a].sec).slice(0, Math.floor(per / 2)).forEach((i) => keep.add(i));
      const d = N[ids[0]].e.length, fz = this.frozen[l] || (this.frozen[l] = { s: new Float32Array(d), n: 0 });
      for (const i of ids) { if (keep.has(i)) continue; const e = N[i].e; for (let k = 0; k < d; k++) fz.s[k] += e[k]; fz.n++; N[i].fl = Number(l); N[i].e = null; this.R[i] = null; }
    }
  }
  _agglomerate(S, n, T) {
    const alive = new Uint8Array(n).fill(1), size = new Array(n).fill(1), mem = Array.from({ length: n }, (_, i) => [i]); let live = n;
    const best = new Int32Array(n).fill(-1);
    const rescan = (i) => { let bj = -1, bs = -9; for (let j = 0; j < n; j++) if (alive[j] && j !== i && S[i][j] > bs) { bs = S[i][j]; bj = j; } best[i] = bj; };
    for (let i = 0; i < n; i++) rescan(i);
    const merge = (x, y) => { // fold y into x (average linkage)
      for (let k = 0; k < n; k++) if (alive[k] && k !== x && k !== y) { const v = (S[x][k] * size[x] + S[y][k] * size[y]) / (size[x] + size[y]); S[x][k] = S[k][x] = v; }
      size[x] += size[y]; mem[x] = mem[x].concat(mem[y]); alive[y] = 0; live--;
      rescan(x); for (let k = 0; k < n; k++) if (alive[k] && (best[k] === x || best[k] === y)) rescan(k);
    };
    while (live > 1) {
      let bi = -1, bs = -2; for (let i = 0; i < n; i++) if (alive[i] && best[i] >= 0 && S[i][best[i]] > bs) { bs = S[i][best[i]]; bi = i; }
      if (bi < 0) break; if (bs < T && live <= this.max && !(this.expected && live > this.expected)) break; merge(bi, best[bi]); // a head-count told by the user is a hard ceiling
    }
    // a cluster of only one or two clips is more likely noise than a new person: fold it into its nearest cluster until it grows
    for (;;) { let sm = -1; for (let i = 0; i < n; i++) if (alive[i] && size[i] < this.minCluster && live > 1) { sm = i; break; } if (sm < 0) break; const t = best[sm] >= 0 && alive[best[sm]] ? best[sm] : (rescan(sm), best[sm]); if (t < 0) break; merge(t, sm); }
    const out = []; for (let i = 0; i < n; i++) if (alive[i]) out.push(mem[i]); return out;
  }
  _recluster() {
    const N = this.nodes, idx = []; N.forEach((n, i) => { if (n.ok && n.fl == null) idx.push(i); });
    const n = idx.length; const out = new Array(N.length).fill(null);
    N.forEach((nd, i) => { if (nd.fl != null) out[i] = nd.fl; });
    if (!n) { this.labels = out; this.cent = {}; this._names = {}; return; }
    const d = N[idx[0]].e.length, centered = n >= this.centerFrom;
    // the room's shared "sound" (microphone, codec, room) is removed before comparing voices. With weights w the removed vector is
    // m = sum w_j x_j, and (xi - m).(xj - m) = Rij - ai - aj + mm needs only the cached dot products.
    const pass = (w) => {
      const a = new Float32Array(n); let mm = 0;
      if (centered) { for (let i = 0; i < n; i++) { let t = 0; for (let j = 0; j < n; j++) t += w[j] * this._d(idx[i], idx[j]); a[i] = t; } for (let i = 0; i < n; i++) mm += w[i] * a[i]; }
      const nrm = new Float32Array(n); for (let i = 0; i < n; i++) nrm[i] = centered ? Math.sqrt(Math.max(1e-6, 1 - 2 * a[i] + mm)) : 1;
      const S = Array.from({ length: n }, () => new Float32Array(n));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const r = this._d(idx[i], idx[j]); S[i][j] = S[j][i] = centered ? (r - a[i] - a[j] + mm) / (nrm[i] * nrm[j]) : r; }
      return this._agglomerate(S, n, centered ? this.threshold : this.rawThreshold);
    };
    // pass 1 centres on the plain average; if one person talks most of the time that average is mostly them, so pass 2 re-centres
    // on the average of the PEOPLE found (each counts once)
    // weight each clip by 1/(how many clips sound just like it), so a person who talks 80% of the time counts about as much as one who talks 5%
    const w0 = new Float32Array(n); let ws = 0; for (let i = 0; i < n; i++) { let c = 0; for (let j = 0; j < n; j++) if (this._d(idx[i], idx[j]) > this.rawThreshold) c++; w0[i] = 1 / Math.max(1, c); ws += w0[i]; } for (let i = 0; i < n; i++) w0[i] = 0.3 * w0[i] / ws + (1 - 0.3) / n;
    let groups = pass(w0);
    if (centered && groups.length >= 2) { const w = new Float32Array(n); groups.forEach((g) => g.forEach((k) => { w[k] = 1 / (groups.length * g.length); })); groups = pass(w); }
    const clusters = groups.map((g) => g.map((k) => idx[k]));
    // keep each person's number stable: match new clusters to the labels they overlapped before
    const overlap = []; clusters.forEach((c, ci) => { const cnt = new Map(); c.forEach((g) => { const l = this.labels[g]; if (l != null) cnt.set(l, (cnt.get(l) || 0) + 1); }); cnt.forEach((v, l) => overlap.push({ ci, l, v })); });
    overlap.sort((x, y) => y.v - x.v); const usedC = new Set(), usedL = new Set(), lab = new Array(clusters.length).fill(null);
    for (const o of overlap) { if (usedC.has(o.ci) || usedL.has(o.l)) continue; usedC.add(o.ci); usedL.add(o.l); lab[o.ci] = o.l; }
    clusters.forEach((_, ci) => { if (lab[ci] == null) lab[ci] = this.next++; });
    clusters.forEach((c, ci) => c.forEach((g) => { out[g] = lab[ci]; }));
    // clips too short to decide take the label of the clip before
    let prev = null; for (let i = 0; i < N.length; i++) { if (out[i] == null) out[i] = prev; else prev = out[i]; }
    this.labels = out;
    // raw centroids (what is remembered between meetings)
    const cent = {}; clusters.forEach((c, ci) => { const s = new Float32Array(d); c.forEach((g) => { const e = N[g].e; for (let k = 0; k < d; k++) s[k] += e[k]; }); const fz = this.frozen[lab[ci]]; if (fz) for (let k = 0; k < d; k++) s[k] += fz.s[k]; cent[lab[ci]] = { centroid: norm(s), n: c.length + (fz ? fz.n : 0) }; });
    this.cent = cent; this._pinNames();
  }
  _pinNames() {
    const names = {}, used = new Set(), labels = Object.keys(this.cent).map(Number);
    for (const p of this.pins) if (p.label != null && this.cent[p.label] && !used.has(p.label)) { names[p.label] = p.name; used.add(p.label); p.centroid = this.cent[p.label].centroid; }
    const cand = []; for (const p of this.pins) { if (p.label != null && names[p.label] === p.name) continue; for (const l of labels) { if (used.has(l)) continue; const s = dot(p.centroid, this.cent[l].centroid); if (s >= this.pinMatch) cand.push({ p, l, s }); } }
    cand.sort((a, b) => b.s - a.s); const usedP = new Set();
    for (const c of cand) { if (used.has(c.l) || usedP.has(c.p)) continue; used.add(c.l); usedP.add(c.p); names[c.l] = c.p.name; } // matched afresh on every pass: only a name the user typed in this meeting stays bound to its number
    this._names = names;
  }
}
module.exports = { SpeakerBook, cos, norm };
