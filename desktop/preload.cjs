// 설정 창에서 쓸 수 있는 앱 기능 (오버레이 창 켜고 끄기, 에셋 폴더 열기). 다른 것은 열어 주지 않는다.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('minionApp', {
  overlayStatus: () => ipcRenderer.invoke('overlay:status'),
  overlayStart: () => ipcRenderer.invoke('overlay:start'),
  overlayStop: () => ipcRenderer.invoke('overlay:stop'),
  overlayToggle: () => ipcRenderer.invoke('overlay:toggle'),
  openAssets: () => ipcRenderer.invoke('assets:open'),
  pickFolder: () => ipcRenderer.invoke('assets:pickFolder'),
  version: () => ipcRenderer.invoke('app:version'),
});
