const test = require('node:test'); const assert = require('node:assert');
const u = require('../src/main/updater');
const app = (v, packaged = true) => ({ getVersion: () => v, isPackaged: packaged });
test('version compare', () => { assert(u.newer('2.4.0', '2.3.2')); assert(!u.newer('2.3.2', '2.3.2')); assert(!u.newer('2.3.1', '2.3.2')); assert(u.newer('v10.0.0', '9.9.9')); });
test('available when GitHub has a newer tag', async () => {
  const seen = []; u.init(app('2.3.2'), {}, (s) => seen.push(s.state), { fetch: async () => ({ tag_name: 'v2.4.0', body: 'x', html_url: 'u' }) });
  const s = await u.check(); assert.equal(s.state, 'available'); assert.equal(s.version, '2.4.0'); assert.equal(s.current, '2.3.2'); assert.deepEqual(seen, ['checking', 'available']);
});
test('current when same version', async () => { u.init(app('2.4.0'), {}, () => {}, { fetch: async () => ({ tag_name: 'v2.4.0' }) }); assert.equal((await u.check()).state, 'current'); });
test('network error is reported, not thrown', async () => { u.init(app('2.4.0'), {}, () => {}, { fetch: async () => { throw new Error('offline'); } }); const s = await u.check(); assert.equal(s.state, 'error'); });
test('dev build does not hit the network', async () => { u.init(app('2.4.0', false), {}, () => {}, { fetch: async () => { throw new Error('should not run'); } }); assert.equal((await u.check()).state, 'dev'); });
test('installer url per platform', () => { assert(u.installerUrl('darwin').endsWith('Meeting-Brain-mac-arm64.dmg')); assert(u.installerUrl('win32').endsWith('Meeting-Brain-windows-x64.exe')); });
test('install opens the right url', () => { let got; u.install({ openExternal: (x) => { got = x; } }, 'darwin'); assert(got.includes('releases/latest/download')); });
