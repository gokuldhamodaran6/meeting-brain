const test = require('node:test'); const assert = require('node:assert'); const { Perf } = require('../src/main/perf');
test('report turns timings into plain numbers and says when data is missing', () => {
  const p = new Perf(); assert.ok(/no data yet/.test(p.report({ platform: 'darwin', arch: 'arm64', cores: 8, mem: 16, version: '2.19.0' })));
  for (let i = 1; i <= 20; i++) { p.rec('stt', 500 + i * 10); p.recRtf(0.7, 3); p.rec('embed', 300); p.rec('assign', 4); p.recLag(i % 5); } p.model = 'base'; p.bench = 640; p.partialsOk = true; p.drops.partial = 3;
  const r = p.report({ platform: 'darwin', arch: 'arm64', cores: 8, mem: 16, version: '2.19.0' }, { lag: { n: 5, avg: 2, p95: 6, max: 9 } });
  for (const x of ['darwin arm64', '8 cores', 'base', '640 ms', 'live partial text: on', 'Transcribing a phrase: avg 605ms', 'Window delay']) assert.ok(r.includes(x), x + '\n' + r);
});
test('rings stay bounded', () => { const p = new Perf(); for (let i = 0; i < 1000; i++) { p.rec('stt', i); p.recLag(i); p.recRtf(1, 2); } assert.ok(p.s.stt.length <= 120 && p.lag.length <= 240 && p.rtf.length <= 120); });
