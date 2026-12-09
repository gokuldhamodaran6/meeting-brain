// AES-256-GCM sealing for files at rest. A sealed file starts with "MBE1"; anything else is read as plain, so plain and sealed files can live side by side.
const crypto = require('crypto');
const MAGIC = Buffer.from('MBE1');
const isSealed = (b) => b.length > 32 && b.subarray(0, 4).equals(MAGIC);
function seal(buf, key) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(buf), c.final()]); return Buffer.concat([MAGIC, iv, c.getAuthTag(), enc]); }
function open(buf, key) {
  if (!isSealed(buf)) return buf;
  if (!key) throw new Error('This file is encrypted and the key is not available on this computer.');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16)); d.setAuthTag(buf.subarray(16, 32));
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}
const newKey = () => crypto.randomBytes(32);
module.exports = { seal, open, isSealed, newKey };
