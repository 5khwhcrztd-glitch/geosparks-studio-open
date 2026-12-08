// ============================================================================
// 小程序全局配置：页面路由 / 窗口 / 底部 tab
//
// 上架前的一条硬规则：开发期工具页只在开发构建里存在。
//   · pages/admin         —— 后台指挥舱（假 Agent 演练台 + 内部资源库）
//   · pages/flow-demo     —— 全流程演示舱（含 dev 登录、模拟支付、分佣流程）
// 这两个页面一旦进生产包，等于把内部链路和运营资料一起交给审核与逆向者。
// 所以用构建期常量把它们从 pages 里摘掉：生产包里既没有入口，也没有页面文件。
// ============================================================================

// 只认"显式打开"，不认"没关就等于开"。
// 原因：如果写成 `process.env.NODE_ENV !== 'production'`，一旦构建机没设 NODE_ENV，
// 判断会落进"非生产"，两个工具页就会被打进生产包 —— 默认值必须是不包含。
// 开发时由 package.json 的 dev:* 脚本注入 INCLUDE_DEV_PAGES=1。
const INCLUDE_DEV_PAGES = process.env.INCLUDE_DEV_PAGES === '1'

// 构建期硬断言：正式生产包绝不允许携带开发页。
// 注意不能只判断 NODE_ENV=production —— demo 包也是生产模式编译（build:demo:weapp），
// 它本来就需要 admin / flow-demo 两个演示页，用 APP_MODE=demo 单独放行。
// 开发 watch（dev:*）由 NODE_ENV !== 'production' 放行。
// 这样「误把 INCLUDE_DEV_PAGES=1 带到上线构建」会直接编译失败，而不是静默进包。
const IS_PROD_BUILD = process.env.NODE_ENV === 'production'
const IS_DEMO_BUILD = process.env.APP_MODE === 'demo'
// 预览包（APP_MODE=preview）是设计者自己的本机 / 局域网工作构建：开发登录与后台都开着，
// 因此 admin / flow-demo 也要打进预览包，否则「设计者入口」会指向一个不存在的死页。
// 上线包（verify:all → APP_MODE=production 且未显式开 INCLUDE_DEV_PAGES）依旧不含这两个页。
const IS_PREVIEW_BUILD = process.env.APP_MODE === 'preview'
if (IS_PROD_BUILD && !IS_DEMO_BUILD && INCLUDE_DEV_PAGES) {
  throw new Error('[build] 生产构建禁止 INCLUDE_DEV_PAGES=1：admin / flow-demo 不得进入上线包')
}

const pages = [
  'pages/splash/index', // 启动封面：仅一个 logo + 中英文名称，点击整屏进入首页模块矩阵
  'pages/index/index', // 首页：理念 + 注册 + 模块入口
  'pages/studio/index', // 造物 BUILD 工作台
  'pages/marketplace/index', // 成果市集
  'pages/profile/index', // 我的 PORTAL
  'pages/procurement/index', // 采购清单：按课题聚合的物料/设备清单（1688/淘宝对接口）
  // 科学家频道（pages/expert-hall）已下架：让学生付费预约导师签字，既触碰
  // 「验收人不得从被验收方取酬」红线，又把「签字」做成学生可点的独立模块，
  // 与「验证环节融入做题链路、不独立成模块」相悖。签字由系统在提交后自动走
  // 导师角色完成，不再向学生开放为预约/支付入口。
  'pages/incubator/index', // 技术孵化院：孵化说明 + 规则 + 优秀学生荣誉与权益（入选荣誉上链）+ 申请孵化闭环
  'pages/film/index', // 科学影像：面向所有用户的科学知识短视频频道（竖滑流 + 人人可发布）
  'pages/about/index', // 关于研迹：公司简介 + 理念介绍 + 我们的主张（首页欢迎模块点击进入）
  'pages/expert-workbench/index', // 专家工作台：待背书档案 + 分佣台账（服务端 role 校验）
  'pages/privacy/index', // 隐私政策 / 用户协议：审核必查 + 用户随时可查，任何构建都必须带
  'pages/wx-scan-login/index', // 微信扫码登录：微信凭证不可用时的下一步，登录闭环不中断
  // 代理专属账户：**注册但无任何常规入口**（不在 tabBar、不在首页矩阵、不在「我的」菜单）。
  // 小程序页面必须注册才能 navigateTo，所以「隐藏」靠的是入口与服务端 requireAgent 双重约束：
  // 只从代理专属小程序码的 scene（a=<code>）或「我的」页隐藏口令进入，普通学生 token 一律 403。
  'pages/agent-portal/index'
]

if (INCLUDE_DEV_PAGES || IS_DEMO_BUILD || IS_PREVIEW_BUILD) {
  pages.push('pages/admin/index', 'pages/flow-demo/index')
}

export default defineAppConfig({
  pages,
  // 开启微信「隐私协议」拦截（基础库 ≥ 2.32.3）。
  // 开启后，chooseMedia / chooseImage 等隐私接口在用户未同意前会失败，
  // 必须由代码主动征求同意 —— 见 src/utils/privacy.ts 的 ensurePrivacyAuthorize。
  // 不开这个开关＝把「审核能不能过」交给运气：一旦后台配了《用户隐私保护指引》，
  // 而未开启此开关，微信侧的行为是各版本不一致的，容易在真机上才暴露。
  __usePrivacyCheck__: true,
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#0b0f19',
    navigationBarTitleText: '研迹',
    navigationBarTextStyle: 'white'
  },
  tabBar: {
    color: '#64748b',
    selectedColor: '#38bdf8',
    backgroundColor: '#0b0f19',
    borderStyle: 'black',
    list: [
      // 宪法 §4 目标态：去掉中英混杂与「市集 MART」的交易暗示；
      // 四个 tab 对应任务台 / 提交台 / 记录册 / 我的，课题库留在首页主 CTA。
      {
        pagePath: 'pages/index/index',
        text: '首页'
      },
      {
        pagePath: 'pages/studio/index',
        text: '造物'
      },
      {
        pagePath: 'pages/marketplace/index',
        text: '成果'
      },
      {
        pagePath: 'pages/profile/index',
        text: '我的'
      }
    ]
  }
})
