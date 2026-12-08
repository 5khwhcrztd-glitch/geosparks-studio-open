// ============================================================================
// 认证路由：微信登录（code2session）+ 开发环境专用登录
// 会话以 JWT 下发，前端只保存 token，不持有任何长期密钥
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const { db } = require('../db');
const { signToken } = require('../jwt');
const { bindAttribution } = require('../lib/attribution');

const router = express.Router();

function issueSession(user) {
  const token = signToken({ uid: user.id, role: user.role });
  return {
    token,
    user: { id: user.id, nickname: user.nickname, role: user.role, guardianConsent: !!user.guardian_consent }
  };
}

// inviteCode 来自代理专属小程序码的 scene（a=<code>）。绑定不放在这里：
// 已注册但从未有归属的老客户扫码，也应该拿到首触归属（首触 = 第一次带码来），
// 所以统一在登录成功后调 bindAttribution，由它自己判断「已有归属则不覆盖」。
function upsertUser(openid, role, nickname, expertType, opts = {}) {
  const existing = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
  if (existing) {
    // 微信登录绝不改写既有身份：已开通的科学家 / 企业账号不能被降级成学生，
    // 也不能让任何人靠自选身份把自己提成 admin（后台接口是 requireRole('admin')）。
    // 角色变更只走「演示后门」与运营侧，新用户微信自助注册默认仍是学生 / 家长。
    // 登录后的分流一律以 /api/auth/me 返回的实际角色为准。
    if (opts.allowRoleChange && (existing.role !== role || (expertType && existing.expert_type !== expertType))) {
      db.prepare('UPDATE users SET role = ?, expert_type = COALESCE(?, expert_type) WHERE id = ?')
        .run(role, expertType || null, existing.id);
      return db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
    }
    return existing;
  }
  const now = Date.now();
  const r = db.prepare('INSERT INTO users (openid, role, nickname, expert_type, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(openid, role, nickname || null, role === 'expert' ? (expertType || 'phd') : null, now);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
}

// 登录成功后统一处理归属：新用户和老用户走同一条判定，无效码不影响正常登录
function applyInviteCode(user, inviteCode) {
  if (!inviteCode || !user) return null;
  const hit = bindAttribution({ userId: user.id, agentCode: String(inviteCode).slice(0, 32) });
  if (!hit.ok) console.warn('[attribution] 邀请码未绑定：', hit.reason);
  return hit;
}

// POST /api/auth/wx-login { code }
router.post('/wx-login', async (req, res) => {
  const { code, inviteCode } = req.body || {};
  if (!code || typeof code !== 'string' || code.length > 128) {
    return res.status(400).json({ error: '缺少有效的微信登录 code' });
  }
  const appid = process.env.WX_APPID;
  const secret = process.env.WX_SECRET;
  if (!appid || !secret) {
    return res.status(503).json({ error: '服务端未配置 WX_APPID / WX_SECRET，微信登录不可用' });
  }
  try {
    const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(appid)}&secret=${encodeURIComponent(secret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
    const resp = await fetch(url);
    const data = await resp.json();
    if (!data.openid) {
      return res.status(401).json({ error: '微信登录失败', detail: data.errmsg || 'invalid code' });
    }
    const user = upsertUser(data.openid, 'student');
    const hit = applyInviteCode(user, inviteCode);
    return res.json({ status: 'ok', ...issueSession(user), attribution: hit?.ok ? { agentId: hit.agentId, already: !!hit.already } : undefined });
  } catch (e) {
    return res.status(502).json({ error: '微信服务不可达', detail: String(e.message || e) });
  }
});

// POST /api/auth/dev-login { username, role }
// 开发期后门：双重开关才生效 ——
//   ① NODE_ENV !== 'production'（防误把生产当开发跑）
//   ② ALLOW_DEV_TOOLS === '1'（显式白名单，默认不存在）
// 任一不满足即 404，与"接口不存在"无差别，避免被探测出后门存在。
function devToolsEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_TOOLS === '1';
}

router.post('/dev-login', (req, res) => {
  if (!devToolsEnabled()) {
    return res.status(404).json({ error: '接口不存在' });
  }
  const { username, role, inviteCode } = req.body || {};
  if (!username || typeof username !== 'string' || username.length > 32) {
    return res.status(400).json({ error: '缺少有效的用户名' });
  }
  const safeRole = ['student', 'expert', 'admin'].includes(role) ? role : 'student';
  // 专家类型：仅 expert 角色有效（决定可接哪些服务，缺省会断掉服务匹配）
  const safeExpertType = ['scientist', 'phd'].includes(req.body?.expertType) ? req.body.expertType : undefined;
  const user = upsertUser(`dev:${username}`, safeRole, username, safeExpertType, { allowRoleChange: true });
  const hit = applyInviteCode(user, inviteCode);
  return res.json({ status: 'ok', ...issueSession(user), attribution: hit?.ok ? { agentId: hit.agentId, already: !!hit.already } : undefined });
});

// GET /api/auth/me
router.get('/me', require('../middleware/auth').requireAuth, (req, res) => {
  res.json({ user: { id: req.user.id, nickname: req.user.nickname, role: req.user.role, guardianConsent: !!req.user.guardian_consent } });
});

module.exports = router;
