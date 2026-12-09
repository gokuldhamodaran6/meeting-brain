// Tiny BM25 retrieval over knowledge docs + past meeting notes/transcripts. No cloud, no embeddings.
const STOP = new Set('a an the and or but if then of to in on at for with from by is are was were be been it this that these those i you he she we they me my your our their as not no do does did have has had will would can could should about into over so than too very just what which who whom how when where why'.split(' '));
const tok = (s) => (s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'+#.-]*/gu) || []).filter((w) => w.length > 1 && !STOP.has(w));

function chunk(text, size = 900, overlap = 150) {
  const out = []; text = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const paras = text.split(/\n{2,}/); let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > size && cur) { out.push(cur.trim()); cur = cur.slice(-overlap) + '\n\n' + p; } else cur = cur ? cur + '\n\n' + p : p;
    while (cur.length > size * 1.6) { out.push(cur.slice(0, size)); cur = cur.slice(size - overlap); }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function buildIndex(sources) {
  const items = [];
  for (const s of sources) for (const c of chunk(s.text)) items.push({ src: s.name, text: c, toks: tok(c) });
  const df = new Map(); let total = 0;
  for (const it of items) { total += it.toks.length; for (const t of new Set(it.toks)) df.set(t, (df.get(t) || 0) + 1); }
  return { items, df, avg: total / Math.max(1, items.length), n: items.length };
}

function search(index, query, k = 4) {
  const q = tok(query); if (!q.length || !index.n) return [];
  const k1 = 1.4, b = 0.75;
  const scored = index.items.map((it) => {
    const tf = new Map(); for (const t of it.toks) tf.set(t, (tf.get(t) || 0) + 1);
    let s = 0;
    for (const t of q) {
      const f = tf.get(t); if (!f) continue;
      const n = index.df.get(t) || 0; const idf = Math.log(1 + (index.n - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * it.toks.length) / index.avg)));
    }
    return { ...it, score: s };
  }).filter((x) => x.score > 0).sort((a, b2) => b2.score - a.score).slice(0, k);
  return scored.map(({ src, text, score }) => ({ src, text, score }));
}

function sessionSources(sessions) {
  return sessions.map((s) => ({
    name: `Meeting "${s.title || 'Meeting'}" ${String(s.startedAt || '').slice(0, 10)}`,
    text: [s.notes && s.notes.summary, s.kw && `Topics: ${s.kw}`, ...(((s.notes || {}).decisions) || []), ...(((s.notes || {}).actionItems) || []).map((a) => `${a.who}: ${a.what}`),
      (s.lines || []).map((l) => `${l.who}: ${l.text}`).join('\n')].filter(Boolean).join('\n\n'),
  }));
}

function formatMemory(hits, aboutMe) {
  const parts = [];
  if (aboutMe && aboutMe.trim()) parts.push(`[About the user]\n${aboutMe.trim()}`);
  for (const h of hits) parts.push(`[${h.src}]\n${h.text}`);
  return parts.length ? parts.join('\n\n---\n\n') : '';
}

module.exports = { chunk, buildIndex, search, sessionSources, formatMemory, tok };
