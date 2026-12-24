const { contextBridge, ipcRenderer } = require('electron')
const invoke =
  (k) =>
  (...args) =>
    ipcRenderer.invoke(k, ...args)
contextBridge.exposeInMainWorld('native', {
  request: invoke('api'),
  autofill: invoke('autofill'),
  browse: invoke('browse'),
  control: invoke('control'),
  notice: invoke('notice'),
  dragPhotos: () => ipcRenderer.send('drag-photos'),
  cursor: (fn) => ipcRenderer.on('cursor', (_, ctx) => fn(ctx)),
  hint: (fn) => ipcRenderer.on('hint', (_, s) => fn(s)),
  photos: invoke('photos'),
  location: (fn) => ipcRenderer.on('location', (_, s) => fn(s)),
})
