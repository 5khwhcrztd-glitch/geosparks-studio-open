// ============================================================================
// 全局开关
//
// 说明：这些开关只影响"看不看得见 / 走不走得通"，不构成安全边界。
// 真正的权限判定一律在服务端（backend/middleware/auth.js + 各路由的 requireRole）。
//
// 构建期常量（config/index.js → defineConstants）：
//   __DEV__   开发构建
//   __DEMO__  演示构建（APP_MODE=demo）
// 两者皆为 false = 生产构建，下面所有"演示/开发"分支都会被裁掉，不进包。
// ============================================================================

declare const __DEV__: boolean
declare const __DEMO__: boolean

// 允许开发/演示能力（后台页、快捷登录、角色切换）
export const DEV_TOOLS_ENABLED = __DEV__ || __DEMO__

// 开发后台入口（pages/admin 本身也只在开发/演示构建里注册，见 app.config.ts）
export const ENABLE_ADMIN = DEV_TOOLS_ENABLED

// 开发后台口令。生产构建里为空串，且对应页面不会被打进包。
// 它的作用只是"别让同事误点进去"，任何人拿到前端包都能看到它 —— 不要当密码用。
export const ADMIN_DEV_KEY = DEV_TOOLS_ENABLED ? 'geosparks-dev' : ''

// 付费能力总开关。
//   演示构建 = true：走"模拟支付"（后端 ALLOW_MOCK_PAY=1 时 /order/:id/pay 直接置已支付），
//                    目的是让"家长下单 → 分佣 → 结算"这条链在投资人面前跑完。
//   生产构建 = false：所有"下单/支付"入口显示为"即将开放"，不发请求。
// 上线转真实需要做的事（缺一不可）：
//   ① 微信支付商户号 + 服务端支付回调验签（替换 /api/order/:id/pay 的模拟支付）
//   ② 类目资质审核通过（虚拟支付能力已开通）
//   ③ 退款与对账流程跑通过一次
// 在这三件事完成前打开，等于让用户点进一个必然失败的按钮。
export const PAYMENTS_ENABLED = __DEMO__

// UGC（用户上传短片）总开关。
//   演示构建 = true：现场上传一段短片，能立刻在影像页看到（跑真链路）。
//   生产构建 = false：影像页只读。
// 上线转真实需要做的事：
//   ① 接入微信内容安全（msgSecCheck 文本 / mediaCheckAsync 图片视频），上传即送审；
//   ② 有 7×24 的举报与下架响应流程（审核员会问怎么处理违规内容）；
//   ③ 若类目被要求，"文娱-视频"相关资质已具备。
// 注意：前端这个开关只决定"按钮显不显示"。真正拦得住的是后端 UGC_ENABLED，
//      两者必须同时打开，否则就是"前端藏了按钮、服务端还开着口"。
export const UGC_ENABLED = __DEMO__
