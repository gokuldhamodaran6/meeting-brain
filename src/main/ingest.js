// Read resumes / documents / web links into plain text.
const fs = require('fs');
const path = require('path');

async function readFile(p) {
  const ext = path.extname(p).toLowerCase();
  if (ext === '.pdf') { const pdf = require('pdf-parse'); return (await pdf(fs.readFileSync(p))).text; }
  if (['.xlsx', '.xls', '.xlsm'].includes(ext)) {
    const XLSX = require('xlsx'); const wb = XLSX.readFile(p);
    return wb.SheetNames.map((n) => `## Sheet: ${n}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n]).split('\n').slice(0, 400).join('\n')).join('\n\n');
  }
  if (ext === '.docx') { const m = require('mammoth'); return (await m.extractRawText({ path: p })).value; }
  if (['.txt', '.md', '.csv', '.json', '.html', '.htm', '.rtf', ''].includes(ext)) {
    let t = fs.readFileSync(p, 'utf8'); if (ext === '.html' || ext === '.htm') t = htmlToText(t); return t;
  }
  throw new Error(`Unsupported file type ${ext}. Use PDF, DOCX, XLSX, CSV, TXT or MD.`);
}

function htmlToText(h) {
  return h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

async function readUrl(u) {
  if (!/^https?:\/\//i.test(u)) throw new Error('Link must start with http:// or https://');
  const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 MeetingBrain' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Could not open the link (${r.status}). LinkedIn blocks automatic reading: paste your profile text instead.`);
  const t = htmlToText(await r.text());
  if (t.length < 200) throw new Error('That page returned almost no text (it may need a login). Paste the text instead.');
  return t;
}
module.exports = { readFile, readUrl, htmlToText };
