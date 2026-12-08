// ============================================================================
// 接口层：页面需要的所有数据统一从这里取。
// 已接通真实后端（backend/server.js）。
//
// API 地址由构建配置注入：config/index.js → defineConstants.API_BASE_URL
// 构建时可用环境变量覆盖：API_BASE_URL=https://api.xxx.cn/api npm run build:weapp
// 小程序真机调试需在微信开发者工具勾选「不校验合法域名」，正式上线前在
// mp.weixin.qq.com 配置 request 合法域名并完成 HTTPS + ICP 备案。
// ============================================================================
import Taro from '@tarojs/taro'
import { gotoLogin } from '../utils/navigation'
// 演示兜底数据：生产构建里被 config/index.js 的 alias 换成空实现（见 src/demo/empty.ts）
import { demoTopics, demoExperts, demoWorks, demoVideos, demoBanners, demoComments } from '@demo-fallback'
// 政策版本号：监护人同意记录要能追溯「同意的是哪一版」
import { PRIVACY_POLICY_VERSION } from '../config/legal'

declare const API_BASE_URL: string
// 构建期常量（config/index.js → defineConstants）：
//   __DEV__  开发构建（本地开发、热更新）
//   __DEMO__ 演示构建（投资人演示：链路是模拟的，但要整条跑通）
// 两者都为 false 时，下面所有降级分支都会被裁掉，不会进包。
declare const __DEV__: boolean
declare const __DEMO__: boolean

// 「这个构建允不允许开发态登录（dev-login）」
// 开发构建要它（本机没有 appid 时靠它进系统），演示构建也要它（演示要能一键切角色）。
// 生产构建两者皆 false → 路径常量折叠为空串，接口名不会出现在包里。
//
// 注意：这里必须直接写 `(__DEV__ || __DEMO__)`，不能先赋给一个 const 再引用。
// Taro 编译到 CommonJS，跨模块的 const 不会被内联，一旦写成变量，三元表达式就折叠不了，
// 'auth/dev-login' 这个字符串会漏进生产包（实测过）。判断条件在下面 DEV_LOGIN_PATH 处给出。

const TOKEN_KEY = 'yj_token'
// 代理独立账户：与普通学生/家长会话完全隔离，互不清空、互不复用
const AGENT_TOKEN_KEY = 'yj_agent_token'
const INVITE_KEY = 'yj_invite_code'

export const getToken = (): string => Taro.getStorageSync(TOKEN_KEY) || ''
export const setToken = (t: string) => Taro.setStorageSync(TOKEN_KEY, t)
export const clearToken = () => Taro.removeStorageSync(TOKEN_KEY)

export const getAgentToken = (): string => Taro.getStorageSync(AGENT_TOKEN_KEY) || ''
export const setAgentToken = (t: string) => Taro.setStorageSync(AGENT_TOKEN_KEY, t)
export const clearAgentToken = () => Taro.removeStorageSync(AGENT_TOKEN_KEY)

// 扫代理专属小程序码进来时，scene 里的邀请码先落本地，登录那一刻交给服务端绑定归属
export const setInviteCode = (code: string) => Taro.setStorageSync(INVITE_KEY, String(code || '').trim().toUpperCase())
export const getInviteCode = (): string => Taro.getStorageSync(INVITE_KEY) || ''
export const clearInviteCode = () => Taro.removeStorageSync(INVITE_KEY)

// 代理接口专用请求：只带代理令牌，不触发学生侧的监护人同意弹窗
const agentRequest = async (name: string, options: ReqOptions = {}): Promise<any> => {
  const res: any = await Taro.request({
    url: `${API_BASE_URL}/${name}`,
    method: options.method || 'GET',
    data: options.data,
    header: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getAgentToken()}`
    },
    timeout: 15000
  })
  if (res.statusCode === 401) {
    clearAgentToken()
    const err: any = new Error('代理登录已过期，请重新登录')
    err.code = 401
    throw err
  }
  if (res.statusCode >= 400) {
    const err: any = new Error(res.data?.error || `请求失败(${res.statusCode})`)
    err.code = res.statusCode
    throw err
  }
  return res.data
}

// 退出登录：只丢掉本地会话令牌，服务端 JWT 无状态、到期自然失效
export const logout = () => clearToken()

type ReqOptions = {
  method?: 'GET' | 'POST' | 'DELETE' | 'PATCH'
  data?: any
}

// 交付版架构 v2：导出给 services/work.ts 复用，保证五模块共用同一套
// token / 401 / 监护人同意闸门，不再各页面自己发请求。
export const request = async (name: string, options: ReqOptions = {}, allowConsentRetry = true): Promise<any> => {
  const header: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) header['Authorization'] = `Bearer ${token}`

  const res: any = await Taro.request({
    url: `${API_BASE_URL}/${name}`,
    method: options.method || 'GET',
    data: options.data,
    header,
    timeout: 15000
  })

  if (res.statusCode === 401) {
    clearToken()
    const err: any = new Error('登录已过期，请重新登录')
    err.code = 401
    throw err
  }

  // 未成年人合规闭环：服务端在上传影像 / 付费 / 生成档案前强制校验监护人同意，
  // 返回 403 + GUARDIAN_CONSENT_REQUIRED。这里弹窗由监护人确认后落库，再自动重试原请求。
  // 前端只是引导，真正的强校验在服务端（伪造请求绕不过去）。
  if (res.statusCode === 403 && res.data?.code === 'GUARDIAN_CONSENT_REQUIRED' && allowConsentRetry) {
    const modal: any = await Taro.showModal({
      title: '需要监护人同意',
      content: '接下来会涉及学生的照片/视频、付费或档案生成。请由家长或监护人阅读《隐私政策》后确认。',
      confirmText: '监护人已同意',
      cancelText: '暂不继续'
    })
    if (!modal.confirm) {
      const err: any = new Error('需要监护人同意后才能继续')
      err.code = 'GUARDIAN_CONSENT_REQUIRED'
      throw err
    }
    const consent: any = await Taro.request({
      url: `${API_BASE_URL}/account/consent`,
      method: 'POST',
      // 带上政策版本号：服务端据此记录「同意的是哪一版」，
      // 政策实质更新后版本号变化，可识别出需要重新同意的用户。
      data: { guardianName: '', policyVersion: PRIVACY_POLICY_VERSION },
      header,
      timeout: 15000
    })
    if (consent.statusCode >= 400) {
      const err: any = new Error(consent.data?.error || '监护人同意登记失败')
      err.code = consent.statusCode
      throw err
    }
    // 只重试一次，避免配置错误时无限弹窗
    return request(name, options, false)
  }

  if (res.statusCode >= 400) {
    const err: any = new Error(res.data?.error || `请求失败(${res.statusCode})`)
    err.code = res.statusCode
    throw err
  }
  return res.data
}

// ---------------------------------------------------------------------------
// 登录
// ---------------------------------------------------------------------------
// 微信小程序真实登录
export async function wxLogin (): Promise<any> {
  const { code } = await Taro.login()
  // 邀请码来自代理专属小程序码的 scene；只在首次登录时由服务端做首触绑定，
  // 已有归属的客户不会被后来的码覆盖。
  const inviteCode = getInviteCode()
  const r = await request('auth/wx-login', { method: 'POST', data: { code, inviteCode: inviteCode || undefined } })
  setToken(r.token)
  if (inviteCode) clearInviteCode()
  return r.user
}

// ---------------------------------------------------------------------------
// 微信扫码登录（预览 / 演示通道）
// 真机小程序里 Taro.login() 直接换 openid，不需要扫码；但游客模式 / 本机预览
// 拿不到微信 code，wx-login 恒失败。此时登录页把用户送到扫码界面，由服务端
// 生成一次性会话，手机确认后由下面的轮询取回会话令牌，链路才不算断。
// ---------------------------------------------------------------------------
export async function createQrLogin (role: string): Promise<any> {
  return request('qr-login/session', { method: 'POST', data: { role } })
}

export async function pollQrLogin (sid: string): Promise<any> {
  return request(`qr-login/status?sid=${encodeURIComponent(sid)}`)
}

export async function cancelQrLogin (sid: string): Promise<any> {
  return request('qr-login/cancel', { method: 'POST', data: { sid } })
}

// 开发环境快捷登录（生产环境后端直接 404）
// expertType：专家身份登录时必传（scientist=退休科学家 / phd=海归博士），决定可接哪些导师服务
//
// 上架前清理（两道）：
//   ① 路径写成由构建期常量选择的三元常量。生产构建里两个常量都折叠成 false，
//      整个表达式被折叠为空串 —— 包里连 "auth/dev-login" 这个字符串都不会出现。
//      （只加 if(!...) throw 是不够的：Taro 编译产物是状态机，
//        minifier 穿不过 case 标签，后面的请求语句照样留在包里，实测过。）
//   ② 函数体开头仍然保留守卫，防止万一有人从别处调到它。
const DEV_LOGIN_PATH = (__DEV__ || __DEMO__) ? 'auth/dev-login' : ''

export async function devLogin (
  username: string,
  role: 'student' | 'expert' | 'admin' = 'student',
  expertType?: 'scientist' | 'phd'
): Promise<any> {
  if (!(__DEV__ || __DEMO__)) throw new Error('dev login 仅开发/演示构建可用')
  const data: Record<string, unknown> = { username, role }
  if (expertType) data.expertType = expertType
  const inviteCode = getInviteCode()
  if (inviteCode) data.inviteCode = inviteCode
  const r = await request(DEV_LOGIN_PATH, { method: 'POST', data })
  setToken(r.token)
  return r.user
}

export async function getMe (): Promise<any> {
  return (await request('auth/me')).user
}

export const isLoggedIn = () => !!getToken()

// ---------------------------------------------------------------------------
// 内容数据（公开只读）
// 说明：首页不再展示轮播与留言墙，对应的 getBanners / getComments 已删除，
//      后端 /api/banners、/api/comments 同步下线（见 docs/上架前_清理与合规记录）。
//
// 演示兜底（只在 APP_MODE=demo 的构建里存在）：
//   给投资人演示时，后端没起 / 网络抖一下就白屏，整套讲解会断掉。
//   所以演示构建带一份只读兜底：接口挂了，页面照常显示内容。
//   生产构建里 `@demo-fallback` 被换成 src/demo/empty.ts（空数组、零依赖），
//   兜底数据一个字节都不会进包 —— 演示便利不牺牲上架安全。
//
// 铁律：兜底只覆盖"只读展示"。写操作（选题/留痕/提交/下单/背书）永不兜底，
//       假装成功比报错更毁演示，也更毁信任。
// ---------------------------------------------------------------------------
const demoFallback = <T>(real: () => Promise<any>, fallback: T, label: string) => {
  if (!__DEMO__) return real().then((r: any) => r.data)
  return real()
    .then((r: any) => r.data)
    .catch((e: any) => {
      console.warn(`[demo] ${label} 取不到，使用演示兜底数据：${e?.message || e}`)
      return fallback
    })
}

// ---------------------------------------------------------------------------
// 隐形赛道上下文：彩蛋/启动参数选中的赛道存本地，所有取课题的页面自动跟随
// （真实用户从未激活 → 存储为空 → 全部走默认科技赛道，保密不破）
// ---------------------------------------------------------------------------
const TRACK_KEY = 'yj_preview_track'
export const TOPIC_TRACKS = ['art', 'lit', 'music', 'sport']
export const TRACK_NAMES: Record<string, string> = {
  art: '美育·美术', lit: '美育·文学', music: '文体·音乐', sport: '文体·体育'
}
// 课题难度三级：验证段数随级别自适应（L1=3 段 / L2=4 段 / L3=6 段）
export const LEVEL_NAMES: Record<number, string> = {
  1: 'L1 启蒙级', 2: 'L2 探索级', 3: 'L3 前沿级'
}
export const DOMAIN_NAMES: Record<string, string> = {
  basic: '基础学科', applied: '科研转化', frontier: '未来前沿'
}
export const getActiveTrack = (): string => {
  const t = (Taro.getStorageSync(TRACK_KEY) || '') as string
  return TOPIC_TRACKS.includes(t) ? t : ''
}
export const setActiveTrack = (track: string) => {
  if (TOPIC_TRACKS.includes(track)) Taro.setStorageSync(TRACK_KEY, track)
  else Taro.removeStorageSync(TRACK_KEY)
}

// track：显式传入优先；否则自动跟随当前激活赛道（art=美育美术 / lit=美育文学 / music=文体音乐 / sport=文体体育）
export const getTopics = (track?: string): Promise<any[]> => {
  const t = track || getActiveTrack()
  return demoFallback(() => request(t ? `topics?track=${t}` : 'topics'), demoTopics, '课题库')
}
// 影像流：演示构建兜底为空数组（短片靠现场上传跑真链路，不拿第三方视频充数）
export const getVideos = (): Promise<any[]> =>
  demoFallback(() => request('videos'), demoVideos, '科普影像')

// 首页推荐轮播（数据源：backend/topics.json 的 banners 段；只读展示，允许兜底）
export const getBanners = (): Promise<any[]> =>
  demoFallback(() => request('banners'), demoBanners, '首页轮播')

// 首页留言墙初始留言（backend/content/comments.json；只读展示，允许兜底。
// 注意：页面里"发送留言"只是本地追加，不落库 —— 这是刻意保留的演示行为）
export const getComments = (): Promise<any[]> =>
  demoFallback(() => request('comments'), demoComments, '留言墙')

// 科普短视频发布（实验影像频道：注册用户即可上传，服务端校验频道与标题）
export const publishVideo = (data: { title: string; category: string; videoUrl: string }) =>
  request('videos', { method: 'POST', data }).then((r: any) => (r?.data ?? r))

// ---------------------------------------------------------------------------
// 媒体上传：Taro.uploadFile 独立于 Taro.request，需单独处理 token 与 401。
// 后端 /api/upload 返回 { url, previewUrl, key }：
//   url        规范地址（落库用；过程影像直接打开会被 403，必须换签名地址）
//   previewUrl 短时签名地址（前端预览用，默认 90 分钟有效）
// purpose: process=过程留痕（默认，私有） / ugc=科普投稿（公开频道，≤60s）
// ---------------------------------------------------------------------------
export type UploadResult = {
  url: string
  previewUrl?: string | null
  key: string
  durationSec?: number | null
  durationChecked?: boolean
  moderation?: string
}

export const uploadMedia = (
  filePath: string,
  kind: 'photo' | 'video',
  purpose: 'process' | 'ugc' = 'process'
): Promise<UploadResult> =>
  new Promise((resolve, reject) => {
    Taro.uploadFile({
      url: `${API_BASE_URL}/upload`,
      filePath,
      name: 'file',
      formData: { kind, purpose },
      header: { Authorization: `Bearer ${getToken()}` },
      success: (res: any) => {
        if (res.statusCode === 401) {
          clearToken()
          reject(new Error('登录已过期，请重新登录'))
          return
        }
        let data: any = null
        try { data = JSON.parse(res.data) } catch { /* 非 JSON 响应 */ }
        if (res.statusCode >= 400 || !data?.url) {
          reject(new Error(data?.error || `上传失败(${res.statusCode})`))
          return
        }
        resolve(data)
      },
      fail: (err: any) => reject(new Error(err.errMsg || '上传失败，请检查网络'))
    })
  })

// 把落库的规范地址换成短时签名地址（展示历史留痕时用）
export const signMediaUrls = (urls: string[]): Promise<Record<string, string>> =>
  request('media/signed', { method: 'POST', data: { urls } })
    .then((r: any) => r?.data || {})
    .catch(() => ({}))

// ---------------------------------------------------------------------------
// 课题选题与留痕进度
// ---------------------------------------------------------------------------
export const enrollTopic = (taskId: string) =>
  request('topic/enroll', { method: 'POST', data: { taskId } })

export const getMyEnrollments = (): Promise<any[]> =>
  request('topic/my-enrollments').then((r: any) => (Array.isArray(r) ? r : r?.data || []))

export const getProcessLogs = (taskId: string): Promise<any[]> =>
  request(`task/logs?taskId=${encodeURIComponent(taskId)}`).then((r: any) => (Array.isArray(r) ? r : r?.data || []))

// 防伪 PDF 下载（Taro.downloadFile 带 token；配合 Taro.openDocument 打开）
export const downloadDossierPdf = (dossierId: number): Promise<string> =>
  new Promise((resolve, reject) => {
    Taro.downloadFile({
      url: `${API_BASE_URL}/dossier/export-pdf?dossierId=${dossierId}`,
      header: { Authorization: `Bearer ${getToken()}` },
      success: (res: any) => {
        if (res.statusCode === 200) resolve(res.tempFilePath)
        else reject(new Error(`导出失败(${res.statusCode})`))
      },
      fail: (err: any) => reject(new Error(err.errMsg || '导出失败'))
    })
  })

// 综合素质评价佐证材料包下载（前置：专家背书 + 家长付费，服务端强校验）
export const downloadComprehensiveEval = (dossierId: number): Promise<string> =>
  new Promise((resolve, reject) => {
    Taro.downloadFile({
      url: `${API_BASE_URL}/dossier/comprehensive-eval?dossierId=${dossierId}`,
      header: { Authorization: `Bearer ${getToken()}` },
      success: (res: any) => {
        if (res.statusCode === 200) resolve(res.tempFilePath)
        else reject(new Error(`生成失败(${res.statusCode})`))
      },
      fail: (err: any) => reject(new Error(err.errMsg || '生成失败'))
    })
  })

// ---------------------------------------------------------------------------
// 登录引导（2026-11-12 统一口径）：登录入口只有一个 ——「我的」。
//
// 旧行为：未登录时静默 wxLogin / dev-login 开一个学生账号。结果是用户绕过注册、
// 科学家 / 企业身份永远选不到，而且浏览「造物 / 成果」会被动产生账号数据。
// 新行为：已登录就校验通过；未登录或会话过期一律 gotoLogin（记住来源 → 回「我的」），
// 并抛 NEED_LOGIN 中断本次动作。登录后由「我的」账户页接回刚才的操作。
//
// 注意：这里不再调用 wxLogin / devLogin；这两个函数只由「我的」页的登录弹窗使用，
// 演示舱 / 后台脚本的显式 devLogin 不受影响。
// ---------------------------------------------------------------------------
export async function ensureStudentLogin (returnPath?: string): Promise<any> {
  if (getToken()) {
    try { return await getMe() } catch (e: any) {
      if (e?.code !== 401) throw e
    }
  }
  gotoLogin(returnPath)
  const err: any = new Error('请先登录 / 注册')
  err.code = 'NEED_LOGIN'
  throw err
}

// ---------------------------------------------------------------------------
// 学员：过程留痕 → 最终提交 → AI 预审 → 专家背书 → PDF 导出
// 注：原 evaluateObstacle（卡点判定）在小程序端没有调用点，已连同后端路由一并删除。
// ---------------------------------------------------------------------------
export const requestExpertHelp = (taskId: string, issueDesc: string) =>
  request('task/request-expert', { method: 'POST', data: { taskId, issueDesc } })

export const addProcessLog = (data: {
  taskId: string; stepId: string; photoUrl: string; videoUrl: string; videoDuration: number; note: string
}) => request('task/process-log', { method: 'POST', data })

export const submitFinal = (taskId: string) =>
  request('task/submit-final', { method: 'POST', data: { taskId } })

// 视频预审：判定规则全在服务端（留痕条数 + 真实时长 + 内容安全），
// 客户端不再传任何「是否闭环」的布尔值——传了也没用。
export const validateVideo = (taskId: string) =>
  request('task/validate-video', { method: 'POST', data: { taskId } })

// ---------------------------------------------------------------------------
// 订单与档案
// ---------------------------------------------------------------------------
export const createOrder = (taskId: number, customerInfo: object) =>
  request('order/create', { method: 'POST', data: { taskId, customerInfo } })

export const getMyOrders = () => request('order/my')

export const getMyDossiers = () => request('dossier/my')

// 🔐 哈希存证链状态（本人某课题）：节点数 / 链头指纹徽章 / 整链校验结果
export const getEvidence = (taskId: string) =>
  request(`dossier/evidence?taskId=${encodeURIComponent(taskId)}`).then((r: any) => r?.data || r)

// ---------------------------------------------------------------------------
// 专家工作台
// ---------------------------------------------------------------------------
export const getPendingReviews = () => request('expert/pending-reviews')

export const reviewDossier = (dossierId: number, endorsementNote: string) =>
  request('expert/review-dossier', { method: 'POST', data: { dossierId, endorsementNote } })

// 分佣台账（专家本人）：T+3 自动到账
export const getMyCommissions = () => request('expert/my-commissions')
export const settleDueCommissions = () =>
  request('expert/settle-due', { method: 'POST' })

// 专家服务下单（科学家背书 / 海归博士指导）
export const createExpertServiceOrder = (serviceKey: string, taskId?: string, expertUserId?: number) =>
  request('order/expert-service/create', { method: 'POST', data: { serviceKey, taskId, expertUserId } })

// 支付：先换预支付参数，再决定走真实微信支付还是开发模拟通道。
// 真实通道下最终以服务端回调为准，所以支付成功后轮询订单状态，避免回调延迟
// 让用户看到「已付款但订单未支付」。
export async function payOrder (orderId: number): Promise<any> {
  const pre: any = await request(`order/${orderId}/prepay`, { method: 'POST' })
  if (pre?.mock) {
    // 演示通道同样由服务端把订单落为 paid；前端只回传服务端结论，不自判「已支付」。
    // 旧版在这里忽略响应直接 return paid，属于宪法 R2 禁止的前端自判权威。
    const paid: any = await request(`order/${orderId}/pay`, { method: 'POST' })
    return { status: paid?.status || 'fail', message: paid?.message || '支付状态未由服务端确认' }
  }
  const p = pre?.payParams
  if (!p) throw new Error('服务端未返回支付参数')
  try {
    await Taro.requestPayment({
      timeStamp: p.timeStamp,
      nonceStr: p.nonceStr,
      package: p.package,
      signType: p.signType,
      paySign: p.paySign
    })
  } catch (e: any) {
    if (String(e?.errMsg || '').includes('cancel')) return { status: 'cancel' }
    return { status: 'fail', message: e?.errMsg || '支付未完成' }
  }
  for (let i = 0; i < 6; i++) {
    try {
      const list: any = await getMyOrders()
      const row = (list?.data || []).find((o: any) => o.id === orderId)
      if (row && row.status === 'paid') return { status: 'paid' }
    } catch { /* 轮询失败忽略，继续下一次 */ }
    await new Promise(r => setTimeout(r, 1500))
  }
  // 轮询不到 paid 时只能如实返回 pending：微信侧已扣款 ≠ 服务端已确认。
  // 前端不得替服务端宣布「已支付」（宪法 R2），否则会出现「没付钱却显示成功」
  // 以及分佣被提前触发。真实结果由支付回调落库，用户到「我的订单」查看。
  return { status: 'pending', message: '支付已提交，到账确认中，请在「我的订单」查看结果' }
}

// 专家目录（公开）：科学家 / 海归博士浏览与预约
// 没有专家时返回空数组（页面显示"名单筹备中"），不再用虚构专家占位 ——
// 一个"演示科学家（虚位以待）¥899"的卡片，审核和用户都会当成真实可购买服务。
export const getExpertDirectory = (): Promise<any[]> =>
  demoFallback(() => request('experts'), demoExperts, '专家目录')

// 已认证成果橱窗（公开）：专家背书通过的真实档案
export const getMarketWorks = (): Promise<any[]> =>
  demoFallback(() => request('market/works'), demoWorks, '成果橱窗')

// ---------------------------------------------------------------------------
// 账号合规（未成年人数据安全）
// 监护人姓名选填：用户只勾选"已获监护人同意"时传空串，服务端只记状态不存姓名，
// 少存一个第三方（家长）的身份证信息，是合规上更稳的做法。
// ---------------------------------------------------------------------------
export const registerGuardianConsent = (guardianName = '') =>
  request('account/consent', { method: 'POST', data: { guardianName } })

// 技术孵化院（优秀学生荣誉与权益，入选荣誉上链）
export const getIncubatorMy = () => request('incubator/my')

export const exportMyData = () => request('account/export')

export const deleteMyAccount = () => request('account', { method: 'DELETE' })

// ---------------------------------------------------------------------------
// 代理独立账户（隐藏入口，不与学生/家长会话共用令牌）
// 页面在 pages/agent-portal，app.config.ts 只注册、不给任何常规入口。
// ---------------------------------------------------------------------------
export const agentLogin = async (code: string, accessCode: string) => {
  const r = await agentRequest('agent/login', { method: 'POST', data: { code, accessCode } })
  setAgentToken(r.token)
  return r.agent
}

export const agentLogout = () => clearAgentToken()

export const getAgentMe = () => agentRequest('agent/me')
export const getAgentOverview = () => agentRequest('agent/overview')
export const getAgentCommissions = () => agentRequest('agent/commissions')
export const getAgentCustomers = () => agentRequest('agent/customers')
export const getAgentLeads = () => agentRequest('agent/leads')
export const createAgentLead = (data: any) => agentRequest('agent/leads', { method: 'POST', data })

// 运营后台（admin 会话，走普通 request）
export const adminCreateAgent = (data: any) => request('admin/agents', { method: 'POST', data })
export const adminListAgents = () => request('admin/agents')
export const adminUpdateAgent = (id: number, data: any) => request(`admin/agents/${id}`, { method: 'PATCH', data })
export const adminListLeads = () => request('admin/leads')
export const adminReviewLead = (id: number, approve: boolean, protectedDays?: number) =>
  request(`admin/leads/${id}/review`, { method: 'POST', data: { approve, protectedDays } })
export const adminReassign = (data: any) => request('admin/attributions/reassign', { method: 'POST', data })
export const adminRefundOrder = (id: number, reason: string) =>
  request(`admin/orders/${id}/refund`, { method: 'POST', data: { reason } })
export const adminCommissionOverview = () => request('admin/commission-overview')
export const adminSettleDue = () => request('admin/settle-due', { method: 'POST', data: {} })
