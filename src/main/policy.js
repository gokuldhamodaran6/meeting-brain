// Company policy. An IT team places policy.json in the system-wide folder (pushed by MDM, Intune, Jamf or Group Policy):
//   macOS    /Library/Application Support/MeetingBrain/policy.json
//   Windows  %ProgramData%\MeetingBrain\policy.json
//   Linux    /etc/meetingbrain/policy.json
// Ordinary users cannot change these folders, so every key below is enforced and the matching setting is locked in the app.
//   { "disableWeb": true, "disableTelemetry": true, "disableAutoUpdate": true, "retentionDays": 365, "encryptArchive": true,
//     "provider": { "mode": "openai", "baseUrl": "https://llm.internal.example.com/v1", "model": "..." }, "allowedProviders": ["openai"],
//     "disableEmail": true, "orgName": "Example Corp" }
const fs = require('fs');
const path = require('path');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const files = () => [process.env.MB_POLICY, WIN ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'MeetingBrain', 'policy.json') : MAC ? '/Library/Application Support/MeetingBrain/policy.json' : '/etc/meetingbrain/policy.json'].filter(Boolean);
let cur = null;
function load() { cur = {}; for (const f of files()) { try { cur = { ...cur, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; } catch {} } return cur; }
const get = () => cur || load();
/** Settings the policy forces. */
function overrides(p = get()) {
  const o = {};
  if (p.disableWeb) o.allowWeb = false;
  if (p.disableTelemetry) o.telemetry = false;
  if (p.disableAutoUpdate) o.autoUpdate = false;
  if (p.encryptArchive) o.encryptArchive = true;
  if (p.retentionDays > 0) o.retentionDays = Math.floor(p.retentionDays);
  if (p.disableEmail) o.emailDisabled = true;
  return o;
}
const lockedKeys = (p = get()) => Object.keys(overrides(p));
const providerLock = (p = get()) => (p.provider && typeof p.provider === 'object' ? p.provider : null);
const providerAllowed = (mode, p = get()) => !Array.isArray(p.allowedProviders) || p.allowedProviders.includes(mode);
module.exports = { get, load, overrides, lockedKeys, providerLock, providerAllowed, files };
