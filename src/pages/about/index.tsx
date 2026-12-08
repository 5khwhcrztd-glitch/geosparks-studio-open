import React from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import './index.scss'

// ============================================================================
// 关于研迹：公司简介 + 理念介绍 + 我们的主张
//
// 入口：首页 Hero 欢迎模块（点击整块进入）。
// 静态页：无接口依赖，任何构建都可用（审核/用户/投资人都能看）。
// ============================================================================

const CLAIMS = [
  {
    icon: '🔬',
    title: '真实高于完美',
    text: '我们记录每一次调试、卡壳和突破，而不是只展示成功。做过什么、怎么做到的，比结果好不好看更重要。'
  },
  {
    icon: '🔗',
    title: '数据高于自述',
    text: '每一次实验留痕、每一份专家背书都在哈希存证链上，事后无法篡改。成长靠数据说话，不靠自我描述。'
  },
  {
    icon: '✍️',
    title: '验证高于承诺',
    text: '权威科学家与博士为过程与成果签下名字，让学生的成长可以被第三方采信——被验证过的真实，才是硬通货。'
  },
  {
    icon: '🌱',
    title: '长期高于速成',
    text: '从课题到人才，从人才到未来。孵化不是荣誉的终点，而是资源的入口：奖学金、导师、真实项目与基金支持。'
  }
]

export default function About() {
  return (
    <View className='about-page'>
      <View className='about-topbar'>
        <Text className='about-logo'>⚛️</Text>
        <Text className='about-mod'>ABOUT.GEOSPARKS</Text>
      </View>

      <ScrollView scrollY className='about-scroll'>
        <View className='about-content'>
          <View className='about-hero'>
            <Text className='about-brand'>GeoSparks 研迹</Text>
            <Text className='about-tagline'>把学生做过的事，变成能被查的记录</Text>
          </View>

          <View className='about-card'>
            <Text className='about-card-title'>公司简介</Text>
            <Text className='about-card-text'>
              研迹（GeoSparks Studio）是面向全球青少年的机构级硬核科创与智造实验室。我们围绕「真实课题 — 过程留痕 — 专家背书 — 成果转化 — 技术孵化」构建完整的科创验证体系：学生在这里完成真实的科研课题，每一次实验都被记录与存证，成果由权威专家验证背书，优秀者进入技术孵化院获得长期培养。
            </Text>
          </View>

          <View className='about-card'>
            <Text className='about-card-title'>理念介绍</Text>
            <Text className='about-card-text'>
              我们致敬第一性原理，拒绝纸上谈兵：用一手实验数据、开源代码与专家节点认证，为升学综合评价与真实成果转化赋能。我们相信，每一个小小的科学好奇都值得被认真对待——而只有被记录、被验证的成长，才能被世界看见。
            </Text>
          </View>

          <View className='about-card'>
            <Text className='about-card-title'>我们的主张</Text>
            {CLAIMS.map((c, i) => (
              <View className='about-claim' key={i}>
                <Text className='about-claim-icon'>{c.icon}</Text>
                <View className='about-claim-body'>
                  <Text className='about-claim-title'>{c.title}</Text>
                  <Text className='about-claim-text'>{c.text}</Text>
                </View>
              </View>
            ))}
          </View>

          <View className='about-foot'>
            <Text className='about-foot-txt'>GeoSparks Studio (研迹) · 机构级硬核科创实验室</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  )
}
