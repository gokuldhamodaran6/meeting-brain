// Local storage: settings, knowledge (resume/docs/links), and past sessions. All on this computer.
const fs = require('fs');
const path = require('path');

let ROOT = null;
function init(dir) { ROOT = dir; fs.mkdirSync(path.join(ROOT, 'sessions'), { recursive: true }); }
const f = (n) => path.join(ROOT, n);
function readJson(n, d) { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { return d; } }
function writeJson(n, v) { fs.writeFileSync(f(n) + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f(n) + '.tmp', f(n)); }

const DEFAULTS = {
  keepTranscripts: false,
  autoUpdate: true,
  denoise: true,
  whisperAuto: '',
  lastVersion: '',
  target: 'English', fastModel: 'haiku', smartModel: 'sonnet', whisper: 'small', english: 'indian-professional', level: 'medium',
  autoAnswer: true, useMemory: true, allowWeb: true, pinOnTop: true, opacity: 1, aboutMe: '', myVoice: '', replyStyle: 'natural', length: 'standard', transcribeOnly: false, activeBrief: '', textSize: 19,
  showOriginal: true, autoCompact: true, compactBounds: null, telemetry: true, instantTranslate: true, deviceId: '',
};
const getSettings = () => ({ ...DEFAULTS, ...readJson('settings.json', {}) });
function setSettings(p) { const s = { ...getSettings(), ...p }; writeJson('settings.json', s); return s; }

// ---- knowledge ----
const getDocs = () => readJson('knowledge.json', []);
function addDoc(name, kind, text) {
  const docs = getDocs();
  const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  docs.push({ id, name, kind, addedAt: new Date().toISOString(), text: text.slice(0, 400000) });
  writeJson('knowledge.json', docs);
  return id;
}
function removeDoc(id) { writeJson('knowledge.json', getDocs().filter((d) => d.id !== id)); }

// ---- profile (what the brain knows about you; built from your documents and answers) ----
const getProfile = () => readJson('profile.json', { card: '', facts: [], updatedAt: null });
const setProfile = (p) => { writeJson('profile.json', { ...getProfile(), ...p, updatedAt: new Date().toISOString() }); return getProfile(); };
function addFact(text) { const p = getProfile(); p.facts = [...(p.facts || []), { text: String(text).trim().slice(0, 600), at: new Date().toISOString() }]; writeJson('profile.json', { ...p, updatedAt: new Date().toISOString() }); return p.facts.length; }

// ---- meeting briefs (prepared before a meeting: description, files, updates, generated briefing) ----
const getBriefs = () => readJson('briefs.json', []);
const getBrief = (id) => getBriefs().find((b) => b.id === id) || null;
function saveBrief(b) { const all = getBriefs().filter((x) => x.id !== b.id); all.unshift({ ...b, updatedAt: new Date().toISOString() }); writeJson('briefs.json', all.slice(0, 60)); return getBrief(b.id); }
function deleteBrief(id) { writeJson('briefs.json', getBriefs().filter((b) => b.id !== id)); }

// ---- sessions ----
function saveSession(s) { writeJson(path.join('sessions', `${s.id}.json`), s); }
function listSessions() {
  return fs.readdirSync(f('sessions')).filter((x) => x.endsWith('.json')).map((x) => {
    const s = readJson(path.join('sessions', x), null); if (!s) return null;
    return { id: s.id, title: s.title || 'Meeting', startedAt: s.startedAt, lines: (s.lines || []).length || s.lineCount || 0, summary: (s.notes && s.notes.summary) || '', keyPoints: (s.notes && s.notes.keyPoints) || [], decisions: (s.notes && s.notes.decisions) || [], actionItems: (s.notes && s.notes.actionItems) || [], openQuestions: (s.notes && s.notes.openQuestions) || [], people: s.people || [], compacted: !!s.compacted, ended: !!s.ended };
  }).filter(Boolean).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}
const getSession = (id) => readJson(path.join('sessions', `${String(id).replace(/[^\w-]/g, '')}.json`), null);
function deleteSession(id) { try { fs.unlinkSync(f(path.join('sessions', `${String(id).replace(/[^\w-]/g, '')}.json`))); } catch {} }
function allSessions() { return listSessions().map((s) => getSession(s.id)).filter(Boolean); }

// ---- digests (compacted long-term memory) ----
const getDigests = () => readJson('digests.json', []);
function putDigest(d) { const all = getDigests().filter((x) => x.id !== d.id); all.push(d); writeJson('digests.json', all); }
function removeDigest(id) { writeJson('digests.json', getDigests().filter((x) => x.id !== id)); }
function usage() {
  const size = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
  let sess = 0, raw = 0; for (const x of fs.readdirSync(f('sessions'))) { const n = size(f(path.join('sessions', x))); sess += n; }
  const all = allSessions(); raw = all.filter((s) => !s.compacted).length;
  return { sessionsBytes: sess, knowledgeBytes: size(f('knowledge.json')), digestBytes: size(f('digests.json')), sessions: all.length, rawSessions: raw, compactedSessions: all.length - raw, digests: getDigests().length };
}

const getVoices = () => readJson('voices.json', []);
function saveVoice(v) { const all = getVoices(); const i = all.findIndex((x) => x.name.toLowerCase() === v.name.toLowerCase()); if (i >= 0) { const o = all[i], n = Math.min(40, o.n + 1), w = 1 / n; const c = v.centroid.map((x, k) => o.centroid[k] * (1 - w) + x * w); const m = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1; all[i] = { name: o.name, centroid: c.map((x) => x / m), n }; } else all.push({ name: v.name, centroid: v.centroid, n: 1 }); writeJson('voices.json', all); return all.length; }
function deleteVoice(name) { writeJson('voices.json', getVoices().filter((x) => x.name.toLowerCase() !== String(name).toLowerCase())); }
module.exports = { getVoices, saveVoice, deleteVoice, getBriefs, getBrief, saveBrief, deleteBrief, getProfile, setProfile, addFact, getDigests, putDigest, removeDigest, usage, init, getSettings, setSettings, getDocs, addDoc, removeDoc, saveSession, listSessions, getSession, deleteSession, allSessions };
