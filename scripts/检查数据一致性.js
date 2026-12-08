#!/usr/bin/env node
// ============================================================================
// 课题数据一致性检查：topics.json 是唯一数据源，其余四张表都是它的派生视图。
// 派生表一旦漂移，用户看到的就是「下单失败 / 买错物料 / 英文页面夹中文」，
// 而这三种故障在代码里都不报错，只有跑这个脚本才看得见。
//
//   ① topics.json          主数据（标题 / 价格 / 阶段 / 赛道 / 硬件）
//   ② backend/config/kits.json     供应链交付物（sku / 供应商 / 登记状态）
//   ③ src/config/materialMap.ts    家长采购清单（1688/淘宝搜索词）
//   ④ src/i18n/topicsEn.ts         英文覆盖层（按 stepId 对齐）
//   ⑤ topics.json 里的 hardware     首页「核心硬件」栏
//
// 用法：node scripts/检查数据一致性.js     （npm run check:data）
// 退出码：0 全部通过（可以有 pending 警告）；1 有硬错误，不要发布。
// ============================================================================
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const errors = [];
const warnings = [];

const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// ---------------------------------------------------------------- ① 主数据
const topicsRaw = fs.readFileSync(path.join(ROOT, 'topics.json'), 'utf8');
let topicsDoc;
try {
  topicsDoc = JSON.parse(topicsRaw);
} catch (e) {
  console.error('✗ topics.json 解析失败：' + e.message);
  process.exit(1);
}
const topics = topicsDoc.topics || [];
const banners = topicsDoc.banners || [];

const ids = topics.map((t) => t.id);
const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupIds.length) err(`topics.json 有重复 id：${[...new Set(dupIds)].join(', ')}`);

const STEP_COUNT = { 1: 3, 2: 4, 3: 6 }; // L1/L2/L3 的验证段数约定
for (const t of topics) {
  if (!t.id) err('存在没有 id 的课题');
  if (!String(t.title || '').trim()) err(`${t.id} 标题为空`);
  if (!String(t.summary || '').trim()) err(`${t.id} 简介为空`);
  if (!(Number(t.price) > 0)) err(`${t.id} 价格异常：${t.price}`);
  if (!t.track) err(`${t.id} 缺 track 字段（赛道过滤会把它漏掉）`);
  const kids = t.children || [];
  if (!kids.length) err(`${t.id} 没有验证阶段`);
  const stepIds = kids.map((c) => c.stepId);
  if (new Set(stepIds).size !== stepIds.length) err(`${t.id} 阶段 stepId 重复`);
  for (const c of kids) {
    if (!c.stepId || !c.title || !c.desc) err(`${t.id}/${c.stepId || '?'} 阶段字段不完整`);
  }
  const expect = STEP_COUNT[t.level];
  if (expect && kids.length !== expect) {
    err(`${t.id} 等级 L${t.level} 应为 ${expect} 段，实际 ${kids.length} 段`);
  }
}
const bannerBad = banners.filter((b) => !ids.includes(b.targetTopicId));
if (bannerBad.length) err(`banner 指向不存在的课题：${bannerBad.map((b) => b.targetTopicId).join(', ')}`);

const tech = topics.filter((t) => t.track === 'tech');

// ------------------------------------------------------- ② 供应链交付物目录
let kitDoc;
try {
  kitDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/config/kits.json'), 'utf8'));
} catch (e) {
  console.error('✗ backend/config/kits.json 解析失败：' + e.message);
  process.exit(1);
}
const kits = kitDoc.kits || {};
const kitIds = Object.keys(kits);

for (const id of kitIds) {
  if (!ids.includes(id)) err(`kits.json 有孤儿条目：${id}（topics.json 里没有这个课题）`);
}
const missingKit = tech.filter((t) => !kits[t.id]);
if (missingKit.length) err(`科技课题缺交付物映射（下单会失败）：${missingKit.map((t) => t.id).join(', ')}`);

const skuSeen = new Map();
for (const [id, k] of Object.entries(kits)) {
  if (!k.sku || !k.vendor || !k.name) err(`kits.json ${id} 字段不完整（name/sku/vendor 必填）`);
  if (!kitDoc.vendors || !kitDoc.vendors[k.vendor]) err(`kits.json ${id} 的 vendor「${k.vendor}」未在 vendors 里登记`);
  if (!['active', 'pending'].includes(k.status)) err(`kits.json ${id} 的 status 必须是 active 或 pending`);
  if (skuSeen.has(k.sku)) err(`SKU 重复：${k.sku} 同时出现在 ${skuSeen.get(k.sku)} 和 ${id}`);
  skuSeen.set(k.sku, id);
  if (k.legacySku && skuSeen.has(k.legacySku)) {
    err(`SKU 冲突：${id} 的 legacySku ${k.legacySku} 与在用 SKU 重复`);
  }
}
const pending = Object.entries(kits).filter(([, k]) => k.status === 'pending').map(([id]) => id);
if (pending.length) {
  warn(`${pending.length} 个 SKU 尚未在供应商目录登记（status=pending）：${pending.join(', ')}`);
}

// ------------------------------------------- ③ 采购清单（materialMap.ts 只读 TS 文本）
const matSrc = fs.readFileSync(path.join(ROOT, 'src/config/materialMap.ts'), 'utf8');
const matKeys = [...matSrc.matchAll(/^ {2}'([A-Z0-9-]+)':\s*\[/gm)].map((m) => m[1]);
for (const id of matKeys) {
  if (!ids.includes(id)) err(`materialMap 有孤儿条目：${id}`);
}
const missingMat = tech.filter((t) => !matKeys.includes(t.id));
if (missingMat.length) err(`科技课题缺采购清单条目（哪怕是空数组也要显式列出）：${missingMat.map((t) => t.id).join(', ')}`);

// ----------------------------------------------- ④ 英文覆盖层（topicsEn.ts）
const enSrc = fs.readFileSync(path.join(ROOT, 'src/i18n/topicsEn.ts'), 'utf8');
const enIdx = [...enSrc.matchAll(/^ {2}'([A-Z0-9-]+)':\s*\{/gm)].map((m) => ({ id: m[1], start: m.index }));
const enBlocks = {};
enIdx.forEach((b, i) => {
  enBlocks[b.id] = enSrc.slice(b.start, i + 1 < enIdx.length ? enIdx[i + 1].start : enSrc.length);
});
for (const id of Object.keys(enBlocks)) {
  if (!ids.includes(id)) err(`topicsEn 有孤儿条目：${id}`);
}
for (const t of topics) {
  const b = enBlocks[t.id];
  if (!b) {
    err(`${t.id} 没有英文条目（EN 模式整题回退中文）`);
    continue;
  }
  const enKeys = [...b.matchAll(/'(STEP-[A-Z0-9]+)':/g)].map((m) => m[1]);
  const zhKeys = (t.children || []).map((c) => c.stepId);
  if (enKeys.join() !== zhKeys.join()) {
    err(`${t.id} 英文阶段键与中文不一致：EN[${enKeys.join(',')}] vs ZH[${zhKeys.join(',')}]`);
    continue;
  }
  const phases = [...b.matchAll(/'(STEP-[A-Z0-9]+)':\s*\{\s*title:\s*'Phase (\d+):/g)];
  phases.forEach((m, i) => {
    if (Number(m[2]) !== i + 1) err(`${t.id}/${m[1]} 英文标 Phase ${m[2]}，实际是第 ${i + 1} 段`);
  });
  if (phases.length !== enKeys.length) err(`${t.id} 有英文阶段标题缺 Phase 编号`);
}

// ------------------------------------------------------ ⑤ 首页核心硬件字段
for (const t of tech) {
  if (!String(t.hardware || '').trim()) err(`${t.id} 缺 hardware 字段（首页会显示「标准科研套件」兜底文案）`);
}

// ---------------------------------------------------------------- 输出
const line = '─'.repeat(64);
console.log(line);
console.log(`课题 ${topics.length} 道（科技 ${tech.length} / 其他 ${topics.length - tech.length}）`
  + ` | 交付物 ${kitIds.length} | 采购清单 ${matKeys.length} | 英文 ${Object.keys(enBlocks).length}`);
console.log(line);
if (warnings.length) {
  console.log(`⚠ 警告 ${warnings.length} 项`);
  warnings.forEach((w) => console.log('  · ' + w));
}
if (errors.length) {
  console.log(`✗ 错误 ${errors.length} 项`);
  errors.forEach((e) => console.log('  · ' + e));
  console.log(line);
  console.log('结论：数据不一致，先修完再发布。');
  process.exit(1);
}
console.log('✓ 五张表全部对齐：主数据 / 交付物目录 / 采购清单 / 英文层 / 硬件字段');
console.log(line);
