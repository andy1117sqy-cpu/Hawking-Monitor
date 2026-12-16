const { contextBridge, ipcRenderer } = require('electron');

// The only privileged capability the game page receives: handing a finished PNG to the
// main process, which asks the user where to save it.
contextBridge.exposeInMainWorld('hawking', {
  savePhoto: (bytes, suggestedName) => ipcRenderer.invoke('photo:save', bytes, String(suggestedName ?? '')),
});
