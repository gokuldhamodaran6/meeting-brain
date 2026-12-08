// Boots the real app, opens Account, picks "Another AI", points it at a local fake server, saves, and screenshots.
// Run: xvfb-run -a npx electron --no-sandbox test/provider-smoke.js
const { app, BrowserWindow } = require('electron');
const http = require('http'); const fs = require('fs');
// Headless Linux has no keychain, so stand in a fake one. Real Mac/Windows use Keychain/DPAPI.
const { safeStorage } = require('electron'); safeStorage.isEncryptionAvailable = () => true; safeStorage.encryptString = (x) => Buffer.from(x); safeStorage.decryptString = (b) => b.toString();
require('../src/main/main.js');
app.whenReady().then(async () => {
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { if (req.headers.authorization !== 'Bearer sk-good') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"bad"}}'); } res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n'); res.end(); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/v1`;
  await new Promise((r) => setTimeout(r, 3500));
  const w = BrowserWindow.getAllWindows()[0]; w.setSize(1100, 900); w.show(); const js = (c) => w.webContents.executeJavaScript(c); const sleep = (t) => new Promise((r) => setTimeout(r, t));
  await js(`document.getElementById('onboard').classList.add('hidden'); document.getElementById('openAcct').click();`); await sleep(1200);
  const pick = async () => { await js(`(()=>{const m=document.getElementById('acMode');m.value='openai';m.dispatchEvent(new Event('change'));})()`); await sleep(300); };
  await pick();
  const fill = (k) => js(`(()=>{const s=(i,v)=>{document.getElementById(i).value=v};s('oaUrl','${base}');s('oaModel','demo-model');s('oaFast','');s('oaKey','${k}');document.getElementById('oaSave').click();})()`);
  await fill('sk-bad'); await sleep(1500); const bad = await js(`document.getElementById('acMsg').textContent`);
  const stillCli = await js(`document.getElementById('acMode').value`);
  await fill('sk-good'); await sleep(2000);
  const good = await js(`document.getElementById('acMsg').textContent`); const lbl = await js(`document.getElementById('acClaude').textContent`);
  fs.writeFileSync('/tmp/shot-provider.png', (await w.webContents.capturePage()).toPNG());
  console.log(JSON.stringify({ bad, good, lbl, stillCli }));
  const okAll = /not accepted/.test(bad) && /Connected/.test(good) && /demo-model/.test(lbl);
  console.log(okAll ? 'PASS' : 'FAIL'); app.exit(okAll ? 0 : 1);
});
