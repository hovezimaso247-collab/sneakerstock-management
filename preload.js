// Bridge between the window and the main process. The window only gets these few functions.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  call: (method, ...args) => ipcRenderer.invoke('rpc', method, args), // data logic (lib/service.js)
  sys: (name, ...args) => ipcRenderer.invoke('sys:' + name, ...args), // dialogs, files, backups, updates
  on: (channel, fn) => { const ok = ['nav', 'update', 'data:changed', 'images:progress', 'platform:progress', 'sku:progress', 'invest:progress', 'assistant:tool', 'sync:status']; if (ok.includes(channel)) ipcRenderer.on(channel, (_, payload) => fn(payload)); },
  imgUrl: (file) => file ? 'ssm://img/' + encodeURIComponent(file) : '',
});
