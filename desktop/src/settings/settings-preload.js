const { contextBridge, ipcRenderer } = require('electron');

async function call(method, ...args) {
  const r = await ipcRenderer.invoke('settings', method, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

contextBridge.exposeInMainWorld('api', {
  call,
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onLogUpdated: (cb) => ipcRenderer.on('log-updated', () => cb()),
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (_e, t) => cb(t)),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (_e, s) => cb(s)),
});
