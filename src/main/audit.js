// A local record of every request sent to an AI provider: when, which provider and model, how much text, how long, whether it worked.
// It never contains the text itself. IT teams can read or export it to see exactly what left the computer.
const fs = require('fs');
const path = require('path');
let FILE = null;
const init = (dir) => { FILE = path.join(dir, 'audit.log'); };
function log(e) {
  if (!FILE) return;
  try {
    try { if (fs.statSync(FILE).size > 5 * 1048576) fs.renameSync(FILE, FILE + '.1'); } catch {}
    fs.appendFileSync(FILE, JSON.stringify({ t: new Date().toISOString(), ...e }) + '\n');
  } catch {}
}
function summary(days = 30) {
  const out = { calls: 0, chars: 0, failed: 0, byProvider: {}, since: new Date(Date.now() - days * 864e5).toISOString() };
  try { for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) { if (!line) continue; const e = JSON.parse(line); if (e.t < out.since) continue; out.calls++; out.chars += e.chars || 0; if (!e.ok) out.failed++; out.byProvider[e.provider] = (out.byProvider[e.provider] || 0) + 1; } } catch {}
  return out;
}
const read = () => { try { return fs.readFileSync(FILE, 'utf8'); } catch { return ''; } };
module.exports = { init, log, summary, read };
