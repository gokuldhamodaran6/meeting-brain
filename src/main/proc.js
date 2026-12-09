// A supervised child process for one AI engine. If it crashes it is restarted on the next use; after repeated crashes it is switched
// off for the rest of the session and the app carries on without it. Every crash is written to crash.log with the reason.
const path = require('path'); const fs = require('fs');
class Proc {
  constructor({ name, file, env = {}, logDir, onMessage, onDown, fork, maxCrashes = 3, windowMs = 10 * 60 * 1000 }) {
    Object.assign(this, { name, file, env, logDir, onMessage, onDown, forkFn: fork, maxCrashes, windowMs }); this.c = null; this.crashes = []; this.off = false; this.lastErr = ''; this.starts = 0;
  }
  get alive() { return !!this.c; }
  start() {
    if (this.c || this.off) return !!this.c;
    this.starts++; this.lastErr = '';
    const c = this.forkFn(this.file, [], { env: { ...process.env, ...this.env }, serviceName: this.name, stdio: 'pipe' }); this.c = c;
    c.on('message', (m) => { try { this.onMessage(m); } catch { /* a bad message must not stop the app */ } });
    if (c.stderr) c.stderr.on('data', (d) => { this.lastErr = (this.lastErr + String(d)).slice(-600); });
    c.on('exit', (code) => { if (this.c !== c) return; this.c = null; this._down(code); });
    return true;
  }
  post(m) { if (!this.start()) return false; try { this.c.postMessage(m); return true; } catch (e) { this._log('post failed: ' + e.message); return false; } }
  kill() { const c = this.c; this.c = null; if (c) { try { c.kill(); } catch { /* already gone */ } } }
  _down(code) {
    if (code !== 0) { // a normal exit (0) is a shutdown, anything else is a crash
      const now = Date.now(); this.crashes = this.crashes.filter((t) => now - t < this.windowMs); this.crashes.push(now);
      this._log(`exit code ${code}; ${this.lastErr.replace(/\s+/g, ' ').slice(-300)}`);
      if (this.crashes.length >= this.maxCrashes) this.off = true;
    }
    try { this.onDown && this.onDown({ code, off: this.off, crashes: this.crashes.length }); } catch { /* ignore */ }
  }
  _log(t) { try { if (this.logDir) fs.appendFileSync(path.join(this.logDir, 'crash.log'), `${new Date().toISOString()} | ${this.name} | ${t}\n`); } catch { /* logging must never fail the app */ } }
}
module.exports = { Proc };
