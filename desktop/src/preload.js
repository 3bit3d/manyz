const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('manyz', {
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  add: (name) => ipcRenderer.send('add', name),
  switchTo: (id) => ipcRenderer.send('switch', id),
  remove: (id) => ipcRenderer.send('remove', id),
  rename: (id, name) => ipcRenderer.send('rename', id, name),
  reload: (id) => ipcRenderer.send('reload', id),
  overlay: (on) => ipcRenderer.send('overlay', on),
  menu: (id) => ipcRenderer.send('menu', id),
  onAskRename: (cb) => ipcRenderer.on('ask-rename', (_e, id) => cb(id)),
  toggleAi: () => ipcRenderer.send('ai:toggle'),
  toggleTheme: () => ipcRenderer.send('theme:toggle'),
  openSettings: (tab) => ipcRenderer.send('settings:open', tab),
  devtools: (id) => ipcRenderer.send('devtools', id),
});
