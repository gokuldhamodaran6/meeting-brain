const test = require('node:test'); const assert = require('node:assert');
const { Assembler } = require('../src/renderer/assembler.js');
const { SpeakerBook } = require('../src/main/speakers.js');
function rig(opts = {}) {
  let t = 0, timers = []; const commits = [], partials = [];
  const a = new Assembler({ ...opts, now: () => t, setTimer: (f, ms) => { const id = { f, at: t + ms }; timers.push(id); return id; }, clearTimer: (id) => { timers = timers.filter((x) => x !== id); },
    onCommit: (c) => commits.push(c), onPartial: (o) => partials.push(o.text) });
  const advance = (ms) => { t += ms; for (const x of timers.filter((x) => x.at <= t)) { timers = timers.filter((y) => y !== x); x.f(); } };
  return { a, commits, partials, advance };
}
test('a mid-sentence pause does not split the thought', () => {
  const r = rig();
  r.a.add({ key: 'me', who: 'You', stream: 'mic', text: "Let's discuss a very commonly asked question." });
  r.advance(600); // a pause shorter than the hold window
  r.a.add({ key: 'me', who: 'You', stream: 'mic', text: 'how does success look like for stakeholders?' });
  r.advance(1000); assert.equal(r.commits.length, 0);
  r.advance(1500); assert.equal(r.commits.length, 1);
  assert.equal(r.commits[0].text, "Let's discuss a very commonly asked question how does success look like for stakeholders?");
});
test('speaker change commits the previous speaker immediately', () => {
  const r = rig();
  r.a.add({ key: 'them:0', who: 'Speaker 1', stream: 'sys', text: 'Can you walk us through the plan' });
  r.a.add({ key: 'them:1', who: 'Speaker 2', stream: 'sys', text: 'Sure, give me a second.' });
  assert.equal(r.commits.length, 1); assert.equal(r.commits[0].who, 'Speaker 1');
});
test('both sides can be open at once; long monologue is force-committed', () => {
  const r = rig({ maxMs: 5000 });
  r.a.add({ key: 'me', who: 'You', stream: 'mic', text: 'part one' });
  r.a.add({ key: 'them:0', who: 'Speaker 1', stream: 'sys', text: 'hello' });
  assert.equal(r.commits.length, 0);
  r.advance(6000); r.a.add({ key: 'me', who: 'You', stream: 'mic', text: 'part two' }); r.advance(1);
  assert.ok(r.commits.some((c) => c.who === 'You'));
});
test('speaker clustering separates two voices and reuses them', () => {
  const b = new SpeakerBook();
  const v = (a) => { const x = new Float32Array(512); x[a] = 1; x[a + 1] = 0.3; return x; };
  const noisy = (x) => Float32Array.from(x, (y) => y + (Math.random() - 0.5) * 0.04);
  for (let i = 0; i < 5; i++) { b.assign(noisy(v(3)), 3); b.assign(noisy(v(40)), 3); } // a new voice needs a few clips before it counts as a person
  assert.equal(b.count, 2); assert.notEqual(b.labels[0], b.labels[1]); assert.equal(b.labels[0], b.labels[2]); assert.equal(b.labels[1], b.labels[3]);
  assert.equal(b.assign(null, 0.5), b.labels[b.labels.length - 2]); // a short clip keeps the last speaker
});

test('default timers work when called as methods (browser-style setTimeout needs the right this)', async () => {
  const commits = []; const a = new Assembler({ holdMs: 20, sentenceHoldMs: 20, onCommit: (c) => commits.push(c) });
  a.add({ key: 'k', who: 'x', stream: 's', text: 'hello there', spk: 2 });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(commits.length, 1); assert.equal(commits[0].spk, 2);
});
