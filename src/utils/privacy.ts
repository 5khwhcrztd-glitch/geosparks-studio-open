// ============================================================================
// 小程序隐私协议授权闸门
//
// 背景（这是审核硬要求，不是可选项）：
//   wx.chooseMedia / wx.chooseImage / wx.chooseVideo 属于「隐私接口」。
//   自 2023-09 起，如果小程序没有在后台填写《用户隐私保护指引》，
//   或用户尚未同意，调用会直接失败（errno 112 / privacy permission not authorized），
//   表现为「点上传按钮毫无反应」，用户会以为小程序坏了。
//
// 正确姿势（本文件实现）：
//   1. 调 getPrivacySetting 问微信：当前用户还需不需要授权；
//   2. 需要 → 先用自己的话解释一句（只解释一次），再调 requirePrivacyAuthorize
//      触发微信官方隐私弹窗（弹窗里的协议名来自后台配置）；
//   3. 用户同意 → 继续原操作；拒绝 → 明确告知，不静默失败。
//
// 为什么不用「本地存个 boolean 就放行」：
//   同意状态由微信管理，用户可以在「设置—隐私」里撤回，
//   只在本地记标记会导致撤回后仍然放行、最终在 chooseMedia 处报错。
//   所以每次都以微信的 getPrivacySetting 为准，本地只记「解释过没有」。
// ============================================================================

import Taro from '@tarojs/taro'
import { PRIVACY_POLICY_VERSION } from '../config/legal'

const EXPLAINED_KEY = 'privacy_explained_version'

// 是否在微信小程序环境（H5 构建没有这套机制）
const isWeapp = process.env.TARO_ENV !== 'h5'

function getApi (name: string): any {
  const t: any = Taro as any
  if (typeof t[name] === 'function') return t[name].bind(Taro)
  const w: any = typeof wx !== 'undefined' ? (wx as any) : null
  return w && typeof w[name] === 'function' ? w[name].bind(w) : null
}

/** 把回调式微信 API 包成 Promise；不支持时 reject 一个带 code 的错误 */
function callApi<T = any> (name: string, opts: Record<string, any> = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const api = getApi(name)
    if (!api) {
      const err: any = new Error(`当前基础库不支持 ${name}`)
      err.code = 'API_NOT_SUPPORTED'
      return reject(err)
    }
    api({
      ...opts,
      success: (res: T) => resolve(res),
      fail: (e: any) => {
        const err: any = new Error(e?.errMsg || `${name} 失败`)
        err.code = 'API_FAILED'
        err.raw = e
        reject(err)
      }
    })
  })
}

function explained (): boolean {
  try {
    return Taro.getStorageSync(EXPLAINED_KEY) === PRIVACY_POLICY_VERSION
  } catch {
    return false
  }
}

function markExplained () {
  try {
    Taro.setStorageSync(EXPLAINED_KEY, PRIVACY_POLICY_VERSION)
  } catch {
    // 存储失败不影响主流程
  }
}

/**
 * 打开微信托管的《用户隐私保护指引》页（内容来自小程序后台配置）。
 * 本小程序内也有自建的《隐私政策》页，两者内容需保持一致。
 */
export function openWxPrivacyContract () {
  const api = getApi('openPrivacyContract')
  if (!api) {
    Taro.showToast({ title: '当前微信版本过低，请升级后查看', icon: 'none' })
    return
  }
  api({ fail: () => Taro.showToast({ title: '协议打开失败，请稍后重试', icon: 'none' }) })
}

/**
 * 隐私接口调用闸门。所有 chooseMedia / chooseImage / chooseVideo 之前必须先过这里。
 *
 *   const ok = await ensurePrivacyAuthorized()
 *   if (!ok) return
 *   Taro.chooseMedia({ ... })
 *
 * @returns true = 可以继续调用隐私接口；false = 用户未同意或环境不支持，调用方应直接 return
 */
export async function ensurePrivacyAuthorized (): Promise<boolean> {
  // H5 没有微信隐私授权机制，直接放行
  if (!isWeapp) return true

  // 1. 先问微信还需不需要授权
  try {
    const setting: any = await callApi('getPrivacySetting')
    if (!setting?.needAuthorization) return true
  } catch (e: any) {
    // 基础库过低（< 2.32.3）没有这个 API，也不会有隐私拦截，放行即可
    if (e?.code === 'API_NOT_SUPPORTED') return true
    // 其他异常不阻断真实业务：宁可让 chooseMedia 自己报错，也不要卡死入口
    return true
  }

  // 2. 用自己的话解释一次（之后交给微信官方弹窗，避免每次点都弹两遍）
  if (!explained()) {
    const modal = await Taro.showModal({
      title: '需要你的同意',
      content: '上传照片或视频会用到相册或相机。这些内容仅用于你的课题档案与专家审核，不会公开展示。请阅读《隐私政策》后继续。',
      confirmText: '阅读并同意',
      cancelText: '暂不使用'
    })
    if (!modal.confirm) return false
    markExplained()
  }

  // 3. 触发微信官方隐私弹窗
  try {
    await callApi('requirePrivacyAuthorize')
    return true
  } catch (e: any) {
    Taro.showModal({
      title: '未同意隐私政策',
      content: '没有你的同意，我们无法使用相册或相机，也就无法添加过程留痕。你可以稍后在「我的—隐私政策」中查看全文。',
      showCancel: false,
      confirmText: '知道了'
    })
    return false
  }
}

/** 供「我的」页展示：当前是否需要用户重新同意（仅用于提示条，不参与放行判断） */
export async function needsPrivacyAuthorization (): Promise<boolean> {
  if (!isWeapp) return false
  try {
    const setting: any = await callApi('getPrivacySetting')
    return !!setting?.needAuthorization
  } catch {
    return false
  }
}
