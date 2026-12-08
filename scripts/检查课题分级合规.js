#!/usr/bin/env node
/**
 * 课题分级合规检查器
 * 规则：L1 启蒙级=3 段 / L2 探索级=4 段 / L3 前沿级=6 段（验证段数随难度自适应）
 * 用法：node scripts/检查课题分级合规.js
 */
const path = require('path')
const fs = require('fs')

const topicsPath = path.join(__dirname, '..', 'topics.json')
const data = JSON.parse(fs.readFileSync(topicsPath, 'utf8'))
const topics = data.topics || data

const EXPECTED_STAGES = { 1: 3, 2: 4, 3: 6 }
const LEVEL_NAMES = { 1: 'L1 启蒙级', 2: 'L2 探索级', 3: 'L3 前沿级' }
const DOMAIN_NAMES = { basic: '基础学科', applied: '科研转化', frontier: '未来前沿' }
const CADENCE_NAMES = { yearly: '年度复检', quarterly: '季度复检', monthly: '月度雷达' }

let ok = 0
const bad = []
for (const t of topics) {
  const n = (t.children || []).length
  const expect = EXPECTED_STAGES[t.level]
  if (n === expect) ok++
  else bad.push(`  ${t.id} [${LEVEL_NAMES[t.level]}|${DOMAIN_NAMES[t.domain]}] 现有 ${n} 段 → 应为 ${expect} 段 | ${t.title.slice(0, 24)}`)
}

console.log(`课题总数: ${topics.length}`)
console.log(`阶段数合规: ${ok} ✓`)
console.log(`需改造: ${bad.length} 个 ↓`)
console.log(bad.join('\n'))

// 更新节奏提醒（人工执行，此处只列清单）
const byCadence = {}
for (const t of topics) (byCadence[t.reviewCadence] = byCadence[t.reviewCadence] || []).push(t.id)
console.log('\n更新节奏分组:')
for (const [k, v] of Object.entries(byCadence)) console.log(`  ${CADENCE_NAMES[k]}: ${v.length} 个`)
