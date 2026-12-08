// ============================================================================
// GeoSparks Studio（研迹）· JWT（HS256，零依赖实现）
// 密钥来自环境变量 SESSION_SECRET，前端永不持有长期密钥
// ============================================================================
const crypto = require('crypto');

const TOKEN_TTL_SECONDS = 7 * 24 * 3600; // 7 天

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('服务端未配置 SESSION_SECRET（长度至少 16 位），拒绝签发会话');
  }
  return secret;
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function hmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

function signToken(payload) {
  const secret = getSessionSecret();
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(
    JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS })
  );
  const sig = hmac(`${header}.${body}`, secret);
  return `${header}.${body}.${sig}`;
}

// 返回 payload 或抛错（过期/签名不符/格式错误）
function verifyToken(token) {
  const secret = getSessionSecret();
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('令牌格式错误');
  const [header, body, sig] = parts;
  const expected = hmac(`${header}.${body}`, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('令牌签名验证失败');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new Error('令牌载荷解析失败');
  }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('令牌已过期');
  }
  return payload;
}

module.exports = { signToken, verifyToken, TOKEN_TTL_SECONDS };
