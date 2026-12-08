// ============================================================================
// 代理专属账户 + 佣金后台（2026-11-09 新增）
//
// 安全边界：代理是独立账户体系（agents 表 + 独立 JWT），不是 users.role。
// 所有 /agent/* 都要过 requireAgent；所有 /admin/* 都要过 requireRole('admin')。
// 前端页面「隐藏」只是体验，服务端这里才是真正的门。
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const { requireRole } = require('../middleware/auth');
const { signToken, verifyToken } = require('../jwt');
const { withTransaction } = require('../lib/tx');
const { AGENT_COMMISSION, LEAD_BONUS, PLATFORM_FEE, resolveAgentRate } = require('../config/pricing');
const {
  hashAccessCode, normalizeCode, generateAgentCode, createLead, reviewLead,
  reassignAttribution
} = require('../lib/attribution');
const {
  settleDueCommissions, summarize, reverseCommissionsForOrder, createLeadBonus
} = require('../lib/commission');

// 代理看到的规则说明：与 config/pricing.js 同源，避免前端写死比例
function agentRule (agent) {
  return {
    rate: agent.rate || null,                 // 0 = 按系统分品类规则
    categoryRates: AGENT_COMMISSION.ratesByOrderType,
    baseRate: AGENT_COMMISSION.baseRate,
    tiers: AGENT_COMMISSION.tiers,
    schoolLeadBonus: AGENT_COMMISSION.schoolLeadBonus,
    maxRate: AGENT_COMMISSION.maxRate,
    maxPerOrder: AGENT_COMMISSION.maxPerOrder,
    minAmountByType: AGENT_COMMISSION.minAmountByType,
    eligibleOrderTypes: AGENT_COMMISSION.eligibleOrderTypes,
    excludedOrderTypes: AGENT_COMMISSION.excludedOrderTypes,
    payerScope: AGENT_COMMISSION.payerScope,
    currentRatePreview: resolveAgentRate({ orderType: 'topic', agentRate: agent.rate, completedOrders: 0 }).rate,
    settlementDays: agent.settlement_days || AGENT_COMMISSION.settlementDays,
    attributionDays: AGENT_COMMISSION.attributionDays,
    leadProtectionDays: AGENT_COMMISSION.leadProtectionDays,
    leadBonus: LEAD_BONUS,
    maxLevels: AGENT_COMMISSION.maxLevels,
    note: '只提学生和家长付款的课题盒与记录包；导师服务费不计代理佣金。支付即实时记账，T+3 自动结算，退款自动冲正；地区只用于报备，不参与计佣。区县教育局/多校集团（G 端）报备与首单过程奖加倍。'
  };
}

const router = express.Router();

// 口令爆破单独收紧：15 分钟最多 10 次
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: '尝试次数过多，请稍后再试' }
});

function publicAgent (a) {
  return {
    id: a.id, code: a.code, name: a.name, type: a.type,
    regionLabel: a.region_label, rate: a.rate, settlementDays: a.settlement_days,
    status: a.status, createdAt: a.created_at
  };
}

// 独立鉴权：只认 role='agent' 的 JWT，学生/专家 token 一律 403
function requireAgent (req, res, next) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: '请先登录代理账户' });
  let payload;
  try { payload = verifyToken(token); } catch (e) { return res.status(401).json({ error: e.message }); }
  if (payload.role !== 'agent' || !payload.aid) {
    return res.status(403).json({ error: '权限不足，需要代理账户' });
  }
  const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(payload.aid);
  if (!agent || agent.status !== 'active') {
    return res.status(401).json({ error: '代理账户不存在或已停用' });
  }
  req.agent = agent;
  next();
}

// ---------------------------------------------------------------------------
// 代理端
// ---------------------------------------------------------------------------

// POST /api/agent/login { code, accessCode }
router.post('/agent/login', loginLimiter, (req, res) => {
  const code = normalizeCode((req.body || {}).code);
  const accessCode = String((req.body || {}).accessCode || '').trim();
  if (!code || !accessCode) return res.status(400).json({ error: '请输入代理编号与访问口令' });
  const agent = db.prepare('SELECT * FROM agents WHERE code = ?').get(code);
  if (!agent || agent.status !== 'active' || agent.access_code_hash !== hashAccessCode(accessCode)) {
    // 不区分「编号不存在」与「口令错误」，避免枚举
    return res.status(401).json({ error: '编号或口令不正确' });
  }
  const token = signToken({ uid: 0, role: 'agent', aid: agent.id });
  res.json({ token, agent: publicAgent(agent) });
});

// GET /api/agent/me —— 账户信息 + 当前规则 + 专属码（scene 供生成小程序码）
router.get('/agent/me', requireAgent, (req, res) => {
  res.json({
    agent: publicAgent(req.agent),
    scene: `${AGENT_COMMISSION.scenePrefix}${req.agent.code}`,
    invitePath: `pages/index/index?a=${req.agent.code}`,
    rule: agentRule(req.agent)
  });
});

function ledgerRows (agentId, limit = 200) {
  return db.prepare(`
    SELECT c.id, c.order_id, c.gross, c.rate, c.amount, c.rule_note, c.attribution_source,
           c.status, c.available_at, c.settled_at, c.reversed_at, c.created_at,
           o.task_id, o.order_type, o.amount AS order_amount, o.paid_at
    FROM commissions c JOIN orders o ON o.id = c.order_id
    WHERE c.agent_id = ? AND c.kind = 'agent_referral'
    ORDER BY c.created_at DESC LIMIT ?
  `).all(agentId, limit);
}

// GET /api/agent/overview —— 打开账户第一眼：实时累计 / 待结算 / 已结算
router.get('/agent/overview', requireAgent, (req, res) => {
  const rows = ledgerRows(req.agent.id, 500);
  const customers = db.prepare('SELECT COUNT(*) c FROM agent_attributions WHERE agent_id = ? AND revoked_at IS NULL AND expires_at > ?')
    .get(req.agent.id, Date.now()).c;
  const leads = db.prepare('SELECT COUNT(*) c FROM agent_leads WHERE agent_id = ?').get(req.agent.id).c;
  const activeLeads = db.prepare("SELECT COUNT(*) c FROM agent_leads WHERE agent_id = ? AND status = 'approved' AND protected_until > ?")
    .get(req.agent.id, Date.now()).c;
  const bonusPending = db.prepare("SELECT IFNULL(SUM(amount), 0) v FROM agent_bonuses WHERE agent_id = ? AND status = 'pending'")
    .get(req.agent.id).v;
  res.json({
    agent: publicAgent(req.agent),
    summary: summarize(rows),
    customers, leads, activeLeads,
    bonusPending: +Number(bonusPending).toFixed(2),
    bonusHint: '学校线索过程奖只记账、暂不发放，待提现通道与个税代扣上线后统一结算。',
    rule: agentRule(req.agent),
    recent: rows.slice(0, 5),
    nextSettlementHint: '账目满 T+3 自动转为「已结算」，无需手动操作。'
  });
});

// GET /api/agent/commissions —— 逐笔明细，随时可查
router.get('/agent/commissions', requireAgent, (req, res) => {
  const rows = ledgerRows(req.agent.id, 200);
  res.json({ data: rows, summary: summarize(rows), rule: agentRule(req.agent) });
});

// GET /api/agent/customers —— 我带来的客户（脱敏，拿不到姓名/学校/联系方式）
router.get('/agent/customers', requireAgent, (req, res) => {
  const rows = db.prepare(`
    SELECT t.user_id, u.nickname, t.source, t.ref_code, t.bound_at, t.expires_at,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = t.user_id AND o.status IN ('paid','refunded')) AS order_count,
      (SELECT IFNULL(SUM(c.amount), 0) FROM commissions c JOIN orders o ON o.id = c.order_id
        WHERE c.agent_id = t.agent_id AND c.kind = 'agent_referral' AND o.user_id = t.user_id) AS commission_total
    FROM agent_attributions t JOIN users u ON u.id = t.user_id
    WHERE t.agent_id = ? AND t.revoked_at IS NULL
    ORDER BY t.bound_at DESC LIMIT 200
  `).all(req.agent.id);
  const mask = (n) => {
    const s = String(n || '').trim();
    return s ? `${s.slice(0, 1)}**` : '***';
  };
  res.json({
    data: rows.map(r => ({
      userId: r.user_id, nickname: mask(r.nickname), source: r.source,
      boundAt: r.bound_at, expiresAt: r.expires_at,
      expired: r.expires_at < Date.now(),
      orderCount: r.order_count,
      commissionTotal: +Number(r.commission_total || 0).toFixed(2)
    })),
    note: '仅展示归属与成交概览，不提供学生姓名、学校、联系方式与影像。'
  });
});

// POST /api/agent/leads —— 学校/机构线索报备（做学校前先报备，拿保护期）
// leadType: 'school'=单校/机构；'district'=区县教育局/多校集团（G 端，过程奖加倍）
router.post('/agent/leads', requireAgent, (req, res) => {
  const b = req.body || {};
  const r = createLead({
    agentId: req.agent.id, orgName: b.orgName, orgCode: b.orgCode,
    leadType: b.leadType, city: b.city || req.agent.region_label, contact: b.contact, note: b.note
  });
  if (!r.ok) return res.status(400).json({ error: r.reason === 'DUPLICATE_LEAD' ? '该学校已报备过' : '请填写学校名称' });
  const bonusHint = (b.leadType === 'district' ? LEAD_BONUS.district : LEAD_BONUS.school).onApprove;
  res.json({ ok: true, id: r.id, message: `报备已提交，运营审核通过后进入保护期（审核通过记 ¥${bonusHint} 过程奖）` });
});

router.get('/agent/leads', requireAgent, (req, res) => {
  const rows = db.prepare('SELECT id, org_name, org_code, lead_type, city, status, protected_until, created_at, reviewed_at FROM agent_leads WHERE agent_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.agent.id);
  res.json({ data: rows, protectionDays: AGENT_COMMISSION.leadProtectionDays });
});

// POST /api/admin/settle-due —— 手动触发到期结算；服务端另有定时任务自动跑
router.post('/admin/settle-due', requireRole('admin'), (req, res) => {
  const n = settleDueCommissions();
  res.json({ settled: n, message: `本轮结算 ${n} 笔到期佣金` });
});

// ---------------------------------------------------------------------------
// 运营后台（admin）
// ---------------------------------------------------------------------------

// POST /api/admin/agents —— 建代理。明文口令只在这一次返回，库里只有 sha256
router.post('/admin/agents', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 1) return res.status(400).json({ error: '请填写代理人姓名/称呼' });
  const type = b.type === 'region' ? 'region' : 'kol';
  // 缺省 / 0 = 按系统分品类规则；显式传值才写死该代理统一比例
  const rate = (b.rate == null || b.rate === '') ? 0 : Number(b.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) return res.status(400).json({ error: '佣金比例须在 0~50% 之间（留空表示按系统分品类规则）' });
  const accessCode = String(b.accessCode || '').trim() || crypto.randomBytes(4).toString('hex').toUpperCase();
  let code = generateAgentCode(b.regionLabel);
  // 极小概率撞码，最多重试 5 次
  for (let i = 0; i < 5 && db.prepare('SELECT id FROM agents WHERE code = ?').get(code); i++) {
    code = generateAgentCode(b.regionLabel);
  }
  const now = Date.now();
  const r = db.prepare(`
    INSERT INTO agents (code, name, type, region_label, rate, settlement_days, access_code_hash, login_openid, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(code, name, type, String(b.regionLabel || '').trim() || null,
    rate || 0, Number(b.settlementDays) || AGENT_COMMISSION.settlementDays,
    hashAccessCode(accessCode), String(b.loginOpenid || '').trim() || null, now, req.user?.id || null);
  const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(r.lastInsertRowid);
  res.json({
    agent: publicAgent(agent), accessCode,
    scene: `${AGENT_COMMISSION.scenePrefix}${code}`,
    message: '访问口令仅本次返回，请线下交给代理本人；小程序码 scene 用上面的值。'
  });
});

router.get('/admin/agents', requireRole('admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT a.*,
      (SELECT COUNT(*) FROM agent_attributions t WHERE t.agent_id = a.id AND t.revoked_at IS NULL) AS customers,
      (SELECT IFNULL(SUM(c.amount), 0) FROM commissions c WHERE c.agent_id = a.id AND c.kind = 'agent_referral') AS commission_total
    FROM agents a ORDER BY a.created_at DESC
  `).all();
  res.json({ data: rows.map(a => ({ ...publicAgent(a), customers: a.customers, commissionTotal: +Number(a.commission_total).toFixed(2) })) });
});

// PATCH /api/admin/agents/:id —— 改比例 / 停用 / 改报备标签（不改历史账）
router.patch('/admin/agents/:id', requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(id);
  if (!agent) return res.status(404).json({ error: '代理不存在' });
  const b = req.body || {};
  const sets = [];
  const vals = [];
  if (b.rate != null) {
    const r = Number(b.rate);
    if (!Number.isFinite(r) || r < 0 || r > 0.5) return res.status(400).json({ error: '佣金比例不合法' });
    sets.push('rate = ?'); vals.push(r);
  }
  if (b.status != null) {
    if (!['active', 'suspended'].includes(b.status)) return res.status(400).json({ error: '状态不合法' });
    sets.push('status = ?'); vals.push(b.status);
  }
  if (b.regionLabel != null) { sets.push('region_label = ?'); vals.push(String(b.regionLabel).trim()); }
  if (b.settlementDays != null) { sets.push('settlement_days = ?'); vals.push(Number(b.settlementDays)); }
  if (b.accessCode) { sets.push('access_code_hash = ?'); vals.push(hashAccessCode(String(b.accessCode).trim())); }
  if (!sets.length) return res.status(400).json({ error: '没有要修改的字段' });
  db.prepare(`UPDATE agents SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  res.json({ ok: true, agent: publicAgent(db.prepare('SELECT * FROM agents WHERE id = ?').get(id)) });
});

router.get('/admin/leads', requireRole('admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT l.*, a.name AS agent_name, a.code AS agent_code
    FROM agent_leads l JOIN agents a ON a.id = l.agent_id
    ORDER BY l.created_at DESC LIMIT 200
  `).all();
  res.json({ data: rows, protectionDays: AGENT_COMMISSION.leadProtectionDays });
});

// POST /api/admin/leads/:id/review { approve, protectedDays }
router.post('/admin/leads/:id/review', requireRole('admin'), (req, res) => {
  const r = reviewLead({
    leadId: parseInt(req.params.id, 10),
    approve: (req.body || {}).approve !== false,
    operatorId: req.user.id,
    protectedDays: (req.body || {}).protectedDays
  });
  if (!r.ok) return res.status(400).json({ error: r.reason });
  // 报备审核通过即记一笔过程奖（只记不发），解决「跑学校 3~6 个月零收入」
  let bonusId = null;
  let bonusAmount = 0;
  if (r.status === 'approved') {
    const leadId = parseInt(req.params.id, 10);
    const lead = db.prepare('SELECT agent_id, lead_type FROM agent_leads WHERE id = ?').get(leadId);
    if (lead) {
      bonusId = createLeadBonus(lead.agent_id, 'lead_approved', { leadId, leadType: lead.lead_type || 'school' });
      bonusAmount = bonusId ? ((LEAD_BONUS[lead.lead_type] || LEAD_BONUS.school).onApprove ?? LEAD_BONUS.onApprove) : 0;
    }
  }
  res.json({ ok: true, ...r, bonusId, bonusAmount });
});

// POST /api/admin/attributions/reassign —— 争议改判（留痕，不动历史账）
router.post('/admin/attributions/reassign', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const r = reassignAttribution({
    userId: parseInt(b.userId, 10), toAgentCode: b.toAgentCode,
    reason: b.reason, operatorId: req.user.id
  });
  if (!r.ok) return res.status(400).json({ error: r.reason });
  res.json({ ok: true, ...r });
});

// POST /api/admin/orders/:id/refund —— 退款并冲正两类佣金
router.post('/admin/orders/:id/refund', requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: '订单号无效' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: '订单不存在' });
  if (order.status !== 'paid') return res.status(409).json({ error: '只有已支付订单可退款' });
  const reason = String((req.body || {}).reason || '订单退款').trim().slice(0, 100);
  const result = withTransaction(() => {
    const info = db.prepare("UPDATE orders SET status = 'refunded', refund_amount = amount, refunded_at = ? WHERE id = ? AND status = 'paid'")
      .run(Date.now(), id);
    if (!info.changes) return null;
    return reverseCommissionsForOrder(id, reason);
  });
  if (!result) return res.status(409).json({ error: '订单状态已变化，请刷新后重试' });
  res.json({ ok: true, orderId: id, ...result, message: '退款已登记，相关佣金已冲正 / 记负向调整' });
});

// GET /api/admin/commission-overview —— 平台视角：导师抽成与代理佣金
router.get('/admin/commission-overview', requireRole('admin'), (req, res) => {
  const agentTotal = db.prepare("SELECT IFNULL(SUM(amount), 0) v FROM commissions WHERE kind = 'agent_referral'").get().v;
  const expertTotal = db.prepare("SELECT IFNULL(SUM(amount), 0) v FROM commissions WHERE kind = 'expert_payout'").get().v;
  const platformFee = db.prepare("SELECT IFNULL(SUM(gross * platform_rate), 0) v FROM commissions WHERE kind = 'expert_payout' AND platform_rate IS NOT NULL").get().v;
  const pending = db.prepare("SELECT COUNT(*) c FROM commissions WHERE status = 'pending'").get().c;
  res.json({
    agentCommission: +Number(agentTotal).toFixed(2),
    expertPayout: +Number(expertTotal).toFixed(2),
    platformFeeFromMentor: +Number(platformFee).toFixed(2),
    pendingCount: pending,
    platformFeeRange: [PLATFORM_FEE.min, PLATFORM_FEE.max],
    agentBaseRate: AGENT_COMMISSION.baseRate,
    agentCategoryRates: AGENT_COMMISSION.ratesByOrderType,
    agentMaxRate: AGENT_COMMISSION.maxRate,
    agentEligibleTypes: AGENT_COMMISSION.eligibleOrderTypes,
    agentExcludedTypes: AGENT_COMMISSION.excludedOrderTypes
  });
});

module.exports = { router, requireAgent };
