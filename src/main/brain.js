// The "thinking" layer: turns transcript lines into translations, word meanings, answers and notes.
const claude = require('./claude');
const P = require('./prompts');
const A = require('./answerlint');
const store = require('./store');
const mem = require('./memory');
const { needsWeb } = require('./web');
const { looksLikeInterview } = require('./interview');
const { parseRecall, buildContext, pick } = require('./recall');
const X = require('./exec');
// Open promises and last contact for every known person named in `text` (local, instant).
function peopleContext(text) { try { const ss = store.allSessions(); return X.briefContext(text, ss, X.collect(ss), store.getLedger()); } catch { return ''; } }

const defCache = new Map();
let index = null, indexKey = '';

function getIndex() {
  const docs = store.getDocs(), sess = store.allSessions(), dig = store.getDigests();
  const key = docs.map((d) => d.id).join(',') + '|' + sess.map((s) => s.id + (s.endedAt || '') + (s.compacted ? 'c' : '')).join(',') + '|' + dig.map((d) => d.id + d.from).join(',');
  if (key !== indexKey) {
    index = mem.buildIndex([...docs.map((d) => ({ name: d.name, text: d.text })), ...mem.sessionSources(sess), ...dig.map((d) => ({ name: `${d.level === 'year' ? 'Year' : 'Month'} digest ${d.key}`, text: d.text }))]);
    indexKey = key;
  }
  return index;
}
function memoryFor(query, s) {
  if (!s.useMemory) return '';
  return mem.formatMemory(mem.search(getIndex(), query, 4), s.aboutMe);
}

async function analyze(text, ctx = '') {
  const s = store.getSettings();
  const hints = (store.getProfile().hints || []);
  const raw = await claude.run(`PREVIOUS LINES:\n${ctx || '(none)'}\n\nPASSAGE: ${text}`, { model: s.fastModel, system: P.analyzeSystem(s.target, hints), timeoutMs: 40000 });
  const j = claude.extractJson(raw);
  if (!j) return { lang: '?', code: '', translation: text, terms: [], question: /\?\s*$/.test(text), fixed: text };
  if (!j.fixed || typeof j.fixed !== 'string') j.fixed = text;
  j.terms = Array.isArray(j.terms) ? j.terms.filter((t) => t && t.term && t.meaning).slice(0, 4) : [];
  return j;
}

function recentContext(lines, n = 14) {
  return (lines || []).slice(-n).map((l) => `${l.who}: ${l.fixed || l.text}`).join('\n');
}

async function recall(r, { question, lines, sessionId, onDelta }) {
  const s = store.getSettings();
  const ctx = buildContext(r, { currentLines: lines, currentId: sessionId, sessions: store.allSessions(), digests: store.getDigests(), question, hydrate: store.getSession });
  const text = await claude.run(`MEETING RECORDS (${r.label}):\n${ctx}\n\nQUESTION: ${question}`, { model: s.smartModel, system: P.recallSystem(s.target), onDelta, timeoutMs: 90000 });
  return { text: text.trim(), usedMemory: true, recall: r.label };
}

function profileBlock() {
  const p = store.getProfile(); const parts = [];
  if (p.card) parts.push(p.card);
  const facts = (p.facts || []).map((f) => '- ' + f.text);
  if (facts.length) parts.push('Facts the user taught me:\n' + facts.join('\n'));
  return parts.join('\n\n');
}

const wc = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const CAPS = { brief: 62, standard: 100, detailed: 150, explain: 170 };
function splitSentences(t) { return String(t || '').split(/(?<=[.?!])\s+/).map((x) => x.trim()).filter(Boolean); }

function parseReply(raw, length = 'standard') {
  const j = claude.extractJson(raw);
  let beats = [];
  if (j && Array.isArray(j.beats)) beats = j.beats.map((x) => String(x || '').trim()).filter(Boolean);
  else if (j && typeof j.say === 'string') beats = splitSentences(j.say);
  else beats = splitSentences(String(raw || '').replace(/[{}"]/g, ''));
  // safety net: never hand the user a wall of text. Drop trailing beats past the word cap (keep at least one).
  const cap = CAPS[length] || CAPS.standard; let total = beats.reduce((n, x) => n + wc(x), 0);
  while (beats.length > 1 && total > cap) { total -= wc(beats.pop()); }
  const out = j && typeof j === 'object' ? j : {};
  return {
    beats, say: beats.join(' '), key: (out.key || []).filter(Boolean).slice(0, 4), points: (out.points || []).filter(Boolean).slice(0, 3), push: String(out.push || '').trim(),
    missing: (out.missing || []).filter(Boolean).slice(0, 3), vocab: (out.vocab || []).filter((v) => v && v.word && v.meaning).slice(0, 2),
  };
}

// ---- meeting briefs ----
const briefIdx = new Map();
function briefIndex(b) {
  const key = b.id + (b.updatedAt || '');
  if (!briefIdx.has(key)) briefIdx.set(key, mem.buildIndex([...(b.files || []).map((f) => ({ name: f.name, text: f.text })), ...(b.updates || []).map((u, i) => ({ name: 'Your update ' + (i + 1), text: u.text })), { name: 'Meeting description', text: b.description || '' }]));
  return briefIdx.get(key);
}
function briefBlock(b, question) {
  if (!b) return '';
  const g = b.generated || {}; const parts = [];
  parts.push(`Meeting: ${g.title || ''} ${g.type ? '(' + g.type + ')' : ''}\nWhat the user said about it: ${b.description || ''}`);
  if (g.goal) parts.push('Goal: ' + g.goal); if (g.audience) parts.push('Audience: ' + g.audience); if (g.headline) parts.push('Message to land: ' + g.headline);
  if ((g.talkingPoints || []).length) parts.push('Talking points:\n' + g.talkingPoints.map((t) => `- ${t.point} (${t.proof || ''}; ${t.source || ''})`).join('\n'));
  if ((g.numbers || []).length) parts.push('Key numbers:\n' + g.numbers.map((n) => `- ${n.label}: ${n.value} (${n.source || ''})`).join('\n'));
  if ((b.updates || []).length) parts.push("User's latest updates (most trusted, newest last):\n" + b.updates.map((u) => '- ' + u.text).join('\n'));
  const hits = mem.search(briefIndex(b), question, 3).map((h) => `[${h.src}] ${h.text.slice(0, 700)}`);
  if (hits.length) parts.push('Relevant from attached files:\n' + hits.join('\n---\n'));
  return parts.join('\n\n').slice(0, 9000);
}
const INTERVIEW_DECLARED = /\b(job interview|interview(ing)? (for|with)|hiring (manager|round)|recruiter screen|screening round|candidate|job offer|technical interview round)\b/i;
function briefDeclaresInterview(b) { return !!b && INTERVIEW_DECLARED.test(`${b.description || ''} ${(b.generated || {}).type || ''}`); }

async function prepareBrief(id) {
  const s = store.getSettings(); const b = store.getBrief(id); if (!b) throw new Error('Brief not found');
  const src = [`DESCRIPTION:\n${b.description || '(none)'}`, `PROFILE:\n${profileBlock() || '(none)'}`,
    ...(b.files || []).map((f) => `FILE ${f.name}:\n${f.text.slice(0, 14000)}`), (b.updates || []).length ? 'UPDATES (user, newest last):\n' + b.updates.map((u) => '- ' + u.text).join('\n') : ''].filter(Boolean).join('\n\n').slice(0, 70000);
  const pastQ = mem.search(getIndex(), (b.description || '') + ' ' + ((b.updates || []).map((u) => u.text).join(' ')), 3);
  const past = pastQ.length ? '\n\nPAST MEETINGS AND NOTES THAT MAY BE RELEVANT:\n' + pastQ.map((h) => `[${h.src}] ${h.text.slice(0, 600)}`).join('\n---\n') : '';
  const pc = peopleContext((b.description || '') + ' ' + ((b.updates || []).map((u) => u.text).join(' ')));
  const withPeople = pc ? '\n\nWHAT IS OPEN WITH PEOPLE IN THIS MEETING (from earlier meetings; mention anything overdue):\n' + pc : '';
  const raw = await claude.run(src + past + withPeople, { model: s.smartModel, system: P.briefSystem(), timeoutMs: 150000 });
  const g = claude.extractJson(raw); if (!g || !g.headline) throw new Error('Could not build the brief. Try again.');
  return store.saveBrief({ ...b, generated: g, generatedAt: new Date().toISOString() });
}

const replyCache = new Map(); // same question in same context gives the same answer, so pressing again does not change it
// Ask anything across ALL saved meetings (by topic, person, date). Not a spoken reply: a clear answer with where it came from.
async function ask(question, onDelta, { lines = [], sessionId = null } = {}) {
  const q = String(question || '').trim(); if (q.length < 3) throw new Error('Type a question.');
  const r = parseRecall(q) || { scope: 'search', label: 'all your saved meetings' };
  return recall(r, { question: q, lines, sessionId, onDelta });
}
// Instant, no AI: the saved meetings a question points at, with their stored summaries.
function find(question, { sessionId = null } = {}) {
  const q = String(question || '').trim(); const r = parseRecall(q) || { scope: 'search', label: 'all your saved meetings' };
  const pool = pick(r, { sessions: store.allSessions(), currentId: sessionId, question: q }).slice(0, 6);
  return { label: r.label, meetings: pool.map((s) => { const n = s.notes || {}; return { id: s.id, title: s.title, startedAt: s.startedAt, summary: n.summary || '', keyPoints: (n.keyPoints || []).slice(0, 5), actionItems: (n.actionItems || []).slice(0, 5) }; }) };
}
const EXPLAIN = /^\s*(so,?\s+|okay,?\s+|and\s+)?(what('s| is| are| does| do)|how (does|do|is|are)|explain|define|can you (explain|tell|walk)|could you (explain|tell)|tell me (about|what)|why (is|are|do|does)|difference between|what.s the difference|meaning of|walk me through)\b/i;
const isExplainer = (q) => EXPLAIN.test(String(q || '')) || /\b(stand(s)? for|full form of)\b/i.test(String(q || ''));
async function answer({ question, lines, sessionId, refine, previous, onDelta }) {
  const s = store.getSettings();
  const r = parseRecall(question);
  if (r && !refine) { const out = await recall(r, { question, lines, sessionId, onDelta }); return { kind: 'recall', ...out }; } // recaps are always allowed
  const brief = store.getBrief(store.getSettings().activeBrief);
  if (looksLikeInterview(lines) || briefDeclaresInterview(brief)) {
    return { kind: 'blocked', blocked: true, say: 'This call looks like a job interview, so live reply drafting is switched off. Notes, translation and word meanings still work, and Practice mode can rehearse with you.' };
  }
  const ck = [isExplainer(question) ? 'x' : '', question.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim(), s.activeBrief, (brief && brief.updatedAt) || '', (store.getProfile() || {}).card ? String((store.getProfile() || {}).card).length : 0, s.length, s.replyStyle, s.english, s.level].join('|');
  if (!refine && replyCache.has(ck)) return replyCache.get(ck);
  const memory = memoryFor(question + ' ' + recentContext(lines, 4), s);
  const prof = profileBlock();
  const web = s.allowWeb && needsWeb(question);
  const bb = briefBlock(brief, question);
  const pc = peopleContext(question + ' ' + recentContext(lines, 4));
  const prompt = `${pc ? `PEOPLE (earlier meetings, open promises):\n${pc}\n\n` : ''}${bb ? `BRIEF (prepared for this meeting):\n${bb}\n\n` : ''}${prof ? `PROFILE (facts about the user):\n${prof}\n\n` : ''}${memory ? `MEMORY (their documents and past meetings):\n${memory}\n\n` : ''}RECENT CONVERSATION:\n${recentContext(lines)}\n\nTHE OTHER SIDE JUST SAID:\n${question}${refine ? `\n\nPREVIOUS REPLY:\n${previous || ''}\n\nREFINE: ${refine}` : ''}`;
  const raw = await claude.run(prompt, {
    model: web ? s.smartModel : (refine ? s.fastModel : s.smartModel), system: P.answerSystem(s.target, s.replyStyle, s.myVoice, s.english, s.level, s.length, isExplainer(question)),
    tools: web ? ['WebSearch', 'WebFetch'] : [], onDelta, timeoutMs: web ? 90000 : 60000,
  });
  const explainer = isExplainer(question), parsed = parseReply(raw, explainer ? 'explain' : s.length);
  const sources = [bb, prof, memory, recentContext(lines), question, previous || ''].join('\n');
  // quality guard: tidy what code can tidy, then ONE focused rewrite if something serious remains, then warn about any figure that is not in their material
  parsed.beats = A.autofix(parsed.beats); let lr = A.lint(parsed.beats, { explainer, length: s.length, sources }), repaired = false;
  if (!refine && !web && lr.hard) {
    try {
      const fixedRaw = await claude.run(`${prompt}\n\nPREVIOUS REPLY:\n${parsed.beats.join(' ')}\n\nREFINE: ${A.repairNote(lr.violations)}`, { model: s.smartModel, system: P.answerSystem(s.target, s.replyStyle, s.myVoice, s.english, s.level, s.length, explainer), tools: [], timeoutMs: 45000 });
      const p2 = parseReply(fixedRaw, explainer ? 'explain' : s.length); p2.beats = A.autofix(p2.beats); const l2 = A.lint(p2.beats, { explainer, length: s.length, sources });
      if (p2.beats.length && l2.violations.filter((x) => x.hard).length <= lr.violations.filter((x) => x.hard).length) { Object.assign(parsed, p2); lr = l2; repaired = true; }
    } catch (e) { /* keep the first draft: it is still usable */ }
  }
  parsed.say = parsed.beats.join(' ');
  if (lr.ungrounded.length) parsed.missing = [...(parsed.missing || []), `Check before saying: ${lr.ungrounded.join(', ')} is not in your files or notes.`].slice(0, 3);
  const out = { kind: 'reply', ...parsed, repaired, quality: lr.violations.length, usedMemory: !!(memory || prof || bb), usedBrief: !!bb, usedWeb: web, needsProfile: !prof && !memory && !bb };
  if (!refine && !web && out.beats && out.beats.length) { replyCache.set(ck, out); if (replyCache.size > 80) replyCache.delete(replyCache.keys().next().value); }
  return out;
}

async function buildProfile() {
  const s = store.getSettings(); const docs = store.getDocs();
  const src = docs.map((d) => `### ${d.name}\n${d.text.slice(0, 12000)}`).join('\n\n').slice(0, 60000) + (s.aboutMe ? `\n\n### About me (written by the user)\n${s.aboutMe}` : '');
  if (src.trim().length < 40) throw new Error('Add your resume, links or a few lines about yourself first.');
  const raw = await claude.run(src, { model: s.smartModel, system: P.profileSystem(), timeoutMs: 120000 });
  const j = claude.extractJson(raw); if (!j || !j.card) throw new Error('Could not build the profile. Try again.');
  return store.setProfile({ card: String(j.card), hints: (j.hints || []).map(String).slice(0, 60) });
}

// ---- click a word: understand the WHOLE thing it belongs to (full name, company, multi-word term), with memory ----
const { spanAround, norm: enorm, clean: eclean } = require('./entities');
const toks = (t) => String(t || '').split(/\s+/).filter(Boolean);
const isCapTok = (w) => /^\p{Lu}/u.test(eclean(w));
/** Join the line with the end of the line before and the start of the line after, so a name split across two captions is still one name. */
function crossLine({ line, i, prev = [], next = [] }) {
  const own = toks(line); let head = [], tail = [];
  const pt = toks(prev[prev.length - 1] || ''), nt = toks(next[0] || '');
  if (i === 0 && pt.length && isCapTok(own[0]) && isCapTok(pt[pt.length - 1])) head = [pt[pt.length - 1].replace(/[.,;:!?]+$/, '')];
  if (i === own.length - 1 && nt.length && isCapTok(own[i]) && isCapTok(nt[0])) tail = [nt[0]];
  const all = [...head, ...own.slice(0, own.length - 1), tail.length ? own[own.length - 1].replace(/[.,;:!?]+$/, '') : own[own.length - 1], ...tail];
  return { text: all.join(' '), i: i + head.length, head: head.length, own: own.length };
}
/** Fast and local: which words the click really covers, and what was said about it in earlier meetings. */
function defineLocal({ line, i, prev, next, terms, term, sid }) {
  const book = store.entityBook(); const cx = crossLine({ line, i, prev, next });
  let sp = term ? null : spanAround(cx.text, cx.i, book, terms);
  const word = eclean(toks(line)[i] || term || '');
  const phrase = term || (sp && sp.phrase) || word;
  const hit = book.find(phrase) || (sp ? null : book.find(word));
  const out = { phrase, word, from: sp ? Math.max(0, sp.from - cx.head) : i, to: sp ? Math.min(cx.own - 1, sp.to - cx.head) : i, source: sp ? sp.source : 'word', mem: [], likely: '' };
  if (hit && hit.ambiguous) out.options = hit.candidates.map((c) => c.name);
  else if (hit) {
    if (hit.partOf && enorm(hit.partOf) !== enorm(phrase)) out.likely = hit.partOf;
    out.count = hit.n; out.meetingsCount = hit.meetings.length; out.entity = hit.name; if (hit.meaning) out.knownMeaning = hit.meaning;
    out.mem = hit.snips.filter((x) => x.sid !== sid).slice(-4).reverse().map((x) => ({ sid: x.sid, title: x.title, at: x.at, who: x.who, text: x.t }));
  }
  return out;
}
const DEF_PROMPT = (target) => `You explain what the user clicked on in a live meeting transcript, so they instantly sound informed.
You get: the clicked word, the sentence, nearby lines, a LOCAL GUESS of the full term, and MEMORY from their earlier meetings.
1) Decide the COMPLETE thing the click belongs to: the full person name, company, product, place, acronym or multi-word expression (a click on "Mark" before "Zuckerberg" means "Mark Zuckerberg"; a click on "phone" in "phone calls" means "phone calls" when the compound is what is meant). Fix likely speech-recognition spelling mistakes.
2) Explain it in ${target}. Be accurate and specific, not generic. For a public person or company give well-known facts (role, what they are known for). For anything you cannot know (a private person, an internal project) say what the meeting itself shows and do not invent.
3) Use MEMORY only when it clearly refers to the same thing.
Return ONLY JSON: {"phrase":"<the complete term>","kind":"person|company|place|product|acronym|term|word|phrase","meaning":"<2 to 3 short plain sentences: what it is>","inContext":"<one short line: what it means in THIS sentence>","who":"<for a person or company: role or what they are known for, else empty>","memory":"<one short line when it came up before and what was said, only if MEMORY clearly matches, else empty>","parts":[{"text":"<a word inside the phrase worth explaining on its own>","meaning":"<max 14 words>"}],"alternatives":[{"phrase":"<another thing the click could mean>","meaning":"<max 14 words>"}],"sure":true}
At most 3 parts and 2 alternatives, only when really useful. No markdown. Keep every field short.`;
async function define(arg, ctx) {
  const s = store.getSettings();
  const a = typeof arg === 'string' ? { line: ctx || arg, i: Math.max(0, toks(ctx || '').findIndex((w) => enorm(eclean(w)) === enorm(arg))), term: arg } : arg;
  const loc = defineLocal(a); const phrase = loc.phrase;
  const ck = [s.target, enorm(phrase), enorm(a.line).slice(0, 160), loc.mem.length, loc.count || 0].join('|');
  if (defCache.has(ck)) return { ...loc, ...defCache.get(ck), cached: true };
  const around = [...(a.prev || []).slice(-3), `>>> ${a.line}`, ...(a.next || []).slice(0, 2)].join('\n');
  const memo = [loc.mem.map((m) => `[${String(m.at).slice(0, 10)} "${m.title}"] ${m.who ? m.who + ': ' : ''}${m.text}`).join('\n'),
    s.useMemory ? mem.search(getIndex(), phrase, 2).map((h) => `[${h.src}] ${h.text.slice(0, 300)}`).join('\n') : ''].filter(Boolean).join('\n');
  const prompt = `CLICKED WORD: ${loc.word}\nLOCAL GUESS OF THE FULL TERM: ${loc.phrase}${loc.likely ? ` (this name also matches "${loc.likely}" from earlier meetings)` : ''}${loc.options ? ` (several people share this word: ${loc.options.join(', ')})` : ''}\n\nTRANSCRIPT AROUND IT:\n${around}\n\nMEMORY:\n${memo || '(nothing earlier about this)'}`;
  const raw = await claude.run(prompt, { model: s.fastModel, system: DEF_PROMPT(s.target), tools: [], timeoutMs: 40000 });
  const j = claude.extractJson(raw);
  const res = j && (j.meaning || j.phrase) ? {
    phrase: String(j.phrase || phrase).slice(0, 120), kind: String(j.kind || 'term'), meaning: String(j.meaning || '').slice(0, 500), inContext: String(j.inContext || '').slice(0, 240), who: String(j.who || '').slice(0, 240), memory: String(j.memory || '').slice(0, 300),
    parts: (Array.isArray(j.parts) ? j.parts : []).filter((x) => x && x.text && x.meaning).slice(0, 3).map((x) => ({ text: String(x.text), meaning: String(x.meaning).slice(0, 140) })),
    alternatives: (Array.isArray(j.alternatives) ? j.alternatives : []).filter((x) => x && x.phrase && x.meaning).slice(0, 2).map((x) => ({ phrase: String(x.phrase), meaning: String(x.meaning).slice(0, 140) })), sure: j.sure !== false,
  } : { phrase, kind: 'term', meaning: String(raw).trim().slice(0, 500), parts: [], alternatives: [], sure: true };
  defCache.set(ck, res); if (defCache.size > 300) defCache.delete(defCache.keys().next().value);
  return { ...loc, ...res };
}

async function notes(lines) {
  const s = store.getSettings();
  const t = lines.map((l) => `${l.who}: ${l.fixed || l.text}`).join('\n').slice(-60000);
  const raw = await claude.run(`TRANSCRIPT:\n${t}`, { model: s.smartModel, system: P.notesSystem(s.target), timeoutMs: 90000 });
  return claude.extractJson(raw) || { title: 'Meeting', summary: raw.slice(0, 600), keyPoints: [], decisions: [], actionItems: [], openQuestions: [], newWords: [] };
}

// The 60-second read of a saved meeting. Instant from the notes; the AI version replaces it and is kept with the meeting.
const S60 = require('./summary60');
async function s60(id, { ai = false } = {}) {
  const sess = store.getSession(id); if (!sess) throw new Error('Meeting not found.');
  const pack = (summary, source) => ({ source, text: S60.toText(summary), html: S60.toHtml(summary), words: S60.wordCount(summary) });
  const key = require('crypto').createHash('sha1').update(JSON.stringify([sess.notes && sess.notes.summary, sess.notes && sess.notes.decisions, sess.notes && sess.notes.actionItems, sess.lines && sess.lines.length])).digest('hex').slice(0, 12);
  const hit = store.getS60(id); if (hit && hit.key === key && hit.summary) return pack(hit.summary, hit.source);
  if (!ai) return pack(S60.fromNotes(sess), 'notes');
  const st = store.getSettings();
  const r = await S60.ensure({ ...sess, target: st.target }, (prompt, system) => claude.run(prompt, { model: st.fastModel, system, tools: [], timeoutMs: 40000, purpose: 'summary60' }));
  if (r.source === 'ai') store.setS60(id, { key, summary: r.summary, source: 'ai', at: new Date().toISOString() });
  return pack(r.summary, r.source);
}

async function summarize(prompt) {
  const s = store.getSettings();
  return (await claude.run(prompt, { model: s.smartModel, system: 'You compress meeting memory without losing facts that matter later. Plain text, no markdown.', timeoutMs: 90000 })).trim();
}
// Practice: rehearsal partner. Uses the user's own documents to ask realistic questions and critique answers.
async function practice({ mode, role, question, answerText, history, onDelta }) {
  const s = store.getSettings();
  const memory = mem.formatMemory(mem.search(getIndex(), `${role} experience skills projects`, 5), s.aboutMe);
  if (mode === 'ask') {
    return (await claude.run(`Role/situation to practise: ${role}\n\nThe user's background:\n${memory || '(none added yet)'}\n\nPreviously asked:\n${(history || []).join('\n') || '(nothing)'}\n\nAsk ONE realistic question, nothing else.`,
      { model: s.smartModel, system: P.practiceSystem(), onDelta })).trim();
  }
  return (await claude.run(`Role/situation: ${role}\nQuestion: ${question}\nThe user's spoken answer: ${answerText}\n\nThe user's background:\n${memory || '(none)'}\n\nGive feedback in 4 short parts, as plain sentences: what worked, what was vague, what to add from their real background, and a tighter version they could say in their own words. Do not invent experience they do not have.`,
    { model: s.smartModel, system: P.practiceSystem(), onDelta })).trim();
}

module.exports = { ask, find, prepareBrief, briefDeclaresInterview, parseReply, buildProfile, summarize, analyze, answer, define, defineLocal, crossLine, s60, notes, practice, getIndex };
