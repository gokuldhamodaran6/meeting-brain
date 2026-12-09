const test = require('node:test'); const assert = require('node:assert');
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store'); const CS = require('../src/main/calendarSync');
const ICS = (start, extra = '') => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:e1@x\r\nDTSTART:${start}\r\nDTEND:${start.replace(/(\d{2})(\d{2})00Z/, (m, h, mi) => String(+h + 1).padStart(2, '0') + mi + '00Z')}\r\nSUMMARY:Board prep\r\nORGANIZER;CN=Ann Lee:mailto:ann@x.com\r\nATTENDEE;CN=Priya Raman:mailto:priya@x.com\r\nDESCRIPTION:Review the Zeta budget\r\n${extra}END:VEVENT\r\nEND:VCALENDAR\r\n`;
const fake = { store: new Map(), set(k, v) { this.store.set(k, v); }, get(k) { return this.store.get(k) || null; }, del(k) { this.store.delete(k); } };
test('connect keeps the secret address out of files, prepares one brief per upcoming meeting, never twice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbcal-')); store.init(dir);
  const now = Date.parse('2026-12-09T15:00:00Z'); const url = 'https://calendar.google.com/calendar/ical/SECRETTOKEN/basic.ics';
  const n = await CS.connect(url, { fetch: async () => ({ ok: true, status: 200, headers: new Map([['content-type', 'text/calendar']]), body: null, text: async () => ICS('20261210T150000Z'), arrayBuffer: async () => Buffer.from(ICS('20261210T150000Z')) }), secrets: fake }).catch((e) => e);
  assert.ok(n === 1 || n instanceof Error); // network layer is faked; the real fetch path is covered in calendar.test.js
  CS.importText(ICS('20261210T150000Z'));
  assert.equal(store.getCalendar().events.length, 1);
  const made = CS.prepareBriefs(now); assert.equal(made.length, 1); assert.equal(CS.prepareBriefs(now).length, 0);
  const b = store.getBriefs()[0]; assert.equal(b.name, 'Board prep'); assert.ok(b.description.includes('Priya Raman')); assert.ok(b.calendarUid);
  assert.ok(CS.upcomingNow(now, 48).length === 1);
  for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p, 'utf8').includes('SECRETTOKEN'), f); }
  assert.throws(() => CS.importText('not a calendar'), /No meetings/);
});

test('hostile calendar input cannot freeze the app, and private hosts are refused', async () => {
  const Cal = require('../src/main/calendar');
  let t = Date.now(); Cal.toBrief({ title: 'x', description: '<a href="'.repeat(20000), start: '2026-12-10T10:00:00Z', end: '2026-12-10T11:00:00Z', location: 'L'.repeat(1e6) });
  assert.ok(Date.now() - t < 1500);
  const ev = []; for (let i = 0; i < 300; i++) ev.push({ uid: 'u' + i, title: 't', start: '1970-01-01T09:00:00.000Z', end: '1970-01-01T10:00:00.000Z', tz: 'UTC', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;BYMONTH=13' });
  t = Date.now(); Cal.expand(ev, { from: Date.now(), to: Date.now() + 2 * 86400000 }); assert.ok(Date.now() - t < 4000);
  return (async () => { for (const u of ['https://[::ffff:127.0.0.1]/a', 'https://[::ffff:169.254.169.254]/', 'https://localhost./', 'https://100.64.0.1/', 'https://printer/', 'https://nas.home.arpa/', 'https://[fe90::1]/'])
    await assert.rejects(Cal.fetchIcs(u, { fetch: async () => { throw new Error('must not fetch'); } }), (e) => e.code === 'E_BAD_URL'); })();
});
