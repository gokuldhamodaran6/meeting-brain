// Keeps secrets (your Claude API key, your sign-in session) encrypted with the operating system keychain
// via Electron safeStorage. If the OS cannot encrypt, nothing is stored: we never fall back to plain text.
const fs = require('fs');
const path = require('path');
let DIR = null, ss = null;
function init(dir, safeStorage) { DIR = dir; ss = safeStorage; }
const file = (n) => path.join(DIR, n + '.bin');
function available() { return !!(ss && ss.isEncryptionAvailable()); }
function set(name, value) {
  if (!available()) throw new Error('This computer cannot encrypt secrets, so the key was not saved.');
  fs.writeFileSync(file(name), ss.encryptString(String(value)));
}
function get(name) {
  try { if (!available()) return null; return ss.decryptString(fs.readFileSync(file(name))); } catch { return null; }
}
function del(name) { try { fs.unlinkSync(file(name)); } catch {} }
module.exports = { init, available, set, get, del };
