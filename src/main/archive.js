// Lossless long-term storage. Nothing is ever thrown away.
//   hot   (< 30 days)            one JSON file per meeting, instant to open
//   month (30 days to 1 year)    one compressed pack per month: archive/YYYY-MM.mbz
//   year  (older than 1 year)    one compressed pack per year:  archive/YYYY.mbz
// A tiny index (archive/index.json) always stays in memory so search is instant; a pack is only opened when a
// full transcript is really needed. Packs are written to a temp file, read back and compared before any original
// is removed, so a crash or a full disk can never lose a meeting.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypt = require('./crypt');
const DAY = 86400000;
const DEFAULTS = { hotDays: 30, yearDays: 365 };

let ROOT = null; const cache = new Map(); let idx = null, KEY = null, SEAL = false;
/** key: 32 bytes used to open sealed packs (always keep it set); encrypt: seal new packs. */
function configure({ key, encrypt }) { KEY = key || null; SEAL = !!(encrypt && key); }
const f = (n) => path.join(ROOT, n);
function init(dir) { ROOT = path.join(dir, 'archive'); fs.mkdirSync(ROOT, { recursive: true }); cache.clear(); idx = null; }

// ---- compact encoding: speaker/key tables + columnar rows, then brotli ----
function encode(s) {
  const lines = s.lines || [], keys = [];
  for (const l of lines) for (const k of Object.keys(l)) if (!keys.includes(k)) keys.push(k);
  const dict = [], di = new Map();
  const tok = (v) => { if (typeof v === 'string' && v.length <= 40) { if (!di.has(v)) { di.set(v, dict.length); dict.push(v); } return { $: di.get(v) }; } return v; };
  const rows = lines.map((l) => keys.map((k) => (k in l && l[k] !== undefined ? tok(l[k]) : { $m: 1 })));
  const { lines: _l, ...meta } = s;
  return { v: 1, meta, keys, dict, rows };
}
function decode(e) {
  const un = (v) => (v && typeof v === 'object' && '$' in v ? e.dict[v.$] : v);
  const lines = e.rows.map((r) => { const l = {}; e.keys.forEach((k, i) => { const v = r[i]; if (v && typeof v === 'object' && v.$m === 1) return; l[k] = un(v); }); return l; });
  return { ...e.meta, lines };
}
const pack = (obj, q = 9) => zlib.brotliCompressSync(Buffer.from(JSON.stringify(obj)), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: q, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: 1 << 20 } });
const unpack = (buf) => JSON.parse(zlib.brotliDecompressSync(crypt.open(buf, KEY)).toString('utf8'));
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (v[k] === undefined ? o : ((o[k] = canon(v[k])), o)), {}) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b)); // same content; key order does not matter

// ---- index ----
function loadIndex() {
  if (idx) return idx;
  try { idx = JSON.parse(fs.readFileSync(f('index.json'), 'utf8')); } catch { idx = { v: 1, sessions: {}, packs: {} }; }
  return idx;
}
function saveIndex() { fs.writeFileSync(f('index.tmp'), JSON.stringify(idx)); fs.renameSync(f('index.tmp'), f('index.json')); }
const kwOf = (lines) => { const { tok } = require('./memory'); const c = new Map(); for (const l of lines || []) for (const w of tok(l.fixed || l.text || '')) c.set(w, (c.get(w) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 220).map((x) => x[0]).join(' '); };
const stub = (s, pk) => ({ kw: kwOf(s.lines),
  id: s.id, title: s.title || 'Meeting', startedAt: s.startedAt, endedAt: s.endedAt || null, pack: pk, lineCount: (s.lines || []).length, people: s.people || [],
  notes: s.notes || null, entities: s.entities || [], briefId: s.briefId || null,
});
const monthOf = (iso) => String(iso).slice(0, 7);
const packFor = (iso, now, c) => ((now - Date.parse(iso)) / DAY >= c.yearDays + 30 ? String(iso).slice(0, 4) : monthOf(iso));

function readPack(name) {
  if (cache.has(name)) { const v = cache.get(name); cache.delete(name); cache.set(name, v); return v; }
  const p = f(name + '.mbz'); if (!fs.existsSync(p)) return null;
  const data = unpack(fs.readFileSync(p)); // { sessions: [encoded...] }
  cache.set(name, data); while (cache.size > 3) cache.delete(cache.keys().next().value);
  return data;
}
function writePackAtomic(name, sessions, q) {
  const enc = sessions.map(encode); let buf = pack({ v: 1, name, sessions: enc }, q); if (SEAL) buf = crypt.seal(buf, KEY);
  const tmp = f(name + '.tmp'); fs.writeFileSync(tmp, buf);
  const back = unpack(fs.readFileSync(tmp)); // verify: read it back and compare every meeting
  if (back.sessions.length !== sessions.length) throw new Error('verify failed: count');
  for (let i = 0; i < sessions.length; i++) if (!same(JSON.parse(JSON.stringify(decode(back.sessions[i]))), JSON.parse(JSON.stringify(sessions[i])))) throw new Error('verify failed: ' + sessions[i].id);
  fs.renameSync(tmp, f(name + '.mbz')); cache.delete(name); return buf.length;
}

/** Full meeting (with transcript) from the archive, or null. */
function get(id) {
  const st = loadIndex().sessions[id]; if (!st) return null;
  const p = readPack(st.pack); if (!p) return null;
  const e = p.sessions.find((x) => x.meta.id === id); return e ? decode(e) : null;
}
const stubs = () => Object.values(loadIndex().sessions);
const has = (id) => !!loadIndex().sessions[id];

/**
 * Move meetings into packs. deps: { sessions: [full session objects to archive], remove(id) }.
 * Existing packs are merged, never overwritten blindly. Returns { packed, packs, bytes }.
 */
function add(list, now = Date.now(), cfg = {}) {
  const c = { ...DEFAULTS, ...cfg }; const I = loadIndex(); const groups = new Map();
  for (const s of list) { const k = packFor(s.startedAt, now, c); (groups.get(k) || groups.set(k, []).get(k)).push(s); }
  const done = []; let bytes = 0;
  for (const [name, add2] of groups) {
    const old = readPack(name); const keep = old ? old.sessions.map(decode).filter((o) => !add2.some((n) => n.id === o.id)) : [];
    const all = [...keep, ...add2].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    bytes += writePackAtomic(name, all, name.length === 4 ? 11 : 9);
    for (const s of add2) { I.sessions[s.id] = stub(s, name); done.push(s.id); }
    I.packs[name] = { n: all.length, bytes: fs.statSync(f(name + '.mbz')).size };
  }
  saveIndex(); return { packed: done, packs: groups.size, bytes };
}
/** Fold month packs that have aged past a year into one yearly pack. */
function rollYears(now = Date.now(), cfg = {}) {
  const c = { ...DEFAULTS, ...cfg }; const I = loadIndex(); const moved = [];
  const months = Object.keys(I.packs).filter((k) => k.length === 7 && (now - Date.parse(k + '-28')) / DAY >= c.yearDays + 30);
  const byYear = {}; for (const m of months) (byYear[m.slice(0, 4)] ||= []).push(m);
  for (const [y, ms] of Object.entries(byYear)) {
    const all = []; for (const m of ms) { const p = readPack(m); if (p) all.push(...p.sessions.map(decode)); }
    const old = readPack(y); const keep = old ? old.sessions.map(decode).filter((o) => !all.some((n) => n.id === o.id)) : [];
    const merged = [...keep, ...all].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    writePackAtomic(y, merged, 11);
    for (const s of all) I.sessions[s.id] = { ...I.sessions[s.id], pack: y };
    I.packs[y] = { n: merged.length, bytes: fs.statSync(f(y + '.mbz')).size };
    saveIndex(); // index points at the year pack before the month packs are removed
    for (const m of ms) { try { fs.unlinkSync(f(m + '.mbz')); } catch {} delete I.packs[m]; cache.delete(m); moved.push(m); }
  }
  if (moved.length) saveIndex(); return moved;
}
const info = () => { const I = loadIndex(); let bytes = 0; for (const p of Object.values(I.packs)) bytes += p.bytes; return { packs: Object.keys(I.packs).length, meetings: Object.keys(I.sessions).length, bytes }; };
/** Drop one meeting for good (user-requested delete). */
function remove(id) {
  const I = loadIndex(); const st = I.sessions[id]; if (!st) return false;
  const p = readPack(st.pack); const rest = p.sessions.map(decode).filter((x) => x.id !== id);
  if (rest.length) { writePackAtomic(st.pack, rest, st.pack.length === 4 ? 11 : 9); I.packs[st.pack] = { n: rest.length, bytes: fs.statSync(f(st.pack + '.mbz')).size }; }
  else { try { fs.unlinkSync(f(st.pack + '.mbz')); } catch {} delete I.packs[st.pack]; cache.delete(st.pack); }
  delete I.sessions[id]; saveIndex(); return true;
}
module.exports = { configure, init, add, get, has, stubs, rollYears, info, remove, encode, decode, DEFAULTS, _reset: () => { cache.clear(); idx = null; } };
