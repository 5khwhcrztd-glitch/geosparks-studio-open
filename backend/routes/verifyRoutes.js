// ============================================================================
// 公开验真服务 —— 家长把 PDF 上传综评平台，老师扫码即可核验存证链
//
// 隐私边界：本页面只展示 存证编号/课题编号/节点类型/时间/哈希，
//           不展示学生姓名、照片、视频等任何个人内容。
// 路径：GET /api/verify/EVID-XXXX-XXXX  → JSON（供程序调用）
//       GET /verify/EVID-XXXX-XXXX      → HTML 验真页（二维码指向这里）
// 二维码里的域名由 PUBLIC_BASE_URL 决定；生产部署时在 .env 配置公网域名。
// ============================================================================
const express = require('express');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const { verifyChain } = require('../lib/evidenceChain');

const router = express.Router();

// 验真专用限流：全局 /api 限流是 300 次/15 分钟，对公开、无需登录的验真口太宽，
// 容易被拿来批量枚举 EVID 编号。这里单独收紧到 30 次/15 分钟/IP。
// 不引入验证码：老师扫 PDF 二维码是当场核验，加验证码会毁掉产品体验，
// 靠「限流 + 只回脱敏指纹 + 不返回个人信息」已能挡住批量爬取。
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: '验真请求过于频繁，请稍后再试', code: 'VERIFY_RATE_LIMIT' }
});

const KIND_LABELS = {
  RECORD: '过程记录',
  LOG: '过程留痕',
  SUBMIT: '最终提交',
  AI_PASS: 'AI 预审通过',
  ENDORSE: '专家背书',
  PAY: '家长付费确认',
  PDF: '材料导出',
  ACTIVATE: '造物盒激活',
  INCUBATE: '孵化院入选',
  VERIFY: '外部核验回执',
  RECONCILE: '历史数据对齐'
};

function parseBadge(raw) {
  const m = String(raw || '').toUpperCase().match(/^EVID-([0-9A-F]{4})-([0-9A-F]{4})$/);
  return m ? `${m[1]}${m[2]}` : null;
}

// 由存证编号反查链：前 8 位哈希匹配且确为该课题链头且整链校验通过
function lookupChain(prefix) {
  const rows = db.prepare(
    "SELECT user_id, task_id, hash FROM evidence_chain WHERE UPPER(substr(hash, 1, 8)) = ? ORDER BY id DESC"
  ).all(prefix);
  for (const head of rows) {
    const last = db.prepare(
      'SELECT id, hash FROM evidence_chain WHERE user_id = ? AND task_id = ? ORDER BY id DESC LIMIT 1'
    ).get(head.user_id, head.task_id);
    if (!last || last.hash !== head.hash) continue; // 不是链头，跳过
    const v = verifyChain(head.user_id, head.task_id);
    if (!v.valid) continue; // 已被篡改的链不展示明细
    const nodes = db.prepare(
      'SELECT kind, payload_hash, created_at FROM evidence_chain WHERE user_id = ? AND task_id = ? ORDER BY id ASC'
    ).all(head.user_id, head.task_id);
    return { user_id: head.user_id, task_id: head.task_id, count: v.count, nodes };
  }
  return null;
}

router.get('/api/verify/:badge', verifyLimiter, (req, res) => {
  const prefix = parseBadge(req.params.badge);
  if (!prefix) return res.status(400).json({ error: '存证编号格式应为 EVID-XXXX-XXXX' });
  const found = lookupChain(prefix);
  if (!found) return res.status(404).json({ valid: false, error: '未找到对应的存证链，或该链校验未通过' });
  // 精简模式 ?detail=0：只回 badge + 是否有效 + 节点数，供第三方批量/低信任调用。
  // 默认仍返回已脱敏的节点明细（节点类型/时间/截断指纹），这是验真页的卖点，
  // 且不含姓名、影像等个人信息，hash 也只给前 16 位。
  const payload = {
    valid: true,
    badge: req.params.badge.toUpperCase(),
    taskId: found.task_id,
    nodeCount: found.count,
    verifiedAt: new Date().toISOString()
  };
  if (req.query.detail !== '0') {
    payload.nodes = found.nodes.map(n => ({
      kind: n.kind,
      kindLabel: KIND_LABELS[n.kind] || n.kind,
      time: new Date(n.created_at).toISOString(),
      hash: String(n.payload_hash).slice(0, 16)
    }));
  }
  // 信任闭环的回流点：外部采信方核对过的次数与结论（只回类型/时间，不回个人信息）
  const receipts = db.prepare(
    'SELECT verifier_type, result, created_at FROM verification_receipts WHERE badge = ? ORDER BY created_at ASC'
  ).all(req.params.badge.toUpperCase());
  payload.verificationCount = receipts.length;
  payload.verifications = receipts.map(r => ({
    type: r.verifier_type, result: r.result, time: new Date(r.created_at).toISOString()
  }));
  res.json(payload);
});

router.get('/verify/:badge', verifyLimiter, (req, res) => {
  const badge = String(req.params.badge || '').toUpperCase();
  const prefix = parseBadge(badge);
  const found = prefix ? lookupChain(prefix) : null;
  const ok = !!found;
  const nodesHtml = ok ? found.nodes.map(n => `
      <tr>
        <td>${KIND_LABELS[n.kind] || n.kind}</td>
        <td>${new Date(n.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC</td>
        <td class="mono">${String(n.payload_hash).slice(0, 16)}…</td>
      </tr>`).join('') : '';
  const receipts = ok ? db.prepare(
    'SELECT verifier_type, result, created_at FROM verification_receipts WHERE badge = ? ORDER BY created_at ASC'
  ).all(badge) : [];
  const receiptHtml = receipts.length ? `
  <div class="card">
    <h1 style="font-size:16px">被采信方核验记录</h1>
    <div class="sub">本件作品已被外部核对 ${receipts.length} 次</div>
    <table>
      <tr><th>核验方类型</th><th>结论</th><th>时间</th></tr>
      ${receipts.map(r => `<tr><td>${({ school: '学校', institution: '机构', parent: '监护人', third_party: '第三方' })[r.verifier_type] || r.verifier_type}</td>
        <td>${r.result === 'confirmed' ? '已确认' : '存疑'}</td>
        <td>${new Date(r.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC</td></tr>`).join('')}
    </table>
  </div>` : '';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // 验真页只展示静态表格，不需要脚本/外链：用最严格的 CSP 兜住注入风险
  // （哈希节点内容来自数据库，虽然已 slice 处理，仍不给任何内联脚本执行机会）
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(`<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>研迹存证验真 ${ok ? badge : ''}</title>
<style>
  body { font-family: -apple-system, 'PingFang SC', sans-serif; margin: 0; background: #f6f7f5; color: #1c1c1a; }
  .wrap { max-width: 640px; margin: 24px auto; padding: 0 16px; }
  .card { background: #fff; border: 0.5px solid #d3d1c7; border-radius: 12px; padding: 24px; margin-bottom: 16px; }
  .banner-ok { background: #eaf3de; border: 0.5px solid #97c459; color: #27500a; padding: 14px 16px; border-radius: 10px; font-weight: 500; }
  .banner-bad { background: #fcebeb; border: 0.5px solid #f09595; color: #791f1f; padding: 14px 16px; border-radius: 10px; font-weight: 500; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .sub { color: #5f5e5a; font-size: 13px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 6px; border-bottom: 0.5px solid #eceae2; }
  th { color: #5f5e5a; font-weight: 400; }
  .mono { font-family: 'SF Mono', Menlo, monospace; font-size: 12px; color: #444441; }
  .foot { color: #888780; font-size: 12px; line-height: 1.6; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>研迹 · 存证验真</h1>
    <div class="sub">GeoSparks Studio 哈希存证链 · ${ok ? `存证编号 ${badge}` : '编号 ' + badge}</div>
    ${ok
      ? `<div class="banner-ok">✓ 整链校验通过：${found.count} 个存证节点完整，未被篡改</div>`
      : `<div class="banner-bad">✗ 验真未通过：未找到有效存证链，或该链校验失败（可能已被篡改）</div>`}
  </div>
  ${ok ? `
  <div class="card">
    <table>
      <tr><th>节点</th><th>时间</th><th>内容指纹</th></tr>
      ${nodesHtml}
    </table>
  </div>` : ''}
  ${receiptHtml}
  <div class="card">
    <div class="foot">
      本页由研迹存证系统实时生成：展示的指纹（哈希）与链式记录由系统自动计算，任何一条过程记录被篡改、删除或调序，本页将显示"验真未通过"。<br>
      隐私说明：验真页仅展示节点类型、时间与指纹，不包含学生姓名、影像等个人信息。
    </div>
  </div>
</div>
</body>
</html>`);
});

module.exports = router;
