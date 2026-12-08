// ============================================================================
// 过程记录层 —— 研迹的核心
//
// 课题库里每道题都不一样：难度、领域、器材、可用资料都不同，做题过程（讨论、
// 查互联网 / 资料库、问 AI、找科学家或海归博士、动手、失败再来）是自然长出来的，
// 系统不规定步骤、不排顺序、不判达标。系统只负责一件事：
//
//   ① 学生主动记下来；
//   ② 学生在产品里真的做了某个动作时，系统自动感知并留下一条记录。
//
// 所有来源写进同一张 process_records，每条都挂 evidence_chain 指纹，可留存、
// 可核对。系统不下结论、不评级、不打分：这份原始过程给家长和用人单位自己判断。
// 记录生成（ENDORSED）之后一律冻结，防止已出示的档案被回改。
// ============================================================================
const { db } = require('../db');
const { appendEvidence } = require('./evidenceChain');
const wm = require('./workMachine');

// 记录可写入的阶段：签字之后档案冻结，不允许再补记。
const WRITABLE = ['CLAIMED', 'BUILDING', 'PAUSED'];

const SOURCE_LABELS = {
  student: '自己记的', system: '系统', library: '资料查询',
  ai: 'AI 辅助', mentor: '导师指导', discussion: '讨论'
};

// 旧 behavior_logs 的五种分类 → 过程来源。保留旧表不变，只是同时落一条结构化记录。
function sourceOfBehavior(kind) {
  return {
    lookup: 'library', ai_help: 'ai', human_help: 'mentor',
    independent: 'student', abandon: 'student'
  }[kind] || 'student';
}

function kindOfBehavior(kind) {
  return {
    lookup: 'lookup', ai_help: 'ai_chat', human_help: 'mentor_request',
    independent: 'independent', abandon: 'abandon'
  }[kind] || kind;
}

/**
 * 写一条过程记录。调用方必须已经校验过 work 归属。
 * 返回 { id, evidenceHash, createdAt }；证据哈希是这条记录在链上的指纹。
 */
function write({ work, nodeId = null, actorId = null, actorRole = 'student',
                 source, kind, content = '', refUrl = null, refId = null,
                 refTitle = null, media = [], emitEvent = true }) {
  if (!WRITABLE.includes(work.status)) {
    const e = new Error('记录已生成，不能再补记');
    e.status = 409; e.code = 'RECORD_FROZEN'; throw e;
  }
  const createdAt = Date.now();
  const mediaJson = JSON.stringify(Array.isArray(media) ? media : []);
  const payload = {
    recordSource: source, recordKind: kind, workId: work.id, nodeId,
    content: String(content || '').slice(0, 2000), refUrl, refId, refTitle,
    media, createdAt
  };
  const info = db.prepare(`
    INSERT INTO process_records
      (work_id, node_id, actor_id, actor_role, source, kind, content,
       ref_url, ref_id, ref_title, media_json, evidence_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(work.id, nodeId, actorId, actorRole, source, kind, payload.content,
         refUrl, refId, refTitle, mediaJson, createdAt);
  const id = Number(info.lastInsertRowid);
  const ev = appendEvidence(work.user_id, work.task_id, 'RECORD', { recordId: id, ...payload });
  db.prepare('UPDATE process_records SET evidence_hash = ? WHERE id = ?').run(ev.hash, id);
  if (emitEvent) {
    wm.emit({ work, action: 'PROCESS', actorRole,
              payload: { recordId: id, source, kind, refId }, evidenceHash: ev.hash });
  }
  return { id, evidenceHash: ev.hash, createdAt };
}

function list(workId) {
  return db.prepare('SELECT * FROM process_records WHERE work_id = ? ORDER BY id ASC').all(workId);
}

// 给 snapshot 用：只带出去必要字段，媒体 JSON 解析好，证据哈希给短码便于出示。
function forSnapshot(workId) {
  return list(workId).map(r => ({
    id: r.id, nodeId: r.node_id, source: r.source, sourceLabel: SOURCE_LABELS[r.source] || r.source,
    kind: r.kind, content: r.content, refUrl: r.ref_url, refId: r.ref_id, refTitle: r.ref_title,
    media: (() => { try { return JSON.parse(r.media_json || '[]'); } catch { return []; } })(),
    evidenceShort: r.evidence_hash ? r.evidence_hash.slice(0, 16) : null,
    createdAt: r.created_at
  }));
}

// 提交门槛：只看「有没有记下过真实过程」，不数条数、不评质量。
// 质量判断交给签字人与采信方。
function hasAnyRecord(workId) {
  return !!db.prepare('SELECT 1 FROM process_records WHERE work_id = ? LIMIT 1').get(workId);
}

module.exports = {
  WRITABLE, SOURCE_LABELS, sourceOfBehavior, kindOfBehavior,
  write, list, forSnapshot, hasAnyRecord
};
