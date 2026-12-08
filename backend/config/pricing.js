// ============================================================================
// 定价与佣金规则（开源副本）
//
// ⚠️ 本文件中的所有金额均为「占位值」（0.01 元），真实定价与市场调研数据已移除。
//    使用者请按自己的业务填写：服务价目、记录包阶梯、课题定价矩阵、代理佣金与过程奖。
//
// 唯一配置入口：改比例、改价格、改有效期、改阶梯只改本文件，业务代码不硬编码数字。
// 结构说明：
//   一、非课题类服务价目（EXPERT_SERVICES）
//   二、导师平台抽成规则（PLATFORM_FEE / resolvePlatformFee）
//   三、课题定价矩阵（TOPIC_PRICING / resolveTopicPrice）
//   四、代理佣金规则（AGENT_COMMISSION / LEAD_BONUS / resolveAgentRate）
// 归属不按省市，按「邀请码首触绑定 + 学校线索报备」，见 lib/attribution.js。
// ============================================================================

// ---------------------------------------------------------------------------
// 一、非课题类服务价目
// 键 = serviceKey（小程序专家大厅传的就是它）；expertType 用于匹配专家身份。
// serviceKind: review=写评价/背书签章；tutoring=上线辅导。
// 课题价格实时读根目录 topics.json，不在此处重复定义（矩阵见第三节）。
// ---------------------------------------------------------------------------
const EXPERT_SERVICES = {
  scientist: {
    label: '科学家 · 课题评价与背书签章',
    price: 0.01,                // 占位价：/次（评价意见 + 数字签名档案 + 存证链锚定）
    expertType: 'scientist',
    serviceKind: 'review',
    settlementDays: 3
  },
  scientist_tutoring: {
    label: '科学家 · 1v1 线上辅导（45 分钟）',
    price: 0.01,                // 占位价：/节
    expertType: 'scientist',
    serviceKind: 'tutoring',
    settlementDays: 3
  },
  phd: {
    label: '海归博士 · 1v1 科研指导（45 分钟）',
    price: 0.01,                // 占位价：/节
    expertType: 'phd',
    serviceKind: 'tutoring',
    settlementDays: 3
  }
};

// 综评佐证材料 PDF：纯排版输出，平台服务，不参与导师分成、低于计佣门槛
const EVAL_PDF_PRICE = 0.01;   // 占位价
// 签字核验记录包：1 条带签字人实名核验的记录 + 对外可核对凭证 + 入册。
// 卖的是「可被外人核对」，不是 PDF，也不是认证；对外话术不得写「升学依据」。
//
// 价格说明（开源副本）：真实基准价与阶梯已移除，全部替换为占位值 0.01 元。
// 阶梯机制保留：按累计「已支付且未冲正」的 record_kit 订单数升档，只涨不跌；
// 已支付订单按支付当时的价格结算，涨价不追溯历史订单。
// 状态：价格与佣金口径已就位，record_kit 下单入口见 routes/orderRoutes.js
//       POST /api/order/record-kit/create（按下单当时的阶梯价成交）。
const RECORD_KIT_PRICING = {
  basePrice: 0.01,             // 占位价（元）：使用者填自己的基准价
  manualPrice: null,            // 运营人工价：优先级最高（活动/大客户谈判用），null = 按阶梯
  // 可信度里程碑：按累计「已支付且未冲正」的 record_kit 订单数升档，只涨不跌
  trustTiers: [
    { minKits: 0, price: 0.01, milestone: '第 1 档（占位）' },
    { minKits: 1, price: 0.01, milestone: '第 2 档（占位）' },
    { minKits: 2, price: 0.01, milestone: '第 3 档（占位）' },
    { minKits: 3, price: 0.01, milestone: '第 4 档（占位）' }
  ],
  note: '记录包是核验服务不是认证；价格只随平台累计交付量（可信度代理指标）阶梯上调，历史订单不追溯。'
};

// 算这一笔记录包的成交价：运营人工价 > 里程碑阶梯；返回逐笔可审计的口径说明
function resolveRecordKitPrice ({ cumulativeKits = 0, manualPrice = null } = {}) {
  const manual = manualPrice != null ? Number(manualPrice) : RECORD_KIT_PRICING.manualPrice;
  const tiers = [...RECORD_KIT_PRICING.trustTiers].sort((a, b) => a.minKits - b.minKits);
  let tier = tiers[0];
  for (const t of tiers) if (Number(cumulativeKits) >= t.minKits) tier = t;
  const price = (manual != null && Number.isFinite(manual) && manual > 0) ? manual : tier.price;
  return {
    price,
    tier: tier.minKits,
    milestone: tier.milestone,
    manualOverride: manual === price && manual != null && manual !== tier.price,
    nextTierAt: tiers.find(t => t.minKits > tier.minKits)?.minKits ?? null,
    reason: `累计交付 ${Number(cumulativeKits)} 单 → ${tier.milestone} → 定价 ¥${price}${manual != null && manual === price ? '（运营人工价）' : ''}`
  };
}

// 兼容旧引用：现在等价于起步期基准价
const RECORD_KIT_PRICE = RECORD_KIT_PRICING.basePrice;

// ---------------------------------------------------------------------------
// 二、导师平台抽成规则：平台抽 8%~20%，导师实得 80%~92%
//
// 为什么不是固定数：平台对一单的贡献并不相同。
//   · 客户由平台内容/派单带来 → 平台承担获客成本，抽成高（20%）
//   · 客户是导师自有 → 抽成低（8%）
//   · 履约越稳定（累计完成单数越多）→ 逐档让利，最低不低于 8%
//   · 「写评价/背书」要平台承担签章与存证链成本，比纯辅导多 2 个点
// 硬边界由 min/max clamp，任何配置组合都不会算出 8% 以下或 20% 以上。
// ---------------------------------------------------------------------------
const PLATFORM_FEE = {
  min: 0.08,
  max: 0.20,
  // 因子一：订单来源（下单时固化到 orders.acquisition_source，事后不可改）
  acquisition: {
    platform: 0.20,        // 平台派单 / 平台内容带来的首次客户
    agent_referred: 0.16,   // 代理带来的客户（代理佣金是另一笔独立成本，不叠加到导师身上）
    expert_self: 0.08       // 导师自有客户，平台只提供支付/存证/签章
  },
  // 因子二：履约阶梯（按该专家已结算的完成单数，取满足的最高档）
  loyalty: [
    { minCompleted: 0,   reduction: 0 },
    { minCompleted: 20,  reduction: 0.02 },
    { minCompleted: 60,  reduction: 0.03 },
    { minCompleted: 150, reduction: 0.04 }
  ],
  // 因子三：服务类型微调
  serviceAdjust: { review: 0.02, tutoring: 0 }
};

// 根据订单上下文算这一单的平台抽成；返回逐笔可审计的口径说明
function resolvePlatformFee ({ acquisition = 'platform', completed = 0, serviceKind = 'tutoring' } = {}) {
  const base = PLATFORM_FEE.acquisition[acquisition] ?? PLATFORM_FEE.acquisition.platform;
  const tiers = [...PLATFORM_FEE.loyalty].sort((a, b) => a.minCompleted - b.minCompleted);
  let tier = tiers[0];
  for (const t of tiers) if (Number(completed) >= t.minCompleted) tier = t;
  const adjust = PLATFORM_FEE.serviceAdjust[serviceKind] ?? 0;
  const raw = base - tier.reduction + adjust;
  const platformRate = Math.min(PLATFORM_FEE.max, Math.max(PLATFORM_FEE.min, Math.round(raw * 10000) / 10000));
  return {
    platformRate,
    expertRate: Math.round((1 - platformRate) * 10000) / 10000,
    clamped: raw < PLATFORM_FEE.min || raw > PLATFORM_FEE.max,
    tier: tier.minCompleted,
    reason: `来源=${acquisition} 基准=${(base * 100).toFixed(0)}% 履约档=${tier.minCompleted}+单 减${(tier.reduction * 100).toFixed(0)}% 服务=${serviceKind} 加${(adjust * 100).toFixed(0)}% → 抽成 ${(platformRate * 100).toFixed(0)}%`
  };
}

// ---------------------------------------------------------------------------
// 三、课题定价：难度 × BOM 二维矩阵
//
// 开源副本说明：真实价格矩阵与市场调研锚点已移除，全部替换为占位值 0.01 元。
// 使用者请按自己的客单价与成本结构填写 tiers；overrides 可按课题 id 单独覆盖。
// ---------------------------------------------------------------------------
const TOPIC_PRICING = {
  version: 'v2-2026-11-09',
  tiers: {
    '启蒙': { none: 0.01, consumable: 0.01, kit: 0.01 },   // 占位价
    '探索': { none: 0.01, consumable: 0.01, kit: 0.01 },   // 占位价
    '前沿': { none: 0.01, consumable: 0.01, kit: 0.01 }    // 占位价
  },
  // 个别课题可单独覆盖（键 = topics.json 的 id），空对象 = 全部按矩阵
  overrides: {},
  originalPriceField: 'originalPrice',
  // 市场锚点：原项目的调研数据已移除，使用者自行填写（只作注释性数据，不参与计算）
  anchors: {}
};

// hardware 字段 → BOM 档位。none=无需硬件/自备；kit=电子机械套件；其余=实验耗材
function detectBomClass (hardware = '') {
  const h = String(hardware || '');
  if (/无需硬件|自备|家中已有|就近即可|线上对弈|仿真零成本/.test(h)) return 'none';
  // kit 只指真正要寄一套电子/机械件的课题；pH 计、温度计、天平、卷尺属几十元级耗材
  if (/树莓派|ESP32|开发板|轮式小车底盘|麦克纳姆轮|显微镜镜头|计量插座|传感器模块/.test(h)) return 'kit';
  return 'consumable';
}

// 返回建议零售价；topics.json 的 price 由 scripts/apply-topic-pricing.js 按此写回
function resolveTopicPrice (topic = {}) {
  if (Object.prototype.hasOwnProperty.call(TOPIC_PRICING.overrides, topic.id)) {
    return TOPIC_PRICING.overrides[topic.id];
  }
  const tier = TOPIC_PRICING.tiers[topic.difficulty] || TOPIC_PRICING.tiers['探索'];
  return tier[detectBomClass(topic.hardware)] || tier.none;
}

// ---------------------------------------------------------------------------
// 四、代理佣金规则（地区销售代理 / 大V代理 同路数，只做一级）
//
// 计佣边界（用户 2026-11-09 明确口径）：
//   「宝妈们的提成只提学生和家长付款的金额，导师的不计入他们的范围。」
//   → 只有 C 端家庭采购单计佣；expert_service 是家长付给导师的服务费，
//     平台只抽 8%~20%，不进代理基数。白名单 + 黑名单双保险。
// 实时性的准确含义：支付回调那一刻即时记账并可见「待结算」，满 T+3 自动转「已结算」。
// 不是实时打款；T+3 留出退款与争议窗口。
// ---------------------------------------------------------------------------
const AGENT_COMMISSION = {
  rate: 0.08,                  // 兼容旧字段：课题盒基础比例（= baseRate）
  baseRate: 0.08,              // 课题盒（含实物 BOM）8%，取单层分销稳妥区间下沿
  // 分品类比例：纯数字服务毛利高，可给到接近录播课分销的水平
  ratesByOrderType: {
    topic: 0.08,
    record_kit: 0.15,
    eval_pdf: 0.15
  },
  // 累计有效成交单数阶梯（自开户起，不含已冲正账目）
  tiers: [
    { minOrders: 0,  bonus: 0 },
    { minOrders: 5,  bonus: 0.02 },
    { minOrders: 15, bonus: 0.04 }
  ],
  schoolLeadBonus: 0.02,       // 学校报备保护期内团购单（归属来源 = lead）额外加成
  maxRate: 0.20,               // 比例硬上限，叠加后不得突破
  maxPerOrder: 999999,         // 占位值：单笔封顶（团购大单保护），使用者按自己的风控填写
  // 分品类计佣金额门槛（占位值，使用者按自己的价格体系填写）
  minAmountByType: { topic: 0, record_kit: 0, eval_pdf: 0 },   // 占位值：不设计佣门槛
  minOrderAmount: 0,           // 兼容旧字段（旧代码按数字比较），不再作为主口径
  settlementDays: 3,          // T+3
  attributionDays: 180,       // 邀请码首触归属有效期
  leadProtectionDays: 90,     // 学校/机构线索报备通过后的保护期
  // 计佣品类：只含学生/家长付款的 C 端采购
  eligibleOrderTypes: ['topic', 'record_kit', 'eval_pdf'],
  // 显式黑名单：导师服务单一律不计（即使将来有人误加进白名单也拦得住）
  excludedOrderTypes: ['expert_service'],
  payerScope: 'consumer_only', // 计佣基数 = 学生/家长实付，不含任何导师/机构结算款
  excludeSelfPurchase: true,
  clawbackOnRefund: true,
  maxLevels: 1,               // 硬红线：只做一级，禁止发展下线抽成
  scenePrefix: 'a='
};

// 学校线索过程奖：解决「做一个学校要跑 3~6 个月、纯比例佣金期间零收入」
// 记在独立 agent_bonuses 表，不污染 commissions 账本（账本只记成交佣金）。
// 分两档（金额为占位值，使用者按自己的渠道成本填写）：
//   school  = 单所学校 / 培训机构（B 端入门，走团购单 + 报备保护期）
//   district = 区县教育局 / 教师发展中心 / 多校教育集团（G 端，周期长、单值大，过程奖加倍）
const LEAD_BONUS = {
  school: { onApprove: 0.01, onFirstOrder: 0.01 },  // 占位值：单校报备审核通过 / 保护期内首单
  district: { onApprove: 0.01, onFirstOrder: 0.01 },// 占位值：G 端报备审核通过 / 首单（区县级）
  onApprove: 0.01,            // 占位值，兼容旧字段（school 档）
  onFirstOrder: 0.01,         // 占位值，兼容旧字段（school 档）
  // G 端成交除过程奖外，团购比例加成走 AGENT_COMMISSION.schoolLeadBonus（对 G 端团购单同样生效）
  note: '过程奖不是佣金、不按人数计、不与下线挂钩；只奖「报备—审核—首单」三个真实动作，G 端（区县级）加倍。'
};

// 逐笔可审计地算出这一单的代理比例
function resolveAgentRate ({
  orderType = 'topic', agentRate = null, completedOrders = 0, isSchoolLead = false
} = {}) {
  // agents.rate > 0 = 该代理统一比例（运营人工覆盖）；0 / null = 按系统分品类规则
  const byType = AGENT_COMMISSION.ratesByOrderType[orderType] ?? AGENT_COMMISSION.baseRate;
  const explicit = agentRate == null ? null : Number(agentRate);
  const base = (explicit != null && Number.isFinite(explicit) && explicit > 0) ? explicit : byType;
  const sorted = [...AGENT_COMMISSION.tiers].sort((a, b) => a.minOrders - b.minOrders);
  let tier = sorted[0];
  for (const t of sorted) if (Number(completedOrders) >= t.minOrders) tier = t;
  const school = isSchoolLead ? AGENT_COMMISSION.schoolLeadBonus : 0;
  const raw = base + tier.bonus + school;
  const rate = Math.min(AGENT_COMMISSION.maxRate, Math.max(0, Math.round(raw * 10000) / 10000));
  return {
    rate,
    baseRate: base,
    tier: tier.minOrders,
    clamped: raw > AGENT_COMMISSION.maxRate,
    reason: `品类=${orderType} 基准=${(base * 100).toFixed(2)}% 累计${completedOrders}单档=${tier.minOrders}+ 加${(tier.bonus * 100).toFixed(0)}% 学校团购加${(school * 100).toFixed(0)}% → ${(rate * 100).toFixed(2)}%`
  };
}

module.exports = {
  EXPERT_SERVICES,
  EVAL_PDF_PRICE,
  RECORD_KIT_PRICE,
  RECORD_KIT_PRICING,
  resolveRecordKitPrice,
  PLATFORM_FEE,
  resolvePlatformFee,
  TOPIC_PRICING,
  detectBomClass,
  resolveTopicPrice,
  AGENT_COMMISSION,
  LEAD_BONUS,
  resolveAgentRate,
  // 旧字段保留为「已废弃」显式报错提示，避免有人照旧文档写出 70%/60%
  EVAL_PDF_COMMISSION: null
};
