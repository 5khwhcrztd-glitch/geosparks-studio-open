# NOTICE · 素材、商标与第三方许可

本仓库的**源代码**以 MIT 许可开源（见 `LICENSE`）。以下内容**不在 MIT 授权范围内**，
使用前请自行确认或替换。

## 一、品牌与商标（不授权）

| 内容 | 位置 | 说明 |
|---|---|---|
| 「研迹」「GeoSparks Studio」名称 | 全仓库 | 项目名与品牌名，仅用于说明来源；不得用于你自己的产品命名或宣传 |
| 启动封面图 | `src/assets/yanji-cover.jpg` | 原项目自有设计稿，内含品牌字标与口号。**仅供本地构建演示**，公开发行或商用前请替换为你自己的素材 |

仓库中未包含品牌 Logo、字标、背景图等其他品牌视觉文件。

## 二、字体（仓库内零字体文件）

- 仓库中**不打包任何字体文件**（无 `.ttf` / `.otf` / `.ttc` / `.woff`）。
- 小程序界面只写 `font-family` 名称调用设备已装字体（`-apple-system`、`PingFang SC` 等），
  属于「调用已授权字体显示」，不构成再分发。
- 后端导出 PDF 时，`backend/routes/dossierRoutes.js` 只接受**自由许可字体**白名单
  （Noto Sans CJK / 思源黑体 / 文泉驿 / 更纱黑体 / 文鼎），商业字体（苹方、微软雅黑、黑体等）
  在代码层被硬拒；一个都没找到时回退英文版式，**宁可少中文也不嵌入未授权字体**。
- 部署时请自行安装开源字体：`sudo apt install fonts-noto-cjk`，或用 `PDF_FONT_PATH` 指定。
- 详见 `docs/字体与素材版权清单_2026-11-08.md`。

## 三、图片与外链素材

- `topics.json` / `src/mock/` 里的课题配图、轮播封面多为**外链**（Unsplash 等）。
  Unsplash License 允许商用且免署名，但若要公开发行，建议替换为你自己的 CDN 地址。
- `src/demo/fixtures.ts` 里的演示视频与图片同样是公开外链，仅用于本地演示构建。

## 四、定价与商业数据

- 仓库中**不含真实定价**：`backend/config/pricing.js`、`topics.json`、前端 mock/演示数据里的金额
  全部替换为占位值 `0.01` 元；原项目的市场调研锚点与定价推演注释已删除。
- **分佣比例保留原样**（平台抽成 8%~20%、代理佣金 8%/15% 等），它们是结算规则的骨架。
  若需隐藏，请自行修改 `pricing.js` 中的 `PLATFORM_FEE` 与 `AGENT_COMMISSION`。
- 不含商业计划、定价评估、壁垒战略、招募线索、融资材料、内部评审报告与软著登记材料。

## 五、第三方依赖

运行时依赖均为宽松许可：Taro（MIT）、React（MIT）、Express（MIT）、pdfkit（MIT）、
qrcode（MIT）、express-rate-limit（MIT）、node-cache（MIT）、serve-handler（MIT）。
分发时保留各自 `node_modules` 内的 LICENSE 与版权声明即可。

## 六、密钥与数据

- 仓库中**不含任何真实密钥、密码、Token 或商户凭证**。`backend/.env.example` 全部为占位值。
- `demo/closure-env.json` 与 `scripts/closure-e2e.mjs` 里的值是**显式标注的虚拟演示值**
  （`demo-only-not-a-real-secret-*` / `closure_demo_*`），不连接任何真实服务，仅用于本地链路自检。
- `backend/data/`（数据库、上传文件）已被 `.gitignore` 排除，不会进入仓库。
