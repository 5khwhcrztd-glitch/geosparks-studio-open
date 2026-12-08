// ============================================================================
// 客户归属引擎：解决「这个客户到底是谁拉来的」
//
// 结论（勿改）：**佣金不按省市算**。地区只是报备范围与抢单仲裁的标签，
// 计佣只看三条可核验的关系凭据：
//   L1 专属邀请码首触绑定（一个客户只绑一个代理，180 天有效）
//   L2 学校/机构线索报备（审核通过后 90 天保护期，按 org_code 匹配团购单）
//   L3 后台人工改判（留痕，不回改历史账）
// 支付瞬间把命中的归属快照写进订单，之后绑定过期、改判、代理离职都不影响已生成的账。
// ============================================================================
const crypto = require('crypto');
const { db } = require('../db');
const { AGENT_COMMISSION } = require('../config/pricing');

const DAY = 24 * 60 * 60 * 1000;

function hashAccessCode (plain) {
  return crypto.createHash('sha256').update(String(plain).trim()).digest('hex');
}

function normalizeCode (raw) {
  return String(raw || '').trim().toUpperCase();
}

// 生成一个不易被猜到的代理编号，如 CD-8F3A
function generateAgentCode (regionLabel) {
  const city = String(regionLabel || '').trim().slice(0, 2) || 'YJ';
  const abbr = /^[\u4e00-\u9fa5]/.test(city) ? { '成都': 'CD', '广州': 'GZ', '北京': 'BJ', '上海': 'SH', '深圳': 'SZ' }[city] || 'YJ' : city.toUpperCase().slice(0, 2);
  return `${abbr}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// L1：新用户首次登录时绑定（首触优先，先到先得，不覆盖）
// ---------------------------------------------------------------------------
function bindAttribution ({ userId, agentCode, source = 'invite', refCode = null, expiresAt = null }) {
  const code = normalizeCode(agentCode);
  if (!code) return { ok: false, reason: 'EMPTY_CODE' };
  const agent = db.prepare("SELECT * FROM agents WHERE code = ? AND status = 'active'").get(code);
  if (!agent) return { ok: false, reason: 'AGENT_NOT_FOUND' };

  // 注意 user_id 上有 UNIQUE：已撤销的旧行仍占着位置，重新绑定必须复用该行，
  // 不能再 INSERT（否则 UNIQUE constraint failed）。
  const existing = db.prepare('SELECT * FROM agent_attributions WHERE user_id = ?').get(userId);
  if (existing && !existing.revoked_at) {
    return { ok: true, already: true, agentId: existing.agent_id, reason: 'FIRST_TOUCH_WINS' };
  }

  // 代理人自己扫码注册不能给自己计佣
  const user = db.prepare('SELECT openid FROM users WHERE id = ?').get(userId);
  if (AGENT_COMMISSION.excludeSelfPurchase && agent.login_openid && user && user.openid === agent.login_openid) {
    return { ok: false, reason: 'SELF_BIND_FORBIDDEN' };
  }

  const now = Date.now();
  const exp = Number(expiresAt) || now + AGENT_COMMISSION.attributionDays * DAY;
  try {
    if (existing) {
      db.prepare(`
        UPDATE agent_attributions
        SET agent_id = ?, source = ?, ref_code = ?, bound_at = ?, expires_at = ?, revoked_at = NULL
        WHERE id = ?
      `).run(agent.id, source, refCode || code, now, exp, existing.id);
      return { ok: true, agentId: agent.id, expiresAt: exp, reactivated: true };
    }
    db.prepare(`
      INSERT INTO agent_attributions (user_id, agent_id, source, ref_code, bound_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, agent.id, source, refCode || code, now, exp);
    return { ok: true, agentId: agent.id, expiresAt: exp };
  } catch (e) {
    // 并发注册撞唯一约束：先到先得，后者不覆盖
    const winner = db.prepare('SELECT agent_id FROM agent_attributions WHERE user_id = ?').get(userId);
    return { ok: true, already: true, agentId: winner?.agent_id, reason: 'FIRST_TOUCH_WINS' };
  }
}

// ---------------------------------------------------------------------------
// L2：学校/机构线索报备（代理提交 → admin 审核给保护期）
// leadType: 'school'（单校/机构）| 'district'（区县教育局/多校集团，G 端）
// ---------------------------------------------------------------------------
function createLead ({ agentId, orgName, orgCode, city, contact, note, leadType = 'school' }) {
  const name = String(orgName || '').trim();
  if (name.length < 2) return { ok: false, reason: 'ORG_NAME_REQUIRED' };
  const type = leadType === 'district' ? 'district' : 'school';
  const now = Date.now();
  try {
    const r = db.prepare(`
      INSERT INTO agent_leads (agent_id, org_name, org_code, lead_type, city, contact, note, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(agentId, name, String(orgCode || '').trim() || null, type, String(city || '').trim() || null,
      String(contact || '').trim() || null, String(note || '').trim() || null, now);
    return { ok: true, id: Number(r.lastInsertRowid) };
  } catch (e) {
    return { ok: false, reason: 'DUPLICATE_LEAD' };
  }
}

function reviewLead ({ leadId, approve, operatorId, protectedDays }) {
  const lead = db.prepare('SELECT * FROM agent_leads WHERE id = ?').get(leadId);
  if (!lead) return { ok: false, reason: 'LEAD_NOT_FOUND' };
  if (lead.status !== 'pending') return { ok: false, reason: 'LEAD_ALREADY_REVIEWED' };
  const now = Date.now();
  const days = Number(protectedDays) || AGENT_COMMISSION.leadProtectionDays;
  db.prepare('UPDATE agent_leads SET status = ?, protected_until = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?')
    .run(approve ? 'approved' : 'rejected', approve ? now + days * DAY : null, operatorId || null, now, lead.id);
  return { ok: true, status: approve ? 'approved' : 'rejected', protectedUntil: approve ? now + days * DAY : null };
}

// 按组织标识找保护期内最早的报备（同一所学校被多人报备时，先报备者优先）
function findApprovedLeadByOrg (orgCode) {
  if (!orgCode) return null;
  return db.prepare(`
    SELECT * FROM agent_leads
    WHERE org_code = ? AND status = 'approved' AND protected_until > ?
    ORDER BY created_at ASC, id ASC LIMIT 1
  `).get(String(orgCode).trim(), Date.now());
}

// ---------------------------------------------------------------------------
// L3：人工改判（只影响之后的订单，已支付订单的账目快照不动）
// ---------------------------------------------------------------------------
function reassignAttribution ({ userId, toAgentCode, reason, operatorId }) {
  const why = String(reason || '').trim();
  if (why.length < 4) return { ok: false, reason: 'REASON_REQUIRED' };
  const toAgent = toAgentCode
    ? db.prepare("SELECT * FROM agents WHERE code = ? AND status = 'active'").get(normalizeCode(toAgentCode))
    : null;
  if (toAgentCode && !toAgent) return { ok: false, reason: 'AGENT_NOT_FOUND' };
  const cur = db.prepare('SELECT * FROM agent_attributions WHERE user_id = ?').get(userId);
  const now = Date.now();
  const exp = now + AGENT_COMMISSION.attributionDays * DAY;
  const run = () => {
    if (cur && toAgent) {
      // 复用原行（user_id UNIQUE），不删不改历史账：已支付订单用的是订单上的快照
      db.prepare(`
        UPDATE agent_attributions
        SET agent_id = ?, source = 'reassign', ref_code = ?, bound_at = ?, expires_at = ?, revoked_at = NULL
        WHERE id = ?
      `).run(toAgent.id, toAgent.code, now, exp, cur.id);
    } else if (cur) {
      // 不指定新代理 = 撤销归属
      db.prepare('UPDATE agent_attributions SET revoked_at = ? WHERE id = ?').run(now, cur.id);
    } else if (toAgent) {
      db.prepare(`
        INSERT INTO agent_attributions (user_id, agent_id, source, ref_code, bound_at, expires_at)
        VALUES (?, ?, 'reassign', ?, ?, ?)
      `).run(userId, toAgent.id, toAgent.code, now, exp);
    }
    db.prepare(`
      INSERT INTO attribution_audits (user_id, from_agent_id, to_agent_id, reason, operator_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, cur?.agent_id || null, toAgent?.id || null, why, operatorId || null, now);
  };
  // 同一事务，避免「旧的撤了、新的没写进去」
  require('./tx').withTransaction(run);
  return {
    ok: true,
    fromAgentId: cur && !cur.revoked_at ? cur.agent_id : null,
    toAgentId: toAgent?.id || null
  };
}

// ---------------------------------------------------------------------------
// 订单归属判定：优先用订单上的快照（防历史账被改动），再按 L1 / L2 兜底
// ---------------------------------------------------------------------------
function resolveAttributionForOrder (order) {
  if (order.attribution_agent_id) {
    const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(order.attribution_agent_id);
    if (agent) return { agentId: agent.id, source: order.attribution_source || 'invite', agent, snapshot: true };
  }
  // L1 首触绑定，且必须在有效期内
  const bound = db.prepare(`
    SELECT a.*, t.source, t.ref_code FROM agent_attributions t
    JOIN agents a ON a.id = t.agent_id
    WHERE t.user_id = ? AND t.revoked_at IS NULL AND t.expires_at > ? AND a.status = 'active'
  `).get(order.user_id, Date.now());
  if (bound) return { agentId: bound.id, source: bound.source || 'invite', agent: bound };

  // L2 学校报备：团购单带 org_code，且该组织在保护期内
  const lead = findApprovedLeadByOrg(order.org_code);
  if (lead) {
    const agent = db.prepare("SELECT * FROM agents WHERE id = ? AND status = 'active'").get(lead.agent_id);
    if (agent) return { agentId: agent.id, source: 'lead', agent, leadId: lead.id };
  }
  return null;
}

// 代理本人下单不计佣：按 openid 硬比对，前端传什么参数都绕不过
function isSelfPurchase (agent, order) {
  if (!AGENT_COMMISSION.excludeSelfPurchase) return false;
  if (!agent.login_openid) return false;
  const user = db.prepare('SELECT openid FROM users WHERE id = ?').get(order.user_id);
  return !!user && String(user.openid) === String(agent.login_openid);
}

// 建单时把归属固化下来；支付后即使绑定过期也按这个快照计佣
function snapshotAttribution (orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order || order.attribution_agent_id) return null;
  const hit = resolveAttributionForOrder(order);
  if (!hit) return null;
  db.prepare('UPDATE orders SET attribution_agent_id = ?, attribution_source = ? WHERE id = ? AND attribution_agent_id IS NULL')
    .run(hit.agentId, hit.source, orderId);
  return hit;
}

module.exports = {
  DAY,
  hashAccessCode,
  normalizeCode,
  generateAgentCode,
  bindAttribution,
  createLead,
  reviewLead,
  findApprovedLeadByOrg,
  reassignAttribution,
  resolveAttributionForOrder,
  isSelfPurchase,
  snapshotAttribution
};
