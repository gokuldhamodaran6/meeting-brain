const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'), os = require('os'), path = require('path');
const store = require('../src/main/store'); store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'br-')));
const claude = require('../src/main/claude'); let lastPrompt = '';
claude.run = async (p) => { lastPrompt = p; return '{"subject":"Follow-up: pricing call","body":"Hi Dana,\\n\\nThanks for today. Next step: [check: date].\\n\\nGokul"}'; };
const email = require('../src/main/email'); const bridge = require('../src/main/bridge');
const EXT = 'chrome-extension://' + 'a'.repeat(32);
test('email prompt carries thread, draft and ask', async () => {
  const r = await email.draftEmail({ instruction: 'write a follow-up', thread: 'Dana: can you send pricing?', subject: 'Pricing', to: 'dana@x.com', draft: '' });
  assert.equal(r.subject, 'Follow-up: pricing call'); assert(r.body.includes('[check: date]'));
  assert(lastPrompt.includes('Dana: can you send pricing?') && lastPrompt.includes('write a follow-up') && lastPrompt.includes('dana@x.com'));
});
test('revision mentions the current draft', async () => { await email.draftEmail({ instruction: 'shorter', draft: 'Long text here' }); assert(lastPrompt.includes('CURRENT DRAFT') && lastPrompt.includes('Long text here')); });
test('nothing to write is refused', async () => { await assert.rejects(() => email.draftEmail({}), /what to write/); });
test('bridge: token, origin and drafting', async () => {
  bridge.start({ version: () => '9', aiReady: async () => true, draft: (x) => email.draftEmail(x) }, 'mbx_secret'); await new Promise((r) => setTimeout(r, 200));
  const u = 'http://127.0.0.1:' + bridge.PORT;
  assert.equal((await fetch(u + '/ping')).status, 200);
  assert.equal((await fetch(u + '/status')).status, 401);
  assert.equal((await fetch(u + '/status', { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await fetch(u + '/ping', { headers: { origin: 'https://evil.com' } })).status, 403);
  const ok = await fetch(u + '/draft', { method: 'POST', headers: { authorization: 'Bearer mbx_secret', origin: EXT, 'content-type': 'application/json' }, body: JSON.stringify({ instruction: 'follow up', thread: 'hello' }) });
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), EXT); assert((await ok.json()).body.includes('Hi Dana'));
  const bad = await fetch(u + '/draft', { method: 'POST', headers: { authorization: 'Bearer mbx_secret' }, body: '{}' }); assert.equal(bad.status, 400);
  bridge.stop();
});
test('follow-up email uses the meeting notes', async () => {
  store.saveSession({ id: 's1', title: 'Pricing call', startedAt: new Date().toISOString(), lines: [{ who: 'Dana', text: 'Please send pricing by Friday' }, { who: 'You', text: 'Will do' }], notes: { summary: 'Agreed to send pricing.', decisions: ['Team tier'], actionItems: [{ who: 'Gokul', what: 'Send pricing', when: 'Friday' }], openQuestions: [] } });
  const r = await email.followUp('s1'); assert(r.body.length > 10);
  assert(lastPrompt.includes('Agreed to send pricing.') && lastPrompt.includes('Send pricing') && lastPrompt.includes('Dana'));
});
