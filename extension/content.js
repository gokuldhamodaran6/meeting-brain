// Meeting Brain for email: adds a small "Brain" button while you are writing an email.
// It reads the thread you are replying to, asks your Meeting Brain app for a draft, and types it into the compose box.
// It never presses Send. You review and send.
(() => {
  if (window.__mbxLoaded) return; window.__mbxLoaded = true;
  const host = location.hostname;
  const IS_GMAIL = host === 'mail.google.com';

  // ---- find things on the page ----
  const COMPOSE_SEL = IS_GMAIL
    ? 'div[role="textbox"][aria-label*="Message Body" i], div[role="textbox"][g_editable="true"]'
    : 'div[role="textbox"][aria-label*="Message body" i], div[contenteditable="true"][aria-label*="Message body" i]';
  const visible = (el) => !!(el && el.getClientRects().length);
  const boxes = () => [...document.querySelectorAll(COMPOSE_SEL)].filter(visible);
  let lastBox = null;
  document.addEventListener('focusin', (e) => { const b = e.target.closest && e.target.closest(COMPOSE_SEL); if (b) lastBox = b; }, true);
  const activeBox = () => (lastBox && document.contains(lastBox) && visible(lastBox) ? lastBox : boxes().slice(-1)[0] || null);

  const clean = (t) => String(t || '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  function readThread() {
    let parts = [];
    if (IS_GMAIL) parts = [...document.querySelectorAll('div.a3s.aiL, div.a3s')].filter(visible).map((e) => clean(e.innerText));
    else parts = [...document.querySelectorAll('div[aria-label="Message body"], div[role="document"], div.XbIp4')].filter((e) => visible(e) && !e.matches(COMPOSE_SEL)).map((e) => clean(e.innerText));
    parts = parts.filter(Boolean);
    const seen = new Set(); parts = parts.filter((p) => !seen.has(p) && seen.add(p));
    return parts.slice(-6).join('\n\n---\n\n');
  }
  function readSubject() {
    if (IS_GMAIL) { const c = document.querySelector('input[name="subjectbox"]'); return (c && c.value) || (document.querySelector('h2.hP') || {}).innerText || ''; }
    const c = document.querySelector('input[aria-label*="Subject" i], input[placeholder*="subject" i]'); return (c && c.value) || (document.querySelector('[role="heading"][aria-level="2"]') || {}).innerText || '';
  }
  function readRecipients(box) {
    const root = (box && box.closest('[role="dialog"], form')) || document;
    return [...root.querySelectorAll('span[email], [data-hovercard-id]')].map((e) => e.getAttribute('email') || e.getAttribute('data-hovercard-id')).filter(Boolean).slice(0, 6).join(', ');
  }
  function setSubject(text) {
    const el = IS_GMAIL ? document.querySelector('input[name="subjectbox"]') : document.querySelector('input[aria-label*="Subject" i], input[placeholder*="subject" i]');
    if (!el || el.value) return false; el.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); return true;
  }

  // Keep the signature/quoted text Gmail adds: replace only what is above it.
  function readDraft(box) { const clone = box.cloneNode(true); clone.querySelectorAll('.gmail_quote, .gmail_signature, blockquote').forEach((n) => n.remove()); return clean(clone.innerText); }
  function writeDraft(box, text) {
    const html = String(text).split(/\n{2,}/).map((p) => '<div>' + p.split('\n').map((l) => l.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))).join('<br>') + '</div>').join('<div><br></div>');
    const keep = [...box.querySelectorAll('.gmail_quote, .gmail_signature, blockquote')].map((n) => n.outerHTML).join('');
    box.focus();
    const sel = getSelection(); const range = document.createRange(); range.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(range);
    const ok = document.execCommand && document.execCommand('insertHTML', false, html + (keep ? '<div><br></div>' + keep : ''));
    if (!ok) { box.innerHTML = html + keep; box.dispatchEvent(new InputEvent('input', { bubbles: true })); }
  }

  // ---- the panel (shadow DOM so the mail site's styles cannot break it) ----
  const root = document.createElement('div'); root.style.cssText = 'position:fixed;z-index:2147483646;right:20px;bottom:20px;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
  const sh = root.attachShadow({ mode: 'open' });
  sh.innerHTML = `<style>
  *{box-sizing:border-box}.pill{display:none;align-items:center;gap:8px;border:0;border-radius:999px;background:#101114;color:#fff;padding:10px 16px;font:inherit;font-weight:650;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25)}.pill i{width:9px;height:9px;border-radius:50%;background:#7d9aff;display:block}
  .panel{display:none;width:340px;background:#fff;color:#101114;border:1px solid #dadad6;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.28);overflow:hidden;margin-bottom:10px}
  .hd{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:#101114;color:#fff;font-weight:650}.hd button{background:none;border:0;color:#c9cbd2;font-size:18px;cursor:pointer}
  .bd{padding:12px 14px}textarea{width:100%;min-height:62px;border:1px solid #d5d5dc;border-radius:10px;padding:9px 10px;font:inherit;resize:vertical}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chips button{border:1px solid #d5d5dc;background:#f6f5f1;border-radius:99px;padding:5px 10px;font:inherit;font-size:12.5px;cursor:pointer}
  .go{width:100%;border:0;border-radius:10px;background:#2f5bff;color:#fff;padding:10px;font:inherit;font-weight:650;cursor:pointer}.go[disabled]{opacity:.6;cursor:default}
  .msg{margin-top:10px;font-size:13px;color:#565a63;line-height:1.4}.msg.err{color:#c62828}.msg.ok{color:#1b7a3d}
  </style>
  <div class="panel" id="panel"><div class="hd"><span>Meeting Brain</span><button id="x" title="Close">×</button></div><div class="bd">
  <textarea id="ask" placeholder="Tell me what to write. e.g. “write a follow-up to yesterday’s call with the next steps”"></textarea>
  <div class="chips" id="chips"></div><button class="go" id="go">Write it in my email</button><div class="msg" id="msg">I read this thread and your meeting memory. You review it and press Send yourself.</div></div></div>
  <button class="pill" id="pill"><i></i>Brain</button>`;
  const $ = (id) => sh.getElementById(id);
  document.documentElement.appendChild(root);

  let hasDraft = false;
  function chips() {
    const list = hasDraft ? ['Shorter', 'Friendlier', 'More formal', 'Add next steps', 'Fix grammar'] : ['Reply to this', 'Follow up on our meeting', 'Thank you note', 'Ask for an update'];
    $('chips').innerHTML = list.map((c) => `<button data-c="${c}">${c}</button>`).join('');
    $('go').textContent = hasDraft ? 'Change my draft' : 'Write it in my email';
  }
  const say = (t, cls) => { const m = $('msg'); m.textContent = t; m.className = 'msg ' + (cls || ''); };
  const CHIP_TEXT = { 'Reply to this': 'Reply to this email.', 'Follow up on our meeting': 'Write a follow-up email about our latest meeting with these people: what we discussed, decisions, who does what, next step.', 'Thank you note': 'Write a short thank-you note.', 'Ask for an update': 'Politely ask for an update.', Shorter: 'Make it shorter.', Friendlier: 'Make it friendlier.', 'More formal': 'Make it more formal.', 'Add next steps': 'Add clear next steps with owners and dates.', 'Fix grammar': 'Fix grammar and wording only.' };
  $('chips').onclick = (e) => { const c = e.target.dataset && e.target.dataset.c; if (!c) return; $('ask').value = CHIP_TEXT[c] || c; run(); };

  async function run() {
    const box = activeBox(); if (!box) return say('Click inside the email you are writing first.', 'err');
    const instruction = $('ask').value.trim(); const draft = readDraft(box);
    if (!instruction && !draft) return say('Tell me what to write.', 'err');
    $('go').disabled = true; say('Writing…');
    const r = await chrome.runtime.sendMessage({ type: 'draft', payload: { instruction, draft, thread: readThread(), subject: readSubject(), to: readRecipients(box) } }).catch(() => null);
    $('go').disabled = false;
    if (!r || !r.ok) return say((r && r.error) || 'No answer. Is Meeting Brain open?', 'err');
    writeDraft(box, r.data.body); if (r.data.subject) setSubject(r.data.subject);
    hasDraft = true; chips(); $('ask').value = '';
    say(/\[check:/.test(r.data.body) ? 'Written. Fill in the [check: ...] parts, review, then press Send yourself. Ask me for changes below.' : 'Written in your email. Review it, ask for changes below, then press Send yourself.', 'ok');
  }
  $('go').onclick = run;
  $('ask').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(); e.stopPropagation(); });
  for (const t of ['keyup', 'keypress']) $('ask').addEventListener(t, (e) => e.stopPropagation());
  $('pill').onclick = () => { const p = $('panel'); p.style.display = p.style.display === 'block' ? 'none' : 'block'; if (p.style.display === 'block') { hasDraft = !!(activeBox() && readDraft(activeBox()).length > 40); chips(); $('ask').focus(); } };
  $('x').onclick = () => { $('panel').style.display = 'none'; };

  function tick() { const any = !!activeBox(); $('pill').style.display = any ? 'inline-flex' : 'none'; if (!any) $('panel').style.display = 'none'; }
  new MutationObserver(tick).observe(document.body, { childList: true, subtree: true }); tick(); setInterval(tick, 1500);
  window.__mbx = { readThread, readDraft, writeDraft, readSubject, activeBox, run };
})();
