import React, { useState, useEffect } from 'react'
import { View, Text, ScrollView, Input } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { getTopics } from '../../services/api'
import { useLang, localizeTopic } from '../../i18n'
import { topicsEn } from '../../i18n/topicsEn'
import { materialMap, buildBuyLinks } from '../../config/materialMap'
import './index.scss'

// ---------------------------------------------------------------------------
// 采购清单：总清单只做课题入口，点整张卡片进入「本课题完整清单」页。
// 2026-11-12 用户反馈：总清单卡片点不进去、看不到物料 —— 原来的「原地展开」
// 只对卡片头部生效，点击卡片其余区域毫无反应。改为真实页面跳转：
//   · 不带 topicId = 全部课题总清单，点整张卡片进入下一级；
//   · 带 topicId   = 该课题的完整物料清单，物料常驻展示，返回即回上一页。
// 路由参数每次渲染直接读，避免小程序某些时机拿不到 getCurrentInstance().router。
// ---------------------------------------------------------------------------

// 英文模式下剥离 qty/price 里的中文单位与中文括注
const stripZh = (s: string | undefined) => (s || '').replace(/[一-龥（）()、，]/g, '').trim()

export default function Procurement() {
  const { lang, t } = useLang()
  const [topics, setTopics] = useState<Array<any>>([])
  const [keyword, setKeyword] = useState('')

  const p1 = ((Taro as any).useRouter?.()?.params || {}) as Record<string, string>
  const p2 = ((Taro as any).getCurrentInstance?.()?.router?.params || {}) as Record<string, string>
  const focusId = p1.topicId || p2.topicId || ''
  const isFocus = !!focusId

  useEffect(() => {
    getTopics().then(setTopics).catch(() => setTopics([]))
  }, [])

  const allKits = topics
    .map(tp => {
      const localized = localizeTopic(tp, lang) || tp
      return {
        topic: localized,
        rawTitle: tp.title || '',
        items: (materialMap[tp.id] || []).map((it: any) => (
          lang === 'en'
            ? { ...it, tip: it.tipEn || it.tip, qty: stripZh(it.qty) || it.qty, price: stripZh(it.price) || it.price }
            : it
        ))
      }
    })
    .filter(k => k.items.length > 0)

  const kw = keyword.trim()
  const kits = allKits
    .filter(k => !isFocus || k.topic.id === focusId)
    .filter(k => {
      if (isFocus || !kw) return true
      const enTitle = (topicsEn[k.topic.id]?.title || '').toLowerCase()
      return k.topic.title.includes(kw) || k.rawTitle.includes(kw) ||
        enTitle.includes(kw.toLowerCase()) || k.items.some((i: any) => i.keyword.includes(kw))
    })

  const focusTitle = isFocus ? (allKits.find(k => k.topic.id === focusId)?.topic.title || t('procTitle')) : ''

  const openKit = (id: string) => Taro.navigateTo({
    url: `/pages/procurement/index?topicId=${encodeURIComponent(id)}`
  })
  const back = () => Taro.navigateBack({
    fail: () => Taro.switchTab({ url: '/pages/index/index' })
  })
  const showAll = () => Taro.navigateTo({ url: '/pages/procurement/index' })

  const copyBuy = (k: string, platform: 'taobao' | 'p1688') => {
    const link = buildBuyLinks(k)[platform]
    Taro.setClipboardData({
      data: link,
      success: () => Taro.showToast({ title: t(platform === 'taobao' ? 'procToastTaobao' : 'procToast1688'), icon: 'none', duration: 2500 })
    })
  }

  return (
    <View className='proc-container'>
      <View className='hud-topbar'>
        <View className='hud-left'>
          <Text className='hud-icon'>📦</Text>
          <Text className='hud-mod'>{isFocus ? 'KIT.LIST' : 'PROCURE.LIST'}</Text>
        </View>
      </View>

      <ScrollView scrollY className='proc-scroll'>
        <View className='content-wrapper'>
          <View className='proc-hero'>
            {isFocus ? (
              <>
                <Text className='proc-focus-back' onClick={back}>{t('procFocusBack')}</Text>
                <Text className='proc-title'>{focusTitle}</Text>
              </>
            ) : (
              <>
                <Text className='proc-title'>{t('procTitle')}</Text>
                <Input className='proc-search' placeholder={t('procPh')} value={keyword} onInput={(e) => setKeyword(e.detail.value)} />
              </>
            )}
          </View>

          {kits.length === 0 && (
            <View className='proc-empty'><Text className='proc-empty-txt'>{isFocus ? t('procFocusEmpty') : t('procEmpty')}</Text></View>
          )}

          {kits.map(({ topic, items }) => (
            <View key={topic.id}
              className={`kit-card ${isFocus ? 'kit-card-open' : ''}`}
              hoverClass={isFocus ? '' : 'kit-card-hover'}
              onClick={() => { if (!isFocus) openKit(String(topic.id)) }}>
              <View className='kit-head'>
                <View className='kit-head-info'>
                  <Text className='kit-title'>{topic.title}</Text>
                  <Text className='kit-meta'>{items.length}{t('procItemsUnit')}{topic.price}</Text>
                </View>
                {!isFocus && <Text className='kit-arrow'>➔</Text>}
              </View>

              {isFocus && items.map((it: any, i: number) => (
                <View key={i} className='mat-item'>
                  <View className='mat-row'>
                    <Text className='mat-name'>{it.keyword}</Text>
                    <Text className='mat-qty'>{it.qty || '×1'}</Text>
                  </View>
                  <View className='mat-row2'>
                    <Text className='mat-price'>{it.price || t('procPriceDefault')}</Text>
                    <View className='mat-buy'>
                      <Text className='buy-btn taobao' onClick={() => copyBuy(it.keyword, 'taobao')}>{t('procCopyTaobao')}</Text>
                      <Text className='buy-btn p1688' onClick={() => copyBuy(it.keyword, 'p1688')}>1688</Text>
                    </View>
                  </View>
                  <Text className='mat-link'>🔗 {buildBuyLinks(it.keyword).taobao}</Text>
                  {it.tip && <Text className='mat-tip'>💡 {it.tip}</Text>}
                </View>
              ))}
            </View>
          ))}

          {isFocus && (
            <View className='proc-all-link' onClick={showAll}>{t('procFocusAll')}</View>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
