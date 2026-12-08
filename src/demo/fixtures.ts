// ============================================================================
// 演示模式 · 兜底数据（只在 APP_MODE=demo 的构建里存在）
//
// 为什么要有这个文件：
//   给投资人演示时，最尴尬的不是"数据是假的"，而是**后端没起、页面白屏**。
//   演示现场网络/服务一出问题，整套故事就断了。
//   所以演示构建带一份只读兜底数据：接口挂了，页面照常显示内容，流程讲解不断。
//
// 为什么不是"到处写 if (USE_MOCK)"：
//   那样演示代码会跟着生产包一起上线。这里用**构建期模块替换**（config/index.js 的
//   `@demo-fallback` 别名）：生产构建时这个文件被换成 ./empty.ts，一行数据都不进包。
//
// 边界（很重要）：
//   兜底只覆盖"只读展示"（课题 / 专家 / 成果橱窗 / 影像）。
//   写操作（选题、留痕、提交、下单、背书）永远不兜底 —— 假成功比报错更毁演示。
// ============================================================================
import { researchTopics } from '../mock/indexData'

// 课题：直接复用课题库快照（40 条，字段与 topics.json 完全一致）
export const demoTopics = researchTopics

// 专家同行：3 位。字段与 GET /api/experts 返回结构一致
export const demoExperts = [
  {
    id: 'demo-e1',
    nickname: '陈老师',
    expertType: 'scientist',
    services: [{ key: 'scientist', label: '退休科学家 · 权威背书签章', price: 899 }]
  },
  {
    id: 'demo-e2',
    nickname: '林博士',
    expertType: 'phd',
    services: [{ key: 'phd', label: '海归博士 · 1v1 科研指导（45 分钟）', price: 399 }]
  },
  {
    id: 'demo-e3',
    nickname: '周老师',
    expertType: 'scientist',
    services: [{ key: 'scientist', label: '退休科学家 · 权威背书签章', price: 899 }]
  }
]

// 成果橱窗：3 份"已背书"档案。字段与 GET /api/market/works 一致
export const demoWorks = [
  {
    id: 'demo-w1',
    taskId: 'TOPIC-010',
    title: '绿豆水培与声波刺激对发芽率的影响',
    author: '演示学员',
    verifiedAt: Date.now() - 86400000 * 6
  },
  {
    id: 'demo-w2',
    taskId: 'TOPIC-003',
    title: '基于 OpenCV 的桌面零件分拣装置',
    author: '演示学员',
    verifiedAt: Date.now() - 86400000 * 13
  },
  {
    id: 'demo-w3',
    taskId: 'TOPIC-021',
    title: '社区厨余堆肥的温湿度控制实验',
    author: '演示学员',
    verifiedAt: Date.now() - 86400000 * 21
  }
]

// 科普影像：与 backend/content/videos.json 同源（2026-11-07 恢复）。
// 这些是公开演示片源（Sintel / Oceans / Big Buck Bunny / MDN flower），作者标 @演示作者，
// 只是为了让视频流在演示时不为空；对外说明时讲清楚"片源待替换为学生实拍"。
// 真链路：演示现场用投稿入口上传真实短片（UGC 在演示构建里是开的）。
export const demoVideos: any[] = [
  {
    id: 1,
    category: 'ai',
    categoryName: '🤖 机器人AI',
    title: '具身智能巡检机器人底盘设计与边缘神经网络烧录实操',
    author: '@演示作者',
    views: '9.5k',
    likes: '2.8k',
    videoUrl: 'https://media.w3.org/2010/05/sintel/trailer.mp4'
  },
  {
    id: 2,
    category: 'bio',
    categoryName: '🧬 极客生命',
    title: '微型边缘计算水质多参数巡检仪实验室组装与实测',
    author: '@演示作者',
    views: '8.1k',
    likes: '1.9k',
    videoUrl: 'https://vjs.zencdn.net/v/oceans.mp4'
  },
  {
    id: 3,
    category: 'geo',
    categoryName: '🌍 地球数据',
    title: '基于 NASA 30m DEM 的高海拔离线避险终端研发全纪录',
    author: '@演示作者',
    views: '7.4k',
    likes: '1.6k',
    videoUrl: 'https://www.w3schools.com/html/mov_bbb.mp4'
  },
  {
    id: 4,
    category: 'aero',
    categoryName: '🚀 深空工程',
    title: '猛禽发动机全流量液氧甲烷喷管激光焊接测试画面',
    author: '@演示作者',
    views: '6.2k',
    likes: '1.3k',
    videoUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
  },
  {
    id: 5,
    category: 'art',
    categoryName: '🎨 数字文创',
    title: '基于可编程电子墨水屏与微控制器的新一代数字文创挂件',
    author: '@演示作者',
    views: '5.8k',
    likes: '1.1k',
    videoUrl: 'https://media.w3.org/2010/05/sintel/trailer.mp4'
  }
]

// ============================================================================
// 首页轮播与留言墙兜底（2026-11-07 随"旧版首页还原"加回）
// 数据与 backend/topics.json 的 banners 段、backend/content/comments.json 同源；
// 只在后端取不到时使用（演示构建专用，生产构建里这里是 empty.ts 的空数组）。
// 轮播封面用的是 Unsplash 图（Unsplash License 允许商用、无需署名）。
// ============================================================================

export const demoComments = [
  { id: 1, user: "追光的Kevin", text: "这个具身智能底盘的 PID 调参讲得太透彻了，我第三次才把转向抖动压下去。" },
  { id: 2, user: "山雨欲来", text: "请问完成课题后可以导出软著申请用的源代码文档吗？" },
  { id: 3, user: "Momo爱星空", text: "种子萌发实验第 9 天，黑暗组的芽比光照组高了快一倍，太意外了！" },
  { id: 4, user: "电路小北", text: "AI 导师半夜十二点还在帮我排查接线，妈妈以为我在跟真人老师聊天。" }
]


// ============================================================================
// 代理佣金后台演示数据（2026-11-09 新增）
// 用途：演示现场没有后端 / 没有真实代理账号时，让「我的 → 版本号连点 5 次 →
// 代理账户」这条隐藏链路能被完整看到。字段与 GET /api/agent/* 返回结构一致。
// 生产构建里本文件被换成 empty.ts，这些数据一个字节都不进包。
// ============================================================================

export const demoAgentMe: any = {
  agent: { code: 'YJ-DEMO01', name: '演示合作伙伴', type: 'personal', regionLabel: '华东', settlementDays: 3 },
  rule: {
    categoryRates: { topic: 0.08, record_kit: 0.15 },
    maxRate: 0.2,
    maxPerOrder: 600,
    minAmountByType: { topic: 1000 },
    leadBonus: { school: { onApprove: 50, onFirstOrder: 100 }, district: { onApprove: 300, onFirstOrder: 800 } },
    attributionDays: 180,
    leadProtectionDays: 90
  },
  scene: 'a=YJ-DEMO01'
}

export const demoAgentOverview: any = {
  summary: { totalAmount: 3864.5, pendingAmount: 1219.6, settledAmount: 2644.9, customerCount: 7, orderCount: 11 },
  bonusPending: 150,
  recent: []
}

export const demoAgentLedger: any[] = [
  {
    id: 1, order_id: 8801, order_type: 'topic', gross: 2280, rate: 0.08, amount: 182.4,
    attribution_source: 'invite', status: 'settled',
    created_at: Date.now() - 86400000 * 9, available_at: Date.now() - 86400000 * 6, settled_at: Date.now() - 86400000 * 6,
    rule_note: '基础档 8%（邀请码首触归属）'
  },
  {
    id: 2, order_id: 8812, order_type: 'record_kit', gross: 980, rate: 0.15, amount: 147,
    attribution_source: 'lead', status: 'settled',
    created_at: Date.now() - 86400000 * 5, available_at: Date.now() - 86400000 * 2, settled_at: Date.now() - 86400000 * 2,
    rule_note: '学校报备保护期内团购单 15%'
  },
  {
    id: 3, order_id: 8827, order_type: 'topic', gross: 1980, rate: 0.1, amount: 198,
    attribution_source: 'invite', status: 'pending',
    created_at: Date.now() - 86400000 * 2, available_at: Date.now() + 86400000,
    rule_note: '累计成交 5 单以上 +2 点 → 10%'
  },
  {
    id: 4, order_id: 8831, order_type: 'expert_service', gross: 899, rate: 0, amount: 0,
    attribution_source: 'invite', status: 'pending',
    created_at: Date.now() - 86400000, available_at: Date.now() + 86400000 * 2,
    rule_note: '导师服务单不计代理佣金（口径见计佣规则）'
  }
]

export const demoAgentCustomers: any[] = [
  { userId: 101, nickname: '演示客户 A', source: 'invite', boundAt: Date.now() - 86400000 * 30, expiresAt: Date.now() + 86400000 * 150, expired: false, orderCount: 3, commissionTotal: 562.4 },
  { userId: 118, nickname: '演示客户 B', source: 'lead', boundAt: Date.now() - 86400000 * 12, expiresAt: Date.now() + 86400000 * 168, expired: false, orderCount: 2, commissionTotal: 347 }
]

export const demoAgentLeads: any[] = [
  { id: 1, org_name: '演示第一中学', lead_type: 'school', org_code: '演示组织码', city: '上海', status: 'approved', created_at: Date.now() - 86400000 * 20, protected_until: Date.now() + 86400000 * 70 },
  { id: 2, org_name: '演示区教育局', lead_type: 'district', org_code: '', city: '苏州', status: 'pending', created_at: Date.now() - 86400000 * 3, protected_until: null }
]

export const demoBanners = [
  {
    id: "banner-1",
    targetTopicId: "TOPIC-001",
    tag: "硬核机器人",
    badge: "01 / 04 推荐课题",
    category: "科创 AI 与机器人",
    title: "基于 OpenCV 与树莓派的具身智能巡检机器人底盘设计",
    subtitle: "树莓派 + 开源 YOLOv8：完成\"感知—决策—运动\"完整工程闭环",
    coverImg: "https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=800&q=80",
    price: "¥ 2280.00"
  },
  {
    id: "banner-2",
    targetTopicId: "TOPIC-002",
    tag: "AI 防灾减灾",
    badge: "02 / 04 推荐课题",
    category: "大数据 + 地理",
    title: "AI驱动的北京市门头沟区滑坡易发性智能评估与高风险区识别",
    subtitle: "用 AI 给山区\"做体检\"：LightGBM 建模 + 滑坡风险地图绘制",
    coverImg: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80",
    price: "¥ 1980.00"
  },
  {
    id: "banner-3",
    targetTopicId: "TOPIC-003",
    tag: "小程序/LLM",
    badge: "03 / 04 推荐课题",
    category: "双碳 + 大模型",
    title: "面向低碳生活的个人碳足迹 AI 评估与建议生成工具",
    subtitle: "开发个人碳足迹计算小程序，用小样本实验检验 AI 提示的作用",
    coverImg: "https://images.unsplash.com/photo-1497435334941-8c899ee9e8e9?auto=format&fit=crop&w=800&q=80",
    price: "¥ 1680.00"
  },
  {
    id: "banner-4",
    targetTopicId: "TOPIC-004",
    tag: "AI 气象台",
    badge: "04 / 04 推荐课题",
    category: "AI + 大气环境",
    title: "AI 气象大模型本地部署与校园预报实践",
    subtitle: "笔记本部署 Pangu-Weather 开源大模型，双基准定量评估预报精度",
    coverImg: "https://images.unsplash.com/photo-1592210454359-9043f067919b?auto=format&fit=crop&w=800&q=80",
    price: "¥ 2080.00"
  }
]
