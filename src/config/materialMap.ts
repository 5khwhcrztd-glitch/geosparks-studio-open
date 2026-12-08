// 研迹 · 物料对接口（1688 / 淘宝）
// 2026-11-03 商业规则（重要）：
//   前期物料利润归零 —— 不经手交易、不加价、不做自营；
//   研迹只提供"清单 + 数量 + 参考价 + 搜索关键词"，家长自行比价购买；
//   生成的是平台搜索链接，不指向特定卖家，避免导购责任与合规风险。
//
// 呈现节点（物料 × 课题 × 采购的关系）：
//   ① 课题详情弹窗：确认选题前展示"物料预估成本"，影响购买决策；
//   ② 独立采购清单页（pages/procurement）：按课题聚合全量清单，一键复制去 1688/淘宝；
//   ③ 做题工作台（research-trail MaterialsPanel）：做哪个阶段，就看到哪个阶段的物料。

export type Platform = 'taobao' | 'p1688';

export type MaterialItem = {
  /** 搜索关键词（中文，直接用于 1688/淘宝搜索框） */
  keyword: string;
  /** 建议数量（含实验重复组余量说明） */
  qty?: string;
  /** 参考价（人民币区间，家长自行比价） */
  price?: string;
  /** 购买建议（中文）；可省略 */
  tip?: string;
  /** 购买建议（英文） */
  tipEn?: string;
};

/** 课题 → 物料清单映射（未列出的课题视为零物料） */
export const materialMap: Record<string, MaterialItem[]> = {
  'TOPIC-001': [
    { keyword: '树莓派4B开发板', qty: '×1', price: '¥300-430', tip: '选 4GB 版即可，注意区分商家是否预装系统', tipEn: '4GB version is enough; check whether the seller pre-flashes the OS' },
    { keyword: '麦克纳姆轮底盘套件', qty: '×1套', price: '¥180-350', tip: '确认含电机驱动板与轮组，底盘尺寸 20cm 左右', tipEn: 'Make sure the motor driver board and wheel set are included' },
    { keyword: 'USB摄像头 免驱', qty: '×1', price: '¥40-90', tip: '免驱（UVC 协议）最重要，1080P 足够', tipEn: 'Driver-free (UVC) matters most; 1080P is enough' }
  ],
  'TOPIC-002': [], // 纯数据课题
  'TOPIC-003': [], // 纯软件课题
  'TOPIC-004': [], // 纯数据课题
  'TOPIC-005': [
    { keyword: '手机显微镜镜头 100倍', qty: '×1', price: '¥60-150', tip: '选带夹持座的 60-100x，配防尘收纳盒', tipEn: '60–100x with a phone clamp; a dust box helps' },
    { keyword: '微孔滤膜 0.45微米 混合纤维素', qty: '×100张', price: '¥50-120', tip: '47mm 直径最通用，买 100 张装更划算', tipEn: '47mm is the standard size; a 100-pack is better value' },
    { keyword: '抽滤装置 实验室', qty: '×1套', price: '¥150-300', tip: '含真空泵、抽滤瓶、布氏漏斗的整套即可', tipEn: 'A full set: vacuum pump, flask and Buchner funnel' }
  ],
  'TOPIC-006': [], // 纯软件课题：垃圾图像分类在笔记本上跑微调/零样本，零硬件
  'TOPIC-007': [
    { keyword: '轮式小车底盘套件', qty: '×1（可选）', price: '¥120-260', tip: '只做仿真就零成本；要走实车再加底盘，带编码器电机的优先', tipEn: 'Zero-cost if you stay in simulation; add a chassis only for the real-car option' },
    { keyword: '超声波避障传感器 HC-SR04', qty: '×2', price: '¥5-15', tip: '实车路线才需要，两个可做左右分区探测', tipEn: 'Real-car route only; two units give left/right zones' },
    { keyword: '红外避障传感器模块', qty: '×2', price: '¥4-12', tip: '与超声波互补，近距离补盲', tipEn: 'Complements ultrasonic sensing at close range' }
  ],
  'TOPIC-008': [], // 计算部分在家完成；湿实验在合作实验室开放日
  'TOPIC-009': [
    { keyword: '玻璃培养皿 9cm', qty: '×18起（全设计需36）', price: '¥30-70', tip: '3 作物 × 4 处理 × 3 重复需要 36 个，可分批', tipEn: 'You need up to 36 dishes; buy in batches' },
    { keyword: '玉米种子 大豆种子 菠菜种子', qty: '各1包', price: '¥15-40', tip: '菜种店或电商"芽菜种子"类目更便宜', tipEn: 'Sprouting-seed listings are usually cheaper' }
  ],
  'TOPIC-010': [
    { keyword: '绿豆种子 芽菜', qty: '×500g', price: '¥10-25', tip: '一斤装即可，萌发率比观赏种子高', tipEn: 'A 500g pack is plenty; sprouting seeds germinate better' },
    { keyword: '水培蔬菜容器 定植篮', qty: '×1套', price: '¥30-80', tip: '选通用口径，可复用', tipEn: 'Pick a universal caliber so it is reusable' },
    { keyword: '水培营养液 通用型', qty: '×1瓶', price: '¥20-60', tip: 'A/B 双组份通用液即可', tipEn: 'A/B two-part general nutrient is fine' }
  ],
  'TOPIC-011': [
    { keyword: '土壤pH计 高精度', qty: '×1', price: '¥30-90', tip: '笔式即可，另备 pH 试纸交叉验证', tipEn: 'A pen meter plus pH strips for cross-checking' },
    { keyword: '小白菜种子 生菜种子', qty: '各1包', price: '¥10-30', tip: '颗粒小、萌发快，适合家庭盆栽观察', tipEn: 'Fast-germinating and easy to observe in pots' },
    { keyword: '酸性营养土 种植', qty: '×10L', price: '¥20-60', tip: 'pH 5.5-6.5 的通用酸性土', tipEn: 'General acidic soil at pH 5.5–6.5' }
  ],
  'TOPIC-012': [
    { keyword: '保温堆肥桶 阳台', qty: '×2', price: '¥60-150/个', tip: '两个不同配方要两个桶，选带滤网的', tipEn: 'Two bins for two recipes; a drainage screen helps' },
    { keyword: '堆肥温度计 长探针', qty: '×1', price: '¥25-70', tip: '探针 30cm 以上才能测堆心', tipEn: 'A 30cm+ probe is needed to reach the core' }
  ],
  'TOPIC-013': [
    { keyword: '锥形瓶 培养皿套装', qty: '×1套', price: '¥50-120', tip: '学生实验套装即可', tipEn: 'A student lab starter set is enough' },
    { keyword: '定量滤纸 11cm', qty: '×100张', price: '¥20-50', tip: '与培养皿直径匹配', tipEn: 'Match the dish diameter' },
    { keyword: '萝卜种子 小麦种子', qty: '各1包', price: '¥10-30', tip: '作敏感指示植物用', tipEn: 'Used as the sensitive indicator plants' }
  ],
  'TOPIC-014': [
    { keyword: '尼龙网袋 分解袋', qty: '粗细网各20只', price: '¥30-80', tip: '粗网（>2mm）与细网（<0.5mm）各买一批', tipEn: 'Buy both coarse (>2mm) and fine (<0.5mm) mesh' },
    { keyword: '电子天平 0.01g', qty: '×1', price: '¥100-250', tip: '称干重需要克以下精度', tipEn: 'Sub-gram precision needed for dry weighing' }
  ],
  'TOPIC-015': [
    { keyword: '碱石灰 实验试剂', qty: '×500g', price: '¥20-60', tip: 'CO₂ 吸收剂，注意密封保存', tipEn: 'CO₂ absorbent; keep sealed' },
    { keyword: '密封桶 带盖', qty: '×1', price: '¥30-90', tip: '作呼吸罩用，口径越大越好操作', tipEn: 'Used as the respiration cover; bigger mouth is easier' }
  ],
  'TOPIC-016': [
    { keyword: '普通地膜 PE 白色', qty: '×1卷', price: '¥20-60', tip: '0.008-0.01mm 农用规格', tipEn: 'Standard agricultural 0.008–0.01mm film' },
    { keyword: '可降解地膜', qty: '×1卷', price: '¥40-100', tip: '认准"全生物降解"标识', tipEn: 'Look for the "fully biodegradable" label' },
    { keyword: '种植花箱 长方形', qty: '×3（同规格）', price: '¥25-70/个', tip: '三组同规格，尺寸一致才能对比', tipEn: 'Three identical boxes — identical size is essential for comparison' }
  ],
  'TOPIC-017': [
    { keyword: '花盆 加厚 大号', qty: '×3（同规格）', price: '¥15-40/个', tip: '三组同规格', tipEn: 'Three identical pots' },
    { keyword: '土壤湿度计', qty: '×1', price: '¥15-50', tip: '配合称重法控水', tipEn: 'Combine with the weighing method for water control' }
  ],
  'TOPIC-018': [
    { keyword: '密封桶 食品级', qty: '×1', price: '¥40-120', tip: '发酵主容器，务必带密封圈', tipEn: 'Main digester; must have a sealing ring' },
    { keyword: '集气瓶 排水法', qty: '×1套', price: '¥30-80', tip: '配玻璃导管与止水夹', tipEn: 'With glass tubing and pinch clips' }
  ],
  'TOPIC-019': [
    { keyword: '手机显微镜头 100倍', qty: '×1', price: '¥60-150', tip: '与 TOPIC-005 共用，可复用', tipEn: 'Shared with TOPIC-005 — reuse it' },
    { keyword: '采样瓶 聚乙烯 500ml', qty: '×若干（按采样点）', price: '¥2-6/个', tip: '按采样点数备', tipEn: 'One per sampling point' }
  ],
  'TOPIC-020': [
    { keyword: '土壤温度计 探针', qty: '×1', price: '¥20-60', tip: '测地表与地下 5cm', tipEn: 'For surface and 5cm depth readings' },
    { keyword: '自封袋 样品袋', qty: '×50只', price: '¥10-30', tip: '土样分装与标记', tipEn: 'For soil sample bagging and labeling' }
  ],
  'TOPIC-021': [
    { keyword: '卷尺 5米', qty: '×1', price: '¥10-30', tip: '测胸径用周长换算，软尺更贴树干', tipEn: 'A soft tape hugs the trunk better for DBH' },
    { keyword: '测距激光 手持', qty: '×1（可选）', price: '¥60-200', tip: '可选，测冠幅投影更方便', tipEn: 'Optional; handy for crown-width projection' }
  ],
  'TOPIC-022': [], // 纯问卷课题
  'TOPIC-023': [], // 纯数据课题
  'TOPIC-024': [], // 纯数据课题
  'TOPIC-025': [], // 纯软件课题
  'TOPIC-026': [], // 纯软件课题
  'TOPIC-027': [],
  'TOPIC-028': [
    { keyword: '钢卷尺 3米', qty: '×1', price: '¥15-40', tip: '建筑测绘用', tipEn: 'For building measurement' },
    { keyword: '速写板 A3', qty: '×1', price: '¥20-60', tip: '测绘草图用', tipEn: 'For measured sketches' }
  ],

  // —— 轻量课题（E 系列：家庭可完成的 ESP32 环境观测；A 系列：纯软件 AI 验证）——
  // 价格均为 1688/淘宝常见区间，仅作比价参考；研迹不经手交易、不加价。
  'TOPIC-E01': [
    { keyword: 'ESP32 开发板 NodeMCU', qty: '×1', price: '¥25-45', tip: 'CH340 串口芯片版最好上手，多买一块备烧坏', tipEn: 'CH340 version is easiest to start with; keep a spare board' },
    { keyword: 'DHT22 温湿度传感器', qty: '×2', price: '¥8-20', tip: 'DHT11 精度不够，认准 DHT22/AM2302', tipEn: 'DHT11 is too coarse — get DHT22/AM2302' },
    { keyword: 'BH1750 光照传感器模块', qty: '×1', price: '¥6-15', tip: 'I²C 接口，直接读 lux，无需标定曲线', tipEn: 'I²C, reads lux directly' },
    { keyword: 'MicroSD 卡模块 SPI', qty: '×1', price: '¥8-20', tip: '配 8-16G 卡即可，采样频率低用不满', tipEn: 'An 8–16 GB card is plenty at this sample rate' }
  ],
  'TOPIC-E02': [
    { keyword: 'ESP32 开发板 NodeMCU', qty: '×1', price: '¥25-45', tip: '同 E01，CH340 版', tipEn: 'Same as E01: CH340 version' },
    { keyword: 'SCD41 CO2 传感器 二氧化碳', qty: '×1', price: '¥120-260', tip: '真 NDIR 测量；预算紧可选 MH-Z19B（¥60-110，精度略低）', tipEn: 'True NDIR sensing; MH-Z19B is a cheaper fallback' },
    { keyword: '杜邦线 母对母 20cm', qty: '×1排', price: '¥5-12', tip: '传感器接线用，买一排 40 根', tipEn: 'For sensor wiring; a 40-pin row is enough' }
  ],
  'TOPIC-E03': [
    { keyword: 'ESP32 开发板 NodeMCU', qty: '×1', price: '¥25-45', tip: '同 E01', tipEn: 'Same as E01' },
    { keyword: '电容式土壤湿度传感器 防腐', qty: '×2', price: '¥8-25', tip: '一定选电容式，电阻式两周长锈就废', tipEn: 'Capacitive only — resistive probes corrode in two weeks' },
    { keyword: '微型水泵 5V 继电器模块', qty: '×1套', price: '¥25-60', tip: '阈值触发策略才需要；只做监测可省', tipEn: 'Only for the threshold-trigger strategy; skip it for monitoring-only' }
  ],
  'TOPIC-E04': [
    { keyword: 'ESP32 开发板 NodeMCU', qty: '×1', price: '¥25-45', tip: '同 E01', tipEn: 'Same as E01' },
    { keyword: 'INMP441 I2S 麦克风模块', qty: '×1', price: '¥12-30', tip: '数字 I2S 输出，比模拟麦克风稳定', tipEn: 'Digital I2S output is steadier than analog mics' },
    { keyword: '移动电源 10000mAh', qty: '×1', price: '¥50-120', tip: '楼道/小区户外采样要自带供电', tipEn: 'Needed for outdoor sampling away from mains' }
  ],
  'TOPIC-E05': [
    { keyword: '计量插座 功率 电量显示', qty: '×1', price: '¥45-120', tip: '要能显示实时功率与累计电量，精度 1% 级即可', tipEn: 'Needs live wattage plus cumulative energy; 1% class is fine' }
  ],
  'TOPIC-A01': [], // 纯软件：笔记本 + 开源小模型，无物料
  'TOPIC-A02': [] // 纯软件：笔记本 + 开源工具，无物料
};

/**
 * 生成各平台搜索链接（搜索词级链接，不指向特定卖家）。
 */
export function buildBuyLinks(keyword: string): Record<Platform, string> {
  const q = encodeURIComponent(keyword);
  return {
    taobao: `https://s.taobao.com/search?q=${q}`,
    p1688: `https://s.1688.com/selloffer/offer_search.htm?keywords=${q}`
  };
}
