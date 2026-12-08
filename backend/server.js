// ============================================================================
// GeoSparks Studio（研迹）· 后端服务入口（独立可部署）
//
// 启动：  npm run start:backend        （或 node backend/server.js）
// 环境：  cp backend/.env.example backend/.env 并填写
//
// 与旧版（server.js 内嵌 Electron）的区别：
//   1. 课题规则/供应链映射真正在服务端，随包分发的只有前端静态资源
//   2. JWT 会话 + 角色鉴权，前端不持有任何长期密钥
//   3. SQLite 持久化，重启不丢数据
//   4. 修复：review-dossier 无鉴权、收益接口越权、激活码明文、留痕无归属校验
// ============================================================================
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const rateLimit = require('express-rate-limit');
const handler = require('serve-handler');

// --- 极简 .env 加载（无第三方依赖）：只加载 backend/.env，不覆盖已有环境变量 ---
(function loadEnv() {
  const envFile = path.join(__dirname, '.env');
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const val = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
})();

if (process.env.NODE_ENV !== 'production') {
  console.log('[env] 开发模式（dev-login 需 ALLOW_DEV_TOOLS=1 才生效；生产部署务必设置 NODE_ENV=production）');
}

// --- 启动自检：生产环境对「会直接出事」的配置硬失败（不是告警） ---
// 只告警等于把风险留给运维的记性：漏关一个 ALLOW_MOCK_PAY，就是一条零元购通道；
// 漏配 SESSION_SECRET，JWT 直接签不出来（更糟的是有人补了个弱默认值）。
// 紧急降级可用 YANJI_ALLOW_DEGRADED=1 绕过，但会打印刺眼告警，且必须写进运维记录。
if (process.env.NODE_ENV === 'production') {
  const degraded = process.env.YANJI_ALLOW_DEGRADED === '1';
  const fatal = [];
  const leftovers = ['ALLOW_DEV_TOOLS', 'ALLOW_MOCK_PAY'].filter(k => process.env[k] === '1');
  if (leftovers.length) {
    fatal.push(`生产环境禁止开启开发开关：${leftovers.join(', ')}（请从 .env 删除或置 0）`);
  }
  for (const k of ['SESSION_SECRET', 'EXPERT_SECRET']) {
    const v = process.env[k];
    if (!v || String(v).length < 16) {
      fatal.push(`缺少或过短 ${k}（长度需 ≥16，用 crypto.randomBytes(32).toString('hex') 生成）`);
    } else if (/change[-_]?me|your[-_]?secret|example|placeholder/i.test(String(v))) {
      // 模板里的占位串长度也够 16 位，只校验长度会把「照抄 .env.example」放过去
      fatal.push(`${k} 仍是模板占位值，请生成真实随机密钥`);
    }
  }
  if (!process.env.MEDIA_SIGN_SECRET && !process.env.SESSION_SECRET) {
    fatal.push('缺少 MEDIA_SIGN_SECRET（媒体签名 URL 无法签发）');
  }
  if (!process.env.WX_APPID || !process.env.WX_SECRET) {
    fatal.push('未配置 WX_APPID / WX_SECRET（微信登录与内容安全不可用）');
  }
  if (!process.env.PUBLIC_BASE_URL) {
    fatal.push('未配置 PUBLIC_BASE_URL（PDF 验真二维码与媒体签名地址会指向 127.0.0.1）');
  }
  if (fatal.length) {
    for (const msg of fatal) console.error(`[security] ${msg}`);
    if (!degraded) {
      console.error('[security] 生产启动已中止。修好配置后重启；确需降级请显式设置 YANJI_ALLOW_DEGRADED=1。');
      process.exit(1);
    }
    console.warn('[security] YANJI_ALLOW_DEGRADED=1 已生效：带着上述风险继续启动，请立即补齐配置。');
  }
  if (!process.env.WX_MCH_ID) {
    console.warn('[pay] 未配置微信支付商户参数：下单接口会返回 501（PAY_NOT_CONFIGURED），不会假装支付成功。');
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// --- 安全响应头 ---
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// --- 微信扫码登录（预览 / 演示通道）---
// 必须注册在全局 /api 限流之前：轮询是 1.5 秒一次，挂在 300 次 / 15 分钟下
// 会被自己的轮询打满；这里由 qrLoginRoutes 自带的按分钟限流约束。
// 生产环境（未开 ALLOW_DEV_TOOLS）整组接口返回 404，正式包仍走真实 wx-login。
const qr = require('./routes/qrLoginRoutes');
const qrJson = express.json({ limit: '16kb' });
app.post('/api/qr-login/session', qr.gate, qr.writeLimiter, qrJson, qr.createSession);
app.get('/api/qr-login/qr/:sid', qr.gate, qr.pollLimiter, qr.qrImage);
app.get('/api/qr-login/status', qr.gate, qr.pollLimiter, qr.status);
app.post('/api/qr-login/scan', qr.gate, qr.writeLimiter, qrJson, qr.scan);
app.post('/api/qr-login/confirm', qr.gate, qr.writeLimiter, qrJson, qr.confirm);
app.post('/api/qr-login/cancel', qr.gate, qr.writeLimiter, qrJson, qr.cancel);
app.get('/scan-login', qr.gate, qr.page);

// --- 限流：全局 + 登录接口单独收紧；上传 / 下单 / 留痕再各收一档 ---
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
// 写接口单独收紧：上传最贵（100MB/次），下单与留痕是刷单与刷存证的高发点
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: '操作过于频繁，请稍后再试' }
});
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: '上传过于频繁，请稍后再试' }
});
app.use('/api/', apiLimiter);
app.use('/api/auth/', authLimiter);
app.use('/api/upload', uploadLimiter);
app.use(['/api/order', '/api/task/process-log', '/api/task/submit-final', '/api/task/validate-video'], writeLimiter);

// --- 微信支付回调：必须在 express.json 之前挂 raw 解析，否则验签一定失败 ---
app.use('/api/wxpay', express.raw({ type: '*/*', limit: '256kb' }), require('./routes/wxpayRoutes').router);

app.use(express.json({ limit: '1mb' }));

// --- 业务路由 ---
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api', require('./routes/contentRoutes'));
app.use('/api', require('./routes/uploadRoutes'));
app.use('/api', require('./routes/taskRoutes'));
// 交付版架构 v2：五模块统一读写同一个 Work，旧路由动作由 syncFromLegacy 汇入同一条事件流
app.use('/api', require('./routes/workRoutes'));
app.use('/api', require('./routes/expertRoutes'));
app.use('/api', require('./routes/orderRoutes'));
app.use('/api', require('./routes/dossierRoutes'));
app.use('/api', require('./routes/accountRoutes'));
app.use('/api', require('./routes/agentRoutes').router); // 代理独立账户 + 佣金后台（服务端鉴权）
app.use('/api', require('./routes/incubatorRoutes')); // 技术孵化院：人才漏斗出口（荣誉上链）
app.use('/api', require('./routes/wxpushRoutes'));    // 微信消息推送：内容安全检测结果回写
app.use(require('./routes/verifyRoutes')); // 公开验真：/api/verify/:badge JSON + /verify/:badge HTML 验真页

// --- 统一错误处理（不向客户端泄漏堆栈） ---
app.use('/api', (err, req, res, next) => {
  console.error('[api-error]', err.message);
  res.status(500).json({ error: '服务内部错误' });
});

// --- /api 未知路径：必须返回 JSON（否则掉进 H5 兜底返回 HTML，前端解析会炸） ---
app.use('/api', (request, response) => {
  return response.status(404).json({ error: '接口不存在' });
});

// --- 静态资源（H5 构建产物）；生产建议改用 Nginx/CDN 托管 ---
app.use((request, response) => {
  return handler(request, response, { public: path.join(__dirname, '..', 'dist-h5') });
});

// 本地默认只监听回环地址，避免局域网暴露；
// 开发/演示档需要手机扫码打开确认页，因此 .env 里显式设为 0.0.0.0。
// 生产档务必保持 127.0.0.1（由公网网关反代），别把开发后门挂到局域网。
const HOST = process.env.HOST || '127.0.0.1';
const PORT = parseInt(process.env.PORT, 10) || 10087;

http.createServer(app).listen(PORT, HOST, () => {
  console.log(`[backend] 已启动 http://${HOST}:${PORT}  (API 前缀 /api)`);
});

// ---------------------------------------------------------------------------
// T+3 自动结算：支付即记账是「实时」，满 3 天转成可提现是「结算」。
// 不能依赖 admin 记得点按钮——宕机重启后也要立刻补跑一次到期账。
// 幂等：重复执行只会处理仍为 pending 且已到期的行。
// ---------------------------------------------------------------------------
const { settleDueCommissions } = require('./lib/commission');
function runSettlement () {
  try {
    const n = settleDueCommissions();
    if (n) console.log(`[settlement] 自动结算 ${n} 笔到期佣金`);
  } catch (e) {
    console.error('[settlement] 结算失败，下轮重试：', e.message);
  }
}
runSettlement();
const settlementTimer = setInterval(runSettlement, 6 * 60 * 60 * 1000);
if (typeof settlementTimer.unref === 'function') settlementTimer.unref();
