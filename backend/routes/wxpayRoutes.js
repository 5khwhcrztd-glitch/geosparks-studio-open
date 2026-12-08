// ============================================================================
// 微信支付回调（唯一能把订单置为 paid 的真实通道）
//
// 路由：POST /api/wxpay/notify
//   1. 用微信支付平台证书 / 微信支付公钥验签（防伪造回调）
//   2. AEAD_AES_256_GCM 解密 resource
//   3. 校验 appid / mchid / 金额，然后走 markOrderPaid（幂等 + 同事务写存证与分佣）
//
// 注意：这个路由**不能**挂 requireAuth —— 调用方是微信服务器，不是用户。
//      安全性完全由验签保证，所以 express.raw 必须在 express.json 之前挂载，
//      否则 body 被 JSON 解析器改写，签名一定对不上。
// ============================================================================
const express = require('express');
const { markOrderPaid } = require('../lib/orderPaid');
const wxpay = require('../lib/wxpay');

const router = express.Router();

function ack(res, ok, message) {
  // 微信要求 HTTP 200 + JSON；code=FAIL 会触发微信重试
  return res.status(200).json({ code: ok ? 'SUCCESS' : 'FAIL', message: message || (ok ? '成功' : '失败') });
}

router.post('/notify', (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  if (!raw) return ack(res, false, 'empty body');

  // 1) 验签
  const sig = wxpay.verifyNotifySignature(req.headers, raw);
  if (!sig.ok) {
    console.error('[wxpay/notify] 验签失败:', sig.reason);
    return ack(res, false, 'signature invalid');
  }

  // 2) 解析 + 解密
  let body;
  try { body = JSON.parse(raw); } catch { return ack(res, false, 'bad json'); }
  if (!body || !body.resource) return ack(res, false, 'no resource');
  // 非支付成功事件：确认收到即可，不做业务处理
  if (body.event_type && body.event_type !== 'TRANSACTION.SUCCESS') return ack(res, true);

  let plain;
  try {
    plain = wxpay.decryptResource(body.resource);
  } catch (e) {
    console.error('[wxpay/notify] 解密失败:', e.message);
    return ack(res, false, 'decrypt failed');
  }

  // 3) 归属与金额校验
  if (plain.mchid && process.env.WX_MCH_ID && plain.mchid !== process.env.WX_MCH_ID) {
    console.error('[wxpay/notify] 商户号不匹配:', plain.mchid);
    return ack(res, false, 'mchid mismatch');
  }
  if (plain.appid && process.env.WX_APPID && plain.appid !== process.env.WX_APPID) {
    console.error('[wxpay/notify] appid 不匹配:', plain.appid);
    return ack(res, false, 'appid mismatch');
  }
  if (plain.trade_state !== 'SUCCESS') {
    // 用户未支付完成等中间态：确认收到，等下一次通知
    return ack(res, true);
  }

  const orderId = wxpay.orderIdOf(plain.out_trade_no);
  if (!orderId) {
    console.error('[wxpay/notify] 无法识别的商户订单号:', plain.out_trade_no);
    return ack(res, false, 'bad out_trade_no');
  }

  const result = markOrderPaid(orderId, {
    paidFen: plain.amount && plain.amount.total,
    transactionId: plain.transaction_id,
    channel: 'wechat'
  });

  if (!result.ok) {
    console.error('[wxpay/notify] 落库失败:', result.reason, { orderId, plain: plain.amount });
    // 金额不符属于不可恢复错误，回 FAIL 只会让微信一直重试；这里回 SUCCESS 并告警，
    // 由对账流程人工处理（钱已在商户号，不能丢单）。
    if (result.reason === 'AMOUNT_MISMATCH') {
      console.error(`[wxpay/notify][ALERT] 金额不符 订单#${orderId} 应付${result.expectFen}分 实付${result.paidFen}分`);
      return ack(res, true, 'logged');
    }
    return ack(res, false, result.reason);
  }

  console.log(`[wxpay/notify] 订单#${orderId} 已确认支付${result.already ? '（幂等重复通知）' : ''}`);
  return ack(res, true);
});

module.exports = { router };
