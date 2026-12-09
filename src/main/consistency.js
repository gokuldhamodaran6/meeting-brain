// Live consistency watch: warns when what someone SAYS conflicts with what the RECORD says (a briefing, earlier meetings, notes):
// a number that differs for the same subject, or a reversal of an earlier decision. Pure local code, no AI, instant.
// Precision beats recall: a false alarm in front of a CEO is worse than a miss, so every uncertain case is silently skipped
// (hypotheticals, questions, ranges, "up to", growth deltas, "in 3 weeks", "12% of revenue", comparison sentences, unclear subjects).
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const SHOW_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NUM = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
const UN = 'one|two|three|four|five|six|seven|eight|nine', TEEN = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen', TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const WNUM = `(?:(?:${UN})\\s+hundred(?:\\s+(?:and\\s+)?(?:(?:${TENS})(?:[-\\s](?:${UN}))?|${TEEN}|${UN}))?|a\\s+hundred|(?:${TENS})(?:[-\\s](?:${UN}))?|${TEEN}|${UN}|a\\s+dozen|dozen)`;
const SCALE = '(?:\\s?(thousand|million|billion|mil|bn|mm)\\b|(k|m|b)\\b)';
const SCALES = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mil: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
const CUR = { dollar: '$', dollars: '$', bucks: '$', usd: '$', euro: '€', euros: '€', eur: '€', pound: '£', pounds: '£', gbp: '£' };
const W1 = { zero: 0 };
UN.split('|').forEach((w, i) => { W1[w] = i + 1; }); TEEN.split('|').forEach((w, i) => { W1[w] = 10 + i; }); TENS.split('|').forEach((w, i) => { W1[w] = 20 + i * 10; });

const STOP = new Set(('a an the this that these those my our your their his her its it we you i they he she me us them who whom which what whose there here ' +
  'is are was were be been being am do does did done have has had having will would shall should can could may might must let get gets got go goes going went gone make makes made need needs needed want wants wanted like see say says said ' +
  'think thought know take takes took give gave put set keep kept hit hits reach reached grew grow grows rose rise rises fell fall falls drop drops dropped came come comes coming remain remains stay stays become became ' +
  'hire hires pay pays paid add adds cut cuts raise raises save saves spent worth ran built bought sold won lost sent told found held began brought chose chosen thought ' +
  'in on at by for from to of with without into onto over under about around roughly approximately nearly almost across through during since until till than then so but and or nor because while when whereas although though if unless as ' +
  'up down off out also only just still already even now currently actually basically really very quite more less most least much many some any each every all both few another other again once yes no not never maybe probably okay ok well ' +
  "isn't aren't wasn't weren't don't doesn't didn't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't we're we've we'll we'd i'm i've i'll i'd you're you've you'll they're they've they'll it'll that'll let's lets").split(/\s+/));
const DET = new Set('the a an our their its your my this that his her'.split(' '));
const QUAL = new Set(('last next previous prior current new old original revised updated initial final first second third target goal forecast projected projection expected actual planned proposed approved estimated estimate baseline ' +
  'total net gross average avg median mean max maximum min minimum base blended annual annualized monthly quarterly weekly daily yearly ytd cumulative per year quarter month week this').split(' '));
const GENERIC = new Set('people person thing stuff item number amount figure value result metric kpi level folk individual unit one ones'.split(' '));
const STATIVE = new Set('is are was were be been has have had at of total'.split(' '));
const COUNTISH = new Set('headcount size count capacity seat'.split(' '));
const MONEYISH = new Set('revenue budget cost price spend spending arr mrr sale profit margin funding raise valuation ebitda income expense salary fee deal contract quota pipeline booking capex opex cash burn payment invoice bonus loss saving'.split(' '));
const EDOK = new Set(['speed', 'hundred', 'embed', 'seed', 'breed']);
const ALIAS = [[/head[ -]count/g, 'headcount'], [/annual recurring revenue/g, 'arr'], [/monthly recurring revenue/g, 'mrr'], [/customer acquisition cost/g, 'cac'], [/go[- ]live/g, 'launch'], [/\bpricing\b/g, 'price'], [/\bsign[- ]?ups?\b/g, 'signup'], [/run[- ]rate/g, 'runrate']];
const isQual = (t) => QUAL.has(t) || /^q[1-4]$/.test(t) || /^fy\d{2,4}$/.test(t) || /^(19|20)\d\d$/.test(t) || /^h[12]$/.test(t);
const verbish = (t) => /ed$/.test(t) && t.length > 4 && !EDOK.has(t);
const isContent = (t) => !!t && !STOP.has(t) && !verbish(t) && (!/^\d/.test(t) || isQual(t));
const stem = (t) => { t = t.replace(/['’]s$/, ''); if (/ies$/.test(t) && t.length > 4) return t.slice(0, -3) + 'y'; if (/(ss|us|is)$/.test(t) || t.length <= 3) return t; if (/(ch|sh|x)es$/.test(t)) return t.slice(0, -2); return /s$/.test(t) ? t.slice(0, -1) : t; };
const words = (s) => { let t = String(s).toLowerCase(); for (const [re, to] of ALIAS) t = t.replace(re, to); return t.match(/[a-z0-9][a-z0-9'’&-]*/g) || []; };
const keyOf = (tokens) => [...new Set(tokens)].sort().join(' ');
const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const wordsToNum = (s) => { let tot = 0, cur = 0; for (const w of String(s).toLowerCase().split(/[-\s]+/)) { if (w === 'a' || w === 'and') continue; if (w === 'dozen') cur = (cur || 1) * 12; else if (w === 'hundred') cur = (cur || 1) * 100; else if (W1[w] != null) cur += W1[w]; } return tot + cur; };
const valOf = (s) => (/^\d/.test(s) ? num(s) : wordsToNum(s));

/** Split into sentences (keeps offsets), tolerant of bullets, markdown and abbreviations. */
function splitSentences(text) {
  const t = String(text == null ? '' : text), out = [], ABBR = /(?:^|\s)(?:e\.g|i\.e|approx|vs|etc|mr|mrs|ms|dr|no|inc|ltd|st|jr|sr|u\.s)$/i;
  for (const line of t.split('\n')) {
    const base = t.indexOf(line); let from = 0; const re = /[.!?]+(?=\s|$)/g; let m;
    const push = (end) => { const raw = line.slice(from, end); const s = raw.replace(/^\s*(?:[-*•>]|\d+[.)]|#{1,6})\s+/, '').replace(/\*\*|__/g, '').trim(); if (s) out.push({ text: s, at: base + from + Math.max(0, raw.indexOf(s)) }); from = end; };
    while ((m = re.exec(line))) {
      const end = m.index + m[0].length, nxt = line.slice(end).trimStart()[0];
      if (ABBR.test(line.slice(0, m.index)) || (nxt && /[a-z]/.test(nxt))) continue;
      push(end);
    }
    push(line.length);
  }
  return out;
}

// Hedged, hypothetical or question talk is never a claim.
const IRREALIS = /\?|\b(?:if|would|could|might|maybe|perhaps|suppose|assuming|assume|imagine|hypothetically|what if|let's say|say we|for example|for instance|e\.g\.|should|whether|unless)\b/i;
const HEDGE = /\?|\b(?:maybe|perhaps|might|could|possibly|probably|potentially|what about|how about|should|shall we|do we|are we|can we|would|wondering|thinking (?:about|of)|considering|leaning|tempted|if we|if you|unless|options|whether|not sure|i guess|suppose|assuming|hypothetically|what if|idea|proposal|suggest|recommend|propose|prefer|i think|compare|versus)\b/i;
const irrealis = (s) => IRREALIS.test(s);

function findMatches(s) {
  const found = [], taken = [];
  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
  const add = (m) => { if (free(m.start, m.end)) { taken.push([m.start, m.end]); found.push(m); } };
  const each = (re, f) => { re.lastIndex = 0; let m; while ((m = re.exec(s))) { const r = f(m); if (r) add({ start: m.index, end: m.index + m[0].length, raw: m[0].trim(), ...r }); if (m[0] === '') re.lastIndex++; } };
  const days = (y, mo, d) => Date.UTC(y, mo - 1, d) / 864e5;
  each(/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (m) => { const y = +m[1], mo = +m[2], d = +m[3]; return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { kind: 'date', unit: 'day', value: days(y, mo, d), md: days(2000, mo, d), year: y } : null; });
  const dateOf = (mon, d, y) => { const mo = MONTHS[mon.toLowerCase().slice(0, 4) === 'sept' ? 'sept' : mon.toLowerCase().slice(0, 3)]; d = +d; if (!mo || d < 1 || d > 31) return null; return { kind: 'date', unit: 'day', value: days(y ? +y : 2000, mo, d), md: days(2000, mo, d), year: y ? +y : null }; };
  each(new RegExp(`\\b(${MON})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+((?:19|20)\\d{2})\\b)?`, 'gi'), (m) => (/^[A-Z]/.test(m[1]) && !/^\s*(?:%|percent)/.test(s.slice(m.index + m[0].length)) ? dateOf(m[1], m[2], m[3]) : null));
  each(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON})\\b\\.?(?:,?\\s+((?:19|20)\\d{2})\\b)?`, 'gi'), (m) => (/^[A-Z]/.test(m[2]) ? dateOf(m[2], m[1], m[3]) : null));
  each(/\bQ([1-4])\b(?:[\s']?(20\d{2})|\s?FY\s?(\d{2}|20\d{2})|'(\d{2}))?/gi, (m) => { const y = m[2] || m[3] || m[4]; return { kind: 'date', unit: 'quarter', value: +m[1], year: y ? (+y < 100 ? 2000 + +y : +y) : null, quarter: true }; });
  const money = (cur, n, sc, sw) => ({ kind: 'money', unit: cur, value: num(n) * (SCALES[(sc || sw || '').toLowerCase()] || 1) });
  each(new RegExp(`([$€£])\\s?(${NUM})${SCALE}?`, 'gi'), (m) => money(m[1], m[2], m[4], m[3]));
  each(new RegExp(`(?<![\\w.$€£])(${NUM})${SCALE}?\\s?(dollars?|bucks|usd|euros?|eur|pounds?|gbp)\\b`, 'gi'), (m) => money(CUR[m[4].toLowerCase()], m[1], m[3], m[2]));
  each(new RegExp(`\\b(USD|EUR|GBP)\\s?(${NUM})${SCALE}?`, 'gi'), (m) => money(CUR[m[1].toLowerCase()], m[2], m[4], m[3]));
  each(new RegExp(`(?<![\\w.$€£])(${NUM}|${WNUM})\\s?(%|percentage\\s+points?\\b|percent\\b|per\\s?cent\\b|pct\\b)`, 'gi'), (m) => ({ kind: 'percent', unit: '%', value: valOf(m[1]), delta: /points?/i.test(m[2]) }));
  each(new RegExp(`(?<![\\w.$€£])(${NUM})\\s?[x×](?![\\w])`, 'gi'), (m) => ({ kind: 'count', unit: 'x', value: num(m[1]) }));
  each(new RegExp(`(?<![\\w.$€£])(${NUM}|${WNUM})[\\s-]?(day|week|month|year|hour|hr)s?\\b`, 'gi'), (m) => ({ kind: 'duration', unit: 'day', value: valOf(m[1]) * { day: 1, week: 7, month: 30.4, year: 365.25, hour: 1 / 24, hr: 1 / 24 }[m[2].toLowerCase()] }));
  each(new RegExp(`(?<![\\w.$€£])(${NUM})${SCALE}`, 'gi'), (m) => ({ kind: 'scaled', unit: '', value: num(m[1]) * SCALES[(m[2] || m[3]).toLowerCase()] }));
  each(new RegExp(`(?<![\\w.$€£-])(${NUM}|${WNUM})(?![,.]?\\d)\\s+([a-z][a-z'-]+)`, 'gi'), (m) => {
    const v = valOf(m[1]), w = m[2].toLowerCase(); if (!(v >= 2) || (v >= 1900 && v <= 2100 && /^\d/.test(m[1]))) return null;
    if (!(/^(?:people|staff|fte|ftes|folks|headcount)$/.test(w) || (w.length > 3 && /s$/.test(w) && !/^(?:times|minutes|seconds|points|dollars|years|hours|days|weeks|months|bucks|pounds|euros|percent|sprints?|others|ones|things|as|us)$/.test(w) && !STOP.has(w)))) return null;
    return { kind: 'count', unit: 'count', value: v, end: m.index + m[1].length };
  });
  each(new RegExp(`(?<![\\w.$€£-])(${NUM}|${WNUM})(?![,.]?\\d)(?=\\s*(?:[.,;:!?)]|$|\\s(?:and|but|or|with|now|today|currently|is|are|was|were|will|should)\\b))`, 'gi'), (m) => { const v = valOf(m[1]); return v >= 2 && !(v >= 1900 && v <= 2100) ? { kind: 'count', unit: 'count', value: v, bare: true } : null; });
  return found.sort((a, b) => a.start - b.start);
}

/** Period words anywhere in the sentence ("Q3", "last year", "in March", "2025") qualify every number in it, so Q3 never equals Q4. */
function sentenceQuals(s, ms) {
  const q = [], inMatch = (i) => ms.some((m) => i >= m.start && i < m.end);
  for (const m of ms) if (m.quarter && m.qualifier) q.push('q' + m.value, ...(m.year ? [String(m.year)] : []));
  s.replace(/\b(19|20)\d{2}\b/g, (x, _a, i) => { if (!inMatch(i)) q.push(x.toLowerCase()); return x; });
  s.replace(/\bFY\s?'?(\d{2,4})\b/gi, (x, y) => { q.push('fy' + y); return x; });
  s.replace(/\b(last|next|previous|prior|this|current)\s+(year|quarter|month|week)\b/gi, (x, a, b) => { q.push(a.toLowerCase(), b.toLowerCase()); return x; });
  s.replace(/\b(ytd|h1|h2)\b/gi, (x) => { q.push(x.toLowerCase()); return x; });
  s.replace(new RegExp(`\\b(?:in|for|during|of|through|since)\\s+(${MON})\\b(?!\\s+\\d)`, 'g'), (x, mo) => { q.push(mo.toLowerCase().slice(0, 3)); return x; });
  return [...new Set(q)];
}

const BOUND_PRE = /(?:over|under|above|below|at least|at most|up to|more than|less than|fewer than|no more than|no less than|max(?:imum)?(?: of)?|min(?:imum)?(?: of)?|top|exceed(?:s|ing)?|beyond|within)\s*$/i;
const BOUND_POST = /^\s*(?:or more|or less|or fewer|plus\b|\+|minimum|maximum|max\b|min\b|at most|at least)/i;
const DELTA_PRE = /(?:grew|grow|grows|growing|up|down|increas(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|rose|fell|drop(?:s|ped)?|declin(?:e|es|ed|ing)|cut|cuts|reduc(?:e|es|ed|ing)|boost(?:s|ed)?|gain(?:s|ed)?|lift(?:s|ed)?|sav(?:e|es|ed|ing)|improv(?:e|es|ed)|by|plus|minus|\+|-)\s*$/i;
const DELTA_POST = /^\s*(?:growth|increase|decrease|decline|drop|reduction|higher|lower|more|less|up|down|uplift|improvement|gain|savings?|cut|off|faster|slower|bigger|smaller|better|worse|ahead|behind)\b/i;
const REF_PRE = /(?:from|than|versus|vs\.?|compared (?:to|with)|instead of|rather than|previously|used to be|before)\s*$/i;
const REL_PRE = /(?:in|within|after|another|next|last|past|every|each|per|first|just|only|at)\s*$/i;
const REL_POST = /^\s*(?:from now|ago|away|out|later|from today|from then)/i;
const SCOPE = /^\s*(?:in|at|for|across|among|within|from|on|of|per|under|inside|outside|excluding|including|with)\s+(?:(?:the|our|their|its|all|each|every)\s+)?(\S+)/i;
const PAST = /\b(?:last time|previously|originally|initially|at first|back then|used to|earlier|before|in the past|last (?:round|cycle|sprint|release|version|draft))\b/i;
const FUTURE = /\b(?:will|won't|going to|gonna|plan(?:s|ned|ning)? to|expect(?:s|ed|ing)?|aim(?:s|ed|ing)?|hope|hoping|want(?:s|ed)?|need(?:s|ed)?|must|aiming)\b/i;

function factsOf(s) {
  const ms = findMatches(s), out = [];
  const hard = /[;:!?()]|,(?!\d)|\.(?=\s|$)/g;
  // a quarter followed by a noun ("Q3 revenue") is a period qualifier, not a date fact
  const other = ms.some((m) => m.kind !== 'date');
  for (const m of ms) if (m.quarter && (other || /^\s*[a-z]{3,}/i.test(s.slice(m.end)) && isContent(words(s.slice(m.end))[0]))) m.qualifier = true;
  const quals = sentenceQuals(s, ms);
  ms.forEach((m, i) => {
    if (m.qualifier) return;
    const head = s.slice(0, m.start); const pm = ms.slice(0, i).filter((x) => !x.quarter).pop(); let lo = pm ? pm.end : 0, h, lastHard = -1; hard.lastIndex = 0; while ((h = hard.exec(head))) lastHard = h.index; lo = Math.max(lo, lastHard + 1);
    const pre = s.slice(lo, m.start), post = s.slice(m.end).split(hard)[0], post0 = s.slice(m.end), clause = pre.toLowerCase();
    const toks = words(pre).map((t) => t.replace(/['’]s$/, '')), lastTok = toks[toks.length - 1];
    const f = { kind: m.kind === 'scaled' ? 'count' : m.kind, unit: m.unit, value: m.value, raw: m.raw, span: [m.start, m.end] };
    for (const k of ['md', 'year']) if (m[k] != null) f[k] = m[k];
    if (m.delta || (m.kind !== 'date' && (DELTA_PRE.test(pre) || DELTA_POST.test(post0)))) f.delta = true;
    if (BOUND_PRE.test(pre) || BOUND_POST.test(post0)) f.bound = true;
    if (/\d(?:[.,]\d+)?\s*(?:-|–|—|to|and|or)\s*[$€£]?$/i.test(pre) || /\bbetween\b[^.;]*$/i.test(pre) || /^\s*(?:-|–|—|to)\s*[$€£]?\d/.test(post0)) f.range = true;
    if (REF_PRE.test(pre)) f.ref = true;
    if (m.kind === 'percent' && /^\s*of\b/i.test(post0)) f.share = true;
    if (m.kind === 'duration' && (REL_PRE.test(pre) || REL_POST.test(post0))) f.relative = true;
    if (m.kind === 'count' && m.unit !== 'x' && /(?:per|every|each|top|first|last|next)\s*$/i.test(pre)) f.relative = true;
    if (m.kind !== 'date' && FUTURE.test(clause)) f.future = true;
    if (/~\s*$/.test(pre)) f.approx = true;
    // ---- subject: walk back from the number over the noun phrase it describes
    const got = []; let amb = false, k = toks.length - 1;
    while (k >= 0 && !isContent(toks[k])) k--;
    for (; k >= 0 && got.length < 4; k--) {
      const t = toks[k];
      if (isContent(t)) { got.unshift(t); continue; }
      if (DET.has(t) && toks[k - 1] === 'of' && got.length) { k--; continue; } // "cost of the pilot"
      if (t === 'of' && got.length) continue;
      if (/^(?:in|for|during|at|on)$/.test(t) && got.length && got.every(isQual)) continue; // "revenue in Q3"
      if ((t === 'and' || t === 'or') && got.length && toks.slice(0, k).some(isContent)) amb = true; // "sales and marketing budget"
      break;
    }
    let sub = got.slice();
    const stative = STATIVE.has(lastTok) || (lastTok === 'to' && /^(?:grew|rose|reached|hit|climbed|increased|fell|dropped|went|up|down)$/.test(toks[toks.length - 2] || ''));
    const follow = () => { const o = []; for (const t of words(post)) { if (!isContent(t) || isQual(t) || o.length >= 2) break; o.push(t); } return o; };
    const prefix = !lastTok || DET.has(lastTok) || isContent(lastTok);
    let ok = true;
    if (f.kind === 'count' && f.unit === 'count') {
      if (m.bare) { if (!(stative && (toks.includes('number') || toks.some((t) => COUNTISH.has(stem(t)))))) ok = false; }
      else { if (!stative) ok = false; const noun = (s.slice(m.start).match(/^\S+\s+([a-z][a-z'-]*)/i) || [])[1]; if (noun) { sub.push(...words(noun)); f.raw = s.slice(m.start, m.start + (s.slice(m.start).match(/^\S+\s+[a-z][a-z'-]*/i) || [''])[0].length); f.span = [m.start, m.start + f.raw.length]; } }
    } else if (f.kind === 'count' && f.unit === 'x') { /* multiples use the preceding noun */ } else if (f.kind !== 'date' && prefix) sub.push(...follow());
    if (m.kind === 'scaled') { if (sub.some((t) => MONEYISH.has(stem(t)))) { f.kind = 'money'; f.unit = ''; } else { if (!f.bound) f.unit = 'count'; const n = follow(); if (n.length && !sub.length) sub.push(...n); } }
    if (f.kind === 'count' && f.unit === '' ) f.unit = 'count';
    let st = sub.map(stem).filter((t) => !GENERIC.has(t));
    const surface = sub.filter((t) => !GENERIC.has(stem(t)) && !/^(?:q[1-4]|fy\d+|(?:19|20)\d\d)$/.test(t));
    if (f.kind === 'percent') st = st.filter((t) => t !== 'rate' && t !== 'percentage');
    if (f.kind === 'date') st = st.filter((t) => !/^(?:date|day|due)$/.test(t));
    if (f.kind !== 'date') for (const q of quals) if (!st.includes(q)) st.push(q);
    const core = st.some((t) => !isQual(t) && !GENERIC.has(t));
    if (amb || !ok || !core) { st = []; }
    const tail = s.slice(f.span[1]), sc = SCOPE.exec(tail);
    if (m.kind !== 'date' && sc) { const w = sc[1].toLowerCase().replace(/[^a-z0-9]/g, ''); if (!(isQual(w) || /^\d/.test(w) || MONTHS[w.slice(0, 3)] && /^[A-Z]/.test(sc[1]) || /^(?:end|start|beginning|middle|today|tomorrow|week|month|year|quarter|day|total|average|general|short|long|full|part|time|order|case|fact|line|addition|particular|terms|summary|brief|half|half-year)$/.test(w))) f.scoped = true; }
    if (m.kind !== 'date' && PAST.test(s)) f.ref = true;
    f.subject = st.join(' '); f.label = surface.join(' '); f.key = keyOf(st); f.set = new Set(st);
    out.push(f);
  });
  // a sentence that states two different values for one subject is a comparison ("was 12%, now 14%"): trust neither
  const TRANS = /\b(?:now|then|from|to|used to|previously|before|earlier|but|versus|vs|instead|while|whereas|however)\b/i;
  for (const a of out) if (TRANS.test(s) && out.some((b) => b !== a && b.kind === a.kind && b.unit === a.unit && a.kind !== 'date')) a.ambiguous = true;
  for (const a of out) for (const b of out) if (a !== b && a.key && a.key === b.key && a.kind === b.kind && a.unit === b.unit && a.value !== b.value) { a.ambiguous = true; }
  return out;
}

/** Facts of every sentence in the text: [{ subject, value, unit, kind, raw, span, label, ... }]. Values are comparable numbers. */
const tail = (t) => (t = t.length > 2000 ? t.slice(0, 2000) : t).replace(/[\s,]+(?:right now|currently|as of now|at the moment|for now|so far|today|this (?:year|quarter|month|week))\s*([.!?]*)$/i, '$1');
function extractFacts(text) {
  const out = [];
  // a trailing "this year", "right now", "today" says nothing about WHAT the number is, so it must not become part of the subject
  for (const s of splitSentences(text)) for (const f of factsOf(tail(s.text))) out.push({ ...f, span: [f.span[0] + s.at, f.span[1] + s.at], sentence: s.text });
  return out;
}

// ---------------------------------------------------------------- decisions
const SLOTN = 'vendor|supplier|option|plan|approach|proposal|candidate|platform|tool|provider|agency|design|version|route|bid|quote|contractor|partner|architecture|framework|location|office|model';
const LEAD = /\b(?:decided|agreed|resolved|settled|chose|chosen|picked|selected|signed off|approved|let's|let us|we'll|we will|we're|we are|won't|will not|not going to|aren't going|going with|go with|going forward with|moving forward with|move forward with|final decision|decision is|decision was)\b/i;
const ACTS = [['hire', 'hiring'], ['launch', 'launching'], ['ship', 'shipping'], ['build', 'building'], ['buy', 'buying'], ['acquire', 'acquiring'], ['sign', 'signing'], ['renew', 'renewing'], ['migrate', 'migrating'], ['adopt', 'adopting'], ['fund', 'funding'], ['pursue', 'pursuing'], ['approve', 'approving'], ['publish', 'publishing'], ['release', 'releasing'], ['expand', 'expanding'], ['sell', 'selling'], ['merge', 'merging'], ['rewrite', 'rewriting'], ['replace', 'replacing'], ['outsource', 'outsourcing'], ['extend', 'extending']];
const ACTV = ACTS.flat().join('|'), NEGV = 'cancel|cancelled|canceled|cancelling|kill|killed|scrap|scrapped|drop|dropped|dropping|shelve|shelved|abandon|abandoned|discontinue|discontinued';
const TK = "[A-Za-z0-9&'-]+(?:\\.[A-Za-z0-9]+)*";
const OBJ = `((?:${TK}\\s+){0,4}?${TK})(?=\\s+(?:for|because|by|next|in|on|at|from|with|to|so|and|but|once|when|after|before|until|instead|if|over|as)\\b|[,.;:!?]|$)`;
const isId = (w) => /^[A-Z0-9]$/.test(w) || /^[A-Z][A-Za-z0-9&.-]+$/.test(w);
const objKey = (o) => keyOf(words(o).map(stem).filter((t) => !STOP.has(t) && !GENERIC.has(t) && t !== 'new' && !/^\d+$/.test(t)));
const forSlot = (rest) => { const m = /^\s+for\s+(?:the\s+|our\s+|a\s+)?([A-Za-z][\w'&-]*(?:\s+[A-Za-z][\w'&-]*){0,2}?)(?=\s+(?:because|by|in|on|at|from|with|to|so|and|but|once|when|after|before|until|instead|if|over|as)\b|[,.;:!?]|$)/i.exec(rest); return m ? keyOf(words(m[1]).map(stem).filter((t) => !STOP.has(t))) : ''; };

/** Decision statements: { type:'choice', slot, value } ("go with vendor B") or { type:'act', key, neg, verb } ("decided not to hire a CFO"). */
function decisionsOf(s) {
  if (HEDGE.test(s) || !LEAD.test(s) && !/\b(?:cancel|kill|scrap|shelve|abandon|discontinue)/i.test(s)) return [];
  const out = [];
  const GO = new RegExp(`\\b(?:go|going|went|move|moving|proceed|proceeding|settle|settled)\\s+(?:forward\\s+)?(?:with|on)\\s+(?:the\\s+|our\\s+)?${OBJ}`, 'i');
  const choice = (re) => { const mm = re.exec(s); if (!mm) return false; const ws = mm[1].trim().split(/\s+/); const rest = s.slice(mm.index + mm[0].length);
    let slot, value, ok = false;
    if (new RegExp(`^(?:${SLOTN})$`, 'i').test(ws[0]) && ws.length === 2 && isId(ws[1])) { const f = forSlot(rest); slot = ws[0].toLowerCase() + (f ? ' for ' + f : ''); value = ws[1].toLowerCase(); ok = true; }
    else if (ws.every(isId) || ws.length === 1 && isId(ws[0])) { const f = forSlot(rest); if (f && ws.every((w) => /^[A-Z]/.test(w) && w.length > 1)) { slot = f; value = ws.join(' ').toLowerCase(); ok = true; } }
    if (ok) out.push({ type: 'choice', slot, value, raw: mm[1].trim() + (rest.match(/^\s+for\s+[^,.;]*/i) || [''])[0].replace(/\s+(?:because|so|and|but).*$/i, '') }); return ok; };
  choice(GO);
  if (!out.length && /\b(?:decided|agreed|chose|chosen|picked|selected|let's|let us|we'll|we will|we're|we are)\b/i.test(s)) choice(new RegExp(`\\b(?:use|using|choose|choosing|pick|picking|select|selecting|adopt|adopting|chose|picked|selected|chosen)\\s+(?:the\\s+|our\\s+)?${OBJ}`, 'i'));
  // acts: "decided to hire the CFO", "we're not building the beta", "we cancelled the pilot"
  const acts = [
    [new RegExp(`(?:decided|agreed|resolved)\\s+(not\\s+)?to\\s+(${ACTV})\\s+(?:the\\s+|our\\s+|a\\s+|an\\s+)?${OBJ}`, 'i'), 1],
    [new RegExp(`we(?:'re|\\s+are)?\\s+(?:won't|will\\s+not|don't|do\\s+not|aren't\\s+going\\s+to|not\\s+going\\s+to)\\s+(${ACTV})\\s+(?:the\\s+|our\\s+|a\\s+|an\\s+)?${OBJ}`, 'i'), 3],
    [new RegExp(`(?:going\\s+(not\\s+)?to|we(?:'ll|\\s+will)\\s+(not\\s+)?|let(?:'s|\\s+us)\\s+(not\\s+)?|we(?:'re|\\s+are)\\s+(not\\s+)?)\\s*(${ACTV})\\s+(?:the\\s+|our\\s+|a\\s+|an\\s+)?${OBJ}`, 'i'), 2],
    [new RegExp(`(?:we(?:'ve|\\s+have)?\\s+|we(?:'ll|\\s+will)\\s+|we(?:'re|\\s+are)\\s+|let(?:'s|\\s+us)\\s+|decided\\s+to\\s+|going\\s+to\\s+)(${NEGV})\\s+(?:the\\s+|our\\s+|a\\s+|an\\s+)?${OBJ}`, 'i'), 4],
  ];
  for (const [re, kind] of acts) {
    const mm = re.exec(s); if (!mm) continue; let neg, verb, obj;
    if (kind === 1) { neg = !!mm[1]; verb = mm[2]; obj = mm[3]; } else if (kind === 2) { neg = !!(mm[1] || mm[2] || mm[3] || mm[4]); verb = mm[5]; obj = mm[6]; } else if (kind === 3) { neg = true; verb = mm[1]; obj = mm[2]; } else { neg = true; verb = '*'; obj = mm[2]; }
    const base = ACTS.find(([b, g]) => b === verb.toLowerCase() || g === verb.toLowerCase()); const key = objKey(obj);
    if (key) { out.push({ type: 'act', key, neg, verb: base ? base[0] : '*', raw: mm[0].trim().replace(/^(?:we(?:'ve| have)?\s+|we(?:'ll| will)\s+|we(?:'re| are)\s+|let(?:'s| us)\s+)/i, '') }); break; }
  }
  return out;
}

// ---------------------------------------------------------------- record
const SOURCES = new Set(['brief', 'meeting', 'notes', 'doc']);
const emptyRecord = () => ({ bySubject: new Map(), byKey: new Map(), decisions: [], all: [], size: 0 });

/** Index facts and decisions from [{ text, source, title?, at? }]. Hypothetical sentences and questions are never recorded. */
function buildRecord(sources) {
  const rec = emptyRecord();
  for (const src of Array.isArray(sources) ? sources : []) {
    if (!src || typeof src.text !== 'string') continue;
    const meta = { source: SOURCES.has(src.source) ? src.source : 'doc', title: src.title || '', at: src.at == null ? '' : src.at };
    for (const s of splitSentences(src.text)) {
      if (!irrealis(s.text)) for (const f of factsOf(tail(s.text))) {
        if (!f.subject || f.ambiguous) continue;
        const e = { value: f.value, unit: f.unit, kind: f.kind, ...meta, raw: f.raw, sentence: s.text, subject: f.subject, key: f.key, set: f.set, future: !!f.future, skip: !!(f.delta || f.relative || f.bound || f.share || f.ref || f.range || f.scoped), md: f.md, year: f.year };
        rec.all.push(e); rec.size++;
        (rec.bySubject.get(f.subject) || rec.bySubject.set(f.subject, []).get(f.subject)).push(e);
        (rec.byKey.get(f.key) || rec.byKey.set(f.key, { set: f.set, facts: [] }).get(f.key)).facts.push(e);
      }
      for (const d of decisionsOf(s.text)) rec.decisions.push({ ...d, ...meta, sentence: s.text });
    }
  }
  return rec;
}

// ---------------------------------------------------------------- compare
const whenOf = (at) => { const t = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at); return Number.isFinite(t) ? t : NaN; };
const fmtDay = (at) => { const t = whenOf(at); if (Number.isNaN(t)) return ''; const d = new Date(t); return `${d.getUTCDate()} ${SHOW_MON[d.getUTCMonth()]}`; };
const unitOk = (a, b) => a.kind === b.kind && (a.kind === 'money' ? !a.unit || !b.unit || a.unit === b.unit : a.unit === b.unit);

/** Do two same-subject, same-kind values truly differ? Tolerances are deliberately loose: see the notes in the report. */
function differ(a, b) {
  const x = a.value, y = b.value;
  if (a.kind === 'date') {
    if (a.unit === 'quarter') { const dq = a.year && b.year ? (a.year * 4 + x) - (b.year * 4 + y) : x - y; return { d: dq !== 0, big: true }; }
    const dd = Math.abs(a.year && b.year ? x - y : a.md - b.md); return { d: dd >= 2, big: dd >= 14 };
  }
  const d = Math.abs(x - y), mx = Math.max(Math.abs(x), Math.abs(y)), rel = mx ? d / mx : 0;
  if (a.kind === 'percent') return { d: d >= 2 || (d >= 1 && rel > 0.1), big: d >= 5 || rel >= 0.3 };
  return { d: rel > 0.1, big: rel >= 0.25 };
}
const usable = (f) => f.subject && !f.ambiguous && !f.delta && !f.relative && !f.bound && !f.share && !f.ref && !f.range && !f.scoped;
const superset = (big, small) => { if (big.size <= small.size) return false; for (const t of small) if (!big.has(t)) return false; for (const t of big) if (!small.has(t) && (isQual(t) || GENERIC.has(t))) return false; return true; };
const who2 = (who) => (!who || /^(?:you|me|i|self|user|owner)$/i.test(String(who).trim()) ? 'You' : String(who).trim());
const attrib = (e) => (e.source === 'brief' ? 'the brief says' : e.source === 'meeting' ? (fmtDay(e.at) ? `the ${fmtDay(e.at)} meeting said` : 'an earlier meeting said') : e.source === 'notes' ? 'your notes say' : 'the document says');
const titled = (e) => (e.title ? ` (${e.title})` : '');
const earlierOf = (e, raw, value) => ({ raw, value, source: e.source, title: e.title, at: e.at, sentence: e.sentence });

/**
 * Compare one spoken line with the record. Returns [] unless the SAME subject and SAME kind of quantity clearly differ,
 * or an earlier decision on the SAME slot is clearly overturned in firm (not hedged) language.
 */
function check(sentence, record, { who } = {}) {
  const rec = record && record.byKey instanceof Map ? record : null; if (!rec || typeof sentence !== 'string' || !sentence.trim()) return [];
  const flags = [], me = who2(who);
  for (const s of splitSentences(sentence)) {
    if (!irrealis(s.text)) for (const f of factsOf(tail(s.text))) {
      if (!usable(f)) continue;
      const compat = (e) => unitOk(f, e) && !e.skip && !!e.future === !!f.future && Number.isFinite(e.value);
      let cands = (rec.byKey.get(f.key) || { facts: [] }).facts.filter(compat);
      if (!cands.length) { // "budget" may stand for the one and only "Zeta budget" in the record, never for several
        const sups = []; for (const [k, ent] of rec.byKey) { if (k === f.key || !superset(ent.set, f.set)) continue; const cs = ent.facts.filter(compat); if (cs.length) sups.push(cs); }
        // a bare "budget" is never assumed to mean the one qualified "Zeta budget": different budgets are common
        void sups;
      }
      if (!cands.length || cands.some((e) => !differ(f, e).d)) continue;
      const stamp = (e) => { const t = whenOf(e.at); return Number.isNaN(t) ? -Infinity : t; };
      const base = cands.reduce((a, b) => (stamp(b) >= stamp(a) ? b : a));
      if (cands.some((e) => differ(e, base).d)) continue; // the record itself disagrees (a moving figure): stay quiet
      const big = differ(f, base).big, label = f.label || f.subject, plural = /[^su]s$/.test(label.split(' ').pop());
      flags.push({ type: 'number-mismatch', severity: big ? 'warn' : 'info', subject: f.subject, said: { raw: f.raw, value: f.value }, earlier: earlierOf(base, base.raw, base.value),
        message: `${me} said ${/[a-z]/i.test(f.raw.replace(/^[\d.,\s]+/, '')) && f.kind === 'count' && f.unit === 'count' ? '' : `${label} ${plural ? 'were' : 'was'} `}${f.raw}; ${attrib(base)} ${base.raw}${titled(base)}.` });
    }
    const ds = decisionsOf(s.text);
    for (const d of ds) {
      const same = rec.decisions.filter((e) => e.type === d.type && (d.type === 'choice' ? e.slot === d.slot : e.key === d.key && (e.neg !== d.neg ? (e.verb === d.verb || e.verb === '*' || d.verb === '*') : true)));
      if (!same.length) continue;
      const agrees = d.type === 'choice' ? same.some((e) => e.value === d.value) : same.some((e) => e.neg === d.neg);
      if (agrees) continue;
      const base = same.reduce((a, b) => (whenOf(b.at) >= whenOf(a.at) || Number.isNaN(whenOf(a.at)) ? b : a));
      flags.push({ type: 'reversal', severity: 'warn', subject: d.type === 'choice' ? d.slot : d.key, said: { raw: d.raw, value: d.type === 'choice' ? d.value : d.neg ? 'no' : 'yes' }, earlier: earlierOf(base, base.raw, base.type === 'choice' ? base.value : base.neg ? 'no' : 'yes'),
        message: `${me} said ${d.type === 'choice' ? d.raw : `"${d.raw}"`}; ${attrib(base)} ${d.type === 'choice' ? `${base.raw} was chosen` : `"${base.raw}"`}${titled(base)}.` });
    }
  }
  return flags;
}

/** Feeds a meeting line by line and reports each conflicting pair once. */
class Monitor {
  constructor(record) { this.record = record || emptyRecord(); this.seen = new Set(); }
  setRecord(r) { this.record = r || emptyRecord(); return this; }
  reset() { this.seen.clear(); return this; }
  feed(line, { who } = {}) {
    const out = [];
    for (const f of check(line, this.record, { who })) {
      const k = [f.type, f.subject, f.said.value, f.earlier.value, f.earlier.source, f.earlier.title, f.earlier.at, f.earlier.sentence].join('|');
      if (!this.seen.has(k)) { this.seen.add(k); out.push(f); }
    }
    return out;
  }
}
module.exports = { extractFacts, buildRecord, check, Monitor, splitSentences, decisionsOf };
