// Boots the app, opens Memory with seeded commitments/people, screenshots. xvfb-run -a npx electron --no-sandbox test/exec-ui.js
const { app, BrowserWindow, nativeTheme, ipcMain } = require('electron'); const fs = require('fs');
require('../src/main/main.js');
process.on('unhandledRejection', (e) => { console.log('FAIL', e && e.message); app.exit(1); });
app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  const w = BrowserWindow.getAllWindows()[0]; nativeTheme.themeSource = 'dark'; w.setSize(1100, 1000); w.show();
  const js = (c) => w.webContents.executeJavaScript(c);
  const stub = (ch, data) => { ipcMain.removeHandler(ch); ipcMain.handle(ch, async () => ({ ok: true, data })); };
  const it = (id, who, what, due, o = {}) => ({ id, who, what, due, sid: 's1', title: 'Platform review', at: '2026-11-20T10:00:00Z', mentions: 1, ...o });
  stub('exec:open', [it('a', 'Priya Raman', 'Send the Zeta budget', '2026-12-04', { overdue: true, slipping: true, mentions: 3 }), it('b', 'You', 'Call the bank about the facility', '2026-12-11', { dueSoon: true }), it('c', 'Mark Cuban', 'Share the pilot results', null)]);
  stub('exec:people', [{ name: 'Priya Raman', meetings: ['s1', 's2', 's3'] }, { name: 'Mark Cuban', meetings: ['s1'] }]);
  stub('exec:weekly', { days: 7, meetings: 4, people: ['Priya Raman', 'Mark Cuban'], overdue: [it('a', 'Priya Raman', 'Send the Zeta budget', '2026-12-04', { overdue: true })], dueSoon: [it('b', 'You', 'Call the bank about the facility', '2026-12-11')], slipping: [it('a', 'Priya Raman', 'Send the Zeta budget', '2026-12-04', { mentions: 3 })], decisions: [{ text: 'Go with vendor B for the migration', title: 'Platform review', at: '2026-12-02T10:00:00Z' }] });
  stub('exec:person', { name: 'Priya Raman', meetings: 3, first: '2026-10-01T10:00:00Z', last: '2026-12-02T10:00:00Z', open: [it('a', 'Priya Raman', 'Send the Zeta budget', '2026-12-04', { overdue: true })], decisions: [{ text: 'Go with vendor B', title: 'Platform review' }], recent: [{ id: 's1', title: 'Platform review', at: '2026-12-02T10:00:00Z', summary: 'Agreed vendor B; budget due Friday.' }] });
  await js(`document.getElementById('onboard').classList.add('hidden'); view('memory');`);
  await new Promise((r) => setTimeout(r, 800));
  await js(`document.querySelector('[data-person]').click()`); await new Promise((r) => setTimeout(r, 500));
  const out = await js(`({week: document.getElementById('weekBody').innerText, open: document.querySelectorAll('#openBody .oi').length, od: document.querySelectorAll('#openBody .oi.od').length, person: document.getElementById('personBody').innerText})`);
  console.log(JSON.stringify(out).slice(0, 700));
  fs.writeFileSync('/tmp/exec-ui.png', (await w.webContents.capturePage()).toPNG());
  const ok = out.open === 3 && out.od === 1 && /Priya Raman/.test(out.person) && /overdue/.test(out.week); console.log(ok ? 'OK exec-ui' : 'FAIL exec-ui'); app.exit(ok ? 0 : 1);
});
