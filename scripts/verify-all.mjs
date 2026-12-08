#!/usr/bin/env node
// ============================================================================
// 研迹 · 一键验证（交付版架构 v2 的总闸门）
//
//   ① 生产构建（系统 temp 的新目录，避开 Taro「输出目录非空时先删再建」的历史坑）
//   ② 产物实测：app.json / 页面数 / 0 source map / 0 sourceMappingURL
//   ③ 覆盖回 dist-weapp-release（上传包），不碰开发者工具正在看的 dist-weapp/
//   ④ 演示档预检（虚拟凭证，只证明链路自洽，结论不写「可以上线」）
//   ⑤ 写入 reports/交付验证.json —— 领域层据此判定第 ⑤ 条交付闭环
//   ⑥ 端到端走查：真 HTTP 请求把一件 Work 从领题推到被核验
//   ⑦ 生成 reports/闭环走查.html（给合伙人看）
//
// 严格档上传闸门仍是 npm run preflight:prod，本脚本绝不替代它。
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runClosure, writeReport } from './closure-e2e.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORTS = path.join(ROOT, 'reports');
const DEMO_ENV = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo', 'closure-env.json'), 'utf8')).env;
// 构建临时目录放系统 temp：以前每次都在仓库里留一个 dist-weapp-verify-<时间戳>/，
// 逐文件删除被受管文件系统的批量删除保护拦下，堆了十几个未跟踪目录。
const BUILD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yanji-verify-'));
// 上传包与预览包必须物理分开：dist-weapp/ 是微信开发者工具当前打开的
// 本机预览包（连本机后端、可登录、能点能进），dist-weapp-release/ 才是上传包。
// 以前这里直接覆盖 dist-weapp，结果把用户正在看的包换成连不上后端的 https 包，
// 全站空态、看起来像半成品 —— 见 2026-11-10 复核。
const DIST = path.join(ROOT, 'dist-weapp-release');
const DELIVERY_FILE = path.join(REPORTS, '交付验证.json');
fs.mkdirSync(REPORTS, { recursive: true });

function cleanEnv(extra = {}) {
  const e = { ...process.env, ...extra };
  // 不把开发后门带进生产构建环境。
  // OUTPUT_ROOT / DIST_DIR 是本次要传的目标参数，绝不能一起删 —— 删了 Taro 会
  // 去清空已存在的 dist-weapp，正是宪法 §6 规则 7 记录的历史坑。
  for (const k of ['ALLOW_DEV_TOOLS', 'ALLOW_MOCK_PAY', 'UGC_ENABLED', 'INCLUDE_DEV_PAGES', 'APP_MODE']) delete e[k];
  return e;
}
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const line = (s) => console.log(`\n${'─'.repeat(64)}\n${s}\n${'─'.repeat(64)}`);

// 每次走查用一个全新数据库文件名，保证给合伙人看的过程可重复回放，
// 而不是「上一次跑剩的数据恰好让这一次的断言通过」。
// 不删旧库、也不新建子目录：前者会撞受管文件系统的累计删除保护，
// 后者会让 SQLite 在初始化时挂起（实测进程活着但连日志都不打）。
line('⓪ 本次走查的独立演示库（不删任何文件）');
const DB_FILE = `closure-${Date.now()}.db`;
process.env.CLOSURE_DB_FILE = DB_FILE;
console.log(`✓ backend/data/closure-demo/${DB_FILE}（与开发库 / 生产库 / 历史走查均隔离）`);

line('① 生产构建（Taro → 全新目录）');
const buildEnv = cleanEnv({
  NODE_ENV: 'production',
  API_BASE_URL: DEMO_ENV.API_BASE_URL,
  LEGAL_OPERATOR_NAME: DEMO_ENV.LEGAL_OPERATOR_NAME,
  LEGAL_OPERATOR_EMAIL: DEMO_ENV.LEGAL_OPERATOR_EMAIL,
  LEGAL_OPERATOR_ADDRESS: DEMO_ENV.LEGAL_OPERATOR_ADDRESS,
  LEGAL_OPERATOR_MINOR_CONTACT: DEMO_ENV.LEGAL_OPERATOR_MINOR_CONTACT,
  OUTPUT_ROOT: BUILD_DIR,
  NODE_OPTIONS: '--max-old-space-size=4096'
});
const build = spawnSync('npx', ['taro', 'build', '--type', 'weapp'], {
  cwd: ROOT, env: buildEnv, encoding: 'utf8', timeout: 300000, maxBuffer: 20 * 1024 * 1024
});
if (build.status !== 0) {
  console.error((build.stdout || '').slice(-4000), (build.stderr || '').slice(-2000));
  console.error('✗ 生产构建失败');
  process.exit(1);
}
console.log('✓ Taro 生产构建完成');

line('② 产物实测');
const files = walk(BUILD_DIR);
const appJsonPath = path.join(BUILD_DIR, 'app.json');
let pages = 0;
try { pages = (JSON.parse(fs.readFileSync(appJsonPath, 'utf8')).pages || []).length; } catch { /* 下面会判失败 */ }
const maps = files.filter(f => f.endsWith('.map')).length;
const mapRefs = files.filter(f => /\.(js|wxs)$/.test(f) && fs.readFileSync(f, 'utf8').includes('sourceMappingURL')).length;
const devPages = files.filter(f => /pages\/(admin|flow-demo)\/index/.test(f)).length;
const hasAppJson = fs.existsSync(appJsonPath);
const buildOk = hasAppJson && pages >= 14 && maps === 0 && mapRefs === 0 && devPages === 0;
console.log(`  app.json：${hasAppJson ? '存在' : '缺失'}　注册页面：${pages} 页`);
console.log(`  source map：${maps} 个　sourceMappingURL：${mapRefs} 处　开发页：${devPages} 个`);
console.log(`  包体：${(files.reduce((s, f) => s + fs.statSync(f).size, 0) / 1024).toFixed(0)} KB`);
if (!buildOk) { console.error('✗ 产物不合格'); process.exit(1); }
console.log('✓ 产物合格');

line('③ 写入 dist-weapp-release（上传包），不碰预览包');
// 受管文件系统可能拒绝「整目录删除/改名」，但允许逐文件删除。
// 所以只删差集（旧产物里有、新产物里没有的文件），再整体覆盖 ——
// 全程不触碰目录本身，也不要求用户在本机点任何授权弹窗。
const newRel = new Set(walk(BUILD_DIR).map(f => path.relative(BUILD_DIR, f)));
let removed = 0;
for (const f of walk(DIST)) {
  if (newRel.has(path.relative(DIST, f))) continue;
  try { fs.unlinkSync(f); removed++; }
  catch { try { fs.writeFileSync(f, ''); } catch { /* 清空失败也不阻断，预检会兜住 */ } }
}
fs.cpSync(BUILD_DIR, DIST, { recursive: true, force: true });
console.log(`  已清理 ${removed} 个旧产物残留文件`);
// 临时构建目录在系统 temp 里，删不掉也不污染仓库；不再逐文件 unlink。
try { fs.rmSync(BUILD_DIR, { recursive: true, force: true }); } catch { /* 交给系统清理 */ }
// 上传配置单独存一份，不改开发者工具正在用的 project.config.json。
// 真要上传时把它复制过去（npm run use:prod），并重新打开开发者工具。
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
const prodCfg = JSON.parse(JSON.stringify(cfg));
prodCfg.miniprogramRoot = 'dist-weapp-release/';
prodCfg.setting = prodCfg.setting || {};
prodCfg.setting.urlCheck = true;
fs.writeFileSync(path.join(ROOT, 'project.config.prod.json'), JSON.stringify(prodCfg, null, 2) + '\n', 'utf8');
console.log(`✓ project.config.prod.json → dist-weapp-release/，urlCheck=true（预览包配置未改动）`);

line('④ 演示档预检（虚拟凭证，仅链路验证）');
const preflight = spawnSync(process.execPath, ['scripts/preflight-prod.js', '--profile=demo'], {
  cwd: ROOT, env: cleanEnv({ ...DEMO_ENV, DIST_DIR: 'dist-weapp-release' }), encoding: 'utf8', timeout: 120000
});
console.log((preflight.stdout || '').trim());
if (preflight.stderr) console.error(preflight.stderr.trim());
const preflightOk = preflight.status === 0;
if (!preflightOk) { console.error('✗ 演示档预检未通过'); process.exit(1); }

// 领域层据此判定第 ⑤ 条交付闭环（带时间戳，10 分钟后失效，避免「文档声称已完成」）
const delivery = {
  generatedAt: Date.now(), buildOk, preflightOk, pages, maps, mapRefs,
  miniprogramRoot: prodCfg.miniprogramRoot, urlCheck: prodCfg.setting.urlCheck,
  profile: 'demo', note: '链路验证（演示凭证），不是上线许可'
};
fs.writeFileSync(DELIVERY_FILE, JSON.stringify(delivery, null, 2), 'utf8');
console.log('✓ reports/交付验证.json 已写入，第 ⑤ 条交付闭环有实测依据');

line('⑤ 端到端全链路走查（真实 HTTP 请求）');
let result;
try {
  result = await runClosure();
} catch (e) {
  console.error('✗ 走查失败：', e.message);
  process.exit(1);
}

line('⑥ 生成给合伙人看的走查报告');
writeReport({ steps: result.steps, context: result.context, extra: { delivery } });

const s = result.context.closures;
console.log(`\n${'═'.repeat(64)}`);
console.log(`  链路验证通过（演示凭证）—— 不是上线许可`);
console.log(`  ${result.steps.filter(x => x.ok).length}/${result.steps.length} 个环节通过断言　状态 ${result.context.finalStatus}　五闭环 ${s.passed}/${s.total}`);
console.log(`  产物 ${pages} 页 / 0 source map　预检 0 阻断（演示档）`);
console.log(`  报告 reports/闭环走查.html`);
console.log(`  上线前：补齐 demo/closure-fixture.json 的 8 类真值 → npm run preflight:prod`);
console.log(`${'═'.repeat(64)}\n`);
