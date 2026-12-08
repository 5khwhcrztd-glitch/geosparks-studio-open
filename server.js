// ⚠️ 此文件已弃用 —— 业务后端已迁移到 backend/server.js，Electron 壳在 electron/main.js
// 保留此垫片以兼容旧的 `node server.js` / `electron server.js` 调用习惯。
// 新入口：
//   后端独立服务：npm run start:backend
//   桌面端：      npm run start:electron
if (process.env.ELECTRON_RUN_AS_NODE || process.versions.electron) {
  // Electron 旧入口：加载加固后的主进程
  require('./electron/main.js');
} else {
  console.warn('[deprecated] server.js 已迁移到 backend/server.js，正在转发...');
  require('./backend/server.js');
}
