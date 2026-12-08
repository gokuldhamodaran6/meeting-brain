// Live smoke test against the real Claude CLI (run manually: node test/live.js)
const os = require('os'), path = require('path'), fs = require('fs');
const store = require('../src/main/store');
store.init(fs.mkdtempSync(path.join(os.tmpdir(), 'mb-')));
store.setSettings({ aboutMe: 'Gokul Dhamodaran, data analyst. Built Vantage, an AI job-search agent on Supabase and Next.js.' });
store.addDoc('resume.txt', 'file', 'Gokul built Vantage, a job search agent. Stack: Next.js, Supabase, Playwright workers on Render. Previously analytics projects in SQL and Tableau.');
const brain = require('../src/main/brain');
const t = async (name, fn) => { const s = Date.now(); try { const r = await fn(); console.log(`\n== ${name} (${Date.now() - s} ms)\n`, typeof r === 'string' ? r : JSON.stringify(r, null, 1)); } catch (e) { console.log(`\n== ${name} FAILED: ${e.message}`); } };
(async () => {
  await Promise.all([
    t('analyze mixed Tamil+English', () => brain.analyze('naan indha meeting-ku late-a vandhen, but the ETL pipeline la oru idempotency issue irukku')),
    t('analyze Spanish', () => brain.analyze('Necesitamos revisar el presupuesto antes del viernes, ¿puedes enviarme el EBITDA?')),
    t('define', () => brain.define('idempotency', 'ETL pipeline has an idempotency issue')),
    t('answer SQL', () => brain.answer({ question: 'What is SQL?', lines: [{ who: 'Them', text: 'Quick question. What is SQL?' }] }).then((r) => r.text)),
    t('answer memory', () => brain.answer({ question: 'What stack did you use for Vantage?', lines: [{ who: 'Them', text: 'What stack did you use for Vantage?' }] })),
    t('answer blocked interview', () => brain.answer({ question: 'Tell me about yourself', lines: [{ text: 'Thanks for applying, this role is on our team' }, { text: 'Tell me about yourself' }] }).then((r) => r.text)),
  ]);
  await t('answer weather (web tool)', () => brain.answer({ question: 'What will the weather be tomorrow in Chicago?', lines: [] }));
})();
