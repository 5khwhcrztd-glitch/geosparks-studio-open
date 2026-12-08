// ============================================================================
// 业务写 + 存证链的事务边界
//
// 背景：appendEvidence 与业务表写入原本是两条独立语句，任一条失败就会出现
//      「业务成功但链没写」或「链写了但业务没成功」。旧版还在 pay 里用
//      try/catch 吞掉存证异常，等于默许断链。
//
// 注意：本项目用的是 Node 内置 node:sqlite 的 DatabaseSync，
//      它 **没有** better-sqlite3 的 db.transaction(fn) 方法，
//      必须显式 BEGIN IMMEDIATE / COMMIT / ROLLBACK。
// ============================================================================
const { db } = require('../db');

let depth = 0;

/**
 * 在单个事务里执行 fn。嵌套调用时复用外层事务，避免 "cannot start a transaction
 * within a transaction"。fn 抛错则整体回滚，异常继续向上抛给 Express 错误中间件。
 * 注意：fn 内只做数据库写，不要做 HTTP 响应或文件 IO（失败时无法回滚副作用）。
 */
function withTransaction(fn) {
  if (depth > 0) {
    depth += 1;
    try { return fn(); } finally { depth -= 1; }
  }
  db.exec('BEGIN IMMEDIATE');
  depth = 1;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* 已回滚则忽略 */ }
    throw e;
  } finally {
    depth = 0;
  }
}

module.exports = { withTransaction };
