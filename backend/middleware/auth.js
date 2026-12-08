// ============================================================================
// GeoSparks Studio（研迹）· 鉴权中间件
// 取代旧的共享密钥 HMAC 方案：改为 JWT 会话 + 服务端角色判定
// （共享密钥必须放进前端才能计算签名，等于向所有逆向者公开，已废弃）
// ============================================================================
const { verifyToken } = require('../jwt');
const { db } = require('../db');

function requireAuth(req, res, next) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: '未登录，请先获取会话令牌' });
  }
  let payload;
  try {
    payload = verifyToken(token);
  } catch (e) {
    return res.status(401).json({ error: e.message });
  }
  const user = db.prepare(
    'SELECT id, openid, nickname, role, guardian_consent, consent_policy_version, consent_at FROM users WHERE id = ?'
  ).get(payload.uid);
  // 注销时 users 行只做匿名化（保留订单对账），openid 会被改成 deleted:<uid>:<ts>。
  // 若不在这里拦住，已注销用户手里的 JWT 在到期前仍可继续调用所有接口。
  if (!user || String(user.openid).startsWith('deleted:')) {
    return res.status(401).json({ error: '账号不存在或已被注销' });
  }
  req.user = user;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    requireAuth(req, res, () => {
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: `权限不足，需要 ${roles.join('/')} 身份` });
      }
      next();
    });
  };
}

// ---------------------------------------------------------------------------
// 监护人知情同意闸门（未成年人合规，《个人信息保护法》第 31 条 /《未成年人网络保护条例》）
//
// 只挂在「真正处理未成年人数据或真实金钱」的学生侧写接口上：上传过程影像、
// 留痕/提交、下单与支付、导出档案与综评 PDF。专家/管理端接口不挂（他们不产生
// 学生本人数据）。校验放在服务端，前端传任何字段都绕不过去。
//
// 返回固定 code，前端 request 层据此弹窗引导家长确认并落库后重试原请求。
// ---------------------------------------------------------------------------
function requireGuardianConsent(req, res, next) {
  if (req.user.guardian_consent === 1) return next();
  return res.status(403).json({
    error: '请先完成监护人知情同意，才能上传影像、付费或生成档案',
    code: 'GUARDIAN_CONSENT_REQUIRED'
  });
}

module.exports = { requireAuth, requireRole, requireGuardianConsent };
