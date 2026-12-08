// ============================================================================
// 微信扫码登录 · 预览 / 演示通道
//
// 为什么需要它：真机小程序里 Taro.login() 直接拿 code 换 openid，本来不需要扫码；
// 但开发者工具游客模式 / 本机预览包没有 WX_APPID+WX_SECRET，wx-login 恒失败，
// 点「微信一键登录」就弹窗一闪而过 —— 用户看到的正是「点了没反应直接返回」。
// 这条通道把断点接成完整闭环：
//   小程序 → 创建会话 → 显示二维码 → 手机扫码打开确认页 → 点确认
//   → 小程序轮询拿到一次性会话令牌 → 写入本地 → 进入「我的账户」。
//
// 边界：与 dev-login 同一道闸门（NODE_ENV !== production 且 ALLOW_DEV_TOOLS=1）。
// 生产部署里整组接口返回 404，正式小程序仍走真实 wx-login，不会留下可自助
// 注册任意角色的后门。会话只在内存中存 5 分钟，令牌只发放一次。
// ============================================================================
const crypto = require('crypto');
const os = require('os');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const { db } = require('../db');
const { signToken } = require('../jwt');

const TTL_MS = 5 * 60 * 1000;
const ROLE_LABEL = { student: '学生 / 家长', expert: '科学家 / 海归博士', admin: '企业' };
const sessions = new Map();

function devToolsEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_TOOLS === '1';
}

function gate(req, res, next) {
  if (!devToolsEnabled()) return res.status(404).json({ error: '接口不存在' });
  next();
}

// 轮询比普通接口频繁得多，不能挂在全局 /api 300 次 / 15 分钟限流下；
// 这些路由在 server.js 里注册于全局限流之前，各自单独收紧。
const pollLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: '请求过于频繁，请稍后再试' }
});
const writeLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: '操作过于频繁，请稍后再试' }
});

function lanIPv4() {
  const list = Object.values(os.networkInterfaces()).flat()
    .filter(x => x && x.family === 'IPv4' && !x.internal)
    .map(x => x.address)
    .filter(a => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a));
  return list[0] || '';
}

// 二维码里的地址必须能被手机访问：127.0.0.1 在手机上指向手机自己，
// 因此优先取局域网地址；生产若配了 PUBLIC_BASE_URL 则直接用公网域名。
function publicOrigin() {
  const configured = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  const port = parseInt(process.env.PORT, 10) || 10087;
  return `http://${lanIPv4() || '127.0.0.1'}:${port}`;
}

function findSession(raw) {
  const sid = String(raw || '');
  const s = sessions.get(sid);
  if (!s) return null;
  if (Date.now() > s.expiresAt) { sessions.delete(sid); return null; }
  return { sid, s };
}

function cleanClientKey(raw) {
  const k = String(raw || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return k.length >= 8 ? k : '';
}

function createSession(req, res) {
  const asked = String(req.body?.role || 'student');
  const role = ['student', 'expert', 'admin'].includes(asked) ? asked : 'student';
  const sid = crypto.randomBytes(16).toString('hex');
  const origin = publicOrigin();
  const scanUrl = `${origin}/scan-login?sid=${sid}`;
  const qrImage = `${origin}/api/qr-login/qr/${sid}`;
  sessions.set(sid, {
    role, status: 'pending', expiresAt: Date.now() + TTL_MS,
    scanUrl, qrImage, token: null, user: null
  });
  return res.json({
    sid, role, scanUrl, qrImage,
    expiresIn: Math.floor(TTL_MS / 1000)
  });
}

async function qrImage(req, res) {
  // 小程序 image / previewImage 对带图片扩展名的地址更友好，
  // 因此允许 /qr/:sid 与 /qr/:sid.png 两种写法。
  const sid = String(req.params.sid || '').replace(/\.png$/, '');
  const hit = findSession(sid);
  if (!hit) return res.status(404).type('text/plain').send('二维码已失效');
  try {
    const buf = await QRCode.toBuffer(hit.s.scanUrl, {
      type: 'png', width: 480, margin: 2, errorCorrectionLevel: 'M',
      color: { dark: '#0b1220', light: '#ffffff' }
    });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'no-store');
    return res.send(buf);
  } catch (e) {
    return res.status(500).type('text/plain').send('二维码生成失败');
  }
}

function status(req, res) {
  const hit = findSession(req.query.sid);
  if (!hit) return res.json({ status: 'expired' });
  const { sid, s } = hit;
  if (s.status === 'confirmed') {
    // 令牌是一次性的：第一次轮询取走后立刻销毁会话，不给第二次机会
    sessions.delete(sid);
    return res.json({ status: 'confirmed', token: s.token, user: s.user });
  }
  return res.json({
    status: s.status,
    expiresIn: Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 1000))
  });
}

function scan(req, res) {
  const hit = findSession(req.body?.sid);
  if (!hit) return res.status(410).json({ error: '二维码已失效' });
  if (hit.s.status === 'pending') hit.s.status = 'scanned';
  return res.json({ status: hit.s.status });
}

function confirm(req, res) {
  const hit = findSession(req.body?.sid);
  if (!hit) return res.status(410).json({ error: '二维码已失效' });
  if (hit.s.status === 'confirmed') return res.json({ status: 'confirmed' });
  const clientKey = cleanClientKey(req.body?.clientKey);
  if (!clientKey) return res.status(400).json({ error: '缺少设备标识' });

  // 同一台手机反复扫码落到同一个账号；已存在的账号一律沿用服务端真实角色，
  // 不因为这次选了别的身份卡就把科学家 / 企业号改写掉。
  const openid = `qr:${clientKey}`;
  let user = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
  if (!user) {
    const r = db.prepare(
      'INSERT INTO users (openid, nickname, role, created_at) VALUES (?, ?, ?, ?)'
    ).run(openid, '微信用户', hit.s.role, Date.now());
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }
  const token = signToken({ uid: user.id, role: user.role });
  hit.s.status = 'confirmed';
  hit.s.token = token;
  hit.s.user = {
    id: user.id, nickname: user.nickname, role: user.role,
    guardianConsent: !!user.guardian_consent
  };
  return res.json({ status: 'confirmed', role: user.role });
}

function cancel(req, res) {
  const hit = findSession(req.body?.sid);
  if (hit) { hit.s.status = 'expired'; hit.s.expiresAt = Date.now() + 30 * 1000; }
  return res.json({ status: 'expired' });
}

// 手机扫码后打开的确认页。与小程序同一套深空 HUD 语言，界面上只有名称、
// 身份、状态与按钮，不出现任何实现说明。
function page(req, res) {
  const hit = findSession(req.query.sid);
  const sid = hit ? hit.sid : '';
  const roleLabel = hit ? (ROLE_LABEL[hit.s.role] || '学生 / 家长') : '';
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>研迹 · 微信扫码登录</title>
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#04060d;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
body{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:28px;position:relative;overflow:hidden}
body::before{content:"";position:fixed;inset:0;background-image:linear-gradient(rgba(34,211,238,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(34,211,238,.035) 1px,transparent 1px);background-size:44px 44px;pointer-events:none}
body::after{content:"";position:fixed;top:-160px;left:50%;width:720px;height:460px;transform:translateX(-50%);background:radial-gradient(ellipse at center,rgba(34,211,238,.16),rgba(139,92,246,.08) 45%,transparent 70%);pointer-events:none}
.card{position:relative;z-index:1;width:100%;max-width:420px;padding:34px 28px 30px;background:#0a0f1c;border:1px solid rgba(34,211,238,.38);clip-path:polygon(0 0,calc(100% - 22px) 0,100% 22px,100% 100%,22px 100%,0 calc(100% - 22px));box-shadow:0 0 60px rgba(34,211,238,.12)}
.rule{width:56px;height:5px;border-radius:3px;background:linear-gradient(90deg,#22d3ee,transparent);margin-bottom:22px}
.brand{font-size:13px;letter-spacing:4px;color:#22d3ee;font-family:Menlo,Consolas,monospace}
h1{margin:12px 0 6px;font-size:26px;font-weight:800;color:#f8fafc;letter-spacing:1px}
.role{font-size:17px;font-weight:700;color:#67e8f9;margin:18px 0 26px;padding:14px 16px;background:rgba(34,211,238,.08);border:1px solid rgba(34,211,238,.28);border-radius:10px}
.state{font-size:15px;color:#94a3b8;margin-bottom:22px;min-height:22px}
button{display:block;width:100%;height:52px;line-height:52px;font-size:16px;font-weight:800;border-radius:10px;cursor:pointer}
.ok{border:0;color:#04060d;background:linear-gradient(135deg,#22d3ee,#0ea5e9);box-shadow:0 0 28px rgba(34,211,238,.3)}
.ok:disabled{opacity:.5}
.no{margin-top:14px;border:1px solid #23324a;background:transparent;color:#64748b}
</style></head><body><main class="card">
<div class="rule"></div><div class="brand">研迹</div>
<h1>微信扫码登录</h1>
<div class="role">${roleLabel}</div>
<div class="state" id="state">${hit ? '等待确认' : '二维码已失效'}</div>
<button class="ok" id="ok"${hit ? '' : ' disabled'}>确认登录</button>
<button class="no" id="no">取消</button>
</main>
<script>
var sid = ${JSON.stringify(sid)};
var state = document.getElementById('state');
var ok = document.getElementById('ok');
var no = document.getElementById('no');
var device = localStorage.getItem('yj_qr_device');
if (!device) { device = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('d' + Date.now() + Math.random().toString(36).slice(2)); localStorage.setItem('yj_qr_device', device); }
function post(action) {
  return fetch('/api/qr-login/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sid: sid, clientKey: device })
  }).then(function (r) { return r.json().catch(function () { return {}; }); });
}
if (sid) {
  post('scan').then(function (r) { if (r.error) { state.textContent = '二维码已失效'; ok.disabled = true; } });
}
ok.onclick = function () {
  ok.disabled = true;
  post('confirm').then(function (r) {
    if (r.status === 'confirmed') { state.textContent = '已确认，请返回小程序'; ok.textContent = '已确认'; }
    else { state.textContent = '二维码已失效'; ok.textContent = '已失效'; }
  }).catch(function () { state.textContent = '连接失败'; ok.disabled = false; });
};
no.onclick = function () {
  post('cancel').then(function () { state.textContent = '已取消'; ok.disabled = true; });
};
</script></body></html>`;
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  return res.send(html);
}

// 过期会话定时清理，避免长跑的预览后端内存里堆积
const cleaner = setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) if (now > s.expiresAt) sessions.delete(sid);
}, 60 * 1000);
if (typeof cleaner.unref === 'function') cleaner.unref();

module.exports = {
  gate, pollLimiter, writeLimiter,
  createSession, qrImage, status, scan, confirm, cancel, page
};
