#!/usr/bin/env node
/**
 * 课题验证段数批量改造：L1=3 段 / L2=4 段 / L3=6 段
 * 原则：只动结构不动文案——保留原步骤 desc；新增段写模板文案（含课题方向定制）；
 *       保留旧 stepId（历史留痕不断链），新增段用 STEP-00/STEP-MID/STEP-DEF。
 * 用法：node scripts/改造课题验证段数.js
 */
const path = require('path')
const fs = require('fs')

const topicsPath = path.join(__dirname, '..', 'topics.json')
const data = JSON.parse(fs.readFileSync(topicsPath, 'utf8'))
const topics = data.topics || data

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八']
const EXPECTED = { 1: 3, 2: 4, 3: 6 }

// 统一标题：去掉旧序号前缀，按新位置重编
function retitle (title, idx) {
  const m = title.match(/^第[一二三四五六七八]阶段[^：]*：(.*)$/)
  const rest = m ? m[1] : title
  return `第${CN_NUM[idx]}阶段：${rest}`
}

function makeStep (id, title, desc) {
  return { stepId: id, title, desc }
}

let changed = 0
for (const t of topics) {
  const lv = t.level
  const expect = EXPECTED[lv]
  let ch = t.children || []
  if (ch.length === expect) continue
  changed++

  if (lv === 1 && ch.length === 4) {
    // 4→3：去掉"扩展/深化"段（第3段），保留 立题→过程→结题
    ch = [ch[0], ch[1], ch[3]]
  } else if (lv === 2 && ch.length === 3) {
    // 3→4：在结题前插入"过程记录与中期复盘"
    const mid = makeStep('STEP-MID',
      `第${CN_NUM[2]}阶段：过程记录与中期复盘`,
      `完整归档前两阶段的实验/创作数据与失误记录，对照开题预期做一次中期复盘：哪些假设成立、哪些方法需要调整；复盘结论写成 ${t.direction ? '' : ''}中期小结上传上链，作为过程性证据链的中段锚点。`)
    ch = [ch[0], ch[1], mid, ch[2]]
  } else if (lv === 3) {
    // →6：头部插"开题调研"，尾部加"答辩展示"；3 段的再在末段前插"迭代优化"
    const pre = makeStep('STEP-00',
      `第${CN_NUM[0]}阶段：开题调研与技术路线`,
      `围绕「${t.direction || t.title.slice(0, 12)}」完成开题调研：梳理 3 篇以上参考资料/论文/官方文档，明确要解决的核心问题、选型依据与技术路线；形成开题报告（调研笔记+方案草图）上传上链，作为课题起点证据。`)
    const def = makeStep('STEP-DEF',
      '答辩展示与背书申请',
      `整理全课题证据链，录制 5–8 分钟答辩视频（或线下答辩），向导师与家长完整讲解"问题—方法—数据—结论"四层逻辑；答辩通过后触发专家背书与综评证书申请。`)
    if (ch.length === 3) {
      const it = makeStep('STEP-MID',
        '迭代优化与版本对比',
        `针对上一阶段的实测结果做一轮系统性迭代优化：定位性能/效果瓶颈 → 提出 2 种以上改进方案 → 对比验证择优 → 记录"问题—分析—改进"闭环数据，所有版本变化上链留痕。`)
      ch = [pre, ...ch.slice(0, 2), it, ch[2], def]
    } else {
      ch = [pre, ...ch, def]
    }
  } else {
    console.warn(`跳过（结构不符合预期）：${t.id} L${lv} 现有 ${ch.length} 段`)
    changed--
    continue
  }

  // 重编号标题 + stepId 顺序化（新增段保留特殊 id）
  ch = ch.map((s, i) => ({ ...s, title: retitle(s.title, i) }))
  t.children = ch
}

fs.writeFileSync(topicsPath, JSON.stringify(data, null, 2), 'utf8')
console.log(`改造完成：${changed} 个课题`)

// 复验
let ok = 0, bad = []
for (const t of topics) {
  const n = (t.children || []).length
  if (n === EXPECTED[t.level]) ok++
  else bad.push(`${t.id} L${t.level} ${n}段`)
}
console.log(`复验：合规 ${ok}/${topics.length}${bad.length ? ' | 仍不合规: ' + bad.join(', ') : ''}`)
