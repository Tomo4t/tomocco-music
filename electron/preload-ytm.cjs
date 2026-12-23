// Preload for the hidden music.youtube.com window.
// Gives the injected main-world script one narrow channel back to the app.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__tmBridge', {
  emit: (type, data) => {
    if (typeof type !== 'string') return;
    try {
      ipcRenderer.send('ytm:event', type, JSON.parse(JSON.stringify(data ?? null)));
    } catch {}
  },
});
