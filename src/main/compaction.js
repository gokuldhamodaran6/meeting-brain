// Long-term memory that stays small. Tiers (ages are configurable):
//   raw transcript  --30 days-->  notes only (summary, decisions, actions, words)
//   notes           --180 days--> monthly digest
//   monthly digests --730 days--> yearly digest
// Every step keeps the facts that matter (decisions, people, actions, numbers, new words) and drops the bulk.
const DAY = 86400000;
const DEFAULTS = { rawDays: 30, notesDays: 180, monthsDays: 730 };
const monthKey = (iso) => String(iso).slice(0, 7);
const yearKey = (k) => String(k).slice(0, 4);

// Pure planning: decides what to do, no side effects (unit-testable).
function plan(sessions, digests, now = Date.now(), cfg = {}) {
  const c = { ...DEFAULTS, ...cfg };
  const age = (iso) => (now - Date.parse(iso)) / DAY;
  const dropRaw = [], needNotes = [];
  for (const s of sessions) {
    if (age(s.startedAt) < c.rawDays || s.compacted) continue;
    if (!s.notes && (s.lines || []).length >= 2) needNotes.push(s.id); // write notes first, then drop
    dropRaw.push(s.id);
  }
  const byMonth = {};
  for (const s of sessions) if (s.compacted && age(s.startedAt) >= c.notesDays) (byMonth[monthKey(s.startedAt)] ||= []).push(s.id);
  const monthly = Object.entries(byMonth).map(([key, ids]) => ({ key, ids }));
  const byYear = {};
  for (const d of digests) if (d.level === 'month' && age(d.key + '-15') >= c.monthsDays) (byYear[yearKey(d.key)] ||= []).push(d.id);
  const yearly = Object.entries(byYear).map(([key, ids]) => ({ key, ids }));
  return { dropRaw, needNotes, monthly, yearly };
}

const sessionDigestText = (s) => [`Meeting "${s.title}" ${String(s.startedAt).slice(0, 10)}`, s.notes && s.notes.summary,
  ...((s.notes && s.notes.decisions) || []).map((x) => `Decision: ${x}`), ...((s.notes && s.notes.actionItems) || []).map((a) => `Action: ${a.who}: ${a.what} ${a.when || ''}`),
  ...((s.notes && s.notes.newWords) || []).map((w) => `Word: ${w.term} = ${w.meaning}`)].filter(Boolean).join('\n');

/**
 * Execute the plan. deps: { store, makeNotes(lines), summarize(prompt) }  (injected so it can be tested without Claude)
 * Returns { droppedRaw, monthly, yearly }.
 */
async function run(deps, now = Date.now(), cfg = {}) {
  const { store } = deps;
  const out = { droppedRaw: 0, monthly: 0, yearly: 0, errors: [] };
  const sessions = store.allSessions(); const p = plan(sessions, store.getDigests(), now, cfg);
  for (const id of p.dropRaw) {
    const s = store.getSession(id); if (!s) continue;
    try {
      if (p.needNotes.includes(id)) { s.notes = await deps.makeNotes(s.lines); }
      s.lines = []; s.compacted = true; s.compactedAt = new Date(now).toISOString(); store.saveSession(s); out.droppedRaw++;
    } catch (e) { out.errors.push(`${id}: ${e.message}`); }
  }
  const sess2 = store.allSessions(); const p2 = plan(sess2, store.getDigests(), now, cfg);
  for (const m of p2.monthly) {
    try {
      const group = m.ids.map((id) => store.getSession(id)).filter(Boolean);
      const old = store.getDigests().find((d) => d.level === 'month' && d.key === m.key);
      const text = await deps.summarize(`Merge these meeting notes from ${m.key}${old ? ' and the earlier digest' : ''} into ONE compact digest (max 200 words). Keep decisions, people, commitments, numbers, projects and new vocabulary. Plain text.\n\n${old ? old.text + '\n\n' : ''}${group.map(sessionDigestText).join('\n\n')}`);
      store.putDigest({ id: 'm' + m.key, level: 'month', key: m.key, text, from: group.length + (old ? old.from : 0), createdAt: new Date(now).toISOString() });
      group.forEach((s) => store.deleteSession(s.id)); out.monthly++;
    } catch (e) { out.errors.push(`month ${m.key}: ${e.message}`); }
  }
  for (const y of plan([], store.getDigests(), now, cfg).yearly) {
    try {
      const ds = store.getDigests().filter((d) => y.ids.includes(d.id));
      const text = await deps.summarize(`Merge these monthly digests from ${y.key} into ONE yearly digest (max 250 words). Keep the biggest decisions, relationships, projects, numbers and vocabulary. Plain text.\n\n${ds.map((d) => `[${d.key}]\n${d.text}`).join('\n\n')}`);
      store.putDigest({ id: 'y' + y.key, level: 'year', key: y.key, text, from: ds.reduce((n, d) => n + d.from, 0), createdAt: new Date(now).toISOString() });
      ds.forEach((d) => store.removeDigest(d.id)); out.yearly++;
    } catch (e) { out.errors.push(`year ${y.key}: ${e.message}`); }
  }
  return out;
}
module.exports = { plan, run, DEFAULTS };
