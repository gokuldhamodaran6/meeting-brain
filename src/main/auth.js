// Email one-time-code sign in against Supabase Auth over plain REST. No password to store or leak.
const secrets = require('./secrets');
const config = require('./config');
const base = () => { const c = config.get(); return c.supabaseUrl && c.supabaseAnonKey ? c : null; };
const hdr = (c, tok) => ({ 'content-type': 'application/json', apikey: c.supabaseAnonKey, ...(tok ? { authorization: `Bearer ${tok}` } : {}) });
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
async function post(c, p, body, tok) {
  let r; try { r = await fetch(c.supabaseUrl + p, { method: 'POST', headers: hdr(c, tok), body: JSON.stringify(body) }); } catch { throw new Error('Could not reach the sign-in service. Check your internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 429 ? 'Too many tries. Wait a minute and try again.' : (j.msg || j.error_description || j.message || 'Sign in failed.'));
  return j;
}
const status = () => {
  if (!base()) return { configured: false, signedIn: false };
  try { const s = JSON.parse(secrets.get('session') || 'null'); return s ? { configured: true, signedIn: true, email: s.email } : { configured: true, signedIn: false }; } catch { return { configured: true, signedIn: false }; }
};
async function sendCode(email) {
  const c = base(); if (!c) throw new Error('Sign in is not switched on yet.');
  if (!validEmail(email)) throw new Error('Enter a valid email address.');
  await post(c, '/auth/v1/otp', { email: email.trim(), create_user: true });
  return true;
}
async function verify(email, code) {
  const c = base(); if (!c) throw new Error('Sign in is not switched on yet.');
  if (!/^\d{6,8}$/.test(String(code).trim())) throw new Error('Enter the code from the email.');
  const j = await post(c, '/auth/v1/verify', { type: 'email', email: email.trim(), token: String(code).trim() });
  secrets.set('session', JSON.stringify({ email: email.trim(), access: j.access_token, refresh: j.refresh_token, at: Date.now() }));
  return status();
}
function signOut() { secrets.del('session'); return status(); }
module.exports = { status, sendCode, verify, signOut, validEmail };
