// ============================================================================
// 账号合规路由：监护人同意 / 数据导出 / 注销（未成年人数据安全模块）
// 对应理念文档第八节：数据安全贯穿用户身份与过程留痕
//
// 注销修复（2026-11-08）：
//   旧版直接 DELETE FROM dossiers，但 comprehensive_evals.dossier_id 有外键
//   且 PRAGMA foreign_keys=ON，会抛 FOREIGN KEY constraint failed → 注销 500，
//   过程数据其实没删干净。现在按「子表 → 父表」顺序、整包事务删除，
//   并同步清理磁盘上的未成年人影像原件与存证链里的身份关联。
// ============================================================================
const express = require('express');
const path = require('path');
const fs = require('fs');
const { db, DATA_DIR } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { withTransaction } = require('../lib/tx');
const wm = require('../lib/workMachine');

const router = express.Router();

// POST /api/account/consent { guardianName?, policyVersion? } —— 监护人知情同意登记
// guardianName 选填：只勾选"已获同意"时传空串，服务端只记状态、不存家长姓名。
// policyVersion 选填但建议传：记录「同意的是哪一版隐私政策」，
// 政策实质更新后版本号变化，才能识别出需要重新同意的用户（只存 0/1 无法追溯）。
router.post('/account/consent', requireAuth, (req, res) => {
  const { guardianName, policyVersion } = req.body || {};
  if (guardianName != null && typeof guardianName !== 'string') {
    return res.status(400).json({ error: '监护人姓名格式不正确' });
  }
  const name = typeof guardianName === 'string' ? guardianName.trim() : '';
  if (name.length > 32) {
    return res.status(400).json({ error: '监护人姓名过长' });
  }
  let version = null;
  if (policyVersion != null) {
    if (typeof policyVersion !== 'string') {
      return res.status(400).json({ error: '政策版本号格式不正确' });
    }
    version = policyVersion.trim();
    // 只接受 x.y.z 形态，避免被写入任意字符串当作"已同意某版本"
    if (!/^\d{1,3}(\.\d{1,3}){1,2}$/.test(version)) {
      return res.status(400).json({ error: '政策版本号格式不正确' });
    }
  }
  const now = Date.now();
  db.prepare(
    'UPDATE users SET guardian_consent = 1, consent_policy_version = COALESCE(?, consent_policy_version), consent_at = ? WHERE id = ?'
  ).run(version, now, req.user.id);
  res.json({ status: 'success', message: '监护人知情同意已登记', policyVersion: version, consentAt: now });
});

// GET /api/account/export —— 本人数据可携带（导出 JSON）
router.get('/account/export', requireAuth, (req, res) => {
  const uid = req.user.id;
  res.json({
    user: {
      id: req.user.id,
      nickname: req.user.nickname,
      role: req.user.role,
      guardianConsent: !!req.user.guardian_consent,
      // 数据可携带：把「同意的是哪一版、什么时候同意的」一并导出，方便监护人核对
      consentPolicyVersion: req.user.consent_policy_version || null,
      consentAt: req.user.consent_at || null
    },
    processLogs: db.prepare('SELECT * FROM process_logs WHERE user_id = ?').all(uid),
    dossiers: db.prepare('SELECT id, task_id, status, expert_id, endorsement_note, verified_at, created_at FROM dossiers WHERE user_id = ?').all(uid),
    orders: db.prepare('SELECT id, task_id, sku, activation_masked, logistics_id, status, created_at FROM orders WHERE user_id = ?').all(uid),
    tickets: db.prepare('SELECT * FROM support_tickets WHERE user_id = ?').all(uid),
    media: db.prepare('SELECT key, kind, size, duration_sec, moderation, created_at FROM media_assets WHERE user_id = ?').all(uid),
    exportedAt: Date.now()
  });
});

// 删除磁盘上的影像原件（数据库事务成功后再做；单文件失败只记日志，不阻断注销）
function removeUploadedFiles(keys, uid) {
  const root = path.join(DATA_DIR, 'uploads');
  let removed = 0;
  for (const key of keys) {
    const abs = path.resolve(root, String(key));
    // 防目录穿越：key 必须仍落在 uploads 根内
    if (!abs.startsWith(root + path.sep)) continue;
    try {
      if (fs.existsSync(abs)) { fs.unlinkSync(abs); removed += 1; }
    } catch (e) {
      console.error('[account] 影像删除失败:', abs, e.message);
    }
  }
  try { fs.rmdirSync(path.join(root, String(uid))); } catch (_) { /* 目录非空或不存在 */ }
  return removed;
}

// DELETE /api/account —— 注销并删除个人过程数据（订单保留脱敏记录用于履约对账）
router.delete('/account', requireAuth, (req, res) => {
  const uid = req.user.id;
  const keys = db.prepare('SELECT key FROM media_assets WHERE user_id = ?').all(uid).map(r => String(r.key));

  withTransaction(() => {
    // 顺序敏感：先删引用 dossiers 的子表，否则外键约束会让整个注销失败
    for (const table of [
      'comprehensive_evals', 'dossiers', 'process_logs', 'support_tickets',
      'enrollments', 'insight_events', 'incubator_members', 'evidence_chain', 'media_assets'
    ]) {
      db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(uid);
    }
    // 交付版架构 v2：Work 及其六张关联表也必须随注销彻底删除，
    // 否则「账号已注销」但行为画像、困难节点、核验回执仍留在库里 —— 合规硬伤。
    const workIds = db.prepare('SELECT id FROM works WHERE user_id = ?').all(uid).map(r => r.id);
    for (const wid of workIds) {
      for (const table of ['hint_ladders', 'behavior_logs', 'work_events',
        'verification_receipts', 'work_exports', 'work_nodes']) {
        db.prepare(`DELETE FROM ${table} WHERE work_id = ?`).run(wid);
      }
    }
    db.prepare('DELETE FROM works WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM expert_sessions WHERE student_id = ? OR expert_id = ?').run(uid, uid);
    // 分佣账目保留用于对账，但去掉专家身份关联
    db.prepare('UPDATE commissions SET expert_user_id = NULL WHERE expert_user_id = ?').run(uid);
    // 客户归属一并撤销：账号已注销，代理端不该继续保留这个人的归属关系。
    // 已产生的佣金账目不动（历史对账凭据），只断掉之后新订单的归属。
    db.prepare('UPDATE agent_attributions SET revoked_at = ? WHERE user_id = ?').run(Date.now(), uid);
    // 订单保留脱敏记录（履约/税务对账需要），不携带个人身份
    db.prepare("UPDATE orders SET activation_masked = '****-****-****', status = 'anonymized' WHERE user_id = ?").run(uid);
    db.prepare('UPDATE users SET openid = ?, nickname = NULL, guardian_consent = 0 WHERE id = ?')
      .run(`deleted:${uid}:${Date.now()}`, uid);
  });

  const removedFiles = removeUploadedFiles(keys, uid);
  res.json({
    status: 'success',
    message: '账号已注销，过程数据、影像原件与存证链关联已删除',
    removedFiles
  });
});

// ---------------------------------------------------------------------------
// 四项数据权利中「更正」与「撤回同意」的真实入口
// 旧版只有导出/注销，「撤回同意」写在隐私政策正文里却没有任何页面能调用，
// 属于 audit 时一问就穿的承诺空洞。这里补齐，且撤回由服务端闸门立即生效。
// ---------------------------------------------------------------------------
router.patch('/account/nickname', requireAuth, (req, res) => {
  const nickname = String((req.body || {}).nickname || '').trim();
  if (!nickname || nickname.length > 24) return res.status(400).json({ error: '昵称需为 1–24 个字符' });
  db.prepare('UPDATE users SET nickname = ? WHERE id = ?').run(nickname, req.user.id);
  const work = wm.currentWork(req.user.id);
  if (work) wm.emit({ work, action: 'DATA_RIGHT', payload: { right: 'rectification', field: 'nickname' } });
  res.json({ status: 'success', nickname });
});

router.post('/account/withdraw-consent', requireAuth, (req, res) => {
  const now = Date.now();
  db.prepare('UPDATE users SET guardian_consent = 0, consent_at = NULL WHERE id = ?').run(req.user.id);
  const work = wm.currentWork(req.user.id);
  if (work) wm.emit({ work, action: 'DATA_RIGHT', payload: { right: 'withdraw_consent', at: now, effect: '影像上传/付费/档案生成立即被服务端闸门拒绝' } });
  res.json({
    status: 'success',
    message: '已撤回监护人同意。影像上传、付费与档案生成立即停用；如需继续，请重新确认同意。',
    withdrawnAt: now
  });
});

module.exports = router;
