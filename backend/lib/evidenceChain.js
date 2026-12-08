// ============================================================================
// 证据存证链（Evidence Chain）—— 研迹真实性基础设施的第一块基石
//
// 原理：每个关键动作（留痕/提交/背书/付费/导出）都计算内容指纹，
//       并与前一条指纹串联成链（类区块链结构）。任何单点篡改、删除、
//       调序都会导致后续所有哈希校验失败——"事后无法篡改"由此成立。
//
// 升级路径：当前为平台内自证链。上线后定期把各课题"链头指纹"推送到
//   第三方可信时间戳（TSA / 存证云，单次几分钱），即升级为"第三方背书的
//   存证链"——平台自己也无法篡改，这是对家长和学校话术的关键升级。
// ============================================================================
const crypto = require('crypto');
const { db } = require('../db');

function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

/**
 * 追加一个存证节点。
 * @param {number} userId
 * @param {string} taskId
 * @param {'LOG'|'SUBMIT'|'AI_PASS'|'ENDORSE'|'PAY'|'PDF'|'ACTIVATE'|'INCUBATE'} kind 节点类型
 * @param {object|string} payload 节点内容（将被稳定序列化后取指纹）
 * @returns {{seq: number, evidenceId: number, hash: string, prevHash: string}}
 */
function appendEvidence(userId, taskId, kind, payload) {
  const payloadHash = sha256(typeof payload === 'string' ? payload : stableStringify(payload));
  const prev = db.prepare(
    'SELECT hash FROM evidence_chain WHERE user_id = ? AND task_id = ? ORDER BY id DESC LIMIT 1'
  ).get(userId, taskId);
  const prevHash = prev ? prev.hash : 'GENESIS';
  const createdAt = Date.now();
  const hash = sha256(`${prevHash}|${userId}|${taskId}|${kind}|${payloadHash}|${createdAt}`);
  const info = db.prepare(
    'INSERT INTO evidence_chain (user_id, task_id, kind, payload_hash, prev_hash, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, taskId, kind, payloadHash, prevHash, hash, createdAt);
  return {
    seq: info.changes ? info.lastInsertRowid : 0,
    evidenceId: info.lastInsertRowid,
    hash,
    prevHash
  };
}

/**
 * 校验整条链完整性：重算每个节点哈希并与存储值比对。
 * @returns {{valid: boolean, count: number, headHash: string|null, brokenAt: number|null}}
 */
function verifyChain(userId, taskId) {
  const rows = db.prepare(
    'SELECT * FROM evidence_chain WHERE user_id = ? AND task_id = ? ORDER BY id ASC'
  ).all(userId, taskId);
  let prevHash = 'GENESIS';
  for (const r of rows) {
    const expect = sha256(`${prevHash}|${r.user_id}|${r.task_id}|${r.kind}|${r.payload_hash}|${r.created_at}`);
    if (expect !== r.hash || r.prev_hash !== prevHash) {
      return { valid: false, count: rows.length, headHash: null, brokenAt: r.id };
    }
    prevHash = r.hash;
  }
  return { valid: true, count: rows.length, headHash: rows.length ? prevHash : null, brokenAt: null };
}

/**
 * 存证编号：面向家长/学校展示的人类可读指纹（EVID-XXXX-XXXX）。
 */
function evidenceBadge(userId, taskId) {
  const v = verifyChain(userId, taskId);
  if (!v.valid || !v.headHash) return { count: 0, badge: null, valid: v.valid };
  const h = v.headHash.replace(/[^a-f0-9]/gi, '').toUpperCase();
  const badge = `EVID-${h.slice(0, 4)}-${h.slice(4, 8)}`;
  return { count: v.count, badge, valid: true, headHash: v.headHash };
}

// 稳定序列化：键排序，保证同一对象内容指纹一致
function stableStringify(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableStringify).join(',')}]`;
  const keys = Object.keys(obj).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

// ---------------------------------------------------------------------------
// 第三方可信时间戳（TSA）锚定：把「平台自证链」升级为「外部可验证的链」
//
// 现状：链本身能防事后篡改，但服务器被攻破 / 内部人员可整链重算，家长与学校
//       有理由质疑「你们自己说的」。解法是定期把链头指纹交给第三方 TSA，
//       回来的时间戳凭证写进 evidence_chain.tsa_token / tsa_at。
//
// 边界（重要）：这里只提供字段、幂等写入与调用骨架，**不假装已接入真实 TSA**。
//       真实接入需要采购 TSA 服务（腾讯云/阿里云/国家授时中心等）、配置
//       TSA_ENDPOINT 与 TSA_API_KEY，并把 anchorPendingChains() 挂到定时任务。
//       未配置时调用只会返回 { configured: false, anchored: 0 }，不会写假凭证。
//
// tsa_token / tsa_at 不参与 hash 计算，写入它们不会破坏 verifyChain 的校验。
// ---------------------------------------------------------------------------
function tsaConfigured() {
  return Boolean(process.env.TSA_ENDPOINT && process.env.TSA_API_KEY);
}

// 未锚定的链头（每个 user+task 取最新一条）
function pendingTsaAnchors(limit = 50) {
  return db.prepare(`
    SELECT e.id, e.user_id, e.task_id, e.hash, e.created_at
    FROM evidence_chain e
    JOIN (
      SELECT user_id, task_id, MAX(id) AS max_id
      FROM evidence_chain GROUP BY user_id, task_id
    ) h ON h.max_id = e.id
    WHERE e.tsa_token IS NULL
    ORDER BY e.id ASC LIMIT ?
  `).all(limit);
}

// 把 TSA 返回的时间戳凭证回写到链头；链校验不通过时拒绝锚定（不给坏链背书）
function anchorHead(userId, taskId, token, issuedAt = Date.now()) {
  if (!token || typeof token !== 'string' || token.length > 4096) {
    throw new Error('TSA 凭证无效');
  }
  const v = verifyChain(userId, taskId);
  if (!v.valid || !v.headHash) throw new Error('存证链校验未通过，拒绝锚定');
  return db.prepare(`
    UPDATE evidence_chain SET tsa_token = ?, tsa_at = ?
    WHERE user_id = ? AND task_id = ? AND hash = ?
  `).run(token, issuedAt, userId, taskId, v.headHash);
}

// 批量锚定入口：供定时任务 / admin 人工触发。未配置 TSA 时明确返回未配置。
async function anchorPendingChains(limit = 50) {
  if (!tsaConfigured()) {
    console.warn('[tsa] 未配置 TSA_ENDPOINT / TSA_API_KEY，跳过锚定（链仍为平台自证链）');
    return { configured: false, anchored: 0, pending: pendingTsaAnchors(limit).length };
  }
  let anchored = 0;
  for (const head of pendingTsaAnchors(limit)) {
    try {
      const resp = await fetch(process.env.TSA_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.TSA_API_KEY}`
        },
        body: JSON.stringify({
          hash: head.hash,
          userId: head.user_id,
          taskId: head.task_id,
          createdAt: head.created_at
        })
      });
      if (!resp.ok) throw new Error(`TSA HTTP ${resp.status}`);
      const data = await resp.json();
      const token = data.token || data.tsaToken || data.tsr;
      if (!token) throw new Error('TSA 响应缺少时间戳凭证');
      anchorHead(head.user_id, head.task_id, String(token), Number(data.issuedAt) || Date.now());
      anchored += 1;
    } catch (e) {
      // 单条失败不影响其他链；留日志供对账，绝不写入伪造凭证
      console.error(`[tsa] 锚定失败 ${head.task_id}#${head.id}: ${e.message}`);
    }
  }
  return { configured: true, anchored };
}

module.exports = {
  appendEvidence, verifyChain, evidenceBadge, sha256, stableStringify,
  tsaConfigured, pendingTsaAnchors, anchorHead, anchorPendingChains
};
