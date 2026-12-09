// Local storage: settings, knowledge (resume/docs/links), and past sessions. All on this computer.
const fs = require('fs');
const path = require('path');
const archive = require('./archive');
const { EntityBook } = require('./entities');

let ROOT = null;
let hot = null, book = null, bookTimer = null;
function init(dir) { ROOT = dir; fs.mkdirSync(path.join(ROOT, 'sessions'), { recursive: true }); archive.init(dir); hot = null; book = null; }
const f = (n) => path.join(ROOT, n);
function readJson(n, d) { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { return d; } }
function writeJson(n, v) { fs.writeFileSync(f(n) + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f(n) + '.tmp', f(n)); }

const DEFAULTS = {
  lastDigest: '', keepTranscripts: true, encryptArchive: false, retentionDays: 0,
  autoUpdate: true,
  denoise: true,
  whisperAuto: '',
  lastVersion: '',
  target: 'English', fastModel: 'haiku', smartModel: 'sonnet', whisper: 'small', english: 'indian-professional', level: 'medium',
  autoAnswer: true, useMemory: true, allowWeb: true, pinOnTop: true, opacity: 1, aboutMe: '', myVoice: '', replyStyle: 'natural', length: 'standard', transcribeOnly: false, activeBrief: '', textSize: 19,
  showOriginal: true, autoCompact: true, compactBounds: null, telemetry: true, instantTranslate: true, deviceId: '',
};
const policy = require('./policy');
// Company policy always wins: those settings cannot be changed from inside the app.
const getSettings = () => ({ ...DEFAULTS, ...readJson('settings.json', {}), ...policy.overrides() });
function setSettings(p) { const lock = policy.lockedKeys(); const q = {}; for (const k of Object.keys(p)) if (!lock.includes(k)) q[k] = p[k]; const s = { ...DEFAULTS, ...readJson('settings.json', {}), ...q }; writeJson('settings.json', s); return { ...s, ...policy.overrides() }; }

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
// Recent meetings are one JSON file each and are kept in memory after the first read (the file stays the source of truth).
// Older meetings live in compressed packs (archive.js); they still show up everywhere, and open on demand with the full transcript.
const sid = (id) => String(id).replace(/[^\w-]/g, '');
function loadHot() {
  if (hot) return hot; hot = new Map();
  for (const x of fs.readdirSync(f('sessions'))) { if (!x.endsWith('.json')) continue; const s = readJson(path.join('sessions', x), null); if (s && s.id) hot.set(s.id, s); }
  return hot;
}
function saveSession(s) {
  writeJson(path.join('sessions', `${sid(s.id)}.json`), s); loadHot().set(s.id, s);
  try { entityBook().addMeeting(s); clearTimeout(bookTimer); bookTimer = setTimeout(saveBook, 4000); if (bookTimer.unref) bookTimer.unref(); } catch {}
}
const summary = (s) => ({ id: s.id, title: s.title || 'Meeting', startedAt: s.startedAt, lines: (s.lines || []).length || s.lineCount || 0, summary: (s.notes && s.notes.summary) || '', keyPoints: (s.notes && s.notes.keyPoints) || [], decisions: (s.notes && s.notes.decisions) || [], actionItems: (s.notes && s.notes.actionItems) || [], openQuestions: (s.notes && s.notes.openQuestions) || [], people: s.people || [], compacted: !!s.compacted, ended: !!s.ended });
function listSessions() {
  const out = [...loadHot().values()].map(summary);
  for (const a of archive.stubs()) if (!hot.has(a.id)) out.push({ ...summary({ ...a, lines: [], lineCount: a.lineCount, ended: true }), archived: true });
  return out.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}
const getSession = (id) => { const k = sid(id); return loadHot().get(k) || archive.get(k) || null; };
function deleteSession(id) { const k = sid(id); try { fs.unlinkSync(f(path.join('sessions', `${k}.json`))); } catch {} loadHot().delete(k); try { archive.remove(k); } catch {} }
/** Every meeting. Archived ones come back as light records (notes, people, keywords) with archived:true; use getSession(id) for the transcript. */
function allSessions() { const h = [...loadHot().values()]; const a = archive.stubs().filter((x) => !hot.has(x.id)).map((x) => ({ ...x, lines: [], archived: true, ended: true })); return [...h, ...a]; }
/** Move meetings out of the hot folder into the lossless archive. Returns how many moved. Originals are deleted only after the pack verified. */
function archiveSessions(list, now) {
  if (!list.length) return { packed: [], packs: 0 };
  const r = archive.add(list, now);
  for (const id of r.packed) { try { fs.unlinkSync(f(path.join('sessions', `${sid(id)}.json`))); } catch {} loadHot().delete(id); }
  return r;
}
// who and what has come up before (people, companies, projects, terms): see entities.js
function entityBook() {
  if (book) return book;
  try { book = new EntityBook(JSON.parse(crypt.open(fs.readFileSync(f('entities.json')), CK).toString('utf8'))); } catch { book = new EntityBook(); }
  if (!book.size && (loadHot().size || archive.stubs().length)) { for (const s of loadHot().values()) book.addMeeting(s); for (const a of archive.stubs()) if (!book.done[a.id]) book.addMeeting({ ...a, lines: [] }); }
  return book;
}
let CK = null, CON = false; const crypt = require('./crypt');
function configureCrypt({ key, on }) { CK = key || null; CON = !!(on && key); archive.configure({ key: CK, encrypt: CON }); if (book) saveBook(); }
function saveBook() { if (!book) return; try { const raw = Buffer.from(JSON.stringify(book.toJSON())); const out = CON ? crypt.seal(raw, CK) : raw; fs.writeFileSync(f('entities.json') + '.tmp', out); fs.renameSync(f('entities.json') + '.tmp', f('entities.json')); } catch {} }

// ---- digests (compacted long-term memory) ----
const getDigests = () => readJson('digests.json', []);
function putDigest(d) { const all = getDigests().filter((x) => x.id !== d.id); all.push(d); writeJson('digests.json', all); }
function removeDigest(id) { writeJson('digests.json', getDigests().filter((x) => x.id !== id)); }
function usage() {
  const size = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
  let sess = 0; for (const x of fs.readdirSync(f('sessions'))) sess += size(f(path.join('sessions', x)));
  const hotN = loadHot().size, ar = archive.info();
  return { sessionsBytes: sess, archiveBytes: ar.bytes, archivePacks: ar.packs, archivedMeetings: ar.meetings, knowledgeBytes: size(f('knowledge.json')), digestBytes: size(f('digests.json')), entityBytes: size(f('entities.json')), sessions: hotN + ar.meetings, rawSessions: hotN, compactedSessions: ar.meetings, digests: getDigests().length };
}

const getVoices = () => readJson('voices.json', []);
function saveVoice(v) { const all = getVoices(); const i = all.findIndex((x) => x.name.toLowerCase() === v.name.toLowerCase()); if (i >= 0) { const o = all[i], n = Math.min(40, o.n + 1), w = 1 / n; const c = v.centroid.map((x, k) => o.centroid[k] * (1 - w) + x * w); const m = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1; all[i] = { name: o.name, centroid: c.map((x) => x / m), n }; } else all.push({ name: v.name, centroid: v.centroid, n: 1 }); writeJson('voices.json', all); return all.length; }
function deleteVoice(name) { writeJson('voices.json', getVoices().filter((x) => x.name.toLowerCase() !== String(name).toLowerCase())); }
const getCalendar = () => readJson('calendar.json', { events: [], syncedAt: null, source: '' });
const setCalendar = (c) => writeJson('calendar.json', c);
const clearCalendar = () => { try { fs.unlinkSync(f('calendar.json')); } catch {} };
const getLedger = () => readJson('ledger.json', { done: {} });
function setItemDone(id, done) { const l = getLedger(); l.done = l.done || {}; if (done) l.done[id] = { at: new Date().toISOString() }; else delete l.done[id]; writeJson('ledger.json', l); return l; }
// The 60-second read cache lives beside the sessions, never inside them, so reading an old meeting cannot rewrite it (or undo its encryption) and cannot race the autosave.
function s60File() { return f('s60cache.json'); }
function getS60(id) { try { return JSON.parse(fs.readFileSync(s60File(), 'utf8'))[id] || null; } catch { return null; } }
function setS60(id, v) { let m = {}; try { m = JSON.parse(fs.readFileSync(s60File(), 'utf8')); } catch {} m[id] = v; const ks = Object.keys(m); if (ks.length > 400) for (const k of ks.slice(0, ks.length - 400)) delete m[k]; const t = s60File() + '.tmp'; fs.writeFileSync(t, JSON.stringify(m)); fs.renameSync(t, s60File()); }
module.exports = { getS60, setS60, getCalendar, setCalendar, clearCalendar, getLedger, setItemDone, configureCrypt, entityBook, saveBook, archiveSessions, getVoices, saveVoice, deleteVoice, getBriefs, getBrief, saveBrief, deleteBrief, getProfile, setProfile, addFact, getDigests, putDigest, removeDigest, usage, init, getSettings, setSettings, getDocs, addDoc, removeDoc, saveSession, listSessions, getSession, deleteSession, allSessions };
