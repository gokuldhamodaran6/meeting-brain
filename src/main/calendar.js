// Calendar without OAuth: import an .ics file or subscribe to a private ICS feed (Google "secret address in iCal format",
// Outlook / Microsoft 365 published calendar, iCloud public calendar) so briefings can be prepared for upcoming meetings.
// Dependency-free iCalendar (RFC 5545) reader: parse -> expand recurrences in a window -> pick what is coming up -> turn into a brief.
// Nothing here throws on bad input (parseIcs returns what it can); fetchIcs throws CalendarError whose message never contains the URL (it holds a secret).
const crypto = require('crypto');
const DAY = 86400000, MAX_OCC = 500, MAX_SPAN = 730 * DAY, MAX_BYTES = 5 * 1024 * 1024, TIMEOUT_MS = 10000, MAX_EVENTS = 10000, MAX_PERIODS = 40000;
const iso = (t) => new Date(t).toISOString();
const toMs = (t, dflt) => { const n = t instanceof Date ? t.getTime() : typeof t === 'number' ? t : Date.parse(t); return Number.isFinite(n) ? n : dflt; };

// ---------- time zones (Intl only; no tz database shipped) ----------
const WINDOWS = {
  'dateline standard time': 'Etc/GMT+12', 'utc-11': 'Etc/GMT+11', 'hawaiian standard time': 'Pacific/Honolulu', 'alaskan standard time': 'America/Anchorage',
  'pacific standard time': 'America/Los_Angeles', 'pacific standard time (mexico)': 'America/Tijuana', 'us mountain standard time': 'America/Phoenix', 'mountain standard time': 'America/Denver',
  'central america standard time': 'America/Guatemala', 'central standard time': 'America/Chicago', 'central standard time (mexico)': 'America/Mexico_City', 'canada central standard time': 'America/Regina',
  'sa pacific standard time': 'America/Bogota', 'eastern standard time': 'America/New_York', 'us eastern standard time': 'America/Indiana/Indianapolis', 'atlantic standard time': 'America/Halifax',
  'newfoundland standard time': 'America/St_Johns', 'e. south america standard time': 'America/Sao_Paulo', 'argentina standard time': 'America/Argentina/Buenos_Aires', 'sa eastern standard time': 'America/Cayenne',
  'utc': 'UTC', 'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik', 'w. europe standard time': 'Europe/Berlin', 'central europe standard time': 'Europe/Budapest',
  'romance standard time': 'Europe/Paris', 'central european standard time': 'Europe/Warsaw', 'w. central africa standard time': 'Africa/Lagos', 'gtb standard time': 'Europe/Bucharest',
  'middle east standard time': 'Asia/Beirut', 'egypt standard time': 'Africa/Cairo', 'south africa standard time': 'Africa/Johannesburg', 'fle standard time': 'Europe/Kiev', 'israel standard time': 'Asia/Jerusalem',
  'turkey standard time': 'Europe/Istanbul', 'arab standard time': 'Asia/Riyadh', 'arabic standard time': 'Asia/Baghdad', 'e. africa standard time': 'Africa/Nairobi', 'russian standard time': 'Europe/Moscow',
  'iran standard time': 'Asia/Tehran', 'arabian standard time': 'Asia/Dubai', 'pakistan standard time': 'Asia/Karachi', 'india standard time': 'Asia/Kolkata', 'sri lanka standard time': 'Asia/Colombo',
  'nepal standard time': 'Asia/Kathmandu', 'bangladesh standard time': 'Asia/Dhaka', 'se asia standard time': 'Asia/Bangkok', 'china standard time': 'Asia/Shanghai', 'singapore standard time': 'Asia/Singapore',
  'w. australia standard time': 'Australia/Perth', 'taipei standard time': 'Asia/Taipei', 'tokyo standard time': 'Asia/Tokyo', 'korea standard time': 'Asia/Seoul', 'aus eastern standard time': 'Australia/Sydney',
  'e. australia standard time': 'Australia/Brisbane', 'cen. australia standard time': 'Australia/Adelaide', 'aus central standard time': 'Australia/Darwin', 'new zealand standard time': 'Pacific/Auckland',
  'tonga standard time': 'Pacific/Tongatapu',
  // Outlook's "(UTC-05:00) Eastern Time (US & Canada)" display names
  'eastern time (us & canada)': 'America/New_York', 'central time (us & canada)': 'America/Chicago', 'mountain time (us & canada)': 'America/Denver', 'pacific time (us & canada)': 'America/Los_Angeles',
  'chennai, kolkata, mumbai, new delhi': 'Asia/Kolkata', 'greenwich mean time': 'Europe/London',
};
const fmtCache = new Map(), tzCache = new Map();
function fmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); fmtCache.set(tz, f); }
  return f;
}
const validTz = (tz) => { try { fmt(tz); return true; } catch { return false; } };
const localTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
/** Any TZID seen in the wild (IANA, Windows, "/mozilla.org/.../Europe/Paris", Outlook display names) -> IANA name, else `fallback`. */
function toIana(name, fallback) {
  const raw = String(name || '').trim().replace(/^"|"$/g, ''); if (!raw) return fallback;
  if (tzCache.has(raw)) return tzCache.get(raw) || fallback;
  let r = null; const low = raw.toLowerCase();
  if (WINDOWS[low]) r = WINDOWS[low];
  else if (/^[A-Za-z_]+(\/[A-Za-z_\-+0-9]+)*$/.test(raw) && validTz(raw)) r = raw;
  else { const m = /((?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z_\-+0-9/]+)$/.exec(raw); if (m && validTz(m[1])) r = m[1]; else { const alias = WINDOWS[low.replace(/^\([^)]*\)\s*/, '')]; if (alias) r = alias; } }
  tzCache.set(raw, r); return r || fallback;
}
/** Wall-clock parts of an instant in a zone. */
function tzParts(ts, tz) { const o = {}; for (const p of fmt(tz).formatToParts(new Date(ts))) if (p.type !== 'literal') o[p.type] = +p.value; return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second }; }
const tzOffset = (ts, tz) => { const p = tzParts(ts, tz); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000; };
/** Instant for a wall-clock time in a zone (two passes so times near a DST change land on the right side). */
function zoned(y, mo, d, h, mi, s, tz) { const naive = Date.UTC(y, mo - 1, d, h, mi, s); if (tz === 'UTC') return naive; return naive - tzOffset(naive - tzOffset(naive, tz), tz); }

// ---------- content lines ----------
const unesc = (s) => String(s).replace(/\\([nN,;\\])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
const unparam = (s) => String(s).replace(/\^([n'^])/g, (m, c) => (c === 'n' ? '\n' : c === "'" ? '"' : '^')); // RFC 6868 (Outlook writes CN with ^')
/** Undo line folding (a line starting with space/tab continues the previous one). */
function unfold(text) {
  const out = [];
  for (const l of String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) { if (/^[ \t]/.test(l) && out.length) out[out.length - 1] += l.slice(1); else if (l) out.push(l); }
  return out;
}
/** "ATTENDEE;CN=\"Doe, Jane\";PARTSTAT=ACCEPTED:mailto:j@x.com" -> { name, params, value }. Quotes may hide ':' ';' ','. */
function parseLine(line) {
  let q = false, colon = -1;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) { colon = i; break; } }
  if (colon < 1) return null;
  const head = line.slice(0, colon), parts = []; let cur = ''; q = false;
  for (const c of head) { if (c === '"') q = !q; if (c === ';' && !q) { parts.push(cur); cur = ''; } else cur += c; }
  parts.push(cur);
  const params = {};
  for (const p of parts.slice(1)) { const e = p.indexOf('='); if (e < 1) continue; const k = p.slice(0, e).toUpperCase(), v = unparam(p.slice(e + 1).replace(/^"|"$/g, '')); params[k] = params[k] ? params[k] + ',' + v : v; }
  return { name: parts[0].trim().toUpperCase(), params, value: line.slice(colon + 1) };
}

/** 20261208T090000Z | 20261208T090000 | 20261208 -> { ts, allDay, tz, wall } (floating and TZID times use the zone; Z is UTC). */
function parseDt(value, params, fallbackTz) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?)?(Z)?$/i.exec(String(value).trim()); if (!m) return null;
  const [y, mo, d, h, mi, s] = [+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || s > 60) return null;
  const allDay = !m[4] || String(params.VALUE || '').toUpperCase() === 'DATE';
  const tz = m[7] ? 'UTC' : toIana(params.TZID, fallbackTz);
  const ts = allDay ? zoned(y, mo, d, 0, 0, 0, m[7] ? fallbackTz : tz) : zoned(y, mo, d, h, mi, s, tz);
  return Number.isFinite(ts) ? { ts, allDay, tz: allDay ? fallbackTz : tz, wall: [y, mo, d, h, mi, s] } : null;
}
/** P1DT2H30M / PT45M / P2W -> ms */
function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v).trim()); if (!m) return null;
  const ms = ((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * 3600000 + (+m[5] || 0) * 60000 + (+m[6] || 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

// ---------- events ----------
const MEET_RE = /https?:\/\/(?:[\w-]+\.)*(?:zoom\.us|zoomgov\.com|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com)(?![\w-]|\.[\w-])(?::\d+)?(?:[/?#][^\s<>"'\\]*)?/i;
const findMeetingUrl = (...texts) => { for (const t of texts) { const m = MEET_RE.exec(String(t || '')); if (m) return m[0].replace(/[).,;\]]+$/, ''); } return ''; };
const mailOf = (p) => { const v = String(p.value || '').trim().replace(/^mailto:/i, '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+$/.test(v) ? v : String(p.params.EMAIL || '').trim().toLowerCase(); };
const personOf = (p) => ({ name: String(p.params.CN || '').trim(), email: mailOf(p) });

function buildEvent(props, cal) {
  const get = (n) => props.find((p) => p.name === n), text = (n) => { const p = get(n); return p ? unesc(p.value).trim() : ''; };
  const ds = get('DTSTART'); if (!ds) return null;
  const s = parseDt(ds.value, ds.params, cal.tz); if (!s) return null;
  const tz = s.tz, allDay = s.allDay, w = s.wall;
  let endTs = null; const de = get('DTEND') || get('DUE'), du = get('DURATION');
  if (de) { const e = parseDt(de.value, de.params, tz); if (e) endTs = e.ts; }
  if (endTs == null && du) { const ms = parseDuration(du.value); if (ms != null) endTs = allDay ? zoned(w[0], w[1], w[2] + Math.max(1, Math.round(ms / DAY)), 0, 0, 0, tz) : s.ts + Math.max(0, ms); }
  if (endTs == null) endTs = allDay ? zoned(w[0], w[1], w[2] + 1, 0, 0, 0, tz) : s.ts;
  if (endTs < s.ts) endTs = s.ts;
  const title = text('SUMMARY') || '(No title)', location = text('LOCATION'), description = text('DESCRIPTION'), url = text('URL');
  const org = get('ORGANIZER'), seen = new Set(), attendees = [];
  for (const a of props.filter((p) => p.name === 'ATTENDEE')) {
    if (/^(RESOURCE|ROOM)$/i.test(a.params.CUTYPE || '')) continue;
    const per = personOf(a); const key = per.email || per.name.toLowerCase(); if (!key || seen.has(key)) continue; seen.add(key);
    attendees.push({ ...per, status: String(a.params.PARTSTAT || 'NEEDS-ACTION').toUpperCase() });
  }
  const rid = get('RECURRENCE-ID'), rd = rid && parseDt(rid.value, rid.params, tz);
  const rr = get('RRULE'); const rrule = rr && !rd ? rr.value.trim() : '';
  // EXDATE may be date-only on a timed event: then it means that day at the event's time of day.
  const exdate = [];
  for (const x of props.filter((p) => p.name === 'EXDATE')) for (const v of x.value.split(',')) {
    const d = parseDt(v, x.params, tz); if (!d) continue;
    exdate.push(iso(d.allDay && !allDay ? zoned(d.wall[0], d.wall[1], d.wall[2], w[3], w[4], w[5], tz) : d.ts));
  }
  const status = (text('STATUS') || (cal.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED')).toUpperCase();
  const start = iso(s.ts);
  const uid = text('UID') || crypto.createHash('sha1').update(title + '|' + start).digest('hex').slice(0, 20);
  return {
    uid, title, start, end: iso(endTs), allDay, location, description, url,
    organizer: org ? personOf(org) : { name: '', email: '' }, attendees, status, recurring: !!(rrule || rd),
    meetingUrl: findMeetingUrl(location, description, url, (get('X-GOOGLE-CONFERENCE') || {}).value, (get('X-MICROSOFT-SKYPETEAMSMEETINGURL') || {}).value),
    // extras used by expand(): the zone recurrences are computed in, the rule, skipped instances, and which instance an override replaces
    tz, rrule, exdate, recurrenceId: rd ? iso(rd.ts) : '', sequence: parseInt(text('SEQUENCE'), 10) || 0,
    ...(allDay ? { startDate: `${String(w[0]).padStart(4, '0')}-${String(w[1]).padStart(2, '0')}-${String(w[2]).padStart(2, '0')}` } : {}),
  };
}

/** Events of an .ics text. Cancelled ones are dropped (a cancelled single instance of a series becomes an EXDATE on the series). Never throws.
 *  opts.tz: zone for floating / all-day times (default X-WR-TIMEZONE, then this machine's zone). opts.now is accepted for call-site symmetry and is not used. */
function parseIcs(text, opts = {}) {
  try {
    if (Buffer.isBuffer(text)) text = text.toString('utf8');
    if (typeof text !== 'string' || !text) return [];
    const lines = unfold(text.slice(0, 20 * 1024 * 1024));
    const stack = [], calProps = [], blocks = []; let cur = null;
    for (const raw of lines) {
      const l = parseLine(raw); if (!l) continue;
      if (l.name === 'BEGIN') { const c = l.value.trim().toUpperCase(); if (c === 'VEVENT') { if (cur) blocks.push(cur); cur = []; } stack.push(c); continue; }
      if (l.name === 'END') {
        const c = l.value.trim().toUpperCase(), i = stack.lastIndexOf(c);
        if (i >= 0) { if (c === 'VEVENT') { if (cur) blocks.push(cur); cur = null; } stack.length = i; }
        continue;
      }
      const top = stack[stack.length - 1];
      if (top === 'VEVENT' && cur) cur.push(l); else if (top === 'VCALENDAR') calProps.push(l);
    }
    if (cur) blocks.push(cur);
    const cp = (n) => (calProps.find((p) => p.name === n) || { value: '' }).value.trim();
    const cal = { tz: toIana(opts.tz, null) || toIana(cp('X-WR-TIMEZONE'), null) || localTz(), method: cp('METHOD').toUpperCase() };
    const byKey = new Map(), deadSeries = new Set(), deadInst = [];
    for (const b of blocks.slice(0, MAX_EVENTS)) {
      let ev; try { ev = buildEvent(b, cal); } catch { ev = null; } if (!ev) continue;
      if (ev.status === 'CANCELLED') { if (ev.recurrenceId) deadInst.push([ev.uid, ev.recurrenceId]); else deadSeries.add(ev.uid); continue; }
      const k = ev.uid + '|' + ev.recurrenceId, old = byKey.get(k); // same event twice (updated invite): the higher SEQUENCE, else the later one, wins
      if (!old || ev.sequence >= old.sequence) byKey.set(k, ev);
    }
    const out = [...byKey.values()].filter((e) => !deadSeries.has(e.uid));
    for (const [uid, rid] of deadInst) for (const e of out) if (e.uid === uid && !e.recurrenceId && e.rrule) e.exdate.push(rid);
    return out;
  } catch { return []; }
}

// ---------- recurrence ----------
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dn = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY), ymdOf = (n) => { const x = new Date(n * DAY); return [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()]; };
const wdOf = (n) => (((n + 4) % 7) + 7) % 7, dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function parseRule(s) {
  const r = {}; for (const part of String(s).split(';')) { const i = part.indexOf('='); if (i > 0) r[part.slice(0, i).trim().toUpperCase()] = part.slice(i + 1).trim(); }
  const nums = (k) => String(r[k] || '').split(',').map(Number).filter((n) => Number.isFinite(n) && n !== 0);
  const wk = WD.indexOf(String(r.WKST || 'MO').toUpperCase());
  return {
    freq: String(r.FREQ || '').toUpperCase(), interval: Math.max(1, parseInt(r.INTERVAL, 10) || 1), count: r.COUNT ? parseInt(r.COUNT, 10) || null : null, until: r.UNTIL || '',
    byday: String(r.BYDAY || '').split(',').map((x) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(x.trim())).filter(Boolean).map((m) => ({ n: m[1] ? +m[1] : 0, wd: WD.indexOf(m[2].toUpperCase()) })),
    bymonthday: nums('BYMONTHDAY'), bymonth: nums('BYMONTH'), bysetpos: nums('BYSETPOS'), wkst: wk < 0 ? 1 : wk,
  };
}
/** Days (day numbers) of one month picked by BYMONTHDAY / BYDAY (with ordinals like 1MO, -1FR); with neither, the day of month of DTSTART. */
function monthDays(y, m, r, baseD) {
  const n = dim(y, m); let days = new Set();
  const ofWd = (wd) => { const a = []; for (let d = 1; d <= n; d++) if (wdOf(dn(y, m, d)) === wd) a.push(d); return a; };
  if (r.bymonthday.length) {
    for (const v of r.bymonthday) { const d = v > 0 ? v : n + 1 + v; if (d >= 1 && d <= n) days.add(d); }
    if (r.byday.length) days = new Set([...days].filter((d) => r.byday.some((b) => b.wd === wdOf(dn(y, m, d)))));
  } else if (r.byday.length) {
    for (const b of r.byday) { const a = ofWd(b.wd); if (!b.n) a.forEach((d) => days.add(d)); else { const d = b.n > 0 ? a[b.n - 1] : a[a.length + b.n]; if (d) days.add(d); } }
  } else if (baseD <= n) days.add(baseD);
  return [...days].sort((a, b) => a - b).map((d) => dn(y, m, d));
}
const setPos = (arr, pos) => (pos.length ? [...new Set(pos.map((p) => (p > 0 ? arr[p - 1] : arr[arr.length + p])).filter((x) => x != null))].sort((a, b) => a - b) : arr);

/** Day numbers of recurrence period k (0 = the period holding DTSTART). */
function periodDays(r, k, baseDay) {
  const [by, bm, bd] = ymdOf(baseDay), iv = r.interval;
  const keepMonth = (d) => !r.bymonth.length || r.bymonth.includes(ymdOf(d)[1]);
  if (r.freq === 'DAILY') {
    const d = baseDay + k * iv, [, , dd] = ymdOf(d);
    const ok = keepMonth(d) && (!r.byday.length || r.byday.some((b) => b.wd === wdOf(d))) && (!r.bymonthday.length || r.bymonthday.some((v) => (v > 0 ? v : dim(...ymdOf(d).slice(0, 2)) + 1 + v) === dd));
    return ok ? [d] : [];
  }
  if (r.freq === 'WEEKLY') {
    const start = baseDay - ((wdOf(baseDay) - r.wkst + 7) % 7) + 7 * iv * k;
    const wds = [...new Set(r.byday.length ? r.byday.map((b) => b.wd) : [wdOf(baseDay)])];
    return wds.map((w) => start + ((w - r.wkst + 7) % 7)).sort((a, b) => a - b)
      .filter((d) => keepMonth(d) && (!r.bymonthday.length || r.bymonthday.some((v) => (v > 0 ? v : dim(...ymdOf(d).slice(0, 2)) + 1 + v) === ymdOf(d)[2])));
  }
  if (r.freq === 'MONTHLY') {
    const idx = by * 12 + bm - 1 + k * iv, y = Math.floor(idx / 12), m = (idx % 12) + 1;
    if (r.bymonth.length && !r.bymonth.includes(m)) return [];
    return setPos(monthDays(y, m, r, bd), r.bysetpos);
  }
  if (r.freq === 'YEARLY') {
    const y = by + k * iv, all = [];
    for (const m of r.bymonth.length ? [...r.bymonth].sort((a, b) => a - b) : [bm]) all.push(...monthDays(y, m, r, bd));
    return setPos(all, r.bysetpos);
  }
  return [];
}

/** Concrete occurrences of one event that overlap [fromTs, toTs). `skip` = instants (ISO) replaced by RECURRENCE-ID overrides. */
function occurrencesOf(ev, fromTs, toTs, skip) {
  const sTs = Date.parse(ev.start), eTs = Date.parse(ev.end); if (!Number.isFinite(sTs) || !Number.isFinite(eTs)) return [];
  const mk = (s, e) => ({ ...ev, start: iso(s), end: iso(e), occurrenceId: ev.uid + '@' + iso(s) });
  const overlaps = (s, e) => s < toTs && Math.max(e, s + 1) > fromTs;
  const rule = ev.rrule && !ev.recurrenceId ? parseRule(ev.rrule) : null;
  if (!rule || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.freq)) return overlaps(sTs, eTs) ? [mk(sTs, eTs)] : []; // no rule, or one we cannot expand: the first instance only
  const tz = validTz(ev.tz) ? ev.tz : 'UTC', w = tzParts(sTs, tz), baseDay = dn(w.y, w.mo, w.d), dur = eTs - sTs;
  const endWall = tzParts(eTs, tz), spanDays = ev.allDay ? Math.max(1, dn(endWall.y, endWall.mo, endWall.d) - baseDay) : 0;
  let untilTs = Infinity;
  if (rule.until) { const u = parseDt(rule.until, {}, tz); if (u) untilTs = /^\d{8}$/.test(rule.until.trim()) ? zoned(u.wall[0], u.wall[1], u.wall[2] + 1, 0, 0, 0, tz) - 1 : u.ts; }
  const t0 = Date.now(), ex = new Set(ev.exdate || []), fromDay = Math.floor(fromTs / DAY) - 2, out = []; let count = 0;
  for (let k = 0; k < MAX_PERIODS && out.length < MAX_OCC; k++) {
    if ((k & 255) === 255 && (Date.now() - t0 > 50 || Date.now() > _deadline)) return out; // a hostile rule must never freeze the app
    for (const day of periodDays(rule, k, baseDay)) {
      if (day < baseDay) continue;
      if (rule.count && ++count > rule.count) return out; // EXDATEd instances still count towards COUNT
      if (day < fromDay) continue; // far before the window: counted, not materialised
      const [y, m, d] = ymdOf(day), s = zoned(y, m, d, ev.allDay ? 0 : w.h, ev.allDay ? 0 : w.mi, ev.allDay ? 0 : w.s, tz);
      if (s > untilTs || s >= toTs) return out;
      const e = ev.allDay ? zoned(y, m, d + spanDays, 0, 0, 0, tz) : s + dur;
      if (ex.has(iso(s)) || skip.has(iso(s)) || !overlaps(s, e)) continue;
      out.push(mk(s, e)); if (out.length >= MAX_OCC) break;
    }
  }
  return out;
}

/** Occurrences (one per meeting instance) overlapping the window, sorted by start. At most 500, and at most 2 years of window.
 *  RECURRENCE-ID overrides replace the instance they point at; EXDATEs and cancelled instances are skipped. */
let _deadline = Infinity;
function expand(events, { from, to } = {}) {
  _deadline = Date.now() + 1500;
  try {
    const fromTs = toMs(from, Date.now()); let toTs = toMs(to, fromTs + 14 * DAY);
    toTs = Math.min(toTs, fromTs + MAX_SPAN); if (!(toTs > fromTs)) return [];
    const list = (Array.isArray(events) ? events : []).filter((e) => e && typeof e === 'object' && e.start && e.uid != null);
    const replaced = new Map(); for (const e of list) if (e.recurrenceId) { if (!replaced.has(e.uid)) replaced.set(e.uid, new Set()); replaced.get(e.uid).add(e.recurrenceId); }
    const out = [];
    for (const e of list) { try { out.push(...occurrencesOf(e, fromTs, toTs, replaced.get(e.uid) || new Set())); } catch { /* one bad event never hides the rest */ } }
    return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title < b.title ? -1 : 1)).slice(0, MAX_OCC);
  } catch { return []; }
}

/** What to prepare briefings for: occurrences starting in the next `hours` (not already started), minus all-day events nobody else is on and invites the user declined (`opts.me` = email or emails). */
function upcoming(events, now, { hours = 48, me } = {}) {
  const nowTs = toMs(now, Date.now()), mine = (Array.isArray(me) ? me : me ? [me] : []).map((x) => String(x).trim().toLowerCase());
  const seen = new Set();
  return expand(events, { from: nowTs, to: nowTs + Math.max(0, +hours || 0) * 3600000 }).filter((o) => {
    if (Date.parse(o.start) < nowTs || o.status === 'CANCELLED' || seen.has(o.occurrenceId)) return false;
    if (o.allDay && !(o.attendees || []).length) return false;
    if (mine.length && (o.attendees || []).some((a) => a.status === 'DECLINED' && mine.includes(String(a.email).toLowerCase()))) return false;
    seen.add(o.occurrenceId); return true;
  });
}

// ---------- brief ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** HTML (Outlook/Google bodies) -> plain text. Keeps link targets, drops tags and Teams separator lines. */
function plain(s) {
  return String(s || '').slice(0, 20000).replace(/<(https?:\/\/[^>\s]+)>/gi, '$1')
    .replace(/<a\s[^>]{0,500}?href=["']([^"'>]{1,2000})["'][^>]{0,500}>([\s\S]{0,2000}?)<\/a>/gi, (m, h, t) => (t.includes(h) || !/^https?:/i.test(h) ? t : `${t} (${h})`))
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, '\n').replace(/<\/?[a-z!][^>]*>/gi, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1); try { return String.fromCodePoint(n); } catch { return ''; } } return ENT[e.toLowerCase()] ?? m; })
    .split('\n').map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim()).filter((l) => !/^[_\-=*]{5,}$/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const prettyName = (p) => { if (p.name) return p.name; const l = String(p.email || '').split('@')[0]; return /[._-]/.test(l) ? l.split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : p.email || ''; };
function whenText(ev, tz) {
  const dfmt = (o) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o });
  const day = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }, tm = { hour: 'numeric', minute: '2-digit' };
  if (ev.allDay) return 'All day, ' + new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...day }).format(new Date(`${ev.startDate || String(ev.start).slice(0, 10)}T12:00:00Z`));
  const s = new Date(ev.start), e = new Date(ev.end); if (isNaN(s)) return '';
  const zn = (dfmt({ timeZoneName: 'short' }).formatToParts(s).find((p) => p.type === 'timeZoneName') || {}).value || tz;
  let r = `${dfmt(day).format(s)}, ${dfmt(tm).format(s)}`;
  if (!isNaN(e) && e > s) r += dfmt(day).format(e) === dfmt(day).format(s) ? `-${dfmt(tm).format(e)}` : ` to ${dfmt(day).format(e)}, ${dfmt(tm).format(e)}`;
  return `${r} ${zn}`.replace(/\u202f/g, ' ');
}
/** A calendar event/occurrence as a brief input for store.saveBrief(). description is plain text; calendarUid is the occurrenceId when there is one so every instance of a series is its own brief. */
function toBrief(event, opts = {}) {
  const ev = event || {}, tzCand = opts.tz || (ev.tz && ev.tz !== 'UTC' ? ev.tz : localTz()), tz = validTz(tzCand) ? tzCand : 'UTC';
  const people = [], seen = new Set(); let orgName = '';
  for (const [p, isOrg] of [[ev.organizer || {}, true], ...(ev.attendees || []).map((a) => [a, false])]) {
    const name = prettyName(p), key = String(p.email || name).toLowerCase(); if (!name || seen.has(key)) continue; seen.add(key); people.push(name); if (isOrg) orgName = name;
  }
  const title = String(ev.title || 'Meeting').trim() || 'Meeting', body = plain(ev.description);
  const lines = [title, `When: ${whenText(ev, tz)}`];
  if (ev.location) lines.push(`Where: ${String(ev.location).slice(0, 200)}`);
  if (ev.meetingUrl && !String(ev.location || '').includes(ev.meetingUrl)) lines.push(`Join: ${ev.meetingUrl}`);
  if (people.length) lines.push(`People: ${people.map((n) => (n === orgName ? `${n} (organiser)` : n)).join(', ')}`);
  if (body) lines.push('', body.length > 1500 ? body.slice(0, 1499).trimEnd() + '…' : body);
  return { name: title, description: lines.join('\n').slice(0, 5000), when: ev.start || '', people, calendarUid: ev.occurrenceId || ev.uid || '', seriesUid: ev.uid || '' };
}

// ---------- subscribing to a feed ----------
class CalendarError extends Error { constructor(code, msg) { super(msg); this.name = 'CalendarError'; this.code = code; } }
/** The URL minus everything secret: scheme and host only. Safe for logs and error messages. */
function redactUrl(u) { try { const x = new URL(String(u).trim().replace(/^webcals?:\/\//i, 'https://')); return `${x.protocol}//${x.host}/…`; } catch { return '[invalid url]'; } }
function privateHost(h) {
  h = String(h).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || /\.(localhost|local|internal|lan|home|arpa|corp|intranet|private)$/.test(h)) return true;
  const v4 = (a, b, c) => a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  const m4 = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(h); if (m4) return v4(+m4[1], +m4[2], +m4[3]);
  if (h.includes(':')) { // any IPv6 literal: refuse loopback, unspecified, mapped/embedded IPv4, link-local, unique-local, site-local, NAT64
    if (h === '::1' || h === '::' || /^::ffff:|^::\d|^64:ff9b:|^f[cde]|^fe[89abcdef]/.test(h) || /^0*:/.test(h)) return true;
    return false;
  }
  if (!h.includes('.')) return true; // single-label names (printer, nas) are internal
  return false;
}
function cleanUrl(u) {
  let url; try { url = new URL(String(u || '').trim().replace(/^webcals?:\/\//i, 'https://')); } catch { throw new CalendarError('E_BAD_URL', 'That is not a valid calendar address'); }
  if (url.protocol !== 'https:') throw new CalendarError('E_NOT_HTTPS', 'The calendar address must use https');
  if (url.username || url.password || privateHost(url.hostname)) throw new CalendarError('E_BAD_URL', 'That calendar address is not allowed');
  return url.href;
}
/** Download an ICS feed. https (or webcal://) only; 10 s timeout; 5 MB cap; redirects followed by hand and only to https; the body must look like a calendar.
 *  Errors are CalendarError with a code and a message that never contains the address. `fetch` is injectable for tests. */
async function fetchIcs(url, { fetch: f = globalThis.fetch, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  if (typeof f !== 'function') throw new CalendarError('E_NO_FETCH', 'Network access is not available');
  let cur = cleanUrl(url);
  const ctl = new AbortController(); let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ctl.abort(); rej(new CalendarError('E_TIMEOUT', 'The calendar server took too long to answer')); }, timeoutMs); }); timeout.catch(() => {});
  const race = (p) => Promise.race([p, timeout]);
  const tooBig = () => new CalendarError('E_TOO_LARGE', `The calendar is larger than ${Math.round(maxBytes / 1048576)} MB`);
  try {
    for (let hop = 0; hop < 6; hop++) {
      let res;
      try { res = await race(Promise.resolve(f(cur, { redirect: 'manual', signal: ctl.signal, headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1', 'User-Agent': 'MeetingBrain' } }))); }
      catch (e) { if (e instanceof CalendarError) throw e; throw new CalendarError('E_NETWORK', 'Could not reach the calendar server'); }
      const h = (n) => (res.headers && typeof res.headers.get === 'function' ? res.headers.get(n) : null);
      const st = res.status ?? (res.ok === false ? 500 : 200);
      if (st >= 300 && st < 400) {
        const loc = h('location'); if (!loc) throw new CalendarError('E_REDIRECT', 'The calendar server redirected somewhere that is not allowed (https only)'); try { if (res.body && res.body.cancel) res.body.cancel().catch(() => {}); } catch {}
        let next; try { next = cleanUrl(new URL(loc, cur).href); } catch { throw new CalendarError('E_REDIRECT', 'The calendar server redirected somewhere that is not allowed (https only)'); }
        cur = next; continue;
      }
      if (st < 200 || st >= 300) throw new CalendarError('E_HTTP', `The calendar server answered HTTP ${st}`);
      if (res.url && !/^https:/i.test(res.url)) throw new CalendarError('E_REDIRECT', 'The calendar server redirected somewhere that is not allowed (https only)');
      const ct = String(h('content-type') || '').toLowerCase();
      if (/text\/html|xhtml|json|xml|image\/|pdf|zip/.test(ct)) throw new CalendarError('E_NOT_ICS', 'That address did not return a calendar (ICS) file');
      if (+h('content-length') > maxBytes) throw tooBig();
      let body;
      try {
        if (res.body && typeof res.body.getReader === 'function') {
          const rd = res.body.getReader(), chunks = []; let n = 0;
          for (;;) { const { done, value } = await race(rd.read()); if (done) break; n += value.length; if (n > maxBytes) { rd.cancel().catch(() => {}); throw tooBig(); } chunks.push(value); }
          body = Buffer.concat(chunks).toString('utf8');
        } else if (typeof res.arrayBuffer === 'function') {
          const b = await race(res.arrayBuffer()); if (b.byteLength > maxBytes) throw tooBig(); body = Buffer.from(b).toString('utf8');
        } else { body = String(await race(res.text())); if (Buffer.byteLength(body) > maxBytes) throw tooBig(); }
      } catch (e) { if (e instanceof CalendarError) throw e; throw new CalendarError('E_NETWORK', 'The connection to the calendar server was interrupted'); }
      if (!/^\s*BEGIN:VCALENDAR/i.test(body.replace(/^\uFEFF/, ''))) throw new CalendarError('E_NOT_ICS', 'That address did not return a calendar (ICS) file');
      return body;
    }
    throw new CalendarError('E_REDIRECT', 'The calendar server redirected too many times');
  } finally { clearTimeout(timer); }
}

/** Combine a stored calendar with a fresh read, stable by uid (+ RECURRENCE-ID): same event keeps its place and takes the new data, new events go last.
 *  Events missing from the fresh read are kept unless `{ prune: true }` (use it for a full feed refresh so deleted meetings disappear). */
function merge(oldEvents, newEvents, { prune = false } = {}) {
  const key = (e) => `${e.uid}|${e.recurrenceId || ''}`, fresh = new Map();
  for (const e of Array.isArray(newEvents) ? newEvents : []) if (e && e.uid != null) fresh.set(key(e), e);
  const out = [], used = new Set();
  for (const e of Array.isArray(oldEvents) ? oldEvents : []) {
    if (!e || e.uid == null) continue; const k = key(e);
    if (used.has(k)) continue;
    if (fresh.has(k)) { out.push(fresh.get(k)); used.add(k); } else if (!prune) { out.push(e); used.add(k); }
  }
  for (const [k, e] of fresh) if (!used.has(k)) { out.push(e); used.add(k); }
  return out;
}

module.exports = { parseIcs, expand, upcoming, toBrief, fetchIcs, redactUrl, merge, toIana, CalendarError };
