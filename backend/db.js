// ============================================================================
// GeoSparks Studio（研迹）· 数据层
// 使用 Node 22+ 内置 node:sqlite（零依赖），数据落盘 backend/data/geosparks.db
// 生产部署时通过 DATA_DIR 环境变量把数据目录指向挂载卷
// ============================================================================
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// 自动化走查每次用一个新文件名，就能在**已放行的固定目录**里拿到全新库，
// 既不用删旧文件，也不用新建子目录（受管文件系统对新建目录 + SQLite 写入会挂起）。
// 生产不设 DB_FILE，仍是 geosparks.db。
const DB_FILE = process.env.DB_FILE || 'geosparks.db';
const db = new DatabaseSync(path.join(DATA_DIR, DB_FILE));
// 受管/沙箱文件系统会拦截 SQLite 在 DELETE 模式下删除 -journal 文件，
// 导致「WAL 不可用 → 回退默认 journal → disk I/O error」的连锁失败。
// 自动化走查通过 DB_JOURNAL_MODE=MEMORY 显式避开任何需要删文件的日志模式；
// 生产环境不设该变量，仍是 WAL（崩溃安全最好）。
const forcedMode = String(process.env.DB_JOURNAL_MODE || '').toUpperCase();
if (/^(WAL|MEMORY|DELETE|TRUNCATE|PERSIST|OFF)$/.test(forcedMode)) {
  db.exec(`PRAGMA journal_mode = ${forcedMode};`);
} else {
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch (e) {
    // 个别文件系统（网络盘/特殊挂载）不支持 WAL，回退默认 journal 模式，功能不受影响
    console.warn('[db] WAL 模式不可用，回退默认 journal:', e.message);
  }
}
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  openid           TEXT UNIQUE NOT NULL,          -- 微信 openid 或 dev:<name>
  nickname         TEXT,
  role             TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','expert','admin')),
  guardian_consent INTEGER NOT NULL DEFAULT 0,    -- 未成年人监护人知情同意 0/1
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id            INTEGER NOT NULL REFERENCES users(id),
  task_id            TEXT NOT NULL,
  sku                TEXT NOT NULL,
  activation_hash    TEXT NOT NULL,               -- 只存哈希，不存明文
  activation_masked  TEXT NOT NULL,
  logistics_id       TEXT,
  status             TEXT NOT NULL DEFAULT 'created',
  created_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS process_logs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id),
  task_id        TEXT NOT NULL,
  step_id        TEXT NOT NULL,
  photo_url      TEXT NOT NULL,
  video_url      TEXT NOT NULL,
  video_duration INTEGER NOT NULL,
  note           TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dossiers (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  task_id          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'DRAFT'
                   CHECK (status IN ('DRAFT','AI_PASSED','EXPERT_VERIFIED')),
  expert_id        INTEGER,
  endorsement_note TEXT,
  endorsement_sig  TEXT,
  created_at       INTEGER NOT NULL,
  verified_at      INTEGER,
  UNIQUE(user_id, task_id)
);

CREATE TABLE IF NOT EXISTS expert_sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  expert_id  INTEGER NOT NULL REFERENCES users(id),
  student_id INTEGER NOT NULL REFERENCES users(id),
  task_id    TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  note       TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  task_id    TEXT NOT NULL,
  issue_desc TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS enrollments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  task_id    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, task_id)
);

CREATE TABLE IF NOT EXISTS insight_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  task_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS comprehensive_evals (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id),
  task_id      TEXT NOT NULL,
  dossier_id   INTEGER NOT NULL REFERENCES dossiers(id),
  order_id     INTEGER REFERENCES orders(id),
  summary_json TEXT NOT NULL,                 -- 综评素材包数据快照（JSON）
  created_at   INTEGER NOT NULL,
  UNIQUE(user_id, task_id)
);

-- 技术孵化院：从课题+背书数据中筛选的优秀学生（荣誉上链，see incubatorRoutes）
CREATE TABLE IF NOT EXISTS incubator_members (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id),
  task_id    TEXT NOT NULL,                      -- 以哪个背书课题入选
  note       TEXT,                               -- 入选理由
  status     TEXT NOT NULL DEFAULT 'member',     -- member | alum
  created_at INTEGER NOT NULL
);

-- 统一佣金账本（2026-11-09）：一行 = 一个受益人 × 一笔订单。
-- kind 区分「导师所得」与「代理佣金」，二者可以同时存在且互不挤占。
-- rate 恒为「受益人所得比例」；platform_rate 只在导师单上记平台抽成，避免口径歧义。
CREATE TABLE IF NOT EXISTS commissions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders(id),
  kind           TEXT NOT NULL DEFAULT 'expert_payout'
                 CHECK (kind IN ('expert_payout','agent_referral')),
  expert_user_id INTEGER REFERENCES users(id),
  expert_role    TEXT,                        -- 代理佣金行为空
  agent_id       INTEGER,                      -- 代理佣金行的受益人（FK 见下方 agents 表）
  gross          REAL NOT NULL,                -- 计佣基数 = 订单实付 - 已退款
  rate           REAL NOT NULL,                -- 受益人所得比例
  platform_rate REAL,                         -- 导师单：平台抽成 8%~20%（代理单为空）
  amount         REAL NOT NULL,                -- 受益人应得金额（元）
  rule_note      TEXT,                         -- 本单比例是怎么算出来的，可逐笔审计
  attribution_source TEXT,                    -- invite / lead / reassign（代理单）
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','settled','reversed')),
  available_at   INTEGER NOT NULL,             -- T+3 可结算时间
  settled_at     INTEGER,
  reversed_at    INTEGER,
  reversal_note  TEXT,
  created_at     INTEGER NOT NULL
);
-- 佣金账本索引在下方「老库迁移」之后统一创建：老库的旧表没有 agent_id 列，
-- 若把 CREATE INDEX 放在这段 DDL 里，会在启动时直接报 no such column。

-- 地区销售代理 / 大V代理：独立账户体系，不混入 users 表，学生端看不到任何角色。
-- region_label 只用于报备范围、线索分配、抢单仲裁与看板统计，**不参与计佣计算**。
CREATE TABLE IF NOT EXISTS agents (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  code              TEXT UNIQUE NOT NULL,       -- 专属邀请码 / 登录编号，如 CD-8F3A
  name              TEXT NOT NULL,
  type              TEXT NOT NULL DEFAULT 'kol' CHECK (type IN ('region','kol')),
  region_label      TEXT,                       -- 自由文本（如「成都」），不建立全国省市表
  rate              REAL NOT NULL DEFAULT 0,   -- 0 = 按 pricing.js 分品类规则；>0 = 该代理统一比例（人工覆盖）
  settlement_days   INTEGER NOT NULL DEFAULT 3,
  access_code_hash  TEXT NOT NULL,             -- 访问口令只存 sha256
  login_openid      TEXT,                      -- 可选：绑定代理人自己的微信 openid（防自买）
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at        INTEGER NOT NULL,
  created_by        INTEGER
);

-- 学校线索过程奖（不进 commissions 成交账本）：报备审核通过 50 元 / 该校首单 100 元。
-- 只记不发：提现通道与个人劳务个税代扣上线后统一结算。
CREATE TABLE IF NOT EXISTS agent_bonuses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id    INTEGER NOT NULL REFERENCES agents(id),
  lead_id     INTEGER,
  order_id    INTEGER,
  type        TEXT NOT NULL CHECK (type IN ('lead_approved','lead_first_order')),
  amount      REAL NOT NULL,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  created_at  INTEGER NOT NULL,
  UNIQUE (agent_id, type, lead_id, order_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_bonus_agent ON agent_bonuses(agent_id, created_at);

-- 客户归属：首触优先、先到先得、一个客户只能有一个代理（user_id UNIQUE）。
-- 到期不自动续；改判只走 attribution_audits 留痕，且不影响已支付订单的账目快照。
CREATE TABLE IF NOT EXISTS agent_attributions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL UNIQUE REFERENCES users(id),
  agent_id    INTEGER NOT NULL REFERENCES agents(id),
  source      TEXT NOT NULL DEFAULT 'invite'
              CHECK (source IN ('invite','lead','reassign','admin')),
  ref_code    TEXT,                            -- 邀请码 / 报备单号
  bound_at    INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,                -- 首触有效期（默认 180 天）
  revoked_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_attr_agent ON agent_attributions(agent_id, expires_at);

-- 学校/机构线索报备：解决「宝妈在成都做了一个学校」这种 B 端归因。
-- 保护期内该校名下成交的订单归报备代理；用组织标识而不是地理区域判定。
CREATE TABLE IF NOT EXISTS agent_leads (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id        INTEGER NOT NULL REFERENCES agents(id),
  org_name        TEXT NOT NULL,
  org_code        TEXT,                       -- 学校标识码 / 统一社会信用代码
  lead_type       TEXT NOT NULL DEFAULT 'school'
                  CHECK (lead_type IN ('school','district')),  -- school=单校/机构；district=区县教育局/多校集团（G 端）
  city            TEXT,
  contact         TEXT,
  note            TEXT,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','approved','rejected','expired')),
  protected_until INTEGER,
  reviewed_by     INTEGER,
  reviewed_at    INTEGER,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lead_agent ON agent_leads(agent_id, status);

-- 归属改判台账：谁改的、从谁改到谁、为什么，必须可追溯。
CREATE TABLE IF NOT EXISTS attribution_audits (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  from_agent_id INTEGER,
  to_agent_id   INTEGER,
  reason        TEXT NOT NULL,
  operator_id   INTEGER,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence_chain (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  task_id      TEXT NOT NULL,
  kind         TEXT NOT NULL,                  -- LOG | SUBMIT | AI_PASS | ENDORSE | PAY | PDF
  payload_hash TEXT NOT NULL,                  -- 节点内容 sha256 指纹
  prev_hash    TEXT NOT NULL,                  -- 前一节点指纹（链式防篡改）
  hash         TEXT NOT NULL,                  -- 本节点指纹（链头）
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_user_task ON evidence_chain(user_id, task_id, id);

-- 内容安全审核台账（微信 mediaCheckAsync 异步结果回写）
-- 一行 = 一次送检；object_key 对应 media_assets.key，trace_id 用于消息推送回写。
CREATE TABLE IF NOT EXISTS media_moderation (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  task_id      TEXT,
  log_id       INTEGER,
  kind         TEXT NOT NULL,                 -- photo | video | ugc
  object_key   TEXT,
  media_url    TEXT,
  trace_id     TEXT,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','pass','risky','review','error','not_configured')),
  detail_json  TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_moderation_key ON media_moderation(object_key);
CREATE INDEX IF NOT EXISTS idx_moderation_user_task ON media_moderation(user_id, task_id);
CREATE INDEX IF NOT EXISTS idx_moderation_trace ON media_moderation(trace_id);

-- 媒体台账：上传时记录真实时长/审核状态，供短视频发布与删除权清理使用
CREATE TABLE IF NOT EXISTS media_assets (
  key              TEXT PRIMARY KEY,
  user_id          INTEGER NOT NULL,
  kind             TEXT NOT NULL,
  purpose          TEXT NOT NULL DEFAULT 'process',
  size             INTEGER NOT NULL,
  duration_sec     REAL,
  duration_checked INTEGER NOT NULL DEFAULT 0,
  moderation       TEXT NOT NULL DEFAULT 'not_configured',
  created_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_user ON media_assets(user_id);
`);

// ---------------------------------------------------------------------------
// 老 commissions 表迁移（2026-11-09）：旧表 expert_role NOT NULL 且带 CHECK，
// 代理佣金行根本插不进去。SQLite 不能改列约束，只能建新表 + 搬数据 + 换名。
// 老账目一律标为 kind='expert_payout' 并写入旧口径说明，金额与状态原样保留。
// ---------------------------------------------------------------------------
(function migrateCommissionLedger() {
  const cols = db.prepare('PRAGMA table_info(commissions)').all();
  if (cols.some(c => c.name === 'kind')) return; // 已是新结构
  db.exec(`
    CREATE TABLE commissions_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      kind TEXT NOT NULL DEFAULT 'expert_payout' CHECK (kind IN ('expert_payout','agent_referral')),
      expert_user_id INTEGER REFERENCES users(id),
      expert_role TEXT,
      agent_id INTEGER,
      gross REAL NOT NULL,
      rate REAL NOT NULL,
      platform_rate REAL,
      amount REAL NOT NULL,
      rule_note TEXT,
      attribution_source TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','settled','reversed')),
      available_at INTEGER NOT NULL,
      settled_at INTEGER,
      reversed_at INTEGER,
      reversal_note TEXT,
      created_at INTEGER NOT NULL
    );
    INSERT INTO commissions_v2
      (id, order_id, kind, expert_user_id, expert_role, agent_id, gross, rate, platform_rate,
       amount, rule_note, attribution_source, status, available_at, settled_at, created_at)
    SELECT id, order_id, 'expert_payout', expert_user_id, expert_role, NULL, gross, rate, NULL,
           amount, '旧版固定分成（70%/60%），2026-11-09 前的历史账目', NULL,
           status, available_at, settled_at, created_at
    FROM commissions;
    DROP TABLE commissions;
    ALTER TABLE commissions_v2 RENAME TO commissions;
    CREATE INDEX IF NOT EXISTS idx_commission_order ON commissions(order_id);
    CREATE INDEX IF NOT EXISTS idx_commission_agent ON commissions(agent_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_commission_status ON commissions(status, available_at);
  `);
  console.log('[db] commissions 账本已迁移到统一结构（历史账目口径保留）');
})();

// 无论新库还是迁移后的老库，到这里 commissions 都已是新结构，索引可以放心建
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_commission_order ON commissions(order_id);
  CREATE INDEX IF NOT EXISTS idx_commission_agent ON commissions(agent_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_commission_status ON commissions(status, available_at);
`);

// 旧库迁移：orders 补 amount（金额）列；SQLite 不支持 IF NOT EXISTS，用 try/catch 幂等
try {
  db.exec('ALTER TABLE orders ADD COLUMN amount REAL;');
} catch (e) {
  // 列已存在，忽略
}

// 佣金归属与订单来源：全部在建单/支付时由服务端写入，前端传什么都不信任。
// acquisition_source 决定导师抽成档位（platform / agent_referred / expert_self）。
try { db.exec('ALTER TABLE orders ADD COLUMN attribution_agent_id INTEGER;'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE orders ADD COLUMN attribution_source TEXT;'); } catch (e) { /* 已存在 */ }
try { db.exec("ALTER TABLE orders ADD COLUMN acquisition_source TEXT NOT NULL DEFAULT 'platform';"); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE orders ADD COLUMN refund_amount REAL NOT NULL DEFAULT 0;'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE orders ADD COLUMN refunded_at INTEGER;'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE orders ADD COLUMN expert_service_key TEXT;'); } catch (e) { /* 已存在 */ }
// 学校/机构团购单的组织标识：与 agent_leads.org_code 匹配，用来判定「谁报备了这所学校」
try { db.exec('ALTER TABLE orders ADD COLUMN org_code TEXT;'); } catch (e) { /* 已存在 */ }
// 线索类型：school=单校/机构；district=区县教育局/多校集团（G 端，过程奖加倍）
try { db.exec("ALTER TABLE agent_leads ADD COLUMN lead_type TEXT NOT NULL DEFAULT 'school';"); } catch (e) { /* 已存在 */ }
// 订单类型（topic=课题造物盒 / expert_service=专家服务 / eval_pdf=终评PDF）与关联专家
try {
  db.exec("ALTER TABLE orders ADD COLUMN order_type TEXT NOT NULL DEFAULT 'topic';");
} catch (e) { /* 列已存在 */ }
try {
  db.exec('ALTER TABLE orders ADD COLUMN expert_user_id INTEGER;');
} catch (e) { /* 列已存在 */ }
// 专家类型（scientist=退休科学家 / phd=海归博士），决定分佣比例
try {
  db.exec("ALTER TABLE users ADD COLUMN expert_type TEXT;");
} catch (e) { /* 列已存在 */ }
// 支付状态机：订单有效期（超时未支付可自动取消 / 人工介入，避免「创建了却永远挂着」）
try {
  db.exec('ALTER TABLE orders ADD COLUMN expires_at INTEGER;');
} catch (e) { /* 列已存在 */ }
// 第三方可信时间戳锚定：把链头指纹交给 TSA 后回写凭证，把「平台自证链」升级为外证链。
// 字段先建好，真实 TSA 服务接入前保持 NULL（见 lib/evidenceChain.js 的 anchorHead）。
try {
  db.exec('ALTER TABLE evidence_chain ADD COLUMN tsa_token TEXT;');
} catch (e) { /* 列已存在 */ }
try {
  db.exec('ALTER TABLE evidence_chain ADD COLUMN tsa_at INTEGER;');
} catch (e) { /* 列已存在 */ }

// 微信支付回调对账字段：transaction_id 用于和商户平台账单逐笔勾对，
// paid_at 是「真实到账时间」（与 created_at 的建单时间不是一回事）。
try {
  db.exec('ALTER TABLE orders ADD COLUMN wx_transaction_id TEXT;');
} catch (e) { /* 列已存在 */ }
try {
  db.exec('ALTER TABLE orders ADD COLUMN paid_at INTEGER;');
} catch (e) { /* 列已存在 */ }
// 激活码核销：造物盒到货后由学生/家长输入盒子上的码，一次性绑定并解锁实验记录权限。
// 旧版只有「生成 + 只存哈希」，没有核销入口——码发了却永远用不上，闭环是断的。
try {
  db.exec('ALTER TABLE orders ADD COLUMN activated_at INTEGER;');
} catch (e) { /* 列已存在 */ }
try {
  db.exec('ALTER TABLE orders ADD COLUMN activated_by INTEGER;');
} catch (e) { /* 列已存在 */ }

// 监护同意的可追溯字段：只记 0/1 无法证明「同意的是哪一版条款」。
// 政策实质更新（新增收集项/新增共享方）后版本号变化，据此识别需重新同意的用户。
try {
  db.exec('ALTER TABLE users ADD COLUMN consent_policy_version TEXT;');
} catch (e) { /* 列已存在 */ }
try {
  db.exec('ALTER TABLE users ADD COLUMN consent_at INTEGER;');
} catch (e) { /* 列已存在 */ }

// ---------------------------------------------------------------------------
// 开发/演示环境种子账号（生产环境跳过）。dev-login 只在允许开发工具时开放。
//
// 名字是"像真人"的：这些账号会作为成果橱窗的作者、专家同行的卡片出现在演示画面上，
// 叫「演示学员」「演示专家」等于把"这是假数据"写在屏幕上。
// openid 必须与 dev-login 的 `dev:<用户名>` 规则一致 —— 演示舱登录同名账号即复用同一行，
// 不会每演示一次就多一个账号（历史遗留：曾经越跑越多，见 backend/scripts/demo-reset.js）。
// ---------------------------------------------------------------------------
// ===========================================================================
// 交付版架构 v2（2026-11-10）：唯一业务对象 Work + 五条闭环的关联表
//   works                 一件作品从领题到被核验的完整生命周期
//   work_nodes            困难节点（每 Work 四个，来自课题的 children 步骤）
//   hint_ladders          L1→L4 提示梯度（节点处不直接给答案）
//   behavior_logs         行为五分类：独立解决/查资料/AI求助/人工求助/放弃
//   work_events           统一事件流 —— 五条闭环共同的回流点，可回放给合伙人看
//   verification_receipts 被采信方核验回执，回写档案（信任闭环的终点）
//   work_exports          四个成果出口，只有 ENDORSED 之后才允许
// 设计要点：所有旧表保持不变，通过 (user_id, task_id) 与 works 关联；
//          老数据即使没有 works 行，也能由 workMachine.reconcile() 推断补齐。
// ===========================================================================
db.exec(`
CREATE TABLE IF NOT EXISTS works (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  work_no          TEXT UNIQUE NOT NULL,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  task_id          TEXT NOT NULL,
  title            TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'CLAIMED'
                   CHECK (status IN ('CLAIMED','BUILDING','SUBMITTED','AI_PASSED',
                                    'ENDORSED','EXPORTED','VERIFIED','PAUSED')),
  paused_from      TEXT,
  stage_entered_at INTEGER NOT NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  UNIQUE(user_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_works_user ON works(user_id, updated_at);

CREATE TABLE IF NOT EXISTS work_nodes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id      INTEGER NOT NULL REFERENCES works(id),
  node_key     TEXT NOT NULL,
  step_id      TEXT NOT NULL,
  title        TEXT NOT NULL,
  trigger_desc TEXT NOT NULL,
  sort         INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','done','abandoned')),
  created_at   INTEGER NOT NULL,
  UNIQUE(work_id, node_key)
);

CREATE TABLE IF NOT EXISTS hint_ladders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id      INTEGER NOT NULL REFERENCES works(id),
  node_id      INTEGER NOT NULL REFERENCES work_nodes(id),
  level        INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  content      TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  UNIQUE(work_id, node_id, level)
);

CREATE TABLE IF NOT EXISTS behavior_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id    INTEGER NOT NULL REFERENCES works(id),
  node_id    INTEGER REFERENCES work_nodes(id),
  kind       TEXT NOT NULL CHECK (kind IN ('independent','lookup','ai_help','human_help','abandon')),
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_behavior_work ON behavior_logs(work_id, created_at);

CREATE TABLE IF NOT EXISTS work_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id       INTEGER NOT NULL REFERENCES works(id),
  from_status   TEXT,
  to_status     TEXT,
  action        TEXT NOT NULL,
  actor_role    TEXT NOT NULL DEFAULT 'student',
  closure       TEXT NOT NULL DEFAULT 'value'
               CHECK (closure IN ('value','trust','commerce','compliance','delivery')),
  payload_json  TEXT NOT NULL DEFAULT '{}',
  evidence_hash TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_events_work ON work_events(work_id, id);

CREATE TABLE IF NOT EXISTS verification_receipts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id       INTEGER NOT NULL REFERENCES works(id),
  verifier_name TEXT NOT NULL,
  verifier_type TEXT NOT NULL DEFAULT 'school'
               CHECK (verifier_type IN ('school','institution','parent','third_party')),
  badge         TEXT NOT NULL,
  result        TEXT NOT NULL CHECK (result IN ('confirmed','disputed')),
  note          TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_receipt_work ON verification_receipts(work_id, created_at);

CREATE TABLE IF NOT EXISTS work_exports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id    INTEGER NOT NULL REFERENCES works(id),
  channel    TEXT NOT NULL CHECK (channel IN
               ('software_copyright','patent','open_source','competition','comprehensive_eval')),
  ref_no     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('prepared','issued','archived')),
  created_at INTEGER NOT NULL,
  UNIQUE(work_id, channel)
);

-- 过程记录：课题不同，过程不同。这里不规定步骤、不判达标，只把「真实发生过的事」
-- 按来源结构化留下来。每条都挂 evidence_chain 指纹，供家长 / 用人单位自行核对。
-- source  谁产生的：student 本人 / system 系统 / library 资料库 / ai / mentor / discussion
-- kind    产生了什么：media / lookup / resource / hint / ai_chat / mentor_request /
--         mentor_reply / discussion / independent / abandon / snapshot
CREATE TABLE IF NOT EXISTS process_records (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id       INTEGER NOT NULL REFERENCES works(id),
  node_id       INTEGER REFERENCES work_nodes(id),
  actor_id      INTEGER,
  actor_role    TEXT NOT NULL DEFAULT 'student',
  source        TEXT NOT NULL CHECK (source IN
                 ('student','system','library','ai','mentor','discussion')),
  kind          TEXT NOT NULL,
  content       TEXT NOT NULL DEFAULT '',
  ref_url       TEXT,
  ref_id        TEXT,
  ref_title     TEXT,
  media_json    TEXT NOT NULL DEFAULT '[]',
  evidence_hash TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_process_records_work ON process_records(work_id, id);
CREATE INDEX IF NOT EXISTS idx_process_records_source ON process_records(work_id, source);
`);

// 订单显式绑定 Work：商业闭环不再是「一笔孤立的钱」，而挂在某一件作品上。
try { db.exec('ALTER TABLE orders ADD COLUMN work_id INTEGER REFERENCES works(id);'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE process_logs ADD COLUMN work_id INTEGER REFERENCES works(id);'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE dossiers ADD COLUMN work_id INTEGER REFERENCES works(id);'); } catch (e) { /* 已存在 */ }

function seedDevUsers() {
  if (process.env.NODE_ENV === 'production') return;
  const now = Date.now();
  const seeds = [
    ['dev:林小满', '林小满', 'student', null],
    ['dev:陈明远', '陈明远', 'expert', 'scientist'],
    ['dev:周韵', '周韵', 'expert', 'phd'],
    ['dev:周岚', '周岚', 'admin', null]
  ];
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO users (openid, nickname, role, expert_type, guardian_consent, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  );
  for (const [openid, nickname, role, expertType] of seeds) stmt.run(openid, nickname, role, expertType, now);
  // 老库里已存在的 dev 账号也要补上同意状态，否则演示链路会被新的同意闸门挡住。
  // 仅限 dev: 前缀且仅在非生产环境；真实注册用户一律默认 0，必须显式授权。
  db.prepare("UPDATE users SET guardian_consent = 1 WHERE openid LIKE 'dev:%' AND guardian_consent = 0").run();
  // 专家类型是导师服务匹配的依据（注意：分成比例已改为平台抽成 8%~20%，
  // 不再由 expert_type 直接决定一个固定比例），缺了会静默断掉分佣闭环，这里兜一层
  db.prepare(
    "UPDATE users SET expert_type = 'scientist' WHERE role = 'expert' AND (expert_type IS NULL OR expert_type = '')"
  ).run();
}
seedDevUsers();

module.exports = { db, DATA_DIR };
