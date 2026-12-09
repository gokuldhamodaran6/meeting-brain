// People, companies, places and terms the user has met in meetings, so a click on "Mark" can mean Mark Zuckerberg,
// and "the Zeta project" can point back to the meeting where it was discussed 30 days ago. Pure local code, no AI,
// rebuilt from the saved meetings at any time. Mentions are kept for every meeting, including archived ones.
const CONNECT = new Set(['of', 'de', 'da', 'del', 'van', 'von', 'bin', 'al', 'el', 'la', 'le', '&']);
const NOT_NAME = new Set('i i\'m i\'ll i\'ve i\'d the a an and but or so if then yes no ok okay yeah hi hello thanks thank please well now also this that these those it its we you he she they there here what when where why how who which my your our their monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december did do does done so then because when whatever whoever can could would should will shall is are was were am have has had let lets let\'s tell ask call send meet get got give take make just maybe actually basically honestly after before about again all any both each every few more most other some such only own same than too very our ours mine us them him her his hers whose whom while with without within for from into onto over under until upon via per not nor yet once ever never always often sometimes today tomorrow yesterday tonight good great sure right sorry hey thanks cool nice fine alright anyway'.split(' '));
const clean = (w) => String(w).replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}&]+$/gu, '');
const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}& ]/gu, '').replace(/\s+/g, ' ').trim();
const isCap = (w) => /^\p{Lu}/u.test(w) && !/^\p{Lu}+$/u.test(w) || /^[\p{Lu}\p{N}&]{2,}$/u.test(w) && /\p{Lu}/u.test(w);
const sentenceStart = (toks, i) => i === 0 || /[.!?]["')\]]?$/.test(toks[i - 1]);

/** Capitalised runs ("Mark Zuckerberg", "Bank of America", "NVIDIA", "Jensen Huang") with their token spans. */
function spans(text) {
  const toks = String(text).split(/\s+/).filter(Boolean), out = []; let i = 0;
  while (i < toks.length) {
    const w = clean(toks[i]);
    if (w && isCap(w) && !NOT_NAME.has(w.toLowerCase())) {
      let j = i, last = i;
      while (j + 1 < toks.length && !/[.,;:!?]["')\]]?$/.test(toks[j])) {
        const n = clean(toks[j + 1]);
        if (n && isCap(n) && !NOT_NAME.has(n.toLowerCase())) { j++; last = j; }
        else if (n && CONNECT.has(n.toLowerCase()) && j + 2 < toks.length && isCap(clean(toks[j + 2])) && !/[.,;:!?]$/.test(toks[j + 1])) { j += 2; last = j; }
        else break;
      }
      const name = toks.slice(i, last + 1).map(clean).join(' ');
      const lone = i === last, acronym = /^[\p{Lu}\p{N}&]{2,}$/u.test(name);
      if (!(lone && sentenceStart(toks, i) && !acronym)) out.push({ name, from: i, to: last });
      i = last + 1;
    } else i++;
  }
  return out;
}

class EntityBook {
  constructor(data) { this.e = (data && data.e) || {}; this.alias = (data && data.alias) || {}; this.done = (data && data.done) || {}; }
  toJSON() { return { v: 1, e: this.e, alias: this.alias, done: this.done }; }
  _key(name) { const k = norm(name); return this.alias[k] || k; }
  get size() { return Object.keys(this.e).length; }

  /** Record every name in one line of one meeting. */
  addLine(text, meta) {
    for (const sp of spans(text)) this._add(sp.name, text, meta);
    for (const t of (meta.terms || [])) if (t && t.term && String(t.term).trim().split(/\s+/).length <= 4) this._add(t.term, text, meta, t.meaning);
  }
  /** Only new lines and new notes are read, so calling this on every save stays cheap and never double-counts. */
  addMeeting(s) {
    const meta0 = { sid: s.id, title: s.title, at: s.startedAt }, d = this.done[s.id] || (this.done[s.id] = { n: 0, notes: false });
    const ls = s.lines || [];
    for (let i = d.n; i < ls.length; i++) { const l = ls[i]; this.addLine(l.fixed || l.text || '', { ...meta0, who: l.who || (l.stream === 'mic' ? 'You' : ''), terms: l.terms }); }
    d.n = Math.max(d.n, ls.length);
    const n = s.notes || {};
    if (!d.notes && n.summary) {
      for (const p of (s.people || [])) this._add(p, n.summary, { ...meta0, who: '' });
      for (const w of (n.newWords || [])) if (w && w.term) this._add(w.term, w.meaning || '', { ...meta0, who: '' }, w.meaning);
      d.notes = true;
    }
    return this;
  }
  _add(name, text, meta, meaning) {
    name = clean(name); if (!name || name.length < 2) return;
    const key = this._key(name); const o = this.e[key] || (this.e[key] = { name, n: 0, meetings: [], first: meta.at, last: meta.at, snips: [] });
    if (name.length > o.name.length && norm(name) === key) o.name = name;
    o.n++; if (meta.at < o.first) o.first = meta.at; if (meta.at > o.last) o.last = meta.at;
    if (!o.meetings.includes(meta.sid)) { o.meetings.push(meta.sid); if (o.meetings.length > 60) o.meetings.shift(); }
    if (meaning && !o.meaning) o.meaning = String(meaning).slice(0, 240);
    const snip = { sid: meta.sid, title: meta.title || '', at: meta.at, who: meta.who || '', t: String(text).slice(0, 220) };
    const last = o.snips[o.snips.length - 1];
    if (!last || last.sid !== snip.sid) { o.snips.push(snip); if (o.snips.length > 10) o.snips.splice(3, 1); } // keep the first 3 and the newest 7
    this._link(key, o);
  }
  /** "Mark" and "Zuckerberg" point at "Mark Zuckerberg" while that is the only full name that contains them. */
  _link(key, o) {
    const parts = key.split(' '); if (parts.length < 2) return;
    for (const p of parts) {
      if (p.length < 3 || CONNECT.has(p)) continue;
      const cur = this.alias[p];
      if (cur === undefined) this.alias[p] = key;
      else if (cur !== key) this.alias[p] = null; // ambiguous: two different people share this word
    }
  }
  /** Resolve a name or part of a name to what we know, or null. Also says when it is ambiguous. */
  find(term) {
    const k = norm(term); if (!k) return null;
    if (this.e[k]) return { ...this.e[k], key: k, exact: true };
    const a = this.alias[k]; if (a && this.e[a]) return { ...this.e[a], key: a, exact: false, partOf: this.e[a].name };
    if (a === null) { const c = Object.entries(this.e).filter(([kk]) => kk.split(' ').includes(k)).map(([kk, v]) => ({ ...v, key: kk })).sort((x, y) => y.n - x.n); if (c.length) return { ambiguous: true, candidates: c.slice(0, 4), key: k }; }
    return null;
  }
  /** Rebuild every entity from saved meetings (hot and archived) so nothing depends on stale data. */
  static build(sessions) { const b = new EntityBook(); for (const s of [...sessions].sort((x, y) => (x.startedAt < y.startedAt ? -1 : 1))) b.addMeeting(s); return b; }
}

/**
 * The best full term around token i of a line: a known entity first, then a capitalised run, then a taught term.
 * Lower-case compounds ("phone calls") are left to the AI, which sees the sentence.
 */
function spanAround(text, i, book, terms = []) {
  const toks = String(text).split(/\s+/).filter(Boolean); if (i < 0 || i >= toks.length) return null;
  let best = null;
  for (const sp of spans(text)) if (i >= sp.from && i <= sp.to) best = { phrase: sp.name, from: sp.from, to: sp.to, source: 'name' };
  if (book) for (let len = Math.min(5, toks.length); len >= 2; len--) for (let a = Math.max(0, i - len + 1); a <= Math.min(i, toks.length - len); a++) {
    const ph = toks.slice(a, a + len).map(clean).join(' '); const hit = book.e[norm(ph)];
    if (hit && (!best || len > best.to - best.from + 1)) { best = { phrase: ph, from: a, to: a + len - 1, source: 'memory' }; }
  }
  for (const t of terms || []) {
    const tt = String(t.term || '').split(/\s+/).map(clean).filter(Boolean); if (tt.length < 2) continue;
    for (let a = 0; a + tt.length <= toks.length; a++) if (a <= i && i < a + tt.length && tt.every((w, k) => norm(clean(toks[a + k])) === norm(w)) && (!best || tt.length > best.to - best.from + 1)) best = { phrase: tt.join(' '), from: a, to: a + tt.length - 1, source: 'term' };
  }
  return best;
}
module.exports = { EntityBook, spans, spanAround, norm, clean };
