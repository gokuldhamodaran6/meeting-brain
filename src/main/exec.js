// What a busy executive needs across ALL meetings, with no AI call: who owes what by when, who they have met and what is open with them,
// and a weekly digest. Built from the notes every meeting already has, so it works for archived meetings too.
const crypto = require('crypto');
const DAY = 86400000;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const day0 = (t) => { const d = new Date(t); d.setHours(12, 0, 0, 0); return d; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "by Friday", "next week", "end of month", "Dec 15", "in 3 days" -> 'YYYY-MM-DD' relative to when it was said, or null. */
function parseDue(text, base) {
  const t = String(text || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim(); if (!t) return null;
  const b = day0(base || Date.now()); const add = (n) => { const d = new Date(b); d.setDate(d.getDate() + n); return d; };
  let m;
  if ((m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(t))) return `${m[1]}-${m[2]}-${m[3]}`;
  if (/\b(today|tonight|eod|end of (the )?day|asap|right away|immediately)\b/.test(t)) return iso(b);
  if (/\btomorrow\b/.test(t)) return iso(add(1));
  if ((m = /\bin (\d+|a|an|one|two|three|four) (day|week|month)s?\b/.exec(t))) { const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 }[m[1]] || +m[1]; return iso(add(n * { day: 1, week: 7, month: 30 }[m[2]])); }
  if (/\b(end of (the )?month|eom)\b/.test(t)) return iso(new Date(b.getFullYear(), b.getMonth() + 1, 0, 12));
  if (/\b(end of (the )?quarter|eoq)\b/.test(t)) return iso(new Date(b.getFullYear(), Math.floor(b.getMonth() / 3) * 3 + 3, 0, 12));
  if (/\b(end of (the )?year|eoy)\b/.test(t)) return iso(new Date(b.getFullYear(), 11, 31, 12));
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (wd >= 0) { let diff = (wd - b.getDay() + 7) % 7; if (/\bnext\b/.test(t)) diff += diff === 0 ? 7 : (wd > b.getDay() ? 7 : 0); else if (diff === 0) diff = 7; return iso(add(diff)); }
  if (/\b(end of (the )?week|this week|eow)\b/.test(t)) return iso(add((5 - b.getDay() + 7) % 7));
  if (/\bnext week\b/.test(t)) return iso(add(((5 - b.getDay() + 7) % 7) + 7));
  const mi = (s) => MONTHS.findIndex((x) => s.startsWith(x));
  if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(st|nd|rd|th)?\b/.exec(t)) || (m = /\b(\d{1,2})(st|nd|rd|th)? (?:of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t))) {
    const mon = isNaN(+m[1]) ? mi(m[1]) : mi(m[3]), dd = isNaN(+m[1]) ? +m[2] : +m[1]; let d = new Date(b.getFullYear(), mon, dd, 12); if (d < b - 60 * DAY) d = new Date(b.getFullYear() + 1, mon, dd, 12); return iso(d);
  }
  return null;
}

const itemKey = (who, what) => norm(who) + '|' + norm(what).split(' ').filter((w) => w.length > 2).slice(0, 12).join(' ');
const idOf = (key) => crypto.createHash('sha1').update(key).digest('hex').slice(0, 10);

/** Every action item from every meeting. The same promise repeated in a later meeting is one item that remembers how many times it came up. */
function collect(sessions) {
  const map = new Map();
  for (const s of [...sessions].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) {
    for (const a of ((s.notes && s.notes.actionItems) || [])) {
      if (!a || !a.what) continue; const who = String(a.who || '').trim() || 'Unassigned', key = itemKey(who, a.what), at = Date.parse(s.startedAt);
      const due = parseDue(a.when, at); const cur = map.get(key);
      if (cur) { cur.mentions++; cur.lastSeen = s.startedAt; if (!cur.due && due) cur.due = due; continue; }
      map.set(key, { id: idOf(key), key, sid: s.id, title: s.title || 'Meeting', at: s.startedAt, who, what: String(a.what).trim(), whenText: String(a.when || ''), due, mentions: 1, lastSeen: s.startedAt });
    }
  }
  return [...map.values()];
}
/** Open items with status, overdue first, then by due date, then newest. */
function open(items, state = {}, now = Date.now()) {
  const done = state.done || {}, today = iso(day0(now));
  return items.filter((i) => !done[i.id]).map((i) => ({ ...i, overdue: !!(i.due && i.due < today), dueSoon: !!(i.due && i.due >= today && i.due <= iso(new Date(day0(now).getTime() + 7 * DAY))), slipping: i.mentions >= 2 }))
    .sort((a, b) => (b.overdue - a.overdue) || ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0) || (a.at < b.at ? 1 : -1));
}

const SKIP = /^(you|them|me|unknown|speaker \d+)$/i;
/** People from meeting notes and named speakers; "Priya" joins "Priya Raman" when only one person has that first name. */
function people(sessions) {
  const m = new Map();
  const touch = (name, s) => { name = String(name || '').trim(); if (!name || SKIP.test(name) || name.length < 2) return; const k = norm(name); const p = m.get(k) || { name, meetings: [], first: s.startedAt, last: s.startedAt }; if (name.length > p.name.length) p.name = name; if (!p.meetings.includes(s.id)) p.meetings.push(s.id); if (s.startedAt < p.first) p.first = s.startedAt; if (s.startedAt > p.last) p.last = s.startedAt; m.set(k, p); };
  for (const s of sessions) { for (const p of (s.people || [])) touch(p, s); for (const l of (s.lines || [])) if (l.who) touch(l.who, s); for (const a of ((s.notes && s.notes.actionItems) || [])) if (a && a.who && !/^(unassigned|me|i|we|team|everyone)$/i.test(a.who)) touch(a.who, s); }
  const keys = [...m.keys()];
  for (const k of keys) { if (k.includes(' ')) continue; const full = keys.filter((x) => x.includes(' ') && x.split(' ')[0] === k); if (full.length === 1) { const a = m.get(k), b = m.get(full[0]); for (const id of a.meetings) if (!b.meetings.includes(id)) b.meetings.push(id); if (a.first < b.first) b.first = a.first; if (a.last > b.last) b.last = a.last; m.delete(k); } }
  return [...m.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
}
const mentions = (who, name) => { const w = norm(who), n = norm(name); return !!w && (w === n || w.split(' ').includes(n.split(' ')[0]) && n.split(' ')[0].length > 2 || n.split(' ').includes(w)); };

/** One person: when you last met, what is open between you, what was said. */
function person(name, sessions, items, state, now = Date.now()) {
  const ps = people(sessions).find((p) => norm(p.name) === norm(name) || norm(p.name).split(' ')[0] === norm(name)); if (!ps) return null;
  const ids = new Set(ps.meetings); const ms = sessions.filter((s) => ids.has(s.id)).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  const theirs = open(items, state, now).filter((i) => mentions(i.who, ps.name));
  const decisions = []; for (const s of ms.slice(0, 6)) for (const d of ((s.notes && s.notes.decisions) || [])) decisions.push({ text: d, title: s.title, at: s.startedAt });
  return { name: ps.name, meetings: ms.length, first: ps.first, last: ps.last, open: theirs, recent: ms.slice(0, 5).map((s) => ({ id: s.id, title: s.title, at: s.startedAt, summary: (s.notes && s.notes.summary || '').slice(0, 220) })), decisions: decisions.slice(0, 6) };
}

/** The week at a glance: what was decided, what is overdue or due soon, who was met. */
function weekly(sessions, items, state, now = Date.now(), days = 7) {
  const from = now - days * DAY, inWeek = sessions.filter((s) => Date.parse(s.startedAt) >= from);
  const decisions = []; for (const s of inWeek) for (const d of ((s.notes && s.notes.decisions) || [])) decisions.push({ text: d, title: s.title, at: s.startedAt });
  const o = open(items, state, now);
  return { days, meetings: inWeek.length, decisions: decisions.slice(0, 12), overdue: o.filter((i) => i.overdue), dueSoon: o.filter((i) => i.dueSoon), slipping: o.filter((i) => i.slipping && !i.overdue).slice(0, 8), newItems: o.filter((i) => Date.parse(i.at) >= from).length, people: people(inWeek).slice(0, 12).map((p) => p.name) };
}

/** Text for a meeting brief: for every known person named in `text`, the open items and last contact. */
function briefContext(text, sessions, items, state, now = Date.now()) {
  const t = ' ' + norm(text) + ' '; const out = [];
  for (const p of people(sessions)) {
    const full = norm(p.name), first = full.split(' ')[0];
    if (!(t.includes(' ' + full + ' ') || (first.length > 2 && t.includes(' ' + first + ' ')))) continue;
    const c = person(p.name, sessions, items, state, now); if (!c) continue;
    out.push(`${c.name}: met ${c.meetings} time${c.meetings > 1 ? 's' : ''}, last ${String(c.last).slice(0, 10)}.${c.open.length ? ' Open: ' + c.open.slice(0, 4).map((i) => `${i.what}${i.due ? ' (due ' + i.due + (i.overdue ? ', OVERDUE' : '') + ')' : ''}`).join('; ') + '.' : ''}${c.recent[0] && c.recent[0].summary ? ' Last time: ' + c.recent[0].summary : ''}`);
  }
  return out.slice(0, 6).join('\n');
}
module.exports = { parseDue, collect, open, people, person, weekly, briefContext, itemKey };
