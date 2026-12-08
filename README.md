# GeoSparks Studio（研迹）

> 一个「青少年科研课题闭环」系统：把学生做过的事，变成可被查验的记录。

学生从报名课题开始，每一步都在服务端留下不可篡改的痕迹，串成一条哈希链；
最后由专家背书、生成综合评语 PDF，任何人拿徽章号去 `/verify/:badge` 都能验出这条链有没有被改过。

```
报名课题 → 上传过程留痕（照片/视频）→ AI 预审 → 专家背书 → 综合评语 PDF → 公开验真
             ↑                                    ↑
          内容安全检测                      家长付费 / 造物盒激活
```

**核心取向**：可信来自「服务端规则 + 哈希链 + 留痕归属校验」，不来自客户端。
代码里大量存在「客户端传什么都不信、服务端重新算一遍」的写法，这是刻意的。

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | 微信小程序 + H5 一套代码，Taro 4.0.1 + React 17 + TypeScript |
| 后端 | 单进程 Node 22 + Express 4，数据库用 Node 22 内置 `node:sqlite`（无需装数据库） |
| 存储 | 默认本地磁盘；可选阿里云 OSS / 腾讯云 COS（按需 `npm i ali-oss` 或 `cos-nodejs-sdk-v5`，未配置时不会加载） |
| 桌面 | Electron 壳（可选，`npm run start:electron`） |

## 目录结构

```
├── src/                     小程序前端（Taro）
│   ├── app.tsx / app.config.ts   入口与路由表（生产 13 页，开发/演示构建多 2 个工具页）
│   ├── pages/               页面：首页 / 造物工作台 / 成果市集 / 我的 / 采购清单 /
│   │                        技术孵化院 / 科学影像 / 专家工作台 / 隐私政策 / 扫码登录 / 代理账户
│   ├── services/api.ts      唯一的网络层，所有后端调用都从这里出
│   ├── config/              构建期开关、法律文本、课题映射
│   └── demo/                演示兜底数据（生产构建里被 alias 换成空实现）
├── backend/                 Node 服务端
│   ├── server.js            入口，默认端口 10087，API 前缀 /api
│   ├── db.js                node:sqlite 封装与建表
│   ├── routes/              15 个路由：账号 / 鉴权 / 课题 / 作品 / 订单 / 微信支付 /
│   │                        专家 / 档案 PDF / 验真 / 上传 / 内容 / 代理 / 孵化院 / 扫码登录 / 推送
│   ├── lib/                 哈希链、分佣、内容安全、归属校验、事务封装
│   └── config/              定价规则、造物盒 SKU
├── config/                  Taro 构建配置（dev / prod）
├── scripts/                 预检、构建、演示、闭环自测脚本
├── demo/                    演示档虚拟凭证与数据（仅链路验证，不可上线）
├── electron/                桌面壳
├── docs/                    架构、二次开发、部署、隐私与版权文档
└── topics.json              课题库数据
```

## 快速开始

### 1. 环境

- Node.js **≥ 22**（后端依赖内置 `node:sqlite`，低于 22 起不来）
- 微信开发者工具（调试小程序）

```bash
npm install
```

### 2. 配置后端环境变量

```bash
cp backend/.env.example backend/.env
# 编辑 backend/.env，至少填 SESSION_SECRET / EXPERT_SECRET（各 ≥16 位随机串）
```

`backend/.env.example` 里每一项都有注释说明；生产环境还要补微信登录、微信支付、
内容安全、公网地址等，详见 `docs/部署_从空机到第一笔真实支付_2026-11-08.md`。

### 3. 启动后端

```bash
npm run start:backend          # 生产模式
npm run demo:backend           # 演示模式：开 dev-login / 模拟支付 / 投稿，本地跑通全链路用
```

健康检查：`curl http://127.0.0.1:10087/api/health`

### 4. 构建前端

```bash
npm run build:weapp            # 生产小程序包 → dist-weapp/
npm run dev:weapp              # 开发 watch（含 2 个内部工具页）
npm run build:demo:weapp       # 演示包 → dist-weapp-demo/（永远不要上传微信后台）
npm run build:h5               # H5 包 → dist-h5/
```

用微信开发者工具打开项目根目录（`project.config.json` 已指向 `dist-weapp/`）。
**注意**：`project.config.json` 里的 `appid` 是占位值 `wx0000000000000000`，
请换成你自己的小程序 appid。

### 5. 上线前预检

```bash
npm run preflight:prod         # 严格档：演示主体 / 演示域名 / 占位值一律硬拦，是上传闸门
npm run preflight:demo         # 演示档：载入 demo/closure-env.json 的虚拟凭证，只证明链路能跑通
npm run verify:all             # 全量自检
```

## 关于定价：全部是占位值

开源副本里**所有金额都换成了占位值**（`0.01` 元），真实定价与市场调研数据已移除：

| 位置 | 内容 |
|---|---|
| `backend/config/pricing.js` | 服务价目、记录包阶梯、课题定价矩阵、代理封顶与门槛、线索过程奖 |
| `topics.json` | 47 个课题的 `price` / `originalPrice` |
| `src/mock/`、`src/demo/`、`src/pages/flow-demo/` | 界面与演示数据里展示的价格 |

**比例类参数（平台抽成 8%~20%、代理佣金 8%/15%、阶梯加成等）保持原样**，因为它们是分佣规则的骨架，
改掉会让结算逻辑失去意义。如果你的业务也需要隐藏这些比例，直接改 `pricing.js` 里的
`PLATFORM_FEE` 与 `AGENT_COMMISSION` 即可。

改完价格后可以跑 `node backend/scripts/commission-smoke.js` 验证分佣链路（35 项断言）。

## 关于演示模式

`demo/` 与 `src/demo/` 里的所有数据都是**虚拟的**，只为在没有真实运营主体和支付商户资质时
证明工程链路自洽。严格档预检会主动识别并硬拦这些演示值——谁把演示配置带到上线构建都过不了。
真正上线前必须由运营方本人替换：法律主体信息、隐私政策联系方式、微信 appid/secret、
支付商户参数、公网域名。

## 文档

| 文档 | 内容 |
|---|---|
| `docs/00_研迹逻辑宪法_v1.md` | 产品逻辑与不可违背的设计原则 |
| `docs/代码说明_架构与二次开发指南.md` | 每块代码在哪、为什么这么写、加功能该动哪几个文件 |
| `docs/小函数与工具索引.md` | 关键函数速查 |
| `docs/部署_从空机到第一笔真实支付_2026-11-08.md` | 从空服务器到第一笔真实支付的完整步骤 |
| `docs/隐私与协议接入说明_2026-11-08.md` | 隐私政策 / 用户协议接入 |
| `docs/演示模式与真实接入清单.md` | 演示档与真实档的差异清单 |
| `docs/字体与素材版权清单_2026-11-08.md` | 字体与第三方素材许可台账 |

## 开源范围说明

本仓库只包含**代码与通用技术文档**。以下内容不在本仓库内：

- 任何密钥、数据库、用户数据、上传文件
- 商业与运营文档（定价、分佣、壁垒、招募、融资等）
- 内部评审报告与软著登记材料
- 品牌视觉文件（除一张代码必需的启动封面图，见 `NOTICE.md`）

## 许可

源代码以 [MIT](LICENSE) 授权。品牌名、商标、视觉素材**不在授权范围内**，详见 [NOTICE.md](NOTICE.md)。
