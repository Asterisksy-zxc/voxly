// Мост между страницами и main.cjs. Страница Voxly узнаёт отсюда, что она
// в приложении для Windows, и показывает адрес для телефона («Настройки → Подключение»).
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('voxlyDesktop', {
  info: () => ipcRenderer.sendSync('voxly:info'),
  changeKey: () => ipcRenderer.send('voxly:change-key'),
  openData: () => ipcRenderer.send('voxly:open-data'),
});

// Экран первого запуска (setup.html): ключ Gemini, запуск сервера, ошибки
contextBridge.exposeInMainWorld('voxlySetup', {
  getState: () => ipcRenderer.invoke('setup:get-state'),
  onState: (cb) => ipcRenderer.on('setup:state', (_e, state) => cb(state)),
  submitKey: (key) => ipcRenderer.invoke('setup:submit-key', key),
  retry: () => ipcRenderer.send('setup:retry'),
  cancel: () => ipcRenderer.send('setup:cancel'),
  openLog: () => ipcRenderer.send('setup:open-log'),
  openLink: (url) => ipcRenderer.send('setup:open-link', url),
});
