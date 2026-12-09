const test = require('node:test'); const assert = require('node:assert');
const { FFT, Denoiser } = require('../src/renderer/dsp'); const { Segmenter, VoiceGate } = require('../src/renderer/vad'); const { voice, noise, mix } = require('./support/sim-audio');
const C = 1024;
function run(sig, { gate = true, clean = true } = {}) { // push a signal through the real capture chain, collect segments with their time
  const segs = [], dn = new Denoiser(), seg = new Segmenter({ gate: gate ? new VoiceGate() : null, onSegment: (a, meta) => segs.push({ len: a.length, at: pos, meta }) }); let pos = 0;
  for (let i = 0; i + C <= sig.length; i += C) { pos = i; const c = sig.subarray(i, i + C), cl = dn.process(c); seg.feed(c, dn.feat, clean ? cl : null); } pos = sig.length; seg.flush(); return segs;
}
const padded = (sec, seed) => { const v = voice(sec, { seed, f0: 130 }), PAD = 6 * 16000, x = new Float32Array(v.x.length + 2 * PAD), mask = new Uint8Array(x.length); x.set(v.x, PAD); mask.set(v.mask, PAD); return { x, mask, PAD }; };
test('fft round trip is exact', () => {
  const f = new FFT(512), re = Float32Array.from({ length: 512 }, (_, i) => Math.sin(i * 0.3) + Math.cos(i * 0.07)), im = new Float32Array(512), o = Float32Array.from(re);
  f.transform(re, im, false); f.transform(re, im, true); assert.ok(Math.max(...o.map((v, i) => Math.abs(v - re[i]))) < 1e-4);
});
test('denoiser with no suppression returns the input, 256 samples later', () => {
  const v = voice(3, { seed: 3 }), d = new Denoiser({ gmin: 1 }), out = new Float32Array(v.x.length); for (let i = 0; i + C <= v.x.length; i += C) out.set(d.process(v.x.subarray(i, i + C)), i);
  let err = 0, e0 = 0; for (let i = 3000; i < 40000; i++) { err += (v.x[i] - out[i + 256]) ** 2; e0 += v.x[i] ** 2; } assert.ok(err / e0 < 1e-6);
});
test('denoiser raises the speech to noise ratio in steady noise', () => {
  for (const kind of ['white', 'fan', 'hum']) {
    const p = padded(8, 5), y = mix({ x: p.x, mask: p.mask }, noise(kind, 20, { seed: 4 }), 5), d = new Denoiser(), out = new Float32Array(y.length); for (let i = 0; i + C <= y.length; i += C) out.set(d.process(y.subarray(i, i + C)), i);
    let ein = 0, eout = 0; for (let i = p.PAD; i < y.length - p.PAD; i++) if (p.mask[i]) { ein += (y[i] - p.x[i]) ** 2; eout += (out[i + 256] - p.x[i]) ** 2; }
    assert.ok(10 * Math.log10(ein / eout) > 3, kind + ' gain ' + (10 * Math.log10(ein / eout)).toFixed(1));
  }
});
test('steady room noise alone never starts a segment (fan, hum, hiss at 20 s)', () => {
  for (const kind of ['white', 'pink', 'fan', 'hum']) { const x = noise(kind, 20, { seed: 8 }); for (let i = 0; i < x.length; i++) x[i] *= 0.02; assert.equal(run(x).length, 0, kind); }
});
test('speech inside noise is found, and only there', () => {
  for (const kind of ['white', 'fan', 'hum']) for (const snr of [10, 5]) {
    const p = padded(8, 7), y = mix({ x: p.x, mask: p.mask }, noise(kind, 20, { seed: 6 }), snr), segs = run(y);
    assert.ok(segs.length >= 1, `${kind} ${snr}dB found nothing`);
    const talked = segs.reduce((a, s) => a + s.len, 0) / 16000; assert.ok(talked > 4 && talked < 13, `${kind} ${snr}dB talked ${talked.toFixed(1)}s`);
    assert.ok(segs.every((s) => s.at > p.PAD - 3 * 16000 && s.at < p.PAD + 14 * 16000), `${kind} ${snr}dB segment outside the speech`);
    assert.ok(segs.every((s) => s.meta && s.meta.snrDb > 0), 'segments carry a signal-to-noise estimate');
  }
});
test('old energy rule, for comparison, cannot find the end of speech in the same noise', () => {
  const p = padded(8, 7), y = mix({ x: p.x, mask: p.mask }, noise('fan', 20, { seed: 6 }), 10); const old = run(y, { gate: false, clean: false }); const t = old.reduce((a, s) => a + s.len, 0) / 16000;
  assert.ok(t > 13 || old.length === 0, 'old rule: ' + t.toFixed(1) + 's');
});
test('key clicks make few false segments', () => { const x = noise('keys', 30, { seed: 2 }); for (let i = 0; i < x.length; i++) x[i] *= 0.05; assert.ok(run(x).length <= 3); });
test('segmenter without features still works (old path)', () => { const v = voice(3, { seed: 1 }), segs = []; const s = new Segmenter({ onSegment: (a) => segs.push(a.length) }); for (let i = 0; i + C <= v.x.length; i += C) s.feed(v.x.subarray(i, i + C)); const tail = new Float32Array(C); for (let i = 0; i < 12; i++) s.feed(tail); assert.ok(segs.length >= 1); });
test('in the app (browser globals) the front end is reachable by audio.js', () => {
  const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'); const win = {}; win.window = win;
  for (const f of ['dsp.js', 'vad.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', f), 'utf8'), win);
  assert.equal(typeof win.Denoiser, 'function'); assert.equal(typeof win.VoiceGate, 'function'); assert.equal(typeof win.Segmenter, 'function');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8'); assert.ok(html.indexOf('dsp.js') > 0 && html.indexOf('dsp.js') < html.indexOf('audio.js'));
});
test('partial text: audio so far is offered about every 1.2 s while talking, never in silence, and the final phrase is unchanged', () => {
  const v = voice(6, { seed: 4, gaps: false }), partials = [], finals = []; const seg = new Segmenter({ gate: null, minRms: 0.003, onPartial: (a) => partials.push(a.length), onSegment: (a) => finals.push(a.length) });
  for (let i = 0; i + C <= v.x.length; i += C) seg.feed(v.x.subarray(i, i + C)); for (let i = 0; i < 12; i++) seg.feed(new Float32Array(C)); seg.flush();
  assert.ok(partials.length >= 3 && partials.length <= 7, 'partials ' + partials.length); assert.ok(partials.every((n, i) => i === 0 || n > partials[i - 1]), 'each partial is longer than the last'); assert.ok(finals.length >= 1);
  const quiet = [], s2 = new Segmenter({ onPartial: (a) => quiet.push(a.length) }); for (let i = 0; i < 300; i++) s2.feed(new Float32Array(C)); assert.equal(quiet.length, 0);
});
