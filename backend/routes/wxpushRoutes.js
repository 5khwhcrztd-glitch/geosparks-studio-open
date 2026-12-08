// ============================================================================
// 微信小程序「消息推送」回调：接收内容安全检测结果（wxa_media_check）
//
// 配置路径：小程序后台 → 开发 → 开发管理 → 消息推送
//   URL:      https://api.<域名>/api/wx/push
//   Token:    与 WX_PUSH_TOKEN 一致
//   数据格式: 建议选「明文模式 / JSON」；安全模式（AES 加密）需要另配
//             EncodingAESKey，本文件只处理明文，收到加密体会明确告警而不是假装成功。
//
// 安全：签名校验 = sha1(sort(token, timestamp, nonce))，与微信约定一致。
// 这个路由不需要用户登录（调用方是微信），安全性全靠签名。
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const contentSecurity = require('../lib/contentSecurity');

const router = express.Router();

function signOk(query) {
  const token = process.env.WX_PUSH_TOKEN;
  if (!token) return { ok: false, reason: '未配置 WX_PUSH_TOKEN' };
  const { signature, timestamp, nonce } = query || {};
  if (!signature || !timestamp || !nonce) return { ok: false, reason: '缺少签名参数' };
  const expect = crypto.createHash('sha1')
    .update([String(token), String(timestamp), String(nonce)].sort().join(''))
    .digest('hex');
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expect);
  return { ok: a.length === b.length && crypto.timingSafeEqual(a, b), reason: '签名不匹配' };
}

// 微信后台配置 URL 时会先发 GET 验证
router.get('/wx/push', (req, res) => {
  const r = signOk(req.query);
  if (!r.ok) return res.status(403).send('forbidden');
  res.send(String(req.query.echostr || ''));
});

router.post('/wx/push', (req, res) => {
  const r = signOk(req.query);
  if (!r.ok) {
    console.warn('[wx/push] 拒绝：', r.reason);
    return res.status(403).send('forbidden');
  }
  const body = req.body || {};
  if (body.Encrypt) {
    // 安全模式：需要 EncodingAESKey 解密，未实现前明确告警（不能当成处理成功）
    console.warn('[wx/push] 收到加密消息，请将消息推送改为明文模式或接入 EncodingAESKey 解密');
    return res.send('success');
  }

  // 内容安全异步检测结果
  if (body.Event === 'wxa_media_check' || body.event === 'wxa_media_check') {
    const traceId = body.trace_id || body.TraceId;
    const result = body.result || body.Result || {};
    const suggest = result.suggest || result.Suggest || 'error';
    const n = traceId ? contentSecurity.applyModerationResult(traceId, suggest, result) : 0;
    if (!n) console.warn('[wx/push] 未知 trace_id，无法回写审核状态：', traceId);
    else console.log(`[wx/push] trace=${traceId} → ${suggest}`);
  }
  // 微信要求 5 秒内回 success，否则重试
  res.send('success');
});

module.exports = router;
