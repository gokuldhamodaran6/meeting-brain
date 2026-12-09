// The speech and voice engines run in their own OS processes (so a crash inside the AI runtime cannot close the app).
// This makes the same code work as a separate process (Electron utilityProcess) or, in tests, as a worker thread.
let wt = null; try { wt = require('worker_threads'); } catch { /* not available */ }
const pp = process.parentPort;
const parentPort = pp ? { postMessage: (m) => pp.postMessage(m), on: (ev, fn) => pp.on(ev, (e) => fn(e && e.data !== undefined ? e.data : e)) } : (wt && wt.parentPort);
const workerData = pp ? { cacheDir: process.env.MB_CACHE || '' } : (wt && wt.workerData) || {};
module.exports = { parentPort, workerData };
