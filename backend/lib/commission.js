// ============================================================================
// 统一佣金账本（2026-11-09 修订）
//
// 两类受益人共用一个账本，互不挤占：
//   · expert_payout  —— 导师所得。平台从付费中抽成 8%~20%，导师实得 80%~92%。
//   · agent_referral —— 地区销售代理 / 大V代理所得，只提「学生和家长付款」的 C 端品类。
//                        导师服务单（expert_service）一律不计代理佣金；比例按品类 +
//                        累计阶梯 + 学校团购加成逐笔解析，见 config/pricing.js。
// 两类账都在支付回调那一刻即时生成（pending，代理端实时可见），满 T+3 自动结算。
// 退款自动冲正；所有写入都在 markOrderPaid 的同一事务里，要么全成要么全回滚。
// 学校线索过程奖另记 agent_bonuses，不混进成交佣金账本。
// ============================================================================
const { db } = require('../db');
const {
  EXPERT_SERVICES, AGENT_COMMISSION, LEAD_BONUS,
  resolvePlatformFee, resolveAgentRate
} = require('../config/pricing');
const { resolveAttributionForOrder, isSelfPurchase } = require('./attribution');

const DAY = 24 * 60 * 60 * 1000;
const money = (n) => Math.round(Number(n || 0) * 100) / 100;

// 幂等写入一行账目：同一订单 + 同一受益人 + 同一类型，只会有一行正账
function createCommissionEntry ({
  orderId, kind, expertUserId = null, expertRole = null, agentId = null,
  gross, rate, platformRate = null, ruleNote = null, attributionSource = null,
  settlementDays = 3, amountOverride = null, status = 'pending'
}) {
  const existing = db.prepare(`
    SELECT id FROM commissions
    WHERE order_id = ? AND kind = ?
      AND IFNULL(expert_user_id, -1) = ? AND IFNULL(agent_id, -1) = ?
      AND amount >= 0
  `).get(orderId, kind, expertUserId == null ? -1 : expertUserId, agentId == null ? -1 : agentId);
  if (existing) return existing.id;

  const now = Date.now();
  const availableAt = now + Number(settlementDays || 3) * DAY;
  const amount = amountOverride == null ? money(gross * rate) : money(amountOverride);
  const r = db.prepare(`
    INSERT INTO commissions
      (order_id, kind, expert_user_id, expert_role, agent_id, gross, rate, platform_rate,
       amount, rule_note, attribution_source, status, available_at, settled_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    orderId, kind, expertUserId, expertRole, agentId, money(gross), rate, platformRate,
    amount, ruleNote, attributionSource, status, availableAt,
    status === 'settled' ? now : null, now
  );
  return Number(r.lastInsertRowid);
}

// 导师履约阶梯的依据：已结算完成的导师服务单数（新导师 0 单从最高抽成档起步）
function expertCompletedCount (expertUserId) {
  return db.prepare(`
    SELECT COUNT(*) c FROM commissions
    WHERE expert_user_id = ? AND kind = 'expert_payout' AND status = 'settled' AND amount > 0
  `).get(expertUserId).c;
}

// 从订单解析服务配置：优先用建单时写死的 service_key，其次从 SVC-XXX 反查，
// 最后按专家类型兜底。老订单也能算出账，不会静默漏掉。
function serviceForOrder (order, expertRole) {
  const key = String(order.expert_service_key || '').trim()
    || String(order.sku || '').replace(/^SVC-/i, '').toLowerCase();
  return EXPERT_SERVICES[key] || EXPERT_SERVICES[expertRole] || null;
}

// 订单来源（决定抽成档）。前端不可指定 expert_self：只有订单列被 admin/后台
// 显式标为 expert_self 才认，其余按归属自动判定。
function acquisitionForOrder (order, attribution) {
  if (order.acquisition_source === 'expert_self') return 'expert_self';
  if (attribution || order.attribution_agent_id) return 'agent_referred';
  return 'platform';
}

// ---------------------------------------------------------------------------
// 导师单：平台抽成 8%~20%，导师实得 80%~92%，逐笔留算式
// ---------------------------------------------------------------------------
function expertPayout (order, expertUserId) {
  const expert = db.prepare('SELECT * FROM users WHERE id = ?').get(expertUserId);
  if (!expert) return null;
  const role = expert.expert_type || 'phd';
  const svc = serviceForOrder(order, role);
  const gross = money(Number(order.amount || 0) - Number(order.refund_amount || 0));
  if (!(gross > 0)) return null;

  const attribution = order.attribution_agent_id
    ? { agentId: order.attribution_agent_id }
    : null;
  const acquisition = acquisitionForOrder(order, attribution);
  const fee = resolvePlatformFee({
    acquisition,
    completed: expertCompletedCount(expertUserId),
    serviceKind: svc?.serviceKind || 'tutoring'
  });
  return createCommissionEntry({
    orderId: order.id,
    kind: 'expert_payout',
    expertUserId,
    expertRole: role,
    gross,
    rate: fee.expertRate,
    platformRate: fee.platformRate,
    ruleNote: `${fee.reason}；导师实得 ${(fee.expertRate * 100).toFixed(0)}%`,
    settlementDays: svc?.settlementDays || 3
  });
}

// 兼容旧调用点（expertRoutes / 历史脚本）：课题背书时按已付课题订单给导师落账
function createCommission ({ orderId, expertUserId, expertRole, gross }) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const safe = { ...order, amount: gross == null ? order.amount : gross };
  return expertPayout(safe, expertUserId);
}

// ---------------------------------------------------------------------------
// 代理单：只提学生/家长付款的 C 端品类，导师服务单一律不计
// ---------------------------------------------------------------------------
// 累计有效成交单数（自开户起；已冲正的订单不算），用于阶梯
function agentCompletedOrders (agentId) {
  return db.prepare(`
    SELECT COUNT(DISTINCT c.order_id) c FROM commissions c
    WHERE c.agent_id = ? AND c.kind = 'agent_referral' AND c.amount > 0
      AND c.status != 'reversed'
      AND NOT EXISTS (
        SELECT 1 FROM commissions r
        WHERE r.order_id = c.order_id AND r.agent_id = c.agent_id AND r.amount < 0
      )
  `).get(agentId).c;
}

// 学校/G端线索过程奖：单独记在 agent_bonuses，不污染成交佣金账本；只记不发
// leadType: 'school'（单校）| 'district'（区县教育局 / 多校集团，G 端）→ 奖金档不同
function createLeadBonus (agentId, type, { leadId = null, orderId = null, note = null, leadType = 'school' } = {}) {
  const pack = LEAD_BONUS[leadType] || LEAD_BONUS.school;
  const amount = type === 'lead_approved'
    ? (pack.onApprove ?? LEAD_BONUS.onApprove)
    : type === 'lead_first_order'
      ? (pack.onFirstOrder ?? LEAD_BONUS.onFirstOrder)
      : 0;
  if (!(amount > 0)) return null;
  const exists = db.prepare(`
    SELECT id FROM agent_bonuses
    WHERE agent_id = ? AND type = ?
      AND IFNULL(lead_id, -1) = ? AND IFNULL(order_id, -1) = ?
  `).get(agentId, type, leadId == null ? -1 : leadId, orderId == null ? -1 : orderId);
  if (exists) return exists.id;
  const r = db.prepare(`
    INSERT INTO agent_bonuses (agent_id, lead_id, order_id, type, amount, note, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(agentId, leadId, orderId, type, amount, note || LEAD_BONUS.note, Date.now());
  return Number(r.lastInsertRowid);
}

function agentReferral (order) {
  const type = String(order.order_type || 'topic');
  // 黑名单先判：即便以后有人误把 expert_service 加进白名单，也拦得住
  if (AGENT_COMMISSION.excludedOrderTypes.includes(type)) return null;
  if (!AGENT_COMMISSION.eligibleOrderTypes.includes(type)) return null;

  const gross = money(Number(order.amount || 0) - Number(order.refund_amount || 0));
  const minAmount = AGENT_COMMISSION.minAmountByType[type] ?? AGENT_COMMISSION.minOrderAmount;
  if (!(gross > 0) || gross < minAmount) return null;

  const hit = resolveAttributionForOrder(order);
  if (!hit || !hit.agent) return null;
  if (isSelfPurchase(hit.agent, order)) return null;

  const isSchoolLead = hit.source === 'lead';
  const fee = resolveAgentRate({
    orderType: type,
    agentRate: hit.agent.rate,
    completedOrders: agentCompletedOrders(hit.agentId),
    isSchoolLead
  });
  const amount = Math.min(AGENT_COMMISSION.maxPerOrder, money(gross * fee.rate));

  const id = createCommissionEntry({
    orderId: order.id,
    kind: 'agent_referral',
    agentId: hit.agentId,
    gross,
    rate: fee.rate,
    amountOverride: amount,
    ruleNote: `归属=${hit.source}（${hit.snapshot ? '订单快照' : '实时判定'}）；${fee.reason}；基数=${gross}元（学生/家长实付）`,
    attributionSource: hit.source,
    settlementDays: hit.agent.settlement_days || AGENT_COMMISSION.settlementDays
  });

  // 学校/G端团购首单过程奖：报备已审核、仍在保护期内才记；按报备类型取奖金档
  if (id && isSchoolLead && order.org_code) {
    const lead = db.prepare(`
      SELECT id, lead_type FROM agent_leads
      WHERE org_code = ? AND agent_id = ? AND status = 'approved' AND protected_until > ?
      ORDER BY created_at ASC, id ASC LIMIT 1
    `).get(order.org_code, hit.agentId, Date.now());
    if (lead) {
      createLeadBonus(hit.agentId, 'lead_first_order', {
        leadId: lead.id, orderId: order.id, leadType: lead.lead_type || 'school'
      });
    }
  }
  return id;
}

// 支付成功的统一入口（在 markOrderPaid 的事务里调用）
// 导师服务单：只落 expert_payout；agentReferral 内部会按 excludedOrderTypes 直接返回 null，
// 所以「导师的钱」永远不会进代理计佣基数。
function createCommissionsForPaidOrder (order) {
  const result = { expertCommissionId: null, agentCommissionId: null };
  if (order.order_type === 'expert_service' && order.expert_user_id) {
    result.expertCommissionId = expertPayout(order, order.expert_user_id);
  }
  result.agentCommissionId = agentReferral(order);
  return result;
}

// ---------------------------------------------------------------------------
// 退款冲正：未结算的直接作废；已结算的记一笔负向调整从下期抵扣
// ---------------------------------------------------------------------------
function reverseCommissionsForOrder (orderId, reason = '订单退款') {
  const note = `退款冲正：${reason}`;
  const already = db.prepare("SELECT id FROM commissions WHERE order_id = ? AND amount < 0 AND reversal_note = ?")
    .get(orderId, note);
  if (already) return { reversed: 0, adjustments: 0, already: true };

  const rows = db.prepare("SELECT * FROM commissions WHERE order_id = ? AND status IN ('pending','settled') AND amount > 0").all(orderId);
  let reversed = 0;
  let adjustments = 0;
  const now = Date.now();
  for (const r of rows) {
    if (r.status === 'pending') {
      db.prepare("UPDATE commissions SET status = 'reversed', reversed_at = ?, reversal_note = ? WHERE id = ?")
        .run(now, note, r.id);
      reversed++;
    } else {
      db.prepare(`
        INSERT INTO commissions
          (order_id, kind, expert_user_id, expert_role, agent_id, gross, rate, platform_rate,
           amount, rule_note, attribution_source, status, available_at, settled_at, reversed_at, reversal_note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'settled', ?, ?, ?, ?, ?)
      `).run(
        orderId, r.kind, r.expert_user_id, r.expert_role, r.agent_id, r.gross, r.rate,
        r.platform_rate, money(-r.amount), note, r.attribution_source,
        now, now, now, note, now
      );
      adjustments++;
    }
  }
  return { reversed, adjustments, already: false };
}

// T+3 到期结算（幂等；reversed 的账不参与）
function settleDueCommissions () {
  const now = Date.now();
  const due = db.prepare("SELECT id FROM commissions WHERE status = 'pending' AND available_at <= ?").all(now);
  for (const row of due) {
    db.prepare("UPDATE commissions SET status = 'settled', settled_at = ? WHERE id = ? AND status = 'pending'")
      .run(now, row.id);
  }
  return due.length;
}

// 台账汇总（专家端 / 代理端共用，口径一致）
function summarize (rows) {
  // 已冲正的正账不能再计入累计：明细页仍要展示它（标「已冲正」），
  // 但汇总口径必须是净额，否则退款后代理看到的钱数还是旧的。
  // 已结算后产生的负向调整行 status='settled'，会自然把累计抵扣掉。
  const active = rows.filter(r => r.status !== 'reversed');
  const pending = active.filter(r => r.status === 'pending');
  const settled = active.filter(r => r.status === 'settled');
  // 正负相抵后浮点可能得到 -0，看板会显示「-¥0.00」，这里统一归零
  const norm = (n) => {
    const v = +Number(n || 0).toFixed(2);
    return Object.is(v, -0) ? 0 : v;
  };
  return {
    totalAmount: norm(active.reduce((s, r) => s + r.amount, 0)),
    pendingCount: pending.length,
    pendingAmount: norm(pending.reduce((s, r) => s + r.amount, 0)),
    settledCount: settled.length,
    settledAmount: norm(settled.reduce((s, r) => s + r.amount, 0)),
    reversedCount: rows.length - active.length
  };
}

module.exports = {
  createCommission,               // 兼容旧调用签名
  createCommissionEntry,
  expertPayout,
  agentReferral,
  createCommissionsForPaidOrder,
  reverseCommissionsForOrder,
  settleDueCommissions,
  expertCompletedCount,
  agentCompletedOrders,
  createLeadBonus,
  summarize
};
