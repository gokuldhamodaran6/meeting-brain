const test = require('node:test');
const assert = require('node:assert');
const { Segmenter } = require('../src/renderer/vad.js');
const mem = require('../src/main/memory');
const { looksLikeInterview } = require('../src/main/interview');
const { parseLine, extractJson, buildArgs } = require('../src/main/claude');
const { needsWeb } = require('../src/main/web');
const { htmlToText } = require('../src/main/ingest');

const tone = (n, amp) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(i * 0.3));
test('segmenter cuts a phrase at a pause and ignores silence', () => {
  const out = []; const s = new Segmenter({ onSegment: (a) => out.push(a) });
  for (let i = 0; i < 20; i++) s.feed(new Float32Array(1024).fill(0.0005));   // quiet room
  for (let i = 0; i < 25; i++) s.feed(tone(1024, 0.3));                        // ~1.6 s speech
  for (let i = 0; i < 12; i++) s.feed(new Float32Array(1024).fill(0.0005));   // pause
  assert.equal(out.length, 1);
  assert.ok(out[0].length > 1.5 * 16000 && out[0].length < 2.6 * 16000);
});
test('segmenter drops clicks shorter than min speech', () => {
  const out = []; const s = new Segmenter({ onSegment: (a) => out.push(a) });
  s.feed(tone(1024, 0.3)); for (let i = 0; i < 20; i++) s.feed(new Float32Array(1024));
  assert.equal(out.length, 0);
});
test('segmenter force-cuts long speech', () => {
  const out = []; const s = new Segmenter({ onSegment: (a) => out.push(a), maxMs: 3000 });
  for (let i = 0; i < 100; i++) s.feed(tone(1024, 0.3));
  assert.ok(out.length >= 1);
});
test('memory retrieves the right chunk', () => {
  const idx = mem.buildIndex([{ name: 'resume', text: 'Gokul built a Chrome extension and a job search agent using Supabase and Next.js.\n\nHe studied data analytics.' }, { name: 'recipe', text: 'Mix flour and eggs. Bake for twenty minutes.' }]);
  const r = mem.search(idx, 'which database did the job agent use', 2);
  assert.equal(r[0].src, 'resume');
  assert.deepEqual(mem.search(idx, 'zzzz qqqq'), []);
});
test('interview guard needs two signals', () => {
  assert.equal(looksLikeInterview(['Tell me about yourself please']), false);
  assert.equal(looksLikeInterview(['Tell me about yourself', 'Thanks for applying, this role is on the data team']), true);
  assert.equal(looksLikeInterview(['Can you walk me through the sprint plan?', 'The Q3 roadmap review']), false);
});
test('stream-json parsing', () => {
  assert.deepEqual(parseLine('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}}'), { delta: 'hi' });
  assert.deepEqual(parseLine('{"type":"result","is_error":false,"result":"done"}'), { final: 'done' });
  assert.ok(parseLine('{"type":"result","is_error":true,"result":"bad"}').error);
  assert.deepEqual(parseLine('garbage'), {});
  assert.deepEqual(extractJson('Sure: {"a":1} ok'), { a: 1 });
});
test('args: no tools by default, web tools when asked', () => {
  const a = buildArgs({ model: 'haiku', systemFile: '/x', tools: [] }); assert.ok(a.join(' ').includes('--tools '));
  const b = buildArgs({ model: 'sonnet', systemFile: '/x', tools: ['WebSearch'] }); assert.ok(b.includes('WebSearch'));
});
test('web need detection', () => { assert.ok(needsWeb('what will the weather be tomorrow?')); assert.ok(!needsWeb('what is SQL?')); });
test('html to text', () => assert.equal(htmlToText('<p>Hi &amp; bye</p><script>x()</script>'), 'Hi & bye'));

const { parseRecall, buildContext } = require('../src/main/recall');
test('recall parsing', () => {
  const now = Date.parse('2027-12-08T15:00:00');
  assert.equal(parseRecall('what happened in this meeting?', now).scope, 'current');
  assert.equal(parseRecall('what happened today', now).label, 'today');
  assert.equal(parseRecall('give me an overview of yesterday', now).label, 'yesterday');
  assert.equal(parseRecall('summarize this week', now).label, 'this week');
  assert.equal(parseRecall('what did we decide in the last meeting', now).scope, 'last');
  assert.equal(parseRecall('what is SQL?', now), null);
  assert.equal(parseRecall('what will the weather be today in Chicago?', now), null);
});
test('recall context for today includes live lines and saved meetings', () => {
  const now = Date.now();
  const r = parseRecall('what happened today');
  const ctx = buildContext(r, { currentLines: [{ who: 'Them', text: 'ship on Friday' }], currentId: 'x', digests: [], sessions: [
    { id: 'a', title: 'Standup', startedAt: (() => { const d = new Date(now); d.setHours(0, 0, 1, 0); return d.toISOString(); })(), // earlier today, whatever the clock says
      notes: { summary: 'Standup went fine', decisions: ['use Postgres'], actionItems: [{ who: 'Ana', what: 'send deck' }] }, lines: [] },
    { id: 'b', title: 'Old', startedAt: new Date(now - 9 * 86400e3).toISOString(), notes: { summary: 'OLD' }, lines: [] }] });
  assert.ok(ctx.includes('ship on Friday') && ctx.includes('use Postgres') && ctx.includes('Ana: send deck') && !ctx.includes('OLD'));
});

const P = require('../src/main/prompts');
test('reply drafter: first person, no invention, voice + style applied', () => {
  const s = P.answerSystem('English', 'confident', 'hey team, quick update from me');
  assert.ok(/first person/.test(s) && /Never invent/.test(s) && /"missing"/.test(s) && /"push"/.test(s));
  assert.ok(s.includes('quick update from me') && /confident and decisive/.test(s));
  assert.ok(!/Match this person/.test(P.answerSystem('English', 'natural', '')));
});

test('finds claude outside PATH (e.g. ~/.local/bin)', () => {
  const os = require('os'), path = require('path'), fs = require('fs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-')); fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  const bin = path.join(home, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude'); fs.writeFileSync(bin, '#!/bin/sh\n'); fs.chmodSync(bin, 0o755);
  const oldHome = process.env.HOME, oldPath = process.env.PATH, oldUp = process.env.USERPROFILE;
  process.env.HOME = home; process.env.USERPROFILE = home; process.env.PATH = '/nonexistent';
  delete require.cache[require.resolve('../src/main/claude')];
  const { findClaude } = require('../src/main/claude');
  try { assert.equal(findClaude(true), bin); } finally { process.env.HOME = oldHome; process.env.PATH = oldPath; process.env.USERPROFILE = oldUp; }
});

test('reply JSON parsing, with graceful fallback', () => {
  const brain = require('../src/main/brain');
  const r = brain.parseReply('Sure {"say":"I would start with the problem.","points":["a"],"push":"p","missing":["Add a project"],"vocab":[{"word":"rigour","meaning":"strict care"}]}');
  assert.equal(r.say, 'I would start with the problem.'); assert.equal(r.vocab[0].word, 'rigour'); assert.equal(r.missing[0], 'Add a project');
  assert.equal(brain.parseReply('plain text answer').say, 'plain text answer');
});
test('prompts: Indian professional tone, no-invention, no placeholders in say', () => {
  const s = P.answerSystem('English', 'natural', '', 'indian-professional', 'medium');
  assert.ok(/Indian English/.test(s) && /Never invent/.test(s) && /placeholders/.test(s) && /"vocab"/.test(s));
  assert.ok(P.analyzeSystem('English', ['stakeholder', 'Supabase']).includes('Supabase'));
});

test('replies are capped: no wall of text reaches the screen', () => {
  const brain = require('../src/main/brain');
  const long = JSON.stringify({ beats: ['One short answer here.', 'Then a reason that is a bit longer than the first one is.', 'x '.repeat(95).trim() + '.', 'Another beat that should be dropped.'] });
  const r = brain.parseReply(long, 'standard');
  assert.ok(r.say.split(/\s+/).length <= 100 && r.beats.length >= 1 && r.beats.length < 4);
  assert.deepEqual(brain.parseReply(JSON.stringify({ say: 'First. Second sentence here.' })).beats, ['First.', 'Second sentence here.']);
});
test('reply prompt forbids CV-speak and requires short spoken beats', () => {
  const s = P.answerSystem('English', 'natural', '', 'indian-professional', 'medium', 'brief');
  assert.ok(/35 to 50 words/.test(s) && /Never recite a CV/.test(s) && /"beats"/.test(s) && /Banned words and shapes: leverage/.test(s) && /latest updates/.test(s));
  assert.ok(/60 to 110|80 to 110/.test(P.answerSystem('English', 'natural', '', 'neutral', 'medium', 'detailed')));
});
test('a declared interview in the brief keeps live drafting off', () => {
  const brain = require('../src/main/brain');
  assert.equal(brain.briefDeclaresInterview({ description: 'Weekly performance review with my CEO' }), false);
  assert.equal(brain.briefDeclaresInterview({ description: 'Job interview with the hiring manager at Acme' }), true);
});
