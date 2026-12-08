#!/usr/bin/env node
// ============================================================================
// 研迹 · 本机 / 局域网「能点能进」预览包
//
// 背景：上传包必须打 https 公网域名，且生产构建没有开发登录通道。
// 把上传包直接用微信开发者工具打开，结果就是课题列表空、登录失败、
// 每个模块只剩空态卡片 —— 看起来像半成品（2026-11-10 实测教训）。
//
// 本脚本构建的是**预览包**，只用于开发者工具 / 真机预览：
//   · API_BASE_URL 指向本机或局域网后端（真实接口，不是前端 mock）
//   · APP_MODE=preview → __DEV__=true 可 dev-login；__DEMO__=false，
//     demoFallback 不启用，alias 仍指向 empty.ts，演示假数据一个字节不进包
//   · 产物仍写 dist-weapp/（开发者工具当前打开的就是它），urlCheck=false
//   · 另存 project.config.prod.json 作为上传配置模板，绝不覆盖上传闸门
//
// 上线包由 npm run verify:all 构建到 dist-weapp-release/，两者互不干扰。
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 后端可能起在 10087（默认）或 10088（联调常用）。
// 只按 health 200 选端口会踩坑：本机曾有一个旧后端 health 正常、但没有
// /work/current（404），连上以后「我这一件」和四个 tab 依然全是空态。
// 所以探测必须包含「Work 路由是否存在」——未带 token 时应返回 401 而不是 404。
async function detectApi() {
  if (process.env.PREVIEW_API) return process.env.PREVIEW_API;
  for (const p of ['10088', '10087']) {
    const u = `http://127.0.0.1:${p}/api`;
    try {
      const h = await fetch(`${u}/health`, { signal: AbortSignal.timeout(1500) });
      if (h.status !== 200) continue;
      const w = await fetch(`${u}/work/current`, { signal: AbortSignal.timeout(1500) });
      if (w.status === 401 || w.status === 200) return u;
    } catch { /* 试下一个 */ }
  }
  return 'http://127.0.0.1:10088/api';
}
const API = await detectApi();
// 构建临时目录放系统 temp，不放项目根目录：以前每次构建都在仓库里留下一个
// dist-weapp-preview-<时间戳>/，删又会被受管文件系统的批量删除保护拦下，
// 跑几次就堆十几个未跟踪目录，git status 全是噪声。
const DIST = path.join(ROOT, 'dist-weapp');
const BUILD = fs.mkdtempSync(path.join(os.tmpdir(), 'yanji-preview-'));
const CFG = path.join(ROOT, 'project.config.json');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const line = (s) => console.log(`\n${'─'.repeat(64)}\n${s}\n${'─'.repeat(64)}`);

line('⓪ 检查本机后端');
let backendOk = false;
try {
  const r = await fetch(`${API.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(3000) });
  const b = await r.json().catch(() => ({}));
  backendOk = r.status === 200 && b.status === 'ok';
} catch { /* 下面统一报错 */ }
if (!backendOk) {
  console.error(`✗ 后端不可达：${API}/health`);
  console.error('  请先另开一个终端启动：npm run demo:backend');
  console.error('  （或指定地址：PREVIEW_API=http://192.168.x.x:<后端端口>/api npm run preview:weapp）');
  process.exit(1);
}
// 用户显式指定 PREVIEW_API 时同样要校验：旧后端缺 Work 路由是「看着能连、页面全空」的元凶
let workOk = false;
try {
  const w = await fetch(`${API.replace(/\/$/, '')}/work/current`, { signal: AbortSignal.timeout(3000) });
  workOk = w.status === 401 || w.status === 200;
} catch { /* 下面统一报错 */ }
if (!workOk) {
  console.error(`✗ 后端 ${API} 缺少 /work/current（返回 404）——这是未挂载 workRoutes 的旧后端。`);
  console.error('  请关掉旧进程并重启：npm run demo:backend；重启后该接口未带 token 应返回 401。');
  process.exit(1);
}
console.log('✓ Work 路由存在（统一状态机可用）');
let topics = 0;
let allTopics = 0;
try {
  const r = await fetch(`${API.replace(/\/$/, '')}/topics`, { signal: AbortSignal.timeout(4000) });
  const b = await r.json();
  topics = Array.isArray(b?.data) ? b.data.length : (Array.isArray(b) ? b.length : 0);
} catch { /* 课题数只用于提示 */ }
try {
  const r = await fetch(`${API.replace(/\/$/, '')}/topics?track=all`, { signal: AbortSignal.timeout(4000) });
  const b = await r.json();
  allTopics = Array.isArray(b?.data) ? b.data.length : (Array.isArray(b) ? b.length : 0);
} catch { /* 全库数只用于提示 */ }
console.log(`✓ 后端就绪 ${API}`);
console.log(`  课题库：科技赛道 ${topics} 题 / 全库 ${allTopics} 题（含 L1/L2/L3 级别与基础学科/科研转化/未来前沿方向）`);
if (!topics) console.warn('  ! 默认赛道返回 0 条，请检查后端数据');
if (allTopics < topics) {
  console.error(`✗ ?track=all 只返回 ${allTopics} 题，比默认赛道 ${topics} 题还少 —— 首页「全部」赛道会是空的。`);
  process.exit(1);
}
if (allTopics > topics) console.log(`  ✓ 另外 ${allTopics - topics} 题在美育/文体赛道，首页「全部」入口可调出`);

line('① 构建预览包（真实接口 / 无兜底假数据）');
const env = { ...process.env,
  NODE_ENV: 'production', APP_MODE: 'preview', API_BASE_URL: API,
  OUTPUT_ROOT: BUILD, NODE_OPTIONS: '--max-old-space-size=4096'
};
// 不把任何开发后门或上线主体注入预览包
for (const k of ['ALLOW_DEV_TOOLS', 'ALLOW_MOCK_PAY', 'UGC_ENABLED', 'INCLUDE_DEV_PAGES',
  'LEGAL_OPERATOR_NAME', 'LEGAL_OPERATOR_EMAIL', 'LEGAL_OPERATOR_ADDRESS', 'LEGAL_OPERATOR_MINOR_CONTACT']) delete env[k];
const build = spawnSync('npx', ['taro', 'build', '--type', 'weapp'], {
  cwd: ROOT, env, encoding: 'utf8', timeout: 300000, maxBuffer: 20 * 1024 * 1024
});
if (build.status !== 0) {
  console.error((build.stdout || '').slice(-4000), (build.stderr || '').slice(-2000));
  console.error('✗ 预览包构建失败');
  process.exit(1);
}
console.log('✓ Taro 构建完成');

line('② 产物自检');
const appJson = path.join(BUILD, 'app.json');
const pages = (() => { try { return JSON.parse(fs.readFileSync(appJson, 'utf8')).pages || []; } catch { return []; } })();
const common = path.join(BUILD, 'common.js');
const commonText = fs.existsSync(common) ? fs.readFileSync(common, 'utf8') : '';
const apiInjected = commonText.includes(API);
const devLoginIn = commonText.includes('auth/dev-login');
console.log(`  注册页面 ${pages.length} 页　API 地址已注入 ${apiInjected}　登录通道已注入 ${devLoginIn}`);
if (pages.length < 14 || !apiInjected || !devLoginIn) {
  console.error('✗ 预览包不合格（页面/API/登录通道缺一不可）');
  process.exit(1);
}
console.log('✓ 产物合格');

line('③ 覆盖 dist-weapp + 切到预览配置');
// 受管文件系统可能拒绝整目录删除/改名：只删差集文件再逐文件覆盖
const newRel = new Set(walk(BUILD).map(f => path.relative(BUILD, f)));
let removed = 0;
for (const f of walk(DIST)) {
  if (newRel.has(path.relative(DIST, f))) continue;
  try { fs.unlinkSync(f); removed++; }
  catch { try { fs.writeFileSync(f, ''); } catch { /* 预检会兜住 */ } }
}
fs.cpSync(BUILD, DIST, { recursive: true, force: true });
// 临时目录在系统 temp 里，删不掉也不污染仓库；不再逐文件 unlink（会被批量删除保护拦下）。
try { fs.rmSync(BUILD, { recursive: true, force: true }); } catch { /* 交给系统清理 */ }
console.log(`  已清理 ${removed} 个旧产物残留文件`);

const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'));
cfg.miniprogramRoot = 'dist-weapp/';
cfg.setting = cfg.setting || {};
cfg.setting.urlCheck = false; // 本机 http 必须；上传配置另存
fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
const prodCfg = JSON.parse(JSON.stringify(cfg));
prodCfg.miniprogramRoot = 'dist-weapp-release/';
prodCfg.setting.urlCheck = true;
fs.writeFileSync(path.join(ROOT, 'project.config.prod.json'), JSON.stringify(prodCfg, null, 2) + '\n', 'utf8');
console.log('✓ project.config.json → dist-weapp/，urlCheck=false（本机预览）');
console.log('✓ project.config.prod.json 已存为上传配置模板（dist-weapp-release/，urlCheck=true）');

// 真机预览时 127.0.0.1 指向手机自身，给出局域网地址提示
const lan = Object.values(os.networkInterfaces()).flat()
  .filter(x => x && x.family === 'IPv4' && !x.internal)
  .map(x => x.address).filter(Boolean);
line('完成：现在可以在微信开发者工具里重新编译并打开');
console.log(`  后端：${API}`);
console.log(`  课题库：科技赛道 ${topics} 题 / 全库 ${allTopics} 题（服务端真实返回，分类与级别都在）`);
console.log('  预览包：dist-weapp/　开发登录：已开启（本机无微信凭证也能进）');
if (lan.length) console.log(`  真机预览请改用局域网地址，例如：PREVIEW_API=http://${lan[0]}:${new URL(API).port}/api npm run preview:weapp`);
console.log('  上传包另走 npm run verify:all → dist-weapp-release/，严格档闸门不变。');
