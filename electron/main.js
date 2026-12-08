// ============================================================================
// GeoSparks Studio（研迹）· Electron 桌面壳（加固版）
//
// 与旧版的区别：
//   - 移除 nodeIntegration / contextIsolation:false（原配置允许网页直接调
//     Node 任意执行代码，是严重安全漏洞）
//   - 业务后端不再内嵌在本文件里，独立进程运行：npm run start:backend
//   - 窗口只加载 APP_URL（默认本地后端；上线后指向 https:// 生产域名）
//   - devTools 由 packaging 配置控制，不再用全局快捷键屏蔽（无效且影响调试）
// ============================================================================
const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

const PORT = process.env.PORT || '10087';
const APP_URL = process.env.APP_URL || `http://127.0.0.1:${PORT}`;

// 本地模式：自动拉起后端进程（生产部署时应直接指向远程服务器，不拉本地后端）
let backendProc = null;
function startBackend() {
  if (process.env.APP_URL) return; // 显式指定远程地址时不启动本地后端
  backendProc = spawn(process.execPath, [path.join(__dirname, '..', 'backend', 'server.js')], {
    env: process.env,
    stdio: 'inherit'
  });
  backendProc.on('error', (e) => console.error('[electron] 后端启动失败:', e));
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 390,
    height: 800,
    useContentSize: true,
    resizable: false,
    center: true,
    frame: false,
    webPreferences: {
      // 安全基线：渲染进程与 Node 完全隔离
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.loadURL(APP_URL);
}

app.whenReady().then(() => {
  startBackend();
  // 等本地后端就绪再加载页面
  const target = process.env.APP_URL || APP_URL;
  const waitAndLoad = (retries) => {
    const http = require('http');
    http.get(`${target}/api/health`, (res) => {
      if (res.statusCode === 200) createWindow();
      else retry(retries);
    }).on('error', () => retry(retries));
  };
  const retry = (retries) => {
    if (retries <= 0) { createWindow(); return; } // 后端不可用也要给出页面提示
    setTimeout(() => waitAndLoad(retries - 1), 300);
  };
  waitAndLoad(20);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('quit', () => {
  if (backendProc) backendProc.kill();
});
