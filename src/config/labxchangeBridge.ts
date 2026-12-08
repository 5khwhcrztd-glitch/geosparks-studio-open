// 研迹 × LabXchange 免费题库桥接层
// 2026-11-03 建立。目标：把哈佛 LabXchange 的免费资源作为研迹课题的"前置学习层"接进来，
// 实现"LabXchange 学原理（免费）→ 研迹做真实课题 + 物料盒 + 留痕 + 导师背书（付费）"的分工。
//
// ─────────────────────────────────────────────────────────────
// 课题转化 SOP（新课题如何从 LabXchange 资源转化而来）：
//   1. 在 LabXchange library（https://www.labxchange.org/library）按关键词检索，
//      挑选与课题匹配的 pathway / virtual lab / interactive；
//   2. 核对该资源的许可（其页面上有标注，多为 CC 授权）——
//      只做"链接引用 + 署名"，禁止转载/镜像/嵌入其内容本体；
//   3. 把资源按知识点拆到研迹课题的各阶段（forStep / keyword），
//      LabXchange 部分永远免费前置，研迹部分聚焦"真实动手 + 验证"；
//   4. 配齐物料盒：在 src/config/materialMap.ts 补该课题的 1688/淘宝搜索关键词
//      （不加价，家长自购）；
//   5. 课题数据同步 topics.json（单一数据源）+ 英文覆盖层 topicsEn.ts。
// ─────────────────────────────────────────────────────────────
// 版权红线（必须遵守）：
//   - 只链接，不搬运：LabXchange 的视频/仿真/图文一律不在研迹内转载或二次分发；
//   - 明确署名：界面上注明"LabXchange（哈佛大学，安进基金会赞助）出品"；
//   - 不暗示官方合作：LabXchange 与哈佛与本产品无隶属或背书关系，界面文案不得暗示；
//   - 商用边界：研迹对 LabXchange 内容本身不收费——收费的是研迹的
//     课题设计、物料组织、过程留痕与导师背书服务。

export type LabXItem = {
  /** 在 LabXchange library 的搜索关键词 */
  keyword: string;
  /** 推荐语（中文） */
  note?: string;
  /** 推荐语（英文） */
  noteEn?: string;
};

export const LABX_LIBRARY_URL = 'https://www.labxchange.org/library';
export const LABX_HOME_URL = 'https://www.labxchange.org/';

/** 课题 → LabXchange 前置资源映射（按阶段 forStep 可选） */
export const labxBridge: Record<string, LabXItem[]> = {
  'TOPIC-001': [{ keyword: 'robotics', note: '机器人与运动控制类交互资源，动手前先在仿真里找感觉', noteEn: 'Robotics & motion-control interactives — get a feel before hands-on work' }],
  'TOPIC-002': [{ keyword: 'geospatial', note: '地理空间数据分析入门资源', noteEn: 'Intro geospatial data-analysis resources' }],
  'TOPIC-003': [{ keyword: 'climate change', note: '碳排放与气候变化背景知识', noteEn: 'Background on carbon emissions and climate change' }],
  'TOPIC-004': [{ keyword: 'climate', note: '气候数据与气象要素类交互课件', noteEn: 'Climate data & weather interactives' }],
  'TOPIC-005': [
    { keyword: 'Microscopy', note: '显微镜操作规范类免费交互资源', noteEn: 'Free microscopy technique interactives' },
    { keyword: 'Data Science', note: '数据科学与图像分析基础', noteEn: 'Data-science & image-analysis basics' }
  ],
  'TOPIC-006': [{ keyword: 'machine learning', note: '机器学习概念可视化资源', noteEn: 'Visualized machine-learning concepts' }],
  'TOPIC-007': [{ keyword: 'robotics', note: '机器人建图与导航类资源', noteEn: 'Robot mapping & navigation resources' }],
  'TOPIC-008': [
    { keyword: 'Gel Electrophoresis', note: '凝胶电泳虚拟实验——湿实验开放日前必做', noteEn: 'The gel-electrophoresis virtual lab — a must before the wet-lab open day' },
    { keyword: 'Micropipetting', note: '微量移液虚拟练习，进实验室不手抖', noteEn: 'Virtual micropipetting practice — steady hands on lab day' },
    { keyword: 'PCR', note: 'PCR 原理动画与仿真', noteEn: 'PCR principle animations & simulations' }
  ],
  'TOPIC-009': [{ keyword: 'plant biology', note: '植物生物学与实验设计资源', noteEn: 'Plant biology & experimental-design resources' }],
  'TOPIC-010': [{ keyword: 'experimental design', note: '实验设计原则（对照/重复/随机化）互动课', noteEn: 'Interactive lessons on control / replication / randomization' }],
  'TOPIC-011': [{ keyword: 'pH', note: 'pH 概念交互仿真（含 PhET 出品）', noteEn: 'pH concept simulations (incl. PhET content)' }],
  'TOPIC-012': [{ keyword: 'carbon cycle', note: '碳循环与分解者生态位背景', noteEn: 'Carbon cycle & decomposer background' }],
  'TOPIC-013': [{ keyword: 'ecology', note: '生态学种间关系类资源', noteEn: 'Species-interaction ecology resources' }],
  'TOPIC-014': [{ keyword: 'ecosystem', note: '生态系统物质循环资源', noteEn: 'Ecosystem nutrient-cycling resources' }],
  'TOPIC-015': [{ keyword: 'carbon cycle', note: '土壤碳过程与碳循环动画', noteEn: 'Soil carbon & carbon-cycle animations' }],
  'TOPIC-016': [{ keyword: 'carbon cycle', note: '同上，补充农业碳源背景', noteEn: 'Same as above, plus agricultural carbon sources' }],
  'TOPIC-017': [{ keyword: 'photosynthesis', note: '植物水分生理与光合作用资源', noteEn: 'Plant water relations & photosynthesis resources' }],
  'TOPIC-018': [{ keyword: 'greenhouse gases', note: '温室气体与甲烷背景知识', noteEn: 'Greenhouse gases & methane background' }],
  'TOPIC-019': [{ keyword: 'Microscopy', note: '显微观察与计数方法', noteEn: 'Microscopy observation & counting methods' }],
  'TOPIC-020': [{ keyword: 'ecosystem', note: '土壤生态与微生物背景', noteEn: 'Soil ecology & microbes background' }],
  'TOPIC-021': [{ keyword: 'data analysis', note: '数据分析与评分建模入门', noteEn: 'Intro to data analysis & scoring models' }],
  'TOPIC-022': [{ keyword: 'data analysis', note: '统计图表与数据素养资源', noteEn: 'Charts, statistics & data-literacy resources' }],
  'TOPIC-023': [{ keyword: 'Data Science', note: '数据科学与建模基础', noteEn: 'Data-science & modeling basics' }],
  'TOPIC-024': [{ keyword: 'geospatial', note: 'GIS 与空间分析入门', noteEn: 'Intro to GIS & spatial analysis' }],
  'TOPIC-025': [{ keyword: 'machine learning', note: 'AI 与机器学习概念资源', noteEn: 'AI & machine-learning concept resources' }],
  'TOPIC-026': [{ keyword: 'machine learning', note: '图像分类与 AI 应用案例', noteEn: 'Image classification & applied-AI cases' }],
  'TOPIC-027': [{ keyword: 'career', note: '科学家职业叙事，找田野调查的榜样', noteEn: 'Scientist career narratives — role models for fieldwork' }],
  'TOPIC-028': [{ keyword: 'career', note: '科学家与研究者职业叙事', noteEn: 'Scientist & researcher career narratives' }]
};

/**
 * 生成 LabXchange 检索链接（library 页 + 关键词，由用户在页面内搜索）。
 */
export function buildLabXUrl(): string {
  return LABX_LIBRARY_URL;
}
