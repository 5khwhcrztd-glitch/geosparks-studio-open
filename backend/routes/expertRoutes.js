// ============================================================================
// 专家路由：待审档案 / 权威背书 / 通话结算 / 收益查询
// 全部要求 expert 角色（服务端判定）——修复原版 review-dossier 无鉴权漏洞
// 学员身份对专家脱敏：只暴露档案 ID，不暴露昵称/openid
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const { db } = require('../db');
const { requireRole } = require('../middleware/auth');
const { createCommission, settleDueCommissions } = require('../lib/commission');
const { appendEvidence, evidenceBadge } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');
const { EXPERT_SERVICES, PLATFORM_FEE, resolvePlatformFee } = require('../config/pricing');
const { summarize } = require('../lib/commission');
const wm = require('../lib/workMachine'); // 旧背书接口汇入统一 Work 事件流

const router = express.Router();

function expertSecret() {
  const s = process.env.EXPERT_SECRET;
  if (!s || s.length < 16) throw new Error('服务端未配置 EXPERT_SECRET');
  return s;
}

// 0. 专家目录（公开）：学生/家长浏览可预约的科学家与海归博士
//    只暴露昵称、类型与价目，不暴露联系方式（预约/支付走站内订单链路）
router.get('/experts', (req, res) => {
  const rows = db.prepare(`
    SELECT id, nickname, expert_type FROM users WHERE role = 'expert' ORDER BY id ASC LIMIT 50
  `).all();
  res.json({
    data: rows.map(r => ({
      id: r.id,
      nickname: r.nickname,
      expertType: r.expert_type || 'phd',
      // 只列出该导师身份能接的服务：科学家有「评价背书」和「1v1 辅导」两项，博士只有指导。
      // 两项都要学生/家长付费，平台按 8%~20% 抽成。
      services: Object.entries(EXPERT_SERVICES)
        .filter(([, v]) => v.expertType === (r.expert_type || 'phd'))
        .map(([k, v]) => ({ key: k, label: v.label, price: v.price, kind: v.serviceKind }))
    }))
  });
});

// 1. 待复核档案（脱敏）+ 背书 SLA 可观测性
//    学员付费后若一直没人背书，不能让它无声挂死：超过 7 天标记 overdue，
//    运营据此人工指派专家 / 退费处理（真实支付接入后应对接对账与客服工单）。
const ENDORSE_SLA_MS = 7 * 24 * 60 * 60 * 1000;
router.get('/expert/pending-reviews', requireRole('expert', 'admin'), (req, res) => {
  // 交付版架构 v2：带上 work_id，让签字台直接作用于同一件 Work（而不是另起一条档案链）
  const pending = db.prepare(`
    SELECT d.id, d.task_id, d.status, d.created_at,
           COALESCE(d.work_id, (SELECT w.id FROM works w WHERE w.user_id = d.user_id AND w.task_id = d.task_id)) AS work_id
    FROM dossiers d WHERE d.status = 'AI_PASSED' ORDER BY d.created_at ASC LIMIT 100
  `).all();
  const now = Date.now();
  const data = pending.map(p => ({
    ...p,
    waitingHours: Math.round((now - p.created_at) / 3600000),
    overdue: now - p.created_at > ENDORSE_SLA_MS
  }));
  const overdueCount = data.filter(p => p.overdue).length;
  res.json({
    data,
    slaHours: ENDORSE_SLA_MS / 3600000,
    overdueCount,
    hint: overdueCount ? `有 ${overdueCount} 份档案超过 7 天未获背书，请运营人工指派或启动退款` : undefined
  });
});

// 2. 权威背书（专家数字签名，HMAC-SHA256 服务端签署）
router.post('/expert/review-dossier', requireRole('expert'), (req, res) => {
  const { dossierId, endorsementNote } = req.body || {};
  const id = parseInt(dossierId, 10);
  if (!Number.isInteger(id) || !endorsementNote || typeof endorsementNote !== 'string' || endorsementNote.length > 1000) {
    return res.status(400).json({ error: '参数不完整' });
  }
  const dossier = db.prepare('SELECT * FROM dossiers WHERE id = ?').get(id);
  if (!dossier || dossier.status !== 'AI_PASSED') {
    return res.status(404).json({ error: '档案不在待审核池中' });
  }
  const verifiedAt = Date.now();
  const signature = crypto.createHmac('sha256', expertSecret())
    .update(`${dossier.id}|${req.user.id}|${verifiedAt}`)
    .digest('hex');
  // 🔐 背书状态与 ENDORSE 存证节点同事务提交，杜绝「档案已认证但链上没背书」
  const ev = withTransaction(() => {
    db.prepare(`
      UPDATE dossiers SET status = 'EXPERT_VERIFIED', expert_id = ?, endorsement_note = ?, endorsement_sig = ?, verified_at = ?
      WHERE id = ?
    `).run(req.user.id, endorsementNote, signature, verifiedAt, dossier.id);
    return appendEvidence(dossier.user_id, dossier.task_id, 'ENDORSE', {
      dossierId: dossier.id, expertId: req.user.id, signature, verifiedAt
    });
  });

  // 🔁 背书完成即落账（T+3）：背书是导师的交付动作，交付才产生所得。
  // 口径已改：平台从付费中抽成 8%~20%，导师实得 80%~92%，逐笔存算式。
  let commissionId = null;
  let commissionWarning = null;
  try {
    const paidOrder = db.prepare("SELECT * FROM orders WHERE task_id = ? AND user_id = ? AND status = 'paid' ORDER BY id DESC LIMIT 1")
      .get(dossier.task_id, dossier.user_id);
    const role = db.prepare('SELECT expert_type FROM users WHERE id = ?').get(req.user.id)?.expert_type;
    if (paidOrder && role && EXPERT_SERVICES[role]) {
      commissionId = createCommission({
        orderId: paidOrder.id, expertUserId: req.user.id, expertRole: role, gross: paidOrder.amount
      });
    } else if (paidOrder) {
      // 有已付订单却没能落账：这是必须人工复核的对账异常，不能静默略过
      commissionWarning = `订单 #${paidOrder.id} 已支付但分佣未落账（专家类型或定价配置缺失），请运营复核`;
      console.error('[commission-audit]', commissionWarning, { dossierId: dossier.id, expertId: req.user.id });
    }
  } catch (e) {
    commissionWarning = `分佣落账失败：${e.message}，请运营人工复核`;
    console.error('[commission-audit]', commissionWarning, { dossierId: dossier.id, expertId: req.user.id });
  }

  wm.syncFromLegacy({
    userId: dossier.user_id, taskId: dossier.task_id, action: 'ENDORSE', toStatus: 'ENDORSED',
    actorRole: 'expert', payload: { expertId: req.user.id, dossierId: dossier.id }, evidenceHash: ev.hash
  });
  res.json({
    status: 'EXPERT_VERIFIED', dossierId: dossier.id, verifiedAt,
    commissionId: commissionId || undefined,
    commissionWarning: commissionWarning || undefined
  });
});

// 3. POST /api/expert/call-session 已删除：
// 该接口按分钟数给专家记"通话收益"（0.5 元/分钟），但既没有真实通话记录可核对，
// 也没有任何前端入口。任何持 expert 令牌的人都能凭空给自己刷出一笔收益，
// 属于典型的"自己给自己发钱"后门。真实结算应以订单实付金额 + 分佣比例为准
// （见 lib/commission.js），而不是按专家自报的分钟数。

// 4. GET /api/expert/earnings 已删除：口径同上，收益统一看 my-commissions 的分佣台账。

// 5. 分佣台账（本人）：待到账 pending / 已到账 settled，T+3 自动可结
//    只取导师所得账，代理佣金在独立账户里，两个体系互不串账。
router.get('/expert/my-commissions', requireRole('expert', 'admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT id, order_id, expert_role, gross, rate, platform_rate, amount, rule_note,
           status, available_at, settled_at, created_at
    FROM commissions WHERE expert_user_id = ? AND kind = 'expert_payout'
    ORDER BY created_at DESC LIMIT 200
  `).all(req.user.id);
  res.json({
    data: rows,
    summary: {
      ...summarize(rows),
      rule: {
        platformFeeRange: [PLATFORM_FEE.min, PLATFORM_FEE.max],
        expertIncomeRange: [1 - PLATFORM_FEE.max, 1 - PLATFORM_FEE.min],
        settlement: 'T+3（支付即记账，满 3 天自动结算）',
        // 给导师看当前所处档位，比例怎么来的可逐笔对账
        currentExamples: ['platform', 'agent_referred', 'expert_self'].map(a => ({
          acquisition: a, ...resolvePlatformFee({ acquisition: a, completed: 0, serviceKind: 'tutoring' })
        }))
      }
    }
  });
});

// 6. 结算到期分佣（admin）：把 available_at 已到的 pending 幂等落成 settled
router.post('/expert/settle-due', requireRole('admin'), (req, res) => {
  const n = settleDueCommissions();
  res.json({ settled: n, message: `本轮结算 ${n} 笔到期分佣` });
});

module.exports = router;
