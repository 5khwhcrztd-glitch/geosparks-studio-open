#!/usr/bin/env node
// ============================================================================
// 把 config/pricing.js 的课题定价矩阵写回根目录 topics.json
//
//   node backend/scripts/apply-topic-pricing.js --dry-run   # 只看会改成什么，不写文件
//   node backend/scripts/apply-topic-pricing.js             # 落库
//   node backend/scripts/apply-topic-pricing.js --rollback  # 按 originalPrice 全部还原
//
// 规则、锚点、overrides 全在 config/pricing.js；本脚本只做搬运，不含价格数字。
// 落库时把每个课题的原价存进 originalPrice，便于逐个回滚或做划线价。
// ============================================================================
'use strict'
const fs = require('fs')
const path = require('path')
const { TOPIC_PRICING, resolveTopicPrice, detectBomClass } = require('../config/pricing')

const FILE = path.join(__dirname, '..', '..', 'topics.json')
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const rollback = args.includes('--rollback')

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'))
if (!Array.isArray(data.topics)) throw new Error('topics.json 缺少 topics 数组')

const before = data.topics.map(t => Number(t.price) || 0)
const rows = []
for (const t of data.topics) {
  const old = Number(t.price) || 0
  const bom = detectBomClass(t.hardware)
  const next = rollback
    ? (Number(t[TOPIC_PRICING.originalPriceField]) || old)
    : resolveTopicPrice(t)
  if (!rollback && !Object.prototype.hasOwnProperty.call(t, TOPIC_PRICING.originalPriceField)) {
    t[TOPIC_PRICING.originalPriceField] = old
  }
  if (!rollback) t.price = next
  else {
    t.price = next
    delete t[TOPIC_PRICING.originalPriceField]
  }
  rows.push({ id: t.id, difficulty: t.difficulty, bom, old, next })
}

const after = data.topics.map(t => Number(t.price) || 0)
const sum = a => a.reduce((s, n) => s + n, 0)
const avg = a => (sum(a) / a.length).toFixed(0)

console.log(`模式：${rollback ? '回滚' : dryRun ? '试算（未写文件）' : '落库'}；定价版本 ${TOPIC_PRICING.version}`)
console.log(`课题数：${rows.length}；改价数：${rows.filter(r => r.old !== r.next).length}`)
console.log(`均价：${avg(before)} → ${avg(after)} 元；区间：${Math.min(...before)}–${Math.max(...before)} → ${Math.min(...after)}–${Math.max(...after)} 元`)
console.log('\n逐课题（id / 难度 / BOM / 原价 → 新价）：')
for (const r of rows) {
  const flag = r.old === r.next ? '  ' : r.next > r.old ? '↑ ' : '↓ '
  console.log(`  ${flag}${r.id.padEnd(11)} ${String(r.difficulty).padEnd(3)} ${r.bom.padEnd(10)} ${String(r.old).padStart(5)} → ${String(r.next).padStart(5)}`)
}

if (!dryRun) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n', 'utf8')
  console.log(`\n已写入 ${FILE}`)
} else {
  console.log('\n--dry-run：未修改任何文件。')
}
