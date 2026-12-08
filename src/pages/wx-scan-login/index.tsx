// ============================================================================
// 微信扫码登录 · 独立界面
//
// 「我的」→ 身份卡 → 登录弹窗 → 微信一键登录 → 本页 → 二维码 → 手机确认
// → 轮询到会话令牌 → 我的账户。任何一步都不再出现「点了没反应直接返回」。
// 页面只渲染名称、身份、状态与操作，不写说明性文案。
// ============================================================================
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { createQrLogin, pollQrLogin, cancelQrLogin, setToken } from '../../services/api'
import { markAccountAfterLogin } from '../../utils/navigation'
import '../../styles/work-common.scss'
import './index.scss'

type Phase = 'loading' | 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error'

const ROLE_LABEL: Record<string, string> = {
  student: '学生 / 家长', expert: '科学家 / 海归博士', admin: '企业'
}
const STATE_TEXT: Record<Phase, string> = {
  loading: '正在生成二维码',
  waiting: '等待扫码',
  scanned: '已扫码，等待确认',
  confirmed: '已登录',
  expired: '二维码已失效',
  error: '暂时无法连接'
}

function clock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function WxScanLogin() {
  // 路由参数在小程序不同时机可能只挂在其中一处，两处都读一遍（与采购清单同口径）
  const p1 = ((Taro as any).useRouter?.()?.params || {}) as Record<string, string>
  const p2 = ((Taro as any).getCurrentInstance?.()?.router?.params || {}) as Record<string, string>
  const asked = String(p1.role || p2.role || '')
  const role = ['student', 'expert', 'admin'].includes(asked) ? asked : 'student'

  const [sid, setSid] = useState('')
  const [qr, setQr] = useState('')
  const [phase, setPhase] = useState<Phase>('loading')
  const [left, setLeft] = useState(300)
  const timer = useRef<any>(null)
  const done = useRef(false)
  const inFlight = useRef(false)

  const stop = () => {
    if (timer.current) { clearInterval(timer.current); timer.current = null }
  }

  const start = useCallback(async () => {
    stop()
    done.current = false
    setPhase('loading')
    setQr('')
    try {
      const s = await createQrLogin(role)
      setSid(s.sid)
      setQr(`${s.qrImage}.png?t=${Date.now()}`)
      setLeft(Number(s.expiresIn) || 300)
      setPhase('waiting')
      timer.current = setInterval(async () => {
        if (done.current) { stop(); return }
        if (inFlight.current) return // 上一轮没回来就别叠加请求
        inFlight.current = true
        try {
          const r = await pollQrLogin(s.sid)
          if (typeof r.expiresIn === 'number') setLeft(r.expiresIn)
          if (r.status === 'scanned') {
            setPhase('scanned')
          } else if (r.status === 'expired' || r.status === 'cancelled') {
            done.current = true; stop(); setPhase('expired')
          } else if (r.status === 'confirmed') {
            done.current = true; stop()
            if (r.token) setToken(r.token)
            markAccountAfterLogin()
            setPhase('confirmed')
            if (r.user?.role && r.user.role !== role) {
              Taro.showModal({
                title: '账号身份',
                content: `该账号是「${ROLE_LABEL[r.user.role] || '学生 / 家长'}」，已进入对应账户。`,
                showCancel: false
              })
            }
          }
        } catch { /* 单次轮询失败不打断等待，下一轮继续 */ }
        finally { inFlight.current = false }
      }, 1500)
    } catch {
      setPhase('error')
    }
  }, [role])

  useEffect(() => {
    start()
    return () => { done.current = true; stop() }
  }, [start])

  const goBack = async () => {
    done.current = true; stop()
    if (sid) { try { await cancelQrLogin(sid) } catch { /* 忽略 */ } }
    Taro.navigateBack({ fail: () => Taro.switchTab({ url: '/pages/profile/index' }) })
  }

  const preview = () => {
    if (qr) Taro.previewImage({ urls: [qr], current: qr })
  }

  const showQr = !!qr && phase !== 'error' && phase !== 'expired' && phase !== 'confirmed'

  return (
    <View className='wk-page qr-page'>
      <View className='qr-top'>
        <Text className='qr-back' onClick={goBack}>← 返回</Text>
      </View>

      <View className='qr-head'>
        <View className='qr-rule' />
        <Text className='qr-title'>微信扫码登录</Text>
        <Text className='qr-role'>{ROLE_LABEL[role]}</Text>
      </View>

      <View className='qr-panel'>
        <View className='qr-frame'>
          {showQr
            ? <Image className='qr-image' src={qr} mode='aspectFit' onClick={preview} />
            : <View className='qr-blank'>
                <Text className='qr-blank-mark'>{phase === 'confirmed' ? '✓' : '◇'}</Text>
              </View>}
          <View className='qr-corner qr-corner-tl' />
          <View className='qr-corner qr-corner-tr' />
          <View className='qr-corner qr-corner-bl' />
          <View className='qr-corner qr-corner-br' />
        </View>
        <Text className={`qr-state qr-state-${phase}`}>{STATE_TEXT[phase]}</Text>
        {(phase === 'waiting' || phase === 'scanned') && (
          <Text className='qr-clock'>{clock(left)}</Text>
        )}
      </View>

      {phase === 'confirmed' && (
        <View className='qr-primary' onClick={() => Taro.switchTab({ url: '/pages/profile/index' })}>进入我的账户</View>
      )}
      {(phase === 'expired' || phase === 'error') && (
        <View className='qr-primary' onClick={start}>刷新二维码</View>
      )}
      {phase !== 'confirmed' && <View className='qr-cancel' onClick={goBack}>返回</View>}
    </View>
  )
}
