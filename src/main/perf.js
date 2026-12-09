// Lightweight timing log, so "it lags" turns into numbers: how long each stage really takes on THIS computer.
const KINDS = ['stt', 'embed', 'assign', 'partial'];
class Perf {
  constructor() { this.s = {}; KINDS.forEach((k) => { this.s[k] = []; }); this.rtf = []; this.lag = []; this.bench = null; this.model = ''; this.partialsOk = false; this.drops = { partial: 0, embed: 0 }; }
  rec(kind, ms) { const a = this.s[kind]; if (!a) return; a.push(ms); if (a.length > 120) a.shift(); }
  recRtf(took, dur) { if (dur > 0.6) { this.rtf.push(took / dur); if (this.rtf.length > 120) this.rtf.shift(); } }
  recLag(ms) { this.lag.push(ms); if (this.lag.length > 240) this.lag.shift(); }
  static stat(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return { n: s.length, avg: s.reduce((p, q) => p + q, 0) / s.length, p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))], max: s[s.length - 1] }; }
  report(env = {}, ui = {}) {
    const f = (st, u = 'ms', d = 0) => (st ? `avg ${st.avg.toFixed(d)}${u}, p95 ${st.p95.toFixed(d)}${u}, worst ${st.max.toFixed(d)}${u} (${st.n})` : 'no data yet');
    const rtf = Perf.stat(this.rtf), lines = [
      `Meeting Brain speed report`, `Computer: ${env.platform || '?'} ${env.arch || ''}, ${env.cores || '?'} cores, ${env.mem || '?'} GB, app ${env.version || '?'}`,
      `Speech model: ${this.model || '?'}${this.bench != null ? `, start-up test ${this.bench} ms for 2 s of audio` : ''}; live partial text: ${this.partialsOk ? 'on' : 'off (computer too slow for it)'}`,
      `Transcribing a phrase: ${f(Perf.stat(this.s.stt))}`, `Speed vs speech (1.0 = same as real time, lower is better): ${rtf ? `avg ${rtf.avg.toFixed(2)}, p95 ${rtf.p95.toFixed(2)}, worst ${rtf.max.toFixed(2)}` : 'no data yet'}`,
      `Voice analysis: ${f(Perf.stat(this.s.embed))}`, `Who-is-speaking decision: ${f(Perf.stat(this.s.assign), 'ms', 1)}`, `Live partial text: ${f(Perf.stat(this.s.partial))}; skipped while busy: ${this.drops.partial}; voice analysis skipped while busy: ${this.drops.embed}`,
      `App engine delay (should stay near 0): ${f(Perf.stat(this.lag), 'ms', 1)}`,
    ];
    if (env.crashes) lines.push(`Engine crashes (last lines of crash.log):\n${env.crashes}`); else lines.push('Engine crashes: none');
    if (ui.lag) lines.push(`Window delay: ${f(ui.lag, 'ms', 1)}`); if (ui.render) lines.push(`Redrawing the transcript: ${f(ui.render, 'ms', 1)}`);
    return lines.join('\n');
  }
}
module.exports = { Perf };
