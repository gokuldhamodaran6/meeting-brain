const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, a) => ipcRenderer.invoke(ch, a).then((r) => { if (!r.ok) throw new Error(r.error); return r.data; });
const on = (ch, cb) => { const f = (_e, p) => cb(p); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
contextBridge.exposeInMainWorld('mb', {
  platform: process.platform,
  call, onDelta: (cb) => on('brain:delta', cb), onStt: (cb) => on('stt:event', cb), onUpdate: (cb) => on('update:state', cb), onSetup: (cb) => on('setup:progress', cb),
});
