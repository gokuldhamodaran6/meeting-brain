// Long-term memory that stays small and never forgets. Nothing is deleted; things only move to cheaper storage.
//   day-to-day meetings   (under 30 days)   full transcript, instant
//   month packs           (30 days - 1 year) every transcript line, brotli-compressed, one file per month
//   year packs            (over 1 year)      the same, one file per year, smaller still
// Notes, people, names and keywords of every meeting stay in a small always-loaded index, so recall is instant and
// the full transcript is opened only when it is needed. Monthly and yearly digests are added on top as quick overviews.
const DAY = 86400000;
const DEFAULTS = { hotDays: 30, yearDays: 365, digestMinMeetings: 2 };
const monthKey = (iso) => String(iso).slice(0, 7);

/** Pure planning (unit-testable): which hot meetings are old enough to move, which of those need notes first. */
function plan(sessions, now = Date.now(), cfg = {}) {
  const c = { ...DEFAULTS, ...cfg }; const move = [], needNotes = [];
  for (const s of sessions) {
    if (s.archived || (now - Date.parse(s.startedAt)) / DAY < c.hotDays) continue;
    move.push(s.id); if (!s.notes && (s.lines || []).length >= 2) needNotes.push(s.id);
  }
  return { move, needNotes };
}

const sessionDigestText = (s) => [`Meeting "${s.title}" ${String(s.startedAt).slice(0, 10)}`, s.notes && s.notes.summary,
  ...((s.notes && s.notes.decisions) || []).map((x) => `Decision: ${x}`), ...((s.notes && s.notes.actionItems) || []).map((a) => `Action: ${a.who}: ${a.what} ${a.when || ''}`),
  ...((s.notes && s.notes.newWords) || []).map((w) => `Word: ${w.term} = ${w.meaning}`)].filter(Boolean).join('\n');

/**
 * deps: { store, makeNotes(lines), summarize(prompt) } (injected so it can be tested without an AI).
 * Returns { moved, packs, yearsRolled, digests, errors }.
 */
async function run(deps, now = Date.now(), cfg = {}) {
  const { store } = deps, c = { ...DEFAULTS, ...cfg };
  const out = { moved: 0, packs: 0, yearsRolled: [], digests: 0, errors: [] };
  if (c.retentionDays > 0) { // company policy: delete meetings older than the retention period, everywhere (recent files and archive)
    const cut = now - c.retentionDays * DAY; let n = 0;
    for (const s of store.allSessions()) if (Date.parse(s.startedAt) < cut) { store.deleteSession(s.id); n++; }
    for (const d of store.getDigests()) if (Date.parse(String(d.key).length === 4 ? d.key + '-12-31' : d.key + '-28') < cut) store.removeDigest(d.id);
    out.expired = n;
  }
  const p = plan(store.allSessions(), now, c); const group = [];
  for (const id of p.move) {
    const s = store.getSession(id); if (!s) continue;
    if (p.needNotes.includes(id) && deps.makeNotes) { try { s.notes = await deps.makeNotes(s.lines); store.saveSession(s); } catch (e) { out.errors.push(`notes ${id}: ${e.message}`); } } // notes are a bonus: archive either way
    group.push(s);
  }
  if (group.length) { try { const r = store.archiveSessions(group, now); out.moved = r.packed.length; out.packs = r.packs; } catch (e) { out.errors.push(`archive: ${e.message}`); } }
  try { out.yearsRolled = require('./archive').rollYears(now, c); } catch (e) { out.errors.push(`years: ${e.message}`); }
  if (deps.summarize) await digests(deps, now, c, out);
  return out;
}

/** Quick overviews of whole months and years. Added only; the meetings themselves are untouched. */
async function digests(deps, now, c, out) {
  const { store } = deps; const have = store.getDigests();
  const archived = store.allSessions().filter((s) => s.archived && s.notes && s.notes.summary);
  const byMonth = {}; for (const s of archived) (byMonth[monthKey(s.startedAt)] ||= []).push(s);
  for (const [key, group] of Object.entries(byMonth)) {
    if (group.length < c.digestMinMeetings || (now - Date.parse(key + '-28')) / DAY < c.hotDays) continue;
    const old = have.find((d) => d.level === 'month' && d.key === key); if (old && old.from >= group.length) continue;
    try {
      const text = await deps.summarize(`Merge these meeting notes from ${key} into ONE compact digest (max 200 words). Keep decisions, people, commitments, numbers, projects and new vocabulary. Plain text.\n\n${group.map(sessionDigestText).join('\n\n')}`);
      store.putDigest({ id: 'm' + key, level: 'month', key, text, from: group.length, createdAt: new Date(now).toISOString() }); out.digests++;
    } catch (e) { out.errors.push(`digest ${key}: ${e.message}`); }
  }
  const months = store.getDigests().filter((d) => d.level === 'month' && (now - Date.parse(d.key + '-28')) / DAY >= c.yearDays);
  const byYear = {}; for (const d of months) (byYear[d.key.slice(0, 4)] ||= []).push(d);
  for (const [y, ds] of Object.entries(byYear)) {
    const old = store.getDigests().find((d) => d.level === 'year' && d.key === y); const from = ds.reduce((n, d) => n + d.from, 0); if (old && old.from >= from) continue;
    try {
      const text = await deps.summarize(`Merge these monthly digests from ${y} into ONE yearly digest (max 250 words). Keep the biggest decisions, relationships, projects, numbers and vocabulary. Plain text.\n\n${ds.map((d) => `[${d.key}]\n${d.text}`).join('\n\n')}`);
      store.putDigest({ id: 'y' + y, level: 'year', key: y, text, from, createdAt: new Date(now).toISOString() }); out.digests++;
    } catch (e) { out.errors.push(`digest ${y}: ${e.message}`); }
  }
}
module.exports = { plan, run, DEFAULTS };
