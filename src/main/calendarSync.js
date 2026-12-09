// Glue between calendar.js (parsing) and the app: keeps the user's events, shows what is coming, and prepares a brief for each upcoming meeting.
// The private feed address contains a secret token, so it is kept only in the operating system keychain (secrets.js), never in a plain file or a log.
const store = require('./store');
const cal = require('./calendar');
const secrets = require('./secrets');
const KEY = 'calendarurl';
const localWhen = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function save(events, source) { const old = store.getCalendar(); const merged = cal.merge(old.events || [], events, { prune: source === 'feed' }); store.setCalendar({ events: merged, syncedAt: new Date().toISOString(), source }); return merged.length; }
async function connect(url, deps = {}) {
  const text = await cal.fetchIcs(url, { fetch: deps.fetch });
  const ev = cal.parseIcs(text); if (!ev.length) throw new Error('That address worked but holds no meetings. Check it is the private iCal address of your calendar.');
  (deps.secrets || secrets).set(KEY, url); // keep the address first: if the keychain refuses, nothing is stored
  return save(ev, 'feed');
}
function importText(text) { const ev = cal.parseIcs(text); if (!ev.length) throw new Error('No meetings found in that file.'); return save(ev, 'file'); }
async function refresh(deps = {}) {
  const url = (deps.secrets || secrets).get(KEY); if (!url) return null;
  const text = await cal.fetchIcs(url, { fetch: deps.fetch }); const ev = cal.parseIcs(text);
  const old = (store.getCalendar().events || []).length; if (!ev.length && old) throw new Error('The calendar feed came back empty, so I kept your last copy.');
  return save(ev, 'feed');
}
function disconnect() { secrets.del(KEY); store.clearCalendar(); }
const connected = () => !!secrets.get(KEY);

/** Upcoming occurrences, shaped for the digest ({title,start,end,allDay,attendees,meetingUrl}). */
function upcomingNow(now = Date.now(), hours = 24) {
  const c = store.getCalendar(); if (!(c.events || []).length) return [];
  return cal.expand(c.events, { from: now - 12 * 3600e3, to: now + hours * 3600e3 }).filter((o) => o.allDay || Date.parse(o.end || o.start) > now).slice(0, 60).map((o) => ({ title: o.title, start: o.start, end: o.end, startDate: o.startDate, endDate: o.endDate, allDay: o.allDay, attendees: o.attendees || [], meetingUrl: o.meetingUrl || '' }));
}
/** A brief (not yet generated) for every meeting in the next `hours` that has none. The AI is only used when the user builds it. */
function prepareBriefs(now = Date.now(), hours = 48) {
  const c = store.getCalendar(); const made = [];
  const occ = cal.upcoming(cal.expand(c.events || [], { from: now, to: now + hours * 3600e3 }), now, { hours });
  const have = new Set(store.getBriefs().map((b) => b.calendarUid).filter(Boolean));
  for (const o of occ.slice(0, 30)) {
    const b = cal.toBrief(o); if (!b.calendarUid || have.has(b.calendarUid) || (o.attendees || []).length < 1) continue;
    store.saveBrief({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: String(b.name).slice(0, 80), when: localWhen(b.when), description: b.description, files: [], updates: [], generated: null, calendarUid: b.calendarUid, createdAt: new Date().toISOString() });
    made.push(b.name);
  }
  return made;
}
function status(now = Date.now()) { const c = store.getCalendar(); return { connected: connected(), source: c.source || '', count: (c.events || []).length, syncedAt: c.syncedAt, next: upcomingNow(now, 72).slice(0, 5).map((e) => ({ title: e.title, start: e.start, people: e.attendees.length })) }; }
module.exports = { connect, importText, refresh, disconnect, connected, upcomingNow, prepareBriefs, status, localWhen };
