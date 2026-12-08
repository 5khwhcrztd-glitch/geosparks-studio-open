// ============================================================================
// 研迹 · Work 领域层（交付版架构 v2 的唯一状态机）
//
// 一件事：让「领题 → 制作 → 提交 → 预审 → 签字 → 出口 → 核验」这七个状态
// 只能按序迁移，并且每一次迁移都在 work_events 留一行可回放的事件。
// 五条闭环（价值/信任/商业/合规/交付）不再是五份各说各话的文档，
// 而是同一个 Work 上的五个视图 —— summary() 会逐条给出客观判据。
//
// 设计纪律（宪法附录 A）：
//   · 前端不得自判状态，所有状态由这里落库后回读；
//   · 旧路由仍可用，但通过 syncFromLegacy() 把动作写进同一条事件流；
//   · evidence_chain 只是内部完整性日志（U3），不进壁垒公式、不替代签字。
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db } = require('../db');
const { appendEvidence, verifyChain, evidenceBadge } = require('./evidenceChain');
const { withTransaction } = require('./tx');

// --- 状态机 -----------------------------------------------------------------
const STATES = ['CLAIMED', 'BUILDING', 'SUBMITTED', 'AI_PASSED', 'ENDORSED', 'EXPORTED', 'VERIFIED'];
const STATE_LABELS = {
  CLAIMED: '已选题', BUILDING: '制作中', SUBMITTED: '待预审', AI_PASSED: '预审通过',
  ENDORSED: '专家已签字', EXPORTED: '成果已出具', VERIFIED: '已核验', PAUSED: '已暂停'
};
// 只允许向前一步；PAUSED 是旁路，RESUME 回到暂停前的状态。
const NEXT = {
  CLAIMED: 'BUILDING', BUILDING: 'SUBMITTED', SUBMITTED: 'AI_PASSED',
  AI_PASSED: 'ENDORSED', ENDORSED: 'EXPORTED', EXPORTED: 'VERIFIED'
};
const CLOSURE_OF = {
  CLAIM: 'value', BUILD_START: 'value', HINT: 'value', BEHAVIOR: 'value',
  LOG: 'value', SUBMIT: 'value', PAUSE: 'value', RESUME: 'value',
  AI_PASS: 'trust', ENDORSE: 'trust', EXPORT: 'trust', VERIFY: 'trust',
  ORDER: 'commerce', PAY: 'commerce', CONSENT: 'compliance', DATA_RIGHT: 'compliance',
  BUILD: 'delivery', VERIFY_ATTEMPT: 'trust'
};
const BEHAVIOR_KINDS = ['independent', 'lookup', 'ai_help', 'human_help', 'abandon'];
const BEHAVIOR_LABELS = {
  independent: '独立解决', lookup: '查资料自学', ai_help: 'AI 求助',
  human_help: '人工求助', abandon: '放弃 / 暂停'
};
const EXPORT_CHANNELS = ['software_copyright', 'patent', 'open_source', 'competition', 'comprehensive_eval'];
const EXPORT_LABELS = {
  software_copyright: '软件著作权', patent: '专利申请', open_source: '开源贡献',
  competition: '科创赛事', comprehensive_eval: '综评佐证材料'
};

// 困难节点与提示梯度：节点由课题自身的阶段生成，提示只给「下一步该验证什么」，
// 不直接给答案（宪法 §8 / I2）。L4 也不揭晓结论，只把检查点收紧到具体一步。
const HINT_TEMPLATES = [
  (t) => `先别改装置：把「${t}」这一步你预期看到的现象，用一句话写下来。`,
  (t) => `对照一下你写下的预期，实际差在哪一项？只找一项，别一次改三处。`,
  (t) => `把刚才那一项单独隔离出来测一次：换一个输入、或只保留一半变量，记录结果。`,
  (t) => `现在检查测量本身：你的记录能不能让别人照着复现？把最不确定的那次也写进去（阴性结果同样算数）。`
];

function loadTopic(taskId) {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8'));
    return (all.topics || []).find(t => t.id === taskId) || null;
  } catch { return null; }
}

function workNo() {
  const d = new Date();
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `WORK-${day}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getWork(workId, userId) {
  if (!workId) return null;
  if (userId == null) return db.prepare('SELECT * FROM works WHERE id = ?').get(workId) || null;
  return db.prepare('SELECT * FROM works WHERE id = ? AND user_id = ?').get(workId, userId) || null;
}
function getWorkById(workId) {
  return workId ? db.prepare('SELECT * FROM works WHERE id = ?').get(workId) || null : null;
}
function getWorkByTask(userId, taskId) {
  return db.prepare('SELECT * FROM works WHERE user_id = ? AND task_id = ?').get(userId, taskId) || null;
}
function currentWork(userId) {
  return db.prepare(
    "SELECT * FROM works WHERE user_id = ? AND status != 'PAUSED' ORDER BY updated_at DESC LIMIT 1"
  ).get(userId) || db.prepare(
    'SELECT * FROM works WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1'
  ).get(userId) || null;
}

/** 事件流写入：所有闭环共用的回流点。不检查状态，供「提示/行为/留痕」等过程动作使用。 */
function emit({ work, action, actorRole = 'student', payload = {}, evidenceHash = null, closure }) {
  const info = db.prepare(`
    INSERT INTO work_events (work_id, from_status, to_status, action, actor_role, closure, payload_json, evidence_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    work.id, work.status, work.status, action, actorRole,
    closure || CLOSURE_OF[action] || 'value',
    JSON.stringify(payload || {}), evidenceHash, Date.now()
  );
  return Number(info.lastInsertRowid);
}

/** 状态迁移：唯一允许修改 works.status 的入口。跳步/倒序一律拒绝。 */
function transition({ work, to, action, actorRole = 'student', payload = {}, evidenceHash = null, force = false }) {
  if (!force) {
    if (work.status === 'PAUSED') {
      return { ok: false, code: 'WORK_PAUSED', error: '作品处于暂停状态，请先恢复' };
    }
    if (NEXT[work.status] !== to) {
      return {
        ok: false, code: 'WORK_STAGE_INVALID',
        error: `不能从「${STATE_LABELS[work.status]}」直接到「${STATE_LABELS[to]}」：主链不能跳步或倒序`,
        from: work.status, expected: NEXT[work.status]
      };
    }
  }
  const now = Date.now();
  return withTransaction(() => {
    const info = db.prepare(`
      INSERT INTO work_events (work_id, from_status, to_status, action, actor_role, closure, payload_json, evidence_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      work.id, work.status, to, action, actorRole, CLOSURE_OF[action] || 'value',
      JSON.stringify(payload || {}), evidenceHash, now
    );
    db.prepare('UPDATE works SET status = ?, paused_from = NULL, stage_entered_at = ?, updated_at = ? WHERE id = ?')
      .run(to, now, now, work.id);
    return { ok: true, eventId: Number(info.lastInsertRowid), from: work.status, to };
  });
}

/** 领题：创建唯一 Work + 四个困难节点 + 每节点四级提示梯度 + 第一条事件 */
function createWork({ userId, taskId, actorRole = 'student' }) {
  if (!taskId || typeof taskId !== 'string') throw new Error('缺少 taskId');
  const topic = loadTopic(taskId);
  if (!topic) throw new Error(`课题不存在：${taskId}`);
  const existing = getWorkByTask(userId, taskId);
  if (existing) return { work: existing, created: false };

  const now = Date.now();
  // 课题自带的阶段只是「给过程记录归类用的标签」，不是必须依次完成的任务。
  // 课题有多少阶段就保留多少：不截断成四步、不补齐、不排达标顺序。
  // 真正的做题过程由学生按这道题的难度、器材和遇到的情况自然走出来。
  const steps = (topic.children || []).filter(s => s.stepId !== 'STEP-DEF');
  const FALLBACK = [
    { stepId: 'STEP-01', title: '提出假设与准备材料', desc: '写下预期现象，列出手边能用的材料与测量方式' },
    { stepId: 'STEP-02', title: '第一次动手与记录', desc: '完成第一次实验，把实际现象与失败尝试如实记下' },
    { stepId: 'STEP-03', title: '改变一个变量重测', desc: '只改一个条件再测一次，对比两次结果并写下局限' },
    { stepId: 'STEP-04', title: '整理结题材料', desc: '汇总数据表、失败案例与改进方向' }
  ];
  if (!steps.length) steps.push(...FALLBACK);
  return withTransaction(() => {
    const r = db.prepare(`
      INSERT INTO works (work_no, user_id, task_id, title, status, stage_entered_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'CLAIMED', ?, ?, ?)
    `).run(workNo(), userId, taskId, topic.title, now, now, now);
    const work = db.prepare('SELECT * FROM works WHERE id = ?').get(Number(r.lastInsertRowid));
    // 领题同时登记 enrollment，保证旧页面的「我的选题」与 Work 是同一份事实
    db.prepare('INSERT OR IGNORE INTO enrollments (user_id, task_id, status, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, taskId, 'active', now);
    const nodeStmt = db.prepare(`
      INSERT INTO work_nodes (work_id, node_key, step_id, title, trigger_desc, sort, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const hintStmt = db.prepare(`
      INSERT INTO hint_ladders (work_id, node_id, level, content, created_at) VALUES (?, ?, ?, ?, ?)
    `);
    steps.forEach((s, i) => {
      const nr = nodeStmt.run(
        work.id, `NODE-${i + 1}`, s.stepId, s.title || `阶段 ${i + 1}`,
        String(s.desc || '').slice(0, 160),
        i + 1, i === 0 ? 'active' : 'pending', now
      );
      const nodeId = Number(nr.lastInsertRowid);
      HINT_TEMPLATES.forEach((tpl, li) => hintStmt.run(work.id, nodeId, li + 1, tpl(s.title || '这一步'), now));
    });
    emit({ work, action: 'CLAIM', actorRole, payload: { taskId, title: topic.title, nodeCount: steps.length } });
    return { work, created: true };
  });
}

/**
 * 老数据对齐：历史库里已有 enrollments / dossiers / orders，但没有 works 行。
 * 按已有事实反推状态，让「架构重做」不把过去真实产生的数据丢在体系外。
 */
function reconcile(userId, taskId) {
  const found = getWorkByTask(userId, taskId);
  if (found) return found;
  const enrolled = db.prepare('SELECT 1 FROM enrollments WHERE user_id = ? AND task_id = ?').get(userId, taskId);
  if (!enrolled) return null;
  const topic = loadTopic(taskId);
  const now = Date.now();
  const dossier = db.prepare('SELECT status FROM dossiers WHERE user_id = ? AND task_id = ?').get(userId, taskId);
  let status = 'CLAIMED';
  if (dossier?.status === 'EXPERT_VERIFIED') status = 'ENDORSED';
  else if (dossier?.status === 'AI_PASSED') status = 'AI_PASSED';
  else if (dossier) status = 'SUBMITTED';
  else {
    const logs = db.prepare('SELECT COUNT(*) n FROM process_logs WHERE user_id = ? AND task_id = ?').get(userId, taskId).n;
    if (logs > 0) status = 'BUILDING';
  }
  return withTransaction(() => {
    const r = db.prepare(`
      INSERT INTO works (work_no, user_id, task_id, title, status, stage_entered_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(workNo(), userId, taskId, topic?.title || taskId, status, now, now, now);
    const work = db.prepare('SELECT * FROM works WHERE id = ?').get(Number(r.lastInsertRowid));
    emit({ work, action: 'RECONCILE', payload: { reason: '历史数据对齐', inferredFrom: status } });
    return work;
  });
}

/** 旧路由兼容层：任何旧接口的关键动作都写进同一条事件流，不产生第二套事实源。 */
function syncFromLegacy({ userId, taskId, action, payload = {}, evidenceHash = null, toStatus = null, actorRole = 'student' }) {
  let work = getWorkByTask(userId, taskId);
  if (!work) work = reconcile(userId, taskId);
  if (!work) return null;
  if (toStatus && STATES.indexOf(toStatus) > STATES.indexOf(work.status)) {
    return transition({ work, to: toStatus, action, actorRole, payload, evidenceHash, force: true });
  }
  return { ok: true, eventId: emit({ work, action, actorRole, payload, evidenceHash }) };
}

function pause(work, reason, actorRole = 'student') {
  if (work.status === 'PAUSED') return { ok: false, error: '已经处于暂停状态' };
  const now = Date.now();
  return withTransaction(() => {
    db.prepare("UPDATE works SET status = 'PAUSED', paused_from = ?, updated_at = ? WHERE id = ?")
      .run(work.status, now, work.id);
    emit({ work, action: 'PAUSE', actorRole, payload: { reason, from: work.status } });
    return { ok: true, from: work.status };
  });
}
function resume(work, actorRole = 'student') {
  if (work.status !== 'PAUSED') return { ok: false, error: '当前不是暂停状态' };
  const to = work.paused_from || 'BUILDING';
  const now = Date.now();
  return withTransaction(() => {
    db.prepare('UPDATE works SET status = ?, paused_from = NULL, stage_entered_at = ?, updated_at = ? WHERE id = ?')
      .run(to, now, now, work.id);
    emit({ work, action: 'RESUME', actorRole, payload: { to } });
    return { ok: true, to };
  });
}

/** 完整视图：一次请求给所有模块，页面之间不再各拉各的、各说各话。 */
function snapshot(work) {
  const w = typeof work === 'number' ? db.prepare('SELECT * FROM works WHERE id = ?').get(work) : work;
  if (!w) return null;
  const q = (sql, ...args) => db.prepare(sql).all(...args);
  const nodes = q('SELECT * FROM work_nodes WHERE work_id = ? ORDER BY sort ASC', w.id);
  const hints = q('SELECT * FROM hint_ladders WHERE work_id = ? ORDER BY node_id, level ASC', w.id);
  const behaviors = q('SELECT * FROM behavior_logs WHERE work_id = ? ORDER BY created_at ASC', w.id);
  const logs = q('SELECT id, step_id, note, created_at, work_id FROM process_logs WHERE user_id = ? AND task_id = ? ORDER BY id ASC', w.user_id, w.task_id);
  const dossier = db.prepare('SELECT * FROM dossiers WHERE user_id = ? AND task_id = ?').get(w.user_id, w.task_id) || null;
  const exports = q('SELECT * FROM work_exports WHERE work_id = ? ORDER BY created_at ASC', w.id);
  const receipts = q('SELECT * FROM verification_receipts WHERE work_id = ? ORDER BY created_at ASC', w.id);
  const orders = q('SELECT id, sku, status, amount, created_at FROM orders WHERE user_id = ? AND task_id = ? ORDER BY id ASC', w.user_id, w.task_id);
  const events = q('SELECT * FROM work_events WHERE work_id = ? ORDER BY id ASC', w.id);
  // 全部原始过程记录，一次随快照返回：学生端、成果页、核验页看的是同一份事实
  let processRecords = [];
  try {
    processRecords = q('SELECT * FROM process_records WHERE work_id = ? ORDER BY id ASC', w.id).map(r => ({
      id: r.id, nodeId: r.node_id, source: r.source, kind: r.kind,
      content: r.content, refUrl: r.ref_url, refId: r.ref_id, refTitle: r.ref_title,
      media: (() => { try { return JSON.parse(r.media_json || '[]'); } catch { return []; } })(),
      evidenceShort: r.evidence_hash ? r.evidence_hash.slice(0, 16) : null,
      createdAt: r.created_at
    }));
  } catch (e) { processRecords = []; }
  const chain = verifyChain(w.user_id, w.task_id);
  const badge = evidenceBadge(w.user_id, w.task_id);
  const nodeSummary = nodes.map(n => ({
    ...n,
    hintCount: hints.filter(h => h.node_id === n.id).length,
    behaviorKinds: behaviors.filter(b => b.node_id === n.id).map(b => b.kind)
  }));
  return {
    work: { ...w, statusLabel: STATE_LABELS[w.status] },
    topic: loadTopic(w.task_id),
    nodes: nodeSummary,
    hints, behaviors, logs, processRecords, dossier, exports, receipts, orders,
    evidence: { valid: chain.valid, count: chain.count, badge: badge.badge, headHash: chain.headHash, brokenAt: chain.brokenAt },
    timeline: events.map(e => ({ ...e, payload: safeParse(e.payload_json), label: STATE_LABELS[e.to_status] || '' })),
    nextActions: nextActions(w, { logs, processRecords, dossier, exports, receipts }),
    summary: summary(w, { nodes, hints, behaviors, logs, processRecords, dossier, exports, receipts, orders, chain, badge })
  };
}

function safeParse(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }

function nextActions(w, ctx) {
  const at = (code, label, target, enabled) => ({ code, label, target, enabled });
  const s = w.status;
  if (s === 'PAUSED') return [at('RESUME', '恢复制作', 'studio', true)];
  if (s === 'VERIFIED') return [at('VIEW_VERIFY', '查看核验报告', 'profile', true)];
  return [
    at('CLAIM', '领题', 'index', false),
    at('BUILD', '记录困难节点与过程留痕', 'studio', s === 'CLAIMED' || s === 'BUILDING'),
    at('SUBMIT', '提交作品', 'studio', s === 'BUILDING' && (
      (ctx.logs?.length || 0) >= 1 || (ctx.processRecords?.length || 0) >= 1
    )),
    at('AI_PASS', '申请完整性预审', 'research-trail', s === 'SUBMITTED'),
    at('ENDORSE', '等待真人署名', 'expert-workbench', s === 'AI_PASSED'),
    at('EXPORT', '生成成果出口材料', 'marketplace', s === 'ENDORSED'),
    at('VERIFY', '等待被采信方核验', 'profile', s === 'EXPORTED')
  ].filter(a => a.enabled || ['ENDORSE'].includes(a.code));
}

/** 五条闭环的客观判据：给走查报告与「我的」页用，能自己证明自己闭环。 */
function summary(w, c) {
  const user = db.prepare('SELECT guardian_consent, consent_policy_version FROM users WHERE id = ?').get(w.user_id) || {};
  // 价值闭环自证的是「过程被真实记录下来」，不是「完成了几个规定动作」。
  // 课题不同 → 过程不同，所以判据看记录是否存在、来源是否多样、每条是否可核对。
  const records = c.processRecords || [];
  const recordSources = new Set(records.map(r => r.source));
  const allHashed = records.length > 0 && records.every(r => !!r.evidenceShort);
  const value = {
    key: 'value', name: '① 价值闭环',
    ok: (c.nodes?.length || 0) > 0 && records.length > 0 && recordSources.size >= 2 && allHashed,
    checks: [
      ['课题阶段已配置', (c.nodes?.length || 0) > 0, `${c.nodes?.length || 0} 个`],
      ['过程记录已产生', records.length > 0, `${records.length} 条`],
      ['记录来源不止一种', recordSources.size >= 2, `${recordSources.size} 类`],
      ['每条记录都有存证指纹', allHashed, allHashed ? '全部可核对' : '待补齐']
    ]
  };
  const trust = {
    key: 'trust', name: '② 信任闭环',
    ok: !!c.dossier && c.dossier.status === 'EXPERT_VERIFIED' && !!c.dossier.endorsement_sig &&
      c.chain?.valid && (c.receipts?.length || 0) > 0,
    checks: [
      ['真人署名确认', !!c.dossier?.endorsement_sig, c.dossier?.endorsement_sig ? '已签署' : '未签署'],
      ['存证链完整（仅内部完整性）', !!c.chain?.valid, `${c.chain?.count || 0} 节点`],
      ['验真编号可用', !!c.badge?.badge, c.badge?.badge || '—'],
      ['被采信方核验回执回写', (c.receipts?.length || 0) > 0, `${c.receipts?.length || 0} 条`]
    ]
  };
  const paid = (c.orders || []).some(o => o.status === 'paid');
  const commerce = {
    key: 'commerce', name: '③ 商业闭环',
    ok: (c.orders?.length || 0) > 0 && paid,
    checks: [
      ['订单挂在本件作品上', (c.orders?.length || 0) > 0, `${c.orders?.length || 0} 笔`],
      ['付费状态由服务端判定', paid, paid ? '已支付（服务端）' : '未支付/待确认']
    ]
  };
  const compliance = {
    key: 'compliance', name: '④ 合规闭环',
    ok: user.guardian_consent === 1 && !!user.consent_policy_version,
    checks: [
      ['监护人同意（服务端闸门）', user.guardian_consent === 1, user.guardian_consent === 1 ? '已登记' : '未登记'],
      ['同意可追溯到政策版本', !!user.consent_policy_version, user.consent_policy_version || '—'],
      ['数据权利四项入口', true, '导出/注销/撤回/更正（见「我的」）']
    ]
  };
  // ⑤ 交付闭环不能靠领域层自己宣布通过：只认 scripts/verify-all.mjs 实测后
  // 写入的 reports/交付验证.json（带时间戳，10 分钟后失效），避免「文档声称已完成」。
  let dv = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'reports', '交付验证.json'), 'utf8'));
    if (Date.now() - (raw.generatedAt || 0) < 10 * 60 * 1000) dv = raw;
  } catch { /* 未跑构建与预检：如实显示未达成 */ }
  const delivery = {
    key: 'delivery', name: '⑤ 交付闭环',
    ok: !!(dv && dv.buildOk && dv.preflightOk),
    checks: [
      ['生产构建（app.json 齐全 / 0 source map）', !!dv?.buildOk, dv?.buildOk ? `${dv.pages} 页 · ${dv.maps} 个 source map` : '未执行或失败'],
      ['预检 0 阻断（演示档链路验证）', !!dv?.preflightOk, dv?.preflightOk ? '通过（演示凭证，不可上线）' : '未执行或有阻断'],
      ['工程闸门 · 不是学生动作', true, dv ? `由 npm run verify:all 实测（${Math.round((Date.now() - dv.generatedAt) / 60000)} 分钟前，10 分钟内有效）` : '验证已过期，需重跑 npm run verify:all']
    ]
  };
  const student = [value, trust, commerce, compliance];
  const all = [...student, delivery];
  // 五条仍然全量返回（走查报告与交付闸门按 5/5 判定），但把「学生能靠自己动作
  // 点亮的 4 条」与「工程侧闸门」分开计数：否则刚领题的学生会看到 1/5，
  // 而那 1 条其实是几十分钟前跑过的构建报告，跟他的作品毫无关系。
  return {
    closures: all,
    passed: all.filter(x => x.ok).length,
    total: all.length,
    allOk: all.every(x => x.ok),
    studentPassed: student.filter(x => x.ok).length,
    studentTotal: student.length,
    deliveryGeneratedAt: dv?.generatedAt || null,
    deliveryFresh: !!dv
  };
}

/** 供路由层复用：要求 Work 处于指定状态，否则返回结构化错误。 */
function requireStage(work, stages, action) {
  if (!work) return { code: 'WORK_NOT_FOUND', error: '还没有领取课题，请先到课题库领题', status: 404 };
  if (!stages.includes(work.status)) {
    return {
      code: 'WORK_STAGE_INVALID', status: 409,
      error: `「${action}」需要作品处于 ${stages.map(s => STATE_LABELS[s]).join(' 或 ')}，当前是${STATE_LABELS[work.status]}`,
      current: work.status
    };
  }
  return null;
}

module.exports = {
  STATES, STATE_LABELS, NEXT, BEHAVIOR_KINDS, BEHAVIOR_LABELS,
  EXPORT_CHANNELS, EXPORT_LABELS, HINT_TEMPLATES,
  loadTopic, getWork, getWorkById, getWorkByTask, currentWork, createWork, reconcile,
  emit, transition, syncFromLegacy, pause, resume, snapshot, summary,
  requireStage, nextActions, workNo
};
