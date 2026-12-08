import { useState } from 'react'
import { View, Text, ScrollView, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  PRIVACY_SECTIONS,
  TERMS_SECTIONS,
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
  POLICY_EFFECTIVE_DATE,
  OPERATOR,
  type LegalSection
} from '../../config/legal'
import { openWxPrivacyContract } from '../../utils/privacy'
import './index.scss'

type Tab = 'privacy' | 'terms'

/**
 * 隐私政策 / 用户协议
 *
 * 两个用途：
 *   1. 用户随时可查（「我的」页底部入口、隐私弹窗里也会引导到这里）；
 *   2. 微信审核要看——小程序必须有可访问的隐私政策页，
 *      且内容要与后台《用户隐私保护指引》逐条对得上。
 *
 * 正文不写在本文件里，统一在 src/config/legal.ts：
 * 改文案不动组件，版本号与正文同源，同意记录才能追溯「同意的是哪一版」。
 */
export default function Privacy () {
  // 支持 ?tab=terms 直接落到用户协议（「我的」页两个入口分开指向同一页的两个 tab，
  // 避免维护两份几乎相同的长文）
  const params = (Taro.getCurrentInstance() as any)?.router?.params || {}
  const [tab, setTab] = useState<Tab>(params.tab === 'terms' ? 'terms' : 'privacy')

  const sections: LegalSection[] = tab === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS
  const version = tab === 'privacy' ? PRIVACY_POLICY_VERSION : TERMS_VERSION

  const renderSection = (sec: LegalSection, i: number) => (
    <View className='sec' key={`${tab}-${i}`}>
      <Text className='sec-h'>{sec.heading}</Text>
      {!!sec.paragraphs?.length && sec.paragraphs.map((p, j) => (
        <Text className='sec-p' key={`p-${j}`}>{p}</Text>
      ))}
      {!!sec.bullets?.length && (
        <View className='bullets'>
          {sec.bullets.map((b, j) => (
            <View className='bullet-row' key={`b-${j}`}>
              <Text className='bullet-dot'>·</Text>
              <Text className='bullet-txt'>{b}</Text>
            </View>
          ))}
        </View>
      )}
      {!!sec.table && (
        <View className='tbl'>
          {sec.table.rows.map((row, r) => (
            <View className='tbl-card' key={`r-${r}`}>
              {row.map((cell, c) => (
                <View className='tbl-line' key={`c-${c}`}>
                  <Text className='tbl-k'>{sec.table!.head[c]}</Text>
                  <Text className='tbl-v'>{cell}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  )

  return (
    <View className='legal'>
      <View className='tabs'>
        <View
          className={`tab ${tab === 'privacy' ? 'on' : ''}`}
          onClick={() => setTab('privacy')}
        >
          <Text className='tab-txt'>隐私政策</Text>
        </View>
        <View
          className={`tab ${tab === 'terms' ? 'on' : ''}`}
          onClick={() => setTab('terms')}
        >
          <Text className='tab-txt'>用户协议</Text>
        </View>
      </View>

      <ScrollView scrollY className='body'>
        <View className='inner'>
          <View className='meta'>
            <Text className='meta-txt'>
              版本 {version} · 生效日期 {POLICY_EFFECTIVE_DATE}
            </Text>
            <Text className='meta-txt'>运营主体：{OPERATOR.name}</Text>
          </View>

          {tab === 'privacy' && (
            <View className='notice'>
              <Text className='notice-txt'>
                我们的主要用户是未成年人。涉及上传影像、付费、生成档案的操作，
                服务端会强制校验监护人是否已同意；影像默认私有，不会进入公开频道。
              </Text>
            </View>
          )}

          {sections.map(renderSection)}

          {tab === 'privacy' && (
            <View className='wx-block'>
              <Text className='wx-h'>微信官方《用户隐私保护指引》</Text>
              <Text className='wx-p'>
                除本页政策外，微信平台也保存了一份我们提交的隐私保护指引，两者的收集范围一致。
              </Text>
              <Button className='wx-btn' onClick={openWxPrivacyContract}>
                查看微信侧隐私保护指引
              </Button>
            </View>
          )}

          <View className='foot'>
            <Text className='foot-p'>
              如对本政策有疑问，可联系 {OPERATOR.contactEmail}。我们将在 15 个工作日内答复。
            </Text>
            <Button
              className='back-btn'
              onClick={() => {
                const pages = Taro.getCurrentPages()
                if (pages.length > 1) Taro.navigateBack()
                else Taro.switchTab({ url: '/pages/index/index' })
              }}
            >
              返回
            </Button>
          </View>
        </View>
      </ScrollView>
    </View>
  )
}
