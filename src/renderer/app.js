const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LANGS = ['English','Tamil','Hindi','Telugu','Malayalam','Kannada','Bengali','Marathi','Gujarati','Punjabi','Urdu','Spanish','French','German','Portuguese','Italian','Dutch','Russian','Arabic','Turkish','Chinese','Japanese','Korean','Indonesian','Vietnamese','Thai','Swahili'];
document.body.classList.add('platform-' + mb.platform);

let S = {}, lines = [], running = false, captures = [], session = null, seq = 0, pendingStt = 0, interview = false, sttReady = false;
let spkCount = 0, spkNames = {}, saveTimer = null, practiceRec = null, practiceHistory = [], replyBusy = 0, overlay = false, paused = false, assembler = null, profile = { card: '', facts: [] };

// ---------- helpers ----------
let statusTimer = null;
function status(t, bad, sticky) {
  const e = $('#status'); e.innerHTML = t ? `<span>${esc(t)}</span><button class="x" aria-label="Dismiss">\u00d7</button>` : ''; e.classList.toggle('show', !!t); e.classList.toggle('bad', !!bad);
  clearTimeout(statusTimer); if (t && !sticky && !bad) statusTimer = setTimeout(() => status(''), 6000);
}
$('#status').addEventListener('click', (ev) => { if (ev.target.classList.contains('x')) status(''); });
const norm = (t) => (t || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
function sim(a, b) { const A = new Set(norm(a)), B = new Set(norm(b)); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); }
const initials = (n) => { if (n === 'You') return 'Me'; const m = /^Speaker\s*(\d+)/i.exec(n); if (m) return 'S' + m[1]; return n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '•'; };
function view(name) {
  document.querySelectorAll('#tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.t === name); if (b.dataset.t === name) b.querySelector('.dotb')?.remove(); });
  document.querySelectorAll('section').forEach((p) => p.classList.toggle('hidden', p.id !== 'v-' + name));
  { const t = document.querySelector(`#tabs button[data-t="${name}"] span`); if ($('#pageTitle')) $('#pageTitle').textContent = t ? t.textContent : (name === 'notes' ? 'Summary' : name); }
  if (name === 'memory') { refreshDocs(); refreshProfile(); refreshHistory(); refreshVoices(); } if (name === 'prepare') refreshBriefs(); if (name === 'live') showLast();
}
function dot(name) { const b = document.querySelector(`#tabs button[data-t="${name}"]`); if (b && !b.classList.contains('on') && !b.querySelector('.dotb')) b.insertAdjacentHTML('beforeend', '<span class="dotb"></span>'); }
function popAt(x, y, html, w = 300) {
  const p = $('#pop'); p.innerHTML = html; p.style.width = w + 'px'; p.classList.remove('hidden');
  p.style.left = Math.max(8, Math.min(x, innerWidth - w - 12)) + 'px'; p.style.top = Math.max(8, Math.min(y + 14, innerHeight - 200)) + 'px';
}

// ---------- who is speaking ----------
let roomMode = false;
const nameOf = (l) => (l.stream === 'mic' ? 'You' : l.spk != null && (spkCount >= 2 || spkNames[l.spk] || roomMode) ? (spkNames[l.spk] || `Speaker ${l.spk + 1}`) : 'Them');
const colorOf = (l) => (l.stream === 'mic' ? 'c0' : 'c' + (1 + ((spkCount >= 2 && l.spk != null ? l.spk : 0) % 7)));

// ---------- transcript rendering ----------
function lineBody(l) {
  const text = l.fixed || l.text;
  const termWords = new Set(); (l.terms || []).forEach((t) => norm(t.term).forEach((w) => termWords.add(w)));
  let wi = -1;
  const words = text.split(/(\s+)/).map((tok) => {
    if (!tok || /^\s+$/.test(tok)) return tok;
    wi++; const n = norm(tok)[0]; const isT = n && termWords.has(n);
    return `<span class="w${isT ? ' term' : ''}" data-i="${wi}" data-w="${esc(tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))}">${esc(tok)}</span>`;
  }).join('');
  const same = l.translation && l.translation.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === text.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const tr = !l.analyzed ? (l.prov ? `<div class="prov">${esc(l.prov)}</div>` : '<div class="refining">refining…</div>') : (l.translation && !same ? `<div class="tr">${esc(l.translation)}</div>` : '');
  return `<div class="orig">${words}</div>${tr}`;
}
function renderLine(l) {
  let el = document.getElementById('l' + l.id);
  const name = nameOf(l), time = new Date(l.ts || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const html = `<div class="avatar ${colorOf(l)}">${esc(initials(name))}</div><div class="mbody"><div class="mmeta"><span class="name" title="Click to say who this is. I will remember the voice." data-spk="${l.stream === 'sys' && l.spk != null && spkCount >= 2 ? l.spk : ''}">${esc(name)}</span><span>${time}</span>${l.lang ? `<span class="chip">${esc(l.lang)}</span>` : ''}${l.stream === 'sys' ? `<button class="reply-btn" data-ans="${l.id}">Draft reply</button>` : ''}</div>${lineBody(l)}</div>`;
  if (!el) {
    el = document.createElement('div'); el.className = 'msg'; el.id = 'l' + l.id;
    const box = $('#transcript'); const empty = box.querySelector('.empty'); if (empty) empty.remove();
    const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 100;
    box.appendChild(el); while (box.children.length > 400) box.removeChild(box.firstChild);
    if (stick) box.scrollTop = box.scrollHeight;
  }
  el.innerHTML = html;
}
function renderAll() { const t0 = performance.now(); $('#transcript').innerHTML = ''; lines.forEach(renderLine); if (typeof uiPerf !== 'undefined') { uiPerf.render.push(performance.now() - t0); if (uiPerf.render.length > 120) uiPerf.render.shift(); } }
function renderGhosts(open) {
  const g = $('#ghosts'); g.innerHTML = '';
  for (const o of open.values()) {
    const l = { stream: o.stream, spk: o.spk, ts: Date.now() };
    g.insertAdjacentHTML('beforeend', `<div class="msg ghost"><div class="avatar ${colorOf(l)}">${esc(initials(nameOf(l)))}</div><div class="mbody"><div class="mmeta"><span class="name">${esc(nameOf(l))}</span></div><div class="orig">${esc(o.text)}</div>${provBuf.get(o.key) ? `<div class="prov">${esc(provBuf.get(o.key))}</div>` : ''}</div></div>`);
  }
  if (livePartial) { const l = { stream: livePartial.stream, spk: null, ts: Date.now() }; g.insertAdjacentHTML('beforeend', `<div class="msg ghost"><div class="avatar ${colorOf(l)}">${esc(initials(nameOf(l)))}</div><div class="mbody"><div class="mmeta"><span class="name">${esc(nameOf(l))}</span></div><div class="orig">${esc(livePartial.text)}</div></div></div>`); }
  const box = $('#transcript'); if (box.scrollTop + box.clientHeight >= box.scrollHeight - 140) box.scrollTop = box.scrollHeight;
  $('#capline').textContent = [...open.values()].map((o) => o.text).join(' · ') || (livePartial && livePartial.text) || $('#capline').dataset.last || '';
}

// ---------- audio -> text -> sentences -> understanding ----------
const provBuf = new Map(); // instant English per speaker while a sentence is still being assembled
function newAssembler() {
  assembler = new Assembler({ onPartial: () => renderGhosts(assembler.open), onCommit: (c) => { renderGhosts(assembler.open); commit(c); } });
}
let livePartial = null, partialBusy = false, partialHold = 0, segSeq = 0;
async function onPartial(label, audio) { // words appear while the person is still speaking; the final text replaces them
  if (!running || partialBusy || pendingStt > 0 || Date.now() < partialHold) return;
  partialBusy = true; const my = segSeq;
  try {
    const r = await mb.call('stt:transcribe', { audio, model: S.whisper, partial: true });
    if (r.skipped) { partialHold = Date.now() + 4000; return; }
    if (my !== segSeq) return; // the phrase ended while this was being worked out: the final text is already on its way
    const text = (r.text || '').replace(/\s+/g, ' ').trim();
    livePartial = text ? { stream: label === 'Them' ? 'sys' : 'mic', text } : null; renderGhosts(assembler.open);
  } catch { partialHold = Date.now() + 4000; } finally { partialBusy = false; }
}
let soloChecked = false; // reset per meeting in start()
function relabel(labels) { // move earlier lines to the person the clustering now thinks said them
  let changed = false;
  for (const l of lines) { if (l.stream !== 'sys' || l.seg == null || l.userSet) continue; const nl = labels[l.seg]; if (nl != null && nl !== l.spk) { l.spk = nl; changed = true; } }
  if (changed) { clearTimeout(relabelT); relabelT = setTimeout(renderAll, 600); } // a long transcript is redrawn at most once in a while, never on every phrase
}
let relabelT = null;
var uiPerf = { lag: [], render: [] }; { let last = performance.now(); setInterval(() => { const n = performance.now(); uiPerf.lag.push(Math.max(0, n - last - 250)); if (uiPerf.lag.length > 240) uiPerf.lag.shift(); last = n; }, 250); }
const statOf = (x) => { if (!x.length) return null; const s = x.slice().sort((p, q) => p - q); return { n: s.length, avg: s.reduce((p, q) => p + q, 0) / s.length, p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))], max: s[s.length - 1] }; };
async function onSegment(label, audio, meta) {
  segSeq++; livePartial = null;
  const stream = label === 'Them' ? 'sys' : 'mic';
  pendingStt++; if (running) status(`Listening… ${pendingStt > 1 ? pendingStt + ' phrases being transcribed' : ''}`, false, true);
  try {
    const r = await mb.call('stt:transcribe', { audio, model: S.whisper, embed: stream === 'sys', snrDb: meta && meta.snrDb, instant: S.instantTranslate !== false && S.target === 'English' });
    if (r.names) { let ch = false; for (const k in r.names) if (spkNames[k] !== r.names[k]) { spkNames[k] = r.names[k]; ch = true; } if (ch) renderAll(); }
    if (r.count && r.count !== spkCount) { const was = spkCount; spkCount = r.count; if (was < 2 && spkCount >= 2) renderAll(); if (spkCount > was && was >= 1 && !(r.names && r.names[spkCount - 1])) status('A new voice joined. Click their name in the transcript to tell me who it is.', false, true); }
    if (r.speedNote) status(r.speedNote, false, true);
    if (r.labels && stream === 'sys') relabel(r.labels); // clustering refines earlier lines as it hears more of each voice
    const text = (r.text || '').replace(/\s+/g, ' ').trim();
    if (!soloChecked && lines.length >= 4 && running) { soloChecked = true; $('#soloHint').classList.toggle('hidden', captures.length > 1 || roomMode); }
    if (!text || (text.split(' ').length < 2 && text.length < 4)) return;
    if (stream === 'mic' && script.active) scriptHear(text);
    const spk = stream === 'sys' ? r.speaker : null;
    const key = stream === 'mic' ? 'mic' : 'sys:' + (spk == null ? 'x' : spk);
    if (r.english) provBuf.set(key, Assembler.join(provBuf.get(key) || '', r.english));
    assembler.add({ key, who: stream, stream, text, spk, seg: stream === 'sys' ? r.seg : null });
  } catch (e) { status('Speech error: ' + e.message, true); }
  finally { pendingStt--; if (!pendingStt && running) status('Listening…', false, true); }
}
let ivTimer = null;
function commit(c) {
  c.text = Assembler.dedupe(c.text); if (!c.text) return;
  const now = Date.now();
  const dupe = lines.slice(-6).some((x) => now - x.ts < 8000 && norm(x.text).join(' ') === norm(c.text).join(' ') && (x.stream === c.stream || sim(x.text, c.text) > 0.9));
  if (dupe && norm(c.text).length >= 3) return; // same words again within seconds: a repeat or an echo, not a new line
  const other = lines.filter((x) => x.stream !== c.stream && now - x.ts < 9000);
  if (c.stream === 'mic' && other.some((x) => sim(x.fixed || x.text, c.text) > 0.55)) return; // mic bleed from speakers
  if (c.stream === 'sys') lines.filter((x) => x.stream === 'mic' && now - x.ts < 9000 && sim(x.fixed || x.text, c.text) > 0.55).forEach((x) => { lines = lines.filter((y) => y !== x); document.getElementById('l' + x.id)?.remove(); });
  const spk = c.stream === 'sys' ? c.spk : null;
  const l = { id: ++seq, stream: c.stream, spk, seg: c.stream === 'sys' ? c.seg : null, text: c.text, ts: now, t: new Date().toISOString(), analyzed: false, terms: [], prov: provBuf.get(c.key) || '' };
  provBuf.delete(c.key);
  lines.push(l); renderLine(l); $('#capline').dataset.last = c.text;
  clearTimeout(ivTimer); ivTimer = setTimeout(() => mb.call('interview:check', { lines: lines.slice(-60).map((x) => ({ text: x.fixed || x.text })) }).then((v) => { interview = !!v; $('#interviewBanner').classList.toggle('hidden', !interview); }).catch(() => {}), 700);
  enqueue(l); liveFeed(l);
}
const aq = []; let aRun = 0; const QRE = /\?\s*$|^(what|why|how|who|when|where|which|can|could|would|should|do|does|did|is|are|will|tell|explain|describe)\b/i;
// ---- live: promises and decisions as they are said, and numbers that clash with the record ----
let liveFlags = [], liveItems = [], intelOpen = false;
async function liveFeed(l, over) { // over: the English translation of a non-English line, fed as its own line so promises and numbers are caught in any language
  try {
    const r = await mb.call('live:feed', { sessionId: session && session.id, briefId: S.activeBrief, line: { id: over ? l.id + 't' : l.id, text: over || l.text, stream: l.stream, ts: l.ts }, who: nameOf(l) });
    if (r.flags.length) liveFlags = [...r.flags.map((f) => ({ ...f, k: Math.random().toString(36).slice(2) })), ...liveFlags].slice(0, 5);
    liveItems = r.all || liveItems; drawIntel();
  } catch {}
}
function drawIntel() {
  const box = $('#liveIntel'); const items = liveItems.filter((i) => i.status !== 'dismissed'); const open = items.length > 0 || liveFlags.length > 0;
  box.classList.toggle('hidden', !open); if (!open) return;
  const kind = { action: 'Promise', decision: 'Decision', question: 'Open question' };
  box.innerHTML = liveFlags.map((f) => `<div class="lf ${f.severity === 'warn' ? 'w' : ''}"><span>${esc(f.message)}</span><button data-lfx="${f.k}" title="Dismiss">×</button></div>`).join('')
    + (items.length ? `<div class="lc"><button class="lch" data-lcopen>${intelOpen ? '▾' : '▸'} Captured as you talk (${items.length})</button>${intelOpen ? items.map((i) => `<div class="li ${i.status === 'confirmed' ? 'ok' : ''}"><span><b>${esc(kind[i.kind] || i.kind)}</b> ${i.kind === 'action' ? esc(i.who) + ': ' : ''}${esc(i.what)}${i.whenText ? ` <small>${esc(i.whenText)}</small>` : ''}</span><button data-lc="confirm" data-id="${esc(i.id)}" title="Keep">✓</button><button data-lc="dismiss" data-id="${esc(i.id)}" title="Remove">×</button></div>`).join('') : ''}</div>` : '');
}
document.addEventListener('click', async (e) => {
  const x = e.target.closest('[data-lfx]'); if (x) { liveFlags = liveFlags.filter((f) => f.k !== x.dataset.lfx); drawIntel(); return; }
  if (e.target.closest('[data-lcopen]')) { intelOpen = !intelOpen; drawIntel(); return; }
  const b = e.target.closest('[data-lc]'); if (!b) return;
  try { liveItems = await mb.call('live:act', { sessionId: session && session.id, op: b.dataset.lc, id: b.dataset.id }); drawIntel(); } catch {}
});
function enqueue(l) {
  if (l.stream === 'sys' && QRE.test(l.text)) aq.unshift(l); else aq.push(l);
  while (aq.length > 8) { const old = aq.shift(); old.analyzed = true; old.fixed = old.text; renderLine(old); } // fall behind gracefully: show raw text
  pump();
}
function pump() { while (aRun < 2 && aq.length) { const l = aq.shift(); aRun++; analyze(l).finally(() => { aRun--; pump(); }); } }
async function analyze(l) {
  try {
    const idx = lines.indexOf(l);
    const ctx = lines.slice(Math.max(0, idx - 4), idx).map((x) => `${nameOf(x)}: ${x.fixed || x.text}`).join('\n');
    const a = await mb.call('brain:analyze', { text: l.text, ctx });
    Object.assign(l, { lang: a.lang, code: a.code, translation: a.translation, terms: a.terms || [], fixed: a.fixed || l.text, question: !!a.question, analyzed: true }); if (a.code && a.code !== 'en' && a.translation && a.translation.trim().length > 8) liveFeed(l, a.translation.trim());
    renderLine(l); (l.terms || []).forEach(() => {});
    if (l.stream === 'sys' && l.question && S.autoAnswer && !S.transcribeOnly && !interview && replyBusy < 2) ask(l.fixed || l.text, { auto: true });
  } catch (e) { l.analyzed = true; renderLine(l); status(e.message, true); }
}

// ---------- reply cards ----------
function beatsFromPartial(t) { // reads the "beats" array out of streaming JSON so text appears as it is written
  const i = /"beats"\s*:\s*\[/.exec(t || ''); if (!i) return [];
  const src = t.slice(i.index + i[0].length), out = []; let cur = null, esc_ = false;
  for (let k = 0; k < src.length; k++) {
    const ch = src[k];
    if (cur !== null) { if (esc_) { cur += ch === 'n' ? ' ' : ch; esc_ = false; } else if (ch === '\\') esc_ = true; else if (ch === '"') { out.push(cur); cur = null; } else cur += ch; }
    else if (ch === '"') cur = ''; else if (ch === ']') break;
  }
  if (cur !== null) out.push(cur); return out;
}
function emphasise(html, key) {
  for (const k of key || []) { if (!k || k.length < 3) continue; const re = new RegExp(escRe(esc(k)), 'i'); html = html.replace(re, (m) => (m.includes('<') ? m : `<b>${m}</b>`)); }
  return html;
}
function highlight(text, vocab, key) {
  let html = emphasise(esc(text), key);
  for (const v of vocab || []) { const re = new RegExp('\\b' + escRe(esc(v.word)) + '\\b', 'i'); html = html.replace(re, (m) => `<span class="v" data-m="${esc(v.meaning)}">${m}</span>`); }
  return html;
}
function replyHtml(r) {
  if (r.kind === 'recall') return `<div class="rlabel">FROM YOUR MEETINGS · ${esc(String(r.recall || '').toUpperCase())}</div><p class="say" style="font-size:16px;white-space:pre-wrap">${esc(r.text)}</p>`;
  if (r.kind === 'blocked') return `<div class="rlabel" style="color:var(--warn)">DRAFTING IS OFF</div><p class="say" style="font-size:15px">${esc(r.say)}</p>`;
  const tags = [r.usedBrief ? 'from your meeting brief' : '', r.usedMemory && !r.usedBrief ? 'from your profile' : '', r.usedWeb ? 'checked the web' : ''].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
  const beats = (r.beats && r.beats.length ? r.beats : [r.say]).map((b) => `<p class="beat">${highlight(b, r.vocab, r.key)}</p>`).join('');
  const words = (r.say || '').split(/\s+/).filter(Boolean).length;
  const pts = r.points && r.points.length ? `<div class="sect"><b>Behind it</b><ul>${r.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : '';
  const push = r.push ? `<div class="sect"><b>If they push</b><br>${esc(r.push)}</div>` : '';
  const miss = r.missing && r.missing.length ? `<div class="miss">${r.missing.map((m, i) => `<button class="mchip" data-miss="${i}">+ ${esc(m)}</button>`).join('')}</div><div class="teach hidden"><textarea rows="3" placeholder="Write it as a full sentence, with real numbers if you have them"></textarea><div class="row"><button class="btn sm pri" data-savefact="1">Save and redo the reply</button></div></div>` : '';
  const hint = r.needsProfile ? `<div class="sect" style="color:var(--warn)">I don't know you yet. Open Prepare or Memory and tell me about the meeting and about you.</div>` : '';
  return `<div class="rlabel">SAY THIS</div><div class="beats">${beats}</div><div class="rmeta"><span>${words} words · about ${Math.max(5, Math.round(words / 2.4))} seconds</span><span class="tags" style="margin:0">${tags}</span></div>${hint}${miss}${push || pts ? `<details class="more"><summary>Backup and notes</summary>${push}${pts}</details>` : ''}<div class="refine">${['Shorter', 'More detail', 'Simpler words', 'More formal', 'More confident'].map((x) => `<button class="qbtn" data-refine="${x}">${x}</button>`).join('')}<button class="qbtn" data-copy="1">Copy</button></div>`;
}
async function ask(question, opts = {}) {
  question = (question || '').trim(); if (!question) return;
  const list = $('#replies'); if (list.querySelector('p.hint')) list.innerHTML = '';
  list.querySelectorAll('.reply:not(.old)').forEach((c) => { if (!opts.card) c.classList.add('old'); });
  const card = opts.card || document.createElement('article'); card.className = 'reply'; card.dataset.q = question;
  card.innerHTML = `<div class="rctx">${opts.auto ? 'They said' : 'You asked'} · ${esc(question)}</div><div class="rlabel">${opts.refine ? 'REWRITING…' : 'THINKING…'}</div><div class="beats stream"></div>`;
  if (!opts.card) list.prepend(card); list.scrollTop = 0; if (opts.auto) dot('live');
  const reqId = 'r' + Date.now() + Math.random().toString(36).slice(2, 5); card.dataset.req = reqId; replyBusy++;
  try {
    const r = await mb.call('brain:answer', { question, lines: lines.slice(-600).map((l) => ({ who: nameOf(l), text: l.text, fixed: l.fixed })), reqId, sessionId: session && session.id, refine: opts.refine, previous: opts.previous });
    card.dataset.say = (r.beats && r.beats.length ? r.beats.join(' ') : (r.say || r.text || '')); card.dataset.kind = r.kind;
    card.innerHTML = `<div class="rctx">${opts.auto ? 'They said' : 'You asked'} · ${esc(question)}</div>` + replyHtml(r);
    card._r = r;
  } catch (e) { card.innerHTML = `<div class="rctx">${esc(question)}</div><p class="say" style="font-size:15px;color:var(--bad)">Could not draft a reply: ${esc(e.message)}</p>`; }
  finally { replyBusy--; }
}
const pendingDelta = new Map(); let deltaRaf = 0;
mb.onDelta(({ reqId, text }) => {
  pendingDelta.set(reqId, text);
  if (deltaRaf) return;
  deltaRaf = requestAnimationFrame(() => {
    deltaRaf = 0;
    for (const [id, t] of pendingDelta) {
      const ab = document.querySelector(`[data-askreq="${id}"] .am-text`); if (ab) { ab.innerHTML = esc(t).replace(/\n/g, '<br>'); const m = $('#askMsgs'); m.scrollTop = m.scrollHeight; continue; }
      const c = document.querySelector(`.reply[data-req="${id}"] .beats.stream`); if (!c) continue;
      const bs = beatsFromPartial(t); if (!bs.length) continue;
      c.innerHTML = bs.map((b) => `<p class="beat">${esc(b)}</p>`).join(''); c.previousElementSibling.textContent = 'SAY THIS';
    }
    pendingDelta.clear();
  });
});

$('#replies').addEventListener('click', async (e) => {
  const card = e.target.closest('.reply'); if (!card) return;
  const t = e.target;
  if (t.dataset.refine) return ask(card.dataset.q, { card, refine: t.dataset.refine, previous: card.dataset.say });
  if (t.dataset.copy) { try { await navigator.clipboard.writeText(card.dataset.say || ''); t.textContent = 'Copied'; setTimeout(() => (t.textContent = 'Copy'), 1200); } catch {} return; }
  if (t.dataset.miss != null) { const box = card.querySelector('.teach'); box.classList.remove('hidden'); box.querySelector('textarea').placeholder = (card._r.missing[+t.dataset.miss] || '') + '. Write it as a full sentence.'; box.querySelector('textarea').focus(); return; }
  if (t.dataset.savefact) {
    const ta = card.querySelector('.teach textarea'); const text = ta.value.trim(); if (text.length < 8) return;
    try { await mb.call('profile:addFact', { text }); status('Remembered.'); ask(card.dataset.q, { card, refine: 'Use the new fact I just taught you naturally', previous: card.dataset.say }); } catch (er) { status(er.message, true); }
    return;
  }
  const v = t.closest('.v'); if (v) { const r = v.getBoundingClientRect(); popAt(r.left, r.bottom, `<b>${esc(v.textContent)}</b><br>${esc(v.dataset.m)}`, 280); e.stopPropagation(); }
});
$('#askForm').onsubmit = (e) => { e.preventDefault(); const v = $('#askBox').value; $('#askBox').value = ''; ask(v); };
$('#quick').onclick = (e) => { const q = e.target.dataset.q; if (q) ask(q); };

// ---------- clicks on the transcript: meanings, speaker rename, draft reply ----------
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (!t.closest('#pop') && !t.closest('#gear') && !t.closest('#settings') && !t.closest('.v')) { $('#pop').classList.add('hidden'); $('#settings').classList.add('hidden'); }
  const a = t.closest('[data-ans]');
  if (a) { const l = lines.find((x) => x.id == a.dataset.ans); if (l) ask(l.fixed || l.text, { auto: true }); return; }
  const nm = t.closest('.name');
  if (nm && nm.dataset.spk !== '' && nm.dataset.spk != null) {
    const r = nm.getBoundingClientRect(); const idx = +nm.dataset.spk;
    popAt(r.left, r.bottom, `<b>Who is this?</b><input id="spkIn" placeholder="Name, then Enter" value="${esc(spkNames[idx] || '')}" style="margin-top:8px"><small class="hint" style="display:block;margin-top:6px">I will remember this voice next time.</small>`, 240);
    const inp = $('#spkIn'); inp.focus(); inp.onkeydown = (ev) => { if (ev.key === 'Enter') { spkNames[idx] = inp.value.trim(); mb.call('speaker:name', { idx, name: spkNames[idx] }).catch(() => {}); $('#pop').classList.add('hidden'); renderAll(); status(spkNames[idx] ? `Got it. I will recognise ${spkNames[idx]}'s voice in future meetings.` : 'Name removed.'); } };
    return;
  }
  const df = t.closest('[data-def]'); if (df && defCtx) { defineAt(defCtx.w, { term: df.dataset.def }); return; }
  const om = t.closest('[data-mopen]'); if (om) { $('#pop').classList.add('hidden'); openSummary(om.dataset.mopen, 'memory'); return; }
  const w = t.closest('.w'); if (!w) return;
  defineAt(w, {});
});
// Clicking a word explains the WHOLE thing it belongs to (full name, company, multi-word term), using the sentence,
// the lines around it and what earlier meetings said. The local part (the words it covers, earlier mentions) shows at once.
let defCtx = null, defSeq = 0;
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };
function markSpan(lineEl, from, to) { lineEl.querySelectorAll('.w.sel').forEach((e) => e.classList.remove('sel')); lineEl.querySelectorAll('.w').forEach((e) => { const k = +e.dataset.i; if (k >= from && k <= to) e.classList.add('sel'); }); }
function defHtml(d, state) {
  const chips = [];
  if (d.likely) chips.push(`<button class="dchip" data-def="${esc(d.likely)}">${esc(d.likely)}</button>`);
  for (const o of d.options || []) chips.push(`<button class="dchip" data-def="${esc(o)}">${esc(o)}</button>`);
  for (const p of d.parts || []) chips.push(`<button class="dchip" data-def="${esc(p.text)}" title="${esc(p.meaning)}">${esc(p.text)}</button>`);
  for (const a of d.alternatives || []) chips.push(`<button class="dchip alt" data-def="${esc(a.phrase)}" title="${esc(a.meaning)}">or ${esc(a.phrase)}</button>`);
  const memo = (d.mem || []).length ? `<div class="dmem"><b>Earlier in your meetings${d.meetingsCount > 1 ? ` (${d.meetingsCount})` : ''}</b>${d.mem.slice(0, 3).map((m) => `<button class="dm" data-mopen="${esc(m.sid)}"><span>${esc(fmtDay(m.at))} · ${esc(m.title)}</span><em>${esc((m.who ? m.who + ': ' : '') + m.text)}</em></button>`).join('')}</div>` : '';
  const body = state === 'loading' ? '<span class="hint">explaining…</span>' : `${d.inContext ? `<div class="dctx">${esc(d.inContext)}</div>` : ''}<div>${esc(d.meaning || d.knownMeaning || '')}</div>${d.who ? `<div class="dwho">${esc(d.who)}</div>` : ''}${d.memory ? `<div class="dsum">${esc(d.memory)}</div>` : ''}`;
  return `<div class="dh"><b>${esc(d.phrase || d.word)}</b>${d.kind && state !== 'loading' ? `<span class="dk">${esc(d.kind)}</span>` : ''}</div>${body}${memo}${chips.length ? `<div class="dchips">${chips.join('')}</div>` : ''}${d.sure === false ? '<small class="hint">I am not fully sure. Tap an option above.</small>' : ''}`;
}
async function defineAt(w, { term }) {
  const lineEl = w.closest('.msg'); const idx = lines.findIndex((x) => 'l' + x.id === lineEl.id); const l = lines[idx]; if (!l) return;
  const i = +w.dataset.i; if (!w.dataset.w) return;
  const my = ++defSeq, rc = w.getBoundingClientRect(); defCtx = { w };
  const text = l.fixed || l.text, body = (x) => (x ? x.fixed || x.text : '');
  const args = { line: text, i, prev: lines.slice(Math.max(0, idx - 3), idx).map(body), next: lines.slice(idx + 1, idx + 3).map(body), terms: l.terms || [], term: term || '', sid: session && session.id };
  let loc = null; try { loc = await mb.call('brain:defineLocal', args); } catch {}
  if (my !== defSeq) return;
  if (loc) { markSpan(lineEl, loc.from, loc.to); popAt(rc.left, rc.bottom, defHtml(loc, 'loading'), 340); } else popAt(rc.left, rc.bottom, `<b>${esc(w.dataset.w)}</b><br><span class="hint">explaining…</span>`, 340);
  try { const d = await mb.call('brain:define', args); if (my !== defSeq) return; markSpan(lineEl, d.from, d.to); popAt(rc.left, rc.bottom, defHtml(d, 'done'), 340); }
  catch (er) { if (my === defSeq) popAt(rc.left, rc.bottom, (loc ? defHtml(loc, 'done') : '') + `<small class="hint">${esc(er.message)}</small>`, 340); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#pop').classList.add('hidden'); $('#settings').classList.add('hidden'); } });

// ---------- session control ----------
const setModeUI = (room) => { $('#roomChk').checked = !!room; $('#roomN').classList.toggle('hidden', !room); document.querySelectorAll('.modeOpt').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.room === '1') === !!room))); };
document.querySelectorAll('.modeOpt').forEach((b) => { b.onclick = () => setModeUI(b.dataset.room === '1'); });
const openConsent = () => { setModeUI(!!S.roomMode); $('#consentChk').checked = false; $('#consentGo').disabled = true; $('#consent').classList.remove('hidden'); };
let pickSel = '';
const whenLbl = (w) => { if (!w) return 'No time set'; const d = new Date(w); return isNaN(d) ? 'No time set' : dateLbl(d) + ', ' + timeLbl(d); };
function sortBriefs(list) {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const g = (b) => (b.when && Date.parse(b.when) >= t0 ? 0 : b.when ? 2 : 1);
  return [...list].sort((a, b) => g(a) - g(b) || (g(a) === 0 ? Date.parse(a.when) - Date.parse(b.when) : g(a) === 2 ? Date.parse(b.when) - Date.parse(a.when) : (b.updatedAt || '') > (a.updatedAt || '') ? 1 : -1));
}
const metaLbl = (b) => `${whenLbl(b.when)}${b.files ? ` · ${b.files} document${b.files > 1 ? 's' : ''}` : ''}${b.ready ? ' · briefing ready' : ''}`;
async function openPick() {
  const list = sortBriefs(await mb.call('brief:list')); pickSel = '';
  $('#pickList').innerHTML = list.map((b) => `<button class="pickrow" data-id="${b.id}"><b>${esc(b.title)}</b><small>${esc(metaLbl(b))}</small></button>`).join('') + '<button class="pickrow" data-id="__new"><b>+ New meeting</b><small>Give it a name</small></button><button class="pickrow" data-id="__quick"><b>Quick meeting</b><small>Start now, no name needed</small></button>';
  $('#pickNew').classList.add('hidden'); $('#pickGo').style.display = 'none'; $('#pickMsg').textContent = ''; $('#pickUpd').value = ''; $('#pickDesc').value = ''; $('#pickName').value = '';
  $('#pick').classList.remove('hidden');
}
$('#pickList').onclick = (e) => {
  const r = e.target.closest('.pickrow'); if (!r) return; const id = r.dataset.id;
  document.querySelectorAll('.pickrow').forEach((x) => x.classList.toggle('on', x === r));
  if (id === '__new') { pickSel = '__new'; $('#pickNew').classList.remove('hidden'); $('#pickGo').style.display = ''; $('#pickName').focus(); return; }
  pickSel = id; $('#pickGo').onclick();
};
$('#pickCancel').onclick = () => $('#pick').classList.add('hidden');
$('#bStartThis').onclick = async () => {
  if (running) return; if ($('#bName').value.trim().length < 2) { $('#bMsg').textContent = 'Give the meeting a name first.'; $('#bName').focus(); return; }
  try { await persistBrief(); await saveSetting({ activeBrief: brief.id }); setBriefPill(); openConsent(); } catch (e) { $('#bMsg').textContent = e.message; }
};
$('#bSkip').onclick = () => { if (running) return; $('#startBtn').click(); };
$('#pickPrep').onclick = async () => {
  const n = $('#pickName').value.trim(); if (n.length < 2) { $('#pickMsg').textContent = 'Give the meeting a name.'; return; }
  const d = $('#pickDesc').value.trim(); brief = blank(); brief.name = n; brief.description = d || n; $('#bName').value = n; $('#bDesc').value = d; await persistBrief(); await saveSetting({ activeBrief: brief.id }); $('#briefPick').value = brief.id || ''; renderBrief(); $('#pick').classList.add('hidden'); view('prepare');
};
$('#pickName').onkeydown = (e) => { if (e.key === 'Enter') $('#pickGo').onclick(); };
$('#pickNone').onclick = async () => { $('#pick').classList.add('hidden'); brief = blank(); await saveSetting({ activeBrief: '' }); setBriefPill(); openConsent(); };
$('#pickGo').onclick = async () => {
  try {
    if (pickSel === '__quick') { $('#pickNone').click(); return; }
    if (pickSel === '__new') {
      const n = $('#pickName').value.trim(); if (n.length < 2) { $('#pickMsg').textContent = 'Give the meeting a name.'; return; }
      const d = $('#pickDesc').value.trim();
      brief = blank(); brief.name = n; brief.description = d || n; $('#bName').value = n; $('#bDesc').value = d; await persistBrief(); await saveSetting({ activeBrief: brief.id });
      mb.call('brief:generate', { id: brief.id }).then(async (b) => { brief = b; renderBrief(); }).catch(() => {});
    } else if (pickSel) {
      brief = await mb.call('brief:get', { id: pickSel }); await saveSetting({ activeBrief: brief.id });
      const u = $('#pickUpd').value.trim(); if (u.length >= 4) await addUpdate(u);
    }
    $('#briefPick').value = brief.id || ''; renderBrief(); $('#pick').classList.add('hidden'); openConsent();
  } catch (e) { $('#pickMsg').textContent = e.message; }
};
$('#startBtn').onclick = () => { if (running) $('#endAsk').classList.remove('hidden'); else if (paused) start(true); else openPick().catch((e) => status(e.message, true)); };
$('#endPause').onclick = () => { $('#endAsk').classList.add('hidden'); stop('pause'); };
$('#endDone').onclick = () => { $('#endAsk').classList.add('hidden'); stop('end'); };
$('#endKeep').onclick = () => $('#endAsk').classList.add('hidden');
$('#endBtn').onclick = () => { if (confirm('End this meeting? It is saved with its summary, and the next Start is a new meeting.')) endMeeting(); };
$('#consentChk').onchange = (e) => { $('#consentGo').disabled = !e.target.checked; };
$('#consentNo').onclick = () => $('#consent').classList.add('hidden');
$('#consentGo').onclick = () => { roomMode = $('#roomChk').checked; saveSetting({ roomMode }); showMode(); $('#consent').classList.add('hidden'); start(); };
function setLive(on) {
  $('#live').classList.toggle('on', on); $('#liveTxt').textContent = on ? 'Transcribing' : 'Ready';
  const b = $('#startBtn'); b.textContent = on ? 'Stop' : 'Start'; b.classList.toggle('stop', on); showMode();
}
const showMode = () => { const c = $('#modeChip'); c.classList.toggle('hidden', !running); c.textContent = roomMode ? 'In a room · switch' : 'Online call · switch'; };
$('#modeChip').onclick = async () => { // change between online and room without losing the meeting
  if (!running) return; captures.forEach((c) => c.stop()); captures = []; clearInterval(saveTimer); running = false;
  roomMode = !roomMode; await saveSetting({ roomMode }); await start(true); status(roomMode ? 'Room mode. Everyone on this microphone is split by voice.' : 'Online call mode. You and the other side are separate.', false, true);
};
async function start(resume) {
  try {
    if (!resume) { const u = await mb.call('usage:get'); if (u.blocked) { status('You have used your 10 free meetings this month. It resets next month. Open Account to see upgrade options.', true); $('#acct').classList.remove('hidden'); return; } }
    status('Opening microphone and system audio…', false, true);
    const mic = await openMic(); let sys = null;
    if (!roomMode) { try { sys = await openSystemAudio(); } catch (e) { status('Their side is not available (' + e.message + '). Transcribing your microphone only.', true); } }
    captures = []; soloChecked = false; if (!resume) { spkCount = 0; spkNames = (await mb.call('speaker:reset')) || {}; } const want = roomMode ? Math.max(0, Math.min(40, parseInt($('#roomCount').value, 10) || 0)) : 0; mb.call('speaker:expected', { n: want }).catch(() => {}); newAssembler();
    if (sys) { const c = new Capture('Them', sys, onSegment, null, { denoise: S.denoise !== false, onPartial }); await c.start(); captures.push(c); }
    // Room meeting: the one microphone hears everyone, so it is treated like the "other side" and split into voices.
    const m = new Capture(roomMode ? 'Them' : 'You', mic, onSegment, null, { denoise: S.denoise !== false, onPartial }); await m.start(); captures.push(m);
    if (!(resume && session)) session = { id: 's' + Date.now(), title: (brief && (brief.name || (brief.generated && brief.generated.title))) || 'Meeting ' + new Date().toLocaleString(), startedAt: new Date().toISOString(), lines: [], briefId: brief && brief.id };
    if (!(resume && session)) { lines = []; seq = 0; liveFlags = []; liveItems = []; intelOpen = false; try { drawIntel(); } catch {} interview = false; $('#interviewBanner').classList.add('hidden'); } renderAll(); $('#lastBar').classList.add('hidden'); shown = null; view('live'); paused = false; $('#endBtn').classList.add('hidden');
    running = true; setLive(true); showMode(); if (S.autoCompact !== false) setCompact(true); status(sttReady ? 'Listening…' : 'Loading the speech model (first run downloads it once)…', false, true);
    saveTimer = setInterval(autosave, 20000);
  } catch (e) { status('Could not start: ' + e.message, true); captures.forEach((c) => c.stop()); captures = []; }
}
function autosave() {
  if (!session) return;
  session.lines = lines.map((l) => ({ id: l.id, who: nameOf(l), text: l.text, fixed: l.fixed, lang: l.lang, translation: l.translation, terms: l.terms, t: l.t }));
  mb.call('session:save', session).catch(() => {});
}
async function stop(mode) {
  captures.forEach((c) => c.stop()); captures = []; running = false; clearInterval(saveTimer); setLive(false);
  if (mode === 'pause') {
    await new Promise((r) => setTimeout(r, 1200)); if (assembler) assembler.flushAll(); await new Promise((r) => setTimeout(r, 1500)); autosave();
    paused = true; $('#startBtn').textContent = 'Resume'; $('#endBtn').classList.remove('hidden'); $('#liveTxt').textContent = 'Paused'; status('Meeting paused. Press Resume to continue it, or End meeting to save it.');
    return;
  }
  await endMeeting();
}
async function saveNow() {
  if (!session) return; session.lines = lines.map((l) => ({ id: l.id, who: nameOf(l), text: l.text, fixed: l.fixed, lang: l.lang, translation: l.translation, terms: l.terms, t: l.t }));
  await mb.call('session:save', session).catch(() => {});
}
async function endMeeting() {
  paused = false; $('#endBtn').classList.add('hidden'); $('#startBtn').textContent = 'Start';
  await setCompact(false);
  await new Promise((r) => setTimeout(r, 1500)); if (assembler) assembler.flushAll(); await new Promise((r) => setTimeout(r, 2500)); await saveNow();
  // The meeting is over: the next Start is a new meeting, so the old name does not stay selected.
  const doneBrief = brief; brief = blank(); await saveSetting({ activeBrief: '' }); setBriefPill(); $('#briefPick').value = ''; renderBrief();
  const ended = session; session = null; if (!ended) { status(''); return; }
  ended.ended = true; ended.briefId = ended.briefId || (doneBrief && doneBrief.id); ended.endedAt = new Date().toISOString();
  view('live'); $('#lastBar').classList.remove('hidden'); $('#lastBar').innerHTML = '<span class="hint">Saving this meeting to Memory and writing the summary…</span>';
  session = ended; let n = null;
  const words = lines.reduce((a, l) => a + String(l.fixed || l.text || '').split(/\s+/).filter(Boolean).length, 0);
  if (lines.length >= 2 && words >= 25) n = await makeNotes(); // stores the summary on the session
  else if (session) { session.title = session.title && !/^Meeting\b/.test(session.title) ? session.title : 'Short recording'; }
  await saveNow(); shown = { ...ended, lines: ended.lines };
  let removed = false;
  if (n && n.summary) { const r = await mb.call('session:compact', { id: ended.id }).catch(() => ({ kept: true })); removed = !r.kept; }
  session = null; status(n ? 'Saved to Memory.' : 'Saved.'); lastEnded = ended.id; mb.call('update:state').then(showUpd).catch(() => {});
  status(!n && words < 25 ? 'That was too short to summarise, so it is saved as a short recording.' : removed ? 'Saved to Memory as a summary. The transcript stays here until you start a new meeting.' : 'Saved to Memory.');
}
async function makeNotes() {
  if (!lines.length) { $('#notes').innerHTML = '<p class="hint">Nothing transcribed yet.</p>'; return; }
  $('#notes').innerHTML = '<p class="hint">Writing notes…</p>';
  try {
    const n = await mb.call('brain:notes', { sessionId: (shown || session || {}).id, lines: lines.map((l) => ({ who: nameOf(l), text: l.text, fixed: l.fixed })) });
    if (session) { session.notes = n; session.title = n.title || session.title; session.endedAt = new Date().toISOString(); autosave(); }
    renderNotes(n); return n;
  } catch (e) { $('#notes').innerHTML = `<p class="hint">Could not write notes: ${esc(e.message)}</p>`; }
}
function renderNotes(n, meta) {
  const ul = (a) => (a && a.length ? `<ul>${a.map((x) => `<li>${esc(typeof x === 'string' ? x : x.who ? `${x.who}: ${x.what} ${x.when || ''}` : x.term ? `${x.term}: ${x.meaning}` : JSON.stringify(x))}</li>`).join('')}</ul>` : '<p class="hint">None</p>');
  $('#notes').innerHTML = `<h3 style="margin:8px 0 2px">${esc(n.title)}</h3>${meta ? `<p class="hint" style="margin:0 0 8px">${meta}</p>` : ''}<p>${esc(n.summary)}</p><h4>Key points</h4>${ul(n.keyPoints)}<h4>Decisions</h4>${ul(n.decisions)}<h4>Action items</h4>${ul(n.actionItems)}<h4>Open questions</h4>${ul(n.openQuestions)}<h4>New words</h4>${ul(n.newWords)}`;
  const cur = shown || session; if (cur && cur.id && n.summary) showS60(cur.id);
}
// 60-second read at the top of the notes: instant from the notes, upgraded by the AI a moment later.
async function showS60(id) {
  if (!id || !$('#notes')) return; const box = document.createElement('div'); box.id = 's60box'; box.className = 's60wrap'; $('#notes').prepend(box);
  const paint = (r, up) => { if ($('#s60box') !== box) return; box.innerHTML = `<div class="s60h"><b>60-second read</b><span class="hint">${r.words} words${up ? ' · improving…' : ''}</span><button class="btn sm" id="s60copy">Copy</button></div>${r.html}`; box.querySelector('#s60copy').onclick = async () => { await navigator.clipboard.writeText(r.text); status('60-second read copied.'); }; };
  try { const a = await mb.call('brain:s60', { id, ai: false }); paint(a, a.source === 'notes'); if (a.source === 'notes' && !a.archived && !(S && S.providerDown)) { const b = await mb.call('brain:s60', { id, ai: true }); paint(b, false); } } catch { if ($('#s60box') === box) box.remove(); }
}
$('#notesBtn').onclick = makeNotes;
$('#copyNotes').onclick = async () => { const t = $('#notes').innerText.trim(); if (!t) return status('No notes yet.', true); await navigator.clipboard.writeText(t); status('Notes copied. Paste them anywhere.'); };
$('#followBtn').onclick = async () => {
  const cur = shown || session; const out = $('#followOut'); if (!cur || !cur.id) return status('Open or finish a meeting first.', true);
  out.classList.remove('hidden'); out.innerHTML = '<p class="hint">Writing your follow-up…</p>';
  try { const r = await mb.call('email:followup', { sessionId: cur.id });
    out.innerHTML = `<label class="fl">Subject</label><input id="fuSub" value="${esc(r.subject || ('Follow-up: ' + (cur.title || '')))}" style="width:100%"><label class="fl">Email</label><textarea id="fuBody" rows="12" style="width:100%">${esc(r.body)}</textarea><div class="row" style="margin-top:8px"><button class="btn pri" id="fuCopy">Copy email</button><button class="btn" id="fuMail">Open in my mail app</button><span class="hint">Fill in any [check: …] parts before sending.</span></div>`;
    $('#fuCopy').onclick = async () => { await navigator.clipboard.writeText($('#fuSub').value + '\n\n' + $('#fuBody').value); status('Email copied.'); };
    $('#fuMail').onclick = () => mb.call('open:url', { url: 'mailto:?subject=' + encodeURIComponent($('#fuSub').value) + '&body=' + encodeURIComponent($('#fuBody').value) });
  } catch (e) { out.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
};

// ---------- overlay ----------
async function setCompact(on) { if (overlay === on) return; overlay = on; document.body.classList.toggle('overlay', on); $('#overlayBtn').classList.toggle('on', on); if (on) view('live'); await mb.call('win:overlay', { on }); }
$('#overlayBtn').onclick = () => setCompact(!overlay);
$('#opSlider').oninput = () => { const v = +$('#opSlider').value / 100; S.opacity = v; mb.call('settings:set', { opacity: v }); };

// ---------- memory / profile ----------
async function refreshProfile() {
  profile = await mb.call('profile:get');
  $('#brainCard').textContent = profile.card || 'Nothing yet. Press "Teach your brain" and answer a few questions, or add your resume and links below.';
  $('#profAt').textContent = profile.updatedAt ? 'Updated ' + new Date(profile.updatedAt).toLocaleString() : '';
  const facts = (profile.facts || []); if (facts.length) $('#brainCard').textContent += '\n\nTaught by you:\n' + facts.map((f) => '• ' + f.text).join('\n');
}
async function rebuild() {
  status('Building your brain card…', false, true); $('#rebuildBtn').disabled = true;
  try { await mb.call('profile:build'); status('Your brain card is ready.'); } catch (e) { status(e.message, true); }
  $('#rebuildBtn').disabled = false; refreshProfile();
}
$('#rebuildBtn').onclick = rebuild;
$('#teachBtn').onclick = () => $('#onboard').classList.remove('hidden');
$('#obLater').onclick = async () => { $('#onboard').classList.add('hidden'); await saveSetting({ onboarded: true }); };
$('#obSave').onclick = async () => {
  const v = (i) => $('#ob' + i).value.trim();
  const about = [['Who I am', v(1)], ['What I do and my best results', v(2)], ['Skills and tools', v(3)], ['How I like to come across', v(5)]].filter((x) => x[1]).map((x) => `${x[0]}: ${x[1]}`).join('\n');
  $('#obSave').disabled = true; $('#obSave').textContent = 'Building…';
  try {
    if (about) await saveSetting({ aboutMe: about });
    const links = v(4).split(/\s+/).filter((u) => /^https?:\/\//i.test(u)); const errs = [];
    for (const u of links) { try { await mb.call('kb:addUrl', { url: u }); } catch (e) { errs.push(e.message); } }
    await saveSetting({ onboarded: true }); $('#onboard').classList.add('hidden');
    await rebuild(); if (errs.length) status(errs[0], true);
    view('memory');
  } catch (e) { status(e.message, true); }
  $('#obSave').disabled = false; $('#obSave').textContent = 'Build my brain';
};
$('#factBtn').onclick = async () => { const t = $('#factBox').value; try { await mb.call('profile:addFact', { text: t }); $('#factBox').value = ''; status('Remembered.'); refreshProfile(); } catch (e) { status(e.message, true); } };
async function refreshBridge() { try { const b = await mb.call('bridge:info'); $('#bridgeCode').textContent = b.token; $('#bridgeOn').checked = b.on; $('#bridgeMsg').textContent = b.on ? (b.running ? 'Ready' : 'Starting…') : 'Off'; } catch {} }
$('#bridgeOn').onchange = async (e) => { await mb.call('bridge:set', { on: e.target.checked }); setTimeout(refreshBridge, 400); };
$('#bridgeReset').onclick = async () => { if (!confirm('Make a new code? The extension will need the new one.')) return; await mb.call('bridge:reset'); refreshBridge(); };
async function refreshUsage() {
  try { const u = await mb.call('memory:usage'); const kb = (n) => (n / 1024 < 1000 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
    $('#usage').textContent = `${u.rawSessions} recent meetings (${kb(u.sessionsBytes)}), ${u.archivedMeetings} older meetings packed in ${u.archivePacks} month/year files (${kb(u.archiveBytes)}), names ${kb(u.entityBytes)}, documents ${kb(u.knowledgeBytes)}. Nothing is ever deleted: after 30 days a meeting moves into a compressed monthly pack, after a year into a yearly pack. Every word stays searchable.`; } catch {}
}
async function refreshCal() {
  try {
    const c = await mb.call('calendar:status'); $('#calOff').classList.toggle('hidden', !c.connected && !c.count);
    $('#calBox').innerHTML = c.count ? `<b>${c.count} events</b> from ${c.source === 'feed' ? 'your calendar feed' : 'a file'}${c.syncedAt ? ', updated ' + esc(new Date(c.syncedAt).toLocaleString()) : ''}.${c.next.length ? '<ul style="margin:6px 0 0;padding-left:18px">' + c.next.map((e) => `<li>${esc(new Date(e.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))} · ${esc(e.title)}${e.people ? ' · ' + e.people + ' people' : ''}</li>`).join('') + '</ul>' : ''}` : 'No calendar connected.';
  } catch (e) { $('#calBox').textContent = e.message; }
}
const calDone = (r) => { status(`Calendar connected: ${r.count} events${r.briefs ? `, ${r.briefs} brief${r.briefs > 1 ? 's' : ''} prepared in Prepare` : ''}.`); refreshCal(); refreshBriefs && refreshBriefs(); };
$('#calGo').onclick = async () => { const url = $('#calUrl').value.trim(); if (!url) return status('Paste the private iCal address first.', true); status('Connecting…', false, true); try { calDone(await mb.call('calendar:connect', { url })); $('#calUrl').value = ''; } catch (e) { status(e.message, true); } };
$('#calFile').onclick = async () => { try { const r = await mb.call('calendar:importFile'); if (r) calDone(r); } catch (e) { status(e.message, true); } };
$('#calOff').onclick = async () => { await mb.call('calendar:disconnect'); status('Calendar disconnected.'); refreshCal(); };
async function refreshTrust() {
  refreshCal();
  try {
    const t = await mb.call('trust:info'); const L = (k) => (t.locked.includes(k) ? ' <b>(set by your company)</b>' : '');
    const prov = { cli: 'your own Claude sign-in', anthropic: 'your Anthropic key', openai: t.baseUrl ? 'your OpenAI-compatible endpoint (' + esc(t.baseUrl) + ')' : 'an OpenAI-compatible endpoint', codex: 'your ChatGPT sign-in' }[t.provider] || t.provider;
    $('#trustBox').innerHTML = `${t.org ? `<p><b>${esc(t.org)}</b> manages this app.</p>` : ''}<ul style="margin:0;padding-left:18px;line-height:1.7"><li><b>Audio never leaves this computer.</b> Speech is turned into text on this machine.</li><li>Only text goes to the AI, through ${prov}${t.providerLocked ? ' <b>(set by your company)</b>' : ''}. Last 30 days: ${t.audit.calls} requests, ${Math.round(t.audit.chars / 1000)}k characters sent, ${t.audit.failed} failed. The log holds no content.</li><li>Web search for questions: <b>${t.webSearch ? 'on' : 'off'}</b>${L('allowWeb')}</li><li>Anonymous usage counts (no text, no audio): <b>${t.telemetry ? 'on' : 'off'}</b>${L('telemetry')}</li><li>Automatic updates: <b>${t.autoUpdate ? 'on' : 'off'}</b>${L('autoUpdate')}</li><li>Keep meetings for: <b>${t.retentionDays ? t.retentionDays + ' days, then deleted' : 'as long as you want'}</b>${L('retentionDays')}</li><li>Meetings and names stay on this computer. Nothing is uploaded.</li></ul>`;
    const c = $('#encArc'); c.checked = t.encryptArchive; c.disabled = t.locked.includes('encryptArchive') || !t.encryptAvailable; if (!t.encryptAvailable) c.parentElement.title = 'This computer cannot protect the key, so encryption is unavailable.';
  } catch (e) { $('#trustBox').textContent = e.message; }
}
$('#encArc').onchange = async (e) => { await saveSetting({ encryptArchive: e.target.checked }); refreshTrust(); status(e.target.checked ? 'New archive files will be encrypted.' : 'New archive files will not be encrypted. Existing encrypted files still open.'); };
$('#auditBtn').onclick = async () => { try { const f = await mb.call('audit:export'); if (f) status('Saved: ' + f); } catch (e) { status(e.message, true); } };
$('#compactBtn').onclick = async () => { status('Packing old meetings…', false, true); try { const r = await mb.call('memory:compact'); status(`Done: ${r.moved} older meetings packed into your compressed archive. Nothing was deleted.`, r.errors.length > 0); } catch (e) { status(e.message, true); } refreshUsage(); };
async function refreshDocs() {
  refreshUsage(); refreshTrust(); const docs = await mb.call('kb:list');
  $('#docs').innerHTML = docs.length ? docs.map((d) => `<div class="doc"><span>${esc(d.name)}<br><small>${d.kind} · ${Math.round(d.chars / 100) / 10}k characters</small></span><button class="btn sm" data-rm="${d.id}">Remove</button></div>`).join('') : '<p class="hint" style="padding-top:6px">Nothing added yet.</p>';
}
$('#docs').onclick = async (e) => { const id = e.target.dataset.rm; if (id) { await mb.call('kb:remove', { id }); refreshDocs(); } };
$('#addFiles').onclick = async () => { try { const r = await mb.call('kb:addFiles'); if (r.errors.length) status(r.errors.join(' | '), true); else if (r.added.length) status(`Added ${r.added.join(', ')}. Press "Rebuild from my documents".`); refreshDocs(); } catch (e) { status(e.message, true); } };
$('#addLinkBtn').onclick = () => $('#linkBox').classList.toggle('hidden');
$('#addTextBtn').onclick = () => $('#pasteBox').classList.toggle('hidden');
$('#linkSave').onclick = async () => { try { status('Reading link…', false, true); await mb.call('kb:addUrl', { url: $('#linkUrl').value.trim() }); $('#linkUrl').value = ''; status('Link added. Press "Rebuild from my documents".'); refreshDocs(); } catch (e) { status(e.message, true); } };
$('#pasteSave').onclick = async () => { try { await mb.call('kb:addText', { name: $('#pasteName').value.trim() || 'Pasted note', text: $('#pasteText').value }); $('#pasteText').value = ''; $('#pasteName').value = ''; status('Saved. Press "Rebuild from my documents".'); refreshDocs(); } catch (e) { status(e.message, true); } };
$('#myVoice').onchange = (e) => saveSetting({ myVoice: e.target.value });

// ---------- memory: every meeting, kept as a summary ----------
let histCache = [], shown = null, backTo = 'memory', lastEnded = null;
const dateLbl = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeLbl = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const li = (a, n) => (a || []).slice(0, n).map((x) => `<li>${esc(typeof x === 'string' ? x : x.who ? `${x.who}: ${x.what}` : x.term ? `${x.term}: ${x.meaning}` : '')}</li>`).join('');
function meetCard(s) {
  const kp = li(s.keyPoints, 3), ac = li(s.actionItems, 3);
  return `<div class="mcard" data-open="${s.id}"><div class="mc-h"><b>${esc(s.title)}</b><small>${dateLbl(s.startedAt)} · ${timeLbl(s.startedAt)}${s.people && s.people.length ? ' · ' + esc(s.people.slice(0, 3).join(', ')) : ''}</small></div>
    <p class="mc-s">${esc(s.summary || (s.ended === false ? 'Not finished.' : 'No summary was written for this meeting.'))}</p>
    ${kp ? `<div class="mc-l"><h5>Key points</h5><ul>${kp}</ul></div>` : ''}${ac ? `<div class="mc-l"><h5>Actions</h5><ul>${ac}</ul></div>` : ''}
    <div class="mc-b"><button class="btn sm" data-open="${s.id}">Open</button><button class="btn sm" data-ask="${s.id}">Ask about it</button><button class="btn sm" data-exp="${s.id}">Export</button><button class="btn sm" data-del="${s.id}">Delete</button></div></div>`;
}
function drawToday() {
  const el = $('#todayBody'); if (!el) return; const today = new Date().toDateString();
  const t = histCache.filter((x) => new Date(x.startedAt).toDateString() === today);
  el.innerHTML = t.length ? `<p class="sub">${t.length} meeting${t.length > 1 ? 's' : ''} today. Press <b>Prepare me for tomorrow</b> for the important points and what to get ready.</p><div class="mgrid">${t.map(meetCard).join('')}</div>` : '<p class="hint">No meetings today yet. When you finish one, its summary appears here.</p>';
}
function drawTimeline() {
  const el = $('#timeline'); if (!el) return;
  const q = (($('#memQ') && $('#memQ').value) || '').toLowerCase().trim();
  const h = histCache.filter((x) => !q || `${x.title} ${x.summary} ${(x.people || []).join(' ')} ${(x.keyPoints || []).join(' ')} ${new Date(x.startedAt).toLocaleString(undefined, { month: 'long', year: 'numeric' })}`.toLowerCase().includes(q));
  if (!h.length) { el.innerHTML = `<p class="hint">${histCache.length ? 'No meeting matches.' : 'Every meeting you take appears here by year, month and day.'}</p>`; return; }
  const yrs = new Map();
  for (const x of [...h].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))) { const d = new Date(x.startedAt); const y = String(d.getFullYear()), m = d.toLocaleString(undefined, { month: 'long' }); if (!yrs.has(y)) yrs.set(y, new Map()); const ms = yrs.get(y); if (!ms.has(m)) ms.set(m, []); ms.get(m).push(x); }
  const first = yrs.keys().next().value;
  el.innerHTML = [...yrs].map(([y, ms]) => `<details class="tly" ${y === first || q ? 'open' : ''}><summary><b>${y}</b> <small>${[...ms.values()].reduce((n, a) => n + a.length, 0)} meetings</small></summary>${[...ms].map(([m, list]) => `<div class="tlm"><h4>${m} <small>${list.length}</small></h4><div class="mgrid">${list.map(meetCard).join('')}</div></div>`).join('')}</details>`).join('');
}
async function refreshHistory() { histCache = await mb.call('session:list'); drawToday(); drawTimeline(); drawExec().catch(() => {}); }
// ---- executive view: open commitments, people, the week ----
const dueLbl = (i) => (i.due ? (i.overdue ? 'overdue since ' : 'due ') + fmtDay(i.due + 'T12:00:00') : 'no date');
const itemRow = (i) => `<label class="oi${i.overdue ? ' od' : ''}"><input type="checkbox" data-done="${esc(i.id)}"><span><b>${esc(i.who)}</b>: ${esc(i.what)}<small>${esc(dueLbl(i))}${i.slipping ? ' · came up ' + i.mentions + ' times' : ''} · <a href="#" data-mopen="${esc(i.sid)}">${esc(i.title)}</a></small></span></label>`;
let wkDays = 7;
let dgCache = null;
async function drawDigest() {
  const d = await mb.call('digest:get'); dgCache = d; $('#dgHead').innerHTML = `<b>${esc(d.headline)}</b>`; $('#dgBody').innerHTML = d.html; $('#dgNew').classList.toggle('hidden', !d.isNew); $('#dgMail').classList.toggle('hidden', !!(S && S.emailDisabled));
}
$('#dgCopy').onclick = async () => { if (!dgCache) return; await navigator.clipboard.writeText(dgCache.text); status('Digest copied.'); };
$('#dgMail').onclick = async () => { if (!dgCache) return; await mb.call('open:url', { url: dgCache.mailto }); mb.call('digest:seen').catch(() => {}); $('#dgNew').classList.add('hidden'); };
async function drawExec() {
  drawDigest().catch(() => {});
  const [open, people, wk] = await Promise.all([mb.call('exec:open'), mb.call('exec:people'), mb.call('exec:weekly', { days: wkDays })]);
  $('#openBody').innerHTML = open.length ? open.slice(0, 40).map(itemRow).join('') : '<p class="hint">Nothing open. Promises from your meetings show up here after each meeting ends.</p>';
  $('#peopleBody').innerHTML = people.length ? people.slice(0, 40).map((p) => `<button class="dchip" data-person="${esc(p.name)}">${esc(p.name)} <small>${p.meetings.length}</small></button>`).join('') : '<p class="hint">People appear here once your meeting notes name them.</p>';
  const li = (a, f) => (a.length ? `<ul>${a.slice(0, 6).map(f).join('')}</ul>` : '');
  $('#weekBody').innerHTML = `<p><b>${wk.meetings}</b> meeting${wk.meetings === 1 ? '' : 's'} in the last ${wk.days} days${wk.people.length ? ' with ' + esc(wk.people.slice(0, 6).join(', ')) : ''}.</p>`
    + (wk.overdue.length ? `<p class="bad"><b>${wk.overdue.length} overdue</b></p>${li(wk.overdue, (i) => `<li>${esc(i.who)}: ${esc(i.what)} <small>${esc(dueLbl(i))}</small></li>`)}` : '')
    + (wk.dueSoon.length ? `<p><b>Due in the next 7 days</b></p>${li(wk.dueSoon, (i) => `<li>${esc(i.who)}: ${esc(i.what)} <small>${esc(dueLbl(i))}</small></li>`)}` : '')
    + (wk.slipping.length ? `<p><b>Keeps coming up</b></p>${li(wk.slipping, (i) => `<li>${esc(i.who)}: ${esc(i.what)} <small>${i.mentions} meetings</small></li>`)}` : '')
    + (wk.decisions.length ? `<p><b>Decided</b></p>${li(wk.decisions, (d) => `<li>${esc(d.text)} <small>${esc(d.title)}</small></li>`)}` : '');
}
$('#wk7').onclick = () => { wkDays = 7; drawExec(); }; $('#wk30').onclick = () => { wkDays = 30; drawExec(); };
document.addEventListener('change', async (e) => { const c = e.target.closest('[data-done]'); if (c) { await mb.call('exec:done', { id: c.dataset.done, done: c.checked }); drawExec(); } });
document.addEventListener('click', async (e) => {
  if (e.target.closest('a[data-mopen]')) { e.preventDefault(); return; } // the transcript handler above opens the meeting
  const b = e.target.closest('[data-person]'); if (!b) return;
  const c = await mb.call('exec:person', { name: b.dataset.person }); if (!c) return;
  $('#personBody').innerHTML = `<div class="dh"><b>${esc(c.name)}</b><span class="dk">${c.meetings} meetings</span></div><div class="hint">First met ${esc(fmtDay(c.first))} · last ${esc(fmtDay(c.last))}</div>`
    + (c.open.length ? `<p><b>Open with ${esc(c.name.split(' ')[0])}</b></p>${c.open.map(itemRow).join('')}` : '<p class="hint">Nothing open with them.</p>')
    + (c.decisions.length ? `<p><b>Decided together</b></p><ul>${c.decisions.map((d) => `<li>${esc(d.text)} <small>${esc(d.title)}</small></li>`).join('')}</ul>` : '')
    + `<p><b>Recent meetings</b></p>${c.recent.map((m) => `<button class="dm" data-mopen="${esc(m.id)}"><span>${esc(fmtDay(m.at))} · ${esc(m.title)}</span><em>${esc(m.summary)}</em></button>`).join('')}`;
});
$('#memQ').oninput = drawTimeline;
$('#memErase').onclick = async () => {
  if (!histCache.length) return; if (!confirm('Erase ALL ' + histCache.length + ' saved meetings from your storage? This cannot be undone.')) return;
  if (prompt('Type ERASE to confirm.') !== 'ERASE') return; try { await mb.call('session:deleteAll', { confirm: 'ERASE' }); status('All meetings erased.'); refreshHistory(); } catch (e) { status(e.message, true); }
};
async function memClick(e) {
  const b = e.target.closest('[data-open],[data-ask],[data-exp],[data-del]'); if (!b) return; const d = b.dataset;
  if (d.exp) return mb.call('session:export', { id: d.exp }).catch((er) => status(er.message, true));
  if (d.del) { if (confirm('Delete this meeting from your memory? This cannot be undone.')) { await mb.call('session:delete', { id: d.del }); refreshHistory(); } return; }
  if (d.ask) { const x = histCache.find((m) => m.id === d.ask); return openAsk(x ? `Tell me the important points and actions from "${x.title}" on ${dateLbl(x.startedAt)}.` : ''); }
  if (d.open) openSummary(d.open, 'memory');
}
$('#timeline').onclick = memClick; $('#todayBody').onclick = memClick;
async function openSummary(id, from) {
  const x = await mb.call('session:get', { id }); if (!x) return status('That meeting is no longer there.', true);
  shown = x; backTo = from || 'memory'; renderSummary(x); view('notes');
}
function renderSummary(x) {
  const n = x.notes || {}; const t = new Date(x.startedAt);
  const hasTx = (x.lines || []).length;
  $('#dlTx').classList.toggle('hidden', !hasTx); $('#notesBtn').classList.toggle('hidden', !!n.summary || !hasTx);
  if (!n.summary) { $('#notes').innerHTML = `<h3 style="margin:8px 0">${esc(x.title || 'Meeting')}</h3><p class="hint">${hasTx ? 'No summary yet. Press Make summary now.' : 'No summary was written for this meeting.'}</p>`; return; }
  renderNotes(n, `${t.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${timeLbl(x.startedAt)}${x.people && x.people.length ? ' · ' + esc(x.people.join(', ')) : ''}${x.archived ? ' · full transcript kept in your compressed archive' : ''}`);
}
$('#doneBtn').onclick = () => view(backTo);
$('#dlTx').onclick = () => {
  const src = shown && (shown.lines || []).length ? shown.lines : lines.map((l) => ({ who: nameOf(l), text: l.fixed || l.text, t: l.t }));
  const txt = (shown && shown.title ? shown.title + '\n\n' : '') + src.map((l) => `${l.who || ''}: ${l.text}`).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = ((shown && shown.title) || 'meeting').replace(/[^\w\- ]+/g, '').trim() + ' transcript.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
async function refreshVoices() {
  const el = $('#voiceList'); if (!el) return; const v = await mb.call('speaker:voices').catch(() => []);
  el.innerHTML = v.length ? v.map((x) => `<div class="tle"><span class="avatar c1" style="width:30px;height:30px;font-size:12px">${esc(initials(x.name))}</span><span><b>${esc(x.name)}</b></span><button class="btn sm" data-forget="${esc(x.name)}">Forget</button></div>`).join('') : '<p class="hint">No voices saved yet.</p>';
}
$('#voiceList').onclick = async (e) => { const n = e.target.dataset && e.target.dataset.forget; if (n && confirm('Forget the voice of ' + n + '?')) { await mb.call('speaker:forget', { name: n }); refreshVoices(); } };

// ---------- ask panel (right side, like Otter) ----------
let askBusy = false, askSeq = 0;
function drawChips() {
  const live = running || lines.length; const c = live ? ['Summarise so far', 'What did I miss?', 'What was decided?', 'Any action items?', 'What did we cover last time?'] : ['What happened today?', 'Important points today', 'Prepare me for tomorrow', 'What did we do last week?', 'Open action items'];
  $('#askChips').innerHTML = c.map((x) => `<button class="chip2" data-q="${esc(x)}">${esc(x)}</button>`).join('');
}
function openAsk(q) { $('#askPanel').classList.remove('hidden'); document.body.classList.add('asking'); drawChips(); if (q) { $('#askIn').value = q; askSend(); } else $('#askIn').focus(); }
function closeAsk() { $('#askPanel').classList.add('hidden'); document.body.classList.remove('asking'); }
async function askSend() {
  const q = $('#askIn').value.trim(); if (q.length < 3 || askBusy) return; askBusy = true; $('#askIn').value = ''; $('#askIn').style.height = '';
  const id = 'ask' + (++askSeq) + '_' + Date.now(); const box = $('#askMsgs'); box.querySelector('.ap-empty')?.remove();
  box.insertAdjacentHTML('beforeend', `<div class="am me">${esc(q)}</div><div class="am bot" data-askreq="${id}"><div class="am-found"></div><div class="am-text"><span class="hint">Looking through your meetings…</span></div></div>`);
  const el = box.lastElementChild, tx = el.querySelector('.am-text'); box.scrollTop = box.scrollHeight;
  const sid = session && session.id;
  mb.call('brain:find', { question: q, sessionId: sid }).then((f) => {
    if (!f.meetings.length) return;
    el.querySelector('.am-found').innerHTML = `<div class="found-h">From ${esc(f.label)}</div>` + f.meetings.slice(0, 4).map((m) => `<button class="fm" data-open="${m.id}"><b>${esc(m.title)}</b><small>${dateLbl(m.startedAt)}</small><span>${esc((m.summary || '').slice(0, 200))}</span></button>`).join(''); box.scrollTop = box.scrollHeight;
  }).catch(() => {});
  try { const r = await mb.call('brain:ask', { question: q, reqId: id, sessionId: sid, lines: lines.slice(-500).map((l) => ({ who: nameOf(l), text: l.text, fixed: l.fixed })) }); tx.innerHTML = esc(r.text).replace(/\n/g, '<br>'); }
  catch (e) { tx.innerHTML = `<span class="hint">${esc(e.message)}</span>`; }
  askBusy = false; box.scrollTop = box.scrollHeight;
}
$('#askBtn').onclick = () => ($('#askPanel').classList.contains('hidden') ? openAsk() : closeAsk());
$('#askClose').onclick = closeAsk; $('#askSend').onclick = askSend;
$('#askIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askSend(); } };
$('#askIn').oninput = (e) => { e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; };
$('#askChips').onclick = (e) => { const q = e.target.dataset.q; if (q) openAsk(q); };
$('#askMsgs').onclick = (e) => { const b = e.target.closest('[data-open]'); if (b) openSummary(b.dataset.open, 'memory'); };
$('#prepTomorrow').onclick = () => openAsk('Prepare me for tomorrow: from today\'s meetings, list the important points, open action items and what I should get ready.');
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#askBtn').click(); } });

// ---------- settings ----------
async function saveSetting(p) { S = await mb.call('settings:set', p); if ('whisper' in p) mb.call('stt:load', { model: S.whisper }).catch(() => {}); }
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => view(b.dataset.t)));
$('#gear').onclick = () => $('#settings').classList.toggle('hidden');
document.querySelectorAll('[data-set]').forEach((el) => {
  el.onchange = el.oninput = () => { const k = el.dataset.set; const v = el.type === 'checkbox' ? el.checked : (k === 'opacity' ? el.value / 100 : (k === 'textSize' ? +el.value : el.value)); if (k === 'textSize') document.documentElement.style.setProperty('--ts', v + 'px'); saveSetting({ [k]: v }); };
});
mb.onStt((m) => {
  if (m.type === 'ready') { sttReady = true; if (running) status('Listening…', false, true); else status('Speech model ready.'); }
  if (m.type === 'status') status(m.text, false, true);
  if (m.type === 'progress') status(`Downloading speech model: ${m.pct}%`, false, true);
  if (m.type === 'error') status('Speech model error: ' + m.error, true);
});


// ---------- copy transcript ----------
$('#copyTx').onclick = async () => {
  const txt = lines.map((l) => `${nameOf(l)}: ${l.fixed || l.text}${l.translation && l.translation !== (l.fixed || l.text) ? '\n   → ' + l.translation : ''}`).join('\n');
  try { await navigator.clipboard.writeText(txt); status('Transcript copied.'); } catch { status('Could not copy.', true); }
};

// ---------- meeting brief (prepare) ----------
let brief = null, briefTimer = null;
const blank = () => ({ id: '', description: '', files: [], updates: [], generated: null });
async function refreshBriefs(keep) {
  const list = await mb.call('brief:list'); const sel = $('#briefPick');
  sel.innerHTML = '<option value="">New meeting…</option>' + list.map((b) => `<option value="${b.id}">${esc(b.title)}</option>`).join('');
  let id = keep || (brief && brief.id) || S.activeBrief || '';
  if (!id && !brief) { const nx = sortBriefs(list)[0]; if (nx && nx.when && Date.parse(nx.when) >= Date.now() - 864e5) id = nx.id; }
  if (id && list.some((b) => b.id === id)) { sel.value = id; if (!brief || brief.id !== id) brief = await mb.call('brief:get', { id }); } else if (!brief) brief = blank();
  briefListCache = list; renderBriefList(); renderBrief();
}
let briefListCache = [];
function renderBriefList() {
  const el = $('#briefList'); if (!el) return; const cur = brief && brief.id;
  const rows = sortBriefs(briefListCache).map((b) => `<button class="brow ${b.id === cur ? 'on' : ''}" data-id="${b.id}"><b>${esc(b.title)}</b><small>${esc(metaLbl(b))}</small></button>`);
  if (!cur) rows.unshift(`<button class="brow on" data-id=""><b>${esc((brief && brief.name) || 'New meeting')}</b><small>Not saved yet</small></button>`);
  el.innerHTML = rows.join('') || '<p class="hint" style="padding:10px">No meetings planned yet.</p>';
}
$('#briefList').onclick = async (e) => {
  const r = e.target.closest('.brow'); if (!r) return; const id = r.dataset.id; if (!id) return;
  brief = await mb.call('brief:get', { id }); await saveSetting({ activeBrief: brief.id }); $('#bMsg').textContent = ''; renderBriefList(); renderBrief();
};
function setBriefPill() { const p = $('#briefPill'); const on = brief && brief.id && S.activeBrief === brief.id; p.classList.toggle('hidden', !on); if (on) p.textContent = 'Brief: ' + ((brief.generated && brief.generated.title) || 'meeting'); }
async function persistBrief() {
  brief.name = $('#bName').value.trim(); brief.when = $('#bWhen').value || ''; brief.description = $('#bDesc').value || brief.name; const saved = await mb.call('brief:save', { brief }); brief = saved; await refreshListOnly(); return saved;
}
async function refreshListOnly() { briefListCache = await mb.call('brief:list'); $('#briefPick').value = brief.id || ''; renderBriefList(); }
function renderBrief() {
  $('#bWhen').value = brief.when || ''; $('#pdTitle').textContent = brief.name || 'New meeting'; $('#bDel').classList.toggle('hidden', !brief.id);
  $('#bName').value = brief.name || ''; $('#bDesc').value = (brief.description && brief.description !== brief.name) ? brief.description : '';
  $('#bFileList').innerHTML = (brief.files || []).map((f, i) => `<span class="fchip">${esc(f.name)}<button data-rmf="${i}" title="Remove">×</button></span>`).join('');
  $('#bUpdList').innerHTML = (brief.updates || []).map((u, i) => `<li><span>${esc(u.text)}</span><button data-rmu="${i}" title="Remove">×</button></li>`).join('');
  $('#bGen').textContent = brief.generated ? 'Update my briefing' : 'Build my briefing';
  setBriefPill();
  const g = brief.generated; const out = $('#briefOut');
  if (!g) { out.innerHTML = ''; return; }
  const list = (a) => (a && a.length ? `<ul class="ulist plain">${a.map((x) => `<li>• ${esc(x)}</li>`).join('')}</ul>` : '<p class="hint">None.</p>');
  out.innerHTML = `
    <div class="hero"><div class="t">${esc(g.type || 'Meeting')}</div><h2>${esc(g.headline)}</h2><p><b>Goal:</b> ${esc(g.goal)}</p><p><b>Audience:</b> ${esc(g.audience)}</p></div>
    <div class="grid2"><div class="card"><h3>Open with</h3><p class="say" style="font-size:17px">${esc(g.opening)}</p></div><div class="card"><h3>Close with</h3><p class="say" style="font-size:17px">${esc(g.closing)}</p></div></div>
    <div class="card"><h3>Talking points</h3>${(g.talkingPoints || []).map((t, i) => `<div class="tp"><span class="n">${i + 1}</span><div><b>${esc(t.point)}</b><small>${esc(t.proof || '')}${t.source ? ' · ' + esc(t.source) : ''}</small></div></div>`).join('') || '<p class="hint">None.</p>'}</div>
    ${(g.numbers || []).length ? `<div class="card"><h3>Numbers to have ready</h3><div class="grid3">${g.numbers.map((n) => `<div class="stat"><div class="v">${esc(n.value)}</div><div class="l">${esc(n.label)}</div><div class="s">${esc(n.source || '')}</div></div>`).join('')}</div></div>` : ''}
    <div class="card"><h3>Questions you may get</h3>${(g.likelyQuestions || []).map((q) => `<details class="q"><summary>${esc(q.q)} <span class="chip">${esc(q.confidence || '')}</span></summary><p>${esc(q.answer)}</p></details>`).join('') || '<p class="hint">None.</p>'}</div>
    <div class="grid2"><div class="card"><h3>What they may challenge</h3>${list(g.risks)}</div><div class="card"><h3>What to ask for</h3>${list(g.asks)}</div></div>
    ${(g.gaps || []).length ? `<div class="card"><h3>Make it stronger</h3><p class="sub">Tap one, type the fact in the updates box, and press Update my brief.</p><div class="miss">${g.gaps.map((x) => `<button class="mchip" data-gap="${esc(x)}">+ ${esc(x)}</button>`).join('')}</div></div>` : ''}`;
}
$('#briefPick').onchange = async (e) => { brief = e.target.value ? await mb.call('brief:get', { id: e.target.value }) : blank(); renderBrief(); if (brief.id) { await saveSetting({ activeBrief: brief.id }); setBriefPill(); } };
$('#bNew').onclick = () => { brief = blank(); $('#briefPick').value = ''; $('#bMsg').textContent = ''; renderBriefList(); renderBrief(); $('#bName').focus(); };
$('#bDel').onclick = async () => { if (brief && brief.id && confirm('Delete this meeting brief?')) { await mb.call('brief:delete', { id: brief.id }); brief = null; S = await mb.call('settings:get'); refreshBriefs(); } };
['#bName', '#bWhen'].forEach((k) => { $(k).oninput = $(k).onchange = () => { $('#pdTitle').textContent = $('#bName').value.trim() || 'New meeting'; clearTimeout(briefTimer); briefTimer = setTimeout(() => brief && $('#bName').value.trim().length >= 2 && persistBrief().catch(() => {}), 900); }; });
$('#bDesc').oninput = () => { clearTimeout(briefTimer); briefTimer = setTimeout(() => brief && persistBrief().catch(() => {}), 900); };
$('#bFiles').onclick = async () => {
  try { if (!brief.id) { if ($('#bName').value.trim().length < 2) { $('#bMsg').textContent = 'Give the meeting a name first.'; $('#bName').focus(); return; } await persistBrief(); }
    const r = await mb.call('brief:addFiles', { id: brief.id }); brief = r.brief; renderBrief(); if (r.errors.length) status(r.errors.join(' | '), true); else status('Documents attached. Press Build my briefing.'); } catch (e) { status(e.message, true); }
};
async function addUpdate(text) { text = (text || '').trim(); if (text.length < 4) return; brief.updates = [...(brief.updates || []), { text, at: new Date().toISOString() }]; if ($('#bName').value.trim().length < 2) { $('#bMsg').textContent = 'Give the meeting a name first.'; $('#bName').focus(); return; } brief.name = $('#bName').value.trim(); brief.when = $('#bWhen').value || ''; brief.description = $('#bDesc').value || brief.description || brief.name; brief = await mb.call('brief:save', { brief }); renderBrief(); }
$('#bUpdAdd').onclick = async () => { await addUpdate($('#bUpd').value); $('#bUpd').value = ''; };
$('#bUpd').onkeydown = async (e) => { if (e.key === 'Enter') { await addUpdate($('#bUpd').value); $('#bUpd').value = ''; } };
$('#bUpdList').onclick = async (e) => { const i = e.target.dataset.rmu; if (i != null) { brief.updates.splice(+i, 1); brief = await mb.call('brief:save', { brief }); renderBrief(); } };
$('#bFileList').onclick = async (e) => { const i = e.target.dataset.rmf; if (i != null) { brief.files.splice(+i, 1); brief = await mb.call('brief:save', { brief }); renderBrief(); } };
$('#briefOut').onclick = (e) => { const g = e.target.dataset.gap; if (g) { $('#bUpd').value = g.replace(/^(add|share|include)\s+/i, '') + ': '; $('#bUpd').focus(); window.scrollTo(0, 0); $('#v-prepare').scrollTop = 0; } };
$('#bGen').onclick = async () => {
  if ($('#bName').value.trim().length < 2) { $('#bMsg').textContent = 'Give the meeting a name first.'; $('#bName').focus(); return; }
  $('#bGen').disabled = true; $('#bMsg').textContent = 'Reading your files and building the brief…';
  try { await persistBrief(); brief = await mb.call('brief:generate', { id: brief.id }); await saveSetting({ activeBrief: brief.id }); $('#bMsg').textContent = 'Briefing ready. Press Start this meeting when it begins and every answer will use it.'; await refreshBriefs(brief.id); }
  catch (e) { $('#bMsg').textContent = e.message; }
  $('#bGen').disabled = false;
};

// ---------- script mode (read aloud, the app follows) ----------
const script = { active: false, follower: null, cap: null, el: [], last: -1 };
function scriptRender(text) {
  const paras = text.replace(/\r/g, '').split(/\n{1,}/).filter((x) => x.trim()); let idx = 0; script.el = [];
  $('#scriptBody').innerHTML = paras.map((p) => `<p>${p.split(/(\s+)/).map((tok) => /^\s+$/.test(tok) || !tok ? tok : `<span class="sw" data-i="${idx++}">${esc(tok)}</span>`).join('')}</p>`).join('');
  script.el = [...document.querySelectorAll('#scriptBody .sw')];
}
function scriptPaint() {
  const p = script.follower.ptr;
  script.el.forEach((el, i) => { el.classList.toggle('done', i < p); el.classList.toggle('next', i >= p && i < p + 7); });
  const tgt = script.el[Math.min(p + 6, script.el.length - 1)];
  if (tgt && p !== script.last) { const box = $('#scriptBody'), r = tgt.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.bottom > b.bottom - 90 || r.top < b.top + 60) box.scrollTop += r.top - b.top - b.height * 0.35; }
  script.last = p;
  $('#scriptState').textContent = script.follower.done ? 'You reached the end.' : `Following you · ${Math.round((p / Math.max(1, script.el.length)) * 100)}%`;
}
function scriptHear(text) { if (!script.follower) return; script.follower.feed(text); scriptPaint(); }
async function scriptSegment(label, audio) {
  try { const r = await mb.call('stt:transcribe', { audio, model: S.whisper }); if (r.text) { scriptHear(r.text); script.shown = (script.shown || '') + ' ' + r.text; } } catch (e) { status('Speech error: ' + e.message, true); }
}
$('#scriptStart').onclick = async () => {
  const text = $('#scriptText').value.trim(); if (text.length < 20) { status('Paste your script first.', true); return; }
  saveSetting({ scriptText: text });
  script.follower = new ScriptFollower(text); scriptRender(text); script.active = true; script.last = -1;
  $('#scriptEdit').classList.add('hidden'); $('#scriptRead').classList.remove('hidden'); $('#scriptBody').style.fontSize = $('#scriptSize').value + 'px'; scriptPaint();
  if (!running) {
    try { const c = new Capture('You', await openMic(), scriptSegment); c.seg.maxLen = 5 * 16000; c.seg.endSilence = 0.3 * 16000; c.seg.minSpeech = 0.25 * 16000; await c.start(); script.cap = c; }
    catch (e) { status('Microphone: ' + e.message, true); }
  } else { captures.forEach((c) => { if (c.label === 'You') { c.seg.maxLen = 5 * 16000; c.seg.endSilence = 0.3 * 16000; } }); }
};
function scriptStopAll() {
  script.active = false; if (script.cap) { script.cap.stop(); script.cap = null; }
  captures.forEach((c) => { if (c.label === 'You') { c.seg.maxLen = 9 * 16000; c.seg.endSilence = 0.48 * 16000; } });
  $('#scriptRead').classList.add('hidden'); $('#scriptEdit').classList.remove('hidden');
}
$('#scriptStop').onclick = scriptStopAll;
$('#scriptRestart').onclick = () => { script.follower.setPos(0); script.last = -1; scriptPaint(); $('#scriptBody').scrollTop = 0; };
$('#scriptSize').oninput = (e) => { $('#scriptBody').style.fontSize = e.target.value + 'px'; };
$('#scriptBody').onclick = (e) => { const i = e.target.dataset && e.target.dataset.i; if (i != null && script.follower) { script.follower.setPos(+i); scriptPaint(); } };
$('#scriptClear').onclick = () => { $('#scriptText').value = ''; saveSetting({ scriptText: '' }); };
$('#scriptOpen').onclick = async () => { try { const r = await mb.call('script:open'); if (r) $('#scriptText').value = r; } catch (e) { status(e.message, true); } };


// ---- Account, Claude connection, data, updates ----
async function refreshIdentity() {
  try {
    INFO = await mb.call('app:info'); const a = await mb.call('auth:status'); const c = await mb.call('claude:status');
    const nm = a.signedIn ? a.email : 'Not signed in';
    $('#acName').textContent = nm; $('#acAv').textContent = a.signedIn ? a.email[0].toUpperCase() : '•';
    $('#acPlan').textContent = 'Free plan · v' + INFO.version; $('#acVer').textContent = INFO.version;
    const host = (() => { try { return new URL(c.baseUrl).hostname; } catch { return ''; } })();
    const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host);
    $('#aiTxt').textContent = c.mode === 'codex' ? 'ChatGPT · your account' : c.mode === 'openai' ? (c.model || 'Custom AI') + (local ? ' · on this computer' : ' · ' + host) : c.mode === 'anthropic' ? 'Claude · API key' : 'Claude · this computer';
    const ck = await mb.call('claude:check'); $('#aiDot').className = 'sdot ' + (ck.ok ? 'ok' : 'bad'); $('#aiChip').title = ck.ok ? 'Connected. Click to change the AI.' : (ck.error || 'Not connected') + ' Click to fix.';
  } catch (e) { /* identity is cosmetic */ }
}

const acMsg = (t, bad) => { $('#acMsg').textContent = t || ''; $('#acMsg').style.color = bad ? 'var(--bad, #ff7a70)' : ''; };
const UPD = { idle: 'Updates are checked automatically.', dev: 'Updates are checked in the installed app.', checking: 'Checking...', current: 'You have the latest version.', available: 'A new version is ready to install.', downloading: 'Downloading the update...', verifying: 'Checking the download is safe...', installing: 'Installing...', restarting: 'Restarting Meeting Brain...', error: 'Could not update.' };
let INFO = { version: '' };
function showUpd(u) {
  const cur = u.current || INFO.version; const busy = ['downloading', 'verifying', 'installing', 'restarting'].includes(u.state);
  $('#acUpd').textContent = (UPD[u.state] || '') + (u.state === 'downloading' && u.percent != null ? ' ' + u.percent + '%' : '') + (cur ? ' You are on version ' + cur + '.' : '') + (u.state === 'available' ? ' New: ' + u.version + '.' : '') + (u.note ? ' ' + u.note : '');
  $('#acInstall').classList.toggle('hidden', u.state !== 'available' && u.state !== 'error'); $('#acInstall').textContent = u.state === 'error' ? 'Try again' : 'Update now'; $('#acInstall').disabled = busy;
  $('#acManual').classList.toggle('hidden', !(u.state === 'error' && u.manual));
  $('#upBadge').classList.toggle('hidden', u.state !== 'available');
  const dismissed = sessionStorage.getItem('upd-dismissed') === u.version;
  const showBar = (u.state === 'available' && !dismissed) || busy;
  $('#updBanner').classList.toggle('hidden', !showBar);
  $('#updGo').classList.toggle('hidden', u.state !== 'available'); $('#updLater').classList.toggle('hidden', u.state !== 'available');
  const idle = !running && !paused && !session; const auto = S.autoUpdate !== false;
  if (u.state === 'available' && auto && idle) mb.call('update:install').then(showUpd).catch(() => {});
  $('#updTxt').textContent = u.state === 'available' ? (auto && !idle ? 'Version ' + u.version + ' is ready. It installs by itself when your meeting ends.' : 'Version ' + u.version + ' is ready. You have ' + cur + '. It installs here, nothing to download by hand.') : busy ? ('Updating Meeting Brain. ' + UPD[u.state] + (u.state === 'downloading' && u.percent != null ? ' ' + u.percent + '%' : '')) : '';
}
const AI_CARDS = [
  { m: 'cli', t: 'Claude', d: 'Your Claude Pro or Max subscription', tag: 'Recommended' },
  { m: 'codex', t: 'ChatGPT', d: 'Your ChatGPT Plus or Pro subscription' },
  { m: 'anthropic', t: 'Anthropic API key', d: 'Fastest live answers' },
  { m: 'openai', t: 'OpenAI, company or local AI', d: 'API key, company gateway, Ollama' },
  { m: 'cloud', t: 'Meeting Brain AI', d: 'We provide the AI. No setup. With paid plans.', soon: true },
];
let aiSel = 'cli', aiActive = 'cli';
function drawAiCards() { $('#aiCards').innerHTML = AI_CARDS.map((c) => `<button class="aicard${c.m === aiSel ? ' sel' : ''}${c.soon ? ' soon' : ''}" data-m="${c.m}" ${c.soon ? 'disabled' : ''}><span class="aih"><b>${c.t}</b>${c.m === aiActive ? '<em class="inuse">In use</em>' : c.tag ? `<em>${c.tag}</em>` : c.soon ? '<em class="cs">Coming soon</em>' : ''}</span><small>${c.d}</small></button>`).join(''); }
function acPanel(m) { aiSel = m; drawAiCards(); $('#acPanCli').classList.toggle('hidden', m !== 'cli'); $('#acPanCodex').classList.toggle('hidden', m !== 'codex'); $('#acPanAnth').classList.toggle('hidden', m !== 'anthropic'); $('#acPanOai').classList.toggle('hidden', m !== 'openai'); const win = INFO.platform === 'win32'; $('#cliCmd').textContent = win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash'; $('#termName').textContent = win ? 'PowerShell' : 'Terminal (press Cmd+Space, type Terminal)'; document.querySelectorAll('.termName2').forEach((e) => (e.textContent = win ? 'PowerShell' : 'Terminal')); }
async function refreshUsage() {
  try {
    const u = await mb.call('usage:get'), d = await mb.call('data:info');
    const pct = u.unlimited ? Math.min(100, u.used * 10) : Math.min(100, (u.used / u.limit) * 100);
    $('#usBar').style.width = pct + '%'; $('#usBar').classList.toggle('full', u.blocked);
    $('#usTxt').textContent = u.unlimited ? `${u.used} meetings this month. Unlimited for ${u.daysLeft} more day${u.daysLeft === 1 ? '' : 's'}, then 10 a month on the free plan.` : `${u.used} of ${u.limit} meetings used this month. ${u.blocked ? 'Limit reached. It resets next month, or upgrade for more.' : ''}`;
    const mb1 = d.bytes / 1048576; const own = d.custom;
    $('#stBar').style.width = own ? '4%' : Math.min(100, (d.bytes / (1024 ** 3)) * 100) + '%';
    $('#stTxt').textContent = own ? `${mb1.toFixed(1)} MB in your own cloud folder. Your cloud provider sets the limit (for example 5 GB on iCloud, 2 GB on Dropbox free, 15 GB on Google Drive).` : `${mb1.toFixed(1)} MB used on this computer. Local storage is limited only by your disk. Meeting Brain cloud storage (1 GB free, more with upgrades) is coming soon.`;
  } catch {}
}
async function acRefresh() { refreshUsage(); refreshBridge();
  const c = await mb.call('claude:status');
  aiActive = c.mode; const label = { cli: c.cli ? 'Using your Claude subscription.' : 'Claude is not set up on this computer yet. Follow the steps below or pick another option.', codex: 'Using your ChatGPT subscription.', anthropic: 'Using Claude with your API key.', openai: 'Using your AI: ' + c.model + ' at ' + c.baseUrl }[c.mode];
  $('#acClaude').textContent = (c.locked ? 'Set by your company. ' : '') + label;
  $('#acMode').value = c.mode; $('#acMode').disabled = c.locked; acPanel(c.mode);
  for (const id of ['acSave', 'acRemove', 'oaSave', 'oaRemove', 'acKey', 'oaUrl', 'oaModel', 'oaFast', 'oaKey']) $('#' + id).disabled = c.locked || (!c.canStoreKey && ['acSave', 'acKey', 'oaKey'].includes(id));
  $('#oaUrl').value = c.baseUrl || ''; $('#oaModel').value = c.model || ''; $('#oaFast').value = c.fastModel || ''; $('#oaKey').placeholder = c.hasOpenaiKey ? 'Key saved. Type to replace.' : 'API key';
  if (!c.canStoreKey) acMsg('This computer cannot encrypt secrets, so keys cannot be saved.', true);
  const d = await mb.call('data:info'); $('#acData').textContent = (d.custom ? 'Your own cloud folder: ' : 'This computer: ') + d.path + '  (' + (d.bytes / 1048576).toFixed(1) + ' MB)'; $('#acLocal').classList.toggle('hidden', !d.custom);
  const a = await mb.call('auth:status');
  $('#acAuth').textContent = !a.configured ? 'Sign-in is not switched on yet. The app works fully without an account.' : a.signedIn ? 'Signed in as ' + a.email : 'Sign in to sync settings across your computers when that launches.';
  $('#acAuthRow').classList.toggle('hidden', !a.configured || a.signedIn); $('#acOut').classList.toggle('hidden', !a.signedIn); $('#acCodeRow').classList.add('hidden');
  showUpd(await mb.call('update:state')); refreshIdentity();
}
$('#openAcct').onclick = () => { $('#settings').classList.add('hidden'); $('#acct').classList.remove('hidden'); acMsg(''); acRefresh().catch((e) => acMsg(e.message, true)); };
$('#acClose').onclick = () => $('#acct').classList.add('hidden');
$('#aiCards').onclick = (e) => { const b = e.target.closest('.aicard'); if (!b || b.disabled) return; $('#acMode').value = b.dataset.m; acPanel(b.dataset.m); };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (!b) return; navigator.clipboard.writeText($('#' + b.dataset.copy).textContent).then(() => { const t = b.textContent; b.textContent = 'Copied'; setTimeout(() => (b.textContent = t), 1400); }); });
$('#cliCheck').onclick = async () => { $('#cliMsg').textContent = 'Checking...'; try { const f = await mb.call('claude:cliStatus'); if (!f.found) { $('#cliMsg').textContent = 'Claude is not installed yet. Do step 1, then try again.'; return; } await mb.call('provider:useCli'); const ck = await mb.call('claude:check'); $('#cliMsg').textContent = ck.ok ? 'Connected. Claude is ready.' : 'Installed, but not signed in yet. Do step 2, then try again.'; acRefresh(); } catch (e) { $('#cliMsg').textContent = e.message; } };
$('#cdxCheck').onclick = async () => { $('#cdxMsg').textContent = 'Checking...'; try { await mb.call('provider:useCodex'); const ck = await mb.call('claude:check'); $('#cdxMsg').textContent = ck.ok ? 'Connected. ChatGPT is ready.' : (ck.error || 'Could not reach ChatGPT.'); acRefresh(); } catch (e) { $('#cdxMsg').textContent = e.message; } };
$('#oaPreOpenai').onclick = () => { $('#oaUrl').value = 'https://api.openai.com/v1'; $('#oaModel').placeholder = 'e.g. gpt-4.1'; };
$('#oaPreOllama').onclick = () => { $('#oaUrl').value = 'http://localhost:11434/v1'; $('#oaModel').placeholder = 'the model you pulled, e.g. llama3.1'; $('#oaKey').value = ''; };
$('#oaPreLm').onclick = () => { $('#oaUrl').value = 'http://localhost:1234/v1'; $('#oaModel').placeholder = 'the model loaded in LM Studio'; $('#oaKey').value = ''; };
$('#acMode').onchange = async () => { const m = $('#acMode').value; acPanel(m); if (m === 'cli') { try { await mb.call('provider:useCli'); acMsg('Using the Claude on this computer.'); acRefresh(); } catch (e) { acMsg(e.message, true); } } };
$('#oaSave').onclick = async () => { acMsg('Testing your AI...'); try { await mb.call('provider:saveOpenai', { baseUrl: $('#oaUrl').value, model: $('#oaModel').value, fastModel: $('#oaFast').value, key: $('#oaKey').value }); $('#oaKey').value = ''; acMsg('Connected. Your AI answered.'); status('Your AI is connected.'); acRefresh(); } catch (e) { acMsg(e.message, true); } };
$('#oaRemove').onclick = async () => { try { await mb.call('provider:removeOpenai'); acMsg('Removed.'); acRefresh(); } catch (e) { acMsg(e.message, true); } };
$('#acSave').onclick = async () => { acMsg('Checking the key...'); try { await mb.call('claude:saveKey', { key: $('#acKey').value }); $('#acKey').value = ''; acMsg('Key saved and working.'); status('Claude is connected.'); acRefresh(); } catch (e) { acMsg(e.message, true); } };
$('#acRemove').onclick = async () => { try { await mb.call('claude:removeKey'); acMsg('Key removed.'); acRefresh(); } catch (e) { acMsg(e.message, true); } };
$('#acOpen').onclick = () => mb.call('data:open');
$('#acMove').onclick = async () => {
  const dir = await mb.call('storage:choose'); if (!dir) return;
  if (!confirm('Store your meetings and memory in:\n' + dir + '/Meeting Brain Data\n\nYour data is copied there and Meeting Brain restarts. Your keys stay on this computer. Use it on one computer at a time.')) return;
  try { const r = await mb.call('storage:use', { parent: dir }); acMsg(r.adopted ? 'Found existing Meeting Brain data there and switched to it. Restarting...' : 'Copied. Restarting...'); } catch (e) { acMsg(e.message, true); }
};
$('#acLocal').onclick = async () => { if (!confirm('Go back to storing everything on this computer only? The latest data is copied here and Meeting Brain restarts.')) return; try { await mb.call('storage:local'); acMsg('Restarting...'); } catch (e) { acMsg(e.message, true); } };
$('#acSend').onclick = async () => { try { await mb.call('auth:sendCode', { email: $('#acEmail').value }); $('#acCodeRow').classList.remove('hidden'); acMsg('Code sent. Check your email.'); } catch (e) { acMsg(e.message, true); } };
$('#acVerify').onclick = async () => { try { await mb.call('auth:verify', { email: $('#acEmail').value, code: $('#acCode').value }); acMsg('Signed in.'); acRefresh(); } catch (e) { acMsg(e.message, true); } };
$('#acOut').onclick = async () => { await mb.call('auth:signOut'); acRefresh(); };
$('#acCheck').onclick = async () => showUpd(await mb.call('update:check'));
$('#acInstall').onclick = async () => showUpd(await mb.call('update:install'));
$('#acManual').onclick = () => mb.call('update:manual');
$('#updGo').onclick = async () => showUpd(await mb.call('update:install'));
$('#updLater').onclick = async () => { const u = await mb.call('update:state'); sessionStorage.setItem('upd-dismissed', u.version || ''); $('#updBanner').classList.add('hidden'); };
$('#acPlans').onclick = () => mb.call('open:url', { url: 'https://meeting-brain.pages.dev/#price' });
const openAcct = () => { $('#settings').classList.add('hidden'); $('#acct').classList.remove('hidden'); acMsg(''); acRefresh().catch((e) => acMsg(e.message, true)); };
$('#acctCard').onclick = openAcct; $('#aiChip').onclick = openAcct;
mb.onUpdate((u) => showUpd(u));

(async () => {
  S = await mb.call('settings:get'); newAssembler();
  $('#target').innerHTML = LANGS.map((l) => `<option>${l}</option>`).join('');
  document.querySelectorAll('[data-set]').forEach((el) => { const k = el.dataset.set, v = S[k]; if (el.type === 'checkbox') el.checked = !!v; else el.value = k === 'opacity' ? Math.round((v || 1) * 100) : v; });
  $('#keepTx').checked = !!S.keepTranscripts; $('#myVoice').value = S.myVoice || ''; $('#scriptText').value = S.scriptText || ''; document.documentElement.style.setProperty('--ts', (S.textSize || 19) + 'px');
  $('#opSlider').value = Math.round((S.opacity || 1) * 100); refreshBriefs(); refreshIdentity(); mb.call('update:state').then(showUpd).catch(() => {});
  mb.call('stt:load', { model: S.whisper }).catch(() => {});
  const c = await mb.call('claude:check');
  status(c.ok ? 'Claude is connected through your subscription.' : c.error, !c.ok);
  const p = await mb.call('profile:get'); const docs = await mb.call('kb:list');
  if (!S.onboarded && !p.card && !docs.length && !(S.aboutMe || '').trim()) $('#onboard').classList.remove('hidden');
})();


// ---------- the last meeting stays on Live until a new one starts ----------
async function showLast() { const bar = $('#lastBar'); if (bar) { bar.classList.add('hidden'); bar.innerHTML = ''; } } // the summary lives in Memory; Live only shows the transcript
$('#lastBar').onclick = (e) => {
  const o = e.target.closest('[data-lopen]'); if (o) return openSummary(o.dataset.lopen, 'live');
  const a = e.target.closest('[data-lask]'); if (a) return openAsk('Tell me the important points and action items from my last meeting.');
  if (e.target.id === 'lbDl') { shown = shown || null; $('#dlTx').onclick(); }
};
$('#keepTx').onchange = (e) => saveSetting({ keepTranscripts: e.target.checked });


// ---------- one-click AI connect (no terminal) ----------
let setupKind = null, setupUrl = '';
mb.onSetup((e) => { const k = setupKind; if (!k) return; $('#' + k + 'Prog').textContent = e.text || ''; if (e.url) { setupUrl = e.url; $('#' + k + 'Url').classList.remove('hidden'); } });
async function oneClick(k) {
  if (setupKind) return; setupKind = k; setupUrl = ''; const go = $('#' + k + 'Go'), prog = $('#' + k + 'Prog'); go.disabled = true; $('#' + k + 'Url').classList.add('hidden'); if (k === 'cdx') $('#cdxNode').classList.add('hidden'); prog.textContent = 'Starting…';
  try {
    const r = await mb.call(k === 'cli' ? 'setup:claude' : 'setup:codex');
    if (r.ok) { prog.textContent = 'Checking the connection…'; const ck = await mb.call('claude:check'); prog.textContent = ck.ok ? 'Connected. Everything is ready.' : (ck.error || 'Connected, but the AI did not answer yet.'); acRefresh(); }
    else { prog.textContent = r.error; if (r.needsNode) $('#cdxNode').classList.remove('hidden'); }
  } catch (e) { prog.textContent = e.message; }
  go.disabled = false; setupKind = null; $('#' + k + 'Url').classList.add('hidden');
}
$('#cliGo').onclick = () => oneClick('cli'); $('#cdxGo').onclick = () => oneClick('cdx');
$('#cliUrl').onclick = $('#cdxUrl').onclick = () => setupUrl && mb.call('setup:openAuth', { url: setupUrl }).catch((e) => status(e.message, true));
$('#cdxNode').onclick = () => mb.call('setup:openNode');


// ---------- automatic updates: install when idle, restart, then say what version you are on ----------
setInterval(async () => { try { showUpd(await mb.call('update:state')); } catch {} }, 120000);
$('#perfBtn').onclick = async () => { try { const t = await mb.call('perf:report', { ui: { lag: statOf(uiPerf.lag), render: statOf(uiPerf.render) } }); $('#perfTxt').textContent = t; try { await navigator.clipboard.writeText(t); $('#perfMsg').textContent = 'Copied. Paste it into your message.'; } catch { $('#perfMsg').textContent = 'Select the text below and copy it.'; } } catch (e) { $('#perfMsg').textContent = e.message; } };
$('#noiseRed').onchange = (e) => saveSetting({ denoise: e.target.checked });
$('#autoUpd').onchange = (e) => { saveSetting({ autoUpdate: e.target.checked }); if (e.target.checked) mb.call('update:state').then(showUpd).catch(() => {}); };
(async () => {
  await new Promise((r) => setTimeout(r, 2500));
  try {
    $('#autoUpd').checked = S.autoUpdate !== false; $('#noiseRed').checked = S.denoise !== false; const info = INFO.version ? INFO : await mb.call('app:info');
    if (info.version && S.lastVersion && S.lastVersion !== info.version) { const b = $('#updBanner'); $('#updTxt').textContent = 'Meeting Brain updated to version ' + info.version + '. You are on the newest version.'; $('#updGo').classList.add('hidden'); $('#updLater').classList.add('hidden'); b.classList.remove('hidden'); setTimeout(() => $('#updBanner').classList.add('hidden'), 12000); }
    if (info.version && S.lastVersion !== info.version) saveSetting({ lastVersion: info.version });
  } catch {}
})();
