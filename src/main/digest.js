// Daily digest for an executive, built only from local data (no AI call): today's meetings with who is in them, what is overdue or due soon,
// what was decided, what keeps slipping and who has gone quiet. Pure functions: it only ever produces a draft (text, HTML or a mailto: link);
// the app never sends email by itself. All dates are the machine's LOCAL time (Date getters only), so it is right in any time zone.
const X = require('./exec');
const DAY = 86400000, CAP = 6, STALE_DAYS = 30, SOON_DAYS = 3, MAX_WORDS = 250, MAX_URL = 1800, MORE = '...open the app for the rest';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ms = (t) => (t instanceof Date ? t.getTime() : typeof t === 'number' ? t : t ? Date.parse(t) : Date.now());
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // local calendar day
const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }; // local midnight, DST-safe
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); // calendar math, not +24h
const fromIso = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const label = (s) => { const d = fromIso(s); return d ? `${MON[d.getMonth()]} ${d.getDate()}` : String(s || ''); };
const time12 = (d) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
// Text that ends up in a mail body or a heading must never carry line breaks or control characters.
const clean = (s, n = 140) => { s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
const first = (n) => norm(n).split(' ')[0];
// "Raman, Priya" -> "Priya Raman"; an email address with no name -> its local part.
const flip = (n) => { n = String(n || '').trim(); const m = /^([^,]+),\s*([^,]+)$/.exec(n); return m ? `${m[2]} ${m[1]}` : n; };

/** `me` may be a name or { name, email }. */
const isMe = (name, email, me) => { if (!me) return false; const m = typeof me === 'string' ? { name: me } : me; return (!!email && !!m.email && String(email).toLowerCase() === String(m.email).toLowerCase()) || (!!m.name && norm(name) === norm(m.name)); };
const whoLabel = (who, me) => (!who || /^unassigned$/i.test(who) ? '' : isMe(who, '', me) || /^(me|i)$/i.test(who) ? 'You' : who);

/** Today's events -> [{ title, start: Date, allDay, names, url }] in local time. All-day events (flag or date-only start) belong to the calendar day written, whatever the zone. */
function todaysEvents(events, now, me) {
  const t0 = dayStart(now), t1 = addDays(t0, 1), out = [];
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || e.start == null) continue;
    const dateOnly = typeof e.start === 'string' && /^\d{4}-\d\d-\d\d$/.test(e.start), allDay = !!e.allDay || dateOnly;
    let start;
    if (allDay) { start = typeof e.start === 'string' ? fromIso(e.start) : dayStart(e.start); if (!start) continue; const end = typeof e.end === 'string' ? fromIso(e.end) : null; if (!(start <= t0 && (end ? t0 < end : start.getTime() === t0.getTime()))) continue; }
    else { start = new Date(ms(e.start)); if (isNaN(start) || start < t0 || start >= t1) continue; }
    const seen = new Set(), at = [];
    for (const a of Array.isArray(e.attendees) ? e.attendees : []) {
      if (!a) continue; const email = typeof a === 'string' && a.includes('@') ? a : a.email || '', name = clean(flip((typeof a === 'string' ? (a.includes('@') ? '' : a) : a.name) || String(email).split('@')[0]), 60);
      if (!name || isMe(name, email, me)) continue; const k = norm(name); if (seen.has(k)) continue; seen.add(k); at.push(name);
    }
    out.push({ title: clean(e.title || 'Meeting', 100), start, allDay, names: at, url: e.meetingUrl || '' });
  }
  return out.sort((a, b) => (b.allDay - a.allDay) || (a.allDay ? 0 : a.start - b.start) || (a.title < b.title ? -1 : 1));
}

/** Does this action item belong to this person? Exact name, or a first name alone when it is unambiguous among everyone met. */
function owns(who, p, firsts) {
  const w = norm(who), n = norm(p.name); if (!w || !n) return false; if (w === n) return true;
  const wf = w.split(' ')[0], nf = n.split(' ')[0]; return wf === nf && nf.length > 2 && firsts.get(nf) === 1 && (!w.includes(' ') || !n.includes(' '));
}

/** Cap a section at CAP items plus a "+N more" line; the full count stays in `counts`. */
function section(id, title, list) {
  if (!list.length) return null;
  const items = list.slice(0, CAP); if (list.length > CAP) items.push({ text: `+${list.length - CAP} more`, more: true });
  return { id, title, items };
}

function build({ sessions, items, state, events, now, me, days = 1 } = {}) {
  const t = ms(now), today = isoOf(new Date(t)), t0 = dayStart(t);
  sessions = Array.isArray(sessions) ? sessions : []; state = state || {};
  items = Array.isArray(items) ? items : X.collect(sessions);
  const open = X.open(items, state, t), ppl = X.people(sessions).filter((p) => !isMe(p.name, '', me));
  const firsts = new Map(); for (const p of ppl) { const f = first(p.name); firsts.set(f, (firsts.get(f) || 0) + 1); }
  const theirs = (p) => open.filter((i) => owns(i.who, p, firsts));
  const lateBy = (i) => Math.round((t0 - fromIso(i.due)) / DAY);
  const mine = (i) => { const w = whoLabel(i.who, me); return clean(`${w ? w + ': ' : ''}${i.what}`); };
  const ref = (i) => ({ type: 'item', id: i.id, sid: i.sid });

  // Today's meetings, with what is open with each attendee already known from earlier meetings.
  const todays = todaysEvents(events, t, me), cache = new Map();
  const known = (name) => {
    const k = norm(name); if (cache.has(k)) return cache.get(k);
    const f = first(name); let p = ppl.find((x) => norm(x.name) === k);
    if (!p) { const same = ppl.filter((x) => first(x.name) === f); if (same.length === 1 && f.length > 2 && (!k.includes(' ') || !norm(same[0].name).includes(' '))) p = same[0]; }
    const r = p ? { name, open: theirs(p).length, met: p.meetings.length, last: p.last } : null; cache.set(k, r); return r;
  };
  const meetings = todays.map((e) => {
    const att = e.names.map((n) => known(n) || { name: n, open: 0, met: 0 }), shown = att.slice(0, 4).map((a) => a.open ? `${a.name} (${a.open} open)` : a.name);
    const rest = att.length - 4;
    return { text: `${e.allDay ? 'All day' : time12(e.start)} ${e.title}`, meta: att.length ? 'with ' + shown.join(', ') + (rest > 0 ? ` +${rest}` : '') : undefined, ref: { type: 'event', url: e.url || undefined }, people: att.map((a) => ({ name: a.name, open: a.open, known: a.met > 0 })) };
  });

  const overdue = open.filter((i) => i.overdue).map((i) => ({ text: mine(i), meta: `due ${label(i.due)}, ${plural(lateBy(i), 'day')} late`, ref: ref(i) }));
  const soonEnd = isoOf(addDays(t0, SOON_DAYS)), tomorrow = isoOf(addDays(t0, 1));
  const soon = open.filter((i) => i.due && i.due >= today && i.due <= soonEnd).map((i) => ({ text: mine(i), meta: i.due === today ? 'due today' : i.due === tomorrow ? 'due tomorrow' : `due ${WD[fromIso(i.due).getDay()]} ${label(i.due)}`, ref: ref(i) }));

  // Decisions from meetings in the last `days` days (not future-dated ones), same decision repeated once.
  const from = t - Math.max(1, +days || 1) * DAY, dec = [], seenDec = new Set();
  for (const s of [...sessions].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))) {
    const at = Date.parse(s && s.startedAt); if (!(at > from && at <= t)) continue;
    for (const d of ((s.notes && s.notes.decisions) || [])) { const text = clean(typeof d === 'string' ? d : d && (d.text || d.what)); const k = norm(text); if (!k || seenDec.has(k)) continue; seenDec.add(k); dec.push({ text, meta: clean(s.title || 'Meeting', 60), ref: { type: 'session', id: s.id } }); }
  }

  const slipping = open.filter((i) => i.mentions >= 2 && !i.overdue).map((i) => ({ text: mine(i), meta: `came up ${i.mentions} times${i.due ? ', due ' + label(i.due) : ''}`, ref: ref(i) }));

  // People not met for 30+ days who still have something open with you.
  const stale = [];
  for (const p of ppl) {
    const last = Date.parse(p.last), ago = Math.round((t0 - dayStart(last)) / DAY); if (isNaN(last) || ago < STALE_DAYS) continue; // whole calendar days, so "30 days ago" is the same at any hour
    const o = theirs(p); if (o.length) stale.push({ p, n: o.length, days: ago });
  }
  stale.sort((a, b) => (b.n - a.n) || (b.days - a.days));
  const follow = stale.map(({ p, n, days: dd }) => ({ text: clean(p.name, 60), meta: `last met ${label(isoOf(new Date(Date.parse(p.last))))}, ${plural(dd, 'day')} ago, ${n} open`, ref: { type: 'person', name: p.name } }));

  const sections = [section('meetings', "Today's meetings", meetings), section('overdue', 'Overdue', overdue), section('soon', 'Due in the next 3 days', soon),
    section('decisions', days > 1 ? 'Decided since last digest' : 'Decided yesterday', dec), section('slipping', 'Keeps slipping', slipping), section('followups', 'People to follow up with', follow)].filter(Boolean);
  const counts = { meetings: meetings.length, overdue: overdue.length, dueSoon: soon.length, decisions: dec.length, slipping: slipping.length, followUps: follow.length };
  counts.total = Object.values(counts).reduce((a, b) => a + b, 0);

  const parts = [counts.meetings && `${plural(counts.meetings, 'meeting')} today`, counts.overdue && `${counts.overdue} overdue`, counts.dueSoon && `${counts.dueSoon} due soon`,
    counts.decisions && plural(counts.decisions, 'decision'), counts.slipping && `${counts.slipping} slipping`, counts.followUps && `${counts.followUps} to follow up`].filter(Boolean);
  const headline = parts.length ? parts.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : 'Nothing needs you today.';
  return { date: today, headline, sections, counts };
}

const wc = (s) => (String(s).match(/\S+/g) || []).length;
const lineOf = (it) => { const l = it.more ? it.text : `- ${it.text}${it.meta ? ` (${it.meta})` : ''}`; return l.length > 130 ? l.slice(0, 129).trimEnd() + '…' : l; };

/** Plain text, short lines, about 250 words at most. A section header is never left without an item under it. */
function textOf(d, o = {}) {
  const maxWords = o.maxWords == null ? MAX_WORDS : o.maxWords, maxLines = o.maxLines == null ? Infinity : o.maxLines, secs = d.sections.slice(0, o.maxSections == null ? Infinity : o.maxSections);
  const out = [`Meeting Brain digest, ${d.date}`, d.headline]; let words = wc(out.join(' ')), cut = secs.length < d.sections.length;
  outer: for (const s of secs) {
    let head = true;
    for (const it of s.items) {
      const add = head ? ['', s.title, lineOf(it)] : [lineOf(it)], w = wc(add.join(' '));
      if (words + w > maxWords || out.length + add.length > maxLines) { cut = true; break outer; }
      out.push(...add); words += w; head = false;
    }
  }
  if (cut) out.push('', MORE);
  return out.join('\n');
}
const toText = (d) => textOf(d);

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** HTML for the app. Everything is escaped; only div/h4/ul/li/b/small with dg- classes are produced. */
function toHtml(d) {
  const sec = d.sections.map((s) => `<div class="dg-section dg-s-${String(s.id).replace(/[^a-z0-9-]/gi, '')}"><h4 class="dg-h">${esc(s.title)}</h4><ul class="dg-list">${s.items.map((it) => it.more
    ? `<li class="dg-item dg-more"><small class="dg-meta">${esc(it.text)}</small></li>`
    : `<li class="dg-item">${esc(it.text)}${it.meta ? ` <small class="dg-meta">${esc(it.meta)}</small>` : ''}</li>`).join('')}</ul></div>`).join('');
  return `<div class="dg-digest"><h4 class="dg-title">Meeting Brain digest, ${esc(d.date)}</h4><div class="dg-headline"><b>${esc(d.headline)}</b></div>${sec}</div>`;
}

/** mailto: draft that opens in the user's mail app (never sent by us). Whole URL stays under 1800 chars: trailing sections are dropped first, then lines. */
function toMailto(d, { to = '' } = {}) {
  const subject = encodeURIComponent(`Meeting Brain digest, ${d.date}`);
  const addr = (a) => encodeURIComponent(String(a || '').replace(/[\r\n]/g, '')).replace(/%40/g, '@').replace(/%2C/gi, ',');
  const url = (body, a) => `mailto:${addr(a)}?subject=${subject}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  if (url('', to).length > MAX_URL - 400) to = ''; // an absurd recipient list must not eat the body
  const ok = (body) => url(body, to).length < MAX_URL;
  for (let n = d.sections.length; n >= 1; n--) { const b = textOf(d, { maxSections: n }); if (ok(b)) return url(b, to); }
  let lo = 0, hi = textOf(d).split('\n').length; // none fits whole: keep as many lines as fit
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ok(textOf(d, { maxLines: mid }))) lo = mid; else hi = mid - 1; }
  const b = textOf(d, { maxLines: lo }); return url(ok(b) ? b : MORE, to);
}

/** True once per local day, after `hour` o'clock: never twice on the same calendar day, and again the next day even across midnight or a DST change. */
function shouldShow(lastShownIso, now, { hour = 7 } = {}) {
  const n = new Date(ms(now)); if (isNaN(n)) return false;
  if (n.getHours() + n.getMinutes() / 60 < hour) return false;
  const l = lastShownIso ? new Date(ms(lastShownIso)) : null; if (!l || isNaN(l)) return true;
  return isoOf(l) < isoOf(n);
}

module.exports = { build, toText, toHtml, toMailto, shouldShow };
