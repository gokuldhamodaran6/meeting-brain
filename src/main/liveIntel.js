// Live assistance while a meeting runs, local and instant: promises/decisions as they are said (capture.js) and
// numbers or decisions that clash with the record (consistency.js). One state object per live meeting.
const store = require('./store');
const Cap = require('./capture');
const Con = require('./consistency');

const live = new Map(); // sessionId -> { tracker, monitor, recKey }
let recCache = { key: '', record: null };

/** What the record says: the active brief, then every earlier meeting's notes. Cached until the brief or the meeting count changes. */
function record(briefId) {
  const b = store.getBrief(briefId), ss = store.allSessions();
  const key = [briefId || '', b ? b.updatedAt : '', ss.length].join('|');
  if (recCache.key === key) return recCache.record;
  const src = [];
  if (b) {
    const g = b.generated || {};
    src.push({ source: 'brief', title: g.title || b.name || 'the brief', text: [b.description, g.goal, g.headline, ...(g.numbers || []).map((n) => `${n.label} is ${n.value}.`), ...(b.updates || []).map((u) => u.text)].filter(Boolean).join('\n') });
    for (const f of (b.files || [])) src.push({ source: 'doc', title: f.name, text: String(f.text || '').slice(0, 60000) });
  }
  for (const s of ss) { const n = s.notes || {}; const t = [n.summary, ...(n.keyPoints || []), ...(n.decisions || []).map((d) => `We decided: ${d}`)].filter(Boolean).join('\n'); if (t) src.push({ source: 'meeting', title: s.title, at: s.startedAt, text: t }); }
  recCache = { key, record: Con.buildRecord(src) }; return recCache.record;
}
function state(sessionId, briefId) {
  let s = live.get(sessionId); if (!s) { s = { tracker: new Cap.Tracker(), monitor: new Con.Monitor(record(briefId)) }; live.set(sessionId, s); if (live.size > 8) live.delete(live.keys().next().value); }
  return s;
}
/** Feed one finished caption. Returns { flags, items (new promises/decisions), all (current list) }. Never throws: a bad line must not disturb a meeting. */
function feed({ sessionId, briefId, line, who, now = Date.now() }) {
  try {
    const s = state(sessionId, briefId); const text = String((line && (line.fixed || line.text)) || ''); if (text.length < 8) return { flags: [], items: [], all: s.tracker.list() };
    const l = { ...line, text };
    return { flags: s.monitor.feed(text, { who }), items: s.tracker.add(l, { who, now }), all: s.tracker.list() };
  } catch { return { flags: [], items: [], all: [] }; }
}
const act = (sessionId, op, id, patch) => { const s = live.get(sessionId); if (!s) return null; return op === 'edit' ? s.tracker.edit(id, patch) : s.tracker[op](id); };
const list = (sessionId) => { const s = live.get(sessionId); return s ? s.tracker.list() : []; };
/** What the people confirmed live, in the notes shape, to merge into the AI notes at the end. */
const toNotes = (sessionId) => { const s = live.get(sessionId); return s ? s.tracker.toNotes() : { actionItems: [], decisions: [], openQuestions: [] }; };
const end = (sessionId) => { live.delete(sessionId); };
/** Union of AI notes and live-captured items, no duplicates (same owner and wording, ignoring case and punctuation). */
function mergeNotes(ai, cap) {
  const n = { ...(ai || {}) }, norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  const toks = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2));
  // a live item that restates something the AI already wrote (same words, or one inside the other) is not added twice
  const dup = (list, text) => { const a = toks(text); if (!a.size) return true; return list.some((t) => { const b = toks(t); if (!b.size) return false; let c = 0; for (const w of a) if (b.has(w)) c++; return c / Math.min(a.size, b.size) >= 0.8 && c / Math.max(a.size, b.size) >= 0.5; }); };
  const owner = (w) => (!w || /^(?:them|you)$/i.test(String(w).trim()) ? 'Unassigned' : w);
  n.actionItems = [...(n.actionItems || [])]; const at = n.actionItems.map((a) => a.what);
  for (const a of cap.actionItems || []) if (!dup(at, a.what)) { at.push(a.what); n.actionItems.push({ ...a, who: owner(a.who) }); }
  n.decisions = [...(n.decisions || [])]; for (const d of cap.decisions || []) if (!dup(n.decisions, d)) n.decisions.push(d);
  n.openQuestions = [...(n.openQuestions || [])]; for (const q of cap.openQuestions || []) if (!dup(n.openQuestions, q)) n.openQuestions.push(q);
  return n;
}
module.exports = { feed, act, list, toNotes, end, mergeNotes, record, _live: live };
