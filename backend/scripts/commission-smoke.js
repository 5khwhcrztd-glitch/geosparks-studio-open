#!/usr/bin/env node
// ============================================================================
// 佣金链路冒烟测试（全过程在临时 DATA_DIR 里跑，跑完删掉）
//
//   node backend/scripts/commission-smoke.js
//
// 覆盖：课题定价 v2 矩阵、代理分品类比例与累计阶梯、导师服务单不计佣、
//       平台抽成 8%~20% 边界、T+3 时间门禁、幂等、退款冲正、首触唯一、
//       归属过期、自买排除、学校报备与过程奖、争议改判留痕。
// ============================================================================
'use strict'
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

// 必须在 require('../db') 之前设置：db.js 启动时就读 DATA_DIR
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'yanji-commission-'))
process.env.DATA_DIR = TMP
process.env.NODE_ENV = 'development'
process.env.SESSION_SECRET = 'smoke-test-secret-0123456789abcdef'

const { db } = require('../db')
const {
  resolvePlatformFee, resolveAgentRate, resolveTopicPrice, detectBomClass,
  AGENT_COMMISSION, LEAD_BONUS, PLATFORM_FEE, TOPIC_PRICING,
  EXPERT_SERVICES, RECORD_KIT_PRICE, RECORD_KIT_PRICING, resolveRecordKitPrice
} = require('../config/pricing')
const {
  bindAttribution, createLead, reviewLead, reassignAttribution,
  resolveAttributionForOrder, hashAccessCode
} = require('../lib/attribution')
const {
  createCommissionsForPaidOrder, settleDueCommissions,
  reverseCommissionsForOrder, summarize, createLeadBonus, agentCompletedOrders
} = require('../lib/commission')

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
let passed = 0
function check (label, fn) {
  fn()
  passed++
  console.log(`  ✓ ${label}`)
}
const money = (n) => Math.round(n * 100) / 100

function addUser (openid, role = 'student', expertType = null) {
  const r = db.prepare('INSERT INTO users (openid, nickname, role, expert_type, guardian_consent, created_at) VALUES (?, ?, ?, ?, 1, ?)')
    .run(openid, openid.split(':')[1] || openid, role, expertType, now)
  return Number(r.lastInsertRowid)
}
// rate 默认 0 = 按系统分品类规则（新代理）；>0 = 人工统一比例
function addAgent (code, name, rate = 0, extra = {}) {
  const r = db.prepare(`
    INSERT INTO agents (code, name, type, region_label, rate, settlement_days, access_code_hash, login_openid, created_at)
    VALUES (?, ?, ?, ?, ?, 3, ?, ?, ?)
  `).run(code, name, extra.type || 'kol', extra.region || null, rate,
    hashAccessCode('TEST-PASS'), extra.loginOpenid || null, now)
  return Number(r.lastInsertRowid)
}
function addOrder (o) {
  const r = db.prepare(`
    INSERT INTO orders (user_id, task_id, sku, activation_hash, activation_masked, status, amount,
      order_type, expert_user_id, expert_service_key, org_code, attribution_agent_id,
      attribution_source, acquisition_source, created_at, expires_at, paid_at)
    VALUES (?, ?, ?, 'h', '****', 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    o.userId, o.taskId || 'T-001', o.sku || 'SKU-TEST', o.amount,
    o.orderType || 'topic', o.expertId || null, o.serviceKey || null, o.orgCode || null,
    o.attributionAgentId || null, o.attributionSource || null, o.acquisition || 'platform',
    now, now + 30 * 60 * 1000, now
  )
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(r.lastInsertRowid))
}
const rowsFor = (orderId, kind) => db.prepare('SELECT * FROM commissions WHERE order_id = ? AND kind = ?').all(orderId, kind)

try {
  console.log('\n=== 研迹佣金链路冒烟测试（定价 v2 / 分品类代理佣金）===')
  console.log(`临时库：${TMP}\n`)

  // ---- 1. 导师抽成规则边界 ----
  console.log('[1] 导师平台抽成 8%~20%')
  check('专家自有客户辅导触底 8%，导师得 92%', () => {
    const f = resolvePlatformFee({ acquisition: 'expert_self', completed: 150, serviceKind: 'tutoring' })
    assert.strictEqual(f.platformRate, 0.08)
    assert.strictEqual(f.expertRate, 0.92)
  })
  check('平台派单新导师评价封顶 20%，导师得 80%', () => {
    const f = resolvePlatformFee({ acquisition: 'platform', completed: 0, serviceKind: 'review' })
    assert.strictEqual(f.platformRate, PLATFORM_FEE.max)
    assert.strictEqual(f.expertRate, 0.80)
  })
  check('所有组合都落在 [8%, 20%] 内', () => {
    for (const a of ['platform', 'agent_referred', 'expert_self']) {
      for (const c of [0, 20, 60, 150, 999]) {
        for (const k of ['tutoring', 'review']) {
          const f = resolvePlatformFee({ acquisition: a, completed: c, serviceKind: k })
          assert.ok(f.platformRate >= PLATFORM_FEE.min - 1e-9 && f.platformRate <= PLATFORM_FEE.max + 1e-9)
        }
      }
    }
  })
  check('三类导师服务都已配置价格与结算周期', () => {
    assert.strictEqual(Object.keys(EXPERT_SERVICES).length, 3)
    for (const s of Object.values(EXPERT_SERVICES)) {
      assert.ok(s.price > 0 && s.settlementDays === 3 && s.expertType)
    }
    assert.strictEqual(RECORD_KIT_PRICE, 2000)
  })
  check('记录包动态定价：可信度里程碑 0/500/2000/8000 单 → 2000/2600/3200/3980，人工价优先', () => {
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 0 }).price, 2000)
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 499 }).price, 2000)
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 500 }).price, 2600)
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 2000 }).price, 3200)
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 8000 }).price, 3980)
    const manual = resolveRecordKitPrice({ cumulativeKits: 0, manualPrice: 1800 })
    assert.strictEqual(manual.price, 1800)
    assert.ok(manual.manualOverride)
    assert.strictEqual(resolveRecordKitPrice({ cumulativeKits: 0 }).nextTierAt, RECORD_KIT_PRICING.trustTiers[1].minKits)
  })

  // ---- 2. 课题定价 v2 ----
  console.log('[2] 课题定价 v2：难度 × BOM 矩阵')
  const topicData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8'))
  check('47 个课题价格全部等于 resolveTopicPrice 的复算结果', () => {
    assert.strictEqual(topicData.topics.length, 47)
    for (const t of topicData.topics) assert.strictEqual(t.price, resolveTopicPrice(t), `${t.id} 价格与矩阵不一致`)
  })
  check('每个课题都保留 originalPrice，且均价 1,048 → 1,486', () => {
    assert.ok(topicData.topics.every(t => typeof t[TOPIC_PRICING.originalPriceField] === 'number'))
    const avg = a => a.reduce((s, n) => s + n, 0) / a.length
    assert.strictEqual(Math.round(avg(topicData.topics.map(t => t.originalPrice))), 1048)
    assert.strictEqual(Math.round(avg(topicData.topics.map(t => t.price))), 1486)
  })
  check('全部课题不越过县域 3,000 元锚点，且 BOM 判定可读', () => {
    assert.ok(topicData.topics.every(t => t.price <= TOPIC_PRICING.anchors.countyBudgetCeiling))
    assert.strictEqual(detectBomClass('无需硬件（公开数据课题，自备电脑即可）'), 'none')
    assert.strictEqual(detectBomClass('树莓派4B开发板 + 麦克纳姆轮底盘套件'), 'kit')
    assert.strictEqual(detectBomClass('锥形瓶 培养皿套装 + 定量滤纸'), 'consumable')
  })

  // ---- 3. 代理比例解析（纯函数） ----
  console.log('[3] 代理比例：分品类 / 阶梯 / 学校加成 / 上限 / 人工覆盖')
  check('课题盒 8%、记录包 15%', () => {
    assert.strictEqual(resolveAgentRate({ orderType: 'topic' }).rate, 0.08)
    assert.strictEqual(resolveAgentRate({ orderType: 'record_kit' }).rate, 0.15)
  })
  check('累计 5 单 +2 点、15 单 +4 点', () => {
    assert.strictEqual(resolveAgentRate({ orderType: 'topic', completedOrders: 5 }).rate, 0.10)
    assert.strictEqual(resolveAgentRate({ orderType: 'topic', completedOrders: 15 }).rate, 0.12)
  })
  check('学校报备团购 +2 点，硬上限 20%', () => {
    assert.strictEqual(resolveAgentRate({ orderType: 'topic', completedOrders: 15, isSchoolLead: true }).rate, 0.14)
    const capped = resolveAgentRate({ orderType: 'record_kit', completedOrders: 15, isSchoolLead: true })
    assert.strictEqual(capped.rate, AGENT_COMMISSION.maxRate)
    assert.ok(capped.clamped)
  })
  check('agents.rate > 0 人工覆盖为统一比例；0 表示按系统规则', () => {
    assert.strictEqual(resolveAgentRate({ orderType: 'record_kit', agentRate: 0.10 }).rate, 0.10)
    assert.strictEqual(resolveAgentRate({ orderType: 'record_kit', agentRate: 0 }).rate, 0.15)
  })
  check('品类黑名单显式排除 expert_service，白名单只含 C 端采购', () => {
    assert.ok(AGENT_COMMISSION.excludedOrderTypes.includes('expert_service'))
    assert.ok(!AGENT_COMMISSION.eligibleOrderTypes.includes('expert_service'))
    assert.strictEqual(AGENT_COMMISSION.payerScope, 'consumer_only')
    assert.strictEqual(AGENT_COMMISSION.maxLevels, 1)
  })
  check('单笔封顶与课题盒计佣门槛已配置', () => {
    assert.strictEqual(AGENT_COMMISSION.maxPerOrder, 600)
    assert.strictEqual(AGENT_COMMISSION.minAmountByType.topic, 1000)
    assert.strictEqual(AGENT_COMMISSION.minAmountByType.record_kit, 0)
  })

  // ---- 4. 客户归属 ----
  console.log('[4] 客户归属：首触唯一 / 过期 / 学校报备 / 自买')
  const parent = addUser('test:parent')
  const parent2 = addUser('test:parent2')
  const parent3 = addUser('test:parent3')
  const schoolParent = addUser('test:schoolparent')
  const scientist = addUser('test:scientist', 'expert', 'scientist')
  const agentId = addAgent('CD-8F3A', '成都宝妈', 0, { type: 'region', region: '成都' })
  const agent2Id = addAgent('GZ-1B2C', '广州大V', 0)
  const agent3Id = addAgent('SH-3D4E', '上海代理', 0)
  const selfAgentId = addAgent('ZZ-9Z9Z', '自买测试', 0, { loginOpenid: 'test:parent' })
  const schoolAgentId = addAgent('BJ-5F6G', '学校代理', 0, { type: 'region', region: '北京' })
  const overrideAgentId = addAgent('HZ-7H8I', '人工覆盖代理', 0.10)

  check('首次扫码绑定成功，有效期 180 天', () => {
    const r = bindAttribution({ userId: parent, agentCode: 'CD-8F3A' })
    assert.ok(r.ok && !r.already)
    assert.strictEqual(r.agentId, agentId)
    const row = db.prepare('SELECT * FROM agent_attributions WHERE user_id = ?').get(parent)
    assert.ok(row.expires_at - row.bound_at >= 179 * DAY)
  })
  check('第二个码不能抢走已有归属（首触优先）', () => {
    const r = bindAttribution({ userId: parent, agentCode: 'GZ-1B2C' })
    assert.ok(r.already && r.agentId === agentId && r.reason === 'FIRST_TOUCH_WINS')
  })
  check('归属过期后不再命中', () => {
    bindAttribution({ userId: parent3, agentCode: 'SH-3D4E' })
    db.prepare('UPDATE agent_attributions SET expires_at = ? WHERE user_id = ?').run(now - 1, parent3)
    assert.strictEqual(resolveAttributionForOrder({ user_id: parent3 }), null)
  })
  check('学校报备审核后进入 90 天保护期，按 org_code 命中', () => {
    const lead = createLead({ agentId: schoolAgentId, orgName: '成都七中', orgCode: 'SCHOOL-001', city: '成都' })
    assert.ok(lead.ok)
    const rev = reviewLead({ leadId: lead.id, approve: true, operatorId: 1 })
    assert.ok(rev.ok && rev.status === 'approved')
    const hit = resolveAttributionForOrder({ user_id: parent2, org_code: 'SCHOOL-001' })
    assert.ok(hit && hit.source === 'lead' && hit.agentId === schoolAgentId)
  })
  check('代理本人账号下单不计佣（防自买）', () => {
    const { isSelfPurchase } = require('../lib/attribution')
    const other = resolveAttributionForOrder({ user_id: parent2, attribution_agent_id: selfAgentId })
    assert.ok(other)
    assert.strictEqual(isSelfPurchase(other.agent, { user_id: parent2 }), false)
    const own = resolveAttributionForOrder({ user_id: parent, attribution_agent_id: selfAgentId })
    assert.strictEqual(isSelfPurchase(own.agent, { user_id: parent }), true)
    const orderSelf = addOrder({ userId: parent, amount: 1680, attributionAgentId: selfAgentId })
    assert.strictEqual(createCommissionsForPaidOrder(orderSelf).agentCommissionId, null)
  })

  // ---- 5. 支付即记账：导师服务单不计代理佣金 ----
  console.log('[5] 支付实时记账：只提 C 端采购单')
  const orderTopic = addOrder({
    userId: parent, amount: 1680, orderType: 'topic', taskId: 'TOPIC-003',
    attributionAgentId: agentId, attributionSource: 'invite', acquisition: 'agent_referred'
  })
  check('课题盒 ¥1680 → 代理 8% = 134.40，且无导师账', () => {
    const r = createCommissionsForPaidOrder(orderTopic)
    assert.ok(r.agentCommissionId && !r.expertCommissionId)
    const a = rowsFor(orderTopic.id, 'agent_referral')[0]
    assert.strictEqual(a.rate, 0.08)
    assert.strictEqual(a.amount, 134.40)
    assert.ok(/学生\/家长实付/.test(a.rule_note))
  })

  const orderService = addOrder({
    userId: parent, amount: 899, orderType: 'expert_service', expertId: scientist,
    sku: 'SVC-SCIENTIST', serviceKey: 'scientist',
    attributionAgentId: agentId, attributionSource: 'invite', acquisition: 'agent_referred'
  })
  check('导师服务单 ¥899 只落导师账（18% 抽成 / 实得 737.18），代理佣金 = null', () => {
    const r = createCommissionsForPaidOrder(orderService)
    assert.ok(r.expertCommissionId)
    assert.strictEqual(r.agentCommissionId, null)
    assert.strictEqual(rowsFor(orderService.id, 'agent_referral').length, 0)
    const e = rowsFor(orderService.id, 'expert_payout')[0]
    assert.strictEqual(e.platform_rate, 0.18)
    assert.strictEqual(e.amount, money(899 * 0.82))
  })

  const orderKit = addOrder({
    userId: parent, amount: 2000, orderType: 'record_kit',
    attributionAgentId: agentId, attributionSource: 'invite'
  })
  check('签字核验记录包 ¥2000 → 15% = 300.00（低于单笔封顶 600）', () => {
    assert.ok(createCommissionsForPaidOrder(orderKit).agentCommissionId)
    const a = rowsFor(orderKit.id, 'agent_referral')[0]
    assert.strictEqual(a.rate, 0.15)
    assert.strictEqual(a.amount, 300.00)
  })
  check('启蒙引流课题 ¥680 与基础 PDF ¥199 低于门槛，均不计佣', () => {
    const low = addOrder({ userId: parent, amount: 680, orderType: 'topic', attributionAgentId: agentId })
    const pdf = addOrder({ userId: parent, amount: 199, orderType: 'eval_pdf', attributionAgentId: agentId })
    assert.strictEqual(createCommissionsForPaidOrder(low).agentCommissionId, null)
    assert.strictEqual(createCommissionsForPaidOrder(pdf).agentCommissionId, null)
  })
  check('T+3 时间门禁：三笔账目可结算时间 = 支付时间 + 3 天', () => {
    const rows = db.prepare("SELECT * FROM commissions WHERE status = 'pending'").all()
    assert.strictEqual(rows.length, 3)
    for (const a of rows) assert.ok(a.available_at - a.created_at >= 3 * DAY - 1000)
    assert.strictEqual(settleDueCommissions(), 0)
  })
  check('重复调用不产生重复账目（幂等）', () => {
    for (const o of [orderTopic, orderService, orderKit]) createCommissionsForPaidOrder(o)
    assert.strictEqual(rowsFor(orderTopic.id, 'agent_referral').filter(r => r.amount > 0).length, 1)
    assert.strictEqual(rowsFor(orderService.id, 'expert_payout').filter(r => r.amount > 0).length, 1)
    assert.strictEqual(rowsFor(orderKit.id, 'agent_referral').filter(r => r.amount > 0).length, 1)
  })
  check('代理台账汇总口径：待结算 = 134.40 + 300.00 = 434.40', () => {
    const rows = db.prepare('SELECT * FROM commissions WHERE agent_id = ?').all(agentId)
    assert.strictEqual(summarize(rows).pendingAmount, 434.40)
    assert.strictEqual(agentCompletedOrders(agentId), 2)
  })
  check('人工覆盖代理 rate=10%：¥1680 → 168.00', () => {
    const o = addOrder({ userId: parent2, amount: 1680, orderType: 'topic', attributionAgentId: overrideAgentId })
    assert.ok(createCommissionsForPaidOrder(o).agentCommissionId)
    assert.strictEqual(rowsFor(o.id, 'agent_referral')[0].amount, 168.00)
  })

  // ---- 6. 到期结算 / 退款冲正 ----
  console.log('[6] T+3 结算与退款冲正')
  check('到期自动结算（幂等）', () => {
    db.prepare("UPDATE commissions SET available_at = ? WHERE status = 'pending'").run(now - 1)
    assert.strictEqual(settleDueCommissions(), 4) // 3 笔前述 + 1 笔人工覆盖代理
    assert.strictEqual(settleDueCommissions(), 0)
  })
  check('已结算账退款 → 记负向调整，从下期应结中抵扣', () => {
    assert.strictEqual(reverseCommissionsForOrder(orderService.id, '冒烟退款').adjustments, 1)
    assert.strictEqual(reverseCommissionsForOrder(orderTopic.id, '冒烟退款').adjustments, 1)
    assert.strictEqual(reverseCommissionsForOrder(orderKit.id, '冒烟退款').adjustments, 1)
    assert.strictEqual(summarize(db.prepare('SELECT * FROM commissions WHERE agent_id = ?').all(agentId)).totalAmount, 0)
  })
  check('冲正重复调用不重复记负账', () => {
    assert.ok(reverseCommissionsForOrder(orderTopic.id, '冒烟退款').already)
  })
  check('未结算账退款 → 直接作废', () => {
    const order2 = addOrder({ userId: parent, amount: 1680, attributionAgentId: agentId, attributionSource: 'invite' })
    createCommissionsForPaidOrder(order2)
    assert.strictEqual(reverseCommissionsForOrder(order2.id, '冒烟退款2').reversed, 1)
    assert.strictEqual(rowsFor(order2.id, 'agent_referral')[0].status, 'reversed')
  })

  // ---- 7. 学校线索过程奖与团购加成 ----
  console.log('[7] 学校线索：过程奖 + 团购加成')
  const schoolLead = createLead({ agentId: schoolAgentId, orgName: '北京四中', orgCode: 'SCHOOL-002', city: '北京' })
  check('报备审核通过记 50 元过程奖，重复调用幂等', () => {
    assert.ok(reviewLead({ leadId: schoolLead.id, approve: true, operatorId: 1 }).ok)
    const id = createLeadBonus(schoolAgentId, 'lead_approved', { leadId: schoolLead.id })
    assert.ok(id)
    assert.strictEqual(createLeadBonus(schoolAgentId, 'lead_approved', { leadId: schoolLead.id }), id)
    assert.strictEqual(db.prepare('SELECT amount FROM agent_bonuses WHERE id = ?').get(id).amount, LEAD_BONUS.onApprove)
  })
  check('保护期内团购单 → 8% + 学校 2% = 10%，¥2980 → 298.00，并记首单奖 100', () => {
    const o = addOrder({
      userId: schoolParent, amount: 2980, orderType: 'topic', orgCode: 'SCHOOL-002',
      attributionAgentId: schoolAgentId, attributionSource: 'lead', acquisition: 'agent_referred'
    })
    assert.ok(createCommissionsForPaidOrder(o).agentCommissionId)
    const a = rowsFor(o.id, 'agent_referral')[0]
    assert.strictEqual(a.rate, 0.10)
    assert.strictEqual(a.amount, 298.00)
    const bonuses = db.prepare('SELECT * FROM agent_bonuses WHERE agent_id = ?').all(schoolAgentId)
    assert.strictEqual(bonuses.length, 2)
    assert.strictEqual(bonuses.reduce((s, b) => s + b.amount, 0), 150)
  })
  check('G 端（区县级）报备：审核 300 / 首单 800，过程奖按 lead_type 取档', () => {
    const govLead = createLead({
      agentId: agent3Id, orgName: '成都市锦江区教育局', orgCode: 'GOV-CD-JJ',
      city: '成都', leadType: 'district'
    })
    assert.ok(govLead.ok)
    assert.strictEqual(
      db.prepare('SELECT lead_type FROM agent_leads WHERE id = ?').get(govLead.id).lead_type, 'district'
    )
    assert.ok(reviewLead({ leadId: govLead.id, approve: true, operatorId: 1 }).ok)
    const approveBonus = createLeadBonus(agent3Id, 'lead_approved', { leadId: govLead.id, leadType: 'district' })
    assert.strictEqual(db.prepare('SELECT amount FROM agent_bonuses WHERE id = ?').get(approveBonus).amount, 300)
    const govParent = addUser('test:govparent')
    const o = addOrder({
      userId: govParent, amount: 2980, orderType: 'topic', orgCode: 'GOV-CD-JJ',
      attributionAgentId: agent3Id, attributionSource: 'lead', acquisition: 'agent_referred'
    })
    assert.ok(createCommissionsForPaidOrder(o).agentCommissionId)
    const firstOrderBonus = db.prepare(
      "SELECT amount FROM agent_bonuses WHERE agent_id = ? AND type = 'lead_first_order'"
    ).get(agent3Id)
    assert.strictEqual(firstOrderBonus.amount, 800)
  })

  // ---- 8. 争议改判 ----
  console.log('[8] 归属争议改判')
  check('改判留痕且历史账不受影响', () => {
    const before = db.prepare('SELECT * FROM commissions WHERE order_id = ?').all(orderTopic.id).length
    const r = reassignAttribution({ userId: parent, toAgentCode: 'GZ-1B2C', reason: '冒烟测试：代理交接', operatorId: 1 })
    assert.ok(r.ok)
    const audit = db.prepare('SELECT * FROM attribution_audits WHERE user_id = ?').all(parent)
    assert.strictEqual(audit.length, 1)
    assert.strictEqual(audit[0].from_agent_id, agentId)
    assert.strictEqual(audit[0].to_agent_id, agent2Id)
    assert.strictEqual(db.prepare('SELECT * FROM commissions WHERE order_id = ?').all(orderTopic.id).length, before)
  })

  console.log(`\n✅ ${passed} 项全部通过。\n`)
} catch (e) {
  console.error('\n❌ 冒烟测试失败：', e.stack || e.message)
  process.exitCode = 1
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch (_) { /* 临时库清理失败不影响结果 */ }
}
