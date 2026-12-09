// Quality guard for drafted replies. The reply is what a person will READ ALOUD to others, so it must be plain, spoken, short,
// and every fact about them must come from their own material. lint() finds problems; repairNote() turns them into one precise
// instruction for a single automatic rewrite.
const wc = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const BANNED = ['leverage', 'leveraging', 'passionate', 'synergy', 'synergies', 'spearhead', 'spearheaded', 'proven track record', 'results-driven', 'robust', 'seamless', 'seamlessly', 'holistic', "in today's fast-paced", "i'm excited to", 'i am excited to', 'i believe that', 'shall i walk you through', 'delve', 'tapestry', 'game-changer', 'cutting-edge', 'best-in-class', 'turns data into decisions', 'drives growth', 'bridges the gap', 'at the end of the day', 'it is important to note', "it's important to note", 'moving forward'];
const FILLER_OPEN = /^(great|good|excellent|interesting|fair) (question|point)\b|^(sure|certainly|absolutely|of course|definitely|happy to)\b[,!. ]/i;
const AI_TALK = /\bas an ai\b|\bi(?:'m| am) an ai\b|\blanguage model\b|\bi (?:cannot|can't) (?:browse|access)\b/i;
const PLACEHOLDER = /\[[^\]]*\]|<[^>]+>|\bTBD\b|\binsert\b|\byour name\b|\bxx+\b/i;
const MARKDOWN = /\*\*|__|^\s*#{1,6}\s|^\s*[-*•]\s|^\s*\d+[.)]\s/m;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const FORMULA_OPEN = /^(I['’]?m|I am|My name is)\s+[A-Z][\w.'-]*(\s+[A-Z][\w.'-]*)?,?\s+(a|an|the|and)\b/;
const digitsOf = (t) => (String(t).match(/\d[\d,]*(?:\.\d+)?\s*%?/g) || []).map((x) => x.replace(/[,\s]/g, ''));
const norm = (t) => String(t || '').toLowerCase().replace(/[,\s]/g, '');

function lint(beats, { explainer = false, length = 'standard', sources = '' } = {}) {
  const v = [], text = beats.join(' '), add = (rule, hard, detail) => v.push({ rule, hard, detail });
  const low = ' ' + text.toLowerCase() + ' ';
  for (const w of BANNED) if (low.includes(w)) add('banned-phrase', true, `remove "${w}"`);
  if (/[—–]/.test(text)) add('dash', true, 'no em or en dashes: use a full stop or a comma');
  if (/;/.test(text)) add('semicolon', true, 'no semicolons: split into two sentences');
  if (MARKDOWN.test(text) || beats.some((b) => MARKDOWN.test(b))) add('markdown', true, 'plain spoken sentences only: no bullets, headings or bold');
  if (EMOJI.test(text)) add('emoji', true, 'no emoji');
  if (AI_TALK.test(text)) add('ai-talk', true, 'never mention being an AI');
  if (PLACEHOLDER.test(text)) add('placeholder', true, 'no brackets, placeholders or instructions: every beat must be readable aloud as written');
  if (beats[0] && FILLER_OPEN.test(beats[0])) add('filler-opening', true, 'start with the answer itself, not "Great question" or "Sure"');
  if (beats[0] && FORMULA_OPEN.test(beats[0])) add('formula-opening', true, 'do not open with "I\'m <name>, a <title>": talk about the work');
  const sents = text.split(/(?<=[.?!])\s+/).filter(Boolean);
  const long = sents.filter((s) => wc(s) > (explainer ? 30 : 24)); if (long.length) add('long-sentence', false, `split the long sentence: "${long[0].split(/\s+/).slice(0, 8).join(' ')}..."`);
  const firsts = sents.map((x) => x.toLowerCase().replace(/[^\p{L}' ]/gu, '').split(/\s+/)[0]); const dup = firsts.find((o, i) => i > 0 && o && o === firsts[i - 1]); if (dup) add('repeated-opening', false, `two sentences in a row start with "${dup}": vary them`);
  if (/\b(19|20)\d{2}\b.*\b(19|20)\d{2}\b/.test(text) || /\b(university|degree|b\.?tech|mba|bachelor|master)\b/i.test(text) && !explainer) add('cv-recital', false, 'do not recite dates, degrees or employers: only mention a past role when it is the proof');
  const cap = { brief: 62, standard: 100, detailed: 150 }[length] || 100; if (!explainer && wc(text) > cap) add('too-long', false, `cut to about ${cap} words`);
  if (!explainer) {
    const nums = digitsOf(text); if (nums.length > 2) add('too-many-numbers', false, 'use at most two numbers, said the way people say them');
    const src = norm(sources); const bad = [...new Set(nums.filter((n) => !(/^\d$/.test(n) || n === '10') && !src.includes(n)))];
    if (bad.length) add('ungrounded-number', true, `these figures are not in the user's material: ${bad.join(', ')}. Remove them or say it without the number`);
  }
  return { violations: v, hard: v.some((x) => x.hard), clean: v.length === 0, ungrounded: v.filter((x) => x.rule === 'ungrounded-number').flatMap((x) => (x.detail.match(/: (.*?)\. /) || [, ''])[1].split(', ').filter(Boolean)) };
}
// Fixes that need no judgement are done in code, so they never cost a second model call.
function autofix(beats) {
  const one = (b) => String(b || '')
    .replace(/^\s*(great|good|excellent|interesting|fair) (question|point)[.!,:]?\s*/i, '').replace(/^\s*(sure|certainly|absolutely|of course|definitely|happy to)[,!.]\s*/i, '')
    .replace(/\*\*|__/g, '').replace(/^\s*#{1,6}\s+/, '').replace(/^\s*([-*•]|\d+[.)])\s+/, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*[—–]\s*/g, ', ').replace(/\s*;\s*/g, '. ')
    .replace(/\s+([,.?!])/g, '$1').replace(/\.\s+([a-z])/g, (m, c) => '. ' + c.toUpperCase()).replace(/\s{2,}/g, ' ').trim();
  return beats.map(one).filter(Boolean);
}
const repairNote = (violations) => 'Fix these problems and nothing else, keep every true fact and the meaning, and keep it short and spoken:\n' + violations.map((x, i) => `${i + 1}. ${x.detail}`).join('\n');
module.exports = { lint, autofix, repairNote, BANNED, digitsOf };
