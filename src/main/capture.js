// Live capture: while a meeting is running, spot promises, decisions and open questions in each transcript line, locally and instantly (no AI call),
// so "Priya: send the Zeta budget by Friday" shows up as it is said. Pure functions + a small Tracker. PRECISION over recall: hedged, past-tense,
// hypothetical and room-directed talk ("can you hear me?") never becomes an item. Anything the user does not want can be dismissed in one tap.
const { parseDue } = require('./exec');

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---- due phrases: "by Friday", "next week", "end of month", "in 3 days", "Dec 15", "before the board meeting" (no date: kept as text, due null)
const WD = '(?:mon|tues?|wednes|thurs?|fri|satur|sun)day';
const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const EVENT = 'before (?:the|our|my|next|this) (?:[a-z]+ ){0,2}(?:meeting|call|review|launch|deadline|offsite|demo|release|sync|standup|presentation|kickoff)';
const DUE_RE = new RegExp(`\\b(?:${EVENT}|(?:(?:by|before|until|on|due|for)\\s+)?(?:(?:the\\s+)?end\\s+of\\s+(?:the\\s+)?(?:day|week|month|quarter|year)|eod|eow|eom|tomorrow(?:\\s+(?:morning|afternoon|evening))?|today|tonight|asap|(?:this|next)\\s+(?:week|month|quarter)|(?:(?:this|next|coming)\\s+)?${WD}(?:\\s+(?:morning|afternoon|evening))?|${MON}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}|in\\s+(?:\\d+|a|an|one|two|three|four|five|six|seven)\\s+(?:day|week|month)s?|\\d{4}-\\d\\d-\\d\\d))\\b(?!['’]s\\b)`, 'i');

// ---- vocabulary
const HEDGE_Q = /\b(?:maybe|perhaps|possibly|probably|someday|some day|one day|at some point|eventually|hypothetically|in theory|i wish|i guess|i suppose|not sure)\b/i;
const HEDGE = new RegExp(HEDGE_Q.source + "|\\b(?:might|hopefully|if|unless|ideally|would love|would like|would be (?:nice|great|good)|wouldn't|we could|i could|it could|could potentially|should probably|i think|i feel like|i hope|kind of|sort of|i'd|we'd|you'd|i would|we would)\\b", 'i');
const FILLER = /^(?:(?:ok|okay|yeah|yes|yep|sure|so|and|but|well|right|alright|all right|great|cool|good|perfect|then|now|um+|uh+|er|hmm|actually|also|anyway|thanks|thank you|got it|noted|awesome|fine|absolutely|definitely|of course|hey|hi)\b[,.]?\s*)+/i;
const INNER = /^(?:(?:definitely|also|just|then|first|really|certainly|absolutely|totally|gladly|happily|quickly|personally|go ahead and|go and|make sure (?:to|that i|that we)|be sure to|try to|need to|have to|get to|plan to)\s+)+/i;
const NOT_NAME = new Set('i we you he she they it the a an this that these those there here what who when where why how which and but or so if then now today tomorrow tonight yesterday everyone someone anyone nobody everybody please yes no ok okay yeah well also just maybe perhaps can could would should will shall let lets hey hi hello thanks thank good great sure right monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december'.split(' '));
// Verbs that are never a task ("I'll be honest", "let me know", "I'll see"), and weak verbs that only count with a due date.
const HARD = new Set('be know say see think hear speak admit stop leave hang wait hold repeat explain walk show mute unmute join turn stay remember not never no go wonder guess tell understand learn'.split(' '));
const NEEDS_DUE = new Set('have get make do work put give bring keep'.split(' '));
const STRONG = /^(?:send|share|draft|write|prepare|schedule|book|e-?mail|review|update|circulate|follow[ -]up|fix|ship|finali[sz]e|finish|complete|create|set ?up|check|confirm|loop|call|ring|ping|message|text|reach out|introduce|get back|sort|organi[sz]e|order|post|upload|deliver|submit|file|pull together|put together|look into|look at|investigate|take a look|take care|take the lead|own|handle|lead|drive|build|test|deploy|release|publish|forward|resend|remind|coordinate|arrange|ask|connect|plan|document|summari[sz]e|compile|gather|add|remove|cancel|renew|sign|negotiate|pay|invoice|hire|brief|present|research|analy[sz]e|estimate|quote|clarify|escalate|propose|pitch|circle back|pick up)\b/i;
const CHATTER = /\b(?:my screen|the screen|share screen|a (?:second|minute|moment|sec)|one (?:second|minute|moment)|hear me|see me|see my)\b|^(?:start|begin|kick off|open|close|wrap|jump|dive) (?:by|with|in|on|up)\b|^(?:get started|move on|talk about|take you|walk you|pull up|bring up|put it|let you|let us|let everyone)\b/i;

/** First due phrase in `s` -> { whenText, rest } where rest is `s` without it. */
function takeDue(s) {
  const m = DUE_RE.exec(s); if (!m) return { whenText: '', rest: s };
  return { whenText: m[0].trim(), rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
}
/** Clean what is left of a sentence into a task: sentence case, no trailing punctuation or pleasantries, <=120 chars on a word boundary. */
function tidy(s) {
  s = String(s || '').replace(/\s+/g, ' ').replace(/(?:[,.;]?\s+(?:ok|okay|right|then|please|thanks|thank you|alright|sounds good|got it|for you|for us|no problem))+[\s.?!]*$/i, '').replace(/^[\s,;:.-]+|[\s,;:.!?-]+$/g, '').replace(/\b(?:by|on|before|until|for|in|at)$/i, '').replace(/[\s,;:.-]+$/g, '');
  if (s.length > 120) s = s.slice(0, 120).replace(/\s+\S*$/, '').replace(/[\s,;:.-]+$/g, '');
  return cap(s);
}

const wordsOf = (s) => String(s).split(/\s+/).filter(Boolean);
const nameOk = (n) => !!n && !NOT_NAME.has(n.split(' ')[0].toLowerCase());

// ---- decisions: [regex, confidence, how to build `what` from the match and the rest]
const GO = (g) => (/^go/i.test(g) ? 'Go with ' : /^mov/i.test(g) ? 'Move forward with ' : /^stick/i.test(g) ? 'Stick with ' : 'Proceed with ');
const DECISIONS = [
  [/\bwe(?:'ve| have)? decided\b[:,]?\s*(to |on |that )?/i, 0.85, (m) => (/^on/i.test(m[1] || '') ? 'Decided on ' : '')],
  [/\bthe decision (?:is|was)\b[:,]?\s*(?:to |that )?/i, 0.85, () => ''],
  [/\b(?:we(?:'re| are| will|'ll)(?: (?:going to|gonna))?|let's)\s+(?:go ahead and )?(go(?:ing)?(?: ahead)? with|mov(?:e|ing) forward with|stick(?:ing)? with|proceed(?:ing)? with)\s+/i, 0.72, (m) => GO(m[1])],
  [/\bwe(?:'ve| have|'re| are)? agreed (?:to |on |that )/i, 0.75, () => ''],
  [/^agreed\b[,:]?\s*(?:to |on |that )?/i, 0.65, () => 'Agreed: '],
  [/^approved\b[,:.]?\s*/i, 0.65, () => 'Approved: '],
];
function decision(s) {
  if (/\bas (?:we )?agreed\b/i.test(s)) return null;
  for (const [re, conf, pre] of DECISIONS) {
    const m = re.exec(s); if (!m) continue;
    const rest = s.slice(m.index + m[0].length).trim(); if (wordsOf(rest).length < 2 || (conf < 0.7 && wordsOf(rest).length < 3)) continue;
    const { whenText, rest: r2 } = takeDue(rest);
    return { kind: 'decision', who: 'Team', what: tidy(pre(m) + r2), whenText, conf };
  }
  const a = /\b(?:was|is|been|got|were|are|we(?:'ve)?|have) approved\b\s*(.*)$/i.exec(s);
  if (a) { const subj = s.slice(0, a.index).replace(/^(?:the|our)\s+/i, '').trim(), obj = a[1].trim(), t = /^we/i.test(a[0]) ? obj : subj; if (wordsOf(t).length >= 2) return { kind: 'decision', who: 'Team', what: tidy('Approved: ' + t), whenText: '', conf: 0.65 }; }
  return null;
}

// ---- open questions that need an answer later
function question(s) {
  let m;
  if ((m = /\bwe(?: still| really)? need to (find out|figure out|work out|determine|clarify|understand)\b\s*(.*)$/i.exec(s)) || (m = /\bwe(?: still| really)? need to (check|confirm)\s+((?:whether|if|who|what|when|how|why|where|with)\b.*)$/i.exec(s))) return mkQ('Team', m[1] + ' ' + m[2], 0.7);
  if ((m = /\bsomeone (?:needs to|has to|must) (check|find out|confirm|look into|figure out|clarify|verify|chase(?: up)?)\b\s*(.*)$/i.exec(s))) return mkQ('Unassigned', m[1] + ' ' + m[2], 0.72);
  if ((m = /\bopen questions?\b(?: is| was| here is| remains)?[:,]?\s*(.*)$/i.exec(s))) { const r = m[1].trim(); if (wordsOf(r).length >= 2) return mkQ('Unassigned', /^(?:who|what|when|where|why|how|whether|if|do|does|is|are|can|should)\b/i.test(r) ? r : 'open question ' + r, 0.8); }
  if ((m = /\b(who (?:owns|will own|is going to own|is responsible for|is the owner of|is handling|is taking|is accountable for)\b.*)$/i.exec(s.replace(/\bwho's\b/gi, 'who is')))) return mkQ('Unassigned', m[1], 0.7);
  return null;
}
function mkQ(who, text, conf) { const { whenText, rest } = takeDue(text); const what = tidy(rest); return wordsOf(what).length >= 2 ? { kind: 'question', who, what, whenText, conf } : null; }

// ---- actions: first person, "let me", team, a named person, or a request to someone
const LEADS = [
  [/^(?:i(?:'ll| will| am going to|'m going to|'m gonna| am gonna))\s+/i, 'me', 0.7],
  [/^(?:i(?: need to| have to|'ve got to| have got to| gotta| must))\s+/i, 'me', 0.6],
  [/^(?:i can (?=(?:take|handle|own|do) ))/i, 'me', 0.6],
  [/^let me\s+/i, 'me', 0.65, true],
  [/^(?:we(?:'ll| will| are going to|'re going to|'re gonna| are gonna| need to| have to|'ve got to| must)|everyone (?:will|needs to)|let's)\s+/i, 'team', 0.55, true],
];
function action(s, speaker, q) {
  let who, conf, strictVerb = false, rest, m;
  if (!q) for (const [re, w, c, strict] of LEADS) if ((m = re.exec(s))) { who = w === 'me' ? speaker : 'Team'; conf = c; strictVerb = !!strict; rest = s.slice(m[0].length); break; }
  if (!who && !q && (m = /^([\p{Lu}][\p{L}'-]+(?: [\p{Lu}][\p{L}'-]+)?)(?:'s (?:going to|gonna)|,? (?:will|'ll|is going to|is gonna|needs to|has to)),?\s+/u.exec(s)) && nameOk(m[1])) { who = m[1]; conf = 0.7; rest = s.slice(m[0].length); }
  if (!who && !q && (m = /^([\p{Lu}][\p{L}'-]+),?\s+(?:you(?:'ll| will)\s+|you\s+(?=(?:take|own|handle|lead|drive|run|pick up)\b))/u.exec(s)) && nameOk(m[1])) { who = m[1]; conf = 0.7; rest = s.slice(m[0].length); }
  if (!who && (m = /^(?:((?!(?:Please|Can|Could|Would|Will)\b)[\p{Lu}][\p{L}'-]+)[, ]+\s*)?(?:(?:[Cc]an|[Cc]ould|[Ww]ould|[Ww]ill) you(?: please)?|[Pp]lease)\s+/u.exec(s)) && (!m[1] || nameOk(m[1]))) {
    who = m[1] || 'Unassigned'; conf = 0.6; strictVerb = true; rest = s.slice(m[0].length);
    const t = /,\s*([\p{Lu}][\p{L}'-]+)\s*[?.!]*$/u.exec(rest); if (t && nameOk(t[1])) { if (!m[1]) who = t[1]; rest = rest.slice(0, t.index); }
  }
  if (!who) return null;
  rest = rest.trim(); const tried = /^(?:\w+ ){0,3}try to\b/i.test(rest); rest = rest.replace(INNER, '').trim();
  const verb = (/^[a-z-]+/i.exec(rest) || [''])[0].toLowerCase(); if (!verb || HARD.has(verb) || CHATTER.test(rest)) return null;
  const { whenText, rest: r2 } = takeDue(rest); const what = tidy(r2), strong = STRONG.test(what) || /^have .* (?:ready|done|finished|sorted|out|over)$/i.test(what);
  if (wordsOf(what).length < 2 || /\b(?:me|us|you)\s*$/i.test(what) && wordsOf(what).length < 3) return null;
  if (wordsOf(what).length <= 2 && /^(?:it|that|this|them|those|these|one)$/i.test(wordsOf(what)[1]) && !whenText) return null;
  if ((strictVerb || NEEDS_DUE.has(verb)) && !strong && !whenText) return null;
  conf += (strong ? 0.1 : 0) + (whenText ? 0.1 : 0) - (tried ? 0.1 : 0);
  return { kind: 'action', who, what, whenText, conf };
}

/** Split a line into clauses: sentences, then "..., and I'll ..." / "..., and Sam will ..." style compounds. */
function clauses(text) {
  let t = String(text || '').replace(/[’‘]/g, "'").replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.(?=\s+\d)/g, '$1').replace(/\b(?:um+|uh+|erm|you know)\b[,]?\s*/gi, '').replace(/\b([\w']+)(?:\s+\1\b)+/gi, '$1').replace(/\s+/g, ' ').trim();
  const out = [];
  for (const sent of t.split(/(?<=[.!?])\s+(?=\S)/)) for (const c of sent.split(/[;,]?\s+(?:and then|and|but|then)\s+(?=(?:[Ii]'ll|[Ii] will|[Ww]e'll|[Ww]e will|[Ll]et's|\p{Lu}[\p{L}'-]+ (?:will|is going to)\b))/u)) if (c.trim()) out.push(c.trim());
  return out;
}

/** Candidates in one transcript line. `who` is the speaker label; `now` defaults to the line time. */
function detect(line, opts = {}) {
  if (!line) return [];
  const text = line.fixed || line.text || ''; if (!text) return [];
  const speaker = opts.who || line.who || (line.stream === 'mic' ? 'You' : line.stream === 'sys' ? 'Them' : 'Unassigned');
  const now = opts.now != null ? opts.now : (line.ts || Date.now()); const out = [];
  for (const raw of clauses(text)) {
    let s = raw.replace(FILLER, '').trim(); if (s.length < 8) continue;
    const q = /\?\s*$/.test(s) && !/,\s*(?:ok|okay|right|alright)\?$/i.test(s); // "..., ok?" is a tag, not a question
    const lead = DUE_RE.exec(s); let leadDue = ''; // "By Friday I'll send the report"
    if (lead && lead.index === 0 && /^[,\s]/.test(s.slice(lead[0].length)) && s.length - lead[0].length > 8) { leadDue = lead[0]; s = s.slice(lead[0].length).replace(/^[,\s]+/, ''); }
    let c = null;
    if (!HEDGE_Q.test(s)) c = question(s);
    if (!c && !HEDGE.test(s) && !q) c = decision(s);
    if (!c && !HEDGE.test(s)) c = action(s, speaker, q);
    if (!c || !c.what) continue;
    if (!c.whenText && leadDue) c.whenText = leadDue;
    out.push({ kind: c.kind, who: c.who, what: c.what, whenText: c.whenText, due: c.whenText ? parseDue(c.whenText, now) : null, lineId: line.id != null ? line.id : null, confidence: Math.round(Math.min(0.95, c.conf) * 100) / 100, quote: raw.slice(0, 200) });
  }
  return out;
}

const STOP = new Set('the a an to of for on in at by with and or my our your this that it its is are be will i we you me us them send'.split(' ').filter((w) => w !== 'send'));
const toks = (s) => new Set(norm(s).split(' ').filter((w) => w && !STOP.has(w)));
const similar = (a, b) => { const x = toks(a), y = toks(b), small = Math.min(x.size, y.size); if (!small) return false; let n = 0; for (const w of x) if (y.has(w)) n++; return (small >= 2 && n === small) || n / (x.size + y.size - n) >= 0.6; };
const loose = (w) => /^(?:unassigned|team)$/i.test(w);

/** Everything captured in one live meeting: new candidates only, restatements merged, and what the user confirmed, dismissed or edited. */
class Tracker {
  constructor() { this.items = []; this.seq = 0; }
  /** Run detect on a line; returns only the candidates that are NEW (a restatement fills in the date or owner of an earlier one instead). */
  add(line, opts = {}) {
    const fresh = [], now = opts.now != null ? opts.now : (line && line.ts) || Date.now();
    for (const c of detect(line, opts)) {
      const old = this.items.find((i) => i.kind === c.kind && (norm(i.who) === norm(c.who) || loose(i.who) || loose(c.who)) && similar(i.what, c.what));
      if (old) {
        old.mentions++; old.confidence = Math.max(old.confidence, c.confidence);
        if (!old.whenText && c.whenText) { old.whenText = c.whenText; old.due = c.due; }
        if (loose(old.who) && !loose(c.who) && !old.edited) old.who = c.who;
        continue;
      }
      const item = { id: 'c' + (++this.seq), ...c, status: 'new', mentions: 1, now, ts: line.ts || now };
      this.items.push(item); fresh.push({ ...item });
    }
    return fresh;
  }
  list() { return this.items.map((i) => ({ ...i })); }
  _get(id) { return this.items.find((i) => i.id === id) || null; }
  dismiss(id) { const i = this._get(id); if (!i) return null; i.status = 'dismissed'; return { ...i }; }
  confirm(id) { const i = this._get(id); if (!i) return null; i.status = 'confirmed'; return { ...i }; }
  /** Fix the owner, wording or date; due is recomputed from the new whenText. */
  edit(id, patch = {}) {
    const i = this._get(id); if (!i) return null;
    if (patch.who != null) i.who = String(patch.who).trim() || 'Unassigned';
    if (patch.what != null && String(patch.what).trim()) i.what = tidy(patch.what);
    if (patch.whenText != null) { i.whenText = String(patch.whenText).trim(); i.due = i.whenText ? parseDue(i.whenText, i.now) : null; }
    i.edited = true; if (i.status === 'new') i.status = 'confirmed'; return { ...i };
  }
  /** Meeting-notes shape: confirmed items, plus undismissed ones the detector was confident about (>= 0.6). */
  toNotes() {
    const keep = this.items.filter((i) => i.status !== 'dismissed' && (i.status === 'confirmed' || i.kind === 'question' || i.confidence >= 0.75 || (i.confidence >= 0.6 && (i.due || (i.who && !/^(?:Them|You|Unassigned|Team)$/.test(i.who))))));
    return {
      actionItems: keep.filter((i) => i.kind === 'action').map((i) => ({ who: i.who, what: i.what, when: i.whenText || i.due || '' })),
      decisions: keep.filter((i) => i.kind === 'decision').map((i) => i.what),
      openQuestions: keep.filter((i) => i.kind === 'question').map((i) => i.what),
    };
  }
}
module.exports = { detect, Tracker, clauses, takeDue };
