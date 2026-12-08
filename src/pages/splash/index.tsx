import { useCallback, useRef } from 'react'
import { View, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import './index.scss'

// @ts-ignore 工程内没有 *.jpg 的 TS 声明，Taro 构建期会处理静态资源
import cover from '../../assets/yanji-cover.jpg'

/**
 * 启动封面（2026-11-08 晚定稿：整页视觉稿）
 *
 * 画面由一张封面图整屏承载：繁星银河星轨 + 研迹字标 + 三步探索 + CTA。
 * 文案随图片走，不随界面语言切换；旧版「旋涡星系 + 字标 + 银河动效」
 * 已留档在 design-backup/splash-极简星系版-2026-11-08/。
 *
 * 点击任意位置 → switchTab 到首页（首页是 tabBar 页，navigateTo 会失败）。
 * switchTab 失败时解锁并提示，避免整屏再也点不动。
 */
export default function Splash() {
  const locked = useRef(false)

  const enter = useCallback(() => {
    if (locked.current) return
    locked.current = true

    Taro.switchTab({ url: '/pages/index/index' })
      .catch((err) => {
        locked.current = false
        console.error('[splash] switchTab failed', err)
        Taro.showToast({
          title: '进入失败，请重试',
          icon: 'none',
          duration: 2000
        })
      })
  }, [])

  return (
    <View className='splash' onClick={enter}>
      <Image className='sp-cover' src={cover} mode='aspectFill' />
    </View>
  )
}
