// ============================================================================
// 技术孵化院路由 —— 商业复利飞轮的人才漏斗出口
//
// 定位：从"课题完成 + 专家背书"的存证数据中筛选优秀学生，入选孵化院
// （奖学金/导师/项目实践/成年后孵化优先权）。入选荣誉自动上存证链。
//
// 合规红线：未成年学生不持任何股权、不签经营性协议；孵化以奖学金、
// 资助与"成年后优先权"形式呈现；分佣等经营细节绝不出现在本接口。
// ============================================================================
const express = require('express');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { appendEvidence, evidenceBadge } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');

const router = express.Router();

const BENEFITS_ZH = [
  '研迹优秀技术奖：奖学金与荣誉证书（入选荣誉上存证链，永久可验）',
  '退休科学家 / 海归博士导师长期一对一指导',
  '真实科研项目与实验室实践名额优先推荐',
  '年满 18 岁后，孵化项目优先获得研迹人才基金支持'
];

function myMembership(userId) {
  const m = db.prepare(
    'SELECT id, task_id, note, status, created_at FROM incubator_members WHERE user_id = ?'
  ).get(userId);
  const verified = db.prepare(
    "SELECT COUNT(*) AS n FROM dossiers WHERE user_id = ? AND status = 'EXPERT_VERIFIED'"
  ).get(userId).n;
  return {
    member: !!m,
    status: m ? m.status : null,
    taskId: m ? m.task_id : null,
    note: m ? m.note : null,
    since: m ? new Date(m.created_at).toISOString() : null,
    verifiedTopics: verified,
    benefits: BENEFITS_ZH
  };
}

// GET /api/incubator/my —— 学生端：我的入选状态与权益
router.get('/incubator/my', requireAuth, (req, res) => {
  res.json({ data: myMembership(req.user.id) });
});

// GET /api/incubator/members —— 管理端：孵化院名册
router.get('/incubator/members', requireRole('admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT i.id, i.user_id, i.task_id, i.note, i.status, i.created_at, u.nickname
    FROM incubator_members i JOIN users u ON u.id = i.user_id
    ORDER BY i.created_at DESC`).all();
  res.json({ data: rows.map(r => ({ ...r, created_at_iso: new Date(r.created_at).toISOString() })) });
});

// POST /api/incubator/select { userId, taskId, note } —— 管理端：遴选入选（荣誉上链）
router.post('/incubator/select', requireRole('admin'), (req, res) => {
  const { userId, taskId, note } = req.body || {};
  const uid = parseInt(userId, 10);
  const tid = String(taskId || '').trim();
  if (!Number.isInteger(uid) || !tid) {
    return res.status(400).json({ error: '需要 userId 与 taskId' });
  }
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(uid);
  if (!student) return res.status(404).json({ error: '学生不存在' });

  // 资格硬校验：该课题档案必须已通过专家背书（数据说话，不接受拍脑袋）
  const dossier = db.prepare(
    "SELECT id FROM dossiers WHERE user_id = ? AND task_id = ? AND status = 'EXPERT_VERIFIED'"
  ).get(uid, tid);
  if (!dossier) {
    return res.status(403).json({ error: '该生此课题尚未通过专家背书，不具备入选资格' });
  }

  const existing = db.prepare('SELECT id FROM incubator_members WHERE user_id = ?').get(uid);
  if (existing) {
    return res.status(409).json({ error: '该学生已在孵化院名册中' });
  }

  const now = Date.now();
  // 入选名册与 INCUBATE 节点同事务：不能出现「名册有这个人但链上没有荣誉记录」
  const ev = withTransaction(() => {
    db.prepare(
      'INSERT INTO incubator_members (user_id, task_id, note, status, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(uid, tid, String(note || '').slice(0, 200) || null, 'member', now);
    return appendEvidence(uid, tid, 'INCUBATE', {
      action: 'incubator-selected',
      note: String(note || '').slice(0, 200),
      selectedAt: now
    });
  });
  const badge = evidenceBadge(uid, tid);

  res.json({
    data: {
      member: myMembership(uid),
      evidence: { evidenceId: ev.evidenceId, hash: ev.hash, badge: badge.badge },
      message: `已入选孵化院，荣誉已上链（${badge.badge}）`
    }
  });
});

module.exports = router;
