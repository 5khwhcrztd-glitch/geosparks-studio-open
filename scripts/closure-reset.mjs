#!/usr/bin/env node
// ============================================================================
// 链路验证环境「重置」：现在只读盘点，不删任何文件。
//
// 旧版会删演示库三件套 + reports/交付验证.json。问题有两个：
//   ① 受管文件系统对单轮累计删除有保护，没有用户确认时会直接把验证链打断；
//   ② 每次走查已由 verify-all.mjs 分配独立目录（run-<时间戳>），删旧库既没必要，
//      还会把给合伙人看的历史走查证据一并抹掉。
// 所以这里改成盘点：告诉用户有哪些历史目录、是否要手动清理，绝不动手删。
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'backend', 'data', 'closure-demo');
const dbs = fs.existsSync(DIR)
  ? fs.readdirSync(DIR).filter(n => n.endsWith('.db') && n !== 'geosparks.db').sort()
  : [];
const dv = path.join(ROOT, 'reports', '交付验证.json');

console.log('链路验证环境无需重置：每次 npm run verify:all 都会自动使用一个新的数据库文件。');
console.log(`历史走查库：${dbs.length} 份${dbs.length ? `（最新 ${dbs[dbs.length - 1]}）` : ''}`);
console.log(`交付验证凭据：${fs.existsSync(dv) ? '存在（最近一次 verify:all 写入）' : '不存在'}`);
console.log('开发库与生产库从未被本脚本触碰；如需释放磁盘，请手动删除 backend/data/closure-demo/ 下非 geosparks.db 的 .db 文件。');
