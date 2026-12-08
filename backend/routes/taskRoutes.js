// ============================================================================
// 学员任务路由：卡点判定 / 专家求助 / 过程留痕 / 成果提交 / AI 预审
// 所有接口要求登录；留痕与提交强校验归属（req.user.id），杜绝代提交
// 课题规则 TASK_RULES 只存在于服务端 —— 现在是真正的服务端，而非 Electron 内嵌
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const { db } = require('../db');
const { requireAuth, requireGuardianConsent } = require('../middleware/auth');
const { appendEvidence, evidenceBadge } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');
const { checkMediaModeration, bindModerationToTask } = require('../lib/moderationGate');
const contentSecurity = require('../lib/contentSecurity');
// 交付版架构 v2：旧接口的关键动作也要汇入同一个 Work 的事件流，不产生第二套事实源
const wm = require('../lib/workMachine');

const router = express.Router();

const REQUIRED_LOG_STEPS = 4;   // 最终提交所需留痕步骤数
const VIDEO_MIN_SEC = 30;
const VIDEO_MAX_SEC = 90;

function isStr(v, max = 512) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

/** 从本站媒体地址解析对象键（只认 /api/uploads/ 前缀，杜绝外链与冒用） */
function keyFromUrl(u) {
  const m = String(u || '').match(/\/api\/uploads\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// POST /api/task/evaluate-obstacle 已删除：
// 原设计是"卡点判定 + 隐蔽抗压画像"，但没有任何前端调用点，TASK_RULES 也只是
// 8 条写死的阈值。留着一个能写 insight_events 的接口，只会被人拿去刷脏数据。
// 若要做真正的卡点分析，应该在客户端上报时由服务端统一判定，而不是单开一个接口。

// 1. 专家求助（脱敏工单）
router.post('/task/request-expert', requireAuth, (req, res) => {
  const { taskId, issueDesc } = req.body || {};
  if (!isStr(taskId, 64) || !isStr(issueDesc, 2000)) {
    return res.status(400).json({ error: '参数不完整' });
  }
  const ticketId = `TICKET-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  db.prepare('INSERT INTO support_tickets (user_id, task_id, issue_desc, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, taskId, issueDesc, 'pending', Date.now());
  res.json({
    ticketId,
    status: 'pending',
    message: '求助已发送至研迹智库，专家将通过安全通信信道与您联系。'
  });
});

// 3. 过程留痕（含未成年人影像，须已获监护人同意）
router.post('/task/process-log', requireAuth, requireGuardianConsent, async (req, res) => {
  const { taskId, stepId, photoUrl, videoUrl, note } = req.body || {};
  let videoDuration = parseInt(req.body?.videoDuration, 10);
  if (!isStr(taskId, 64) || !isStr(stepId, 64) || !isStr(note, 2000)) {
    return res.status(400).json({ error: '留痕记录不完整' });
  }
  if (!isStr(photoUrl) || !isStr(videoUrl) || !/^https?:\/\//.test(photoUrl) || !/^https?:\/\//.test(videoUrl)) {
    return res.status(400).json({ error: '媒体地址必须为合法 URL' });
  }

  // 媒体必须是本人上传过的本站文件：旧版只校验 URL 前缀，随便贴一条他人视频也能算留痕
  const photoKey = keyFromUrl(photoUrl);
  const videoKey = keyFromUrl(videoUrl);
  if (!photoKey || !videoKey) {
    return res.status(400).json({ error: '照片与视频必须先经本站上传' });
  }
  const photoAsset = db.prepare('SELECT user_id, kind FROM media_assets WHERE key = ?').get(photoKey);
  const videoAsset = db.prepare('SELECT user_id, kind, duration_sec, duration_checked FROM media_assets WHERE key = ?').get(videoKey);
  if (!photoAsset || photoAsset.user_id !== req.user.id || photoAsset.kind !== 'photo') {
    return res.status(403).json({ error: '照片不是本人上传的媒体' });
  }
  if (!videoAsset || videoAsset.user_id !== req.user.id || videoAsset.kind !== 'video') {
    return res.status(403).json({ error: '视频不是本人上传的媒体' });
  }
  // 服务端探测到真实时长时以它为准（前端上报的 videoDuration 只是兜底）
  if (videoAsset.duration_checked && videoAsset.duration_sec != null) {
    videoDuration = Math.round(videoAsset.duration_sec);
  }
  if (!Number.isInteger(videoDuration) || videoDuration < VIDEO_MIN_SEC || videoDuration > VIDEO_MAX_SEC) {
    return res.status(400).json({ error: `过程视频时长需在 ${VIDEO_MIN_SEC}s - ${VIDEO_MAX_SEC}s 之间` });
  }

  // 文字内容安全（CONTENT_SECURITY=1 时生效；risky 直接拒绝，接口异常不卡用户）
  if (contentSecurity.enabled()) {
    try {
      const c = await contentSecurity.msgSecCheck({ content: note, openid: req.user.openid, scene: 1 });
      if (c.checked && !c.pass) {
        return res.status(422).json({ error: '实验记录未通过内容安全检查，请修改后重试', code: 'CONTENT_BLOCKED' });
      }
    } catch (e) {
      console.warn('[process-log] 文本送检失败（放行并记录）:', e.message);
    }
  }

  // 🔐 业务写与存证链必须在同一事务里：任一条失败都整体回滚，不留「有记录没存证」
  let ev = null;
  let logId = null;
  withTransaction(() => {
    const info = db.prepare(
      'INSERT INTO process_logs (user_id, task_id, step_id, photo_url, video_url, video_duration, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(req.user.id, taskId, stepId, photoUrl, videoUrl, videoDuration, note, Date.now());
    logId = info.lastInsertRowid;
    ev = appendEvidence(req.user.id, taskId, 'LOG', { stepId, photoUrl, videoUrl, videoDuration, note });
  });
  // 上传时还不知道要用于哪个课题，留痕落库后把审核台账补上归属（供预审门闸汇总）
  bindModerationToTask(req.user.id, taskId, [photoUrl, videoUrl], logId);

  wm.syncFromLegacy({ userId: req.user.id, taskId, action: 'LOG', payload: { stepId, videoDuration }, evidenceHash: ev.hash });
  res.json({ status: 'success', message: '留痕已入库并完成哈希存证', logId, evidenceId: ev.evidenceId, evidenceHash: ev.hash.slice(0, 16) });
});

// 4. 最终成果提交（校验本人留痕完整性；生成档案前须已获监护人同意）
router.post('/task/submit-final', requireAuth, requireGuardianConsent, (req, res) => {
  const { taskId } = req.body || {};
  if (!isStr(taskId, 64)) return res.status(400).json({ error: '参数不完整' });
  const row = db.prepare('SELECT COUNT(*) AS n FROM process_logs WHERE user_id = ? AND task_id = ?')
    .get(req.user.id, taskId);
  if (row.n < REQUIRED_LOG_STEPS) {
    return res.status(403).json({ error: `成长档案履约缺失：需完成 ${REQUIRED_LOG_STEPS} 个步骤的本人留痕（当前 ${row.n}）` });
  }
  const now = Date.now();
  // 🔐 档案创建与 SUBMIT 节点同事务提交
  withTransaction(() => {
    db.prepare(`
      INSERT INTO dossiers (user_id, task_id, status, created_at) VALUES (?, ?, 'DRAFT', ?)
      ON CONFLICT(user_id, task_id) DO NOTHING
    `).run(req.user.id, taskId, now);
    const ev = appendEvidence(req.user.id, taskId, 'SUBMIT', { submittedAt: now });
    wm.syncFromLegacy({ userId: req.user.id, taskId, action: 'SUBMIT', toStatus: 'SUBMITTED', evidenceHash: ev.hash });
  });
  res.json({ status: 'success', message: '留痕校验通过，档案已创建，请继续完成视频 AI 预审' });
});

// 6. 查询本人某课题的留痕进度（做题工作台回显用，只返回本人数据）
router.get('/task/logs', requireAuth, (req, res) => {
  const taskId = String(req.query.taskId || '');
  if (!taskId) return res.status(400).json({ error: '缺少 taskId' });
  const rows = db.prepare(
    'SELECT id, task_id, step_id, photo_url, video_url, video_duration, note, created_at FROM process_logs WHERE user_id = ? AND task_id = ? ORDER BY created_at ASC'
  ).all(req.user.id, taskId);
  res.json({ data: rows });
});

// 7. 选题落库（确认选题 → 学习看板）。重复选题幂等
router.post('/topic/enroll', requireAuth, (req, res) => {
  const taskId = String((req.body || {}).taskId || '');
  if (!taskId) return res.status(400).json({ error: '缺少 taskId' });
  // 领题 = 创建唯一 Work（含困难节点与提示梯度），旧页面与新页面看到的是同一件作品
  let work = null;
  try { work = wm.createWork({ userId: req.user.id, taskId, actorRole: req.user.role }).work; }
  catch (e) { return res.status(400).json({ error: e.message }); }
  db.prepare(
    'INSERT OR IGNORE INTO enrollments (user_id, task_id, status, created_at) VALUES (?, ?, ?, ?)'
  ).run(req.user.id, taskId, 'active', Date.now());
  const row = db.prepare('SELECT id, task_id, status, created_at FROM enrollments WHERE user_id = ? AND task_id = ?')
    .get(req.user.id, taskId);
  res.json({ status: 'success', enrollment: row, workId: work?.id, workNo: work?.work_no });
});

// 8. 我的选题列表（学习看板数据源）
router.get('/topic/my-enrollments', requireAuth, (req, res) => {
  const rows = db.prepare(
    'SELECT id, task_id, status, created_at FROM enrollments WHERE user_id = ? ORDER BY created_at DESC'
  ).all(req.user.id);
  res.json({ data: rows });
});

// 5. 视频 AI 预审 → 入专家抽检池
//
// 旧实现是 `if (!req.body.hardwareClosedLoop) return 422`：任何人带一个 true
// 就能跳过预审直接进专家池，而且不写 AI_PASS 存证节点，链上是断的。
// 现在改为「服务端规则判定」——客户端传什么都不影响结果：
//   ① 档案存在且仍是 DRAFT（防重复预审刷状态）
//   ② 至少 REQUIRED_LOG_STEPS 条本人留痕，且每条视频真实时长在区间内
//      （时长优先取上传时探测的容器元数据，不信 process_logs 里的客户端值）
//   ③ 媒体内容安全门闸（risky 拒绝；pending 默认放行，可用环境变量收紧）
//   ④ 状态变更 + AI_PASS 存证同事务
// 真正的视频内容审核接入后，把 ②③ 换成审核结论即可，接口形状不变。
router.post('/task/validate-video', requireAuth, requireGuardianConsent, (req, res) => {
  const { taskId } = req.body || {};
  if (!isStr(taskId, 64)) return res.status(400).json({ error: '参数不完整' });

  const dossier = db.prepare('SELECT * FROM dossiers WHERE user_id = ? AND task_id = ?').get(req.user.id, taskId);
  if (!dossier) {
    return res.status(403).json({ error: '请先完成过程留痕并提交最终成果' });
  }
  if (dossier.status !== 'DRAFT') {
    return res.status(409).json({ error: '档案状态不允许重复预审', status: dossier.status });
  }

  // 逐条核对留痕：视频必须是本人上传、时长在 30-90s 区间
  const logs = db.prepare(
    'SELECT id, video_url, video_duration FROM process_logs WHERE user_id = ? AND task_id = ? ORDER BY id ASC'
  ).all(req.user.id, taskId);
  let qualified = 0;
  for (const log of logs) {
    const key = keyFromUrl(log.video_url);
    if (!key) continue;
    const asset = db.prepare('SELECT user_id, duration_sec, duration_checked FROM media_assets WHERE key = ?').get(key);
    if (!asset || asset.user_id !== req.user.id) continue;
    const dur = asset.duration_checked && asset.duration_sec != null
      ? Math.round(asset.duration_sec)
      : log.video_duration;
    if (dur >= VIDEO_MIN_SEC && dur <= VIDEO_MAX_SEC) qualified += 1;
  }
  if (qualified < REQUIRED_LOG_STEPS) {
    return res.status(422).json({
      error: `留痕不足或视频时长不合格，无法通过预审（合格 ${qualified}/${REQUIRED_LOG_STEPS} 条）`,
      code: 'LOGS_NOT_QUALIFIED',
      qualified,
      required: REQUIRED_LOG_STEPS
    });
  }

  // 内容安全门闸：有 risky 影像的档案不能进专家池
  const gate = checkMediaModeration(req.user.id, taskId);
  if (!gate.ok) {
    return res.status(422).json({ error: gate.message, code: gate.code, moderation: gate.summary });
  }

  const now = Date.now();
  withTransaction(() => {
    db.prepare("UPDATE dossiers SET status = 'AI_PASSED' WHERE id = ?").run(dossier.id);
    const ev = appendEvidence(req.user.id, taskId, 'AI_PASS', {
      dossierId: dossier.id,
      passedAt: now,
      rule: 'server-side:logs+video-duration+moderation',
      qualifiedLogs: qualified,
      moderation: gate.summary
    });
    wm.syncFromLegacy({ userId: req.user.id, taskId, action: 'AI_PASS', toStatus: 'AI_PASSED', evidenceHash: ev.hash });
  });

  res.json({
    status: 'AI_PASSED',
    message: '已通过服务端预审，进入专家抽检池',
    qualifiedLogs: qualified,
    moderation: gate.summary
  });
});

module.exports = router;
