// The "60-second read": a tight executive summary of a finished meeting (~120-170 words, about one minute to read or hear).
// Everything here is pure except ensure(), which calls an injected AI function and falls back to the notes alone, so the
// read always exists even offline. Shape: { headline, outcome, decisions[], risks[], asks[], next:[{who,what,when}] }.
const MAX_WORDS = 170;                                   // hard cap for the spoken/pasted text (labels included)
const LIM = { headline: 8, outcome: 30, item: 18, list: 4, who: 4, when: 6 };
const LABELS = { outcome: 'Outcome', decisions: 'Decided', risks: 'Risks', asks: 'Asks', next: 'Next' };
const DROP_ORDER = ['risks', 'asks', 'next', 'decisions'];  // lowest priority first; the outcome is never dropped

const words = (t) => String(t == null ? '' : t).trim().split(/\s+/).filter(Boolean);
const wc = (t) => words(t).length;
// Cut to n whole words (never mid-word) and drop dangling punctuation.
const clip = (t, n) => words(t).slice(0, n).join(' ').replace(/[\s,;:\-–—(]+$/, '');
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const clean = (v, n) => clip(str(v).replace(/\s+/g, ' ').replace(/^[\s\-*•\d.)]+(?=\p{L})/u, ''), n);
const stripEnd = (t) => String(t).replace(/[\s.!?;,:]+$/, '');
const firstSentence = (t) => (str(t).trim().split(/(?<=[.?!])\s+(?=[A-Z0-9"'(])/)[0] || '').trim();
const arr = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : []);
const uniq = (list) => { const seen = new Set(); return list.filter((x) => { const k = JSON.stringify(x).toLowerCase(); return !seen.has(k) && seen.add(k); }); };
const lines = (list, n = LIM.list) => uniq(arr(list).map((x) => clean(x, LIM.item)).filter(Boolean)).slice(0, n);
const nexts = (list) => uniq(arr(list).map((x) => (typeof x === 'string' ? { who: '', what: x, when: '' } : x || {}))
  .map((x) => ({ who: clean(x.who, LIM.who), what: clean(x.what, LIM.item), when: clean(x.when, LIM.when) })).filter((x) => x.what)).slice(0, LIM.list);
const empty = () => ({ headline: '', outcome: '', decisions: [], risks: [], asks: [], next: [] });
const isEmpty = (s) => !s.outcome && !s.decisions.length && !s.risks.length && !s.asks.length && !s.next.length;

function SYSTEM(target) {
  return `You write a "60-second read" for a busy executive after a meeting, in ${target || 'English'}. Return ONLY JSON:
{"outcome":"<one sentence: what this meeting achieved or settled>","decisions":["..."],"risks":["<things that could go wrong or were left unresolved>"],"asks":["<who needs something from the reader>"],"next":[{"who":"","what":"","when":""}],"headline":"<8 words max>"}
Rules: use only facts in the supplied notes or transcript excerpt. Never invent numbers, names or dates; leave "when" empty if none was said. Each list has at most 4 items and each item at most 18 words. Plain words, no filler, no markdown. Empty arrays are fine.`;
}

// Notes become compact labelled text; with no usable notes the last 60 transcript lines (~6000 chars) stand in.
function buildPrompt(session) {
  const s = session || {}, n = s.notes || {}, out = [];
  const list = (label, v) => { const a = arr(v).map((x) => typeof x === 'string' ? x : x && (x.what || x.term) ? [x.who, x.what || x.term, x.when].filter(Boolean).join(' | ') : '').filter(Boolean).slice(0, 12); if (a.length) out.push(`${label}:\n` + a.map((x) => `- ${x.slice(0, 300)}`).join('\n')); };
  const d = s.startedAt ? new Date(s.startedAt) : null;
  if (d && !isNaN(d)) out.push(`DATE: ${d.toISOString().slice(0, 10)}`);
  const people = arr(s.people).map(str).filter(Boolean); if (people.length) out.push(`PEOPLE: ${people.slice(0, 20).join(', ')}`);
  const hasNotes = str(n.summary).trim() || ['keyPoints', 'decisions', 'actionItems', 'openQuestions'].some((k) => arr(n[k]).length);
  if (hasNotes) {
    if (str(n.title).trim()) out.push(`TITLE: ${str(n.title).trim().slice(0, 200)}`);
    if (str(n.summary).trim()) out.push(`SUMMARY: ${str(n.summary).trim().slice(0, 1500)}`);
    list('KEY POINTS', n.keyPoints); list('DECISIONS', n.decisions); list('ACTION ITEMS (who | what | when)', n.actionItems); list('OPEN QUESTIONS', n.openQuestions);
  } else {
    const t = arr(s.lines).slice(-60).map((l) => l && (l.who ? `${l.who}: ` : '') + str(l.fixed || l.text)).filter((x) => x.trim()).join('\n');
    let ex = t.length > 6000 ? t.slice(-6000).replace(/^[^\n]*\n/, '') : t;   // start on a whole line
    out.push(ex ? `TRANSCRIPT EXCERPT (last lines):\n${ex}` : 'NOTES: (none)');
  }
  return out.join('\n') + '\n\nWrite the 60-second read as JSON.';
}

// Pull the first balanced {...} out of text that may have fences or chatter around it.
function extractJson(raw) {
  const t = str(raw).replace(/```(?:json)?/gi, '');
  for (let from = t.indexOf('{'); from >= 0; from = t.indexOf('{', from + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = from; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(from, i + 1)); } catch { break; } }
    }
  }
  return null;
}

function parse(raw) {
  const j = extractJson(raw); if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const s = { headline: clean(j.headline, LIM.headline), outcome: clean(j.outcome, LIM.outcome), decisions: lines(j.decisions), risks: lines(j.risks), asks: lines(j.asks), next: nexts(j.next) };
  return isEmpty(s) ? null : s;
}

// No AI: the same shape straight from the notes. Open questions are the risks; tasks without an owner become asks.
function fromNotes(session) {
  const n = (session && session.notes) || {}, s = empty();
  const items = arr(n.actionItems).map((x) => (typeof x === 'string' ? { what: x } : x || {}));
  const decisions = lines(n.decisions);
  s.headline = clean(n.title, LIM.headline);
  s.outcome = clean(firstSentence(n.summary) || decisions[0] || '', LIM.outcome);
  s.decisions = decisions;
  s.risks = lines(n.openQuestions);
  s.next = nexts(items);
  s.asks = lines(items.filter((x) => !clean(x.who, 9) && clean(x.what, 9)).map((x) => `Owner needed: ${clean(x.what, 14)}`));
  return s;
}

const nextLine = (x) => {
  const who = x.who ? x.who + ': ' : '', when = x.when ? ' by ' + x.when : '';
  const room = Math.max(1, LIM.item - wc(who) - wc(when));
  return who + clip(x.what, room) + when;
};
const itemsOf = (s, k) => (k === 'next' ? s.next.map(nextLine) : s[k]);
const lineOf = (label, a) => `${label}: ${a.map((x) => stripEnd(x) + '.').join(' ')}`;

// Keep the read within the word cap: first drop whole items from the lowest-priority sections, last resort trim the outcome.
function fit(s) {
  const c = { headline: s.headline, outcome: s.outcome, decisions: s.decisions.slice(), risks: s.risks.slice(), asks: s.asks.slice(), next: s.next.slice() };
  const text = () => render(c);
  for (const k of DROP_ORDER) while (c[k].length && wc(text()) > MAX_WORDS) c[k].pop();
  if (wc(text()) > MAX_WORDS) { const over = wc(text()) - MAX_WORDS; c.outcome = clip(c.outcome, Math.max(1, wc(c.outcome) - over)); }
  return c;
}
function render(c) {
  const out = [];
  if (c.headline) out.push(stripEnd(c.headline));
  if (c.outcome) out.push(`${LABELS.outcome}: ${stripEnd(c.outcome)}.`);
  for (const k of ['decisions', 'risks', 'asks', 'next']) { const a = itemsOf(c, k); if (a.length) out.push(lineOf(LABELS[k], a)); }
  return out.join('\n');
}
const toText = (s) => render(fit(s || empty()));
const wordCount = (s) => wc(typeof s === 'string' ? s : toText(s));

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function toHtml(s) {
  const c = fit(s || empty()), out = ['<div class="s60">'];
  if (c.headline) out.push(`<b>${esc(c.headline)}</b>`);
  if (c.outcome) out.push(`<h4>${LABELS.outcome}</h4><ul><li>${esc(c.outcome)}</li></ul>`);
  for (const k of ['decisions', 'risks', 'asks', 'next']) { const a = itemsOf(c, k); if (a.length) out.push(`<h4>${LABELS[k]}</h4><ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`); }
  return out.join('') + '</div>';
}

// AI first, notes as the safety net. Any throw, empty or unparsable answer means the notes version. Nothing is cached.
async function ensure(session, runAi) {
  try {
    const s = parse(await runAi(buildPrompt(session), SYSTEM((session && session.target) || 'English')));
    if (s) return { summary: s, source: 'ai' };
  } catch { /* fall through to the offline version */ }
  return { summary: fromNotes(session), source: 'notes' };
}

module.exports = { SYSTEM, buildPrompt, parse, fromNotes, toText, wordCount, toHtml, ensure, MAX_WORDS, LIM };
