// ============================================================================
// tabBar 页统一返回条 · 导航闭环
//
// 微信原生导航栏对 tabBar 页面**不显示返回箭头**（平台限制，不是配置漏了）。
// 结果是「造物 / 成果 / 我的」三个 tab 只能靠底部 tab 切走，从首页点进来就
// 没有一个明确的「回去」动作 —— 用户 2026-11-10 截图反馈的就是这一处。
//
// 做法：在页面内容区顶部渲染一条与原生导航栏同色（#0b0f19）的返回条，
// 视觉上与导航栏连成一体，左上角是明确的 ← 箭头：
//   · 有上一页 → navigateBack
//   · 没有上一页（switchTab 会清空页面栈）→ 回首页 tab
//   · 右侧常驻「首页 ›」，任何情况下都有明确去向
// 二级页不需要它：微信原生返回箭头本来就存在。
// ============================================================================
import React from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'

const HOME = '/pages/index/index'

type Props = { label?: string; position?: string }

export default function BackBar({ label = '返回', position = '' }: Props) {
  const goHome = () => Taro.switchTab({ url: HOME })
  const goBack = () => {
    const stack = (Taro as any).getCurrentPages?.() || []
    if (stack.length > 1) {
      Promise.resolve(Taro.navigateBack({ delta: 1 })).catch(goHome)
    } else {
      goHome()
    }
  }
  return (
    <View className='wk-backbar'>
      <View className='wk-backbar-back' onClick={goBack}>
        <Text className='wk-backbar-arrow'>←</Text>
        <Text className='wk-backbar-label'>{label}</Text>
      </View>
      {!!position && <Text className='wk-backbar-pos'>{position}</Text>}
      <Text className='wk-backbar-home' onClick={goHome}>首页 ›</Text>
    </View>
  )
}
