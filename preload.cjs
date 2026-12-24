const { contextBridge, ipcRenderer } = require('electron')
const invoke =
  (k) =>
  (...args) =>
    ipcRenderer.invoke(k, ...args)
contextBridge.exposeInMainWorld('native', {
  request: invoke('api'),
  browse: invoke('browse'),
  control: invoke('control'),
  notice: invoke('notice'),
  photos: invoke('photos'),
  location: (fn) => ipcRenderer.on('location', (_, s) => fn(s)),
})
