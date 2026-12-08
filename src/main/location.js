// Where meeting data lives. Default: this computer's app folder. Optional: a folder the user chooses, for example
// one that iCloud Drive, Dropbox, OneDrive or Google Drive keeps in sync (the user's own cloud storage).
// API keys and the speech models never move: keys stay in the OS keychain, models stay local.
const fs = require('fs');
const path = require('path');
const FILES = ['settings.json', 'knowledge.json', 'briefs.json', 'digests.json', 'profile.json', 'voices.json'];
const POINTER = 'location.json';
const FOLDER = 'Meeting Brain Data';

function custom(userData) { try { const j = JSON.parse(fs.readFileSync(path.join(userData, POINTER), 'utf8')); return j.dir && fs.existsSync(j.dir) ? j.dir : null; } catch { return null; } }
const resolve = (userData) => custom(userData) || userData;
const hasData = (dir) => FILES.some((f) => fs.existsSync(path.join(dir, f))) || fs.existsSync(path.join(dir, 'sessions'));
function copyData(from, to, overwrite) {
  fs.mkdirSync(path.join(to, 'sessions'), { recursive: true });
  for (const f of FILES) { const a = path.join(from, f), b = path.join(to, f); if (fs.existsSync(a) && (overwrite || !fs.existsSync(b))) fs.copyFileSync(a, b); }
  const s = path.join(from, 'sessions'); if (fs.existsSync(s)) fs.cpSync(s, path.join(to, 'sessions'), { recursive: true, force: !!overwrite, errorOnExist: false });
}
function writable(dir) { const p = path.join(dir, '.write-test'); fs.writeFileSync(p, 'x'); fs.rmSync(p); }
function use(userData, parent) {
  if (!parent || !fs.existsSync(parent)) throw new Error('That folder does not exist.');
  const dir = path.basename(parent) === FOLDER ? parent : path.join(parent, FOLDER);
  fs.mkdirSync(dir, { recursive: true });
  try { writable(dir); } catch { throw new Error('This folder is read-only. Pick another one.'); }
  const adopted = hasData(dir);
  if (!adopted) copyData(resolve(userData), dir, false);
  fs.writeFileSync(path.join(userData, POINTER), JSON.stringify({ dir }));
  return { dir, adopted };
}
function useLocal(userData) {
  const cur = custom(userData);
  if (cur) copyData(cur, userData, true);
  try { fs.rmSync(path.join(userData, POINTER)); } catch {}
  return { dir: userData };
}
module.exports = { resolve, custom, use, useLocal, hasData, FOLDER };
