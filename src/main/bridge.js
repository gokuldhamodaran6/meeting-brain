// Local bridge so the Meeting Brain Chrome extension can ask the desktop app for email drafts.
// Listens on 127.0.0.1 only, requires a secret token, and only accepts browser-extension origins.
const http = require('http');
const crypto = require('crypto');
const PORT = 47821;
let server = null, token = '';

const originOk = (o) => !o || /^chrome-extension:\/\/[a-p]{32}$/.test(o) || /^moz-extension:\/\//.test(o);
const tokenOk = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function handler(deps) {
  return async (req, res) => {
    const origin = req.headers.origin || '';
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', ...(origin && originOk(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}), 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }); res.end(JSON.stringify(obj)); };
    if (!originOk(origin)) return send(403, { error: 'Not allowed.' });
    if (req.method === 'OPTIONS') return send(204, {});
    const url = (req.url || '').split('?')[0];
    if (url === '/ping') return send(200, { ok: true, app: 'Meeting Brain' });
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!auth || !tokenOk(auth[1], token)) return send(401, { error: 'Not connected. Copy the connection code from Meeting Brain, Account, Email extension.' });
    if (url === '/status') return send(200, { ok: true, version: deps.version(), ai: await deps.aiReady() });
    if (url === '/draft' && req.method === 'POST') {
      let body = ''; let size = 0;
      req.on('data', (d) => { size += d.length; if (size > 400000) { req.destroy(); } else body += d; });
      req.on('end', async () => {
        try { const input = JSON.parse(body || '{}'); const r = await deps.draft({ instruction: String(input.instruction || '').slice(0, 2000), thread: String(input.thread || '').slice(0, 30000), draft: String(input.draft || '').slice(0, 12000), subject: String(input.subject || '').slice(0, 300), to: String(input.to || '').slice(0, 500) }); send(200, r); }
        catch (e) { send(400, { error: e.message || 'Something went wrong.' }); }
      });
      return;
    }
    send(404, { error: 'Unknown.' });
  };
}
function start(deps, tok) { stop(); token = tok; server = http.createServer(handler(deps)); server.on('error', () => { server = null; }); server.listen(PORT, '127.0.0.1'); return PORT; }
function stop() { if (server) { try { server.close(); } catch {} server = null; } }
const running = () => !!server && server.listening;
module.exports = { start, stop, running, PORT, handler, originOk };
