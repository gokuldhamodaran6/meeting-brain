// Understands "what happened in this meeting / today / yesterday / this week / last meeting ..." questions.
const DAY = 86400000;
const UNIT = { day: 1, week: 7, month: 30 };
const TALK = /\b(discuss|discussed|talk|talked|cover|covered|agree|agreed|decide|decided|meeting|call|said)\b/i;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

const RECALL = /\b(what (happened|did we|was (said|discussed|decided))|what('s| is) (been )?(going on|happening|happened)|recap|overview|summar(y|ise|ize)|catch me up|so far|action items?|decisions?|who (said|agreed|promised)|remind me|what did (he|she|they|i|we) (say|ask|decide|agree))\b/i;

function parseRecall(q, now = Date.now()) {
  q = String(q || '');
  const t = q.toLowerCase();
  const day = startOfDay(now);
  const hasRecallWord = RECALL.test(t);
  let scope = null, from = 0, to = now + DAY, label = '';
  if (/\b(this (meeting|call|conversation)|right now|just now|so far|current (meeting|call))\b/.test(t)) { scope = 'current'; label = 'this meeting'; }
  else if (/\blast (meeting|call)\b|\bprevious (meeting|call)\b/.test(t)) { scope = 'last'; label = 'the last meeting'; }
  else if (/\byesterday\b/.test(t)) { scope = 'range'; from = day - DAY; to = day; label = 'yesterday'; }
  else if (/\btoday\b|\btoday's\b/.test(t) && hasRecallWord) { scope = 'range'; from = day; to = day + DAY; label = 'today'; }
  else if (/\blast week\b/.test(t)) { const dow = (new Date(day).getDay() + 6) % 7; from = day - dow * DAY - 7 * DAY; to = from + 7 * DAY; scope = 'range'; label = 'last week'; }
  else if (/\bthis week\b/.test(t)) { const dow = (new Date(day).getDay() + 6) % 7; from = day - dow * DAY; to = from + 7 * DAY; scope = 'range'; label = 'this week'; }
  else if (/\blast month\b/.test(t)) { const d = new Date(now); from = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); to = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); scope = 'range'; label = 'last month'; }
  else if (/\bthis month\b/.test(t)) { const d = new Date(now); from = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); to = now + DAY; scope = 'range'; label = 'this month'; }
  else if (/\b(last|past|previous)\s+(\d+)\s+(day|week|month)s?\b/.test(t) && (hasRecallWord || TALK.test(t))) { const m = /\b(last|past|previous)\s+(\d+)\s+(day|week|month)s?\b/.exec(t); const n = +m[2] * UNIT[m[3]]; scope = 'range'; from = day - n * DAY; to = now + DAY; label = `the last ${m[2]} ${m[3]}s`; }
  else if (/\b(\d+|a|an|one)\s+(day|week|month)s?\s+(ago|back)\b/.test(t) && (hasRecallWord || TALK.test(t))) { const m = /\b(\d+|a|an|one)\s+(day|week|month)s?\s+(ago|back)\b/.exec(t); const k = /^\d+$/.test(m[1]) ? +m[1] : 1; const n = k * UNIT[m[2]]; const half = Math.max(2, Math.ceil(n * 0.1)); scope = 'range'; from = day - (n + half) * DAY; to = day - (n - half) * DAY + DAY; label = `about ${k} ${m[2]}${k > 1 ? 's' : ''} ago`; }
  else if (/\b(when did we|did we ever|last time we|have we (ever )?(discussed|talked))\b/.test(t)) { scope = 'search'; label = 'all saved meetings'; }
  else if (hasRecallWord && /\b(meeting|call|conversation|discussion)\b/.test(t)) { scope = 'current'; label = 'this meeting'; }
  if (!scope) return null;
  return { scope, from, to, label };
}

const lineText = (l) => `${l.who}: ${l.fixed || l.text}`;
function clip(text, max) { return text.length <= max ? text : text.slice(0, Math.floor(max * 0.35)) + '\n[...middle omitted...]\n' + text.slice(-Math.floor(max * 0.65)); }

/** Which saved meetings does a question point at? (fast, local, no AI) */
function pick(r, { sessions, currentId, question }) {
  if (r.scope === 'current') return [];
  const inRange = (s) => { const t = Date.parse(s.startedAt); return r.scope === 'last' || r.scope === 'search' ? true : t >= r.from && t < r.to; };
  const ws = words(question);
  let pool = sessions.filter((s) => s.id !== currentId && inRange(s)).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  if (r.scope === 'range' || r.scope === 'search') { const hit = pool.map((x) => ({ x, sc: topicScore(x, ws) })).filter((o) => o.sc > 0); if (hit.length) pool = hit.sort((a, b) => b.sc - a.sc || (a.x.startedAt < b.x.startedAt ? 1 : -1)).map((o) => o.x); else if (r.scope === 'search') pool = []; }
  if (r.scope === 'last') pool = pool.slice(0, 1);
  return pool;
}
/** Build the context block for a recall question. */
const STOP = new Set('what when did we the and for with that this about from have has were was our you your they them last ago back days day week month discuss discussed talk talked meeting call conversation tell me how who why any ever time'.split(' '));
const words = (q) => String(q || '').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) || [];
function topicScore(s, ws) { if (!ws.length) return 0; const hay = `${s.title || ''} ${(s.notes && s.notes.summary) || ''} ${((s.notes && s.notes.keyPoints) || []).join(' ')} ${(s.lines || []).map((l) => l.fixed || l.text).join(' ')} ${s.kw || ''} ${(s.people || []).join(' ')}`.toLowerCase(); return ws.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0); }
function buildContext(r, { currentLines, currentId, sessions, digests, question, hydrate }, maxChars = 24000) {
  const parts = [];
  const cur = (currentLines || []);
  if (r.scope === 'current') {
    return cur.length ? `THIS MEETING SO FAR (${cur.length} lines):\n${clip(cur.map(lineText).join('\n'), maxChars)}` : 'THIS MEETING SO FAR: nothing has been transcribed yet.';
  }
  const inRange = (s) => { const t = Date.parse(s.startedAt); return r.scope === 'last' || r.scope === 'search' ? true : t >= r.from && t < r.to; };
  const ws = words(question);
  let pool = sessions.filter((s) => s.id !== currentId && inRange(s)).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  if (r.scope === 'range' || r.scope === 'search') { const scored = pool.map((x) => ({ x, sc: topicScore(x, ws) })); const hit = scored.filter((o) => o.sc > 0); if (hit.length) pool = hit.sort((a, b) => b.sc - a.sc || (a.x.startedAt < b.x.startedAt ? 1 : -1)).map((o) => o.x); else if (r.scope === 'search') pool = []; if (r.scope === 'search') pool = pool.slice(0, 5); }
  if (r.scope === 'last') pool = pool.slice(0, 1);
  if (hydrate) pool = pool.map((x, i) => (x.archived && i < 8 ? hydrate(x.id) || x : x)); // open archived packs only for the few meetings that will be read
  const curInRange = cur.length && r.scope !== 'search' && (r.scope !== 'range' || (Date.now() >= r.from && Date.now() < r.to));
  if (curInRange) parts.push(`LIVE MEETING (in progress):\n${clip(cur.map(lineText).join('\n'), Math.floor(maxChars / 2))}`);
  const per = Math.max(2500, Math.floor(maxChars / Math.max(1, pool.length + 1)));
  for (const s of pool) {
    const n = s.notes || {};
    const head = `MEETING "${s.title}" on ${String(s.startedAt).slice(0, 16).replace('T', ' ')}`;
    const notes = [n.summary, ...(n.decisions || []).map((x) => `Decision: ${x}`), ...(n.actionItems || []).map((a) => `Action: ${a.who}: ${a.what} ${a.when || ''}`)].filter(Boolean).join('\n');
    const raw = (s.lines || []).length ? `Transcript:\n${s.lines.map(lineText).join('\n')}` : '';
    parts.push(`${head}\n${clip([notes, raw].filter(Boolean).join('\n'), per)}`);
  }
  if ((r.scope === 'range' && r.from < Date.now() - 150 * DAY) || r.scope === 'search') for (const d of digests || []) parts.push(`DIGEST ${d.key}\n${d.text}`);
  return parts.length ? parts.join('\n\n====\n\n') : `No saved meetings found for ${r.label}.`;
}
module.exports = { parseRecall, buildContext, pick };
