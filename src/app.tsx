import { Component } from 'react'
import Taro from '@tarojs/taro'
import './app.scss'

// ============================================================================
// 小程序根组件
//
// 两件事：
//   1. 兜住未处理的 Promise 异常，避免一次失败的网络请求把整个页面变成白屏。
//      捕获后只打日志，不做静默重试 —— 静默重试会掩盖真正的错误。
//   2. 解析启动参数里的「归属凭据」：代理专属小程序码的 scene / query 带
//      a=<代理编号>。家长扫码后，邀请码先落本地，首次微信登录时由服务端做
//      首触绑定；带 agent=1 的代理专属码则直接进入隐藏的代理账户页。
//
// 历史说明：原先同时存在 app.js 与 app.tsx 两个入口，构建时用哪个取决于
// 解析顺序，属于"看起来能用、改起来会踩"的定时炸弹。已合并为单入口。
// ============================================================================

declare const wx: any

class App extends Component {
  componentDidMount () {
    if (typeof wx !== 'undefined' && typeof wx.onUnhandledRejection === 'function') {
      wx.onUnhandledRejection((res: any) => {
        console.warn('[unhandled]', res?.reason)
      })
    }

    try {
      const opts: any = typeof Taro.getLaunchOptionsSync === 'function'
        ? Taro.getLaunchOptionsSync() : {}
      const query = opts.query || {}
      const sceneRaw = String(opts.scene || '')
      let decoded = sceneRaw
      try { decoded = decodeURIComponent(sceneRaw) } catch (_) { /* 非法编码时按原样解析 */ }
      let invite = String(query.a || query.invite || '').trim()
      if (!invite && decoded) {
        // 小程序码 scene 会被 URL 编码，形如 a%3DCD-8F3A 或 a=CD-8F3A&agent=1
        const m = decoded.match(/(?:^|&)a=([^&]+)/)
        if (m) invite = m[1]
      }
      if (invite) {
        Taro.setStorageSync('yj_invite_code', invite.toUpperCase())
      }
      // 只有代理专属码（显式 agent=1）才自动进隐藏页；普通家长的邀请码
      // 绝不能把人带进佣金界面。进入页面仍要输入编号 + 口令。
      const agentEntry = String(query.agent || '') === '1' || /agent=1/.test(decoded)
      if (agentEntry) {
        setTimeout(() => {
          Taro.navigateTo({ url: '/pages/agent-portal/index' }).catch(() => { /* 页面未就绪则忽略 */ })
        }, 1000)
      }
    } catch (e) {
      // H5 / 非小程序环境没有这些启动参数，忽略即可，不影响正常登录
      console.warn('[launch] 启动参数解析跳过', e)
    }
  }

  render () {
    return this.props.children
  }
}

export default App
