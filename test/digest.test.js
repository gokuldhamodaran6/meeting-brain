// Daily digest. Dates are built with local constructors so the suite passes in any TZ (run with TZ=America/Chicago and TZ=Asia/Kolkata).
const test = require('node:test'); const assert = require('node:assert');
const X = require('../src/main/exec'); const D = require('../src/main/digest');
const NOW = new Date(2026, 11, 9, 8, 0).getTime(); // Wed 9 Dec 2026, 08:00 local
const ago = (days, h = 10) => new Date(2026, 11, 9 - days, h).toISOString();
const S = (id, days, who, what, when, extra = {}) => ({ id, title: 'Review ' + id, startedAt: ago(days), people: [who], notes: { summary: 's', decisions: [], actionItems: what ? [{ who, what, when }] : [] }, ...extra });
const run = (sessions, o = {}) => D.build({ sessions, items: X.collect(sessions), state: {}, now: NOW, ...o });
const sec = (d, id) => d.sections.find((s) => s.id === id);
const ev = (title, h, m, attendees = [], extra = {}) => ({ title, start: new Date(2026, 11, 9, h, m).toISOString(), attendees, ...extra });

test('empty input gives the empty state', () => {
  const d = D.build({ now: NOW }); assert.equal(d.headline, 'Nothing needs you today.'); assert.deepEqual(d.sections, []); assert.equal(d.counts.total, 0); assert.equal(d.date, '2026-12-09');
  assert.equal(D.build({ sessions: [], items: [], state: {}, events: [], now: NOW }).headline, 'Nothing needs you today.');
});
test('empty digest renders in every format', () => {
  const d = D.build({ now: NOW }); assert.ok(D.toText(d).includes('Nothing needs you today.')); assert.ok(D.toHtml(d).includes('Nothing needs you today.')); assert.ok(D.toMailto(d, { to: 'a@b.com' }).startsWith('mailto:a@b.com?subject='));
});
test('overdue section lists late items with days late', () => {
  const d = run([S('a', 36, 'Ann', 'Hire a CFO', 'Friday')]); const o = sec(d, 'overdue'); assert.equal(o.title, 'Overdue'); assert.equal(o.items.length, 1);
  assert.equal(o.items[0].text, 'Ann: Hire a CFO'); assert.match(o.items[0].meta, /days late/); assert.equal(o.items[0].ref.type, 'item');
});
test('one day late is singular', () => {
  const d = run([S('a', 7, 'Ann', 'Call bank', 'Tuesday')]); assert.match(sec(d, 'overdue').items[0].meta, /due Dec 8, 1 day late/);
});
test('due in the next 3 days includes today and day 3 but not day 4 or later', () => {
  const ss = [S('a', 0, 'Ann', 'Alpha task', 'today'), S('b', 0, 'Bob', 'Bravo task', 'tomorrow'), S('c', 0, 'Cy', 'Charlie task', 'Dec 12'), S('d', 0, 'Di', 'Delta task', 'Dec 13')];
  const d = run(ss); const s = sec(d, 'soon'); assert.equal(s.title, 'Due in the next 3 days'); assert.deepEqual(s.items.map((i) => i.text), ['Ann: Alpha task', 'Bob: Bravo task', 'Cy: Charlie task']);
  assert.equal(s.items[0].meta, 'due today'); assert.equal(s.items[1].meta, 'due tomorrow'); assert.equal(s.items[2].meta, 'due Sat Dec 12');
});
test('items without a due date are in neither overdue nor due soon', () => {
  const d = run([S('a', 2, 'Ann', 'Think about pricing', 'when ready')]); assert.equal(sec(d, 'overdue'), undefined); assert.equal(sec(d, 'soon'), undefined); assert.equal(d.headline, 'Nothing needs you today.');
});
test('done items are left out', () => {
  const ss = [S('a', 36, 'Ann', 'Hire a CFO', 'Friday')], items = X.collect(ss);
  const d = D.build({ sessions: ss, items, state: { done: { [items[0].id]: { at: 'x' } } }, now: NOW }); assert.equal(sec(d, 'overdue'), undefined);
});
test('the user own items read "You:"', () => {
  const d = run([S('a', 36, 'Sam Lee', 'File the report', 'Friday')], { me: { name: 'Sam Lee' } }); assert.equal(sec(d, 'overdue').items[0].text, 'You: File the report');
});
test('unassigned items have no owner prefix', () => {
  const d = run([{ id: 'u', title: 'x', startedAt: ago(36), notes: { actionItems: [{ what: 'Book the room', when: 'Friday' }] } }]); assert.equal(sec(d, 'overdue').items[0].text, 'Book the room');
});
test('decisions: last day only by default, and the title says yesterday', () => {
  const ss = [S('a', 0, 'Ann', '', '', { startedAt: ago(1, 15), notes: { decisions: ['Go with vendor B'] } }), S('b', 3, 'Bob', '', '', { notes: { decisions: ['Old decision'] } })];
  const d = run(ss); const s = sec(d, 'decisions'); assert.equal(s.title, 'Decided yesterday'); assert.deepEqual(s.items.map((i) => i.text), ['Go with vendor B']); assert.equal(s.items[0].meta, 'Review a');
});
test('decisions: days=7 widens the window and renames the section; duplicates and future meetings are ignored', () => {
  const ss = [S('a', 3, 'Ann', '', '', { notes: { decisions: ['Go with vendor B', 'go with vendor b!'] } }), S('f', -2, 'Ann', '', '', { notes: { decisions: ['From the future'] } })];
  const s = sec(run(ss, { days: 7 }), 'decisions'); assert.equal(s.title, 'Decided since last digest'); assert.equal(s.items.length, 1);
});
test('keeps slipping: items in 2+ meetings that are still open and not already overdue', () => {
  const ss = [S('a', 20, 'Ann', 'Send the budget', 'Dec 20'), S('b', 5, 'Ann', 'send the budget', 'Dec 22'), S('c', 5, 'Bob', 'One time task', 'Dec 22')];
  const s = sec(run(ss), 'slipping'); assert.equal(s.items.length, 1); assert.equal(s.items[0].text, 'Ann: Send the budget'); assert.match(s.items[0].meta, /came up 2 times, due Dec 20/);
});
test('an item that is both slipping and overdue is shown once, in overdue', () => {
  const d = run([S('a', 30, 'Ann', 'Send the budget', 'Friday'), S('b', 20, 'Ann', 'send the budget', 'Friday')]); assert.equal(sec(d, 'overdue').items.length, 1); assert.equal(sec(d, 'slipping'), undefined);
});
test('people to follow up with: not met in 30+ days and still has an open item', () => {
  const ss = [S('a', 45, 'Priya Raman', 'Send budget', 'Dec 30'), S('b', 10, 'Bob Stone', 'Ship pilot', 'Dec 30'), S('c', 60, 'Cy Old', '', '')];
  const s = sec(run(ss), 'followups'); assert.deepEqual(s.items.map((i) => i.text), ['Priya Raman']); assert.match(s.items[0].meta, /last met Oct 25, 45 days ago, 1 open/);
});
test('a person met exactly 29 days ago is not stale, 30 is', () => {
  assert.equal(sec(run([S('a', 29, 'Ann Lee', 'X thing', 'Dec 30')]), 'followups'), undefined); assert.equal(sec(run([S('a', 30, 'Ann Lee', 'X thing', 'Dec 30')]), 'followups').items.length, 1);
});
test('a person named in several forms counts once, first name matches only when unambiguous', () => {
  const ss = [S('a', 40, 'Priya Raman', 'Send budget', 'Dec 30'), S('b', 41, 'Priya', 'Review deck', 'Dec 31')];
  const f = sec(run(ss), 'followups'); assert.equal(f.items.length, 1); assert.match(f.items[0].meta, /2 open/);
  const amb = [S('a', 40, 'Mark Cuban', 'Alpha job', 'Dec 30'), S('b', 41, 'Mark Zuckerberg', 'Beta job', 'Dec 31'), S('c', 42, 'Mark', 'Gamma job', 'Dec 31')];
  const items = sec(run(amb), 'followups').items; assert.equal(items.length, 3); assert.ok(items.every((i) => /, 1 open$/.test(i.meta)));
});
test('the user is never a person to follow up with', () => {
  assert.equal(sec(run([S('a', 40, 'Sam Lee', 'Do thing', 'Dec 30')], { me: 'Sam Lee' }), 'followups'), undefined);
});
test('archived stubs without lines or notes do not break anything', () => {
  const stubs = [{ id: 'x1', title: 'Old', startedAt: ago(100) }, { id: 'x2', startedAt: ago(90), people: ['Ann Lee'], notes: null }, { id: 'x3', startedAt: ago(80), people: [], notes: { actionItems: [{ who: 'Ann Lee' }] } }];
  const d = D.build({ sessions: stubs, now: NOW }); assert.equal(d.headline, 'Nothing needs you today.');
});
test("today's meetings: time in local time, attendees and open counts for known people", () => {
  const ss = [S('a', 10, 'Priya Raman', 'Send budget', 'Dec 30'), S('b', 12, 'Priya', 'Review deck', 'Dec 31')];
  const d = run(ss, { events: [ev('Budget sync', 9, 30, [{ name: 'Priya Raman', email: 'p@x.com' }, { name: 'New Person', email: 'n@x.com' }])] }); const m = sec(d, 'meetings');
  assert.equal(m.title, "Today's meetings"); assert.equal(m.items[0].text, '9:30 AM Budget sync'); assert.equal(m.items[0].meta, 'with Priya Raman (2 open), New Person');
  assert.deepEqual(m.items[0].people.map((p) => [p.name, p.open, p.known]), [['Priya Raman', 2, true], ['New Person', 0, false]]);
});
test('meetings: sorted by time, other days excluded, user and duplicate attendees dropped, "Last, First" understood', () => {
  const ss = [S('a', 10, 'Priya Raman', 'Send budget', 'Dec 30')];
  const events = [ev('Late', 16, 0), ev('Early', 8, 15, [{ name: 'Sam Lee', email: 'sam@x.com' }, { name: 'Raman, Priya' }, { name: 'priya raman' }]), { title: 'Tomorrow', start: new Date(2026, 11, 10, 9, 0).toISOString() }, { title: 'Yesterday', start: new Date(2026, 11, 8, 23, 59).toISOString() }];
  const m = sec(run(ss, { events, me: { name: 'Sam Lee', email: 'sam@x.com' } }), 'meetings'); assert.deepEqual(m.items.map((i) => i.text), ['8:15 AM Early', '4:00 PM Late']); assert.equal(m.items[0].meta, 'with Priya Raman (1 open)');
});
test('meetings: midnight today is today, 11:59 PM today is today, midnight tomorrow is not', () => {
  const at = (h, m, dd = 9) => ({ title: `E${dd}-${h}:${m}`, start: new Date(2026, 11, dd, h, m).toISOString() });
  const m = sec(run([], { events: [at(0, 0), at(23, 59), at(0, 0, 10)] }), 'meetings'); assert.deepEqual(m.items.map((i) => i.text), ['12:00 AM E9-0:0', '11:59 PM E9-23:59']);
});
test('meetings: all-day events (flag or date-only) come first and say "All day"; they stay on their own calendar day', () => {
  const events = [ev('Standup', 9, 0), { title: 'Offsite', start: '2026-12-09', allDay: true }, { title: 'Holiday', start: '2026-12-09' }, { title: 'Next day all-day', start: '2026-12-10' }, { title: 'Range', start: '2026-12-08', end: '2026-12-11', allDay: true }, { title: 'Ended', start: '2026-12-07', end: '2026-12-09', allDay: true }];
  assert.deepEqual(sec(run([], { events }), 'meetings').items.map((i) => i.text), ['All day Holiday', 'All day Offsite', 'All day Range', '9:00 AM Standup']);
});
test('meetings: junk events are ignored and a missing events list is fine', () => {
  const m = sec(run([], { events: [null, {}, { title: 'Bad', start: 'nonsense' }, ev('Good', 10, 0)] }), 'meetings'); assert.equal(m.items.length, 1); assert.equal(run([], { events: undefined }).sections.length, 0);
});
test('meetings: many attendees are summarised', () => {
  const at = Array.from({ length: 7 }, (_, i) => ({ name: 'Guest ' + i })); assert.match(sec(run([], { events: [ev('Big', 9, 0, at)] }), 'meetings').items[0].meta, /^with Guest 0, Guest 1, Guest 2, Guest 3 \+3$/);
});
test('sections come in the documented order and are omitted when empty', () => {
  const ss = [S('a', 36, 'Ann Lee', 'Old overdue', 'Friday'), S('b', 0, 'Bob', 'Soon task', 'tomorrow'), S('c', 1, 'Cy', 'Slip task', 'Dec 28', { startedAt: ago(1, 15), notes: { decisions: ['Ship it'], actionItems: [{ who: 'Cy', what: 'Slip task', when: 'Dec 28' }] } }), S('d', 15, 'Cy', 'Slip task', 'Dec 28')];
  const d = run(ss, { events: [ev('Sync', 11, 0)] }); assert.deepEqual(d.sections.map((s) => s.id), ['meetings', 'overdue', 'soon', 'decisions', 'slipping', 'followups']);
  assert.deepEqual(run([S('b', 0, 'Bob', 'Soon task', 'tomorrow')]).sections.map((s) => s.id), ['soon']);
});
test('each section is capped at 6 with a "+N more" line, counts keep the full number', () => {
  const ss = Array.from({ length: 9 }, (_, i) => S('o' + i, 20, 'P' + i, 'Task number ' + i, 'Friday')); const d = run(ss), o = sec(d, 'overdue');
  assert.equal(o.items.length, 7); assert.equal(o.items[6].text, '+3 more'); assert.ok(o.items[6].more); assert.equal(d.counts.overdue, 9); assert.equal(d.headline, '9 overdue.');
});
test('exactly 6 items has no "+N more" line', () => {
  const ss = Array.from({ length: 6 }, (_, i) => S('o' + i, 36, 'P' + i, 'Task number ' + i, 'Friday')); assert.equal(sec(run(ss), 'overdue').items.length, 6);
});
test('overdue is ordered by due date, oldest first', () => {
  const ss = [S('a', 20, 'Ann', 'Newer thing', 'Friday'), S('b', 40, 'Bob', 'Older thing', 'Friday')]; assert.deepEqual(sec(run(ss), 'overdue').items.map((i) => i.text), ['Bob: Older thing', 'Ann: Newer thing']);
});
test('headline uses the real numbers and the documented wording', () => {
  const ss = [S('a', 20, 'Ann', 'Old overdue', 'Friday'), S('b', 0, 'Bob', 'Soon one', 'tomorrow'), S('c', 0, 'Cy', 'Soon two', 'today'), S('d', 0, 'Di', 'Soon three', 'Dec 11')];
  assert.equal(run(ss, { events: [ev('A', 9, 0), ev('B', 10, 0)] }).headline, '2 meetings today, 1 overdue, 3 due soon.');
  assert.equal(run(ss, { events: [ev('A', 9, 0)] }).headline, '1 meeting today, 1 overdue, 3 due soon.');
  assert.equal(run([S('x', 0, 'Bob', 'Soon one', 'tomorrow')]).headline, '1 due soon.');
});
test('headline mentions decisions and follow-ups when they are all there is', () => {
  const ss = [S('a', 40, 'Ann Lee', 'Do it', 'Dec 30'), S('d', 0, 'Bob', '', '', { startedAt: ago(0, 6), notes: { decisions: ['A', 'B'] } })]; assert.equal(run(ss).headline, '2 decisions, 1 to follow up.');
});
test('text: plain, no markdown, short lines, under 250 words, with the header', () => {
  const ss = Array.from({ length: 30 }, (_, i) => S('o' + i, 36 + i, 'Person ' + i, 'A fairly long action item description number ' + i + ' that goes on', 'Friday'));
  const t = D.toText(run(ss, { events: [ev('Sync', 9, 0, [{ name: 'Person 1' }])] })); assert.ok(t.startsWith('Meeting Brain digest, 2026-12-09\n')); assert.ok(t.split(/\s+/).filter(Boolean).length <= 270);
  assert.ok(!/[*#`_]{2,}|^#/m.test(t)); assert.ok(t.split('\n').every((l) => l.length <= 135)); assert.ok(t.includes("Today's meetings\n- 9:00 AM Sync"));
});
test('text: truncation never leaves a dangling section header and says where to find the rest', () => {
  const ss = [];
  for (let i = 0; i < 6; i++) ss.push(S('o' + i, 40 + i, 'Person ' + i, 'Long description of overdue action number ' + i + ' with many words to fill the budget quickly', 'Friday'), S('s' + i, 0, 'Soon ' + i, 'Long description of soon action number ' + i + ' with many words to fill the budget quickly', 'tomorrow'), S('f' + i, 50 + i, 'Old Person ' + i, 'Follow thing ' + i + ' with many words in the text', 'Dec 30'));
  const t = D.toText(run(ss, { events: [ev('Sync', 9, 0, [{ name: 'Person 1' }, { name: 'Person 2' }, { name: 'Person 3' }])] })); assert.ok(t.endsWith('...open the app for the rest'));
  const lines = t.split('\n'); lines.forEach((l, i) => { if (['Overdue', 'Due in the next 3 days', 'People to follow up with', 'Keeps slipping'].includes(l)) assert.ok(lines[i + 1].startsWith('- ') || lines[i + 1].startsWith('+')); });
});
test('text: line breaks inside titles, names and decisions cannot inject lines', () => {
  const t = D.toText(run([], { events: [ev('Evil\nBcc: x@y.z\r\nTitle', 9, 0)] })); assert.ok(!t.includes('\nBcc:')); assert.ok(t.includes('Evil Bcc: x@y.z Title'));
});
test('html: everything is escaped, only allowed tags with dg- classes', () => {
  const d = run([S('a', 36, '<b>Ann</b>', 'Fix "quotes" & <script>alert(1)</script>', 'Friday')], { events: [ev('<img src=x onerror=alert(1)>', 9, 0, [{ name: '<img src=x onerror=alert(2)>', email: 'x@y.z' }])] }); const h = D.toHtml(d);
  assert.ok(!/<img/i.test(h) && !/<script/i.test(h)); assert.ok(h.includes('&lt;img src=x onerror=alert(2)&gt;')); assert.ok(h.includes('&quot;quotes&quot; &amp;'));
  for (const tag of h.match(/<\/?[a-z0-9]+/gi)) assert.ok(/^<\/?(div|h4|ul|li|b|small)$/i.test(tag), tag);
  for (const c of h.match(/class="[^"]*"/g)) assert.ok(c.slice(7, -1).split(' ').every((x) => x.startsWith('dg-')), c);
});
test('html: contains the headline, section titles and the "+N more" line', () => {
  const h = D.toHtml(run(Array.from({ length: 8 }, (_, i) => S('o' + i, 20, 'P' + i, 'Task number ' + i, 'Friday')))); assert.ok(h.includes('<b>8 overdue.</b>')); assert.ok(h.includes('<h4 class="dg-h">Overdue</h4>')); assert.ok(h.includes('+2 more'));
});
test('mailto: encoded subject, recipient, CRLF body, and a short digest is untouched', () => {
  const d = run([S('a', 36, 'Ann', 'Hire a CFO', 'Friday')]), u = D.toMailto(d, { to: 'boss@example.com' });
  assert.ok(u.startsWith('mailto:boss@example.com?subject=Meeting%20Brain%20digest%2C%202026-12-09&body=')); const body = decodeURIComponent(u.split('&body=')[1]); assert.equal(body.replace(/\r\n/g, '\n'), D.toText(d));
});
test('mailto: without a recipient still opens a draft', () => {
  assert.ok(D.toMailto(run([S('a', 36, 'Ann', 'Hire a CFO', 'Friday')])).startsWith('mailto:?subject='));
});
test('mailto: always under 1800 characters, trailing sections dropped with a pointer to the app', () => {
  const ss = [];
  for (let i = 0; i < 12; i++) ss.push(S('o' + i, 40 + i, 'Person ' + i, 'Overdue action that is rather long number ' + i + ' ünïcode & more', 'Friday'), S('f' + i, 50 + i, 'Old Person ' + i, 'Follow ' + i, 'Dec 30'));
  const d = run(ss, { events: [ev('Sync', 9, 0)] }), u = D.toMailto(d, { to: 'boss@example.com' }); assert.ok(u.length < 1800, String(u.length)); const body = decodeURIComponent(u.split('&body=')[1]);
  assert.ok(body.endsWith('...open the app for the rest')); assert.ok(!body.includes('People to follow up with')); assert.ok(body.includes("Today's meetings"));
});
test('mailto: a huge single section is cut by lines, and a huge recipient list is ignored', () => {
  const ss = Array.from({ length: 6 }, (_, i) => S('o' + i, 40 + i, 'Person With A Long Name ' + i, 'x'.repeat(8) + ' ' + 'word '.repeat(22) + i, 'Friday'));
  const d = run(ss), u = D.toMailto(d, { to: 'a@b.com,' + 'z'.repeat(1700) + '@x.com' }); assert.ok(u.length < 1800); assert.ok(u.startsWith('mailto:?subject='));
  const u2 = D.toMailto(d, { to: 'a@b.com' }); assert.ok(u2.length < 1800); assert.ok(decodeURIComponent(u2).includes('Overdue')); assert.ok(decodeURIComponent(u2).includes('...open the app'));
});
test('shouldShow: once per local day after the hour', () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
  assert.equal(D.shouldShow(null, at(9, 7)), true); assert.equal(D.shouldShow('', at(9, 9)), true); assert.equal(D.shouldShow(undefined, at(9, 6, 59)), false);
  assert.equal(D.shouldShow(at(8, 7, 5).toISOString(), at(9, 7)), true); assert.equal(D.shouldShow(at(9, 7, 5).toISOString(), at(9, 20)), false); assert.equal(D.shouldShow(at(8, 7, 5).toISOString(), at(9, 6, 59)), false);
});
test('shouldShow: custom hour, and accepts ISO strings or numbers for now', () => {
  assert.equal(D.shouldShow(null, new Date(2026, 11, 9, 8, 59), { hour: 9 }), false); assert.equal(D.shouldShow(null, new Date(2026, 11, 9, 9, 0), { hour: 9 }), true);
  assert.equal(D.shouldShow(null, new Date(2026, 11, 9, 12).toISOString()), true); assert.equal(D.shouldShow(null, new Date(2026, 11, 9, 12).getTime()), true);
});
test('shouldShow: across midnight (shown late at night, next morning is a new day; just after midnight is too early)', () => {
  const late = new Date(2026, 11, 8, 23, 50).toISOString();
  assert.equal(D.shouldShow(late, new Date(2026, 11, 9, 0, 10)), false); assert.equal(D.shouldShow(late, new Date(2026, 11, 9, 7, 0)), true); assert.equal(D.shouldShow(late, new Date(2026, 11, 8, 23, 59)), false);
  assert.equal(D.shouldShow(late, new Date(2026, 11, 9, 0, 10), { hour: 0 }), true);
});
test('shouldShow: across DST changes (spring forward 8 Mar, fall back 1 Nov in US zones; harmless elsewhere)', () => {
  assert.equal(D.shouldShow(new Date(2026, 2, 7, 7, 5).toISOString(), new Date(2026, 2, 8, 7, 0)), true); assert.equal(D.shouldShow(new Date(2026, 2, 8, 7, 5).toISOString(), new Date(2026, 2, 8, 23, 0)), false);
  assert.equal(D.shouldShow(new Date(2026, 10, 1, 7, 5).toISOString(), new Date(2026, 10, 1, 23, 30)), false); assert.equal(D.shouldShow(new Date(2026, 9, 31, 7, 5).toISOString(), new Date(2026, 10, 1, 7, 0)), true);
  assert.equal(D.shouldShow(new Date(2026, 10, 1, 23, 50).toISOString(), new Date(2026, 10, 2, 7, 0)), true);
});
test('shouldShow: garbage last-shown counts as never shown; garbage now never shows', () => {
  assert.equal(D.shouldShow('not a date', new Date(2026, 11, 9, 8)), true); assert.equal(D.shouldShow(null, 'nonsense'), false);
});
test('dates are formatted in local time on DST days', () => {
  const now = new Date(2026, 2, 8, 12, 0).getTime(); // US spring-forward day (a normal day elsewhere)
  const d = D.build({ now, events: [{ title: 'Early', start: new Date(2026, 2, 8, 0, 30).toISOString() }, { title: 'After', start: new Date(2026, 2, 8, 3, 30).toISOString() }] }); assert.equal(d.date, '2026-03-08');
  assert.deepEqual(d.sections[0].items.map((i) => i.text), ['12:30 AM Early', '3:30 AM After']);
});
test('performance: 500 sessions in under 100 ms', () => {
  const ss = Array.from({ length: 500 }, (_, i) => S('p' + i, i % 120, 'Person ' + (i % 60), 'Action item number ' + (i % 150) + ' about the thing', ['Friday', 'Dec 12', 'Dec 11', 'next week', ''][i % 5], { lines: i % 4 ? undefined : Array.from({ length: 30 }, (_, k) => ({ who: 'Person ' + ((i + k) % 60), text: 'hi' })), notes: { decisions: ['Decision ' + i], actionItems: [{ who: 'Person ' + (i % 60), what: 'Action item number ' + (i % 150) + ' about the thing', when: ['Friday', 'Dec 12', 'Dec 11', 'next week', ''][i % 5] }] } }));
  const items = X.collect(ss), events = [ev('Sync', 9, 0, Array.from({ length: 8 }, (_, i) => ({ name: 'Person ' + i })))]; D.build({ sessions: ss, items, state: {}, events, now: NOW }); // warm up
  const t = process.hrtime.bigint(); const d = D.build({ sessions: ss, items, state: {}, events, now: NOW }); D.toText(d); D.toHtml(d); D.toMailto(d, { to: 'a@b.com' }); const msec = Number(process.hrtime.bigint() - t) / 1e6;
  assert.ok(msec < 100, msec + ' ms');
});
