// ============================================================================
// GeoSparks Studio（研迹）· 微信支付 APIv3 封装（零依赖）
//
// 为什么不用 wechatpay-node-v3：
//   本项目后端刻意保持「零运行时依赖」（Express 之外全部手写），目的是让部署包
//   可审计、无供应链风险。微信支付的签名 / 验签 / 解密全部是标准密码学操作，
//   Node 内置 crypto 足够，没必要为之引入第三方包。
//
// 覆盖能力：
//   1. 请求签名（WECHATPAY2-SHA256-RSA2048）—— 用于 JSAPI 下单等商户 API
//   2. JSAPI 统一下单 —— 拿到 prepay_id，并二次签名成小程序 requestPayment 参数
//   3. 回调验签 —— 用微信支付平台证书 / 微信支付公钥校验 Wechatpay-Signature
//   4. 回调解密 —— AEAD_AES_256_GCM 解出 resource 明文
//
// 配置（全部来自环境变量，禁止写死；见 .env.example）：
//   WX_APPID                   小程序 AppID
//   WX_MCH_ID                  商户号
//   WX_API_V3_KEY              APIv3 密钥（32 字节）
//   WX_MCH_SERIAL_NO           商户 API 证书序列号
//   WX_MCH_PRIVATE_KEY_PATH    商户私钥 apiclient_key.pem 路径（或 WX_MCH_PRIVATE_KEY 直接给 PEM）
//   WX_PLATFORM_CERT_PATH      微信支付平台证书 platform_current.pem（旧方案）
//   WX_PUBLIC_KEY_PATH         微信支付公钥 pub_key.pem + WX_PUBLIC_KEY_ID（新方案，二者择一）
//   WX_NOTIFY_URL              公网回调地址 https://.../api/wxpay/notify
//
// 安全约定：
//   · 私钥 / 证书只在服务器上，永不下发前端、永不进 git
//   · 未配置时 isConfigured() 返回缺失项，调用方必须明确回 501，绝不「假装支付成功」
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');

const WX_HOST = 'api.mch.weixin.qq.com';
const REQUEST_TIMEOUT_MS = 8000;

function cfg() {
  return {
    appId: process.env.WX_APPID || '',
    mchId: process.env.WX_MCH_ID || '',
    apiV3Key: process.env.WX_API_V3_KEY || '',
    serialNo: process.env.WX_MCH_SERIAL_NO || '',
    privateKeyPath: process.env.WX_MCH_PRIVATE_KEY_PATH || '',
    privateKeyPem: process.env.WX_MCH_PRIVATE_KEY || '',
    platformCertPath: process.env.WX_PLATFORM_CERT_PATH || '',
    publicKeyPath: process.env.WX_PUBLIC_KEY_PATH || '',
    publicKeyId: process.env.WX_PUBLIC_KEY_ID || '',
    notifyUrl: process.env.WX_NOTIFY_URL || ''
  };
}

/** 支付是否具备真实下单条件；返回缺失项，调用方据此回 501 并打印原因 */
function missingConfig() {
  const c = cfg();
  const missing = [];
  if (!c.appId) missing.push('WX_APPID');
  if (!c.mchId) missing.push('WX_MCH_ID');
  if (!c.apiV3Key || Buffer.byteLength(c.apiV3Key, 'utf8') !== 32) missing.push('WX_API_V3_KEY(32字节)');
  if (!c.serialNo) missing.push('WX_MCH_SERIAL_NO');
  if (!c.privateKeyPath && !c.privateKeyPem) missing.push('WX_MCH_PRIVATE_KEY_PATH');
  if (!c.notifyUrl) missing.push('WX_NOTIFY_URL');
  // 验签材料：平台证书 或 微信支付公钥，二者至少一个
  if (!c.platformCertPath && !c.publicKeyPath) missing.push('WX_PLATFORM_CERT_PATH/WX_PUBLIC_KEY_PATH');
  return missing;
}

function isConfigured() {
  return missingConfig().length === 0;
}

// --- 密钥 / 证书读取（带 mtime 缓存，支持证书轮换后不重启） ---
let keyCache = { path: '', mtime: 0, value: null };
function readFileCached(p) {
  const abs = path.resolve(p);
  const st = fs.statSync(abs);
  if (keyCache.path === abs && keyCache.mtime === st.mtimeMs && keyCache.value) return keyCache.value;
  const value = fs.readFileSync(abs);
  keyCache = { path: abs, mtime: st.mtimeMs, value };
  return value;
}

function merchantPrivateKey() {
  const c = cfg();
  if (c.privateKeyPem) return c.privateKeyPem.replace(/\\n/g, '\n');
  if (!c.privateKeyPath) throw new Error('未配置商户私钥（WX_MCH_PRIVATE_KEY_PATH）');
  return readFileCached(c.privateKeyPath);
}

/** 微信支付平台验签公钥：优先「微信支付公钥」新方案，回退「平台证书」 */
function platformVerifyKey() {
  const c = cfg();
  if (c.publicKeyPath) return readFileCached(c.publicKeyPath);
  if (c.platformCertPath) {
    const pem = readFileCached(c.platformCertPath);
    return crypto.createPublicKey(pem); // 从 X.509 证书中提取公钥
  }
  throw new Error('未配置验签材料（WX_PLATFORM_CERT_PATH 或 WX_PUBLIC_KEY_PATH）');
}

function nonce() {
  return crypto.randomBytes(16).toString('hex');
}

/** 生成 WECHATPAY2-SHA256-RSA2048 授权头 */
function buildAuthorization(method, urlPath, body) {
  const c = cfg();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonceStr = nonce();
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonceStr}\n${body || ''}\n`;
  const signature = crypto.createSign('RSA-SHA256').update(message).sign(merchantPrivateKey(), 'base64');
  return `WECHATPAY2-SHA256-RSA2048 mchid="${c.mchId}",nonce_str="${nonceStr}",` +
    `signature="${signature}",timestamp="${timestamp}",serial_no="${c.serialNo}"`;
}

/** 极简 HTTPS JSON 请求（不走第三方库） */
function requestJson(method, urlPath, bodyObj) {
  const body = bodyObj ? JSON.stringify(bodyObj) : '';
  const headers = {
    Authorization: buildAuthorization(method, urlPath, body),
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'yanji-backend/1.0'
  };
  if (body) headers['Content-Length'] = Buffer.byteLength(body);

  return new Promise((resolve, reject) => {
    const req = https.request(
      { hostname: WX_HOST, path: urlPath, method, headers, timeout: REQUEST_TIMEOUT_MS },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : {}; } catch { /* 非 JSON 响应 */ }
          if (res.statusCode >= 400) {
            const msg = (json && (json.message || json.code)) || text.slice(0, 200);
            return reject(new Error(`微信支付接口 ${res.statusCode}: ${msg}`));
          }
          resolve(json || {});
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('微信支付接口超时')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/**
 * JSAPI 统一下单：返回 prepay_id 与可直接交给小程序的支付参数
 * @param {{outTradeNo:string,totalFen:number,openid:string,description:string,attach?:string,expireMinutes?:number}} p
 */
async function jsapiPrepay(p) {
  const c = cfg();
  const missing = missingConfig();
  if (missing.length) throw Object.assign(new Error(`支付未配置：缺少 ${missing.join(', ')}`), { code: 'PAY_NOT_CONFIGURED', missing });
  if (!p.outTradeNo || !Number.isInteger(p.totalFen) || p.totalFen < 1) {
    throw new Error('jsapiPrepay 参数无效：outTradeNo/totalFen');
  }
  if (!p.openid) throw Object.assign(new Error('缺少用户 openid，无法发起 JSAPI 支付'), { code: 'NO_OPENID' });

  const payload = {
    appid: c.appId,
    mchid: c.mchId,
    description: String(p.description || '研迹服务').slice(0, 127),
    out_trade_no: p.outTradeNo,
    notify_url: c.notifyUrl,
    amount: { total: p.totalFen, currency: 'CNY' },
    payer: { openid: p.openid }
  };
  if (p.attach) payload.attach = String(p.attach).slice(0, 128);
  if (p.expireMinutes) {
    const t = new Date(Date.now() + p.expireMinutes * 60 * 1000);
    // RFC3339，微信要求带时区；统一用东八区
    const iso = new Date(t.getTime() + 8 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, '+08:00');
    payload.time_expire = iso;
  }

  const r = await requestJson('POST', '/v3/pay/transactions/jsapi', payload);
  if (!r || !r.prepay_id) throw new Error('统一下单未返回 prepay_id');
  return { prepayId: r.prepay_id, payParams: buildMiniProgramPayParams(r.prepay_id) };
}

/** 对 prepay_id 二次签名，得到 wx.requestPayment 需要的五个字段 */
function buildMiniProgramPayParams(prepayId) {
  const c = cfg();
  const timeStamp = String(Math.floor(Date.now() / 1000));
  const nonceStr = nonce();
  const pkg = `prepay_id=${prepayId}`;
  const message = `${c.appId}\n${timeStamp}\n${nonceStr}\n${pkg}\n`;
  const paySign = crypto.createSign('RSA-SHA256').update(message).sign(merchantPrivateKey(), 'base64');
  return { timeStamp, nonceStr, package: pkg, signType: 'RSA', paySign };
}

/**
 * 校验回调签名（防伪造回调 / 防重放）
 * 签名串：timestamp\nnonce\nbody\n
 */
function verifyNotifySignature(headers, rawBody) {
  const timestamp = headers['wechatpay-timestamp'];
  const nonceStr = headers['wechatpay-nonce'];
  const signature = headers['wechatpay-signature'];
  const serial = headers['wechatpay-serial'];
  if (!timestamp || !nonceStr || !signature) return { ok: false, reason: '缺少签名头' };
  // 防重放：5 分钟时间窗
  const skew = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(skew) || skew > 300) return { ok: false, reason: '时间戳超出允许窗口' };

  const configuredSerial = process.env.WX_PUBLIC_KEY_ID || '';
  if (configuredSerial && serial && serial !== configuredSerial && !process.env.WX_PLATFORM_CERT_PATH) {
    return { ok: false, reason: `平台证书序列号不匹配（${serial}）` };
  }

  const message = `${timestamp}\n${nonceStr}\n${String(rawBody || '')}\n`;
  try {
    const ok = crypto.createVerify('RSA-SHA256').update(message)
      .verify(platformVerifyKey(), String(signature), 'base64');
    return ok ? { ok: true } : { ok: false, reason: '签名校验失败' };
  } catch (e) {
    return { ok: false, reason: `验签异常：${e.message}` };
  }
}

/** AEAD_AES_256_GCM 解密回调 resource */
function decryptResource(resource) {
  const c = cfg();
  if (!c.apiV3Key) throw new Error('未配置 WX_API_V3_KEY，无法解密回调');
  const { ciphertext, nonce: iv, associated_data: aad } = resource || {};
  if (!ciphertext || !iv) throw new Error('回调 resource 不完整');
  const data = Buffer.from(ciphertext, 'base64');
  const authTag = data.subarray(data.length - 16);
  const enc = data.subarray(0, data.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(c.apiV3Key, 'utf8'), Buffer.from(iv, 'utf8'));
  decipher.setAuthTag(authTag);
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

/** 订单号 ↔ out_trade_no 的唯一约定（6-32 位字母数字） */
function outTradeNoOf(orderId) {
  return `YJ${String(orderId).padStart(8, '0')}`;
}
function orderIdOf(outTradeNo) {
  const m = String(outTradeNo || '').match(/^YJ(\d{1,12})$/);
  return m ? parseInt(m[1], 10) : null;
}

module.exports = {
  isConfigured,
  missingConfig,
  jsapiPrepay,
  buildMiniProgramPayParams,
  verifyNotifySignature,
  decryptResource,
  outTradeNoOf,
  orderIdOf,
  _internal: { buildAuthorization, requestJson, cfg }
};
