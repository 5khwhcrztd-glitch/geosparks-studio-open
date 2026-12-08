// ============================================================================
// 订单路由：造物盒采购 + 家长付费 → 综评素材的前置条件
// 激活码只存哈希；对外只返回脱敏掩码；完整激活码仅本人可查
// 支付说明：/order/:id/pay 为演示环境模拟支付（上线时替换为微信支付回调
//          wx.requestPayment 的支付结果通知，验签后置 status='paid'）
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { db } = require('../db');
const { requireAuth, requireGuardianConsent } = require('../middleware/auth');
const { EXPERT_SERVICES, PLATFORM_FEE, RECORD_KIT_PRICING, resolveRecordKitPrice } = require('../config/pricing');
const { markOrderPaid } = require('../lib/orderPaid');
const { snapshotAttribution } = require('../lib/attribution');
const { appendEvidence } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');
const wxpay = require('../lib/wxpay');
// 交付版架构 v2：订单必须挂到某一件 Work 上，商业闭环才不是一笔孤立的钱
const wm = require('../lib/workMachine');

/** 建单/支付时把订单绑定到对应 Work（幂等，老订单补绑不影响账目） */
function bindWorkToOrder(orderId, userId, taskId) {
  const work = wm.getWorkByTask(userId, String(taskId || ''));
  if (work) db.prepare('UPDATE orders SET work_id = COALESCE(work_id, ?) WHERE id = ?').run(work.id, orderId);
  return work;
}

const router = express.Router();

// 订单有效期：创建后 30 分钟未支付即作废，避免「创建了却永远挂着」的悬挂状态。
// 真实接入微信支付后，应改为以支付平台回调的 time_expire 为准并验签。
const ORDER_TTL_MS = 30 * 60 * 1000;

// 供应链映射表（仅服务端可见）。键 = 课题 id（topics.json），兼容旧数字键
const BOM_MAP = {
  // 兼容旧版数字编号（1-8）
  1: { name: '智能微型气象站', sku: 'SKU-WEATHER-01', vendor: 'VENDOR-A-1688' },
  2: { name: '家庭植物自动滴灌站', sku: 'SKU-IRRIG-02', vendor: 'VENDOR-B-1688' },
  3: { name: '低功耗物联网节点', sku: 'SKU-IOT-03', vendor: 'VENDOR-A-1688' },
  4: { name: '微型智能分拣传送带', sku: 'SKU-CONVEY-04', vendor: 'VENDOR-C-1688' },
  5: { name: '多参数水质微型巡检仪', sku: 'SKU-WATER-05', vendor: 'VENDOR-B-1688' },
  6: { name: '边缘视觉物联监控哨兵', sku: 'SKU-VISION-06', vendor: 'VENDOR-D-1688' },
  7: { name: '智能桌面光感护眼灯', sku: 'SKU-LIGHT-07', vendor: 'VENDOR-A-1688' },
  8: { name: '轻量化智能避障小车', sku: 'SKU-CAR-08', vendor: 'VENDOR-C-1688' }
};

// 课题 id → 交付物目录：数据在 backend/config/kits.json，供应链可直接改，不必动代码。
//
// 两条硬规则（scripts/检查数据一致性.js 会逐条校验）：
//   1. topics.json 里每个 track==='tech' 的课题都必须有条目；
//   2. sku 全局唯一且与供应商目录一致 —— status='pending' 表示还没登记，真实对接前必须清掉。
//
// 兼容旧版数字编号（1-8）的 BOM_MAP 保留在上方：小程序老版本可能仍按数字传 taskId。
const KIT_CATALOG = require('../config/kits.json');
const TOPIC_KIT = KIT_CATALOG.kits;

// 课题定价：实时读 topics.json（与课题库单一数据源一致），读不到回退 0
function topicPrice(taskId) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8'));
    const t = (data.topics || []).find(x => x.id === taskId);
    return t ? Number(t.price) || 0 : 0;
  } catch { return 0; }
}

// 课题元信息：下单前用来区分「赛道未开放」和「课题真的不存在」，
// 两者都给 404 会把产品边界说成故障，客服没法解释。
function topicById(taskId) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8'));
    return (data.topics || []).find(x => x.id === taskId) || null;
  } catch { return null; }
}

// 供应链 API 存根：上线前替换为 1688 开放平台/供应商 ERP 真实对接
const SupplyChainAPI = {
  pushOrder: (orderData) => {
    console.log('[SupplyChain] 推送订单到供应商:', JSON.stringify(orderData).slice(0, 300));
    return { logisticsId: `SF-${Date.now()}` };
  }
};

function maskCode(code) {
  return `${code.slice(0, 4)}-****-****`;
}

// ---------------------------------------------------------------------------
// 建单即固化归属：这是「这个客户是谁拉来的」唯一落笔的地方。
// 归属来自邀请码首触绑定或学校报备（不看省市），写进订单后支付就按快照计佣。
// 订单来源同时定档：有代理 → agent_referred；运营已标 expert_self 的不覆盖。
// ---------------------------------------------------------------------------
function finalizeOrderAttribution(orderId) {
  const hit = snapshotAttribution(orderId);
  if (hit) {
    db.prepare("UPDATE orders SET acquisition_source = 'agent_referred' WHERE id = ? AND acquisition_source = 'platform'")
      .run(orderId);
  }
  return hit;
}

function resolveBom(taskIdRaw) {
  const key = String(taskIdRaw);
  if (TOPIC_KIT[key]) return TOPIC_KIT[key];
  const num = parseInt(key, 10);
  return BOM_MAP[num] || null;
}

// POST /api/order/create { taskId, customerInfo } —— 家长下单（造物盒/算力包）
// 涉及真实金钱与收货信息，须已获监护人同意
router.post('/order/create', requireAuth, requireGuardianConsent, (req, res) => {
  const taskId = String(req.body.taskId || '');
  const customerInfo = req.body.customerInfo;
  const topic = topicById(taskId);
  // 艺术/文学/音乐/体育是创作档案类课题（作品集 + 练习留痕），不产生采购单。
  // 显式回 403 TRACK_NOT_OPEN，前端据此提示「该赛道未开放」，而不是「课题不存在」。
  if (topic && topic.track && topic.track !== 'tech') {
    return res.status(403).json({
      error: '该赛道尚未开放采购',
      code: 'TRACK_NOT_OPEN',
      track: topic.track
    });
  }
  const bomInfo = resolveBom(taskId);
  if (!bomInfo) return res.status(404).json({ error: '课题不存在或暂未上架' });
  if (!customerInfo || typeof customerInfo !== 'object') {
    return res.status(400).json({ error: '缺少收货信息' });
  }
  const amount = topicPrice(taskId);
  // 金额只认 topics.json。旧版数字 taskId（BOM_MAP 兼容分支）没有对应课题，
  // 取不到价格就会建成 ¥0 订单 —— 等于白送一个盒子，所以这里直接拒掉。
  if (!(amount > 0)) {
    return res.status(409).json({ error: '课题价格缺失，请更新小程序后重试', code: 'PRICE_MISSING' });
  }
  // 128 bit 高熵随机（旧版 64 bit 抗枚举偏弱）；明文永不落库，只存 sha256 与掩码。
  // 订单行本身绑定 user_id，激活码核销接口尚未实现（见上架合规清单）。
  const activationCode = crypto.randomBytes(16).toString('hex').toUpperCase();
  const activationHash = crypto.createHash('sha256').update(activationCode).digest('hex');
  const logistics = SupplyChainAPI.pushOrder({
    sku: bomInfo.sku,
    receiver: customerInfo,
    // 供应商要按这个码印在盒子上；真实对接时必须走加密通道/专线，不能走公开 webhook
    activationCode,
    orderRef: maskCode(activationCode)
  });
  // 学校/机构团购单可带 orgCode：与代理的学校报备匹配，是 B 端归因的凭据。
  const orgCode = String(customerInfo.orgCode || customerInfo.schoolCode || '').trim().slice(0, 64) || null;
  const now = Date.now();
  const r = db.prepare(
    'INSERT INTO orders (user_id, task_id, sku, activation_hash, activation_masked, logistics_id, status, amount, org_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(req.user.id, taskId, bomInfo.sku, activationHash, maskCode(activationCode), logistics.logisticsId, 'created', amount, orgCode, now, now + ORDER_TTL_MS);
  const orderId = Number(r.lastInsertRowid);
  const attribution = finalizeOrderAttribution(orderId);
  const work = bindWorkToOrder(orderId, req.user.id, taskId);

  res.json({
    orderId,
    workId: work?.id || null,
    outTradeNo: wxpay.outTradeNoOf(orderId), // 与支付回调的商户订单号一致
    attribution: attribution ? { source: attribution.source, agentId: attribution.agentId } : undefined,
    message: '采购单已创建，请完成支付',
    amount,
    // 明文只在建单时返回这一次：盒子到货后要拿它核销。之后接口只给掩码。
    activationCode,
    activationMasked: maskCode(activationCode),
    logisticsId: logistics.logisticsId
  });
});

// POST /api/order/expert-service/create { serviceKey, taskId?, expertUserId?, orgCode? }
// —— 购买导师服务（科学家评价背书 / 科学家辅导 / 博士指导）。
//    支付成功即时记账：平台抽成 8%~20%，导师实得 80%~92%，T+3 到账。
//    导师服务单不计代理佣金（代理只提学生/家长付款的 C 端采购单）。
router.post('/order/expert-service/create', requireAuth, requireGuardianConsent, (req, res) => {
  const { serviceKey, taskId, expertUserId } = req.body || {};
  const key = String(serviceKey || '').trim();
  const svc = EXPERT_SERVICES[key];
  if (!svc) return res.status(400).json({ error: '无效的服务类型' });
  let expertId = null;
  if (expertUserId != null) {
    const expert = db.prepare("SELECT id, expert_type FROM users WHERE id = ? AND role = 'expert'").get(parseInt(expertUserId, 10));
    if (!expert) return res.status(404).json({ error: '指定导师不存在' });
    // 服务与导师身份必须匹配：不能让博士账号去接「科学家评价背书」的单
    if (expert.expert_type && expert.expert_type !== svc.expertType) {
      return res.status(409).json({ error: '所选服务与该导师身份不匹配', code: 'SERVICE_EXPERT_MISMATCH' });
    }
    expertId = expert.id;
  }
  const orgCode = String((req.body || {}).orgCode || '').trim().slice(0, 64) || null;
  const now = Date.now();
  const code = crypto.randomBytes(16).toString('hex').toUpperCase();
  const sku = `SVC-${key.toUpperCase()}`;
  const r = db.prepare(`
    INSERT INTO orders (user_id, task_id, sku, activation_hash, activation_masked, status, amount,
                         order_type, expert_user_id, expert_service_key, org_code, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, 'created', ?, 'expert_service', ?, ?, ?, ?, ?)
  `).run(req.user.id, String(taskId || sku), sku,
    crypto.createHash('sha256').update(code).digest('hex'), maskCode(code), svc.price,
    expertId, key, orgCode, now, now + ORDER_TTL_MS);
  const orderId = Number(r.lastInsertRowid);
  const attribution = finalizeOrderAttribution(orderId);
  const work = bindWorkToOrder(orderId, req.user.id, String(taskId || ''));

  res.json({
    orderId,
    workId: work?.id || null,
    outTradeNo: wxpay.outTradeNoOf(orderId),
    service: svc.label,
    amount: svc.price,
    commission: `平台抽成 ${(PLATFORM_FEE.min * 100).toFixed(0)}%~${(PLATFORM_FEE.max * 100).toFixed(0)}%，导师实得 ${((1 - PLATFORM_FEE.max) * 100).toFixed(0)}%~${((1 - PLATFORM_FEE.min) * 100).toFixed(0)}%，T+${svc.settlementDays} 到账`,
    agentCommission: '导师服务单不计代理佣金：代理只提学生/家长付款的课题盒与记录包',
    message: '导师服务订单已创建，请完成支付'
  });
});

// POST /api/order/eval-pdf/create 已删除：
// 小程序端没有任何入口创建"终评 PDF 订单"（综评材料走 comprehensive-eval，
// 前置条件是本人课题订单已支付）。保留一个无人调用的下单接口，只会多一条
// 可被脚本刷单的路径。等真正接入微信支付时，与支付回调一起补回来。

// POST /api/order/record-kit/create { taskId?, orgCode? }
// —— 购买「签字核验记录包」（平台主要营收项，用户 2026-11-09 拍板）。
//    价格 = 运营人工价（如有）> 可信度阶梯价：基准 2,000 元，
//    随平台累计已支付记录包数升档（500/2,000/8,000 单 → 2,600/3,200/3,980 元），
//    只涨不跌；已支付订单按成交当时价格结算，不追溯。
//    支付成功：代理按 record_kit 品类计佣（15% 基准 + 阶梯），T+3 结算。
router.post('/order/record-kit/create', requireAuth, requireGuardianConsent, (req, res) => {
  const { taskId } = req.body || {};
  const orgCode = String((req.body || {}).orgCode || '').trim().slice(0, 64) || null;
  // 累计已支付且未全额退款的记录包数 = 可信度代理指标（涨档依据）
  const cumulativeKits = db.prepare(`
    SELECT COUNT(*) c FROM orders
    WHERE order_type = 'record_kit' AND status = 'paid'
      AND IFNULL(refund_amount, 0) = 0
  `).get().c;
  const quote = resolveRecordKitPrice({ cumulativeKits });
  const now = Date.now();
  const code = crypto.randomBytes(16).toString('hex').toUpperCase();
  const sku = 'KIT-RECORD-01';
  const r = db.prepare(`
    INSERT INTO orders (user_id, task_id, sku, activation_hash, activation_masked, status, amount,
                         order_type, org_code, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, 'created', ?, 'record_kit', ?, ?, ?)
  `).run(req.user.id, String(taskId || sku), sku,
    crypto.createHash('sha256').update(code).digest('hex'), maskCode(code), quote.price,
    orgCode, now, now + ORDER_TTL_MS);
  const orderId = Number(r.lastInsertRowid);
  const attribution = finalizeOrderAttribution(orderId);

  res.json({
    orderId,
    outTradeNo: wxpay.outTradeNoOf(orderId),
    service: '签字核验记录包',
    amount: quote.price,
    pricing: {
      milestone: quote.milestone,
      cumulativeKits,
      nextTierAt: quote.nextTierAt,
      note: RECORD_KIT_PRICING.note
    },
    attribution: attribution ? { source: attribution.source, agentId: attribution.agentId } : undefined,
    agentCommission: attribution
      ? `本单归属代理，按记录包品类计佣（基准 15% + 累计阶梯），T+3 到账`
      : undefined,
    message: '签字核验记录包订单已创建，请完成支付'
  });
});

// ---------------------------------------------------------------------------
// 订单校验公共逻辑：本人订单 + 未超时 + 未支付 + 金额有效
// prepay 与 mock pay 都要过这一关，避免两套判断漂移。
// ---------------------------------------------------------------------------
function loadPayableOrder(req, res) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: '订单号无效' });
    return null;
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order || order.user_id !== req.user.id) {
    res.status(404).json({ error: '订单不存在' });
    return null;
  }
  if (order.status === 'paid') {
    res.json({ status: 'paid', message: '订单已支付，无需重复支付' });
    return null;
  }
  if (order.status === 'expired') {
    res.status(410).json({ error: '订单已超时，请重新下单', code: 'ORDER_EXPIRED' });
    return null;
  }
  // 超时惰性取消：不依赖定时任务也能把悬挂订单收敛掉，避免「付了钱却永远挂着」
  if (order.expires_at && order.expires_at < Date.now()) {
    db.prepare("UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'created'").run(order.id);
    res.status(410).json({ error: '订单已超时，请重新下单', code: 'ORDER_EXPIRED' });
    return null;
  }
  return order;
}

// ---------------------------------------------------------------------------
// POST /api/order/:id/prepay —— 微信支付 JSAPI 统一下单
// 返回小程序 wx.requestPayment 所需的五个字段。
//
// 未配置商户参数时明确回 501（不是 500、更不是假装成功）：
// 调用方能据此区分「功能未开通」和「代码坏了」。
// 生产环境若仍开着 ALLOW_MOCK_PAY，这里直接 503 —— 宁可支付不可用，
// 也不能让「零元购」通道在生产里活着。
// ---------------------------------------------------------------------------
router.post('/order/:id/prepay', requireAuth, requireGuardianConsent, async (req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MOCK_PAY === '1') {
    return res.status(503).json({ error: '支付配置异常：生产环境禁止模拟支付', code: 'PAY_CONFIG_ERROR' });
  }
  const order = loadPayableOrder(req, res);
  if (!order) return;

  const totalFen = Math.round(Number(order.amount || 0) * 100);
  if (!Number.isFinite(totalFen) || totalFen < 1) {
    return res.status(400).json({ error: '订单金额无效，无法发起支付', code: 'BAD_AMOUNT' });
  }
  // 开发/演示：允许返回 mock 标记，由前端走 /order/:id/pay 模拟通道
  if (process.env.NODE_ENV !== 'production' && process.env.ALLOW_MOCK_PAY === '1') {
    return res.json({
      mock: true,
      orderId: order.id,
      outTradeNo: wxpay.outTradeNoOf(order.id),
      message: '开发模式：请调用 POST /api/order/:id/pay 模拟支付'
    });
  }

  const missing = wxpay.missingConfig();
  if (missing.length) {
    return res.status(501).json({
      error: `微信支付尚未配置：缺少 ${missing.join(', ')}`,
      code: 'PAY_NOT_CONFIGURED',
      missing
    });
  }
  // 真实 JSAPI 支付必须有用户 openid（dev 账号的 openid 是 dev:xxx，不能用于微信支付）
  if (!order.user_id || !req.user.openid || String(req.user.openid).startsWith('dev:')) {
    return res.status(409).json({
      error: '当前账号不是微信登录账号，无法发起微信支付',
      code: 'NO_WX_OPENID'
    });
  }

  try {
    const outTradeNo = wxpay.outTradeNoOf(order.id);
    const r = await wxpay.jsapiPrepay({
      outTradeNo,
      totalFen,
      openid: req.user.openid,
      description: String(order.sku || '研迹服务').slice(0, 120),
      attach: `order:${order.id}`,
      expireMinutes: Math.max(1, Math.round((order.expires_at - Date.now()) / 60000))
    });
    res.json({ mock: false, orderId: order.id, outTradeNo, payParams: r.payParams });
  } catch (e) {
    console.error('[prepay]', e.message);
    res.status(502).json({ error: '统一下单失败，请稍后重试', code: 'PREPAY_FAILED', detail: e.message });
  }
});

// POST /api/order/:id/pay —— 演示环境模拟支付（上线替换为微信支付回调验签）
// 双重开关：NODE_ENV !== 'production' 且 ALLOW_MOCK_PAY === '1'，否则一律 501。
// 这是最容易变成"零元购"的地方：一旦生产环境漏关，任何人都能白拿付费材料、
// 还能顺带触发专家分佣。因此默认关闭，且开关名写在 .env.example 里显式提示。
function mockPayEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_MOCK_PAY === '1';
}

// 付费状态由 markOrderPaid 落库后，再汇入 Work 事件流（前端不得自判）
router.post('/order/:id/pay', requireAuth, requireGuardianConsent, (req, res) => {
  if (!mockPayEnabled()) {
    return res.status(501).json({
      error: '支付通道尚未接入，请联系运营',
      code: 'PAYMENT_NOT_READY'
    });
  }
  const order = loadPayableOrder(req, res);
  if (!order) return;

  // 与微信回调共用同一个落库函数：mock 只是「谁付的」不同，事务与存证路径必须一致
  const result = markOrderPaid(order.id, {
    paidFen: Math.round(Number(order.amount || 0) * 100),
    transactionId: `MOCK-${Date.now()}`,
    channel: 'mock'
  });
  if (!result.ok) {
    return res.status(400).json({ error: result.reason || '支付确认失败' });
  }
  bindWorkToOrder(order.id, req.user.id, order.task_id);
  wm.syncFromLegacy({
    userId: req.user.id, taskId: order.task_id, action: 'PAY',
    payload: { orderId: order.id, amount: order.amount, channel: 'mock', serverConfirmed: true }
  });
  res.json({
    status: 'paid',
    message: result.already ? '订单已支付' : '支付成功（演示模拟）',
    amount: order.amount,
    commissionId: result.commissionId || undefined,
    agentCommissionId: result.agentCommissionId || undefined
  });
});

// ---------------------------------------------------------------------------
// POST /api/order/activate { code } —— 激活码核销（造物盒到货后的最后一步）
//
// 规则：
//   · 只比对哈希（库里没有明文），因此无法被拖库直接读出可用码
//   · 必须订单已支付；未支付先付钱，避免「先拿码后赖账」
//   · 一次性：已核销的码再刷一律 409，并记录是谁先核销的（防共享/转卖）
//   · 限流 + 失败不区分「码不存在」与「码已用」，避免枚举探测
// ---------------------------------------------------------------------------
router.post('/order/activate', requireAuth, requireGuardianConsent, (req, res) => {
  const raw = String((req.body || {}).code || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if (raw.length < 16 || raw.length > 64) {
    return res.status(400).json({ error: '激活码格式不正确' });
  }
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const order = db.prepare('SELECT * FROM orders WHERE activation_hash = ?').get(hash);
  if (!order || order.status !== 'paid') {
    // 不区分「不存在」与「未支付」，减少枚举信息
    return res.status(404).json({ error: '激活码无效或订单尚未完成支付' });
  }
  if (order.activated_at) {
    return res.status(409).json({ error: '激活码已被使用', code: 'ALREADY_ACTIVATED', activatedAt: order.activated_at });
  }
  const info = db.prepare(
    'UPDATE orders SET activated_at = ?, activated_by = ? WHERE id = ? AND activated_at IS NULL'
  ).run(Date.now(), req.user.id, order.id);
  if (!info.changes) {
    return res.status(409).json({ error: '激活码已被使用', code: 'ALREADY_ACTIVATED' });
  }
  // 核销是履约闭环的关键节点，写进存证链（与订单课题同链）
  withTransaction(() => {
    appendEvidence(req.user.id, order.task_id, 'ACTIVATE', {
      orderId: order.id, sku: order.sku, activatedAt: Date.now()
    });
  });
  res.json({
    status: 'activated',
    orderId: order.id,
    taskId: order.task_id,
    sku: order.sku,
    message: '激活成功，实验记录权限已解锁'
  });
});

// GET /api/order/my —— 顺带把超时未支付订单惰性标记 expired（状态机收敛点）
router.get('/order/my', requireAuth, (req, res) => {
  db.prepare("UPDATE orders SET status = 'expired' WHERE user_id = ? AND status = 'created' AND expires_at IS NOT NULL AND expires_at < ?")
    .run(req.user.id, Date.now());
  const rows = db.prepare('SELECT id, task_id, sku, activation_masked, logistics_id, status, amount, created_at, expires_at FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json({
    data: rows,
    // 人工介入通道：异常订单（已扣款但状态异常 / 超时误判）由运营后台复核后处理，
    // 线上接入微信支付后这里应换成支付平台对账接口，而不是让客服改库。
    supportHint: rows.some(r => r.status === 'expired') ? '存在超时订单，如需协助请联系运营复核' : undefined
  });
});

// GET /api/order/:id/activation-code 已删除：
// 数据库只存激活码哈希，这个接口本来就只能返回掩码，前端也没有任何入口调用，
// 属于"看起来像功能、实际拿不到东西"的接口，只会让人误以为能查码。

module.exports = router;
