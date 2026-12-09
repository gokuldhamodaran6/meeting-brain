// Boots the app, shows a transcript, clicks a name and checks the popup. Run: xvfb-run -a npx electron --no-sandbox test/define-ui.js
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs');
require('../src/main/main.js');
process.on('unhandledRejection', (e) => { console.log('FAIL', e && e.message); app.exit(1); });
app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  const w = BrowserWindow.getAllWindows()[0]; nativeTheme.themeSource = 'dark'; w.setSize(1100, 760); w.show();
  const js = (c) => w.webContents.executeJavaScript(c);
  await js(`document.getElementById('onboard').classList.add('hidden'); view('live');`);
  await js(`(async()=>{ lines=[
    {id:1,stream:'sys',spk:0,text:'Then Mark Zuckerberg called us about the headset.',fixed:'Then Mark Zuckerberg called us about the headset.',terms:[],analyzed:true,ts:Date.now(),t:new Date().toISOString()},
    {id:2,stream:'sys',spk:0,text:'I was spending time on emails, phone calls, clients.',fixed:'I was spending time on emails, phone calls, clients.',terms:[],analyzed:true,ts:Date.now(),t:new Date().toISOString()}]; seq=2; renderAll();
  })()`);
  const { ipcMain } = require('electron'); const calls = [];
  const stub = (ch, data) => { ipcMain.removeHandler(ch); ipcMain.handle(ch, async () => { calls.push(ch); return { ok: true, data }; }); };
  const mem = [{ sid: 's1', title: 'Platform review', at: '2026-11-02T10:00:00Z', who: 'Them', text: 'Mark Zuckerberg wants the headset numbers' }];
  stub('brain:defineLocal', { phrase: 'Mark Zuckerberg', word: 'Mark', from: 1, to: 2, mem, meetingsCount: 1 });
  stub('brain:define', { phrase: 'Mark Zuckerberg', word: 'Mark', from: 1, to: 2, kind: 'person', meaning: 'Co-founder and CEO of Meta, the company behind Facebook and Instagram.', inContext: 'The person who called about the headset.', who: 'CEO of Meta', memory: 'Came up on 2 Nov in Platform review.', parts: [{ text: 'Zuckerberg', meaning: 'surname' }], alternatives: [], mem, meetingsCount: 1, sure: true });
  w.webContents.on('console-message', (_e, _l, m) => console.log('console:', m));
  console.log(await js(`JSON.stringify({el: !!document.querySelector('#l1'), w: document.querySelectorAll('#l1 .w').length, html: (document.querySelector('#l1')||{}).innerHTML?.slice(0,300), nlines: lines.length})`));
  console.log('types', await js(`typeof defineAt + ' ' + typeof defCtx + ' ' + typeof defHtml`));
  console.log('err', await js(`(async()=>{ try { await defineAt(document.querySelector('#l1 .w[data-i="1"]'), {}); return 'ran'; } catch(e){ return 'ERR '+e.message+' '+e.stack.split('\\n')[1]; } })()`));
  await js(`document.querySelector('#l1 .w[data-i="1"]').click()`);
  await new Promise((r) => setTimeout(r, 600));
  const out = await js(`({pop: document.getElementById('pop').innerText, sel: [...document.querySelectorAll('#l1 .w.sel')].map(e=>e.textContent), calls: 0})`);
  out.calls = calls; console.log(JSON.stringify(out));
  const ok = out.sel.join(' ') === 'Mark Zuckerberg' && /CEO of Meta/.test(out.pop) && /Platform review/.test(out.pop);
  fs.writeFileSync('/tmp/define-ui.png', (await w.webContents.capturePage()).toPNG());
  console.log(ok ? 'OK define-ui' : 'FAIL define-ui'); app.exit(ok ? 0 : 1);
});
