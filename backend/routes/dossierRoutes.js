// ============================================================================
// 档案路由：我的档案列表 / 防伪 PDF 导出
// PDF 导出强校验：必须本人档案 + 专家已背书（修复原版无归属校验漏洞）
// ============================================================================
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { db } = require('../db');

// 验真页公网地址：生产部署时在 .env 配 PUBLIC_BASE_URL（如 https://api.yanji.cn）
const PUBLIC_BASE = (process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${process.env.PORT || 10087}`).replace(/\/$/, '');
const { requireAuth, requireGuardianConsent } = require('../middleware/auth');
const { verifyChain, evidenceBadge, appendEvidence } = require('../lib/evidenceChain');
const { withTransaction } = require('../lib/tx');
const wm = require('../lib/workMachine'); // 旧 PDF 导出汇入统一 Work 事件流

const router = express.Router();

// ---------------------------------------------------------------------------
// 中文字体：只允许「可自由嵌入 PDF」的开源字体
//
// 为什么不能用苹方/微软雅黑/思源以外的商业字体：
//   PDF 会把字体的字形子集嵌进文件，属于「字体嵌入/再分发」。苹方（PingFang）、
//   STHeiti、Hiragino、微软雅黑 都是商业授权字体，嵌入后随档案发给学校/平台，
//   合规上就是未经许可的再分发——这是最容易被忽略、也最容易被字体厂商追责的一条。
//
// 允许清单（均为 SIL OFL 1.1 或等价自由许可，明确允许嵌入与商用）：
//   Noto Sans CJK / Noto Sans SC（Google，OFL）
//   Source Han Sans / 思源黑体（Adobe，OFL）
//   文泉驿微米黑 / 文泉驿正黑（GPLv2 + 字体嵌入例外）
//   更纱黑体 Sarasa Gothic（OFL）
//   AR PL UMing / UKai（文鼎，Arphic Public License，允许嵌入）
//
// 生产部署请显式设置 PDF_FONT_PATH 指向其中一个；没有时回退英文版式，
// 宁可少中文，也不嵌入没有授权的字体。
// ---------------------------------------------------------------------------
const OFL_FONT_PATTERNS = [
  /noto[\s_-]?sans[\s_-]?(cjk|sc|tc)/i,
  /notoserif(cjk|sc)/i,
  /source[\s_-]?han/i,
  /思源/,
  /wqy|wenquanyi/i,
  /sarasa/i,
  /uming|ukai/i
];

function fontLicenseOf(p) {
  const base = path.basename(p);
  if (/wqy|wenquanyi|uming|ukai/i.test(base)) return 'GPLv2 + 字体嵌入例外 / Arphic Public License';
  return 'SIL Open Font License 1.1';
}

function isEmbeddableFont(p) {
  // 系统专有字体目录一律拒绝（macOS 的苹方/黑体、Windows 的微软雅黑都在这里）
  if (/^\/System\/Library\/Fonts\//.test(p) || /^\/Library\/Fonts\//.test(p)) return false;
  return OFL_FONT_PATTERNS.some(re => re.test(path.basename(p)));
}

function resolveCjkFont() {
  const candidates = [
    process.env.PDF_FONT_PATH,
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc',
    '/usr/local/share/fonts/NotoSansSC-Regular.otf',
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
    '/usr/share/fonts/truetype/arphic/uming.ttc'
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      if (!isEmbeddableFont(p)) {
        if (!warnedFonts.has(p)) {
          warnedFonts.add(p);
          console.error(
            `[font] 拒绝嵌入非自由许可字体：${p}\n` +
            '       商业字体（苹方/微软雅黑/黑体等）嵌入 PDF 属于未授权再分发，请改用 Noto Sans CJK / 思源黑体 / 文泉驿。'
          );
        }
        continue;
      }
      return { path: p, license: fontLicenseOf(p) };
    } catch { /* 读取失败换下一个 */ }
  }
  return null;
}

const warnedFonts = new Set();

const IS_PROD = process.env.NODE_ENV === 'production';
// 生产 PDF 不再出现「演示数据」字样：那是给投资人看的注脚，印在交给学校的材料上是自毁
const FOOTER_NOTE = IS_PROD
  ? '本材料为过程性学习成果佐证，供综合素质评价平台上传参考；不构成官方认证。'
  : '演示数据 · 尚未接入真实认证体系，不具备升学认证效力';

// 启动即探一次字体：等到用户点「导出 PDF」才发现没中文，是最糟的发现时机
const STARTUP_FONT = resolveCjkFont();
if (STARTUP_FONT) {
  console.log(`[font] PDF 中文字体：${path.basename(STARTUP_FONT.path)}（${STARTUP_FONT.license}）`);
} else {
  console.warn('[font] 未找到可嵌入的开源中文字体，PDF 将回退英文版式。生产请执行 apt install fonts-noto-cjk，或设置 PDF_FONT_PATH。');
}

router.get('/dossier/my', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, task_id, status, expert_id, endorsement_note, verified_at, created_at FROM dossiers WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json({ data: rows });
});

// GET /api/dossier/evidence?taskId= —— 本人某课题的存证链状态（做题台展示）
router.get('/dossier/evidence', requireAuth, (req, res) => {
  const taskId = String(req.query.taskId || '');
  if (!taskId) return res.status(400).json({ error: '缺少 taskId' });
  const v = verifyChain(req.user.id, taskId);
  const badge = evidenceBadge(req.user.id, taskId);
  res.json({
    data: {
      taskId,
      nodeCount: v.count,
      valid: v.valid,
      brokenAt: v.brokenAt,
      badge: badge.badge,           // 形如 EVID-A1B2-C3D4（链头指纹）
      headHash: v.headHash
    }
  });
});

// 导出未成年人档案前须已获监护人同意
router.get('/dossier/export-pdf', requireAuth, requireGuardianConsent, async (req, res) => {
  const dossierId = parseInt(req.query.dossierId, 10);
  const dossier = Number.isInteger(dossierId)
    ? db.prepare('SELECT * FROM dossiers WHERE id = ?').get(dossierId)
    : null;
  if (!dossier || dossier.user_id !== req.user.id) {
    return res.status(404).json({ error: '档案不存在' });
  }
  if (dossier.status !== 'EXPERT_VERIFIED') {
    return res.status(403).json({ error: '档案未完结或未通过专家认证' });
  }

  const dossierHash = crypto.createHash('sha256')
    .update(`${dossier.id}|${dossier.user_id}|${dossier.verified_at}`)
    .digest('hex').slice(0, 16);

  // 🔐 存证链校验：整链重算，任何篡改在此暴露
  const chain = verifyChain(dossier.user_id, dossier.task_id);
  const evBadge = chain.valid && chain.headHash
    ? `EVID-${chain.headHash.slice(0, 4)}-${chain.headHash.slice(4, 8)}`.toUpperCase()
    : null;

  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=Dossier-${dossierHash}.pdf`);
  doc.pipe(res);

  const font = resolveCjkFont();
  const fontPath = font ? font.path : null;
  const hasCjk = !!fontPath;
  if (fontPath) {
    try { doc.registerFont('cjk', fontPath); doc.font('cjk'); } catch { doc.font('Helvetica'); }
  } else {
    doc.font('Helvetica');
  }
  const T = (zh, en) => (hasCjk ? zh : en);

  doc.fontSize(20).text(T('研迹青少年科技创新能力评估报告', 'ResearchTrail Youth Innovation Assessment'), { align: 'center' });
  doc.moveDown();
  doc.fontSize(12)
    .text(T(`档案编号: ${dossierHash}`, `Dossier ID: ${dossierHash}`))
    .text(T(`课题: ${dossier.task_id}`, `Task: ${dossier.task_id}`))
    .text(T(`状态: 专家已认证`, `Status: Expert Verified`))
    .text(T(`认证时间: ${new Date(dossier.verified_at).toISOString()}`, `Verified: ${new Date(dossier.verified_at).toISOString()}`));
  doc.moveDown();
  doc.text(T(`专家评语: ${dossier.endorsement_note || ''}`, `Expert Note: ${dossier.endorsement_note || ''}`));
  doc.moveDown();
  doc.fontSize(11).text(T('哈希存证链（防篡改）', 'Evidence chain (tamper-evident)'));
  doc.fontSize(10);
  if (evBadge) {
    doc.text(T(`存证编号: ${evBadge} · 链上节点 ${chain.count} 个 · 整链校验通过`, `Evidence badge: ${evBadge} · ${chain.count} nodes · chain verified`))
      .text(T('本档案全部过程记录已串联为哈希存证链：任何一条记录被篡改、删除或调序，整链校验即失败。', 'All process records are chained by hashes: any tampering, deletion or reordering breaks the chain.'));
  } else {
    doc.text(T(`存证状态: 链校验未通过${chain.brokenAt ? '（节点 #' + chain.brokenAt + ' 异常）' : '（无存证节点）'}`, `Evidence: chain check FAILED${chain.brokenAt ? ' (node #' + chain.brokenAt + ')' : ' (empty)'}`));
  }
  // 验真二维码：老师/学校扫码直达公开验真页（只含链上节点与指纹，无个人信息）
  let qrBuf = null;
  if (evBadge) {
    try {
      qrBuf = await QRCode.toBuffer(`${PUBLIC_BASE}/verify/${evBadge}`, { width: 220, margin: 1 });
    } catch { qrBuf = null; }
  }

  doc.moveDown();
  doc.fontSize(10)
    .text(T(`防伪校验码: ${dossierHash}`, `Anti-fake code: ${dossierHash}`))
    .text(T(FOOTER_NOTE, 'Demo data - not a formal certification'));
  if (font) {
    // 字体许可声明：既是对字体授权的交代，也方便审计时一眼看出用了哪套字
    doc.fontSize(7).fillColor('#888888')
      .text(T(`正文字体：${path.basename(font.path)}（${font.license}）`, `Font: ${path.basename(font.path)} (${font.license})`))
      .fillColor('#000000');
  }

  if (qrBuf) {
    doc.moveDown();
    doc.image(qrBuf, { width: 110 });
    doc.moveDown(0.3);
    doc.fontSize(10).text(T(`扫码验真：查看链上全部记录（实时校验）`, 'Scan to verify the full evidence chain'), { align: 'left' });
    doc.fontSize(8).fillColor('#666666').text(`${PUBLIC_BASE}/verify/${evBadge}`).fillColor('#000000');
  }

  doc.end();
  // 交付版架构 v2：PDF 是成果出口，回写到同一件 Work（首次导出时迁移到 EXPORTED）
  wm.syncFromLegacy({
    userId: dossier.user_id, taskId: dossier.task_id, action: 'EXPORT', toStatus: 'EXPORTED',
    payload: { channel: 'comprehensive_eval', badge: evBadge, dossierId: dossier.id }
  });
});

// ---------------------------------------------------------------------------
// 综合素质评价佐证材料包（商业闭环最后一环）
// 前置条件全部服务端校验：①本人档案 ②专家已背书 ③家长已付费（paid 订单）
// 生成即落库 comprehensive_evals（同课题幂等覆盖），返回可上传综评平台的 PDF
// ---------------------------------------------------------------------------
// 生成综评材料（对外提交给学校/平台）前须已获监护人同意
router.get('/dossier/comprehensive-eval', requireAuth, requireGuardianConsent, async (req, res) => {
  const dossierId = parseInt(req.query.dossierId, 10);
  const dossier = Number.isInteger(dossierId)
    ? db.prepare('SELECT * FROM dossiers WHERE id = ?').get(dossierId)
    : null;
  if (!dossier || dossier.user_id !== req.user.id) {
    return res.status(404).json({ error: '档案不存在' });
  }
  if (dossier.status !== 'EXPERT_VERIFIED') {
    return res.status(403).json({ error: '档案尚未通过专家背书，暂不能生成综评材料' });
  }
  const paidOrder = db.prepare(
    "SELECT id, amount, created_at FROM orders WHERE user_id = ? AND task_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1"
  ).get(req.user.id, dossier.task_id);
  if (!paidOrder) {
    return res.status(402).json({ error: '家长尚未完成本课题的成果服务付费，暂不能生成综评材料' });
  }

  // 汇总过程数据
  const logs = db.prepare('SELECT step_id, video_duration, created_at FROM process_logs WHERE user_id = ? AND task_id = ? ORDER BY created_at ASC')
    .all(req.user.id, dossier.task_id);
  const totalVideoSec = logs.reduce((s, l) => s + (l.video_duration || 0), 0);
  const expert = dossier.expert_id
    ? db.prepare('SELECT nickname FROM users WHERE id = ?').get(dossier.expert_id)
    : null;

  // 课题标题（topics.json 单一数据源）
  let topicTitle = dossier.task_id;
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8'));
    const t = (data.topics || []).find(x => x.id === dossier.task_id);
    if (t) topicTitle = t.title;
  } catch { /* 保持默认 */ }

  const dossierHash = crypto.createHash('sha256')
    .update(`${dossier.id}|${dossier.user_id}|${dossier.verified_at}`)
    .digest('hex').slice(0, 16);

  const summary = {
    taskId: dossier.task_id,
    topicTitle,
    stagesCompleted: logs.length,
    photoCount: logs.length,
    totalVideoSec,
    expertName: expert?.nickname || '研迹认证导师',
    verifiedAt: dossier.verified_at,
    paidAmount: paidOrder.amount,
    orderId: paidOrder.id,
    dossierHash,
    generatedAt: Date.now()
  };

  // 幂等落库（同课题同学生只保留最新一份）+ 补上原先缺失的 PDF 导出存证节点。
  // 两者同一事务：材料生成成功但链没写，等于给了一份无法验真的档案。
  // PDF 字节流是 IO，放在事务外生成（事务里只做数据库写）。
  withTransaction(() => {
    db.prepare(`
      INSERT INTO comprehensive_evals (user_id, task_id, dossier_id, order_id, summary_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, task_id) DO UPDATE SET
        dossier_id = excluded.dossier_id,
        order_id = excluded.order_id,
        summary_json = excluded.summary_json,
        created_at = excluded.created_at
    `).run(req.user.id, dossier.task_id, dossier.id, paidOrder.id, JSON.stringify(summary), Date.now());
    appendEvidence(req.user.id, dossier.task_id, 'PDF', {
      dossierId: dossier.id, orderId: paidOrder.id, dossierHash, generatedAt: summary.generatedAt
    });
  });

  // 生成 PDF
  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=Eval-${dossierHash}.pdf`);
  doc.pipe(res);

  const font = resolveCjkFont();
  const fontPath = font ? font.path : null;
  const hasCjk = !!fontPath;
  if (fontPath) {
    try { doc.registerFont('cjk', fontPath); doc.font('cjk'); } catch { doc.font('Helvetica'); }
  } else {
    doc.font('Helvetica');
  }
  const T = (zh, en) => (hasCjk ? zh : en);

  doc.fontSize(20).text(T('研迹 · 综合素质评价佐证材料', 'ResearchTrail Comprehensive Evaluation Portfolio'), { align: 'center' });
  doc.moveDown();
  doc.fontSize(12)
    .text(T(`学生档案编号: ${dossierHash}`, `Dossier: ${dossierHash}`))
    .text(T(`课题: ${topicTitle}`, `Topic: ${topicTitle}`))
    .text(T(`完成阶段: ${logs.length} 个实验阶段，全程照片与视频留痕`, `Stages: ${logs.length}`))
    .text(T(`过程视频总时长: ${Math.round(totalVideoSec / 60)} 分钟`, `Video total: ${Math.round(totalVideoSec / 60)} min`))
    .text(T(`导师背书: ${summary.expertName}（数字签名已存证）`, `Endorsed by: ${summary.expertName}`))
    .text(T(`背书时间: ${new Date(dossier.verified_at).toISOString()}`, `Verified: ${new Date(dossier.verified_at).toISOString()}`))
    .text(T(`导师评语: ${dossier.endorsement_note || ''}`, `Expert note: ${dossier.endorsement_note || ''}`));
  doc.moveDown();
  doc.fontSize(11).text(T('结题流程存证链', 'Verification chain'));
  doc.fontSize(10)
    .text(T(`① 过程留痕 ${logs.length} 步（照片+视频+文字）→ ② AI 预审通过 → ③ 导师背书（HMAC 签名存证）→ ④ 家长付费确认（订单 #${paidOrder.id}）→ ⑤ 本材料生成`, 'Chain of evidence'));
  // 🔐 哈希存证链校验结果与存证编号
  const evc = verifyChain(dossier.user_id, dossier.task_id);
  if (evc.valid && evc.headHash) {
    const badge = `EVID-${evc.headHash.slice(0, 4)}-${evc.headHash.slice(4, 8)}`.toUpperCase();
    doc.text(T(`哈希存证编号: ${badge} · 链上节点 ${evc.count} 个 · 整链校验通过（事后篡改任一记录即失效）`, `Evidence badge: ${badge} · ${evc.count} nodes · verified`));
  } else {
    doc.text(T(`哈希存证状态: 校验未通过${evc.brokenAt ? '（节点 #' + evc.brokenAt + ' 异常）' : ''}`, 'Evidence: FAILED'));
  }
  // 验真二维码：综评老师扫码即达公开验真页
  const badge2 = evc.valid && evc.headHash
    ? `EVID-${evc.headHash.slice(0, 4)}-${evc.headHash.slice(4, 8)}`.toUpperCase()
    : null;
  let qrBuf = null;
  if (badge2) {
    try {
      qrBuf = await QRCode.toBuffer(`${PUBLIC_BASE}/verify/${badge2}`, { width: 220, margin: 1 });
    } catch { qrBuf = null; }
  }

  doc.text(T(`防伪校验码: ${dossierHash}`, `Anti-fake code: ${dossierHash}`));
  doc.moveDown();
  doc.fontSize(9)
    .text(T('本材料为过程性学习成果佐证，供综合素质评价平台上传参考；不构成官方认证。', 'For comprehensive evaluation reference only.'))
    .text(T(FOOTER_NOTE, 'Demo data'));
  if (font) {
    doc.fontSize(7).fillColor('#888888')
      .text(T(`正文字体：${path.basename(font.path)}（${font.license}）`, `Font: ${path.basename(font.path)} (${font.license})`))
      .fillColor('#000000');
  }

  if (qrBuf) {
    doc.moveDown();
    doc.image(qrBuf, { width: 110 });
    doc.moveDown(0.3);
    doc.fontSize(10).text(T('扫码验真：查看链上全部记录（实时校验）', 'Scan to verify the full evidence chain'));
    doc.fontSize(8).fillColor('#666666').text(`${PUBLIC_BASE}/verify/${badge2}`).fillColor('#000000');
  }

  doc.end();
});

module.exports = router;
