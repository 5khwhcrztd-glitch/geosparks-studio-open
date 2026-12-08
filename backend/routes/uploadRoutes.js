// ============================================================================
// 媒体上传路由：留痕照片/视频的统一上传入口
// - requireAuth + requireGuardianConsent：上传必须登录且家长已同意
// - 零依赖手写 multipart 解析；上限：照片 10MB / 视频 100MB
// - 服务端校验真实类型（魔数）与真实时长（MP4 mvhd），不信任客户端上报
// - 上传成功后异步送内容安全检测，状态落 media_moderation
// - 回读按用途分流：过程影像必须签名 URL 或本人/专家鉴权；UGC 频道视频公开可读
// ============================================================================
const express = require('express');
const path = require('path');
const fs = require('fs');
const { db } = require('../db');
const { requireAuth, requireGuardianConsent, requireRole } = require('../middleware/auth');
const { putObject, publicUrl, signedUrl, verifySignedKey, localAbs, DRIVER } = require('../storage');
const contentSecurity = require('../lib/contentSecurity');

const router = express.Router();

const PHOTO_MAX = 10 * 1024 * 1024;   // 10MB
const VIDEO_MAX = 100 * 1024 * 1024;  // 100MB
const PHOTO_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.heic'];
const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm'];
const VIDEO_MAX_SEC = 90;             // 过程留痕 30-90s（与 taskRoutes 一致）
const UGC_VIDEO_MAX_SEC = 60;         // 科普短视频 ≤60s

// --- 极简 multipart 解析：请求体整体读入后按 boundary 切分 ---
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('文件超出大小上限'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseMultipart(body, boundary) {
  const delim = Buffer.from(`--${boundary}`);
  const parts = [];
  let idx = body.indexOf(delim);
  while (idx !== -1) {
    const next = body.indexOf(delim, idx + delim.length);
    if (next === -1) break;
    let part = body.slice(idx + delim.length, next);
    if (part.slice(0, 2).toString() === '\r\n') part = part.slice(2);
    if (part.slice(-2).toString() === '\r\n') part = part.slice(0, -2);
    const headEnd = part.indexOf('\r\n\r\n');
    if (headEnd !== -1) {
      parts.push({
        headers: part.slice(0, headEnd).toString('utf8'),
        content: part.slice(headEnd + 4)
      });
    }
    idx = next;
  }
  return parts;
}

function extOf(filename, fallbackList) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return ext || fallbackList[0];
}

// --- 真实文件类型校验：只看后缀会被「改名的可执行文件 / 视频」骗过去 ---
function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) return 'webm';
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.slice(8, 12).toString('ascii').toLowerCase();
    if (brand.startsWith('hei') || brand.startsWith('mif') || brand.startsWith('msf')) return 'heic';
    return 'mp4'; // mp4 / mov / m4v 同属 ISO BMFF，靠容器头识别即可
  }
  return null;
}

function matchesDeclaredType(buf, ext) {
  const real = sniff(buf);
  if (!real) return null; // 识别不出就拒绝，不放行未知二进制
  if (VIDEO_EXT.includes(ext)) return ['mp4', 'webm'].includes(real);
  if (ext === '.heic') return real === 'heic';
  return ['jpg', 'png', 'webp'].includes(real);
}

// --- MP4/MOV 真实时长：读 moov/mvhd 的 timescale + duration，零依赖 ---
function containerDurationSec(buf) {
  const i = buf.indexOf(Buffer.from('mvhd'));
  if (i < 0 || i + 40 > buf.length) return null;
  const p = i + 4;
  const version = buf[p];
  try {
    if (version === 1) {
      const scale = buf.readUInt32BE(p + 4 + 16);
      const dur = Number(buf.readBigUInt64BE(p + 4 + 20));
      return scale > 0 ? dur / scale : null;
    }
    const scale = buf.readUInt32BE(p + 4 + 8);
    const dur = buf.readUInt32BE(p + 4 + 12);
    return scale > 0 ? dur / scale : null;
  } catch (e) { return null; }
}

/**
 * 上传后异步送检：不阻塞上传响应（微信接口抖动不该让学生上传失败）。
 * 未开启 / 未配置时落 not_configured，绝不说「已审核通过」。
 */
async function submitModeration({ userId, key, kind, url }) {
  if (!contentSecurity.enabled() || !contentSecurity.configured()) {
    const status = contentSecurity.enabled() ? 'error' : 'not_configured';
    contentSecurity.recordModeration({ userId, kind, objectKey: key, mediaUrl: url, status });
    return status;
  }
  try {
    const { checked, traceId } = await contentSecurity.mediaCheckAsync({
      mediaUrl: url,
      mediaType: kind === 'photo' ? 2 : 2, // 微信 media_type：1 音频 / 2 图片（视频以抽帧图送检）
      scene: 1
    });
    const status = checked ? 'pending' : 'error';
    contentSecurity.recordModeration({ userId, kind, objectKey: key, mediaUrl: url, traceId, status });
    return status;
  } catch (e) {
    console.error('[media-moderation] 送检失败:', e.message);
    contentSecurity.recordModeration({ userId, kind, objectKey: key, mediaUrl: url, status: 'error', detail: { error: e.message } });
    return 'error';
  }
}

// POST /api/upload  (multipart/form-data: file + kind=photo|video + purpose=process|ugc)
// 涉及未成年人过程影像：必须登录 + 已获监护人知情同意
router.post('/upload', requireAuth, requireGuardianConsent, async (req, res) => {
  const ct = req.headers['content-type'] || '';
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!/^multipart\/form-data/i.test(ct) || !m) {
    return res.status(400).json({ error: '请使用 multipart/form-data 上传' });
  }
  const boundary = m[1] || m[2];

  let body;
  try {
    body = await readBody(req, VIDEO_MAX + 1024 * 1024);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }

  let filePart = null;
  let kind = 'photo';
  let purpose = 'process';
  for (const part of parseMultipart(body, boundary)) {
    const nameM = part.headers.match(/name="([^"]*)"/i);
    const fileM = part.headers.match(/filename="([^"]*)"/i);
    const fieldName = nameM ? nameM[1] : '';
    if (fileM && fieldName === 'file') filePart = { filename: fileM[1], content: part.content };
    else if (fieldName === 'kind') kind = part.content.toString('utf8').trim();
    else if (fieldName === 'purpose') purpose = part.content.toString('utf8').trim();
  }
  if (!filePart) return res.status(400).json({ error: '缺少文件字段 file' });
  if (!['photo', 'video'].includes(kind)) return res.status(400).json({ error: 'kind 仅支持 photo/video' });
  if (!['process', 'ugc'].includes(purpose)) return res.status(400).json({ error: 'purpose 仅支持 process/ugc' });
  // UGC 频道只收视频（频道里没有"图片投稿"这个形态）
  if (purpose === 'ugc' && kind !== 'video') return res.status(400).json({ error: '科普频道仅接受短视频投稿' });

  const ext = extOf(filePart.filename, kind === 'photo' ? PHOTO_EXT : VIDEO_EXT);
  const whitelist = kind === 'photo' ? PHOTO_EXT : VIDEO_EXT;
  if (!whitelist.includes(ext)) {
    return res.status(400).json({ error: `不支持的文件类型 ${ext}，仅支持 ${whitelist.join('/')}` });
  }
  const max = kind === 'photo' ? PHOTO_MAX : VIDEO_MAX;
  if (filePart.content.length > max) {
    return res.status(413).json({ error: `文件超出 ${Math.floor(max / 1024 / 1024)}MB 上限` });
  }

  // 真实 MIME（魔数）校验：旧版只看后缀，改个扩展名就能塞任意二进制进来
  if (matchesDeclaredType(filePart.content, ext) !== true) {
    return res.status(400).json({ error: '文件内容与声明的类型不符，或不是受支持的图片/视频格式' });
  }

  // 服务端时长探测（不信任客户端上报的 videoDuration）
  let durationSec = null;
  let durationChecked = false;
  const maxDurationSec = purpose === 'ugc' ? UGC_VIDEO_MAX_SEC : VIDEO_MAX_SEC;
  if (kind === 'video') {
    durationSec = containerDurationSec(filePart.content);
    if (durationSec !== null) {
      durationChecked = true;
      if (durationSec > maxDurationSec + 0.5) {
        return res.status(413).json({
          error: `视频时长 ${Math.round(durationSec)}s 超出上限 ${maxDurationSec}s`,
          code: 'VIDEO_TOO_LONG'
        });
      }
    }
  }

  // 确认用户仍存在（token 有效但账号可能已注销）
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: '账号不存在或已被注销' });

  const { key } = await Promise.resolve(putObject(req.user.id, filePart.content, ext));
  const url = publicUrl(req, key);

  // 先落台账（审核状态初始 not_configured），再异步送检回写，避免「送检成功但台账没行」
  db.prepare(`
    INSERT INTO media_assets (key, user_id, kind, purpose, size, duration_sec, duration_checked, moderation, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'not_configured', ?)
    ON CONFLICT(key) DO UPDATE SET
      duration_sec = excluded.duration_sec, duration_checked = excluded.duration_checked
  `).run(key, req.user.id, kind, purpose, filePart.content.length,
    durationSec, durationChecked ? 1 : 0, Date.now());

  const moderation = await submitModeration({
    userId: req.user.id,
    key,
    kind,
    url: publicUrl(req, key)
  });

  // 私有读：过程影像不返回可直接打开的裸 URL 供传播，另给一条短时签名地址
  const previewUrl = purpose === 'ugc' ? url : await signedUrl(req, key).catch(() => null);

  res.json({
    status: 'success', kind, purpose, size: filePart.content.length,
    url,                       // 规范地址（落库用，直接打开会被拒绝）
    previewUrl,                // 短时签名地址（前端预览用，默认 90 分钟）
    key,
    durationSec, durationChecked, maxDurationSec, moderation,
    moderationNote: moderation === 'not_configured'
      ? '内容安全审核尚未启用（CONTENT_SECURITY=1 后生效）'
      : undefined
  });
});

/**
 * GET /api/uploads/<key> —— 媒体回读
 * 判定顺序：
 *   1) UGC 频道视频：公开可读（它本来就是发出去给人看的）
 *   2) 带有效签名（?exp=&sig=）：可读
 *   3) 带登录令牌且是本人文件：可读
 *   4) 专家/管理员：可读（审档需要）
 * 其它一律 403 —— 未成年人过程影像不裸奔。
 */
router.get('/uploads/*', async (req, res) => {
  const rel = decodeURIComponent(req.params[0] || '');
  const key = rel.split(path.sep).join('/').replace(/^\/+/, '');
  if (!key || key.includes('..')) return res.status(400).json({ error: '非法路径' });

  const asset = db.prepare('SELECT key, user_id, purpose FROM media_assets WHERE key = ?').get(key);
  if (!asset) return res.status(404).json({ error: '文件不存在' }); // 未登记的文件不对外暴露

  let allowed = asset.purpose === 'ugc';
  if (!allowed && req.query.sig && req.query.exp) {
    allowed = verifySignedKey(key, req.query.exp, req.query.sig);
  }
  if (!allowed) {
    // 令牌校验（<image>/<video> 无法带 header，所以前端正常预览走签名；
    // 这里保留 header 通道是给下载/管理端用的）
    const header = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (token) {
      try {
        const payload = require('../jwt').verifyToken(token);
        const me = db.prepare('SELECT id, role FROM users WHERE id = ?').get(payload.uid);
        if (me && (me.id === asset.user_id || me.role === 'expert' || me.role === 'admin')) allowed = true;
      } catch { /* 令牌无效，继续走拒绝分支 */ }
    }
  }
  if (!allowed) return res.status(403).json({ error: '无权访问该媒体' });

  if (DRIVER !== 'local') {
    // 云存储：本地没有文件，改发签名地址（CDN 直读，不占应用带宽）
    const u = await signedUrl(req, key).catch(() => null);
    if (!u) return res.status(404).json({ error: '文件不可用' });
    return res.redirect(302, u);
  }

  const abs = localAbs(key);
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return res.status(404).json({ error: '文件不存在' });
  }
  const ext = path.extname(abs).toLowerCase();
  const mimeMap = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
    '.m4v': 'video/x-m4v', '.webm': 'video/webm'
  };
  res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
  // 私有内容：只允许浏览器私有缓存（public 缓存会把未成年人影像留在中间代理上）
  res.setHeader('Cache-Control', asset.purpose === 'ugc'
    ? 'public, max-age=3600'
    : 'private, max-age=600, no-transform');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(abs).pipe(res);
});

/**
 * POST /api/media/signed { urls: string[] } —— 把规范地址换成短时签名地址
 * 只允许换自己的文件（专家审档走 /api/expert/media，不在这里开口子）。
 */
router.post('/media/signed', requireAuth, async (req, res) => {
  const urls = Array.isArray((req.body || {}).urls) ? req.body.urls.slice(0, 30) : [];
  const out = {};
  for (const u of urls) {
    if (typeof u !== 'string') continue;
    const m = u.match(/\/api\/uploads\/([^?#]+)/);
    if (!m) continue;
    const key = decodeURIComponent(m[1]);
    const asset = db.prepare('SELECT user_id, purpose FROM media_assets WHERE key = ?').get(key);
    if (!asset || asset.user_id !== req.user.id) continue;
    try {
      out[u] = asset.purpose === 'ugc' ? publicUrl(req, key) : await signedUrl(req, key);
    } catch (e) {
      console.error('[media/signed]', e.message);
    }
  }
  res.json({ data: out, ttlSec: 90 * 60 });
});

/**
 * GET /api/expert/media?logId=123&kind=photo —— 专家审档专用
 * 学生自己的回读走签名 URL；专家没有学生 token，只能走这里（带归属校验）。
 */
router.get('/expert/media', requireRole('expert', 'admin'), async (req, res) => {
  const logId = parseInt(req.query.logId, 10);
  const kind = String(req.query.kind || 'photo');
  if (!Number.isInteger(logId) || !['photo', 'video'].includes(kind)) {
    return res.status(400).json({ error: '参数不完整' });
  }
  const log = db.prepare('SELECT * FROM process_logs WHERE id = ?').get(logId);
  if (!log) return res.status(404).json({ error: '留痕不存在' });
  const dossier = db.prepare('SELECT * FROM dossiers WHERE user_id = ? AND task_id = ?').get(log.user_id, log.task_id);
  if (!dossier || !['AI_PASSED', 'EXPERT_VERIFIED'].includes(dossier.status)) {
    return res.status(403).json({ error: '档案不在可审状态' });
  }
  const mediaUrl = kind === 'photo' ? log.photo_url : log.video_url;
  const m = String(mediaUrl || '').match(/\/api\/uploads\/([^?#]+)/);
  if (!m) return res.status(400).json({ error: '媒体地址无效' });
  const key = decodeURIComponent(m[1]);
  const asset = db.prepare('SELECT user_id FROM media_assets WHERE key = ?').get(key);
  if (!asset || asset.user_id !== log.user_id) return res.status(403).json({ error: '媒体归属校验失败' });

  if (DRIVER !== 'local') {
    const u = await signedUrl(req, key, 300).catch(() => null);
    if (!u) return res.status(404).json({ error: '文件不可用' });
    return res.redirect(302, u);
  }
  const abs = localAbs(key);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: '文件不存在' });
  const ext = path.extname(abs).toLowerCase();
  const mimeMap = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
    '.m4v': 'video/x-m4v', '.webm': 'video/webm'
  };
  res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  fs.createReadStream(abs).pipe(res);
});

module.exports = router;
