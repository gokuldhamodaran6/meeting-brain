// The page cannot call the desktop app directly (browser security), so the content script asks this worker.
const BASE = 'http://127.0.0.1:47821';
async function token() { const { code } = await chrome.storage.local.get('code'); return (code || '').trim(); }
async function call(path, body) {
  const t = await token();
  if (!t) return { ok: false, error: 'Not connected yet. Click the Meeting Brain icon in Chrome and paste your code.' };
  let r;
  try { r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch { return { ok: false, error: 'I cannot reach Meeting Brain. Open the app on your computer and try again.' }; }
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) return { ok: false, error: j.error || 'Something went wrong (' + r.status + ').' };
  return { ok: true, data: j };
}
chrome.runtime.onMessage.addListener((msg, _s, send) => {
  if (msg && msg.type === 'draft') call('/draft', msg.payload).then(send);
  else if (msg && msg.type === 'status') call('/status').then(send);
  else return false;
  return true;
});
