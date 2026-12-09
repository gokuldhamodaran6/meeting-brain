// node --test test/calendar.test.js   (independent of the machine's time zone: floating times always get an explicit tz here)
const test = require('node:test'); const assert = require('node:assert');
const C = require('../src/main/calendar');

const NOW = Date.parse('2026-12-09T15:00:00Z'); // Wednesday 10:00 in New York
const NY = { tz: 'America/New_York' };
const cal = (...body) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', ...body, 'END:VCALENDAR'].join('\r\n') + '\r\n';
const vev = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const win = (a, b) => ({ from: Date.parse(a), to: Date.parse(b) });
const starts = (evs, a, b) => C.expand(evs, win(a, b)).map((o) => o.start);
const Z = (s) => new Date(s).toISOString();

// ---- fixtures ----
const GOOGLE = cal(
  'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:dana@acme.com', 'X-WR-TIMEZONE:America/New_York',
  vev('DTSTART;TZID=America/New_York:20261102T093000', 'DTEND;TZID=America/New_York:20261102T094500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    'EXDATE;TZID=America/New_York:20261225T093000', 'DTSTAMP:20261101T120000Z', 'UID:standup-1@google.com', 'CREATED:20261020T100000Z', 'SEQUENCE:2',
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=Dana Whitfield;X-NUM-GUESTS=0:mailto:dana@acme.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=Sam Lee;X-NUM-GUESTS=0:mailto:sam@acme.com',
    'ORGANIZER;CN=Dana Whitfield:mailto:dana@acme.com', 'SUMMARY:Engineering standup', 'LOCATION:https://meet.google.com/abc-defg-hij', 'STATUS:CONFIRMED', 'TRANSP:OPAQUE'),
  vev('DTSTART;TZID=America/New_York:20261210T100000', 'DTEND;TZID=America/New_York:20261210T101500', 'RECURRENCE-ID;TZID=America/New_York:20261210T093000',
    'DTSTAMP:20261101T120000Z', 'UID:standup-1@google.com', 'SEQUENCE:3', 'SUMMARY:Engineering standup (moved)', 'STATUS:CONFIRMED'),
  vev('DTSTART:20261211T180000Z', 'DTEND:20261211T190000Z', 'DTSTAMP:20261101T120000Z', 'UID:zeta-review@google.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=ACCEPTED;CN="Whitfield, Dana (CEO)";X-NUM-GUESTS=0:mailto:Dana@Acme.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=DECLINED;CN=Me Myself;X-NUM-GUESTS=0:mailto:me@acme.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=NEEDS-ACTION;CN=Priya Raman;X-NUM-GUESTS=0:mailto:priya@zeta.io',
    'ORGANIZER;CN="Whitfield, Dana (CEO)":mailto:Dana@Acme.com', 'SUMMARY:Zeta acquisition: review\\, terms',
    'DESCRIPTION:Quarterly planning for the Ze', ' ta program and the budget\\nSecond line with a semi\\; colon and a back\\\\slash', '\t and a tab fold',
    'LOCATION:Board room\\, 4th floor', 'X-GOOGLE-CONFERENCE:https://meet.google.com/zzz-yyyy-xxx', 'STATUS:CONFIRMED'));

const OUTLOOK = cal(
  'METHOD:PUBLISH',
  ['BEGIN:VTIMEZONE', 'TZID:Eastern Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T020000', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3', 'END:DAYLIGHT', 'END:VTIMEZONE'].join('\r\n'),
  vev('UID:040000008200E00074C5B7101A82E008000000', 'DTSTART;TZID=Eastern Standard Time:20261211T140000', 'DTEND;TZID=Eastern Standard Time:20261211T150000', 'DTSTAMP:20261201T000000Z',
    'ORGANIZER;CN="Okafor, Ngozi":mailto:ngozi.okafor@contoso.com', 'ATTENDEE;CN="Raman, Priya";PARTSTAT=TENTATIVE;RSVP=TRUE:mailto:Priya.Raman@contoso.com',
    'ATTENDEE;CN="Conf Room 4B";CUTYPE=ROOM;PARTSTAT=ACCEPTED:mailto:room4b@contoso.com', 'SUMMARY:Budget review', 'LOCATION:Microsoft Teams Meeting',
    'DESCRIPTION:Join Microsoft Teams Meeting\\n<https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22t1%22%7d>\\n________________\\nLearn more: https://aka.ms/JoinTeamsMeeting',
    'STATUS:CONFIRMED', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'END:VALARM'),
  vev('UID:allday-1', 'DTSTART;VALUE=DATE:20261215', 'DTEND;VALUE=DATE:20261216', 'SUMMARY:Company holiday', 'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE'),
  vev('UID:cancelled-1', 'DTSTART;TZID=Eastern Standard Time:20261212T100000', 'DTEND;TZID=Eastern Standard Time:20261212T110000', 'SUMMARY:Old kickoff', 'STATUS:CANCELLED'));

const one = (...l) => C.parseIcs(cal(vev('UID:u1', ...l)), NY)[0];

// ---------- parsing ----------
test('Google export: standup series, its override and a one-off meeting are read', () => {
  const evs = C.parseIcs(GOOGLE);
  assert.equal(evs.length, 3);
  const s = evs[0]; assert.equal(s.uid, 'standup-1@google.com'); assert.equal(s.title, 'Engineering standup'); assert.equal(s.recurring, true);
  assert.equal(s.start, '2026-11-02T14:30:00.000Z'); assert.equal(s.end, '2026-11-02T14:45:00.000Z'); assert.equal(s.meetingUrl, 'https://meet.google.com/abc-defg-hij');
  assert.equal(s.organizer.email, 'dana@acme.com'); assert.equal(s.status, 'CONFIRMED'); assert.equal(s.allDay, false);
  assert.equal(evs[1].recurrenceId, '2026-12-10T14:30:00.000Z'); assert.equal(evs[1].start, '2026-12-10T15:00:00.000Z');
});
test('CRLF, LF and CR line endings give the same events', () => {
  const crlf = C.parseIcs(GOOGLE), lf = C.parseIcs(GOOGLE.replace(/\r\n/g, '\n')), cr = C.parseIcs(GOOGLE.replace(/\r\n/g, '\r'));
  assert.deepEqual(lf, crlf); assert.deepEqual(cr, crlf);
});
test('folded lines (space and tab) are unfolded, escapes are decoded', () => {
  const e = C.parseIcs(GOOGLE)[2];
  assert.equal(e.description, 'Quarterly planning for the Zeta program and the budget\nSecond line with a semi; colon and a back\\slash and a tab fold');
  assert.equal(e.title, 'Zeta acquisition: review, terms'); assert.equal(e.location, 'Board room, 4th floor');
});
test('quoted parameters: CN with commas and parentheses, mailto lowercased, statuses', () => {
  const e = C.parseIcs(GOOGLE)[2];
  assert.deepEqual(e.organizer, { name: 'Whitfield, Dana (CEO)', email: 'dana@acme.com' });
  assert.deepEqual(e.attendees.map((a) => [a.name, a.email, a.status]), [['Whitfield, Dana (CEO)', 'dana@acme.com', 'ACCEPTED'], ['Me Myself', 'me@acme.com', 'DECLINED'], ['Priya Raman', 'priya@zeta.io', 'NEEDS-ACTION']]);
});
test('RFC 6868 caret escapes in parameters (Outlook CN with quotes)', () => {
  const e = one('DTSTART:20261211T180000Z', `ATTENDEE;CN="Bob ^'Bobby^' Stone";PARTSTAT=ACCEPTED:mailto:b@x.com`);
  assert.equal(e.attendees[0].name, 'Bob "Bobby" Stone');
});
test('UTC times with Z', () => { const e = one('DTSTART:20261211T180000Z', 'DTEND:20261211T190000Z'); assert.equal(e.start, '2026-12-11T18:00:00.000Z'); assert.equal(e.end, '2026-12-11T19:00:00.000Z'); });
test('floating times use opts.tz, so the result does not depend on the machine', () => {
  const t = (tz) => C.parseIcs(cal(vev('UID:f', 'DTSTART:20261211T090000', 'DTEND:20261211T100000')), { tz })[0];
  assert.equal(t('America/Chicago').start, '2026-12-11T15:00:00.000Z'); assert.equal(t('Asia/Kolkata').start, '2026-12-11T03:30:00.000Z'); assert.equal(t('Asia/Kolkata').end, '2026-12-11T04:30:00.000Z');
});
test('floating times fall back to X-WR-TIMEZONE, opts.tz wins over it', () => {
  const txt = cal('X-WR-TIMEZONE:Europe/Paris', vev('UID:f', 'DTSTART:20261211T090000'));
  assert.equal(C.parseIcs(txt)[0].start, '2026-12-11T08:00:00.000Z'); assert.equal(C.parseIcs(txt, { tz: 'America/Chicago' })[0].start, '2026-12-11T15:00:00.000Z');
});
test('TZID with an IANA zone, including summer time', () => {
  assert.equal(one('DTSTART;TZID=Europe/London:20260715T100000').start, '2026-07-15T09:00:00.000Z');
  assert.equal(one('DTSTART;TZID=Europe/London:20261211T100000').start, '2026-12-11T10:00:00.000Z');
  assert.equal(one('DTSTART;TZID=America/Los_Angeles:20260715T090000').start, '2026-07-15T16:00:00.000Z');
});
test('Windows zone names map to IANA', () => {
  const at = (z, v) => one(`DTSTART;TZID=${z}:${v}`).start;
  assert.equal(at('Eastern Standard Time', '20261211T140000'), '2026-12-11T19:00:00.000Z'); assert.equal(at('Eastern Standard Time', '20260715T140000'), '2026-07-15T18:00:00.000Z');
  assert.equal(at('Pacific Standard Time', '20261211T090000'), '2026-12-11T17:00:00.000Z'); assert.equal(at('India Standard Time', '20261211T150000'), '2026-12-11T09:30:00.000Z');
  assert.equal(at('GMT Standard Time', '20260715T100000'), '2026-07-15T09:00:00.000Z'); assert.equal(at('GMT Standard Time', '20261211T100000'), '2026-12-11T10:00:00.000Z');
  assert.equal(at('W. Europe Standard Time', '20261211T100000'), '2026-12-11T09:00:00.000Z'); assert.equal(at('Tokyo Standard Time', '20261211T100000'), '2026-12-11T01:00:00.000Z');
  assert.equal(at('"Central Standard Time"', '20261211T100000'), '2026-12-11T16:00:00.000Z');
});
test('toIana understands odd TZID spellings and falls back for junk', () => {
  assert.equal(C.toIana('/mozilla.org/20050126_1/Europe/Paris'), 'Europe/Paris'); assert.equal(C.toIana('(UTC-05:00) Eastern Time (US & Canada)'), 'America/New_York');
  assert.equal(C.toIana('india standard time'), 'Asia/Kolkata'); assert.equal(C.toIana('Mars/Olympus', 'UTC'), 'UTC'); assert.equal(C.toIana('', 'X'), 'X'); assert.equal(C.toIana('UTC'), 'UTC');
});
test('unknown TZID falls back to the calendar zone instead of failing', () => {
  assert.equal(one('DTSTART;TZID=Custom/Weird Zone:20261211T090000').start, '2026-12-11T14:00:00.000Z');
});
test('Outlook export: Windows TZIDs, Teams link in the body, room excluded, alarm text ignored, VTIMEZONE ignored', () => {
  const evs = C.parseIcs(OUTLOOK, NY); assert.equal(evs.length, 2); // the budget review and the holiday; the cancelled one is gone
  const b = evs[0]; assert.equal(b.title, 'Budget review'); assert.equal(b.start, '2026-12-11T19:00:00.000Z'); assert.equal(b.end, '2026-12-11T20:00:00.000Z');
  assert.match(b.meetingUrl, /^https:\/\/teams\.microsoft\.com\/l\/meetup-join\/19%3ameeting_abc%40thread\.v2\/0\?context=/); assert.ok(!b.meetingUrl.endsWith('>'));
  assert.deepEqual(b.attendees.map((a) => a.email), ['priya.raman@contoso.com']); assert.equal(b.attendees[0].status, 'TENTATIVE');
  assert.equal(b.organizer.name, 'Okafor, Ngozi'); assert.ok(!b.description.includes('Reminder')); assert.equal(b.location, 'Microsoft Teams Meeting');
});
test('all-day events (VALUE=DATE): local midnight, exclusive end, startDate', () => {
  const d = C.parseIcs(OUTLOOK, NY)[1];
  assert.equal(d.allDay, true); assert.equal(d.start, '2026-12-15T05:00:00.000Z'); assert.equal(d.end, '2026-12-16T05:00:00.000Z'); assert.equal(d.startDate, '2026-12-15');
  const k = C.parseIcs(OUTLOOK, { tz: 'Asia/Kolkata' })[1]; assert.equal(k.start, '2026-12-14T18:30:00.000Z'); assert.equal(k.startDate, '2026-12-15');
});
test('multi-day all-day event and all-day with DURATION', () => {
  const e = one('DTSTART;VALUE=DATE:20261215', 'DTEND;VALUE=DATE:20261218'); assert.equal(e.end, '2026-12-18T05:00:00.000Z');
  const f = one('DTSTART;VALUE=DATE:20261215', 'DURATION:P2D'); assert.equal(f.end, '2026-12-17T05:00:00.000Z');
});
test('DURATION instead of DTEND', () => {
  assert.equal(one('DTSTART:20261211T180000Z', 'DURATION:PT45M').end, '2026-12-11T18:45:00.000Z');
  assert.equal(one('DTSTART:20261211T180000Z', 'DURATION:P1DT2H30M').end, '2026-12-12T20:30:00.000Z');
  assert.equal(one('DTSTART:20261211T180000Z', 'DURATION:P1W').end, '2026-12-18T18:00:00.000Z');
});
test('no DTEND and no DURATION: timed ends when it starts, all-day lasts a day; end never before start', () => {
  assert.equal(one('DTSTART:20261211T180000Z').end, '2026-12-11T18:00:00.000Z'); assert.equal(one('DTSTART;VALUE=DATE:20261211').end, '2026-12-12T05:00:00.000Z');
  assert.equal(one('DTSTART:20261211T180000Z', 'DTEND:20261211T170000Z').end, '2026-12-11T18:00:00.000Z');
});
test('cancelled events are excluded; a METHOD:CANCEL file excludes everything', () => {
  assert.equal(C.parseIcs(cal(vev('UID:a', 'DTSTART:20261211T180000Z', 'STATUS:CANCELLED'), vev('UID:b', 'DTSTART:20261211T180000Z', 'STATUS:CONFIRMED')), NY).length, 1);
  assert.equal(C.parseIcs(cal('METHOD:CANCEL', vev('UID:a', 'DTSTART:20261211T180000Z')), NY).length, 0);
  assert.equal(C.parseIcs(cal(vev('UID:a', 'DTSTART:20261211T180000Z', 'STATUS:TENTATIVE')), NY)[0].status, 'TENTATIVE');
});
test('a cancelled whole series disappears with its overrides', () => {
  const txt = cal(vev('UID:s', 'DTSTART:20261201T100000Z', 'RRULE:FREQ=DAILY', 'STATUS:CANCELLED'), vev('UID:s', 'DTSTART:20261203T110000Z', 'RECURRENCE-ID:20261203T100000Z'));
  assert.equal(C.parseIcs(txt, NY).length, 0);
});
test('resources and duplicate attendees are not people', () => {
  const e = one('DTSTART:20261211T180000Z', 'ATTENDEE;CUTYPE=RESOURCE;CN=Projector:mailto:p@x.com', 'ATTENDEE;CN=A:mailto:a@x.com', 'ATTENDEE;CN=A again:mailto:A@X.com');
  assert.equal(e.attendees.length, 1);
});
test('meeting links: zoom, teams, meet, webex; first one wins; lookalike hosts are not meeting links', () => {
  assert.equal(one('DTSTART:20261211T180000Z', 'LOCATION:https://acme.zoom.us/j/123456?pwd=abc').meetingUrl, 'https://acme.zoom.us/j/123456?pwd=abc');
  assert.equal(one('DTSTART:20261211T180000Z', 'DESCRIPTION:Dial in at https://acme.webex.com/meet/dana.', 'URL:https://zoom.us/j/9').meetingUrl, 'https://acme.webex.com/meet/dana');
  assert.equal(one('DTSTART:20261211T180000Z', 'URL:https://meet.google.com/aaa-bbbb-ccc').meetingUrl, 'https://meet.google.com/aaa-bbbb-ccc');
  assert.equal(one('DTSTART:20261211T180000Z', 'DESCRIPTION:see https://zoom.us.evil.example/j/1 and https://notzoom.us/j/2').meetingUrl, '');
  assert.equal(one('DTSTART:20261211T180000Z', 'DESCRIPTION:no link here').meetingUrl, '');
});
test('VTIMEZONE blocks and VALARM never become events; a bare VEVENT without VCALENDAR still parses', () => {
  const txt = ['BEGIN:VTIMEZONE', 'TZID:X', 'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'END:STANDARD', 'END:VTIMEZONE', vev('UID:a', 'DTSTART:20261211T180000Z')].join('\n');
  assert.equal(C.parseIcs(txt, NY).length, 1);
});
test('multiple VEVENTs and a missing UID (stable generated one)', () => {
  const txt = cal(vev('DTSTART:20261211T180000Z', 'SUMMARY:A'), vev('DTSTART:20261212T180000Z', 'SUMMARY:B'));
  const a = C.parseIcs(txt, NY), b = C.parseIcs(txt, NY); assert.equal(a.length, 2); assert.ok(a[0].uid && a[0].uid !== a[1].uid); assert.equal(a[0].uid, b[0].uid);
});
test('the same event twice: the higher SEQUENCE wins', () => {
  const evs = C.parseIcs(cal(vev('UID:a', 'SUMMARY:new', 'SEQUENCE:2', 'DTSTART:20261211T180000Z'), vev('UID:a', 'SUMMARY:old', 'SEQUENCE:1', 'DTSTART:20261211T170000Z')), NY);
  assert.equal(evs.length, 1); assert.equal(evs[0].title, 'new');
});
test('malformed input never throws and returns what it can', () => {
  for (const bad of [null, undefined, 42, {}, [], '', 'garbage', 'BEGIN:VCALENDAR', 'BEGIN:VEVENT\nEND:VEVENT', '\u0000\u0001￿', 'BEGIN:VEVENT\nDTSTART:notadate\nEND:VEVENT', 'BEGIN:VEVENT\nDTSTART:20261399T250000\nEND:VEVENT', ':::;;;===\n"""', 'DTSTART:20261211T180000Z'])
    assert.deepEqual(C.parseIcs(bad, NY), []);
  const t = C.parseIcs(cal(vev('UID:ok', 'DTSTART:20261211T180000Z', 'SUMMARY:Fine'), vev('UID:bad', 'DTSTART:xx'), 'BEGIN:VEVENT', 'UID:cut', 'DTSTART:20261212T180000Z', 'SUMMARY:Unterminated'), NY);
  assert.deepEqual(t.map((e) => e.uid), ['ok', 'cut']);
  assert.equal(C.parseIcs(Buffer.from(cal(vev('UID:b', 'DTSTART:20261211T180000Z'))), NY).length, 1);
  assert.equal(C.parseIcs('﻿' + cal(vev('UID:b', 'DTSTART:20261211T180000Z')), NY).length, 1);
});

// ---------- recurrence ----------
test('weekly weekday standup with an override: instances, times (EST), override replaces its instance', () => {
  const o = C.expand(C.parseIcs(GOOGLE), win('2026-12-07T00:00:00Z', '2026-12-12T00:00:00Z')).filter((x) => x.uid === 'standup-1@google.com');
  assert.deepEqual(o.map((x) => x.start), ['2026-12-07T14:30:00.000Z', '2026-12-08T14:30:00.000Z', '2026-12-09T14:30:00.000Z', '2026-12-10T15:00:00.000Z', '2026-12-11T14:30:00.000Z']);
  assert.equal(o[3].title, 'Engineering standup (moved)'); assert.equal(o[3].end, '2026-12-10T15:15:00.000Z'); assert.equal(o[0].end, '2026-12-07T14:45:00.000Z');
});
test('EXDATE removes an instance', () => {
  const o = starts(C.parseIcs(GOOGLE).slice(0, 1), '2026-12-21T00:00:00Z', '2026-12-29T00:00:00Z');
  assert.deepEqual(o.map((s) => s.slice(0, 10)), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28']);
});
test('occurrenceId = uid@start and is unique per instance', () => {
  const o = C.expand(C.parseIcs(GOOGLE), win('2026-12-07T00:00:00Z', '2026-12-14T00:00:00Z'));
  for (const x of o) assert.equal(x.occurrenceId, x.uid + '@' + x.start); assert.equal(new Set(o.map((x) => x.occurrenceId)).size, o.length);
});
test('recurrence keeps the wall-clock time across a DST change', () => {
  const ev = C.parseIcs(cal(vev('UID:w', 'DTSTART;TZID=America/New_York:20261026T090000', 'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3')), NY);
  assert.deepEqual(starts(ev, '2026-10-25T00:00:00Z', '2026-11-30T00:00:00Z'), ['2026-10-26T13:00:00.000Z', '2026-11-02T14:00:00.000Z', '2026-11-09T14:00:00.000Z']);
});
test('COUNT, INTERVAL and multiple BYDAY days', () => {
  const d = C.parseIcs(cal(vev('UID:d', 'DTSTART:20261201T080000Z', 'RRULE:FREQ=DAILY;INTERVAL=3;COUNT=4')), NY);
  assert.deepEqual(starts(d, '2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z').map((s) => s.slice(5, 10)), ['12-01', '12-04', '12-07', '12-10']);
  const w = C.parseIcs(cal(vev('UID:w', 'DTSTART:20261201T100000Z', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=5')), NY);
  assert.deepEqual(starts(w, '2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z').map((s) => s.slice(5, 10)), ['12-01', '12-03', '12-08', '12-10', '12-15']);
  const b = C.parseIcs(cal(vev('UID:b', 'DTSTART;TZID=America/New_York:20261109T100000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')), NY);
  assert.deepEqual(starts(b, '2026-11-01T00:00:00Z', '2026-12-31T00:00:00Z').map((s) => s.slice(5, 10)), ['11-09', '11-23', '12-07', '12-21']);
});
test('COUNT counts instances that EXDATE removed', () => {
  const ev = C.parseIcs(cal(vev('UID:c', 'DTSTART:20261201T080000Z', 'RRULE:FREQ=DAILY;COUNT=4', 'EXDATE:20261202T080000Z')), NY);
  assert.deepEqual(starts(ev, '2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z').map((s) => s.slice(5, 10)), ['12-01', '12-03', '12-04']);
});
test('UNTIL as UTC instant (inclusive) and as a date (whole day)', () => {
  const u = C.parseIcs(cal(vev('UID:u', 'DTSTART:20261201T080000Z', 'RRULE:FREQ=DAILY;UNTIL=20261205T080000Z')), NY);
  assert.equal(starts(u, '2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z').length, 5);
  const d = C.parseIcs(cal(vev('UID:d', 'DTSTART;TZID=America/New_York:20261201T090000', 'RRULE:FREQ=DAILY;UNTIL=20261203')), NY);
  assert.equal(starts(d, '2026-11-01T00:00:00Z', '2027-02-01T00:00:00Z').length, 3);
});
test('monthly: BYMONTHDAY including negative, ordinal BYDAY, and day 31 skipping short months', () => {
  const last = C.parseIcs(cal(vev('UID:l', 'DTSTART;TZID=America/Chicago:20260101T100000', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1')), NY);
  assert.deepEqual(starts(last, '2026-11-01T00:00:00Z', '2027-01-01T00:00:00Z'), ['2026-11-30T16:00:00.000Z', '2026-12-31T16:00:00.000Z']);
  const first = C.parseIcs(cal(vev('UID:f', 'DTSTART;TZID=America/Chicago:20260101T100000', 'RRULE:FREQ=MONTHLY;BYDAY=1MO')), NY);
  assert.deepEqual(starts(first, '2026-11-01T00:00:00Z', '2027-01-01T00:00:00Z'), ['2026-11-02T16:00:00.000Z', '2026-12-07T16:00:00.000Z']);
  const lastFri = C.parseIcs(cal(vev('UID:g', 'DTSTART;TZID=America/Chicago:20260101T100000', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR')), NY);
  assert.deepEqual(starts(lastFri, '2026-11-01T00:00:00Z', '2027-01-01T00:00:00Z').map((s) => s.slice(0, 10)), ['2026-11-27', '2026-12-25']);
  const d31 = C.parseIcs(cal(vev('UID:h', 'DTSTART;TZID=America/Chicago:20261031T120000', 'RRULE:FREQ=MONTHLY')), NY);
  assert.deepEqual(starts(d31, '2026-11-01T00:00:00Z', '2027-03-01T00:00:00Z'), ['2026-12-31T18:00:00.000Z', '2027-01-31T18:00:00.000Z']);
});
test('monthly BYSETPOS=-1 over weekdays (last working day)', () => {
  const ev = C.parseIcs(cal(vev('UID:s', 'DTSTART;TZID=America/New_York:20260130T170000', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')), NY);
  assert.deepEqual(starts(ev, '2026-11-01T00:00:00Z', '2027-01-01T00:00:00Z'), ['2026-11-30T22:00:00.000Z', '2026-12-31T22:00:00.000Z']);
});
test('yearly keeps the local hour across DST', () => {
  const ev = C.parseIcs(cal(vev('UID:y', 'DTSTART;TZID=America/New_York:20250314T090000', 'RRULE:FREQ=YEARLY')), NY);
  assert.deepEqual(starts(ev, '2026-01-01T00:00:00Z', '2028-01-01T00:00:00Z'), ['2026-03-14T13:00:00.000Z', '2027-03-14T13:00:00.000Z']);
});
test('recurring all-day events', () => {
  const ev = C.parseIcs(cal(vev('UID:a', 'DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=WEEKLY;BYDAY=TU')), NY);
  const o = C.expand(ev, win('2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z'));
  assert.deepEqual(o.map((x) => x.start), ['2026-12-01T05:00:00.000Z', '2026-12-08T05:00:00.000Z', '2026-12-15T05:00:00.000Z']); assert.equal(o[1].end, '2026-12-09T05:00:00.000Z'); assert.ok(o.every((x) => x.allDay));
});
test('a cancelled single instance of a series is skipped', () => {
  const txt = cal(vev('UID:s', 'DTSTART:20261201T100000Z', 'RRULE:FREQ=WEEKLY;BYDAY=TU'), vev('UID:s', 'DTSTART:20261208T100000Z', 'RECURRENCE-ID:20261208T100000Z', 'STATUS:CANCELLED'));
  assert.deepEqual(starts(C.parseIcs(txt, NY), '2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z').map((s) => s.slice(5, 10)), ['12-01', '12-15']);
});
test('an override moved into the window shows up there, and not at its old time', () => {
  const txt = cal(vev('UID:s', 'DTSTART:20261130T100000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO'), vev('UID:s', 'DTSTART:20261219T100000Z', 'RECURRENCE-ID:20261207T100000Z', 'SUMMARY:moved'));
  const evs = C.parseIcs(txt, NY);
  assert.deepEqual(starts(evs, '2026-12-18T00:00:00Z', '2026-12-23T00:00:00Z'), ['2026-12-19T10:00:00.000Z', '2026-12-21T10:00:00.000Z']);
  assert.ok(!starts(evs, '2026-12-05T00:00:00Z', '2026-12-09T00:00:00Z').length);
});
test('window is capped at 500 occurrences and 2 years', () => {
  const ev = C.parseIcs(cal(vev('UID:d', 'DTSTART:20200101T120000Z', 'RRULE:FREQ=DAILY')), NY);
  const o = C.expand(ev, win('2026-12-01T00:00:00Z', '2031-12-01T00:00:00Z'));
  assert.equal(o.length, 500); assert.ok(Date.parse(o[499].start) < Date.parse('2028-12-01T00:00:00Z'));
  const w = C.parseIcs(cal(vev('UID:w', 'DTSTART:20200101T120000Z', 'RRULE:FREQ=WEEKLY')), NY);
  const ws = C.expand(w, win('2026-12-01T00:00:00Z', '2036-12-01T00:00:00Z')); assert.ok(ws.length <= 105 && ws.length >= 104);
});
test('an ongoing meeting is in the window; occurrences are sorted across events; bad rules degrade to one instance', () => {
  const evs = C.parseIcs(cal(vev('UID:b', 'DTSTART:20261209T140000Z', 'DTEND:20261209T160000Z', 'SUMMARY:B'), vev('UID:a', 'DTSTART:20261209T130000Z', 'DTEND:20261209T131500Z', 'SUMMARY:A'),
    vev('UID:h', 'DTSTART:20261209T170000Z', 'RRULE:FREQ=HOURLY;COUNT=5'), vev('UID:x', 'DTSTART:20261209T180000Z', 'RRULE:garbage')), NY);
  assert.deepEqual(C.expand(evs, { from: NOW, to: NOW + 6 * 3600000 }).map((o) => o.uid), ['b', 'h', 'x']);
});
test('expand ignores junk and returns [] instead of throwing', () => {
  assert.deepEqual(C.expand(null, {}), []); assert.deepEqual(C.expand([null, 1, {}, { start: 'x', uid: 'u' }], win('2026-12-01T00:00:00Z', '2026-12-30T00:00:00Z')), []);
  assert.deepEqual(C.expand(C.parseIcs(GOOGLE), { from: NOW, to: NOW - 1 }), []);
});

// ---------- upcoming ----------
const MIX = cal(
  vev('UID:bday', 'DTSTART;VALUE=DATE:20261210', 'SUMMARY:Sam birthday'),
  vev('UID:offsite', 'DTSTART;VALUE=DATE:20261210', 'SUMMARY:Offsite', 'ATTENDEE;CN=A:mailto:a@x.com'),
  vev('UID:early', 'DTSTART:20261209T140000Z', 'DTEND:20261209T153000Z', 'SUMMARY:Already started', 'ATTENDEE;CN=A:mailto:a@x.com'),
  vev('UID:far', 'DTSTART:20261215T140000Z', 'SUMMARY:Next week', 'ATTENDEE;CN=A:mailto:a@x.com'));
test('upcoming: 48 hours, standup instances, override, one-off; started and far-away meetings are left out', () => {
  const evs = C.parseIcs(GOOGLE).concat(C.parseIcs(MIX, NY));
  const u = C.upcoming(evs, NOW, {});
  assert.deepEqual(u.map((o) => o.start), ['2026-12-10T05:00:00.000Z', '2026-12-10T15:00:00.000Z', '2026-12-11T14:30:00.000Z']);
});
test('upcoming drops all-day events with no attendees but keeps those with attendees', () => {
  const ids = C.upcoming(C.parseIcs(MIX, NY), NOW, {}).map((o) => o.uid); assert.deepEqual(ids, ['offsite']);
});
test('upcoming excludes invites the user declined (opts.me, case-insensitive, string or list)', () => {
  const evs = C.parseIcs(GOOGLE), has = (me) => C.upcoming(evs, NOW, { hours: 72, me }).some((o) => o.uid === 'zeta-review@google.com');
  assert.equal(has(undefined), true); assert.equal(has('dana@acme.com'), true); assert.equal(has('ME@Acme.com'), false); assert.equal(has(['x@y.com', 'me@acme.com']), false);
});
test('upcoming honours the hours window and accepts a Date or ISO string for now', () => {
  const evs = C.parseIcs(GOOGLE);
  assert.equal(C.upcoming(evs, NOW, { hours: 1 }).length, 0); assert.equal(C.upcoming(evs, new Date(NOW), { hours: 25 }).length, 1); assert.equal(C.upcoming(evs, '2026-12-09T15:00:00Z', { hours: 25 }).length, 1);
  assert.equal(C.upcoming(evs, NOW, { hours: 0 }).length, 0); assert.deepEqual(C.upcoming(null, NOW), []);
});

// ---------- toBrief ----------
test('toBrief: shape, organiser first, link, location and the description text', () => {
  const o = C.upcoming(C.parseIcs(GOOGLE), NOW, { hours: 72 }).find((x) => x.uid === 'zeta-review@google.com');
  const b = C.toBrief(o, { tz: 'America/New_York' });
  assert.equal(b.name, 'Zeta acquisition: review, terms'); assert.equal(b.when, '2026-12-11T18:00:00.000Z'); assert.equal(b.calendarUid, 'zeta-review@google.com@2026-12-11T18:00:00.000Z');
  assert.deepEqual(b.people, ['Whitfield, Dana (CEO)', 'Me Myself', 'Priya Raman']);
  const lines = b.description.split('\n'); assert.equal(lines[0], b.name); assert.match(lines[1], /^When: Fri, Dec 11, 2026, 1:00 PM-2:00 PM EST$/);
  assert.ok(b.description.includes('Where: Board room, 4th floor')); assert.ok(b.description.includes('Join: https://meet.google.com/zzz-yyyy-xxx'));
  assert.ok(b.description.includes('People: Whitfield, Dana (CEO) (organiser), Me Myself, Priya Raman')); assert.ok(b.description.includes('Quarterly planning for the Zeta program'));
});
test('toBrief renders the time in the requested zone and for TZID events in their own zone', () => {
  const ev = C.parseIcs(OUTLOOK, NY)[0];
  assert.match(C.toBrief(ev).description, /Fri, Dec 11, 2026, 2:00 PM-3:00 PM EST/);
  assert.match(C.toBrief(ev, { tz: 'Asia/Kolkata' }).description, /Sat, Dec 12, 2026, 12:30 AM-1:30 AM/);
});
test('toBrief strips HTML, keeps links, decodes entities and trims to 1500 characters', () => {
  const html = '<p>Hello &amp; welcome</p><br>Agenda:<ul><li>One &lt;1&gt;</li><li><a href="https://x.example/doc">the doc</a></li></ul><https://teams.microsoft.com/l/meetup-join/abc>';
  const d = C.toBrief({ title: 'T', start: '2026-12-11T18:00:00.000Z', end: '2026-12-11T19:00:00.000Z', description: html, tz: 'UTC' }, { tz: 'UTC' }).description;
  assert.ok(d.includes('Hello & welcome') && d.includes('One <1>') && d.includes('the doc (https://x.example/doc)') && d.includes('https://teams.microsoft.com/l/meetup-join/abc')); assert.ok(!/<\/?(p|ul|li|br|a)\b/.test(d));
  const long = C.toBrief({ title: 'T', start: '2026-12-11T18:00:00.000Z', end: '2026-12-11T18:00:00.000Z', description: 'word '.repeat(1000) }, { tz: 'UTC' }).description;
  const body = long.split('\n\n')[1]; assert.ok(body.length <= 1500 && body.endsWith('…'));
});
test('toBrief people: organiser first, no duplicates, names made from bare emails, no empty names', () => {
  const b = C.toBrief({ title: 'T', start: '2026-12-11T18:00:00.000Z', end: '2026-12-11T18:30:00.000Z', organizer: { name: '', email: 'ngozi.okafor@contoso.com' },
    attendees: [{ name: 'Priya', email: 'p@x.com', status: 'ACCEPTED' }, { name: 'Ngozi Okafor', email: 'ngozi.okafor@contoso.com', status: 'ACCEPTED' }, { name: '', email: '', status: 'X' }] }, { tz: 'UTC' });
  assert.deepEqual(b.people, ['Ngozi Okafor', 'Priya']); assert.ok(b.description.includes('Ngozi Okafor (organiser)'));
});
test('toBrief for an all-day event, a recurring occurrence and a nearly empty event', () => {
  assert.match(C.toBrief(C.parseIcs(OUTLOOK, NY)[1], { tz: 'America/New_York' }).description, /^Company holiday\nWhen: All day, Tue, Dec 15, 2026/);
  const o = C.expand(C.parseIcs(GOOGLE), win('2026-12-09T00:00:00Z', '2026-12-10T00:00:00Z'))[0]; const b = C.toBrief(o, { tz: 'America/New_York' });
  assert.equal(b.calendarUid, 'standup-1@google.com@2026-12-09T14:30:00.000Z'); assert.equal(b.seriesUid, 'standup-1@google.com');
  assert.equal(C.toBrief({}).name, 'Meeting'); assert.doesNotThrow(() => C.toBrief(null));
});

// ---------- fetchIcs ----------
const SECRET = 'https://calendar.google.com/calendar/ical/dana%40acme.com/private-SUPERSECRET123/basic.ics';
const ICS = cal(vev('UID:a', 'DTSTART:20261211T180000Z', 'SUMMARY:Hi'));
const resp = (body, init = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/calendar; charset=UTF-8' }, ...init });
const fake = (...rs) => { const calls = []; const f = async (u, o) => { calls.push({ u, o }); const r = rs[Math.min(calls.length - 1, rs.length - 1)]; return typeof r === 'function' ? r(u, o) : r.clone ? r.clone() : r; }; f.calls = calls; return f; };
const rejects = async (p, code) => { let err; try { await p; } catch (e) { err = e; } assert.ok(err, 'should reject'); assert.equal(err.code, code, err && err.message); assert.ok(!/SUPERSECRET|private-/.test(err.message + String(err.stack).split('\n')[0]), 'message leaks the secret'); return err; };

test('fetchIcs returns the text, asks politely and does not auto-follow redirects', async () => {
  const f = fake(resp(ICS)); assert.equal(await C.fetchIcs(SECRET, { fetch: f }), ICS);
  assert.equal(f.calls[0].u, SECRET); assert.equal(f.calls[0].o.redirect, 'manual'); assert.ok(f.calls[0].o.signal);
});
test('webcal:// is converted to https://', async () => {
  const f = fake(resp(ICS)); await C.fetchIcs(SECRET.replace('https://', 'webcal://'), { fetch: f }); assert.ok(f.calls[0].u.startsWith('https://calendar.google.com/'));
  const g = fake(resp(ICS)); await C.fetchIcs(SECRET.replace('https://', 'WEBCALS://'), { fetch: g }); assert.ok(g.calls[0].u.startsWith('https://'));
});
test('only https: http, file, garbage and private hosts are refused before any request', async () => {
  const f = fake(resp(ICS));
  await rejects(C.fetchIcs(SECRET.replace('https', 'http'), { fetch: f }), 'E_NOT_HTTPS'); await rejects(C.fetchIcs('file:///etc/passwd', { fetch: f }), 'E_NOT_HTTPS');
  await rejects(C.fetchIcs('not a url', { fetch: f }), 'E_BAD_URL'); await rejects(C.fetchIcs('', { fetch: f }), 'E_BAD_URL');
  await rejects(C.fetchIcs('https://localhost/x.ics', { fetch: f }), 'E_BAD_URL'); await rejects(C.fetchIcs('https://192.168.1.5/x.ics', { fetch: f }), 'E_BAD_URL');
  await rejects(C.fetchIcs('https://169.254.169.254/latest', { fetch: f }), 'E_BAD_URL'); await rejects(C.fetchIcs('https://user:pw@calendar.google.com/x.ics', { fetch: f }), 'E_BAD_URL');
  assert.equal(f.calls.length, 0);
});
test('size cap: streamed body over the limit, declared content-length over the limit, and the 5 MB default', async () => {
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(ICS + 'x'.repeat(2000))), maxBytes: 1000 }), 'E_TOO_LARGE');
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(ICS, { headers: { 'content-type': 'text/calendar', 'content-length': '999999999' } })) }), 'E_TOO_LARGE');
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('BEGIN:VCALENDAR\n' + 'x'.repeat(5 * 1024 * 1024))) }), 'E_TOO_LARGE');
  assert.ok((await C.fetchIcs(SECRET, { fetch: fake(resp('BEGIN:VCALENDAR\n' + 'x'.repeat(1024 * 1024))) })).length > 1024 * 1024);
});
test('size cap also holds for fetch results that only offer text() or arrayBuffer()', async () => {
  const big = 'BEGIN:VCALENDAR\n' + 'x'.repeat(3000);
  await rejects(C.fetchIcs(SECRET, { fetch: async () => ({ status: 200, headers: { get: () => null }, text: async () => big }), maxBytes: 1000 }), 'E_TOO_LARGE');
  await rejects(C.fetchIcs(SECRET, { fetch: async () => ({ status: 200, headers: { get: () => null }, arrayBuffer: async () => Buffer.from(big) }), maxBytes: 1000 }), 'E_TOO_LARGE');
  assert.equal(await C.fetchIcs(SECRET, { fetch: async () => ({ status: 200, headers: { get: () => null }, text: async () => ICS }) }), ICS);
});
test('bodies that are not calendars are rejected (HTML login page, JSON, binary, wrong content-type)', async () => {
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('<!doctype html><html>Sign in</html>', { headers: { 'content-type': 'text/html' } })) }), 'E_NOT_ICS');
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('<html>Sign in</html>')) }), 'E_NOT_ICS'); // right type, wrong body
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(ICS, { headers: { 'content-type': 'application/json' } })) }), 'E_NOT_ICS');
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(new Uint8Array([0, 1, 2, 255, 254]))) }), 'E_NOT_ICS'); await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('')) }), 'E_NOT_ICS');
});
test('calendar bodies with a BOM, leading blank lines, text/plain or octet-stream are accepted', async () => {
  assert.equal(await C.fetchIcs(SECRET, { fetch: fake(resp('﻿' + ICS)) }), '﻿' + ICS);
  assert.ok(await C.fetchIcs(SECRET, { fetch: fake(resp('\r\n\r\n' + ICS, { headers: { 'content-type': 'text/plain' } })) }));
  assert.ok(await C.fetchIcs(SECRET, { fetch: fake(resp(ICS, { headers: { 'content-type': 'application/octet-stream' } })) }));
});
test('redirects: https is followed (also relative), http is refused, loops stop', async () => {
  const to = (loc) => () => resp(null, { status: 302, headers: { location: loc } });
  const ok = fake(to('https://calendar.example.org/feed/abc.ics'), resp(ICS)); assert.equal(await C.fetchIcs(SECRET, { fetch: ok }), ICS); assert.equal(ok.calls[1].u, 'https://calendar.example.org/feed/abc.ics');
  const rel = fake(to('/other/path.ics'), resp(ICS)); await C.fetchIcs(SECRET, { fetch: rel }); assert.equal(rel.calls[1].u, 'https://calendar.google.com/other/path.ics');
  const bad = fake(to('http://evil.example/x.ics'), resp(ICS)); await rejects(C.fetchIcs(SECRET, { fetch: bad }), 'E_REDIRECT'); assert.equal(bad.calls.length, 1);
  await rejects(C.fetchIcs(SECRET, { fetch: fake(to('https://192.168.0.1/x')) }), 'E_REDIRECT'); await rejects(C.fetchIcs(SECRET, { fetch: fake(to('ftp://x/y')) }), 'E_REDIRECT');
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(null, { status: 302 })) }), 'E_REDIRECT'); await rejects(C.fetchIcs(SECRET, { fetch: fake(to('https://a.example/x')) }), 'E_REDIRECT');
  await rejects(C.fetchIcs(SECRET, { fetch: async () => ({ status: 200, url: 'http://x.example/a.ics', headers: { get: () => 'text/calendar' }, text: async () => ICS }) }), 'E_REDIRECT'); // runtime that followed a redirect itself
});
test('errors never contain the secret URL: network failures, HTTP errors, timeouts', async () => {
  const boom = async (u) => { throw Object.assign(new Error(`connect ECONNREFUSED ${u}`), { cause: new Error(u) }); };
  const e1 = await rejects(C.fetchIcs(SECRET, { fetch: boom }), 'E_NETWORK'); assert.ok(!e1.message.includes('google') && e1.cause === undefined);
  const e2 = await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('nope', { status: 404 })) }), 'E_HTTP'); assert.match(e2.message, /404/);
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp('', { status: 500 })) }), 'E_HTTP');
  await rejects(C.fetchIcs(SECRET, { fetch: () => new Promise(() => {}), timeoutMs: 30 }), 'E_TIMEOUT'); // a fetch that never answers
  const slowBody = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('BEGIN:VCALENDAR\n')); } }); // starts, then stalls
  await rejects(C.fetchIcs(SECRET, { fetch: fake(resp(slowBody)), timeoutMs: 30 }), 'E_TIMEOUT');
});
test('redactUrl keeps scheme and host only', () => {
  assert.equal(C.redactUrl(SECRET), 'https://calendar.google.com/…'); assert.equal(C.redactUrl('webcal://p01-caldav.icloud.com/published/2/MTIzNDU2'), 'https://p01-caldav.icloud.com/…');
  assert.equal(C.redactUrl('https://u:pw@outlook.office365.com/owa/calendar/abc@x.com/def/calendar.ics?x=1#f'), 'https://outlook.office365.com/…');
  assert.equal(C.redactUrl('not a url with SECRET'), '[invalid url]'); assert.equal(C.redactUrl(null), '[invalid url]');
  for (const u of [SECRET, 'https://x.example/a?token=SUPERSECRET123']) assert.ok(!C.redactUrl(u).includes('SUPERSECRET'));
});

// ---------- merge ----------
test('merge is stable by uid: replaced in place, new events last, overrides keep their own slot', () => {
  const a = { uid: 'a', title: 'old a' }, b = { uid: 'b', title: 'b' }, o = { uid: 'a', recurrenceId: 'R', title: 'override' };
  const m = C.merge([a, b, o], [{ uid: 'c', title: 'c' }, { uid: 'a', title: 'new a' }, { uid: 'a', recurrenceId: 'R', title: 'new override' }]);
  assert.deepEqual(m.map((e) => e.title), ['new a', 'b', 'new override', 'c']);
});
test('merge keeps events missing from the new read unless prune is set; tolerates junk', () => {
  const old = [{ uid: 'a' }, { uid: 'b' }], fresh = [{ uid: 'b', t: 2 }, { uid: 'c' }];
  assert.deepEqual(C.merge(old, fresh).map((e) => e.uid), ['a', 'b', 'c']); assert.deepEqual(C.merge(old, fresh, { prune: true }).map((e) => e.uid), ['b', 'c']);
  assert.deepEqual(C.merge(null, undefined), []); assert.deepEqual(C.merge([null, { uid: 'a' }, { uid: 'a' }], [null]).map((e) => e.uid), ['a']);
  assert.deepEqual(C.merge(C.parseIcs(GOOGLE), C.parseIcs(GOOGLE)), C.parseIcs(GOOGLE));
});
test('end to end: feed text -> events -> upcoming -> brief ready for saveBrief', () => {
  const [o] = C.upcoming(C.parseIcs(OUTLOOK, NY), Date.parse('2026-12-11T12:00:00Z'), { hours: 24, me: 'priya.raman@contoso.com' });
  assert.ok(o, 'someone who has not declined is still listed');
  const [p] = C.upcoming(C.parseIcs(OUTLOOK, NY), Date.parse('2026-12-11T12:00:00Z'), { hours: 24 });
  const b = C.toBrief(p, NY); assert.equal(b.name, 'Budget review'); assert.deepEqual(b.people, ['Okafor, Ngozi', 'Raman, Priya']); assert.ok(b.description.includes('Join: https://teams.microsoft.com/l/meetup-join/'));
});
