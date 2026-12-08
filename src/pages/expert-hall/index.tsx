import React, { useState, useEffect } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { getExpertDirectory, createExpertServiceOrder, payOrder, ensureStudentLogin } from '../../services/api'
import { useLang, fill, fill2 } from '../../i18n'
import './index.scss'

export default function ExpertHall() {
  const { lang, t } = useLang()
  const [experts, setExperts] = useState<Array<any>>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    getExpertDirectory().then(setExperts).catch(() => setExperts([]))
  }, [])

  const typeMeta = (expertType: string) => (
    expertType === 'scientist'
      ? { name: t('exScientistName'), icon: '👨‍🔬', desc: t('exScientistDesc'), accent: 'accent-amber' }
      : { name: t('exPhdName'), icon: '🎓', desc: t('exPhdDesc'), accent: 'accent-cyan' }
  )

  const book = async (expert: any, svc: any) => {
    const busyKey = `${expert.id}-${svc.key}`
    if (busyId === busyKey) return
    setBusyId(busyKey)
    try {
      await ensureStudentLogin()
      const order: any = await createExpertServiceOrder(svc.key, undefined, expert.id || undefined)
      const pay: any = await payOrder(order.orderId)
      // 权威状态只认服务端：没有明确 paid 就绝不弹「已支付」。
      // 原来这里不检查返回值，微信支付被取消 / 回调未到也会显示成功，
      // 属于宪法 R2 禁止的「前端自判权威」，且会误导家长重复下单。
      if (pay?.status !== 'paid') {
        Taro.showModal({
          title: pay?.status === 'cancel' ? '已取消支付' : '支付未确认',
          content: pay?.message || '支付状态尚未由服务端确认，请在「我的订单」查看结果，请勿重复下单。',
          showCancel: false
        })
        return
      }
      Taro.showModal({
        title: t('bookOkTitle'),
        content: fill2(t('bookOkBody'), order.amount, svc.label),
        showCancel: false
      })
    } catch (e: any) {
      // 交付版架构 v2：不再有「后端不通就本地模拟下单成功」的分支。
      // 权威状态只认服务端，失败就是失败 —— 前端绝不伪造支付成功回执。
      Taro.showToast({ title: e?.message || t('bookFail'), icon: 'none' })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <View className='exphall-container'>
      <View className='hud-topbar'>
        <View className='hud-left'>
          <Text className='hud-icon'>🧭</Text>
          <Text className='hud-mod'>SCIENTIST.CHANNEL</Text>
        </View>
        <Text className='hall-note'>{t('exNote')}</Text>
      </View>

      <ScrollView scrollY className='hall-scroll'>
        <View className='content-wrapper'>
          <View className='hall-hero'>
            <Text className='hall-title'>{t('exTitle')}</Text>
            <Text className='hall-sub'>{t('exSub')}</Text>
          </View>

          {experts.length === 0 && (
            <View className='hall-empty'><Text className='hall-empty-txt'>{t('exEmpty')}</Text></View>
          )}

          {experts.map((ex: any) => {
            const meta = typeMeta(ex.expertType)
            return (
              <View key={`${ex.id}-${ex.expertType}`} className={`expert-card ${meta.accent}`}>
                <View className='expert-head'>
                  <Text className='expert-avatar'>{meta.icon}</Text>
                  <View className='expert-id'>
                    <Text className='expert-name'>{ex.nickname || t('pendingExpert')}</Text>
                    <Text className='expert-type'>{meta.name}</Text>
                  </View>
                </View>
                <Text className='expert-desc'>{meta.desc}</Text>
                {(ex.services || []).map((svc: any) => (
                  <View key={svc.key} className='svc-row'>
                    <View className='svc-info'>
                      <Text className='svc-label'>{svc.label}</Text>
                      <Text className='svc-price'>¥{svc.price}</Text>
                    </View>
                    <Text
                      className={`svc-btn ${busyId === `${ex.id}-${svc.key}` ? 'busy' : ''}`}
                      onClick={() => book(ex, svc)}
                    >{busyId === `${ex.id}-${svc.key}` ? t('exBooking') : t('exBookBtn')}</Text>
                  </View>
                ))}
              </View>
            )
          })}

          <View className='hall-footnote'>
            <Text className='footnote-txt'>{t('exFootnote')}</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  )
}
