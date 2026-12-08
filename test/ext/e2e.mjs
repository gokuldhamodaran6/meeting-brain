// Loads the real extension in Chrome against a Gmail-like page and a fake Meeting Brain app.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'http'; import fs from 'fs'; import path from 'path'; import os from 'os';
const ext = path.resolve('extension'); const seen = [];
const srv = http.createServer((req, res) => {
  const h = { 'content-type': 'application/json', 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': 'authorization, content-type' };
  if (req.method === 'OPTIONS') { res.writeHead(204, h); return res.end(); }
  if (req.headers.authorization !== 'Bearer mbx_test') { res.writeHead(401, h); return res.end('{"error":"Not connected."}'); }
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    if (req.url === '/draft') { const p = JSON.parse(b || '{}'); seen.push(p); res.writeHead(200, h); res.end(JSON.stringify({ subject: 'Re: Pricing for Q1', body: p.draft ? 'Hi Dana,\n\nShort version: pricing attached.\n\nGokul' : 'Hi Dana,\n\nThanks for Monday. Pricing is [check: final number].\n\nGokul' })); }
    else { res.writeHead(200, h); res.end('{"ok":true,"ai":true}'); }
  });
}).listen(47821, '127.0.0.1');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
const ctx = await chromium.launchPersistentContext(dir, { executablePath: '/usr/bin/google-chrome', headless: false, args: ['--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
await sw.evaluate(() => chrome.storage.local.set({ code: 'mbx_test' }));
// serve the mock as mail.google.com
await ctx.route('https://mail.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync('test/ext/gmail-mock.html', 'utf8') }));
const page = await ctx.newPage(); await page.goto('https://mail.google.com/mail/u/0/#inbox/abc'); await page.waitForTimeout(1500);
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
await page.click('div[role=textbox]');
const pill = await page.evaluate(() => { const r = document.documentElement.lastElementChild; return !!r.shadowRoot && r.shadowRoot.getElementById('pill').style.display; });
ok(pill === 'inline-flex', 'Brain button appears when composing');
await page.evaluate(() => { const r = [...document.documentElement.children].find((e) => e.shadowRoot); const s = r.shadowRoot; s.getElementById('pill').click(); s.getElementById('ask').value = 'write a follow-up'; s.getElementById('go').click(); });
await page.waitForTimeout(1200);
const out = await page.evaluate(() => ({ body: document.querySelector('div[role=textbox]').innerText, sig: !!document.querySelector('.gmail_signature'), subj: document.querySelector('input[name=subjectbox]').value }));
ok(out.body.includes('Thanks for Monday') && out.body.includes('[check: final number]'), 'draft typed into the compose box');
ok(out.subj === 'Re: Pricing for Q1', 'subject filled');
ok(seen[0] && seen[0].thread.includes('pricing we discussed on Monday') && seen[0].to.includes('dana@acme.com') && seen[0].subject.includes('Pricing'), 'thread, recipient and subject were sent');
await page.evaluate(() => { const s = [...document.documentElement.children].find((e) => e.shadowRoot).shadowRoot; s.getElementById('ask').value = 'make it shorter'; s.getElementById('go').click(); });
await page.waitForTimeout(1200);
const out2 = await page.evaluate(() => document.querySelector('div[role=textbox]').innerText);
ok(out2.includes('Short version') && seen[1].draft.includes('Thanks for Monday'), 'revision sends the current draft and replaces it');
ok(!out2.includes('final number'), 'old text replaced');
await ctx.close(); srv.close();
