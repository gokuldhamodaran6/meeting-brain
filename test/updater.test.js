const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const crypto = require('crypto');
const u = require('../src/main/updater');
const app = (v, packaged = true) => ({ getVersion: () => v, isPackaged: packaged, getPath: () => '/Applications/Meeting Brain.app/Contents/MacOS/Meeting Brain', quit() {} });
const asset = (name) => ({ name, size: 5, browser_download_url: 'https://x/' + name });
const rel = (tag, names) => ({ tag_name: tag, body: 'notes', assets: names.map(asset) });
const full = ['Meeting-Brain-mac-arm64.dmg', 'latest-mac.yml', 'Meeting-Brain-windows-x64.exe', 'latest.yml'];

test('version compare', () => { assert(u.newer('2.4.0', '2.3.2')); assert(!u.newer('2.3.2', '2.3.2')); assert(!u.newer('2.3.1', '2.3.2')); assert(u.newer('v10.0.0', '9.9.9')); });
test('available only when the installer is attached', async () => {
  u.init(app('2.3.2'), {}, () => {}, { io: { release: async () => rel('v2.4.0', full) } });
  const s = await u.check('darwin'); assert.equal(s.state, 'available'); assert.equal(s.version, '2.4.0'); assert.equal(s.file, 'Meeting-Brain-mac-arm64.dmg');
});
test('a release still uploading is not offered (this caused the 404)', async () => {
  u.init(app('2.3.2'), {}, () => {}, { io: { release: async () => rel('v2.4.0', []) } });
  const s = await u.check('darwin'); assert.equal(s.state, 'current'); assert(/few minutes/.test(s.note));
});
test('windows picks the exe', async () => { u.init(app('2.3.2'), {}, () => {}, { io: { release: async () => rel('v2.4.0', full) } }); assert.equal((await u.check('win32')).file, 'Meeting-Brain-windows-x64.exe'); });
test('current, error, dev', async () => {
  u.init(app('2.4.0'), {}, () => {}, { io: { release: async () => rel('v2.4.0', full) } }); assert.equal((await u.check()).state, 'current');
  u.init(app('2.4.0'), {}, () => {}, { io: { release: async () => { throw new Error('offline'); } } }); assert.equal((await u.check()).state, 'error');
  u.init(app('2.4.0', false), {}, () => {}, { io: { release: async () => { throw new Error('no'); } } }); assert.equal((await u.check()).state, 'dev');
});
test('checksum parsing', () => {
  const y = 'version: 2.7.0\nfiles:\n  - url: Meeting-Brain-mac-arm64.dmg\n    sha512: AAA==\n    size: 1\npath: Meeting-Brain-mac-arm64.dmg\nsha512: AAA==\n';
  assert.equal(u.expectedHash(y, 'Meeting-Brain-mac-arm64.dmg'), 'AAA=='); assert.equal(u.expectedHash(y, 'other.exe'), null);
});
async function runInstall(hash, plat = 'darwin') {
  const calls = []; const bytes = Buffer.from('installer-bytes'); const sha = crypto.createHash('sha512').update(bytes).digest('base64');
  const states = []; const a = app('2.3.2');
  u.init(a, {}, (s) => states.push(s.state), { io: {
    release: async () => rel('v2.4.0', full),
    text: async () => `files:\n  - url: ${plat === 'darwin' ? 'Meeting-Brain-mac-arm64.dmg' : 'Meeting-Brain-windows-x64.exe'}\n    sha512: ${hash || sha}\n`,
    download: async (url, dest, prog) => { fs.writeFileSync(dest, bytes); prog(0.5); prog(1); return { sha512: sha, bytes: bytes.length }; } } });
  await u.check(plat);
  const spawn = (cmd, args, o) => { calls.push({ cmd, args, o }); return { unref() {} }; };
  const s = await u.install({ app: a, plat, spawn }); return { s, calls, states, a };
}
test('install verifies, runs the mac script, and quits', { skip: process.platform === 'win32' }, async () => {
  const { s, calls, states } = await runInstall(null, 'darwin');
  assert.equal(s.state, 'restarting'); assert.deepEqual(states.filter((x, i) => states.indexOf(x) === i), ['checking', 'available', 'downloading', 'verifying', 'installing', 'restarting']);
  assert.equal(calls[0].cmd, '/bin/bash'); const script = fs.readFileSync(calls[0].args[0], 'utf8');
  assert(script.includes('hdiutil attach') && script.includes("'/Applications/Meeting Brain.app'") && script.includes('xattr -cr') && script.includes('open "$APP"'));
});
test('install runs the windows installer silently', async () => { const { s, calls } = await runInstall(null, 'win32'); assert.equal(s.state, 'restarting'); assert(calls[0].cmd.endsWith('Meeting-Brain-windows-x64.exe')); assert.deepEqual(calls[0].args, ['/S', '--force-run']); });
test('a tampered download is refused', async () => { const { s, calls } = await runInstall('WRONGHASH==', 'darwin'); assert.equal(s.state, 'error'); assert(/checksum/.test(s.note)); assert.equal(calls.length, 0); assert.equal(s.manual, true); });
test('mac script quotes odd paths safely', () => { const sc = u.macScript("/tmp/a b/it's.dmg", "/Apps/My App.app", 123); assert(sc.includes("'/tmp/a b/it'\\''s.dmg'")); assert(sc.includes('PID=123')); });
