const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const loc = require('../src/main/location');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mbloc-'));
function seed(d) { fs.mkdirSync(path.join(d, 'sessions'), { recursive: true }); fs.writeFileSync(path.join(d, 'briefs.json'), '[{"id":"b1"}]'); fs.writeFileSync(path.join(d, 'sessions', 's1.json'), '{"id":"s1"}'); fs.writeFileSync(path.join(d, 'secret.bin'), 'KEY'); }
test('default is the app folder', () => { const u = tmp(); assert.equal(loc.resolve(u), u); });
test('moving copies data, never keys, and points at the new folder', () => {
  const u = tmp(), cloud = tmp(); seed(u);
  const r = loc.use(u, cloud);
  assert.equal(r.adopted, false); assert.equal(loc.resolve(u), r.dir);
  assert.equal(fs.readFileSync(path.join(r.dir, 'briefs.json'), 'utf8'), '[{"id":"b1"}]');
  assert(fs.existsSync(path.join(r.dir, 'sessions', 's1.json')));
  assert(!fs.existsSync(path.join(r.dir, 'secret.bin')));
  assert(fs.existsSync(path.join(u, 'briefs.json')), 'local copy kept as a backup');
});
test('existing data in the cloud folder is adopted, not overwritten', () => {
  const u = tmp(), cloud = tmp(); seed(u); const d = path.join(cloud, loc.FOLDER); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'briefs.json'), '[{"id":"other"}]');
  const r = loc.use(u, cloud); assert.equal(r.adopted, true); assert.equal(fs.readFileSync(path.join(d, 'briefs.json'), 'utf8'), '[{"id":"other"}]');
});
test('going back to this computer copies the latest data home', () => {
  const u = tmp(), cloud = tmp(); seed(u); const r = loc.use(u, cloud);
  fs.writeFileSync(path.join(r.dir, 'briefs.json'), '[{"id":"b2"}]');
  loc.useLocal(u); assert.equal(loc.resolve(u), u); assert.equal(fs.readFileSync(path.join(u, 'briefs.json'), 'utf8'), '[{"id":"b2"}]');
});
test('missing folder is refused', () => { assert.throws(() => loc.use(tmp(), '/nope/does/not/exist'), /does not exist/); });
test('a vanished cloud folder falls back to local', () => { const u = tmp(), cloud = tmp(); seed(u); const r = loc.use(u, cloud); fs.rmSync(r.dir, { recursive: true }); assert.equal(loc.resolve(u), u); });
