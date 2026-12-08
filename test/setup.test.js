const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const skip = process.platform === 'win32' ? 'uses a bash fake binary' : false;
test('one-click Claude connect: signs in through the browser step and reports progress', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsetup-')); const flag = path.join(dir, 'in');
  const bin = path.join(dir, 'claude');
  fs.writeFileSync(bin, `#!/bin/bash\nif [ "$1" = auth ] && [ "$2" = status ]; then [ -f "${flag}" ]; exit $?; fi\nif [ "$1" = auth ] && [ "$2" = login ]; then echo "Open https://claude.ai/oauth/authorize?x=1 to sign in"; touch "${flag}"; exit 0; fi\nexit 1\n`, { mode: 0o755 });
  process.env.CLAUDE_PATH = bin;
  const providers = require('../src/main/providers'); let saved = null; providers.save = (v) => { saved = v; };
  const setup = require('../src/main/setup'); const ev = [];
  await setup.connectClaude((e) => ev.push(e));
  assert.deepEqual(saved, { mode: 'cli' });
  assert.ok(ev.some((e) => e.step === 'login'));
  assert.ok(ev.some((e) => e.url && setup.AUTH_HOSTS.test(e.url)));
});
test('sign-in links are limited to known sign-in sites', () => {
  const { AUTH_HOSTS } = require('../src/main/setup');
  assert.ok(AUTH_HOSTS.test('https://claude.ai/oauth/x')); assert.ok(AUTH_HOSTS.test('https://auth.openai.com/a'));
  assert.ok(!AUTH_HOSTS.test('https://evil.com/?https://claude.ai')); assert.ok(!AUTH_HOSTS.test('http://claude.ai/x'));
});
