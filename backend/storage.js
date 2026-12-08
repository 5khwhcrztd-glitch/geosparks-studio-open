// ============================================================================
// GeoSparks Studio（研迹）· 媒体存储适配器
//
// 业务路由只认这四个能力：putObject / publicUrl / signedUrl / driver
// 换存储驱动时只改本文件，路由与前端不需要动。
//
//   STORAGE_DRIVER=local （默认）本地磁盘 backend/data/uploads，适合开发与单机部署
//   STORAGE_DRIVER=oss   阿里云 OSS（需 npm i ali-oss）
//   STORAGE_DRIVER=cos   腾讯云 COS（需 npm i cos-nodejs-sdk-v5）
//
// 私有读原则（未成年人影像）：bucket 必须私有读，对外只发短时签名 URL；
// 本地驱动用 HMAC 签名，效果等价（URL 泄漏后几分钟即失效）。
// ============================================================================
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DATA_DIR } = require('./db');

const DRIVER = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DEFAULT_TTL_SEC = 90 * 60; // 签名默认 90 分钟：够家长回看，又不至于长期外泄

if (DRIVER === 'local') fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function signSecret() {
  const s = process.env.MEDIA_SIGN_SECRET || process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('未配置 MEDIA_SIGN_SECRET / SESSION_SECRET，无法签发媒体访问签名');
  return s;
}

function sign(key, exp) {
  return crypto.createHmac('sha256', signSecret()).update(`${key}|${exp}`).digest('base64url');
}

/** 校验签名是否有效（含过期判断）。时间比较用常量时间，避免时序侧信道。 */
function verifySignedKey(key, exp, sig) {
  const e = parseInt(exp, 10);
  if (!Number.isInteger(e) || e < Math.floor(Date.now() / 1000)) return false;
  const expect = sign(key, e);
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(expect);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function randomName(ext) {
  return `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
}

// ---------------------------------------------------------------------------
// 本地驱动
// ---------------------------------------------------------------------------
function localPut(userId, buffer, ext) {
  const dir = path.join(UPLOAD_DIR, String(userId));
  fs.mkdirSync(dir, { recursive: true });
  const key = `${userId}/${randomName(ext)}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, key), buffer);
  return { key };
}

function localAbs(key) {
  const abs = path.resolve(UPLOAD_DIR, key);
  // 防目录穿越：规范化后必须仍在 uploads 根内
  if (!abs.startsWith(UPLOAD_DIR + path.sep) && abs !== UPLOAD_DIR) return null;
  return abs;
}

function baseUrl(req) {
  const configured = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  if (configured) return configured;
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${req.headers.host || '127.0.0.1'}`;
}

// ---------------------------------------------------------------------------
// 云驱动（延迟 require：没有装 SDK 或没有凭证时不拖垮本地开发）
// ---------------------------------------------------------------------------
let ossClient = null;
function getOss() {
  if (ossClient) return ossClient;
  const OSS = require('ali-oss');
  const required = ['OSS_REGION', 'OSS_ACCESS_KEY_ID', 'OSS_ACCESS_KEY_SECRET', 'OSS_BUCKET'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) throw new Error(`OSS 未配置：缺少 ${missing.join(', ')}`);
  ossClient = new OSS({
    region: process.env.OSS_REGION,
    accessKeyId: process.env.OSS_ACCESS_KEY_ID,
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET,
    bucket: process.env.OSS_BUCKET,
    secure: true
  });
  return ossClient;
}

let cosClient = null;
function getCos() {
  if (cosClient) return cosClient;
  const COS = require('cos-nodejs-sdk-v5');
  const required = ['COS_SECRET_ID', 'COS_SECRET_KEY', 'COS_BUCKET', 'COS_REGION'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) throw new Error(`COS 未配置：缺少 ${missing.join(', ')}`);
  cosClient = new COS({ SecretId: process.env.COS_SECRET_ID, SecretKey: process.env.COS_SECRET_KEY });
  return cosClient;
}

// ---------------------------------------------------------------------------
// 对外接口
// ---------------------------------------------------------------------------

/** 存一个对象；本地同步返回，云驱动返回 Promise —— 调用方统一 await 即可 */
function putObject(userId, buffer, ext) {
  if (DRIVER === 'local') return localPut(userId, buffer, ext);
  const key = `${userId}/${randomName(ext)}`;
  if (DRIVER === 'oss') return getOss().put(key, buffer).then(() => ({ key }));
  if (DRIVER === 'cos') {
    return new Promise((resolve, reject) => {
      getCos().putObject(
        { Bucket: process.env.COS_BUCKET, Region: process.env.COS_REGION, Key: key, Body: buffer },
        (err) => (err ? reject(err) : resolve({ key }))
      );
    });
  }
  throw new Error(`未知 STORAGE_DRIVER：${DRIVER}`);
}

/** 规范地址（不含签名，落库存这个；展示前再换 signedUrl） */
function publicUrl(req, key) {
  if (DRIVER === 'local') return `${baseUrl(req)}/api/uploads/${String(key).split(path.sep).join('/')}`;
  const base = (process.env.OSS_CDN_BASE || process.env.COS_CDN_BASE || '').replace(/\/$/, '');
  if (!base) throw new Error('未配置 OSS_CDN_BASE / COS_CDN_BASE，无法生成媒体地址');
  return `${base}/${key}`;
}

/**
 * 短时签名地址（私有读）
 * @param {object} req
 * @param {string} key
 * @param {number} ttlSec
 */
async function signedUrl(req, key, ttlSec = DEFAULT_TTL_SEC) {
  if (DRIVER === 'local') {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    return `${publicUrl(req, key)}?exp=${exp}&sig=${sign(key, exp)}`;
  }
  if (DRIVER === 'oss') {
    return getOss().signatureUrl(key, { expires: ttlSec, method: 'GET' });
  }
  if (DRIVER === 'cos') {
    return new Promise((resolve, reject) => {
      getCos().getObjectUrl(
        { Bucket: process.env.COS_BUCKET, Region: process.env.COS_REGION, Key: key, Sign: true, Expires: ttlSec },
        (err, data) => (err ? reject(err) : resolve(data.Url))
      );
    });
  }
  throw new Error(`未知 STORAGE_DRIVER：${DRIVER}`);
}

module.exports = {
  putObject,
  publicUrl,
  signedUrl,
  verifySignedKey,
  localAbs,
  DRIVER,
  DEFAULT_TTL_SEC
};
