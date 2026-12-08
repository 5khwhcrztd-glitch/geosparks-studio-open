// 渲染进程白名单桥：只暴露最小只读信息，不暴露 Node 能力
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('geosparksDesktop', {
  platform: process.platform,
  version: process.versions.electron
});
