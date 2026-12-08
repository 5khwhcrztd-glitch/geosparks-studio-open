#!/usr/bin/env node
// ============================================================================
// 研迹 · 全链路闭环走查（交付版架构 v2）
//
// 这不是「演示视频脚本」：它启动一个隔离的后端，用真实 HTTP 请求把一件 Work
// 从领题一路推到被外部核验，每一步都断言响应、状态迁移与落库结果，
// 并把请求/响应原文写进 reports/闭环走查.html —— 合伙人看的是跑过的证据。
//
// 隔离：独立端口 10089 + 独立 DATA_DIR（backend/data/closure-demo/），
//      不碰开发库、不碰生产库，可重复运行。
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 10089;
const BASE = `http://127.0.0.1:${PORT}/api`;
// 数据隔离靠「固定目录 + 每次一个新数据库文件名」，不用新建子目录、不删任何文件。
// 新建子目录会让 SQLite 在受管文件系统里挂起（实测：进程活着但连 [env] 日志都不打）。
// 读取放在函数里：verify-all.mjs 是 ESM 静态 import，模块加载时环境变量还没设置。
const DATA_DIR = path.join(ROOT, 'backend', 'data', 'closure-demo');
const FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo', 'closure-fixture.json'), 'utf8'));
const REPORTS = path.join(ROOT, 'reports');
fs.mkdirSync(REPORTS, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (o) => { try { return JSON.stringify(o, null, 2); } catch { return String(o); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let server = null;
let steps = [];
let context = {};
const startedAt = Date.now();

async function api(p, { method = 'GET', data, token, form, raw = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${BASE}/${p}`, {
    method, headers, body: form || (data ? JSON.stringify(data) : undefined)
  });
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { code: r.status, body, raw: raw ? text : undefined };
}

async function step({ phase, closure, title, method, path: p, data, token, form, expect = 200, assert, note, capture }) {
  const t0 = Date.now();
  const r = await api(p, { method, data, token, form, raw: true });
  let assertOk = true;
  let assertMsg = `HTTP ${expect}`;
  try { if (assert) { const v = assert(r.body); if (v !== true && v !== undefined) { assertOk = false; assertMsg = String(v); } } }
  catch (e) { assertOk = false; assertMsg = e.message; }
  const ok = r.code === expect && assertOk;
  const rec = {
    id: steps.length + 1, phase, closure, title,
    method: method || 'GET', path: `/api/${p}`,
    request: form ? '(multipart/form-data：最小合法 JPEG / MP4)' : (data ? json(data) : '(无请求体)'),
    response: r.body && typeof r.body === 'object' ? json(r.body) : String(r.body).slice(0, 1200),
    status: r.code, expect, assertOk, assertMsg, ok, duration: Date.now() - t0, note: note || ''
  };
  steps.push(rec);
  console.log(`${ok ? '✓' : '✗'} [${String(rec.id).padStart(2, '0')}] ${phase} · ${title}  (${r.code}, ${rec.duration}ms)`);
  if (!ok) {
    console.error('   响应：', String(rec.response).slice(0, 500));
    throw new Error(`第 ${rec.id} 步断言失败：${title} —— ${assertMsg}`);
  }
  if (capture) capture(r.body, r.raw);
  return r.body;
}

function photoBuffer() {
  const b = Buffer.alloc(96, 0x20);
  b[0] = 0xFF; b[1] = 0xD8; b[2] = 0xFF; b[3] = 0xE0; b.write('JFIF', 6);
  return b;
}
function videoBuffer() {
  // 最小合法 ISO BMFF：ftyp + mvhd，服务端 containerDurationSec 探测到 45 秒
  const b = Buffer.alloc(256);
  b.write('ftyp', 4, 'ascii'); b.write('isom', 8, 'ascii');
  b.write('mvhd', 32, 'ascii');
  b[36] = 0; b.writeUInt32BE(1000, 48); b.writeUInt32BE(45000, 52);
  return b;
}
function uploadForm(kind, buf, name) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  fd.append('kind', kind);
  fd.append('purpose', 'process');
  return fd;
}

async function startServer() {
  // 每次一个新数据库文件名 = 全新库，不删文件、不新建子目录。
  const dbFile = process.env.CLOSURE_DB_FILE || `closure-${Date.now()}.db`;
  if (fs.existsSync(path.join(DATA_DIR, dbFile))) {
    throw new Error(`数据库文件已存在，请换一个 CLOSURE_DB_FILE：${dbFile}`);
  }
  const env = {
    ...process.env,
    NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(PORT),
    DATA_DIR,
    DB_FILE: dbFile,
    // 内存日志不产生任何需要删除的 -journal 文件；生产库仍是 WAL。
    DB_JOURNAL_MODE: 'MEMORY',
    ALLOW_DEV_TOOLS: '1', ALLOW_MOCK_PAY: '1', UGC_ENABLED: '0', CONTENT_SECURITY: '0',
    SESSION_SECRET: 'closure_demo_session_9f2e4b7a0c83d615e',
    EXPERT_SECRET: 'closure_demo_expert_3c8f1d5a7b92e046f',
    MEDIA_SIGN_SECRET: 'closure_demo_media_b41e9c73a0d5f286',
    PUBLIC_BASE_URL: `http://127.0.0.1:${PORT}`,
    PDF_FONT_PATH: ''
  };
  server = spawn(process.execPath, ['backend/server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', d => { log += d.toString(); });
  server.stderr.on('data', d => { log += d.toString(); });
  // 冷启动在受管文件系统里可能很慢（实测 require('express') 单独 6s、整体 14s）。
  // 以前只等 12s，环境一慢就误判「后端启动失败」；给到 36s 并保留进程退出检测。
  for (let i = 0; i < 120; i++) {
    try { const r = await api('health'); if (r.code === 200) return; } catch { /* 还没起来 */ }
    if (server.exitCode !== null) throw new Error('后端启动失败：\n' + log.slice(-2000));
    await sleep(300);
  }
  throw new Error('后端启动超时（已等 36s）：\n' + log.slice(-2000));
}

export async function runClosure() {
  steps = []; context = {};
  await startServer();
  try {
    const F = FIXTURE;

    // ---- 合规闭环：身份与监护人同意（服务端闸门） --------------------------
    await step({
      phase: '准备', closure: 'compliance', title: '后端健康检查', path: 'health',
      assert: b => b.status === 'ok' || '健康接口未返回 ok'
    });
    await step({
      phase: '准备', closure: 'compliance', title: '学生登录（演示身份）', method: 'POST', path: 'auth/dev-login',
      data: { username: F.actors.student.username, role: 'student' },
      assert: b => !!b.token || '未拿到会话令牌',
      capture: b => { context.student = b.token; }
    });
    await step({
      phase: '准备', closure: 'compliance', title: '监护人知情同意登记（带政策版本）', method: 'POST',
      path: 'account/consent', token: context.student,
      data: { guardianName: '', policyVersion: F.actors.student.guardianConsent.policyVersion },
      assert: b => b.status === 'success' || '同意未落库',
      note: '此后所有影像上传 / 付费 / 档案生成都由服务端校验；前端伪造字段绕不过'
    });

    // ---- 媒体：服务端真实校验魔数与时长 ------------------------------------
    await step({
      phase: '准备', closure: 'value', title: '上传过程照片（JPEG 魔数校验）', method: 'POST', path: 'upload',
      token: context.student, form: uploadForm('photo', photoBuffer(), 'step.jpg'),
      assert: b => !!b.url && !!b.key || '上传未返回本站地址',
      capture: b => { context.photoUrl = b.url; }
    });
    await step({
      phase: '准备', closure: 'value', title: '上传过程视频（服务端探测 45s）', method: 'POST', path: 'upload',
      token: context.student, form: uploadForm('video', videoBuffer(), 'step.mp4'),
      assert: b => b.durationChecked === true && b.durationSec === 45 || `时长探测异常：${b.durationSec}`,
      capture: b => { context.videoUrl = b.url; },
      note: '时长从 MP4 容器元数据读取，不信任客户端上报'
    });

    // ---- ① 任务台：领题创建唯一 Work ---------------------------------------
    const claim = await step({
      phase: '① 任务台', closure: 'value', title: '领题 → 创建唯一 Work', method: 'POST', path: 'work/claim',
      token: context.student, data: { taskId: F.topic.taskId },
      assert: b => b.data?.nodes?.length === 4 && b.data?.hints?.length === 16 || '困难节点/提示梯度不齐（应 4/16）',
      capture: b => { context.workId = b.data.work.id; context.workNo = b.data.work.work_no; context.nodes = b.data.nodes; },
      note: '课题只有 3 个阶段，状态机自动补第 4 个通用阶段，保证判据在任何课题上都成立'
    });
    await step({
      phase: '① 任务台', closure: 'value', title: '启动制作（CLAIMED → BUILDING）', method: 'POST',
      path: 'work/build/start', token: context.student, data: { workId: context.workId },
      assert: b => b.data.work.status === 'BUILDING' || '状态未迁移'
    });

    // ---- ② 提交台：困难节点 / 提示梯度 / 五分类 / 留痕 ----------------------
    for (const lv of F.hintLadder.levels) {
      await step({
        phase: '② 提交台', closure: 'value', title: `困难节点取用 L${lv} 提示`, method: 'POST',
        path: 'work/node/hint', token: context.student,
        data: { workId: context.workId, nodeId: context.nodes[0].id, level: lv },
        assert: b => b.hint?.level === lv || '提示级别不符',
        note: lv === 4 ? 'L4 也只收紧「下一步该验证什么」，不揭晓答案' : '节点处不直接给答案'
      });
    }
    for (let i = 0; i < F.behaviors.length; i++) {
      const bh = F.behaviors[i];
      await step({
        phase: '② 提交台', closure: 'value', title: `行为五分类落库：${bh.label}`, method: 'POST',
        path: 'work/node/behavior', token: context.student,
        data: { workId: context.workId, nodeId: context.nodes[Math.min(i, 3)].id, kind: bh.kind, note: bh.note },
        assert: b => b.status === 'success' || '行为未落库',
        note: bh.kind === 'abandon' ? '放弃必须写理由，理由本身进留痕；不评分、不排名' : '这是「解决问题方式报告」的数据地基'
      });
    }
    for (let i = 0; i < F.logs.length; i++) {
      const lg = F.logs[i];
      await step({
        phase: '② 提交台', closure: 'value', title: `过程留痕 ${i + 1}/4`, method: 'POST',
        path: 'work/log', token: context.student,
        data: {
          workId: context.workId, stepId: context.nodes[lg.step].step_id,
          photoUrl: context.photoUrl, videoUrl: context.videoUrl, videoDuration: 45, note: lg.note
        },
        assert: b => b.status === 'success' && !!b.evidenceHash || '留痕未入库或未写存证',
        note: i === 3 ? '阴性结果也照实写，不先射箭后画靶' : '影像本人上传、私有读、带时间水印'
      });
    }
    await step({
      phase: '② 提交台', closure: 'value', title: '提交作品（BUILDING → SUBMITTED）', method: 'POST',
      path: 'work/submit', token: context.student, data: { workId: context.workId },
      assert: b => b.data.work.status === 'SUBMITTED' || '状态未迁移',
      note: '服务端强校验 ≥4 条本人留痕 + ≥1 条行为记录'
    });
    await step({
      phase: '② 裁判席', closure: 'trust', title: 'AI 完整性预审（SUBMITTED → AI_PASSED）', method: 'POST',
      path: 'work/ai-pass', token: context.student, data: { workId: context.workId },
      assert: b => b.qualifiedLogs === 4 && b.data.work.status === 'AI_PASSED' || '预审结论异常',
      note: '只验完整性（留痕条数 / 真实时长 / 内容安全），不评价值、不打分'
    });
    await step({
      phase: '② 状态机', closure: 'delivery', title: '负向断言：跳步 / 重复预审必须被拒', method: 'POST',
      path: 'work/ai-pass', token: context.student, data: { workId: context.workId }, expect: 409,
      assert: b => b.code === 'WORK_STAGE_INVALID' || '状态机没有挡住跳步',
      note: '证明主链不能跳步、不能倒序，前端自改 state 无效'
    });

    // ---- ③ 签字台：真人署名，只验真假 --------------------------------------
    await step({
      phase: '③ 签字台', closure: 'trust', title: '签字人登录（独立角色）', method: 'POST', path: 'auth/dev-login',
      data: { username: F.actors.signer.username, role: 'expert', expertType: 'scientist' },
      assert: b => !!b.token || '未拿到专家令牌',
      capture: b => { context.expert = b.token; }
    });
    await step({
      phase: '③ 签字台', closure: 'trust', title: '负向断言：含「优秀 / 推荐 / 升学」的签字意见被拒',
      method: 'POST', path: 'work/endorse', token: context.expert, expect: 422,
      data: { workId: context.workId, note: F.signature.forbiddenExample },
      assert: b => b.code === 'ENDORSE_VALUE_JUDGEMENT' || '价值判断措辞没有被硬拦',
      note: 'U2：只验真假，不评价值；不出推荐函、不包装成升学依据'
    });
    await step({
      phase: '③ 签字台', closure: 'trust', title: '真人署名确认（AI_PASSED → ENDORSED）', method: 'POST',
      path: 'work/endorse', token: context.expert,
      data: { workId: context.workId, note: F.signature.note },
      assert: b => b.status === 'success' && !!b.signature || '签名未生成',
      note: '服务端 HMAC 签名与档案绑定、可查验；签字人未从被验收方取酬（U4）'
    });

    // ---- ④ 记录册：四个成果出口，且验真编号冻结 ----------------------------
    let frozenBadge = null;
    for (let i = 0; i < F.exports.length; i++) {
      const ch = F.exports[i];
      await step({
        phase: '④ 记录册', closure: 'trust', title: `成果出口：${ch}${i === 0 ? '（ENDORSED → EXPORTED）' : ''}`,
        method: 'POST', path: 'work/export', token: context.student,
        data: { workId: context.workId, channel: ch },
        assert: b => b.status === 'success' && !!b.badge || '出口未生成',
        capture: b => { if (i === 0) frozenBadge = b.badge; context[`badge${i}`] = b.badge; },
        note: i === 0 ? '首次出口封链：此后任何出口/核验都不再追加存证节点' : '再次出口不得改变已发出 PDF 上的验真二维码'
      });
    }
    const badges = F.exports.map((_, i) => context[`badge${i}`]);
    steps.push({
      id: steps.length + 1, phase: '④ 记录册', closure: 'trust', title: '断言：多次出口后验真编号不变（链头冻结）',
      method: 'ASSERT', path: '—', request: json(badges), response: json({ allEqual: badges.every(b => b === frozenBadge) }),
      status: 200, expect: 200, assertOk: badges.every(b => b === frozenBadge), assertMsg: '所有 badge 必须相同',
      ok: badges.every(b => b === frozenBadge), duration: 0,
      note: '若核验时再写存证节点，链头漂移会让已发到学校的 PDF 二维码当场失效'
    });
    if (!steps[steps.length - 1].ok) throw new Error('验真编号未冻结');
    console.log(`✓ [${String(steps.length).padStart(2, '0')}] ④ 记录册 · 验真编号冻结  (${frozenBadge})`);
    context.badge = frozenBadge;

    // ---- ⑤ 核验台：公开验真 + 回执回写 ------------------------------------
    await step({
      phase: '⑤ 核验台', closure: 'trust', title: '公开验真接口 /api/verify/:badge', path: `verify/${context.badge}`,
      assert: b => b.valid === true && b.nodeCount > 0 || '整链校验未通过',
      note: '只回节点类型 / 时间 / 截断指纹，不含姓名、影像等个人信息'
    });
    // HTML 验真页不在 /api 下，单独发裸请求并把原文记进证据
    const htmlRes = await fetch(`http://127.0.0.1:${PORT}/verify/${context.badge}`);
    const htmlText = await htmlRes.text();
    const htmlOk = htmlRes.status === 200 && htmlText.includes('整链校验通过');
    steps.push({
      id: steps.length + 1, phase: '⑤ 核验台', closure: 'trust', title: 'HTML 验真页可打开（老师扫码落点）',
      method: 'GET', path: `/verify/${context.badge}`, request: '(无请求体)',
      response: htmlText.slice(0, 900) + '\n…（HTML 截断）',
      status: htmlRes.status, expect: 200, assertOk: htmlOk,
      assertMsg: htmlOk ? 'HTTP 200 + 整链校验通过' : '验真页未正确渲染',
      ok: htmlOk, duration: 0, note: '二维码指向这里；验真页只展示节点类型、时间与指纹'
    });
    if (!htmlOk) throw new Error('HTML 验真页未通过');
    console.log(`✓ [${String(steps.length).padStart(2, '0')}] ⑤ 核验台 · HTML 验真页  (${htmlRes.status})`);

    await step({
      phase: '⑤ 核验台', closure: 'trust', title: '被采信方核验回执回写（EXPORTED → VERIFIED）', method: 'POST',
      path: 'work/verification',
      data: {
        badge: context.badge, verifierName: F.actors.verifier.name,
        verifierType: F.actors.verifier.type, result: 'confirmed', note: '字段与材料一致，已核对过程影像与提交时间'
      },
      assert: b => b.verified === true && b.workStatus === 'VERIFIED' || '核验回执未回写',
      note: '回执只写 verification_receipts + work_events，不追加存证节点，链头保持冻结'
    });
    await step({
      phase: '⑤ 核验台', closure: 'trust', title: '第二位核验方核对（回执累计）', method: 'POST',
      path: 'work/verification',
      data: {
        badge: context.badge, verifierName: F.actors.secondVerifier.name,
        verifierType: F.actors.secondVerifier.type, result: 'confirmed', note: '抽核通过'
      },
      assert: b => b.receiptCount === 2 || `回执数应为 2，实际 ${b.receiptCount}`
    });
    const confirmed = await step({
      phase: '⑤ 核验台', closure: 'trust', title: '验真页回显「已被外部核对 2 次」', path: `verify/${context.badge}`,
      assert: b => b.verificationCount === 2 || `验真页未回显核验次数：${b.verificationCount}`
    });

    // ---- ③ 商业闭环：订单挂 Work，付费状态服务端判定 -----------------------
    await step({
      phase: '③ 商业', closure: 'commerce', title: '按课题下单（订单绑定 work_id）', method: 'POST',
      path: 'order/create', token: context.student,
      data: { taskId: F.topic.taskId, customerInfo: { name: '演示收货人', note: '虚拟数据' } },
      assert: b => Number.isInteger(b.orderId) && b.workId === context.workId || '订单未绑定到本件 Work',
      capture: b => { context.orderId = b.orderId; context.activationCode = b.activationCode; },
      note: '订单挂在作品上，商业闭环不再是一笔孤立的钱'
    });
    await step({
      phase: '③ 商业', closure: 'commerce', title: '服务端确认支付（不是前端自判）', method: 'POST',
      path: `order/${context.orderId}/pay`, token: context.student, data: {},
      assert: b => b.status === 'paid' || '服务端未确认支付',
      note: '演示走服务端 mock 通道并明确标注；真实上线须接微信支付回调验签'
    });
    await step({
      phase: '③ 商业', closure: 'commerce', title: '造物盒激活码核销', method: 'POST',
      path: 'order/activate', token: context.student, data: { code: context.activationCode },
      assert: b => b.status === 'activated' || `激活码核销失败：${b.status}`,
      note: '码只存哈希，一次性核销，防共享转卖'
    });

    // ---- ④ 合规闭环：数据可携带 --------------------------------------------
    await step({
      phase: '④ 合规', closure: 'compliance', title: '导出本人全部数据（数据可携带权）', path: 'account/export',
      token: context.student, assert: b => !!b.user || '导出内容为空',
      note: '导出 / 更正 / 删除 / 撤回同意四项均在「我的」有真实入口'
    });

    // ---- 终检：同一个 Work 上的五条闭环 ------------------------------------
    const final = await step({
      phase: '终检', closure: 'delivery', title: '五条闭环客观判据汇总', path: 'work/current', token: context.student,
      assert: b => {
        const s = b.data.summary;
        return (s.passed >= 4 && s.total === 5 && b.data.work.status === 'VERIFIED') || `闭环 ${s.passed}/${s.total}，状态 ${b.data.work.status}`;
      },
      capture: b => { context.final = b.data; },
      note: '第 ⑤ 条交付闭环由 npm run verify:all 的构建与预检结果判定；单独跑本脚本时为 4/5'
    });
    const visited = new Set(context.final.timeline.map(e => e.to_status).filter(Boolean));
    const allStages = F.expectedResult.stages.every(s => visited.has(s));
    steps.push({
      id: steps.length + 1, phase: '终检', closure: 'delivery', title: '断言：七个状态全部由服务端迁移过',
      method: 'ASSERT', path: '—', request: json(F.expectedResult.stages),
      response: json({ visited: [...visited], allStages }),
      status: 200, expect: 200, assertOk: allStages, assertMsg: '七个状态必须都在时间线里',
      ok: allStages, duration: 0, note: '时间线是可回放的证据流，不是页面上的进度条'
    });
    if (!allStages) throw new Error('状态迁移不完整');
    console.log(`✓ [${String(steps.length).padStart(2, '0')}] 终检 · 七状态迁移完整`);

    context.durationMs = Date.now() - startedAt;
    context.finalStatus = context.final.work.status;
    context.closures = context.final.summary;
    context.badgeFinal = context.badge;
    context.verifyCount = Number(confirmed.verificationCount || 0);
    return { steps, context, ok: true };
  } finally {
    if (server && server.exitCode === null) {
      server.kill('SIGTERM');
      await sleep(200);
    }
  }
}

// ---------------------------------------------------------------------------
// 给合伙人看的走查报告：浅色、可展开每一步的真实请求/响应、明确「不可上线」
// ---------------------------------------------------------------------------
export function writeReport({ steps: S, context: C, extra = {} }) {
  const pass = S.filter(s => s.ok).length;
  const closures = C.closures?.closures || [];
  const stageList = FIXTURE.expectedResult.stages;
  const visited = new Set((C.final?.timeline || []).map(e => e.to_status).filter(Boolean));
  const pending = FIXTURE.pendingReplacement;
  const delivery = extra.delivery || null;

  const stepRows = S.map(s => `
    <details class="step ${s.ok ? '' : 'fail'}">
      <summary>
        <span class="num">${String(s.id).padStart(2, '0')}</span>
        <span class="mark">${s.ok ? '✓' : '✗'}</span>
        <span class="phase">${esc(s.phase)}</span>
        <span class="title">${esc(s.title)}</span>
        <span class="http">${esc(s.method)} ${s.status}</span>
        <span class="ms">${s.duration}ms</span>
      </summary>
      <div class="body">
        <div class="grid2">
          <div><div class="lbl">请求</div><div class="path">${esc(s.path)}</div><pre>${esc(s.request)}</pre></div>
          <div><div class="lbl">响应（原文）</div><div class="path">HTTP ${s.status} · 断言 ${esc(s.assertMsg)}</div><pre>${esc(s.response)}</pre></div>
        </div>
        ${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}
      </div>
    </details>`).join('');

  const closureCards = closures.map(c => `
    <div class="cl ${c.ok ? 'ok' : 'no'}">
      <div class="cl-head"><b>${esc(c.name)}</b><span>${c.ok ? '✓ 已达成' : '· 待补齐'}</span></div>
      ${c.checks.map(([l, ok, v]) => `<div class="chk">${ok ? '✓' : '○'} ${esc(l)}：<em>${esc(v)}</em></div>`).join('')}
    </div>`).join('');

  const stages = stageList.map((s, i) => `
    <div class="stage ${visited.has(s) ? 'on' : ''}"><span>${i + 1}</span><b>${esc(s)}</b><small>${visited.has(s) ? '服务端已迁移' : '未到达'}</small></div>
    ${i < stageList.length - 1 ? '<div class="arrow">→</div>' : ''}`).join('');

  const pendingRows = pending.map(p => `
    <tr><td>${p.id}</td><td><b>${esc(p.item)}</b></td><td>${esc(p.demoValue)}</td><td>${esc(p.why)}</td></tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>研迹 · 全链路闭环走查报告</title>
<style>
:root{--bg:#f6f7f5;--card:#fff;--line:#e4e4dd;--ink:#1c1c1a;--sub:#6c6d67;--green:#3f6420;--soft:#eaf3de;--amber:#a35a3a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6}
.wrap{max-width:1080px;margin:0 auto;padding:40px 24px 80px}
h1{font-size:32px;margin:0 0 6px}h2{font-size:21px;margin:38px 0 14px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.lead{color:var(--sub);font-size:14px}
.hero{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px;margin-top:22px}
.banner{background:var(--soft);border:1px solid #b7d58a;color:#27500a;border-radius:10px;padding:14px 18px;font-weight:600;margin:16px 0}
.banner.warn{background:#fdf3ec;border-color:#e6cbb6;color:#8a4a26;font-weight:400}
.kpis{display:flex;flex-wrap:wrap;gap:14px;margin-top:18px}.kpi{flex:1;min-width:150px;background:#fafbf7;border:1px solid var(--line);border-radius:12px;padding:16px}
.kpi b{display:block;font-size:28px;color:var(--green)}.kpi span{font-size:12px;color:var(--sub)}
.stages{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.stage{background:#f0f1ec;border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-width:118px;text-align:center}
.stage.on{background:var(--soft);border-color:#b7d58a}.stage span{display:block;font-size:11px;color:var(--sub)}
.stage b{display:block;font-size:13px;margin:3px 0}.stage small{display:block;font-size:10px;color:var(--sub)}
.stage.on small{color:var(--green)}.arrow{color:#a8aa9f}
.cls{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.cl{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
.cl.ok{border-left:4px solid var(--green)}.cl.no{border-left:4px solid var(--amber)}
.cl-head{display:flex;justify-content:space-between;font-size:15px;margin-bottom:10px}.cl-head span{color:var(--green);font-size:13px}
.cl.no .cl-head span{color:var(--amber)}.chk{font-size:12px;color:var(--sub);padding:2px 0}.chk em{font-style:normal;color:var(--ink)}
.step{background:var(--card);border:1px solid var(--line);border-radius:10px;margin-bottom:8px;overflow:hidden}
.step.fail{border-color:#e3b9a4}.step summary{display:flex;align-items:center;gap:12px;padding:12px 16px;cursor:pointer;list-style:none}
.step summary::-webkit-details-marker{display:none}.step summary:hover{background:#fafbf7}
.num{font-size:11px;color:#a4a59e;width:24px}.mark{color:var(--green);font-weight:700}.step.fail .mark{color:var(--amber)}
.phase{font-size:11px;color:#7d7e77;background:#f1f2ee;border-radius:5px;padding:2px 8px;white-space:nowrap}
.title{flex:1;font-size:14px}.http{font-size:11px;color:var(--sub);font-family:ui-monospace,Menlo,monospace}.ms{font-size:11px;color:#b0b1aa;width:56px;text-align:right}
.body{padding:0 16px 16px;border-top:1px solid var(--line)}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
.lbl{font-size:11px;color:var(--sub);margin-bottom:4px}.path{font-size:11px;font-family:ui-monospace,Menlo,monospace;color:#4b5c38;margin-bottom:6px}
pre{background:#f7f8f4;border:1px solid var(--line);border-radius:8px;padding:10px;font-size:11px;line-height:1.5;overflow:auto;max-height:260px;white-space:pre-wrap;word-break:break-all;margin:0}
.note{font-size:12px;color:#6c6d67;background:#f4f5f0;border-left:3px solid #b7c9a0;padding:8px 12px;margin-top:12px;border-radius:6px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:12px;overflow:hidden;font-size:12px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#f1f2ee;color:var(--sub);font-weight:500}
.foot{color:#9a9b94;font-size:12px;margin-top:40px;text-align:center;line-height:1.9}
code{background:#f1f2ee;padding:1px 5px;border-radius:4px;font-size:11px}
@media(max-width:700px){.grid2{grid-template-columns:1fr}.http,.ms{display:none}}
</style></head><body><div class="wrap">
<h1>研迹 · 全链路闭环走查报告</h1>
<div class="lead">生成时间 ${new Date().toLocaleString('zh-CN')} · 研迹 · 学生课题记录与验收台账 · 交付版架构 v2</div>

<div class="hero">
  <div class="banner">${pass === S.length ? '✓ 全链路真实跑通' : '✗ 存在未通过步骤'}：${pass}/${S.length} 个环节通过断言，状态到 <b>${esc(C.finalStatus || '—')}</b>，五闭环 <b>${C.closures ? `${C.closures.passed}/${C.closures.total}` : '—'}</b></div>
  <div class="banner warn">⚠ 这是一份<strong>链路验证</strong>报告，不是上线许可。所有姓名、机构、凭证均为虚拟值；上线前必须由运营方本人补齐下方 8 类真值，并跑严格档 <code>npm run preflight:prod</code>。</div>
  <div class="kpis">
    <div class="kpi"><b>${pass}/${S.length}</b><span>真实 HTTP 环节通过</span></div>
    <div class="kpi"><b>${C.closures ? `${C.closures.passed}/${C.closures.total}` : '—'}</b><span>五条闭环客观判据</span></div>
    <div class="kpi"><b>${(C.final?.timeline || []).length}</b><span>可回放事件</span></div>
    <div class="kpi"><b>${esc(C.badgeFinal || '—')}</b><span>验真编号（已冻结）</span></div>
    <div class="kpi"><b>${((C.durationMs || 0) / relevantTimeUnit()).toFixed(1)}s</b><span>全程耗时</span></div>
  </div>
</div>

<h2>一、状态机：七个状态，服务端逐步迁移</h2>
<div class="stages">${stages}</div>
<div class="note" style="margin-top:14px">负向断言已验证：跳步 / 重复预审返回 <code>409 WORK_STAGE_INVALID</code>；含「优秀 / 推荐 / 升学」的签字意见返回 <code>422 ENDORSE_VALUE_JUDGEMENT</code>。前端改不出状态，只能回读服务端。</div>

<h2>二、五条闭环的客观判据（同一件 Work 上的五个视图）</h2>
<div class="cls">${closureCards}</div>
${delivery ? `<div class="note" style="margin-top:14px">⑤ 交付闭环实测：生产构建 <b>${delivery.buildOk ? '通过' : '未通过'}</b>（${esc(delivery.pages)} 页 / ${esc(delivery.maps)} 个 source map）、演示档预检 <b>${delivery.preflightOk ? '0 项阻断' : '有阻断'}</b>、上传包指向 <code>${esc(delivery.miniprogramRoot)}</code>、urlCheck=${esc(delivery.urlCheck)}。</div>` : '<div class="note" style="margin-top:14px">⑤ 交付闭环由 <code>npm run verify:all</code> 的构建与预检结果判定；单独跑 e2e 时不计达成（诚实不刷绿）。</div>'}

<h2>三、逐步证据（点开任一步看真实请求与响应原文）</h2>
${stepRows}

<h2>四、虚拟数据与上线前 8 类必换真值</h2>
<div class="note">演示数据落在独立 <code>backend/data/closure-demo/</code>，与开发库、生产库物理隔离，可一键重置。它只证明链路自洽，<b>不冒充真实签字、真实交易或真实学生成果</b>。</div>
<table style="margin-top:14px"><tr><th>#</th><th>需运营方本人确认</th><th>本次用的虚拟值</th><th>为什么不能一直用</th></tr>${pendingRows}</table>

<h2>五、这套架构自己能证明的几件事</h2>
<div class="cls">
  <div class="cl ok"><div class="cl-head"><b>一条主链，不能跳步</b><span>✓</span></div><div class="chk">七个状态只允许按序迁移，跳步 409</div><div class="chk">旧接口的动作也汇入同一条 work_events，不产生第二套事实源</div></div>
  <div class="cl ok"><div class="cl-head"><b>签字与核验互相咬合</b><span>✓</span></div><div class="chk">验真编号在首次出口时冻结，后续出口与核验不再追加存证节点</div><div class="chk">核验回执回写档案，验真页显示「已被外部核对 N 次」</div></div>
  <div class="cl ok"><div class="cl-head"><b>前端不自判权威</b><span>✓</span></div><div class="chk">已支付 / 已预审 / 已签字 / 已核验一律服务端落库后回读</div><div class="chk">三个主 tab 已从本地假 state 换成统一 Work 数据层</div></div>
  <div class="cl ok"><div class="cl-head"><b>演示与上线物理隔离</b><span>✓</span></div><div class="chk">虚拟数据独立 DATA_DIR，演示凭证只在 demo 档预检放行</div><div class="chk">严格档会硬拦演示主体与演示域名，结论仍写「不可上线」</div></div>
</div>

<div class="foot">研迹 · 把学生做过的事，变成能被外人核对的记录。<br>
只验真假，不评价值 · 不提供按人检索 · 不向被记录方收取查看自己记录的费用 · 不包装成升学依据<br>
报告由 <code>npm run verify:all</code> 自动生成，证据来自真实 HTTP 请求与产物实测。</div>
</div></body></html>`;
  fs.writeFileSync(path.join(REPORTS, '闭环走查.html'), html, 'utf8');
  fs.writeFileSync(path.join(REPORTS, '闭环走查.json'), JSON.stringify({ steps: S, context: C, extra }, null, 2), 'utf8');
  console.log(`\n报告已生成：reports/闭环走查.html（${pass}/${S.length} 步通过）`);
}
function relevantTimeUnit() { return 1000; }

// 独立运行：跑链路 + 出报告（交付闭环显示「由 verify:all 判定」）
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runClosure()
    .then(({ steps: S, context: C }) => writeReport({ steps: S, context: C }))
    .catch(e => { console.error('\n✗ 走查失败：', e.message); process.exit(1); });
}
