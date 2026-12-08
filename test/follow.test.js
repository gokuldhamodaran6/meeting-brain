const test = require('node:test'); const assert = require('node:assert');
const { ScriptFollower } = require('../src/renderer/follow.js'); const { Assembler } = require('../src/renderer/assembler.js');
const SCRIPT = "Good morning everyone. Today I want to walk you through our quarterly results. Revenue grew by twelve percent, driven mostly by the enterprise segment. Our retention improved, and churn fell to a record low. Let me start with the numbers.";
test('follows the reader through the script, tolerating misheard words', () => {
  const f = new ScriptFollower(SCRIPT);
  f.feed('good morning everyone'); assert.equal(f.words[f.ptr].n, 'today');
  f.feed('today I want to walk you through our quarterly result'); assert.equal(f.words[f.ptr].n, 'revenue');   // "result" vs "results"
  f.feed('revenue grew by twelve percent driven mostly by the enterprise segment'); assert.equal(f.words[f.ptr].n, 'our');
});
test('survives ad-libs and never jumps backwards', () => {
  const f = new ScriptFollower(SCRIPT); f.feed('good morning everyone today I want to walk you through');
  const p = f.ptr; f.feed('uh let me just say something unrelated about lunch'); assert.equal(f.ptr, p);
  f.feed('good morning everyone'); assert.ok(f.ptr >= p);
  f.feed('retention improved and churn fell to a record low'); assert.ok(f.words[f.ptr].n === 'let' || f.ptr > p);
});
test('skipping a few words still lands in the right place', () => {
  const f = new ScriptFollower(SCRIPT); f.feed('good morning everyone');
  f.feed('our retention improved and churn fell to a record low'); assert.equal(f.words[f.ptr].n, 'let');
});
test('repeated sentences from the speech model are collapsed', () => {
  assert.equal(Assembler.dedupe('Tell me about yourself. Tell me about yourself.'), 'Tell me about yourself.');
  assert.equal(Assembler.dedupe('So how does success look. How does success look? We should ask why.'), 'So how does success look? We should ask why.');
  assert.equal(Assembler.dedupe('Can you walk me through it Can you walk me through it'), 'Can you walk me through it');
});
