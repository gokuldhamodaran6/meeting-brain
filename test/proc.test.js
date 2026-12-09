const test = require('node:test'); const assert = require('node:assert'); const EventEmitter = require('node:events'); const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Proc } = require('../src/main/proc');
function fakeFork() { const made = []; const f = () => { const c = new EventEmitter(); c.stderr = new EventEmitter(); c.sent = []; c.postMessage = (m) => c.sent.push(m); c.kill = () => c.emit('exit', 0); made.push(c); return c; }; f.made = made; return f; }
const mk = (o = {}) => { const fork = fakeFork(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-')), log = { down: [], msgs: [] }; const p = new Proc({ name: 'voice-engine', file: 'x.js', logDir: dir, fork, onMessage: (m) => log.msgs.push(m), onDown: (d) => log.down.push(d), ...o }); return { p, fork, dir, log }; };
test('starts on first use and passes messages both ways', () => { const { p, fork, log } = mk(); assert.ok(p.post({ a: 1 })); assert.equal(fork.made.length, 1); fork.made[0].emit('message', { ok: 1 }); assert.deepEqual(log.msgs, [{ ok: 1 }]); assert.deepEqual(fork.made[0].sent, [{ a: 1 }]); });
test('a crash is logged with its reason and the engine restarts on next use', () => {
  const { p, fork, dir, log } = mk(); p.post({}); fork.made[0].stderr.emit('data', 'Segmentation fault in onnxruntime'); fork.made[0].emit('exit', 139);
  assert.equal(log.down[0].code, 139); assert.equal(p.alive, false); assert.ok(/voice-engine \| exit code 139; Segmentation fault/.test(fs.readFileSync(path.join(dir, 'crash.log'), 'utf8')));
  assert.ok(p.post({})); assert.equal(fork.made.length, 2);
});
test('three crashes in ten minutes switch it off, and the app carries on without it', () => {
  const { p, fork, log } = mk(); for (let i = 0; i < 3; i++) { assert.ok(p.post({}) || i === 3); fork.made[i].emit('exit', 1); }
  assert.equal(log.down[2].off, true); assert.equal(p.post({}), false); assert.equal(fork.made.length, 3);
});
test('a normal shutdown is not a crash', () => { const { p, fork, log } = mk(); p.post({}); fork.made[0].emit('exit', 0); assert.equal(log.down[0].crashes, 0); assert.equal(p.off, false); });
test('old crashes are forgiven after the window', () => { const { p, fork } = mk({ windowMs: 50 }); p.post({}); fork.made[0].emit('exit', 1); p.crashes = p.crashes.map((t) => t - 1000); p.post({}); fork.made[1].emit('exit', 1); p.post({}); fork.made[2].emit('exit', 1); assert.equal(p.off, false); });
test('a failing spawn or post never throws into the app', () => { const p = new Proc({ name: 'x', file: 'x', fork: () => { const c = new EventEmitter(); c.postMessage = () => { throw new Error('channel closed'); }; return c; }, onMessage() {} }); assert.equal(p.post({}), false); });
