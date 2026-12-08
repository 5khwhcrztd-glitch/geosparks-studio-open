// ============================================================================
// 研迹 · Work 统一接口层（交付版架构 v2）
//
// 五个模块（任务台/提交台/签字台/记录册/核验台）全部读写同一个 Work，
// 每次动作都经 workMachine 守卫 + 写 work_events，页面之间靠 workId 串联。
// 旧接口（/api/task/* 等）继续可用，由 syncFromLegacy 汇入同一条事件流。
//
// 关键设计：核验回执不追加 evidence_chain 节点。
//   验真编号是「链头指纹」，若核验时再写节点，链头漂移会让已发到学校的
//   PDF 二维码当场失效 —— 这是信任闭环最容易自相矛盾的一处。
//   回执只落 verification_receipts + work_events（带 badge 快照），
//   验真页据此显示「已被外部核对 N 次」，链本身保持冻结。
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const wm = require('../lib/workMachine');
const { requireAuth, requireRole, requireGuardianConsent } = require('../middleware/auth');
const { appendEvidence, verifyChain, evidenceBadge } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');
const { checkMediaModeration, bindModerationToTask } = require('../lib/moderationGate');
const pr = require('../lib/processRecords');
const contentSecurity = require('../lib/contentSecurity');

const router = express.Router();
const VIDEO_MIN_SEC = 30;
const VIDEO_MAX_SEC = 90;

const isStr = (v, max = 512) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const keyFromUrl = (u) => {
  const m = String(u || '').match(/\/api\/uploads\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};
const fail = (res, e) => res.status(e.status || 400).json({ error: e.error, code: e.code, detail: e.detail });
const ensureWork = (req, res, stages, action) => {
  const rawId = (req.body || {}).workId || req.query.workId || req.params.workId;
  const work = rawId
    ? wm.getWork(Number(rawId), req.user.id)
    : wm.currentWork(req.user.id);
  const bad = wm.requireStage(work, stages, action);
  if (bad) { fail(res, bad); return null; }
  return work;
};

// ---------------------------------------------------------------------------
// 读：一次请求给出 Work 全貌（任务台/提交台/记录册/我的 共用）
// ---------------------------------------------------------------------------
router.get('/work/current', requireAuth, (req, res) => {
  let work = req.query.workId ? wm.getWork(Number(req.query.workId), req.user.id) : wm.currentWork(req.user.id);
  // 历史数据对齐：老库有 enrollment 却没有 works 行时，按已有事实补一个 Work
  if (!work) {
    const e = db.prepare('SELECT task_id FROM enrollments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(req.user.id);
    if (e) work = wm.reconcile(req.user.id, e.task_id);
  }
  if (!work) return res.json({ data: null, hint: '还没有领取课题，请先到课题库领题' });
  res.json({ data: wm.snapshot(work) });
});

// 五闭环健康度（给「我的」页与走查报告）
router.get('/work/summary', requireAuth, (req, res) => {
  const work = wm.currentWork(req.user.id);
  if (!work) return res.json({ data: null });
  res.json({ data: wm.snapshot(work).summary });
});

// 全链路时间线（可回放给合伙人看）
router.get('/work/timeline', requireAuth, (req, res) => {
  const work = wm.getWork(Number(req.query.workId), req.user.id) || wm.currentWork(req.user.id);
  if (!work) return res.status(404).json({ error: '没有找到作品' });
  res.json({ data: wm.snapshot(work).timeline });
});

// ---------------------------------------------------------------------------
// ① 任务台：领题（唯一创建 Work 的入口）
// ---------------------------------------------------------------------------
router.post('/work/claim', requireAuth, (req, res) => {
  const taskId = String((req.body || {}).taskId || '');
  try {
    const { work, created } = wm.createWork({ userId: req.user.id, taskId, actorRole: req.user.role });
    // 领题即留下第一条过程：学生什么都不写，时间线也不是空的。
    // 系统事件与学生自己的动作在时间线里分开标注，判断权仍在采信方。
    try {
      if (created) pr.write({ work, source: 'system', kind: 'claim', content: work.title || '领题' });
    } catch { /* 留痕失败不阻断领题 */ }
    res.json({ status: 'success', created, data: wm.snapshot(work) });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

// 制作启动：CLAIMED → BUILDING
router.post('/work/build/start', requireAuth, (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED'], '启动制作');
  if (!work) return;
  try {
    pr.write({ work, source: 'system', kind: 'build_start', content: work.title || '开始做' });
  } catch { /* 留痕失败不阻断制作 */ }
  const r = wm.transition({ work, to: 'BUILDING', action: 'BUILD_START', payload: { workNo: work.work_no } });
  if (!r.ok) return fail(res, { ...r, status: 409 });
  res.json({ status: 'success', data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

// ---------------------------------------------------------------------------
// ①½ 过程记录（核心）：课题不同 → 过程不同，这里只负责「知道发生了」并留痕
//
// 六类来源：student 本人 / library 资料库与互联网 / ai 辅助 / mentor 科学家与博士 /
// discussion 讨论 / system 系统感知。所有来源写同一张表，每条挂证据链指纹。
// 不规定顺序、不判达标、不给分，判断权在家长与用人单位。
// ---------------------------------------------------------------------------
const commitRecord = (res, work, args) => {
  try { return pr.write({ work, ...args }); }
  catch (e) { res.status(e.status || 400).json({ error: e.message, code: e.code || 'RECORD_FAILED' }); return null; }
};

// AI 辅助适配器：默认接题库自带的提示阶梯（真实存在的能力，不冒充大模型）。
// 配好 AI_ADAPTER_URL 后切到外部模型，问答原文与来源仍照常落到过程记录里。
async function aiAssist({ work, question, nodeId }) {
  if (process.env.AI_ADAPTER_URL) {
    try {
      const r = await fetch(process.env.AI_ADAPTER_URL, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ workId: work.id, taskId: work.task_id, nodeId, question })
      });
      const j = await r.json();
      if (j && typeof j.answer === 'string' && j.answer.trim()) {
        return { text: j.answer.trim().slice(0, 2000), provider: 'configured' };
      }
    } catch (e) { console.warn('[ai] 适配器不可用，回退题库提示：', e.message); }
  }
  const used = db.prepare("SELECT COUNT(*) n FROM work_events WHERE work_id = ? AND action = 'HINT'").get(work.id).n;
  const level = Math.min(4, used + 1);
  const node = nodeId ? db.prepare('SELECT id FROM work_nodes WHERE id = ? AND work_id = ?').get(nodeId, work.id) : null;
  const hint = node
    ? db.prepare('SELECT content FROM hint_ladders WHERE work_id = ? AND node_id = ? AND level = ?').get(work.id, node.id, level)
    : null;
  return {
    text: hint?.content || '先写下你预期会看到什么，再动手验证一次，把实际结果如实记下来。',
    provider: 'hint_ladders'
  };
}

// 学生主动记：一句观察 / 一张图 / 一个链接，随时可记，不设前置条件
router.post('/work/process/record', requireAuth, (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING', 'PAUSED'], '记下这一过程');
  if (!work) return;
  const { nodeId, content, refUrl, refTitle, media } = req.body || {};
  const text = String(content || '').trim();
  const medias = Array.isArray(media) ? media.slice(0, 6) : [];
  if (!text && medias.length === 0) return res.status(400).json({ error: '写一句或附一张图' });
  if (text && !isStr(text, 2000)) return res.status(400).json({ error: '记录内容过长或为空' });
  const node = nodeId ? db.prepare('SELECT id FROM work_nodes WHERE id = ? AND work_id = ?').get(Number(nodeId), work.id) : null;
  if (nodeId && !node) return res.status(404).json({ error: '阶段不存在' });
  const rec = commitRecord(res, work, {
    nodeId: node ? node.id : null, actorId: req.user.id, actorRole: 'student',
    source: 'student', kind: medias.length ? 'media' : 'note', content: text,
    refUrl: refUrl || null, refTitle: refTitle || null, media: medias
  });
  if (!rec) return;
  res.json({ status: 'success', record: rec, data: wm.snapshot(work) });
});

// 资料查询：互联网检索词或资料库具体资源都留痕，附 sha256 摘要便于日后核对
router.post('/work/process/resource', requireAuth, (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING', 'PAUSED'], '记下查过的资料');
  if (!work) return;
  const { nodeId, refUrl, refTitle, refId, keyword, note } = req.body || {};
  const q = String(keyword || '').trim();
  const url = String(refUrl || '').trim();
  if (!q && !url) return res.status(400).json({ error: '缺少检索词或资料链接' });
  if (url && !/^https?:\/\//.test(url)) return res.status(400).json({ error: '资料链接不合法' });
  const digest = crypto.createHash('sha256').update(`${url}|${q}|${refTitle || ''}`).digest('hex').slice(0, 16);
  const node = nodeId ? db.prepare('SELECT id FROM work_nodes WHERE id = ? AND work_id = ?').get(Number(nodeId), work.id) : null;
  const rec = commitRecord(res, work, {
    nodeId: node ? node.id : null, actorId: req.user.id, actorRole: 'student',
    source: 'library', kind: url ? 'resource' : 'lookup',
    content: String(note || refTitle || q || url).slice(0, 2000),
    refUrl: url || null, refId: refId || digest, refTitle: refTitle || null
  });
  if (!rec) return;
  res.json({ status: 'success', record: rec, data: wm.snapshot(work) });
});

// AI 辅助：问答原文与来源一起留痕
router.post('/work/process/ai-chat', requireAuth, async (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING', 'PAUSED'], '向 AI 提问');
  if (!work) return;
  const question = String(req.body?.question || '').trim();
  const nodeId = Number(req.body?.nodeId) || null;
  if (!isStr(question, 1000)) return res.status(400).json({ error: '先把问题写清楚' });
  const answer = await aiAssist({ work, question, nodeId });
  const rec = commitRecord(res, work, {
    nodeId, actorId: req.user.id, actorRole: 'student',
    source: 'ai', kind: 'ai_chat',
    content: `问：${question}\n答：${answer.text}`, refId: answer.provider
  });
  if (!rec) return;
  res.json({ status: 'success', answer: answer.text, provider: answer.provider, record: rec, data: wm.snapshot(work) });
});

// 讨论：和同学 / 家长 / 同伴的一句交流也算过程，带内容安全闸门
router.post('/work/process/discuss', requireAuth, async (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING', 'PAUSED'], '参与讨论');
  if (!work) return;
  const content = String(req.body?.content || '').trim();
  const nodeId = Number(req.body?.nodeId) || null;
  if (!isStr(content, 1000)) return res.status(400).json({ error: '写一句要说的' });
  if (contentSecurity.enabled()) {
    try {
      const c = await contentSecurity.msgSecCheck({ content, openid: req.user.openid || '', scene: 3 });
      if (c.checked && !c.pass) return res.status(422).json({ error: '内容未通过安全检查', code: 'CONTENT_BLOCKED' });
    } catch (e) { console.warn('[discuss] 送检失败（放行并记录）：', e.message); }
  }
  const rec = commitRecord(res, work, {
    nodeId, actorId: req.user.id, actorRole: 'student',
    source: 'discussion', kind: 'discussion', content
  });
  if (!rec) return;
  res.json({ status: 'success', record: rec, data: wm.snapshot(work) });
});

// 导师回复：科学家 / 海归博士对某次求助的回答，作为第三方内容进入同一条记录流
router.post('/work/process/mentor-reply', requireAuth, requireRole('expert'), (req, res) => {
  const work = wm.getWorkById(Number(req.body?.workId));
  if (!work) return res.status(404).json({ error: '作品不存在' });
  const content = String(req.body?.content || '').trim();
  if (!isStr(content, 2000)) return res.status(400).json({ error: '回复内容为空或过长' });
  const rec = commitRecord(res, work, {
    actorId: req.user.id, actorRole: 'expert', source: 'mentor', kind: 'mentor_reply',
    content, refId: req.body?.recordId ? String(req.body.recordId) : null
  });
  if (!rec) return;
  res.json({ status: 'success', record: rec, data: wm.snapshot(work) });
});

// 导师待答：做题过程中学生写下的求助，按「还没有后续回复」筛出
router.get('/work/process/mentor-requests', requireAuth, requireRole('expert'), (req, res) => {
  const rows = db.prepare(`
    SELECT r.id, r.work_id, r.content, r.created_at, w.title, w.status
    FROM process_records r JOIN works w ON w.id = r.work_id
    WHERE r.kind = 'mentor_request'
      AND NOT EXISTS (
        SELECT 1 FROM process_records x
        WHERE x.work_id = r.work_id AND x.kind = 'mentor_reply' AND x.id > r.id
      )
    ORDER BY r.id DESC LIMIT 50
  `).all();
  res.json({ data: rows });
});

// 只读：给成果页 / 核验页按来源拉全部原始记录
router.get('/work/process/records', requireAuth, (req, res) => {
  const work = req.query.workId
    ? wm.getWork(Number(req.query.workId), req.user.id)
    : wm.currentWork(req.user.id);
  if (!work) return res.json({ data: [] });
  res.json({ data: pr.forSnapshot(work.id) });
});

// ---------------------------------------------------------------------------
// ② 提交台：困难节点 / 提示梯度 / 行为五分类 / 过程留痕 / 提交 / 预审
// ---------------------------------------------------------------------------
router.post('/work/node/hint', requireAuth, (req, res) => {
  const work = ensureWork(req, res, ['BUILDING'], '查看提示');
  if (!work) return;
  const nodeId = Number((req.body || {}).nodeId);
  const level = Number((req.body || {}).level);
  const node = db.prepare('SELECT * FROM work_nodes WHERE id = ? AND work_id = ?').get(nodeId, work.id);
  if (!node) return res.status(404).json({ error: '困难节点不存在' });
  const hint = db.prepare('SELECT * FROM hint_ladders WHERE work_id = ? AND node_id = ? AND level = ?')
    .get(work.id, node.id, level);
  if (!hint) return res.status(404).json({ error: '该级提示不存在（只允许 L1–L4）' });
  db.prepare("UPDATE work_nodes SET status = CASE WHEN status = 'pending' THEN 'active' ELSE status END WHERE id = ?").run(node.id);
  wm.emit({ work, action: 'HINT', payload: { nodeKey: node.node_key, level, content: hint.content } });
  // 系统感知：读过一条提示就是一段真实过程，自动落一条记录，学生不必再点一次「记录」
  try {
    pr.write({ work, nodeId: node.id, actorId: req.user.id, actorRole: 'student',
               source: 'ai', kind: 'hint', content: hint.content, refId: `L${level}`, emitEvent: false });
  } catch (e) { console.warn('[process] 提示留痕失败：', e.message); }
  res.json({ status: 'success', hint: { level: hint.level, content: hint.content }, note: '提示只给下一步该验证什么，不直接给答案' });
});

router.post('/work/node/behavior', requireAuth, (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING', 'PAUSED'], '记录解决问题的方式');
  if (!work) return;
  const { kind, note } = req.body || {};
  const nodeId = Number((req.body || {}).nodeId) || null;
  if (!wm.BEHAVIOR_KINDS.includes(kind)) {
    return res.status(400).json({ error: `行为分类必须是 ${wm.BEHAVIOR_KINDS.join(' / ')}` });
  }
  if (note && !isStr(note, 1000)) return res.status(400).json({ error: '说明过长或格式不正确' });
  if (kind === 'abandon' && !isStr(note, 1000)) {
    return res.status(400).json({ error: '放弃 / 暂停必须写明理由，理由本身会进入过程留痕', code: 'REASON_REQUIRED' });
  }
  const node = nodeId ? db.prepare('SELECT * FROM work_nodes WHERE id = ? AND work_id = ?').get(nodeId, work.id) : null;
  if (nodeId && !node) return res.status(404).json({ error: '困难节点不存在' });
  withTransaction(() => {
    db.prepare('INSERT INTO behavior_logs (work_id, node_id, kind, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(work.id, node ? node.id : null, kind, String(note || '').trim(), Date.now());
    if (node) {
      const nextStatus = kind === 'abandon' ? 'abandoned' : 'done';
      db.prepare('UPDATE work_nodes SET status = ? WHERE id = ?').run(nextStatus, node.id);
      const next = db.prepare('SELECT * FROM work_nodes WHERE work_id = ? AND status = ? ORDER BY sort ASC LIMIT 1')
        .get(work.id, 'pending');
      if (next && nextStatus === 'done') db.prepare("UPDATE work_nodes SET status = 'active' WHERE id = ?").run(next.id);
    }
    wm.emit({ work, action: 'BEHAVIOR', payload: { nodeKey: node?.node_key || null, kind, label: wm.BEHAVIOR_LABELS[kind], note } });
    // 系统感知：查资料 / 问 AI / 求教 / 独立解决 / 暂停，都按真实来源进过程流
    try {
      pr.write({ work, nodeId: node ? node.id : null, actorId: req.user.id, actorRole: 'student',
                 source: pr.sourceOfBehavior(kind), kind: pr.kindOfBehavior(kind),
                 content: String(note || ''), emitEvent: false });
    } catch (e) { console.warn('[process] 行为留痕失败：', e.message); }
  });
  res.json({ status: 'success', data: wm.snapshot(work) });
});

// 过程留痕：与 /api/task/process-log 同规则（本人媒体 + 真实时长 + 内容安全），
// 额外把 work_events、存证节点、process_logs.work_id 一次性写齐。
router.post('/work/log', requireAuth, requireGuardianConsent, async (req, res) => {
  const work = ensureWork(req, res, ['CLAIMED', 'BUILDING'], '添加过程留痕');
  if (!work) return;
  const { stepId, photoUrl, videoUrl, note } = req.body || {};
  let videoDuration = parseInt(req.body?.videoDuration, 10);
  if (!isStr(stepId, 64) || !isStr(note, 2000)) return res.status(400).json({ error: '留痕记录不完整' });
  if (!/^https?:\/\//.test(String(photoUrl)) || !/^https?:\/\//.test(String(videoUrl))) {
    return res.status(400).json({ error: '媒体地址必须为合法 URL' });
  }
  const photoKey = keyFromUrl(photoUrl);
  const videoKey = keyFromUrl(videoUrl);
  if (!photoKey || !videoKey) return res.status(400).json({ error: '照片与视频必须先经本站上传' });
  const photoAsset = db.prepare('SELECT user_id, kind FROM media_assets WHERE key = ?').get(photoKey);
  const videoAsset = db.prepare('SELECT user_id, kind, duration_sec, duration_checked FROM media_assets WHERE key = ?').get(videoKey);
  if (!photoAsset || photoAsset.user_id !== req.user.id || photoAsset.kind !== 'photo') {
    return res.status(403).json({ error: '照片不是本人上传的媒体' });
  }
  if (!videoAsset || videoAsset.user_id !== req.user.id || videoAsset.kind !== 'video') {
    return res.status(403).json({ error: '视频不是本人上传的媒体' });
  }
  if (videoAsset.duration_checked && videoAsset.duration_sec != null) videoDuration = Math.round(videoAsset.duration_sec);
  if (!Number.isInteger(videoDuration) || videoDuration < VIDEO_MIN_SEC || videoDuration > VIDEO_MAX_SEC) {
    return res.status(400).json({ error: `过程视频时长需在 ${VIDEO_MIN_SEC}s - ${VIDEO_MAX_SEC}s 之间` });
  }

  let ev = null;
  let logId = null;
  withTransaction(() => {
    const info = db.prepare(`
      INSERT INTO process_logs (user_id, work_id, task_id, step_id, photo_url, video_url, video_duration, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, work.id, work.task_id, stepId, photoUrl, videoUrl, videoDuration, note, Date.now());
    logId = Number(info.lastInsertRowid);
    ev = appendEvidence(req.user.id, work.task_id, 'LOG', { workId: work.id, stepId, photoUrl, videoUrl, videoDuration, note });
    wm.emit({ work, action: 'LOG', payload: { stepId, note, videoDuration }, evidenceHash: ev.hash });
    // 本人上传的影像与文字，是判断方最看重的一段原始过程
    const logNode = db.prepare('SELECT id FROM work_nodes WHERE work_id = ? AND step_id = ?').get(work.id, stepId);
    try {
      pr.write({ work, nodeId: logNode ? logNode.id : null, actorId: req.user.id, actorRole: 'student',
                 source: 'student', kind: 'media', content: note,
                 media: [photoUrl, videoUrl], emitEvent: false });
    } catch (e) { console.warn('[process] 影像留痕失败：', e.message); }
  });
  bindModerationToTask(req.user.id, work.task_id, [photoUrl, videoUrl], logId);
  res.json({ status: 'success', logId, evidenceHash: ev.hash.slice(0, 16), data: wm.snapshot(work) });
});

router.post('/work/submit', requireAuth, requireGuardianConsent, (req, res) => {
  const work = ensureWork(req, res, ['BUILDING'], '提交作品');
  if (!work) return;
  const logs = db.prepare('SELECT COUNT(*) n FROM process_logs WHERE user_id = ? AND task_id = ?').get(req.user.id, work.task_id).n;
  const behaviors = db.prepare('SELECT COUNT(*) n FROM behavior_logs WHERE work_id = ?').get(work.id).n;
  // 门槛只问「有没有本人真实留痕」，不数条数、不判质量：质量交给签字人与采信方。
  // 兼容旧数据：老作品走 process_logs，新作品走 process_records。
  const hasRecord = pr.hasAnyRecord(work.id) || logs >= 1;
  if (!hasRecord) {
    return res.status(403).json({ error: '先记下一段真实过程，再提交', code: 'PROCESS_EMPTY' });
  }
  const now = Date.now();
  try {
    pr.write({ work, source: 'system', kind: 'submit', content: work.title || '提交' });
  } catch { /* 留痕失败不阻断提交 */ }
  withTransaction(() => {
    db.prepare(`INSERT INTO dossiers (user_id, work_id, task_id, status, created_at) VALUES (?, ?, ?, 'DRAFT', ?)
      ON CONFLICT(user_id, task_id) DO UPDATE SET work_id = excluded.work_id`)
      .run(req.user.id, work.id, work.task_id, now);
    const ev = appendEvidence(req.user.id, work.task_id, 'SUBMIT', { workId: work.id, submittedAt: now, logs, behaviors });
    wm.transition({ work, to: 'SUBMITTED', action: 'SUBMIT', payload: { logs, behaviors }, evidenceHash: ev.hash });
  });
  res.json({ status: 'success', message: '提交完成，等待完整性预审', data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

// AI 预审只验完整性，不评价值（U2）
router.post('/work/ai-pass', requireAuth, requireGuardianConsent, (req, res) => {
  const work = ensureWork(req, res, ['SUBMITTED'], '完整性预审');
  if (!work) return;
  const dossier = db.prepare('SELECT * FROM dossiers WHERE user_id = ? AND task_id = ?').get(req.user.id, work.task_id);
  if (!dossier) return res.status(403).json({ error: '请先提交作品' });
  const logs = db.prepare('SELECT video_url, video_duration FROM process_logs WHERE user_id = ? AND task_id = ?')
    .all(req.user.id, work.task_id);
  let qualified = 0;
  for (const log of logs) {
    const key = keyFromUrl(log.video_url);
    if (!key) continue;
    const asset = db.prepare('SELECT user_id, duration_sec, duration_checked FROM media_assets WHERE key = ?').get(key);
    if (!asset || asset.user_id !== req.user.id) continue;
    const dur = asset.duration_checked && asset.duration_sec != null ? Math.round(asset.duration_sec) : log.video_duration;
    if (dur >= VIDEO_MIN_SEC && dur <= VIDEO_MAX_SEC) qualified += 1;
  }
  // 只验「有影像时影像是否合格」，不要求凑够几条：过程多少由课题和学生决定。
  if (logs.length > 0 && qualified < 1) {
    return res.status(422).json({ error: '过程视频时长不合格', code: 'LOGS_NOT_QUALIFIED', qualified });
  }
  const gate = checkMediaModeration(req.user.id, work.task_id);
  if (!gate.ok) return res.status(422).json({ error: gate.message, code: gate.code, moderation: gate.summary });
  withTransaction(() => {
    db.prepare("UPDATE dossiers SET status = 'AI_PASSED', work_id = ? WHERE id = ?").run(work.id, dossier.id);
    const ev = appendEvidence(req.user.id, work.task_id, 'AI_PASS', {
      workId: work.id, rule: 'server-side:logs+duration+moderation', qualifiedLogs: qualified, moderation: gate.summary
    });
    wm.transition({ work, to: 'AI_PASSED', action: 'AI_PASS', payload: { qualified, rule: '只验完整性，不评价值' }, evidenceHash: ev.hash });
  });
  res.json({ status: 'success', qualifiedLogs: qualified, data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

// ---------------------------------------------------------------------------
// ③ 签字台：真人署名（只验真假，不评价值；签字人不得从被验收方取酬 U4）
// ---------------------------------------------------------------------------
router.post('/work/endorse', requireRole('expert'), (req, res) => {
  const workId = Number((req.body || {}).workId);
  const note = String((req.body || {}).note || '').trim();
  const work = wm.getWorkById(workId);
  const bad = wm.requireStage(work, ['AI_PASSED'], '真人署名');
  if (bad) return fail(res, bad);
  if (!isStr(note, 1000)) return res.status(400).json({ error: '请填写签字意见（只陈述核实到的事实）' });
  if (/优秀|评分|等级|推荐|录取|加分|升学|保送/i.test(note)) {
    return res.status(422).json({ error: '签字意见只验真假、不评价值，不得含评分、推荐或升学承诺', code: 'ENDORSE_VALUE_JUDGEMENT' });
  }
  const secret = process.env.EXPERT_SECRET;
  if (!secret || secret.length < 16) return res.status(503).json({ error: '服务端未配置 EXPERT_SECRET，无法签署' });
  const verifiedAt = Date.now();
  const signature = crypto.createHmac('sha256', secret)
    .update(`${work.id}|${work.work_no}|${req.user.id}|${verifiedAt}`).digest('hex');
  withTransaction(() => {
    db.prepare(`INSERT INTO dossiers (user_id, work_id, task_id, status, expert_id, endorsement_note, endorsement_sig, created_at, verified_at)
      VALUES (?, ?, ?, 'EXPERT_VERIFIED', ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, task_id) DO UPDATE SET status = 'EXPERT_VERIFIED', work_id = excluded.work_id,
        expert_id = excluded.expert_id, endorsement_note = excluded.endorsement_note,
        endorsement_sig = excluded.endorsement_sig, verified_at = excluded.verified_at`)
      .run(work.user_id, work.id, work.task_id, req.user.id, note, signature, verifiedAt, verifiedAt);
    const ev = appendEvidence(work.user_id, work.task_id, 'ENDORSE', {
      workId: work.id, expertId: req.user.id, signature, verifiedAt, note
    });
    wm.transition({ work, to: 'ENDORSED', action: 'ENDORSE', actorRole: 'expert', payload: { expertId: req.user.id, expertName: req.user.nickname, note }, evidenceHash: ev.hash });
  });
  res.json({ status: 'success', signature: signature.slice(0, 16), verifiedAt, data: wm.snapshot(work) });
});

// ---------------------------------------------------------------------------
// ④ 记录册：四个成果出口（只有 ENDORSED 之后开放）
// ---------------------------------------------------------------------------
router.post('/work/export', requireAuth, requireGuardianConsent, (req, res) => {
  const work = ensureWork(req, res, ['ENDORSED', 'EXPORTED', 'VERIFIED'], '生成成果出口材料');
  if (!work) return;
  const channel = String((req.body || {}).channel || '');
  const refNo = String((req.body || {}).refNo || '').trim();
  if (!wm.EXPORT_CHANNELS.includes(channel)) {
    return res.status(400).json({ error: `出口通道必须是 ${wm.EXPORT_CHANNELS.join(' / ')}` });
  }
  const exists = db.prepare('SELECT * FROM work_exports WHERE work_id = ? AND channel = ?').get(work.id, channel);
  if (exists) return res.json({ status: 'success', already: true, export: exists, data: wm.snapshot(work) });
  const firstExport = work.status === 'ENDORSED';
  const finalRef = refNo || `${wm.EXPORT_LABELS[channel]}-${work.work_no}-${String(Date.now()).slice(-6)}`;
  withTransaction(() => {
    db.prepare('INSERT INTO work_exports (work_id, channel, ref_no, status, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(work.id, channel, finalRef, 'issued', Date.now());
    let ev = null;
    if (firstExport) {
      // 只在首次出口时追加最后一个 PDF 节点并封链。此后任何出口、任何核验回执
      // 都不得再追加存证节点 —— 否则链头指纹变化，已发给学校的 PDF 二维码当场失效。
      ev = appendEvidence(work.user_id, work.task_id, 'PDF', {
        workId: work.id, channel, refNo: finalRef, note: '出口材料含验真二维码，不承诺包过'
      });
    }
    const frozenBadge = evidenceBadge(work.user_id, work.task_id).badge;
    const payload = { channel, label: wm.EXPORT_LABELS[channel], refNo: finalRef, badge: frozenBadge, chainFrozen: true };
    if (firstExport) {
      // 首次出口同时完成状态迁移，只写一条事件，避免时间线出现重复动作
      wm.transition({ work, to: 'EXPORTED', action: 'EXPORT', payload: { ...payload, firstChannel: channel }, evidenceHash: ev?.hash || null });
    } else {
      wm.emit({ work, action: 'EXPORT', payload });
    }
  });
  const badge = evidenceBadge(work.user_id, work.task_id).badge;
  res.json({ status: 'success', refNo: finalRef, badge, chainFrozen: true, data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

// ---------------------------------------------------------------------------
// ⑤ 核验台：被采信方核对 → 回执回写（公开接口，限流 + 整链校验）
// ---------------------------------------------------------------------------
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: '核验请求过于频繁，请稍后再试', code: 'VERIFY_RATE_LIMIT' }
});

/** 由验真编号反查 Work：链头指纹匹配 + 整链校验通过 */
function findWorkByBadge(badgeRaw) {
  const m = String(badgeRaw || '').toUpperCase().match(/^EVID-([0-9A-F]{4})-([0-9A-F]{4})$/);
  if (!m) return null;
  const prefix = `${m[1]}${m[2]}`;
  const heads = db.prepare("SELECT DISTINCT user_id, task_id, hash FROM evidence_chain WHERE UPPER(substr(hash,1,8)) = ?").all(prefix);
  for (const h of heads) {
    const last = db.prepare('SELECT hash FROM evidence_chain WHERE user_id = ? AND task_id = ? ORDER BY id DESC LIMIT 1')
      .get(h.user_id, h.task_id);
    if (!last || last.hash !== h.hash) continue;
    if (!verifyChain(h.user_id, h.task_id).valid) continue;
    const work = db.prepare('SELECT * FROM works WHERE user_id = ? AND task_id = ?').get(h.user_id, h.task_id);
    if (work) return { work, badge: String(badgeRaw).toUpperCase() };
  }
  return null;
}

router.post('/work/verification', verifyLimiter, (req, res) => {
  const { badge, verifierName, verifierType, result, note } = req.body || {};
  if (!isStr(badge, 32) || !isStr(verifierName, 120)) {
    return res.status(400).json({ error: '请提供验真编号与核验方名称' });
  }
  if (!['school', 'institution', 'parent', 'third_party'].includes(verifierType)) {
    return res.status(400).json({ error: '核验方类型不合法' });
  }
  const v = result === 'disputed' ? 'disputed' : 'confirmed';
  const found = findWorkByBadge(badge);
  if (!found) return res.status(404).json({ error: '未找到有效存证链，或该链校验未通过', code: 'BADGE_INVALID' });
  const { work } = found;
  if (!['EXPORTED', 'VERIFIED'].includes(work.status)) {
    return res.status(409).json({ error: '该作品尚未完成成果出口，暂不可被外部核验', code: 'WORK_STAGE_INVALID', current: work.status });
  }
  const now = Date.now();
  withTransaction(() => {
    db.prepare(`INSERT INTO verification_receipts (work_id, verifier_name, verifier_type, badge, result, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(work.id, verifierName, verifierType, found.badge, v, String(note || '').slice(0, 500), now);
    // 不追加 evidence_chain 节点：见文件头说明，防止 PDF 二维码因链头漂移失效
    wm.emit({ work, action: 'VERIFY', actorRole: 'verifier', payload: { verifierName, verifierType, result: v, badge: found.badge } });
    if (work.status === 'EXPORTED' && v === 'confirmed') {
      wm.transition({ work, to: 'VERIFIED', action: 'VERIFY', actorRole: 'verifier', payload: { verifierName, badge: found.badge } });
    }
  });
  const snapshot = wm.snapshot(wm.getWork(work.id, work.user_id));
  res.json({ status: 'success', verified: v === 'confirmed', workStatus: snapshot.work.status, receiptCount: snapshot.receipts.length });
});

// 核验回执列表（给「我的」与验真页展示，公开接口只回脱敏字段）
router.get('/work/receipts', verifyLimiter, (req, res) => {
  const rows = db.prepare(`SELECT id, work_id, verifier_type, result, created_at FROM verification_receipts
    WHERE badge = ? ORDER BY created_at ASC`).all(String(req.query.badge || '').toUpperCase());
  res.json({ data: rows, count: rows.length });
});

// ---------------------------------------------------------------------------
// 暂停 / 恢复：允许卡住、返工、失败，理由本身进留痕（宪法 ①）
// ---------------------------------------------------------------------------
router.post('/work/pause', requireAuth, (req, res) => {
  const work = wm.currentWork(req.user.id);
  const bad = wm.requireStage(work, wm.STATES, '暂停');
  if (bad) return fail(res, bad);
  const reason = String((req.body || {}).reason || '').trim();
  if (!isStr(reason, 500)) return res.status(400).json({ error: '暂停必须写明理由，理由会进入过程留痕' });
  const r = wm.pause(work, reason);
  if (!r.ok) return res.status(409).json({ error: r.error });
  res.json({ status: 'success', data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

router.post('/work/resume', requireAuth, (req, res) => {
  const work = wm.currentWork(req.user.id);
  if (!work) return res.status(404).json({ error: '没有找到作品' });
  const r = wm.resume(work);
  if (!r.ok) return res.status(409).json({ error: r.error });
  res.json({ status: 'success', data: wm.snapshot(wm.getWork(work.id, req.user.id)) });
});

// ---------------------------------------------------------------------------
// 旧路由兼容：/api/topic/enroll 等旧接口动作由 syncFromLegacy 汇入事件流。
// 这里额外暴露一个只读的聚合清单，供首页「我的作品」与走查报告使用。
// ---------------------------------------------------------------------------
router.get('/work/list', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM works WHERE user_id = ? ORDER BY updated_at DESC').all(req.user.id);
  res.json({ data: rows.map(w => ({ ...w, statusLabel: wm.STATE_LABELS[w.status] })) });
});

module.exports = router;
