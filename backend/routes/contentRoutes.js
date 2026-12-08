// ============================================================================
// 内容路由：轮播 / 课题库 / 视频流 / 留言（公开只读）
// 数据源 topics.json，后续可平滑迁到数据库或 CMS
// 视频发布：实验影像科普短视频频道——注册用户即可上传，服务端校验
// ============================================================================
const express = require('express');
const path = require('path');
const fs = require('fs');
const { requireAuth, requireGuardianConsent } = require('../middleware/auth');
const contentSecurity = require('../lib/contentSecurity');
const { db } = require('../db');

const router = express.Router();

// 科普短视频频道白名单（与前端 VIDEO_CHANNELS 一致）
const VIDEO_CHANNELS = {
  ai: '🤖 机器人AI',
  bio: '🧬 极客生命',
  geo: '🌍 地球数据',
  space: '🚀 深空工程',
  arts: '🎨 数字文创'
};
const VIDEOS_FILE = path.join(__dirname, '..', 'content', 'videos.json');

function loadContent() {
  const file = path.join(__dirname, '..', '..', 'topics.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// 首页推荐轮播（只读。数据在 topics.json 的 banners 段，4 条，Unsplash 封面 ——
// Unsplash License 允许商用、无需署名；上线若想彻底去掉外链，把 coverImg 换成
// 自有 CDN 地址即可，接口形状不变）
router.get('/banners', (req, res) => {
  res.json({ data: loadContent().banners || [] });
});

router.get('/topics', (req, res) => {
  // 赛道过滤：默认只返回科技赛道（track 缺省或 'tech'）；美育/文体等新赛道
  // 通过 ?track=art|lit|music|sport 访问——在各自独立小程序上线前对家长隐藏
  const track = typeof req.query.track === 'string' ? req.query.track : 'tech';
  const all = loadContent().topics || [];
  const data = track === 'all'
    ? all
    : all.filter(t => (t.track || 'tech') === track);
  res.json({ data, track });
});

// GEEK SCIENCE TV 视频流（频道化知识类长视频）
router.get('/videos', (req, res) => {
  const file = path.join(__dirname, '..', 'content', 'videos.json');
  res.json({ data: JSON.parse(fs.readFileSync(file, 'utf8')) });
});

// 科普短视频发布（实验影像频道）：登录用户即可上传；标题 4-40 字、频道白名单、
// videoUrl 必须来自本站 /api/upload，防外链与滥用。上线后可加内容安全审核钩子。
//
// 上架前加的服务端闸门：前端 UGC_ENABLED=false 只是"藏了按钮"，
// 伪造一个请求照样能投进来。内容安全（mediaCheckAsync / msgSecCheck）没接之前，
// 这个接口必须在服务端就关掉，否则等于给审核留了一个没人管的投稿口。
function ugcEnabled() {
  return process.env.UGC_ENABLED === '1';
}

router.post('/videos', requireAuth, requireGuardianConsent, async (req, res) => {
  if (!ugcEnabled()) {
    return res.status(503).json({
      error: '投稿通道尚未开放',
      code: 'UGC_NOT_READY'
    });
  }
  const { title, category, videoUrl } = req.body || {};
  const t = typeof title === 'string' ? title.trim() : '';
  if (t.length < 4 || t.length > 40) return res.status(400).json({ error: '标题需为 4-40 个字' });
  if (!VIDEO_CHANNELS[category]) return res.status(400).json({ error: '请选择有效的科普频道' });
  if (typeof videoUrl !== 'string' || !videoUrl.includes('/api/uploads/')) {
    return res.status(400).json({ error: '视频必须先经本站上传后再发布' });
  }
  // 服务端反查媒体台账：① 必须是本人上传 ② 真实时长 ≤60s ③ 内容安全未判 risky
  const assetKey = decodeURIComponent(videoUrl.split('/api/uploads/')[1] || '').split('?')[0];
  const asset = db.prepare('SELECT user_id, kind, purpose, duration_sec, duration_checked, moderation FROM media_assets WHERE key = ?').get(assetKey);
  if (!asset) return res.status(400).json({ error: '该视频没有本站上传登记，不能发布' });
  if (asset.user_id !== req.user.id) return res.status(403).json({ error: '只能发布本人上传的视频' });
  if (asset.kind !== 'video') return res.status(400).json({ error: '频道只接受视频投稿' });
  // 只有按「科普投稿」用途上传的视频才能进公开频道——过程影像属于未成年人隐私，
  // 不能因为学生点错按钮就被推到公开页面。
  if (asset.purpose !== 'ugc') {
    return res.status(400).json({ error: '该视频是过程留痕影像，不能发布到公开频道；请重新以「科普投稿」上传' });
  }
  if (asset.duration_checked && asset.duration_sec > 60 + 0.5) {
    return res.status(413).json({ error: `科普短视频需 ≤60s，当前 ${Math.round(asset.duration_sec)}s`, code: 'VIDEO_TOO_LONG' });
  }
  // 审核状态闸门：risky 一律拒；开启内容安全后，pending 默认放行（ALLOW_PENDING），可收紧为「必须 pass」
  if (asset.moderation === 'risky') {
    return res.status(422).json({ error: '该视频未通过内容安全审核，不能发布', code: 'MEDIA_RISKY' });
  }
  if (contentSecurity.enabled() && asset.moderation !== 'pass' && process.env.MODERATION_ALLOW_PENDING === '0') {
    return res.status(422).json({ error: '视频安全检测进行中，请稍后再试', code: 'MEDIA_PENDING' });
  }

  // 标题内容安全（risky 拒绝；接口异常放行并记录）
  if (contentSecurity.enabled()) {
    try {
      const c = await contentSecurity.msgSecCheck({ content: t, openid: req.user.openid, scene: 3 });
      if (c.checked && !c.pass) {
        return res.status(422).json({ error: '标题未通过内容安全检查，请修改后重试', code: 'CONTENT_BLOCKED' });
      }
    } catch (e) {
      console.warn('[videos] 标题送检失败（放行并记录）:', e.message);
    }
  }

  let videos = [];
  try { videos = JSON.parse(fs.readFileSync(VIDEOS_FILE, 'utf8')); } catch { videos = []; }
  const item = {
    id: Date.now(),
    category,
    categoryName: VIDEO_CHANNELS[category],
    title: t,
    author: `@${req.user.nickname || `用户${req.user.id}`}`,
    views: '0',
    likes: '0',
    videoUrl,
    moderation: asset.moderation  // 运营可见：not_configured / pending / pass / risky
  };
  videos.unshift(item);
  fs.writeFileSync(VIDEOS_FILE, JSON.stringify(videos, null, 2));
  res.json({ data: item, message: '发布成功' });
});

// GET /api/comments 已删除：留言墙只有"读"没有"写"（前端发送只改了本地 state），
// 本质是一份写死的假数据。一个只能读假评论的接口，上线后只会被当成功能缺失的证据。
// 真要做社区，需要完整的发布/审核/删除链路，而不是先挂一个只读接口。

// 健康检查（部署探针用）
// 首页留言墙初始留言（只读）。页面上的"发送留言"只在前端本地追加，不落库 ——
// 真实互动留言需要内容安全审核（msgSecCheck），接入前不开放写入。
router.get('/comments', (req, res) => {
  const file = path.join(__dirname, '..', 'content', 'comments.json');
  res.json({ data: JSON.parse(fs.readFileSync(file, 'utf8')) });
});

router.get('/health', (req, res) => {
  res.json({ status: 'ok', time: Date.now() });
});

// 已认证成果橱窗（公开）：只展示专家背书通过（EXPERT_VERIFIED）的档案
// 成果转化闭环的"出口"——学生真实档案 → 专家背书 → 上架橱窗 → 企业洽谈
router.get('/market/works', (req, res) => {
  const rows = db.prepare(`
    SELECT d.id, d.task_id, d.verified_at, d.endorsement_sig,
           u.nickname AS author, u.nickname IS NOT NULL AS has_author
    FROM dossiers d LEFT JOIN users u ON u.id = d.user_id
    WHERE d.status = 'EXPERT_VERIFIED'
    ORDER BY d.verified_at DESC LIMIT 50
  `).all();
  let topics = [];
  try {
    topics = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'topics.json'), 'utf8')).topics || [];
  } catch (e) { /* topics 读取失败时标题留空 */ }
  const titleOf = (tid) => {
    const t = topics.find(x => x.id === tid);
    return t ? t.title : tid;
  };
  res.json({
    data: rows.map(r => ({
      id: r.id,
      taskId: r.task_id,
      title: titleOf(r.task_id),
      author: r.author ? `学员${String(r.id).padStart(3, '0')}` : '匿名学员', // 未成年人脱敏：不直接暴露昵称
      verifiedAt: r.verified_at,
      sig: r.endorsement_sig ? String(r.endorsement_sig).slice(0, 12) + '…' : null
    }))
  });
});

module.exports = router;
