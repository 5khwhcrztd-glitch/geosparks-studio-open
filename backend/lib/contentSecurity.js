// ============================================================================
// 内容安全：微信小程序内容安全接口封装（零依赖）
//
//   msgSecCheck       文本同步检测（实验记录、短视频标题）
//   mediaCheckAsync   图片/音视频异步检测（过程留痕影像、UGC 短视频）
//
// 设计取舍：
//   · 开关是 CONTENT_SECURITY=1，默认关闭，便于本地开发；生产必须打开
//   · 未配置 WX_APPID/WX_SECRET 时不「假装通过」——返回 checked:false，
//     由业务侧决定策略（当前策略：不阻断上传，但审核状态落 not_configured，
//     预审门闸在 CONTENT_SECURITY=1 且无送检记录时按 MODERATION_REQUIRE_ROWS 处理）
//   · 微信接口报错（网络抖动 / 频控）时不把用户卡死：记 error 状态并告警，
//     由人工抽检兜底。真正 risky 的判定才阻断。
//
// 文档：
//   https://developers.weixin.qq.com/miniprogram/dev/OpenApiDoc/sec-center/sec-check/msgSecCheck.html
//   https://developers.weixin.qq.com/miniprogram/dev/OpenApiDoc/sec-center/sec-check/mediaCheckAsync.html
// ============================================================================
const { db } = require('../db');

const API_BASE = 'https://api.weixin.qq.com';
let tokenCache = { value: '', expireAt: 0 };

function enabled() {
  return process.env.CONTENT_SECURITY === '1';
}

function configured() {
  return !!(process.env.WX_APPID && process.env.WX_SECRET);
}

async function getAccessToken() {
  if (tokenCache.value && tokenCache.expireAt > Date.now() + 60_000) return tokenCache.value;
  if (!configured()) throw new Error('未配置 WX_APPID / WX_SECRET');
  const url = `${API_BASE}/cgi-bin/token?grant_type=client_credential` +
    `&appid=${encodeURIComponent(process.env.WX_APPID)}&secret=${encodeURIComponent(process.env.WX_SECRET)}`;
  const resp = await fetch(url, { method: 'GET' });
  const data = await resp.json();
  if (!data.access_token) throw new Error(`获取 access_token 失败：${JSON.stringify(data).slice(0, 200)}`);
  tokenCache = {
    value: data.access_token,
    expireAt: Date.now() + (Number(data.expires_in) || 7200) * 1000
  };
  return tokenCache.value;
}

/**
 * 文本安全检测（同步）
 * @param {{content:string, openid?:string, scene?:number}} p
 * @returns {Promise<{checked:boolean, pass:boolean, suggest:string, raw?:any}>}
 *   checked=false 表示「没检测」（未开启或未配置），调用方不能把它当成通过
 */
async function msgSecCheck({ content, openid, scene = 1 }) {
  if (!enabled()) return { checked: false, pass: true, suggest: 'disabled' };
  if (!configured()) return { checked: false, pass: true, suggest: 'not_configured' };
  const text = String(content || '').trim();
  if (!text) return { checked: false, pass: true, suggest: 'empty' };

  const token = await getAccessToken();
  const resp = await fetch(`${API_BASE}/wxa/msg_sec_check?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: text.slice(0, 2500),
      version: 2,
      scene,
      openid: openid && !String(openid).startsWith('dev:') ? openid : undefined
    })
  });
  const raw = await resp.json();
  const suggest = (raw && raw.result && raw.result.suggest) || '';
  if (raw.errcode && raw.errcode !== 0) {
    return { checked: true, pass: true, suggest: 'error', raw };
  }
  // suggest: pass | review | risky
  return { checked: true, pass: suggest !== 'risky', suggest: suggest || 'pass', raw };
}

/**
 * 音视频/图片异步检测
 * mediaUrl 必须是公网可访问地址（本地驱动需配置 PUBLIC_BASE_URL 且走签名 URL）
 * @param {{mediaUrl:string, openid?:string, mediaType?:2|1, scene?:number}} p
 * @returns {Promise<{checked:boolean, traceId:string|null}>}
 */
async function mediaCheckAsync({ mediaUrl, openid, mediaType = 2, scene = 1 }) {
  if (!enabled()) return { checked: false, traceId: null };
  if (!configured()) return { checked: false, traceId: null };
  if (!/^https:\/\//i.test(String(mediaUrl || ''))) return { checked: false, traceId: null };

  const token = await getAccessToken();
  const resp = await fetch(`${API_BASE}/wxa/media_check_async?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_url: mediaUrl,
      media_type: mediaType,
      version: 2,
      scene,
      openid: openid && !String(openid).startsWith('dev:') ? openid : undefined
    })
  });
  const raw = await resp.json();
  if (raw.errcode && raw.errcode !== 0) {
    throw new Error(`mediaCheckAsync 失败：${JSON.stringify(raw).slice(0, 200)}`);
  }
  return { checked: true, traceId: raw.trace_id || null };
}

/** 落一条送检台账（upload 与短视频发布共用） */
function recordModeration({ userId, taskId, logId, kind, objectKey, mediaUrl, traceId, status, detail }) {
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO media_moderation
      (user_id, task_id, log_id, kind, object_key, media_url, trace_id, status, detail_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId, taskId || null, logId || null, kind, objectKey || null, mediaUrl || null,
    traceId || null, status, detail ? JSON.stringify(detail) : null, now, now
  );
  return info.lastInsertRowid;
}

/**
 * 把微信推送回来的审核结果写回台账
 * @param {string} traceId
 * @param {'pass'|'review'|'risky'|'error'} suggest
 */
function applyModerationResult(traceId, suggest, detail) {
  const status = ['pass', 'review', 'risky', 'error'].includes(suggest) ? suggest : 'error';
  const now = Date.now();
  const info = db.prepare(
    'UPDATE media_moderation SET status = ?, detail_json = ?, updated_at = ? WHERE trace_id = ?'
  ).run(status, detail ? JSON.stringify(detail) : null, now, traceId);
  // 同步媒体台账的审核状态（短视频发布时按 key 反查）
  const row = db.prepare('SELECT object_key FROM media_moderation WHERE trace_id = ? LIMIT 1').get(traceId);
  if (row && row.object_key) {
    db.prepare('UPDATE media_assets SET moderation = ? WHERE key = ?').run(status, row.object_key);
  }
  return info.changes;
}

module.exports = { enabled, configured, getAccessToken, msgSecCheck, mediaCheckAsync, recordModeration, applyModerationResult };
