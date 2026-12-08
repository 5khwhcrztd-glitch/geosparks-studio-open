// 课题库本地备用数据（后端 /api/topics 不可达时的兜底，内容与根目录 topics.json 同源）
//
// 2026-11-06 上架清理，删掉三块不再使用的数据：
//   · initialComments  留言墙已下线（只有读、没有写，是假闭环）
//   · muskBannerList   首页改为"理念 + 注册"，不再有轮播
//   · scienceVideoFeed 引用 w3.org / w3schools / zencoder / MDN 的第三方演示片，
//                      既可能被防盗链，也存在版权风险与"把别人画面当学生作品"的误导
// 现在只保留课题库兜底数据。
// 🌟 课题库大厅：完整 8 大核心科研课题（含完整的二级目录 children 步骤）
// 📚 2026-11-03 借鉴 Harvard LabXchange 的"路径分层 + 免费资源聚合"模式：
//    每个课题新增 topic 级 warmup 数组（预习资源），按 forStep 关联到具体阶段，
//    在做题工作台每个阶段卡内展示"免费预习资源"，点击复制链接到浏览器打开。
//    原则：研迹不自产通用教学内容（打不过免费的哈佛资源），只做真实课题 + 过程验证。
export const researchTopics = [
  {
    id: "TOPIC-001",
    type: "ai",
    category: "科创 AI 与机器人",
    title: "基于 OpenCV 与树莓派的具身智能巡检机器人底盘设计",
    price: "¥ 2280.00",
    difficulty: "高阶 (适合高二/高三)",
    mentor: "研迹课题组（试点）",
    dataSource: "局域网内实拍图像数据集",
    hardware: "树莓派 4B + L298N 电机驱动 + 麦克纳姆轮",
    materials: ["树莓派 4B 开发板 (约¥350)", "麦克纳姆轮底盘套件 (约¥120)", "高清 USB 摄像头 (约¥60)"],
    description: "从零组装一台视觉跟随机器人：使用树莓派与开源 YOLOv8 模型，完成\"视觉感知—坐标解算—运动控制\"的完整工程闭环，并整理出可展示、可答辩的科创作品档案。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：硬件选型与底盘搭设", desc: "组装树莓派4B、麦克纳姆轮底盘，配置 Ubuntu Linux 环境及 OpenCV 依赖库，学习供电与接线的工程规范。" },
      { stepId: "STEP-02", title: "第二阶段：视觉感知与目标跟踪算法", desc: "基于 YOLOv8 轻量化模型完成障碍物与追踪目标的检测并输出像素坐标，记录不同光照、距离条件下的检测表现差异。" },
      { stepId: "STEP-03", title: "第三阶段：运动控制与参数调优", desc: "将视觉目标坐标转换为底盘运动指令，通过参数调试实现稳定跟随与基础避障，记录控制参数与运动表现的对应关系。" },
      { stepId: "STEP-04", title: "第四阶段：结题报告与作品档案整理", desc: "整理软硬件架构图与调参记录，形成包含\"问题—分析—改进\"完整过程的科创作品档案。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "树莓派官方文档（免费）", url: "https://www.raspberrypi.com/documentation/", desc: "硬件接线和系统配置的第一手权威资料，卡在装机时先查这里。" },
      { forStep: "STEP-02", title: "Ultralytics YOLOv8 中文文档（免费）", url: "https://docs.ultralytics.com/zh/", desc: "目标检测模型的官方中文教程，含训练与推理代码示例。" },
      { forStep: "STEP-03", title: "MIT OpenCourseWare 控制类课程（免费）", url: "https://ocw.mit.edu/", desc: "搜索反馈控制入门内容，理解 PID 调参背后的原理。" }
    ]
  },
  {
    id: "TOPIC-002",
    type: "geo",
    category: "大数据 + 地理",
    title: "AI驱动的北京市门头沟区滑坡易发性智能评估与高风险区识别",
    price: "¥ 1980.00",
    difficulty: "中高阶",
    mentor: "研迹课题组（试点）",
    dataSource: "30m DEM + 降雨与岩性等 8 类开源数据",
    hardware: "Python + LightGBM + QGIS",
    materials: ["开源 DEM 数据集", "门头沟地形与历史滑坡点公开数据集"],
    description: "用 AI 给山区\"做体检\"。下载 DEM 与降雨开源数据，训练 LightGBM 模型输出风险值并绘制彩色的滑坡易发性地图，再用公开历史滑坡点检验模型预测能力。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：多源地理数据采集与网格化", desc: "获取门头沟 30m DEM、降雨等开源数据，学习 QGIS 基础操作，完成研究区裁切与网格化采样。" },
      { stepId: "STEP-02", title: "第二阶段：机器学习模型构建与训练", desc: "构建并训练 LightGBM 模型，分析特征重要性，讨论样本不均衡对预测结果的影响及应对方法。" },
      { stepId: "STEP-03", title: "第三阶段：GIS 风险热力图生成", desc: "将模型预测结果映射至 QGIS，生成滑坡易发性分级风险地图。" },
      { stepId: "STEP-04", title: "第四阶段：历史点位验证与分析报告", desc: "用未参与训练的公开历史滑坡点检验模型命中率（验证目标：不低于 70%），撰写学生版分析报告（附模型证据，供参考，不构成官方建议）。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "QGIS 官方中文文档与培训手册（免费）", url: "https://docs.qgis.org/latest/zh/docs/", desc: "GIS 第一课：坐标系统（CRS）、裁剪、投影、重采样都有官方中文讲解。" },
      { forStep: "STEP-01", title: "地理空间数据云（免费 DEM 下载）", url: "https://www.gscloud.cn/", desc: "下载门头沟 30m DEM 数据的官方入口。" },
      { forStep: "STEP-02", title: "LightGBM 官方文档（免费）", url: "https://lightgbm.readthedocs.io/", desc: "模型参数与调优方法，先读 Quick Start 再跑 Notebook。" },
      { forStep: "STEP-04", title: "国家气象科学数据中心（免费）", url: "http://data.cma.cn/", desc: "获取降雨等公开数据的官方渠道，用于因子图层制备。" }
    ]
  },
  {
    id: "TOPIC-003",
    type: "bio",
    category: "双碳 + 人工智能",
    title: "面向低碳生活的个人碳足迹AI评估与建议生成工具设计与验证",
    price: "¥ 1680.00",
    difficulty: "入门/进阶",
    mentor: "研迹课题组（试点）",
    dataSource: "公开碳排放因子库 + 大模型 API",
    hardware: "微信小程序前端 + Python 后端",
    materials: ["碳排放因子对照表（含来源标注）", "小样本试用观察记录表"],
    description: "开发一款\"个人碳足迹计算\"小程序，接入公开碳排放因子库即时计算日常行为碳排，由大模型生成个性化减排建议，并设计小样本行为观察实验，检验工具对生活习惯的提示作用。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：碳排放因子库设计与计算模型", desc: "整理三餐、通勤、用电等日常行为的公开碳排放系数，编写后端实时计算逻辑，标注每个因子的数据来源。" },
      { stepId: "STEP-02", title: "第二阶段：大模型提示词设计与建议生成", desc: "结合用户碳排数据构建 Prompt 模板，调用大模型生成个性化节能减排建议，并人工评估建议的合理性与安全性。" },
      { stepId: "STEP-03", title: "第三阶段：交互小程序前端开发", desc: "基于 Taro/React 实现可视化卡片展示、日历打卡与趋势图表。" },
      { stepId: "STEP-04", title: "第四阶段：小样本行为观察实验与分析", desc: "招募 10-15 名同学试用 2 周（探索性小样本实验），统计试用前后记录差异，讨论工具对行为习惯的提示作用与研究局限，撰写行为观察报告。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "IPCC 国家温室气体清单指南（免费）", url: "https://www.ipcc-nggip.iges.or.jp/", desc: "碳排放因子的国际权威来源，标注因子出处时引用这里最专业。" },
      { forStep: "STEP-03", title: "Taro 官方文档（免费）", url: "https://docs.taro.zone/", desc: "本课题小程序前端所用框架，组件与 API 查询入口。" }
    ]
  },
  {
    id: "TOPIC-004",
    type: "space",
    category: "AI + 大气环境",
    title: "“我的笔记本也能当气象台”——AI气象大模型的本地部署与校园天气预报实践",
    price: "¥ 2080.00",
    difficulty: "高阶",
    mentor: "研迹课题组（试点）",
    dataSource: "Pangu-Weather 开源权重 + ERA5 再分析资料",
    hardware: "普通笔记本电脑 (支持 Python/ONNX)",
    materials: ["开源气象大模型权重包", "中国气象局历史实测数据对照表"],
    description: "在个人电脑部署 Pangu-Weather 开源气象大模型（基于 ERA5 再分析资料运行推理），将区域预测要素与气象站实测数据、天气 App 预报进行双基准对比，用 RMSE/MAE 定量评估 AI 模型在本地尺度的精度与局限。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：AI 气象大模型环境搭建", desc: "配置 Python/ONNX 环境，部署 Pangu-Weather 开源权重；学习\"再分析资料与实时预报的区别\"这一关键科学概念。" },
      { stepId: "STEP-02", title: "第二阶段：全球气象场推理与区域数据提取", desc: "注册 Copernicus CDS 获取 ERA5 输入场，运行推理提取校园所在区域的温度、风速等预测要素。" },
      { stepId: "STEP-03", title: "第三阶段：双基准对比与误差分析", desc: "与气象局实测日值数据、天气 App 预报分别对比，计算 RMSE/MAE 指标，分析误差来源与模型尺度局限。" },
      { stepId: "STEP-04", title: "第四阶段：可视化气象面板开发", desc: "生成气象要素变化曲线与对比图表，完成包含部署指南与精度分析的完整研究报告。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "Pangu-Weather 官方开源仓库（免费）", url: "https://github.com/198808xc/Pangu-Weather", desc: "华为盘古气象大模型的官方 ONNX 权重与部署说明。" },
      { forStep: "STEP-02", title: "Copernicus 气候数据存储库 CDS（免费注册）", url: "https://cds.climate.copernicus.eu/", desc: "获取 ERA5 再分析资料的官方入口，需注册账号，物料包内有图文教程。" },
      { forStep: "STEP-03", title: "中国气象数据网（免费）", url: "http://data.cma.cn/", desc: "气象局实测日值数据的官方获取渠道，用作对比基准之一。" }
    ]
  },
  {
    id: "TOPIC-005",
    type: "geo",
    category: "环境与视觉 AI",
    title: "基于迁移学习的微塑料显微图像分类：手机采集小样本数据的模型构建与验证",
    price: "¥ 1880.00",
    difficulty: "进阶",
    mentor: "研迹课题组（试点）",
    dataSource: "手机显微镜采集微塑料彩色图集 (300张)",
    hardware: "普通智能手机 + 简易外接显微镜头",
    materials: ["手机外接显微镜头 (60-100x)", "ImageNet 预训练 ResNet50 权重", "双人标注记录表"],
    description: "把手机升级为\"微塑料猎手\"。外接显微镜头采集滤膜显微图像并标注 5 类形态颗粒，基于 ResNet50 迁移学习训练分类模型，检验小样本条件下模型的可用水准，并与肉眼分类的耗时效率对比。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：显微图像采集与双人独立标注", desc: "搭建手机显微采集装置，采集 300 张微塑料图像；由两名标注者独立标注纤维、碎片等类别，计算标注一致率并讨论不一致样本的裁决。" },
      { stepId: "STEP-02", title: "第二阶段：ResNet50 迁移学习微调", desc: "在 Colab 上按 8:1:1 划分训练/验证/测试集，冻结骨干网络微调分类头，处理类别不均衡问题。" },
      { stepId: "STEP-03", title: "第三阶段：混淆矩阵分析与效率对比", desc: "输出混淆矩阵，从形态学角度解释易混淆类别的原因；对比模型分类与肉眼分类的耗时，讨论方法适用边界。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "LabXchange 生物技术免费资源（哈佛出品，界面支持简体中文）", url: "https://www.labxchange.org/", desc: "显微镜使用与实验规范类免费交互资源；搜索关键词 Microscopy。译文持续更新中，部分内容仍为英文。" },
      { forStep: "STEP-02", title: "Google Colab（免费 GPU）", url: "https://colab.research.google.com/", desc: "本课题模型训练的运行环境，无需自购显卡。" },
      { forStep: "STEP-02", title: "PyTorch 迁移学习官方教程（免费）", url: "https://pytorch.org/tutorials/beginner/transfer_learning_tutorial.html", desc: "ResNet50 迁移微调的标准做法，与课题 Notebook 对照着看。" }
    ]
  },
  {
    id: "TOPIC-006",
    type: "ai",
    category: "机械臂与视觉大模型",
    title: "融合视觉大模型的机械臂自主垃圾分类装置",
    price: "¥ 2680.00",
    difficulty: "高阶",
    mentor: "研迹课题组（试点）",
    dataSource: "15 类常见垃圾图像数据集",
    hardware: "6 自由度桌面机械臂 + USB 摄像头（扩展版）",
    materials: ["桌面机械臂套件（扩展版）", "LoRA 微调脚本与 CLIP 模型库"],
    description: "用 LoRA 微调 CLIP 完成垃圾图像零样本分类验证，并实测推理耗时、分析性能瓶颈；扩展版本可接入桌面机械臂，实现\"识别—定位—抓取—分类投放\"完整分拣流程。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：CLIP 模型微调与垃圾数据集建立", desc: "采集 15 类常见垃圾图像，通过 LoRA 技术微调视觉大模型分类头，建立可复用的数据集。" },
      { stepId: "STEP-02", title: "第二阶段：推理性能实测与瓶颈分析", desc: "实测单帧分类推理耗时，分析硬件与模型结构瓶颈，讨论轻量化部署的可行方向。" },
      { stepId: "STEP-03", title: "第三阶段（扩展）：相机标定与机械臂分拣联调", desc: "建立像素坐标与机械臂空间坐标的映射关系，编写运动控制代码，实现\"识别—瞄准—抓取—投放\"全流程。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "HuggingFace CLIP 模型文档（免费）", url: "https://huggingface.co/docs/transformers/model_doc/clip", desc: "CLIP 的用法与零样本分类原理，LoRA 微调前先读懂输入输出。" },
      { forStep: "STEP-01", title: "HuggingFace PEFT（LoRA）文档（免费）", url: "https://huggingface.co/docs/peft", desc: "LoRA 低秩微调的官方实现，省显存的关键技术。" }
    ]
  },
  {
    id: "TOPIC-007",
    type: "ai",
    category: "具身智能与无障碍",
    title: "面向室内环境的移动机器人语音预警导航系统",
    price: "¥ 2480.00",
    difficulty: "高阶",
    mentor: "研迹课题组（试点）",
    dataSource: "室内走廊深度相机点云与超声波避障数据",
    hardware: "轮式小车底盘 + 深度相机 + 骨传导耳机",
    materials: ["深度相机 (Intel RealSense)", "骨传导蓝牙耳机模组"],
    description: "构建面向室内复杂走廊的语音预警机器人原型：深度相机建图、A* 路径规划、TTS 语音播报；以\"本人蒙眼模拟测试\"（监护人在场、软质场地、保护员随行）检验预警有效性，并结合无障碍设计文献讨论真实需求与伦理边界。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：走廊 2D 栅格地图构建", desc: "使用深度相机和超声波传感器，建立室内走廊的避障栅格地图。" },
      { stepId: "STEP-02", title: "第二阶段：A* 路径规划与障碍预警", desc: "编写全局路径规划算法，加入台阶、障碍物等高风险目标的实时识别与分级预警机制。" },
      { stepId: "STEP-03", title: "第三阶段：语音交互与安全模拟测试", desc: "对接 TTS 语音合成；在成年监护人与保护员在场、软质场地条件下，由学生本人蒙眼模拟测试 100 米路线并记录预警响应；结合访谈与文献讨论无障碍设计的真实需求、伦理与产品边界。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "Intel RealSense 开发者文档（免费）", url: "https://dev.intelrealsense.com/", desc: "深度相机建图的官方 SDK 文档与示例代码。" },
      { forStep: "STEP-02", title: "PathFinding.js 可视化 A* 演示（免费）", url: "https://qiao.github.io/PathFinding.js/visual/", desc: "在网页里直观地画地图、跑 A* 算法，写代码前先在这里玩明白。" }
    ]
  },
  {
    id: "TOPIC-008",
    type: "bio",
    category: "生物医药与 AI",
    title: "基于AI的引物优化设计和分子构建分析",
    price: "¥ 2180.00",
    difficulty: "中阶",
    mentor: "研迹课题组（试点）",
    dataSource: "800bp GFP 基因序列与 NCBI BLAST 数据库",
    hardware: "Python + Primer3 等开源算法库",
    materials: ["基因序列分析脚本框架", "合作实验室开放日湿实验安排（引物合成、PCR、电泳）"],
    description: "把 PCR 从\"试错\"变\"预测\"。计算部分在家完成：用开源工具生成候选引物、Python 脚本对接 NCBI BLAST 评估脱靶风险；湿实验验证（引物合成、PCR、电泳）安排在合作实验室开放日集中完成，实验结果如实记录。",
    children: [
      { stepId: "STEP-01", title: "第一阶段：目标序列获取与参数约束", desc: "提取 800bp GFP 基因序列，设定 GC 含量、Tm 值等约束参数，理解每项参数的生物学意义。" },
      { stepId: "STEP-02", title: "第二阶段：AI 候选生成与脱靶比对", desc: "用 Primer3 等开源工具预测 Top10 候选引物，编写 Python 脚本对接 NCBI BLAST 进行脱靶风险打分与排序。" },
      { stepId: "STEP-03", title: "第三阶段：实验室开放日湿实验验证", desc: "在合作实验室集中完成：合成 Top3 引物进行 PCR 扩增与电泳检测，以条带单一性与产量为验证标准，对比 AI 排序与实验结果的一致性（结果如实记录，阴性结果同样计入报告）。" }
    ],
    warmup: [
      { forStep: "STEP-01", title: "NCBI 基因数据库（免费）", url: "https://www.ncbi.nlm.nih.gov/", desc: "获取 GFP 基因序列与文献的官方入口。" },
      { forStep: "STEP-02", title: "NCBI BLAST 在线比对（免费）", url: "https://blast.ncbi.nlm.nih.gov/", desc: "脱靶风险评估直接用官方在线版，脚本对接同样调用此服务。" },
      { forStep: "STEP-03", title: "LabXchange 凝胶电泳虚拟实验（哈佛出品，免费，界面支持简体中文）", url: "https://www.labxchange.org/", desc: "湿实验开放日前必做：在虚拟实验室先完整跑一遍 PCR 与凝胶电泳流程，到实验室当天上手更快。搜索关键词 Gel Electrophoresis。" }
    ]
  }
]

