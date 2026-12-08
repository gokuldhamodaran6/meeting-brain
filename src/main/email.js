// Drafts and revises emails with the user's brain. Used by the local bridge (Chrome extension).
const store = require('./store');
const claude = require('./claude');
const mem = require('./memory');
const brain = require('./brain');

const SYSTEM = `You write emails for the user, in the user's own voice: clear, warm, direct, no filler, no flattery, no "I hope this email finds you well".
Use ONLY facts found in: the email thread, the user's meeting memory, and the user's profile. Never invent dates, numbers, names, prices or commitments. If a needed fact is missing, put it in square brackets like [check: date of the demo] so the user can fill it in.
For a follow-up after a meeting, name what was discussed, what was decided, who does what by when, and the next step.
Match the language of the thread (or the user's request). Keep it as short as the message allows.
Return ONLY JSON: {"subject": "<subject line, or empty if replying in a thread>", "body": "<the email body, plain text, with a greeting and sign-off using the user's first name if known>"}`;

function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '\n[...cut]' : s; }

function build({ instruction, thread, draft, subject, to, user }) {
  const s = store.getSettings();
  const query = [instruction, subject, to, clip(thread, 1500)].filter(Boolean).join(' ');
  const memory = s.useMemory === false ? '' : mem.formatMemory(mem.search(brain.getIndex(), query, 5), s.aboutMe);
  const profile = (() => { const p = store.getProfile(); return [p.card, ...(p.facts || []).map((f) => '- ' + f.text)].filter(Boolean).join('\n'); })();
  const parts = [
    profile && `ABOUT THE USER:\n${clip(profile, 3000)}`,
    memory && `FROM THE USER'S MEETING MEMORY:\n${clip(memory, 9000)}`,
    to && `RECIPIENT(S): ${to}`,
    subject && `SUBJECT OF THE THREAD: ${subject}`,
    thread && `EMAIL THREAD SO FAR (oldest first, may be partial):\n${clip(thread, 9000)}`,
    draft && `CURRENT DRAFT IN THE COMPOSE BOX:\n${clip(draft, 6000)}`,
    `WHAT THE USER ASKS: ${instruction || 'Write the best reply.'}`,
    draft ? 'Revise the current draft exactly as asked, keeping everything else the same.' : 'Write the email.',
  ].filter(Boolean);
  return parts.join('\n\n');
}

function parse(raw) {
  const j = claude.extractJson(raw);
  if (j && typeof j.body === 'string') return { subject: String(j.subject || ''), body: j.body.trim() };
  return { subject: '', body: String(raw || '').trim() };
}

async function draftEmail(input, opts = {}) {
  if (!input || (!input.instruction && !input.thread && !input.draft)) throw new Error('Tell me what to write.');
  const s = store.getSettings();
  const raw = await claude.run(build(input), { model: s.smartModel, system: SYSTEM, timeoutMs: 90000, signal: opts.signal });
  const out = parse(raw);
  if (!out.body) throw new Error('I could not write that. Try again with a bit more detail.');
  return out;
}
// Follow-up email for a saved meeting (used by the "Draft follow-up" button after a meeting).
async function followUp(sessionId, extra = '') {
  const sess = store.getSession(sessionId); if (!sess) throw new Error('Meeting not found.');
  const n = (sess.notes) || {};
  const notes = [n.summary && 'Summary: ' + n.summary, (n.decisions || []).length && 'Decisions:\n' + n.decisions.map((x) => '- ' + x).join('\n'), (n.actionItems || []).length && 'Action items:\n' + n.actionItems.map((a) => `- ${a.who || ''}: ${a.what || ''} ${a.when || ''}`).join('\n'), (n.openQuestions || []).length && 'Open questions:\n' + n.openQuestions.map((x) => '- ' + x).join('\n')].filter(Boolean).join('\n\n');
  const transcript = (sess.lines || []).slice(-80).map((l) => `${l.who || ''}: ${l.fixed || l.text}`).join('\n');
  const people = [...new Set((sess.lines || []).map((l) => l.who).filter((w) => w && w !== 'You' && w !== 'Them'))].join(', ');
  return draftEmail({ instruction: `Write a follow-up email after our meeting "${sess.title}". ${extra}`.trim(), thread: `MEETING NOTES:\n${notes || '(no notes yet)'}\n\nTRANSCRIPT (end of meeting):\n${transcript}`, subject: sess.title, to: people });
}
module.exports = { followUp, draftEmail, build, parse, SYSTEM };
