const $ = (id) => document.getElementById(id);
async function check() {
  const st = $('st'); st.className = 's'; $('stt').textContent = 'Checking…';
  const r = await chrome.runtime.sendMessage({ type: 'status' });
  if (r && r.ok) { st.className = 's ok'; $('stt').textContent = r.data.ai ? 'Connected. Your AI is ready.' : 'Connected, but connect an AI in the app (Account).'; }
  else { st.className = 's bad'; $('stt').textContent = (r && r.error) || 'Could not connect.'; }
}
chrome.storage.local.get('code').then(({ code }) => { if (code) { $('c').value = code; check(); } });
$('save').onclick = async () => { await chrome.storage.local.set({ code: $('c').value.trim() }); check(); };
