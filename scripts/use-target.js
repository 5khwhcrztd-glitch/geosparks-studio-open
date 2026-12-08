#!/usr/bin/env node
/**
 * 切换微信开发者工具打开哪个包（改 project.config.json 的 miniprogramRoot）
 *
 *   node scripts/use-target.js preview → dist-weapp/           本机预览包（连本机后端、可登录）
 *   node scripts/use-target.js demo    → dist-weapp-demo/      演示包（含演示舱）
 *   node scripts/use-target.js prod    → dist-weapp-release/   上传包（只有这个能传）
 *   node scripts/use-target.js         → 只打印当前指向
 *
 * 2026-11-10 改：以前 prod 指向 dist-weapp，而 dist-weapp 又是开发者工具打开的包。
 * 结果「上传包」和「日常预览包」是同一个目录，跑一次上线验证就把用户正在看的包
 * 换成连不上后端的 https 包，全站空态。现在三个目录彻底分开。
 * preview 档会同时把 urlCheck 设为 false（本机 http），prod 档设为 true。
 *
 * 改完必须「重新编译」（或重开项目）才会生效，工具不会自动重读 miniprogramRoot。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CFG = path.join(ROOT, 'project.config.json');

const TARGETS = {
  // 本机预览包：连本机后端、dev-login 可用、课题库 35 题真实数据；urlCheck 必须关（http）
  preview: { root: 'dist-weapp/', urlCheck: false, label: '本机预览包', note: 'npm run preview:weapp 构建；能点能进，只用于开发者工具 / 真机预览' },
  demo: { root: 'dist-weapp-demo/', urlCheck: false, label: '演示包', note: '含全流程演示舱 / 内部指挥舱 —— 只用于演示，永不上传' },
  // 上传包：npm run verify:all 构建，https 公网域名，urlCheck 必须开
  prod: { root: 'dist-weapp-release/', urlCheck: true, label: '上传包', note: '不含任何演示代码 —— 只有这个可以上传微信后台' }
};

function readCfg() {
  try {
    return JSON.parse(fs.readFileSync(CFG, 'utf8'));
  } catch (e) {
    console.error(`✗ 读不了 project.config.json：${e.message}`);
    process.exit(1);
  }
}

/** 目录里有没有可用的 app.json（没有说明还没构建） */
function built(root) {
  const p = path.join(ROOT, root, 'app.json');
  if (!fs.existsSync(p)) return null;
  try {
    const a = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(a.pages) ? a.pages.length : null;
  } catch {
    return null;
  }
}

const arg = (process.argv[2] || '').toLowerCase();
const cfg = readCfg();
const cur = cfg.miniprogramRoot || '(未设置)';

if (!arg) {
  console.log(`当前指向：${cur}`);
  for (const [k, v] of Object.entries(TARGETS)) {
    const n = built(v.root);
    console.log(`  ${k.padEnd(5)} ${v.root.padEnd(20)} ${n === null ? '尚未构建' : n + ' 页'}`);
  }
  console.log('\n用法：node scripts/use-target.js demo | prod');
  process.exit(0);
}

const t = TARGETS[arg];
if (!t) {
  console.error(`✗ 只支持 demo / prod，收到 "${arg}"`);
  process.exit(1);
}

const pageCount = built(t.root);
if (pageCount === null) {
  console.error(`✗ ${t.root} 里没有 app.json，先构建：`);
  console.error(arg === 'demo' ? '    npm run build:demo:weapp' : '    npm run build:weapp');
  process.exit(1);
}

cfg.miniprogramRoot = t.root;
cfg.setting = cfg.setting || {};
cfg.setting.urlCheck = t.urlCheck;
fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2) + '\n');

console.log(`✓ 已切换到${t.label}`);
console.log(`  miniprogramRoot: ${cur}  →  ${t.root}（${pageCount} 页）`);
console.log(`  urlCheck: ${t.urlCheck}（${t.urlCheck ? '上线包必须开' : '本机 http 必须关'}）`);
console.log(`  说明：${t.note}`);
console.log('\n下一步：回到微信开发者工具，点「编译」（⌘B）。');
console.log('如果模拟器还是老页面，用「工具 → 清除缓存 → 全部清除」再编译一次。');
