// Preload for the hidden music.youtube.com window.
// Gives the injected main-world script one narrow channel back to the app.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Match the Firefox identity used for this session (see hookLoginHeaders in main.cjs).
webFrame.executeJavaScript(`try{Object.defineProperty(Navigator.prototype,'userAgentData',{get:()=>undefined,configurable:true});Object.defineProperty(Navigator.prototype,'vendor',{get:()=>'',configurable:true});}catch(e){};0`); // (the 0: handing back the last value would fail)

contextBridge.exposeInMainWorld('__tmBridge', {
  emit: (type, data) => {
    if (typeof type !== 'string') return;
    try {
      ipcRenderer.send('ytm:event', type, JSON.parse(JSON.stringify(data ?? null)));
    } catch {}
  },
});
