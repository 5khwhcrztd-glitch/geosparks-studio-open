// ============================================================================
// 媒体审核门闸：进专家池（AI 预审）之前，先看这个课题的影像有没有「安全风险」
//
// 策略（可配置）：
//   risky  > 0                        → 一律拒绝（红线，没有商量余地）
//   review > 0 且 BLOCK_REVIEW=1      → 拒绝，等人工复审
//   pending> 0 且 ALLOW_PENDING=0     → 拒绝，等检测回来
//   CONTENT_SECURITY=1 且无任何送检行  → REQUIRE_ROWS=1 时拒绝（说明绕过了上传接口）
//
// 上线初期建议：ALLOW_PENDING=1（别让微信接口抖动卡死学生），REQUIRE_ROWS=0
// 稳定后收紧：ALLOW_PENDING=0，REQUIRE_ROWS=1
// ============================================================================
const { db } = require('../db');

function summaryOf(userId, taskId) {
  const rows = db.prepare(
    'SELECT status, COUNT(*) AS n FROM media_moderation WHERE user_id = ? AND task_id = ? GROUP BY status'
  ).all(userId, taskId);
  const summary = { pending: 0, pass: 0, risky: 0, review: 0, error: 0, not_configured: 0, total: 0 };
  for (const r of rows) {
    summary[r.status] = r.n;
    summary.total += r.n;
  }
  return summary;
}

function checkMediaModeration(userId, taskId) {
  const summary = summaryOf(userId, taskId);
  const allowPending = process.env.MODERATION_ALLOW_PENDING !== '0';

  if (process.env.CONTENT_SECURITY === '1' && summary.total === 0 && process.env.MODERATION_REQUIRE_ROWS === '1') {
    return { ok: false, code: 'MODERATION_MISSING', message: '影像尚未提交内容安全检测，请重新上传后再预审', summary };
  }
  if (summary.risky > 0) {
    return { ok: false, code: 'MEDIA_RISKY', message: '存在未通过内容安全的影像，请删除或重新上传后再预审', summary };
  }
  if (summary.review > 0 && process.env.MODERATION_BLOCK_REVIEW === '1') {
    return { ok: false, code: 'MEDIA_IN_REVIEW', message: '部分影像正在人工复审，请稍后再试', summary };
  }
  if (!allowPending && summary.pending > 0) {
    return { ok: false, code: 'MEDIA_PENDING', message: '影像安全检测进行中，请稍后再试', summary };
  }
  return { ok: true, summary };
}

/**
 * 留痕落库后，把上传时还不存在的 taskId / logId 回填到审核台账。
 * 上传接口通常不知道学生要把它用在哪个课题，所以只能在这里补。
 */
function bindModerationToTask(userId, taskId, urls, logId) {
  const keys = [];
  for (const u of urls || []) {
    if (typeof u !== 'string') continue;
    const m = u.match(/\/api\/uploads\/([^?#]+)/);
    if (m) keys.push(decodeURIComponent(m[1]));
  }
  if (!keys.length) return 0;
  let n = 0;
  const stmt = db.prepare(
    'UPDATE media_moderation SET task_id = ?, log_id = ?, updated_at = ? WHERE user_id = ? AND object_key = ? AND task_id IS NULL'
  );
  for (const k of keys) n += stmt.run(taskId, logId || null, Date.now(), userId, k).changes || 0;
  return n;
}

module.exports = { checkMediaModeration, bindModerationToTask, summaryOf };
