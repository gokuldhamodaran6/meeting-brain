const test = require('node:test'); const assert = require('node:assert');
const C = require('../src/main/consistency');
const one = (t) => C.extractFacts(t);
const f1 = (t) => { const fs = one(t).filter((f) => f.subject || f.kind !== 'date'); assert.equal(fs.length, 1, `${t} -> ${JSON.stringify(fs.map((f) => f.raw))}`); return fs[0]; };
const rec = (text, source = 'brief', title = 'Q3 review', at = '2026-11-02T10:00:00Z') => C.buildRecord([{ text, source, title, at }]);
const flags = (said, record, who) => C.check(said, record, { who });

// ---------------------------------------------------------------- extraction: every format
test('money: $1.2 million, 1.2M, $450k, euros and plain dollars', () => {
  let f = f1('The Zeta budget is $1.2 million.'); assert.equal(f.kind, 'money'); assert.equal(f.value, 1200000); assert.equal(f.unit, '$'); assert.equal(f.subject, 'zeta budget'); assert.equal(f.raw, '$1.2 million');
  f = f1('Revenue was $450k last year.'); assert.equal(f.value, 450000); assert.equal(f.unit, '$');
  f = f1('The Zeta budget is 1.2M.'); assert.equal(f.kind, 'money'); assert.equal(f.value, 1200000); assert.equal(f.unit, '');
  f = f1('Our ARR is €3.5m.'); assert.equal(f.value, 3500000); assert.equal(f.unit, '€'); assert.equal(f.subject, 'arr');
  f = f1('The contract is worth 2,500 dollars.'); assert.equal(f.value, 2500); assert.equal(f.unit, '$'); assert.equal(f.subject, 'contract');
});
test('percent: 12%, twelve percent, 2.5 percent', () => {
  assert.equal(f1('Churn is 12%.').value, 12); assert.equal(f1('Churn is twelve percent.').value, 12);
  const f = f1('Churn is 2.5 percent.'); assert.equal(f.value, 2.5); assert.equal(f.kind, 'percent'); assert.equal(f.unit, '%'); assert.equal(f.subject, 'churn');
  assert.equal(f1('The conversion rate is 3%.').subject, 'conversion');
});
test('durations are normalised to days', () => {
  let f = f1('The pilot takes 3 weeks.'); assert.equal(f.kind, 'duration'); assert.equal(f.value, 21); assert.equal(f.subject, 'pilot');
  assert.equal(f1('Runway is 18 months.').value, Math.round(18 * 30.4 * 10) / 10 || 0 ? 18 * 30.4 : 0);
  assert.equal(f1('The audit takes two days.').value, 2); assert.equal(f1('Onboarding takes 1.5 weeks.').value, 10.5);
  f = f1('We ran a 3-week pilot.'); assert.equal(f.value, 21); assert.equal(f.subject, 'pilot');
});
test('counts: ten people, 40 engineers, headcount of 40, multiples like 2.5x', () => {
  let f = f1('We have 40 engineers.'); assert.equal(f.kind, 'count'); assert.equal(f.value, 40); assert.equal(f.subject, 'engineer');
  f = f1('Headcount is ten people.'); assert.equal(f.value, 10); assert.equal(f.subject, 'headcount');
  f = f1('The headcount of 40 is fixed.'); assert.equal(f.value, 40); assert.equal(f.subject, 'headcount');
  f = f1('Our revenue multiple is 2.5x.'); assert.equal(f.value, 2.5); assert.equal(f.unit, 'x'); assert.equal(f.subject, 'revenue multiple');
});
test('dates: by March 3, 3 March, ISO, quarters with years', () => {
  let f = f1('The launch date is March 3.'); assert.equal(f.kind, 'date'); assert.equal(f.subject, 'launch'); assert.equal(f.unit, 'day');
  const g = f1('We deliver the report by 3 March.'); assert.equal(g.md, f.md); assert.equal(g.subject, 'report');
  assert.equal(f1('Launch is 2027-03-03.').year, 2027);
  f = f1('We launch in Q3.'); assert.equal(f.unit, 'quarter'); assert.equal(f.value, 3); assert.equal(f1('Launch is Q4 2026.').year, 2026);
  assert.equal(one('The march of progress and a may 3 people thing').filter((x) => x.kind === 'date').length, 0);
});
test('subjects: lower-cased, stop words dropped, light stemming, aliases', () => {
  assert.equal(f1('The budgets are $2M.').subject, 'budget'); assert.equal(f1('The Budget is $2M.').subject, 'budget');
  assert.equal(f1('Our head count is 40.').subject, 'headcount'); assert.equal(f1('Annual recurring revenue is $4M.').subject, 'arr');
  assert.equal(f1('Revenue per customer was $40.').subject, 'revenue per customer');
  assert.equal(f1('The cost of the pilot is $50k.').subject, 'cost pilot');
});
test('period words qualify the subject so Q3 never equals Q4', () => {
  assert.notEqual(f1('Q3 revenue was 12%.').subject, f1('Q4 revenue was 12%.').subject);
  assert.equal(f1('Revenue in Q3 was 12%.').key, f1('Q3 revenue was 12%.').key);
  assert.notEqual(f1('Revenue last year was $10M.').subject, f1('Revenue was $10M.').subject);
});
test('spans point at the number in the original text', () => {
  const t = 'Okay. The Zeta budget is $450k now.'; const f = f1(t); assert.equal(t.slice(f.span[0], f.span[1]), '$450k');
});
test('junk numbers are not facts: times, versions, pages, ranges', () => {
  for (const t of ['See you at 3pm.', 'We run v2.1 of the app.', 'Turn to page 12.', 'Item 3 is next.', 'Call me on 555 1234.']) assert.equal(one(t).filter((f) => f.subject).length, 0, t);
});

// ---------------------------------------------------------------- number mismatches
test('the spec example: 14% vs 12% for revenue', () => {
  const r = rec('Revenue was 12% in the Q3 review.'); const [x] = flags('Revenue was 14%.', rec('Revenue was 12%.'));
  assert.equal(x.type, 'number-mismatch'); assert.equal(x.said.value, 14); assert.equal(x.earlier.value, 12); assert.equal(x.earlier.source, 'brief');
  assert.equal(x.message, 'You said revenue was 14%; the brief says 12% (Q3 review).'); assert.ok(r);
});
test('money mismatch with different formats: $1.2 million vs 1.8M', () => {
  const [x] = flags('The Zeta budget is $1.8M.', rec('The Zeta budget is $1.2 million.')); assert.equal(x.type, 'number-mismatch'); assert.equal(x.severity, 'warn');
  assert.match(x.message, /^You said zeta budget was \$1\.8M; the brief says \$1\.2 million \(Q3 review\)\.$/);
});
test('count, duration and date mismatches', () => {
  assert.equal(flags('We have 52 engineers.', rec('We have 40 engineers.')).length, 1);
  assert.equal(flags('The pilot takes 6 weeks.', rec('The pilot takes 3 weeks.')).length, 1);
  const [d] = flags('The launch date is March 10.', rec('The launch date is March 3.')); assert.equal(d.said.raw, 'March 10'); assert.equal(d.earlier.raw, 'March 3');
  assert.equal(flags('We launch in Q4.', rec('We launch in Q3.')).length, 1);
});
test('multi-sentence line: only the conflicting number is flagged', () => {
  const r = rec('Churn is 5%. Headcount is 40. The pilot takes 3 weeks.');
  const fl = flags('Churn is 5%. Headcount is 55. The pilot takes 3 weeks.', r); assert.equal(fl.length, 1); assert.match(fl[0].message, /headcount was 55/);
});
test('tolerance: rounding is not a mismatch', () => {
  const r = rec('The Zeta budget is $1.18 million. Revenue was 12%. Headcount is 40. The pilot takes 3 weeks.');
  assert.deepEqual(flags('The Zeta budget is about $1.2 million.', r), []); assert.deepEqual(flags('Revenue was 12.5%.', r), []); assert.deepEqual(flags('Revenue was 13%.', r), []);
  assert.deepEqual(flags('Headcount is 42.', r), []); assert.deepEqual(flags('The pilot takes 21 days.', r), []); assert.deepEqual(flags('The pilot takes 22 days.', r), []);
});
test('tolerance edges: percent >=2 points, relative >10% for money and counts', () => {
  const r = rec('Revenue was 12%. The budget is $1,000,000. Headcount is 100.');
  assert.equal(flags('Revenue was 14%.', r).length, 1); assert.equal(flags('Revenue was 10%.', r).length, 1); assert.equal(flags('Revenue was 13.2%.', r).length, 0);
  assert.equal(flags('The budget is $1.12M.', r).length, 1); assert.equal(flags('The budget is $1.09M.', r).length, 0);
  assert.equal(flags('Headcount is 115.', r).length, 1); assert.equal(flags('Headcount is 108.', r).length, 0);
  assert.equal(flags('Churn is 0.8%.', rec('Churn is 0.5%.')).length, 0); // tiny percentages: under a point apart
});
test('severity: small gaps are info, big gaps are warn', () => {
  assert.equal(flags('Revenue was 14%.', rec('Revenue was 12%.'))[0].severity, 'info'); assert.equal(flags('Revenue was 24%.', rec('Revenue was 12%.'))[0].severity, 'warn');
});
test('different kinds and units are never compared', () => {
  const r = rec('Churn is 12%. Headcount is 12 people. The budget is $12M. The pilot takes 12 weeks.');
  assert.deepEqual(flags('Churn is 12 people.', r), []); assert.deepEqual(flags('Headcount is 12%.', r), []); assert.deepEqual(flags('The budget is 40%.', r), []); assert.deepEqual(flags('The budget is 5 weeks.', r), []);
  assert.deepEqual(flags('The budget is €2M.', rec('The budget is $12M.')), []); // different currencies: unknown rate, say nothing
});
test('different subjects are not compared', () => {
  const r = rec('Revenue was 12%. The Zeta budget is $1.2M.');
  assert.deepEqual(flags('Churn was 30%.', r), []); assert.deepEqual(flags('The Orion budget is $9M.', r), []); assert.deepEqual(flags('Q4 revenue was 30%.', r), []); assert.deepEqual(flags('Annual revenue was 30%.', r), []);
});
test('a generic "budget" matches only a single unambiguous "Zeta budget"', () => {
  assert.deepEqual(flags('The budget is $2M.', rec('The Zeta budget is $1.2M.')), []); // reviewer: "the budget" is often a different budget, so stay quiet
  assert.deepEqual(flags('The budget is $2M.', rec('The Zeta budget is $1.2M. The Orion budget is $4M.')), []); // ambiguous
  assert.deepEqual(flags('The Zeta budget is $2M.', rec('The budget is $1.2M.')), []); // earlier is the generic one: never assume
  assert.deepEqual(flags('The budget is $2M.', rec('The Zeta marketing budget is $1.2M.')), []);
  assert.deepEqual(flags('Headcount is 4,200 across the company.', rec('Headcount is 4,200.')), []); // comma-grouped numbers are one number
  assert.deepEqual(flags('The Zeta budget is 5,000 for the year.', rec('The Zeta budget is 5,000.')), []);
});
test('said value matching any recorded value is fine, and a self-contradicting record stays quiet', () => {
  const r = C.buildRecord([{ text: 'Revenue was 12%.', source: 'brief', at: '2026-10-01' }, { text: 'Revenue was 15%.', source: 'meeting', at: '2026-11-01' }]);
  assert.deepEqual(flags('Revenue was 15%.', r), []); assert.deepEqual(flags('Revenue was 12%.', r), []); assert.deepEqual(flags('Revenue was 30%.', r), []);
  const agree = C.buildRecord([{ text: 'Revenue was 12%.', source: 'brief' }, { text: 'Revenue was 12.4%.', source: 'meeting' }]); assert.equal(flags('Revenue was 20%.', agree).length, 1);
});
test('attribution wording: brief, meeting date, notes, doc, other speaker', () => {
  const m = (source, at, title) => flags('Revenue was 20%.', rec('Revenue was 12%.', source, title, at))[0].message;
  assert.equal(m('brief', '', ''), 'You said revenue was 20%; the brief says 12%.');
  assert.equal(m('meeting', '2026-11-02T09:00:00Z', 'Board sync'), 'You said revenue was 20%; the 2 Nov meeting said 12% (Board sync).');
  assert.equal(m('meeting', '', ''), 'You said revenue was 20%; an earlier meeting said 12%.');
  assert.match(m('notes', '', 'My notes'), /your notes say 12%/); assert.match(m('doc', '', 'Plan'), /the document says 12%/);
  assert.match(flags('Revenue was 20%.', rec('Revenue was 12%.'), 'Priya')[0].message, /^Priya said revenue was 20%/);
});

// ---------------------------------------------------------------- things that must NOT count as claims
test('hedged, hypothetical and question talk is ignored', () => {
  const r = rec('Revenue was 12%. The budget is $1M. Headcount is 40.');
  for (const t of ['What if revenue was 20%?', 'Is revenue 20%?', 'If the budget were $3M we could hire.', 'Suppose headcount is 80.', 'Should the budget be $5M?', 'For example, revenue of 25% would be great.']) assert.deepEqual(flags(t, r), [], t);
});
test('hypotheticals in the record are never recorded', () => {
  assert.equal(rec('What if revenue was 20%? If the budget were $3M we could hire.').size, 0);
});
test('growth deltas, shares, ranges, bounds, references and relative times are not level claims', () => {
  const r = rec('Revenue was 12%. The budget is $1M. The pilot takes 3 weeks. Headcount is 40.');
  for (const t of ['Revenue grew 30%.', 'We grew revenue by 30%.', 'Revenue was between 20% and 30%.', 'Revenue was 20-30%.', 'Revenue was over 30%.', 'Revenue is up to 30%.', 'Revenue was 30% of the total.',
    'Revenue was 30% versus last quarter.', 'The budget is under $5M.', 'We can start the pilot in 9 weeks.', 'The pilot ends 9 weeks from now.', 'Headcount is at least 90.', 'We grew headcount by 90.']) assert.deepEqual(flags(t, r), [], t);
});
test('a sentence that compares two values of one subject is trusted for neither', () => {
  const r = rec('Revenue was 12%.'); assert.deepEqual(flags('Revenue was 12% last time and 30% now.', r), []);
  assert.equal(rec('Revenue went from 12% to 14%. Revenue was 12%, now 14%.').size, 0);
});
test('plans and forecasts are not compared with current facts', () => {
  const r = rec('Headcount is 40. Revenue was 12%.');
  assert.deepEqual(flags('We will need headcount of 80 next year.', r), []); assert.deepEqual(flags('We expect revenue to be 30%.', r), []);
  assert.equal(flags('We will reach revenue of 30%.', rec('We will reach revenue of 20%.')).length, 1); // plan vs plan can conflict
});
test('"we hired 3 engineers" is not a headcount claim', () => {
  assert.deepEqual(flags('We hired 3 engineers last week.', rec('We have 40 engineers.')), []);
});


test('scope phrases narrow a number: "30 engineers in Berlin" is not the company headcount', () => {
  const r = rec('We have 40 engineers. Revenue was 12%.');
  assert.deepEqual(flags('We have 30 engineers in Berlin.', r), []); assert.deepEqual(flags('Revenue was 20% in Europe.', r), []); assert.equal(flags('Revenue was 20% in Q3.', rec('Revenue was 12% in Q3.')).length, 1);
  assert.equal(flags('We have 30 engineers.', r)[0].message, 'You said 30 engineers; the brief says 40 engineers (Q3 review).');
});
test('"last time", "originally" and "used to" mark a stale figure, not a current claim', () => {
  const r = rec('The pilot takes 3 weeks. Revenue was 12%.');
  assert.deepEqual(flags('The pilot lasted 12 weeks last time.', r), []); assert.deepEqual(flags('Originally revenue was 30%.', r), []); assert.deepEqual(flags('Revenue used to be 30%.', r), []);
});
test('different quarters and periods are different subjects', () => {
  const r = rec('Q3 revenue was 12%. Revenue last year was 9%.');
  assert.deepEqual(flags('Q4 revenue was 20%.', r), []); assert.deepEqual(flags('Revenue this year was 20%.', r), []); assert.equal(flags('Revenue in Q3 was 20%.', r).length, 1); assert.equal(flags('Revenue last year was 20%.', r).length, 1);
});
test('"sales and marketing budget" style lists are skipped rather than guessed', () => {
  assert.deepEqual(flags('Sales and marketing budget is $9M.', rec('The marketing budget is $1M.')), []);
});
test('a spoken sentence with a hedge word anywhere is left alone, but plain "I think" still checks the number', () => {
  const r = rec('Revenue was 12%.'); assert.equal(flags('I think revenue is 20%.', r).length, 1); assert.deepEqual(flags('Revenue could be 20%.', r), []);
});

// ---------------------------------------------------------------- reversals
test('reversal: vendor B earlier, vendor A now', () => {
  const r = rec('We decided to go with vendor B.', 'meeting', 'Vendor review', '2026-11-02T10:00:00Z');
  const [x] = flags("Let's go with vendor A.", r); assert.equal(x.type, 'reversal'); assert.equal(x.severity, 'warn'); assert.equal(x.said.value, 'a'); assert.equal(x.earlier.value, 'b');
  assert.equal(x.message, 'You said vendor A; the 2 Nov meeting said vendor B was chosen (Vendor review).');
  assert.equal(flags("Let's go with vendor B.", r).length, 0); assert.equal(flags("We're going with vendor B.", r).length, 0);
});
test('reversal on a named slot: "Postgres for the database"', () => {
  const r = rec('We agreed to use Postgres for the database.');
  assert.equal(flags("Let's use MySQL for the database.", r)[0].type, 'reversal'); assert.equal(flags("Let's use Redis for the cache.", r).length, 0); assert.equal(flags("Let's use Postgres for the database.", r).length, 0);
});
test('reversal of a go / no-go decision', () => {
  const r = rec('We decided to hire a CFO. We decided not to launch the beta.');
  assert.equal(flags("We're not going to hire the CFO.", r)[0].type, 'reversal'); assert.equal(flags("We'll launch the beta in spring.", r).length, 1);
  assert.equal(flags('We cancelled the CFO hire.', r).length, 1); assert.equal(flags('We cancelled the vendor review.', r).length, 0);
  assert.equal(flags("We're going to hire the CFO.", r).length, 0);
  assert.equal(flags('We cancelled the CFO.', rec('We decided to hire a CFO.')).length, 1);
});
test('hedged talk is not a reversal', () => {
  const r = rec('We decided to go with vendor B.');
  for (const t of ['Maybe vendor A?', 'Maybe we should go with vendor A.', 'Should we go with vendor A?', 'What about going with vendor A?', 'I think we could go with vendor A.', 'If we go with vendor A, it costs more.', 'We compared vendor A and vendor B.', 'Vendor A sent us a quote.']) assert.deepEqual(flags(t, r), [], t);
});
test('a hedged earlier statement is not a decision on record', () => {
  assert.equal(rec('We might go with vendor B. Maybe we should hire a CFO?').decisions.length, 0);
});
test('a record that already flip-flopped does not trigger on a repeat of either side', () => {
  const r = C.buildRecord([{ text: 'We decided to go with vendor B.', source: 'meeting', at: '2026-10-01' }, { text: 'We decided to go with vendor A.', source: 'meeting', at: '2026-11-01' }]);
  assert.equal(flags("Let's go with vendor A.", r).length, 0); assert.equal(flags("Let's go with vendor B.", r).length, 0); assert.equal(flags("Let's go with vendor C.", r).length, 1);
});

// ---------------------------------------------------------------- Monitor
test('Monitor reports each conflicting pair once per meeting', () => {
  const m = new C.Monitor(rec('Revenue was 12%. We decided to go with vendor B.'));
  assert.equal(m.feed('Revenue was 14%.').length, 1); assert.equal(m.feed('As I said, revenue was 14%.').length, 0);
  assert.equal(m.feed('Revenue was 16%.').length, 1); // a new value is a new conflict
  assert.equal(m.feed("Let's go with vendor A.").length, 1); assert.equal(m.feed("Yes, let's go with vendor A.", { who: 'Priya' }).length, 0);
});
test('Monitor.setRecord swaps the record and keeps what was already reported', () => {
  const m = new C.Monitor(rec('Revenue was 12%.')); assert.equal(m.feed('Revenue was 14%.').length, 1);
  m.setRecord(rec('Headcount is 40.')); assert.deepEqual(m.feed('Revenue was 14%.'), []); assert.equal(m.feed('Headcount is 60.').length, 1);
  m.setRecord(null); assert.deepEqual(m.feed('Headcount is 60.'), []);
});

// ---------------------------------------------------------------- robustness
test('empty and garbage input never throws and never flags', () => {
  const r = rec('Revenue was 12%.');
  for (const bad of [undefined, null, '', '   ', 42, {}, [], '...', '$$$ %%% ???', '\u0000\ud800', 'x'.repeat(5000), '1'.repeat(300), '$' + '9'.repeat(40) + 'M']) {
    assert.doesNotThrow(() => { C.extractFacts(bad); C.check(bad, r); C.check('Revenue was 14%.', bad); new C.Monitor(bad).feed(bad); }); assert.deepEqual(C.check(bad, r), []);
  }
  assert.deepEqual(C.extractFacts(''), []); assert.equal(C.buildRecord(undefined).size, 0); assert.equal(C.buildRecord([null, {}, { text: 5 }, { text: 'Revenue was 12%.' }]).size, 1);
  assert.deepEqual(C.check('Revenue was 14%.', {}), []); assert.deepEqual(C.check('Revenue was 14%.', null), []);
});
test('bad source labels fall back to doc; markdown bullets are read', () => {
  const r = C.buildRecord([{ text: '- **Revenue** was 12%.\n- Headcount is 40.', source: 'weird' }]); assert.equal(r.size, 2); assert.equal(r.all[0].source, 'doc');
  assert.equal(flags('Headcount is 60.', r)[0].earlier.source, 'doc');
});
test('large records stay fast', () => {
  const text = Array.from({ length: 3000 }, (_, i) => `Project P${i} budget is $${i + 1}k and Team T${i} runs ${i % 9 + 2} sprints.`).join('\n');
  const t0 = Date.now(); const r = rec(text); for (let i = 0; i < 50; i++) flags('The Zeta budget is $5M.', r); assert.ok(Date.now() - t0 < 5000, 'took ' + (Date.now() - t0));
});

// ---------------------------------------------------------------- precision
test('PRECISION: 25 ordinary business sentences against a realistic record raise zero flags', () => {
  const brief = `Q3 review. Revenue was 12% above plan in Q3. The Zeta budget is $1.2 million. Headcount is 40. We have 6 open roles.
    The pilot with Acme takes 3 weeks. Churn is 4.5%. The launch date is March 3. Our ARR is $14 million. Gross margin was 62%. The sales team has 11 reps.
    We decided to go with vendor B for the pilot. We agreed to hire a CFO. We decided not to build the mobile app. Customer acquisition cost is $380.`;
  const prior = `Board sync. Q2 revenue was 9%. The Zeta budget was $900k in the first draft. Churn was 5.1% last quarter. Headcount was 35 in June. We shipped in Q2.`;
  const r = C.buildRecord([{ text: brief, source: 'brief', title: 'Q3 review', at: '2026-11-02' }, { text: prior, source: 'meeting', title: 'Board sync', at: '2026-09-01' }]);
  assert.ok(r.size >= 12 && r.decisions.length >= 3, `record too small: ${r.size}/${r.decisions.length}`);
  const sayings = [
    'Thanks everyone for joining, let us get started.', 'We have 6 items on the agenda today and about 45 minutes.', 'Revenue is looking healthy and the Zeta budget is on track.',
    'Last week we hired 3 engineers and closed 2 deals.', 'Can we move to 3pm on Thursday?', 'The pilot is going well, the customer wants to expand.', 'Churn grew 2% in the last month.',
    'Our revenue grew by 30% year over year.', 'We spent $20k on the offsite.', 'I think headcount could reach 60 next year if we raise money.', 'What is the Zeta budget again?',
    'Acme asked for a 10% discount.', 'The launch is in 3 weeks.', 'We should aim for 25% growth.', 'About 40 people attended the webinar.', 'The Zeta project needs 2 more engineers.',
    'Margin was 62% and ARR is $14 million.', 'Churn is 4.5% and the pilot takes 3 weeks.', 'Vendor A sent us a quote, maybe we compare it with vendor B.', 'Let me share my screen, page 12 of the deck.',
    'We could still hire a CFO later, the numbers might allow it.', 'The Orion budget is $5 million and the Orion launch is Q4.', 'Revenue last year was $9 million.', 'The sales team closed 15 deals this quarter.', 'Round 2 of interviews is on March 20.',
  ];
  assert.equal(sayings.length, 25);
  for (const s of sayings) assert.deepEqual(flags(s, r), [], s);
  const m = new C.Monitor(r); for (const s of sayings) assert.deepEqual(m.feed(s, { who: 'Priya' }), [], s);
});
