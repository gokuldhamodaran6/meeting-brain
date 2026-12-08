const test = require('node:test'); const assert = require('node:assert');
const { parseSse, modelId, friendly } = require('../src/main/anthropic');
const { clean } = require('../src/main/telemetry');
const { validEmail } = require('../src/main/auth');
test('parseSse streams text deltas across chunk boundaries', () => {
  const ev = (o) => 'data: ' + JSON.stringify(o) + '\n\n';
  const a = ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } });
  const b = ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'lo' } }) + ev({ type: 'message_stop' });
  let r = parseSse('', a.slice(0, 20)); assert.deepStrictEqual(r.deltas, []);
  r = parseSse(r.buf, a.slice(20) + b); assert.deepStrictEqual(r.deltas, ['Hel', 'lo']); assert.ok(r.done);
});
test('parseSse surfaces errors', () => { assert.strictEqual(parseSse('', 'data: {"type":"error","error":{"message":"boom"}}\n\n').err, 'boom'); });
test('model names map to ids', () => { assert.strictEqual(modelId('haiku'), 'claude-haiku-5-5'); assert.strictEqual(modelId('claude-x'), 'claude-x'); assert.strictEqual(modelId(undefined), 'claude-sonnet-5-5'); });
test('friendly errors', () => { assert.match(friendly(401), /not accepted/); assert.match(friendly(429), /rate/); });
test('telemetry only passes allowed events and props, never content', () => {
  assert.strictEqual(clean('transcript', { text: 'secret' }), null);
  const e = clean('meeting_ended', { minutes: 42, text: 'secret', platform: 'darwin', long: 'x'.repeat(100) });
  assert.deepStrictEqual(e.props, { minutes: 42, platform: 'darwin' });
});
test('email validation', () => { assert.ok(validEmail('a@b.co')); assert.ok(!validEmail('a@b')); assert.ok(!validEmail('')); });
const { looksEnglish } = require('../src/main/lang');
test('looksEnglish tells English from other languages', () => {
  assert.ok(looksEnglish('What changed in the delivery date since last week?'));
  assert.ok(!looksEnglish('¿Qué cambió en la fecha de entrega desde la semana pasada?'));
  assert.ok(!looksEnglish('Können wir noch einmal über den Preis sprechen?'));
  assert.ok(!looksEnglish('हमें डिलीवरी की तारीख बदलनी होगी'));
  assert.ok(!looksEnglish('Nous devons déplacer la date de livraison à la semaine prochaine'));
  assert.ok(looksEnglish(''));
});
