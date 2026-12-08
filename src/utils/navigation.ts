// ============================================================================
// 模块间跳转的唯一映射：把后端 nextActions 的 target 变成真实可点的去向。
//
// 后端状态机会给出「下一步该做什么、在哪个模块做」，但前端此前没用它，
// 于是页面之间只能靠用户自己猜 —— 这是导航闭环里最容易被忽略的一环。
// tabBar 页必须 switchTab，二级页必须 navigateTo，写错就会静默失败。
// ============================================================================
import Taro from '@tarojs/taro'

const TABS: Record<string, string> = {
  index: '/pages/index/index',
  studio: '/pages/studio/index',
  marketplace: '/pages/marketplace/index',
  profile: '/pages/profile/index'
}

const PAGES: Record<string, string> = {
  'expert-workbench': '/pages/expert-workbench/index',
  film: '/pages/film/index',
  procurement: '/pages/procurement/index',
  incubator: '/pages/incubator/index'
}

export const MODULE_LABELS: Record<string, string> = {
  index: '课题库', studio: '提交台', marketplace: '记录册', profile: '我的',
  'expert-workbench': '签字台',
  film: '科学影像', procurement: '物料清单', incubator: '技术孵化院'
}

// 后端 nextActions 的 label 是给运营看的（「记录困难节点与过程留痕」），属于内部口径；
// 页面展示前先换成用户能看懂的话。
export const NEXT_LABEL: Record<string, string> = {
  RESUME: '接着做',
  VIEW_VERIFY: '看看核验结果',
  BUILD: '继续记录这一件',
  SUBMIT: '提交这一件',
  AI_PASS: '去做完整性预审',
  ENDORSE: '等专家签字',
  EXPORT: '生成成果材料',
  VERIFY: '等外部核验'
}

export function gotoModule(target: string) {
  const tab = TABS[target]
  if (tab) return Taro.switchTab({ url: tab })
  const page = PAGES[target]
  if (page) return Taro.navigateTo({ url: page })
  // 未知模块不静默吞掉：宁可提示，也不要让用户以为点了没反应的按钮是坏的
  Taro.showToast({ title: `模块 ${target} 尚未接入`, icon: 'none' })
}

// ============================================================================
// 登录入口唯一（2026-11-12 用户口径）
// 原 ensureStudentLogin 会在未登录时静默 wxLogin / dev-login 开一个学生账号：
// 用户绕过「我的」的注册登录，也永远选不到科学家 / 企业身份 —— 闭环在这里断掉。
// 现在所有需要身份的动作统一走 gotoLogin：记住来源页 → 回「我的」→ 登录成功后
// 由账户页给一个「继续」按钮接回原动作，既统一入口又不把用户半路丢下。
// ============================================================================
const LOGIN_RETURN_KEY = 'yj_login_return'
const RETURN_TABS = ['/pages/index/index', '/pages/studio/index', '/pages/marketplace/index']
const RETURN_LABEL: Record<string, string> = {
  '/pages/index/index': '首页',
  '/pages/studio/index': '造物',
  '/pages/marketplace/index': '成果',
  '/pages/film/index': '科学影像',
  '/pages/incubator/index': '技术孵化院',
  '/pages/procurement/index': '物料清单',
  '/pages/expert-workbench/index': '签字台'
}

export type LoginReturn = { path: string; label: string }

export function gotoLogin(returnPath?: string) {
  const pages = (Taro as any).getCurrentPages?.() || []
  const route = pages[pages.length - 1]?.route || ''
  // 动作本身比当前页更清楚「登录后该回哪」：例如从首页点题目里的某一步，
  // 登录成功后应该回造物继续那一步，而不是回首页让用户重新找一遍。
  const path = returnPath || (route ? `/${route}` : '')
  if (path && path !== '/pages/profile/index') {
    try { Taro.setStorageSync(LOGIN_RETURN_KEY, path) } catch { /* 存储不可用时忽略回跳 */ }
  }
  Taro.showToast({ title: '请先登录 / 注册', icon: 'none' })
  Taro.switchTab({ url: '/pages/profile/index' })
}

/** 只查看、不消费：扫码登录在独立页面完成，回到「我的」时才据此恢复「继续」卡片 */
export function peekLoginReturn(): LoginReturn | null {
  let path = ''
  try { path = Taro.getStorageSync(LOGIN_RETURN_KEY) || '' } catch { return null }
  if (!path) return null
  return { path, label: RETURN_LABEL[path] || '刚才的操作' }
}

/** 登录成功后调用一次：取出并清掉来源页，避免下次进「我的」误弹「继续」 */
export function takeLoginReturn(): LoginReturn | null {
  let path = ''
  try {
    path = Taro.getStorageSync(LOGIN_RETURN_KEY) || ''
    Taro.removeStorageSync(LOGIN_RETURN_KEY)
  } catch { return null }
  if (!path) return null
  return { path, label: RETURN_LABEL[path] || '刚才的操作' }
}

export function isTabPath(path: string) { return RETURN_TABS.includes(path) }

// 扫码登录在独立页面完成，用户点「进入我的账户」时直接落到账户二级视图，
// 而不是又回到三张身份卡的首屏。switchTab 不能带参数，用一次性标记传递。
const ACCOUNT_AFTER_LOGIN_KEY = 'yj_account_after_login'
export function markAccountAfterLogin() {
  try { Taro.setStorageSync(ACCOUNT_AFTER_LOGIN_KEY, 1) } catch { /* 存储不可用时退回首屏 */ }
}
export function consumeAccountAfterLogin(): boolean {
  try {
    const v = Taro.getStorageSync(ACCOUNT_AFTER_LOGIN_KEY)
    if (v) { Taro.removeStorageSync(ACCOUNT_AFTER_LOGIN_KEY); return true }
  } catch { return false }
  return false
}
