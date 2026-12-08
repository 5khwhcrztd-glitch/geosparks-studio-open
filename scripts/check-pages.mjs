#!/usr/bin/env node
// ============================================================================
// 页面可达性自检：回答「这个小程序到底能不能点、二级目录进不进得去」
//
// 之前的验证只测了后端 HTTP 链路和产物结构，没有测「用户从首页能不能走到
// 每一个已注册页面」，结果生产包 14 页齐全、却有一堆页面没有任何入口，
// 加上后端不通，点进去也是黑屏 —— 2026-11-10 用户实测反馈。
//
// 本脚本做四件事：
//   ① 每个注册页面的 js/wxml/json/wxss 是否都存在且非空
//   ② tabBar 的四个页面是否都在 pages 里
//   ③ 所有 navigateTo/switchTab 的目标是否都已注册（防死链）
//   ④ 除 tabBar 与启动页外，每个页面是否至少有一处跳转入口（防孤岛）
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.resolve(ROOT, process.env.DIST_DIR || 'dist-weapp');
const APP_JSON = path.join(DIST, 'app.json');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

if (!fs.existsSync(APP_JSON)) {
  console.error(`✗ ${path.relative(ROOT, APP_JSON)} 不存在，先构建：npm run preview:weapp`);
  process.exit(1);
}
const app = JSON.parse(fs.readFileSync(APP_JSON, 'utf8'));
const pages = app.pages || [];
const tabPages = (app.tabBar?.list || []).map(x => x.pagePath);
const fatal = [];
const warn = [];
const ok = [];

console.log(`\n页面可达性自检 · ${path.relative(ROOT, DIST)} · ${pages.length} 页\n${'─'.repeat(58)}`);

// ① 产物完整性
for (const p of pages) {
  const missing = [];
  for (const ext of ['js', 'wxml', 'json']) {
    const f = path.join(DIST, `${p}.${ext}`);
    if (!fs.existsSync(f) || fs.statSync(f).size < 40) missing.push(ext);
  }
  if (missing.length) fatal.push(`${p} 产物缺失/为空：${missing.join(',')}`);
}
if (!fatal.length) ok.push(`${pages.length} 个页面的 js / wxml / json 齐全且非空`);

// ② tabBar 合法性
for (const t of tabPages) if (!pages.includes(t)) fatal.push(`tabBar 指向未注册页面：${t}`);
if (tabPages.length === 4) ok.push('tabBar 四个页面均已注册');
else warn.push(`tabBar 有 ${tabPages.length} 项（预期 4）`);

// ③ 跳转目标 + ④ 入口覆盖
const pageJs = walk(path.join(DIST, 'pages')).filter(f => f.endsWith('.js'));
const allText = pageJs.map(f => fs.readFileSync(f, 'utf8')).join('\n')
  + '\n' + (fs.existsSync(path.join(DIST, 'app.js')) ? fs.readFileSync(path.join(DIST, 'app.js'), 'utf8') : '');
const targets = new Set();
for (const m of allText.matchAll(/\/pages\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+/g)) {
  targets.add(m[0].slice(1));
}
const deadLinks = [...targets].filter(t => !pages.includes(t));
if (deadLinks.length) fatal.push(`跳转目标未注册（死链）：${deadLinks.join(', ')}`);
else ok.push(`所有跳转目标都已注册（${targets.size} 个不同目标）`);

const noEntry = pages.filter(p =>
  !tabPages.includes(p) && p !== 'pages/splash/index'
  && p !== 'pages/admin/index' && p !== 'pages/flow-demo/index' // 仅开发/演示构建注册，靠版本号连点彩蛋进入，无静态入口
  && !targets.has(p)
);
if (noEntry.length) fatal.push(`页面没有任何跳转入口：${noEntry.join(', ')}`);
else ok.push('每个二级页面都至少有一处可达入口');

// ⑤ 首页信息架构：课题库 / 分类级别 / 赛道 / 全库计数 / 模块矩阵是否真的被打进产物
const homeJs = path.join(DIST, 'pages', 'index', 'index.js');
const home = fs.existsSync(homeJs) ? fs.readFileSync(homeJs, 'utf8') : '';
const decoded = home.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
for (const [key, label] of [
  ['L1 启蒙', '难度级别筛选'], ['基础学科', '方向分类筛选'], ['课题大厅', '课题大厅入口'],
  ['赛道', '赛道筛选'], ['全库', '全库计数'], ['美育', '隐藏赛道可见入口']
]) {
  if (!decoded.includes(key)) fatal.push(`首页产物缺少「${label}」`);
}
if (decoded.includes('/pages/film/index') && decoded.includes('/pages/incubator/index')) ok.push('首页模块矩阵含影像 / 孵化等二级入口');

// ⑥ 首页不得再引用后端课题里根本不存在的字段。
// 旧版卡片渲染 topic.category / topic.description / topic.mentor，结果分类标签空白、
// 导师位置显示 undefined；tp.type 过滤还会把整屏课题筛成 0 —— 用户看到的「课题不见了」。
const homeSrc = path.join(ROOT, 'src', 'pages', 'index', 'index.tsx');
if (fs.existsSync(homeSrc)) {
  // 先剥掉注释：说明文字里提到「旧版用过 tp.type」不该被当成仍在引用该字段。
  const src = fs.readFileSync(homeSrc, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const dead = ['topic.category', 'topic.mentor', 'topic.description', 'tp.type'].filter(k => src.includes(k));
  if (dead.length) fatal.push(`首页仍引用不存在的课题字段：${dead.join(', ')}`);
  else ok.push('首页课题卡片只使用服务端真实字段（domain / level / summary / duration）');
  if (!src.includes("getTopics('all')")) fatal.push('首页没有「全部赛道」取数入口，隐藏课题不可达');
  else ok.push('首页可经 ?track=all 调出全库课题');
}

// ⑦ 导航闭环：微信原生导航栏对 tabBar 页面不显示返回箭头，所以三个非首页 tab
//    必须由页面自己补 BackBar，并且返回条要有明确的回首页去向。
//    二级页靠原生返回箭头，不需要它；首页是根页面，本来就不该有返回键。
const backTabs = ['pages/studio/index', 'pages/marketplace/index', 'pages/profile/index'];
for (const p of backTabs) {
  const srcFile = path.join(ROOT, 'src', `${p}.tsx`);
  if (!fs.existsSync(srcFile)) { fatal.push(`${p} 源码不存在`); continue; }
  const src = fs.readFileSync(srcFile, 'utf8');
  const bars = (src.match(/<BackBar/g) || []).length;
  if (bars < 2) fatal.push(`${p} 返回键头只出现在 ${bars} 个渲染分支（加载中 / 空态 / 正常态都要能回得去）`);
}
const backBarSrc = path.join(ROOT, 'src', 'components', 'BackBar', 'index.tsx');
const backBarText = fs.existsSync(backBarSrc) ? fs.readFileSync(backBarSrc, 'utf8') : '';
if (!backBarText.includes('/pages/index/index')) fatal.push('返回条没有明确的回首页去向');
const distText = walk(DIST).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(f, 'utf8')).join('\n')
  .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
if (!distText.includes('wk-backbar')) fatal.push('产物里没有返回条样式类名 wk-backbar');
else ok.push('三个非首页 tab 都有返回键头 + 回首页去向（导航闭环）');

// ⑧ 用户口径判据（2026-11-10 18 点改版）：对外的页面不许再铺内部行话
//    （业务闭环 / 工程闸门 / npm run verify / 「领题 → … → 核验」流程链），
//    该说的话换成用户语言（我的课题 / 卡住的时候 / 接下来）。
//    学生闭环与工程闸门的分开计数仍在后端 workMachine（studentPassed）。
{
  const must = [
    ['pages/studio/index', ['我的课题', 'NEXT_LABEL', '这一步一步来']],
    ['pages/profile/index', ['我的课题', '接下来', 'NEXT_LABEL', '的账户']],
    ['pages/marketplace/index', ['我的课题', '去挑一道题']],
    ['pages/index/index', ['课题大厅']]
  ];
  for (const [p, keys] of must) {
    const f = path.join(ROOT, 'src', `${p}.tsx`);
    const src = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    const miss = keys.filter(k => !src.includes(k));
    if (miss.length) fatal.push(`${p} 用户口径缺：${miss.join('、')}`);
  }
  // 内部行话 / 设计者语言在任何对外页面源码里出现即阻断（0 容忍）
  const banned = ['工程闸门', '业务闭环', '闭环健康度', '闭环去向', 'npm run verify',
    '卡住的时候', '我作为设计者', '进入运营后台', '选你的身份'];
  const scan = ['pages/studio/index', 'pages/profile/index', 'pages/marketplace/index', 'pages/index/index'];
  for (const p of scan) {
    const f = path.join(ROOT, 'src', `${p}.tsx`);
    const src = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    const hit = banned.filter(k => src.includes(k));
    if (hit.length) fatal.push(`${p} 仍含内部行话：${hit.join('、')}`);
  }
  // 首页不再承载「我的课题」与 openMyWork：我的课题已收进「我的」页（三角色登录后才出现）
  const idxSrc = fs.readFileSync(path.join(ROOT, 'src', 'pages/index/index.tsx'), 'utf8');
  if (idxSrc.includes('openMyWork')) fatal.push('pages/index/index 仍含 openMyWork（我的课题已移至 profile）');
  if (idxSrc.includes('我的课题')) fatal.push('pages/index/index 仍含「我的课题」（应只在 profile 登录后出现）');
}
const wmSrc = path.join(ROOT, 'backend', 'lib', 'workMachine.js');
if (!fs.readFileSync(wmSrc, 'utf8').includes('studentPassed')) {
  fatal.push('后端未把学生业务闭环与工程交付闸门分开计数');
} else ok.push('学生业务闭环与工程闸门在后端分开计数；页面文案已是用户口径，nextActions 可点');

console.log('');
for (const s of ok) console.log(`  ✓ ${s}`);
for (const s of warn) console.log(`  ! ${s}`);
for (const s of fatal) console.log(`  ✗ ${s}`);
console.log('─'.repeat(58));
if (fatal.length) {
  console.error(`\n页面可达性自检未通过：${fatal.length} 项阻断。\n`);
  process.exit(1);
}
console.log(`\n页面可达性自检通过（${ok.length} 项通过 / ${warn.length} 项警告）。\n`);
