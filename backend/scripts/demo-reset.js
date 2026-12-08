#!/usr/bin/env node
// ============================================================================
// 演示数据体检 / 修复脚本
//
// 用法：
//   node backend/scripts/demo-reset.js            # 体检（只读，默认）
//   node backend/scripts/demo-reset.js --fix      # 体检 + 备份 + 修复
//
// 为什么默认只读：
//   这是会改演示数据的脚本，默认必须是"看一眼"，而不是"一跑就动"。
//
// 它解决什么（都是演示现场会被看见的问题）：
//   1. 测试期留下一堆空昵称账号 → 成果橱窗里作者显示空白
//   2. 测试期留下 inv-e1 / expert1 这种专家 → 专家同行页出现像 bug 的卡片
//   3. 专家 expert_type 为空 → 分佣比例算不出来（这是功能问题，不只是难看）
//   4. 空数据的僵尸账号 → 后台统计口径失真
//
// 它不碰什么：
//   存证链（evidence_chain）、档案、留痕、订单、分佣 —— 一个字节都不动。
//   那些是演示的"证据"，越真越好，不能用脚本造假。
// ============================================================================
'use strict'

const path = require('path')
const fs = require('fs')
const { DatabaseSync } = require('node:sqlite')

const FIX = process.argv.includes('--fix')
const DB_PATH = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'geosparks.db')
  : path.join(__dirname, '..', 'data', 'geosparks.db')

if (!fs.existsSync(DB_PATH)) {
  console.error(`找不到数据库：${DB_PATH}`)
  console.error('先启动一次后端（npm run demo:backend），让它建库后再跑本脚本。')
  process.exit(1)
}

// --- 规范演示身份：flow-demo 演示舱用的就是这几个名字（dev-login 的 openid = dev:<用户名>）
const CANONICAL = [
  { openid: 'dev:林小满', nickname: '林小满', role: 'student', expertType: null },
  { openid: 'dev:陈明远', nickname: '陈明远', role: 'expert', expertType: 'scientist' },
  { openid: 'dev:周韵', nickname: '周韵', role: 'expert', expertType: 'phd' },
  { openid: 'dev:周岚', nickname: '周岚', role: 'admin', expertType: null }
]

// 补名用的名字池（按 id 顺序发，已用过的跳过 —— 所以重复执行不会换名字）
const EXPERT_NAMES = [
  ['沈立', 'scientist'], ['顾维', 'phd'], ['韩青', 'scientist'],
  ['林知远', 'phd'], ['唐宁', 'scientist'], ['方棠', 'phd'],
  ['许承宇', 'scientist'], ['邵雨桐', 'phd']
]
const STUDENT_NAMES = [
  '苏念', '陈子谦', '王亦可', '赵一诺', '李承运', '孟欣然',
  '徐斯年', '何知微', '周予安', '叶清和', '郑斯羽', '程知远',
  '宋亦然', '贺明轩', '白露', '罗嘉禾'
]

// 看起来像测试残留 / 占位符的昵称
// 「演示学员」「演示专家」这类也要改：它们会出现在成果橱窗的作者位和专家卡片上，
// 投资人一眼就看出是占位数据 —— 演示要像真的，名字就得像真的。
const LOOKS_LIKE_JUNK = (n) => {
  if (!n) return true
  const s = String(n).trim()
  if (!s) return true
  if (/^inv-/.test(s)) return true
  if (/^(test|loop_|e2e_|upload_)/i.test(s)) return true
  if (s === 'system') return true
  if (/^\d+$/.test(s)) return true
  if (/^演示/.test(s)) return true
  return false
}

const db = new DatabaseSync(DB_PATH)

const all = (sql, ...p) => db.prepare(sql).all(...p)
const get = (sql, ...p) => db.prepare(sql).get(...p)
const run = (sql, ...p) => db.prepare(sql).run(...p)

// --- 每个用户被多少业务数据引用（0 = 可以安全清理）
const REF_SQL = `
SELECT u.id, u.openid, u.nickname, u.role, u.expert_type,
 (SELECT COUNT(*) FROM enrollments        WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM process_logs       WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM dossiers           WHERE user_id=u.id OR expert_id=u.id) +
 (SELECT COUNT(*) FROM orders             WHERE user_id=u.id OR expert_user_id=u.id) +
 (SELECT COUNT(*) FROM commissions        WHERE expert_user_id=u.id) +
 (SELECT COUNT(*) FROM evidence_chain     WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM expert_sessions    WHERE expert_id=u.id OR student_id=u.id) +
 (SELECT COUNT(*) FROM comprehensive_evals WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM incubator_members  WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM support_tickets    WHERE user_id=u.id) +
 (SELECT COUNT(*) FROM insight_events     WHERE user_id=u.id) AS refs
FROM users u`

function report () {
  const users = all(`${REF_SQL} ORDER BY u.id`)
  const usedNames = new Set(users.map(u => (u.nickname || '').trim()).filter(Boolean))

  const junkExperts = users.filter(u => u.role === 'expert' && LOOKS_LIKE_JUNK(u.nickname))
  const junkStudents = users.filter(u => u.role !== 'expert' && LOOKS_LIKE_JUNK(u.nickname))
  const noTypeExperts = users.filter(u => u.role === 'expert' && !u.expert_type)
  const zombies = users.filter(u => u.refs === 0 && !CANONICAL.some(c => c.openid === u.openid))

  console.log('\n=== 演示数据体检 ===')
  console.log(`数据库：${DB_PATH}`)
  console.log(`用户 ${users.length} 个｜专家 ${users.filter(u => u.role === 'expert').length}｜学员 ${users.filter(u => u.role === 'student').length}｜运营 ${users.filter(u => u.role === 'admin').length}`)
  const counts = {
    已背书档案: get("SELECT COUNT(*) c FROM dossiers WHERE status='EXPERT_VERIFIED'").c,
    待审档案: get("SELECT COUNT(*) c FROM dossiers WHERE status='AI_PASSED'").c,
    留痕记录: get('SELECT COUNT(*) c FROM process_logs').c,
    订单: get('SELECT COUNT(*) c FROM orders').c,
    存证节点: get('SELECT COUNT(*) c FROM evidence_chain').c,
    分佣记录: get('SELECT COUNT(*) c FROM commissions').c,
    选题记录: get('SELECT COUNT(*) c FROM enrollments').c
  }
  console.log('业务数据：' + Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('｜'))

  const problems = []
  if (junkExperts.length) problems.push(`专家昵称是测试残留：${junkExperts.map(u => u.nickname || `#${u.id}`).join('、')}`)
  if (junkStudents.length) problems.push(`学员昵称为空/测试残留：${junkStudents.length} 个（成果橱窗作者会显示空白）`)
  if (noTypeExperts.length) problems.push(`专家缺少 expert_type：${noTypeExperts.length} 个（**分佣比例算不出来**）`)
  if (zombies.length) problems.push(`零数据僵尸账号：${zombies.length} 个`)

  const missing = CANONICAL.filter(c => !users.some(u => u.openid === c.openid))
  if (missing.length) problems.push(`规范演示身份缺失：${missing.map(c => c.nickname).join('、')}`)

  if (!problems.length) {
    console.log('\n✅ 没有问题，可以直接演示。')
  } else {
    console.log('\n⚠️ 发现 ' + problems.length + ' 类问题：')
    problems.forEach((p, i) => console.log(`  ${i + 1}. ${p}`))
  }

  // 演示必备的"有货"检查
  console.log('\n=== 演示前自查（页面上看不看得见东西）===')
  const goodExperts = users.filter(u => u.role === 'expert' && !LOOKS_LIKE_JUNK(u.nickname))
  const checks = [
    ['课题库有课', true, '课题来自 topics.json，40 条，不依赖数据库'],
    ['专家同行有人', goodExperts.length >= 2 && junkExperts.length === 0, `命名正常的专家需 ≥2 且无测试残留（当前 ${goodExperts.length} 位正常 / ${junkExperts.length} 位异常）`],
    ['成果橱窗有货', counts.已背书档案 >= 1, '至少 1 份 EXPERT_VERIFIED 档案'],
    ['分佣台账有账', counts.分佣记录 >= 1, '专家工作台能显示至少 1 条'],
    ['存证链可验真', counts.存证节点 >= 1, '验真页能展示完整链']
  ]
  for (const [label, ok, note] of checks) {
    console.log(`  ${ok ? '✅' : '⚠️ '} ${label}${ok ? '' : ' —— ' + note}`)
  }

  return { users, usedNames, junkExperts, junkStudents, noTypeExperts, zombies, missing }
}

const state = report()

if (!FIX) {
  console.log('\n以上为只读体检。要修复请执行：')
  console.log('  npm run demo:reset -- --fix\n')
  process.exit(0)
}

// ---------------------------------------------------------------------------
// 修复
// ---------------------------------------------------------------------------
console.log('\n=== 开始修复 ===')

// 1) 备份（VACUUM INTO 会把 WAL 里的内容一并写进备份，比直接 copy 文件可靠）
const backupDir = path.join(path.dirname(DB_PATH), 'backups')
fs.mkdirSync(backupDir, { recursive: true })
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const backupPath = path.join(backupDir, `geosparks-before-reset-${stamp}.db`)
let backedUp = false
try {
  db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`)
  backedUp = true
  console.log(`① 已备份（VACUUM INTO）：${backupPath}`)
} catch (e) {
  // WAL 模式下 VACUUM INTO 在某些文件系统/权限下会报 disk I/O error，
  // 退化为"连 WAL/SHM 一起复制" —— 没有写入时这是等效的完整快照。
  try {
    fs.copyFileSync(DB_PATH, backupPath)
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + ext)) fs.copyFileSync(DB_PATH + ext, backupPath + ext)
    }
    backedUp = true
    console.log(`① 已备份（文件复制 + WAL）：${backupPath}`)
  } catch (e2) {
    console.warn(`① 备份失败（${e2.message}），已中止修复。请先停掉后端再跑。`)
  }
}
if (!backedUp) process.exit(1)

// 2) 规范演示身份：缺的补上，有的校正角色/类型
let created = 0
for (const c of CANONICAL) {
  const exists = get('SELECT id FROM users WHERE openid = ?', c.openid)
  if (!exists) {
    run('INSERT INTO users (openid, nickname, role, expert_type, created_at) VALUES (?, ?, ?, ?, ?)',
      c.openid, c.nickname, c.role, c.expertType, Date.now())
    created++
  } else {
    run('UPDATE users SET nickname = ?, role = ?, expert_type = ? WHERE openid = ?',
      c.nickname, c.role, c.expertType, c.openid)
  }
}
console.log(`② 规范演示身份就绪（新建 ${created} 个）：${CANONICAL.map(c => c.nickname).join('、')}`)

// 3) 给测试残留的专家补名字 + 补 expert_type
const used = new Set(all('SELECT nickname FROM users').map(r => (r.nickname || '').trim()).filter(Boolean))
let ei = 0
let renamedExperts = 0
for (const u of state.junkExperts) {
  if (CANONICAL.some(c => c.openid === u.openid)) continue
  let pick = null
  while (ei < EXPERT_NAMES.length) {
    const [n, t] = EXPERT_NAMES[ei++]
    if (!used.has(n)) { pick = [n, t]; break }
  }
  const name = pick ? pick[0] : `专家${u.id}`
  const type = pick ? pick[1] : 'scientist'
  used.add(name)
  run('UPDATE users SET nickname = ?, expert_type = ? WHERE id = ?', name, type, u.id)
  renamedExperts++
}
// 剩下 expert_type 仍为空的（名字正常但类型没填，例如"王教授"）→ 按 id 交替补
const stillNoType = all("SELECT id FROM users WHERE role='expert' AND (expert_type IS NULL OR expert_type='') ORDER BY id")
stillNoType.forEach((u, i) => {
  run('UPDATE users SET expert_type = ? WHERE id = ?', i % 2 === 0 ? 'scientist' : 'phd', u.id)
})
console.log(`③ 专家规范化：改名 ${renamedExperts} 个，补类型 ${stillNoType.length} 个`)

// 4) 给空昵称学员补名字（成果橱窗作者不再空白）
let si = 0
let renamedStudents = 0
for (const u of state.junkStudents) {
  if (CANONICAL.some(c => c.openid === u.openid)) continue
  let name = null
  while (si < STUDENT_NAMES.length) {
    const n = STUDENT_NAMES[si++]
    if (!used.has(n)) { name = n; break }
  }
  if (!name) name = `学员${u.id}`
  used.add(name)
  run('UPDATE users SET nickname = ? WHERE id = ?', name, u.id)
  renamedStudents++
}
console.log(`④ 学员补名：${renamedStudents} 个`)

// 5) 清掉零数据僵尸账号（有业务数据的一律不动，避免破坏引用）
let removed = 0
for (const u of state.zombies) {
  if (CANONICAL.some(c => c.openid === u.openid)) continue
  run('DELETE FROM users WHERE id = ? AND (SELECT COUNT(*) FROM users WHERE id = ?) = 1', u.id, u.id)
  removed++
}
console.log(`⑤ 清理零数据僵尸账号：${removed} 个（有业务数据的账号一律保留）`)

console.log('\n=== 修复后 ===')
const after = report()
if (after.zombies.length || after.junkExperts.length || after.noTypeExperts.length) {
  console.log('\n仍有残留，请检查上面的明细。')
} else {
  console.log('\n✅ 演示数据已就绪。现在可以：npm run demo:backend 然后跑演示舱。')
}
