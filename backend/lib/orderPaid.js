// ============================================================================
// 支付落库的唯一入口（幂等）
//
// 为什么单独抽出来：mock 支付与微信支付回调如果各写一套「置 paid + 写存证 + 分佣」，
// 两套逻辑一定会漂移——线下改一处忘了另一处，就是「回调已到账但链上没记录」。
// 这里只有一个 markOrderPaid，无论钱从哪条通道进来，落库路径完全一致。
//
// 全部动作在一个事务里：订单状态 / PAY 存证节点 / 分佣账目，要么都成功，要么都回滚。
// ============================================================================
const { db } = require('../db');
const { withTransaction } = require('./tx');
const { appendEvidence } = require('./evidenceChain');
const { createCommissionsForPaidOrder } = require('./commission');

/**
 * 把订单置为已支付（幂等）
 * @param {number} orderId
 * @param {{paidFen?:number, transactionId?:string, channel?:'wechat'|'mock'}} opts
 * @returns {{ok:boolean, already?:boolean, order?:object, commissionId?:number, expertCommissionId?:number, agentCommissionId?:number, reason?:string, expectFen?:number, paidFen?:number}}
 */
function markOrderPaid(orderId, opts = {}) {
  const id = parseInt(orderId, 10);
  if (!Number.isInteger(id)) return { ok: false, reason: 'BAD_ORDER_ID' };

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return { ok: false, reason: 'ORDER_NOT_FOUND' };
  if (order.status === 'paid') return { ok: true, already: true, order };

  // 金额核对：微信单位是分，订单金额是元。不一致一律不落库（防篡改金额回调）。
  const expectFen = Math.round(Number(order.amount || 0) * 100);
  if (Number.isFinite(opts.paidFen) && expectFen > 0 && opts.paidFen !== expectFen) {
    return { ok: false, reason: 'AMOUNT_MISMATCH', expectFen, paidFen: opts.paidFen };
  }

  let commissions = { expertCommissionId: null, agentCommissionId: null };
  const changed = withTransaction(() => {
    // 条件更新：并发两个回调同时到达时，只有一个能把 created → paid 改成功
    const info = db.prepare(
      "UPDATE orders SET status = 'paid', wx_transaction_id = COALESCE(?, wx_transaction_id), paid_at = ? WHERE id = ? AND status != 'paid'"
    ).run(opts.transactionId || null, Date.now(), id);
    if (!info.changes) return false;

    appendEvidence(order.user_id, order.task_id, 'PAY', {
      orderId: order.id,
      amount: order.amount,
      orderType: order.order_type,
      channel: opts.channel || 'mock',
      transactionId: opts.transactionId || null
    });

    // 支付即实时记账（同一个事务里，绝不出现「钱到了但账没记」）：
    //   · 导师服务单 → 按平台抽成 8%~20% 落导师所得账
    //   · C 端合格订单（不含导师服务单）→ 按归属快照与分品类比例落代理佣金账
    // 课题单的导师背书账仍在 expert/review-dossier 交付那一刻落（那里是交付动作）。
    commissions = createCommissionsForPaidOrder(order);
    return true;
  });

  // 并发竞态：另一个回调已把它改成 paid（上面的条件更新没命中）
  if (!changed) {
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    return { ok: true, already: true, order: fresh };
  }
  return {
    ok: true, order,
    commissionId: commissions.expertCommissionId, // 兼容旧前端字段
    expertCommissionId: commissions.expertCommissionId,
    agentCommissionId: commissions.agentCommissionId
  };
}

module.exports = { markOrderPaid };
