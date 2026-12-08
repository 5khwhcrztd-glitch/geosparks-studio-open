import React, { useState, useEffect } from 'react'
import { View, Text, ScrollView, Input, Textarea, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { getIncubatorMy, ensureStudentLogin } from '../../services/api'
import { DEV_TOOLS_ENABLED } from '../../config/flags'
import { useLang } from '../../i18n'
import './index.scss'

// ============================================================================
// 技术孵化院（2026-11-09 用户改定）
//
// 页面结构：什么是孵化 → 孵化规则 → 我的入选状态 → 入选权益 → 申请孵化
//
// 申请闭环（入口逻辑到闭环）：
//   入口（申请按钮）→ 申请表单（称呼/联系方式/项目简介）→ 提交落本地存储
//   → 状态「审核中」→ 审核通过 → 状态「已通过」，展示导师与奖学金安排。
//   审核状态持久化在本地（yj_incub_apply），重进页面不丢。
//   当前为前端闭环演示：接入后端后把 submitApplication 换成真实接口即可，
//   状态机（pending / approved）与服务端保持一致。
// ============================================================================

const APPLY_KEY = 'yj_incub_apply'

type ApplyRecord = {
  name: string
  contact: string
  intro: string
  status: 'pending' | 'approved'
  appliedAt: number
  approvedAt?: number
}

export default function Incubator() {
  const { t } = useLang()
  const [me, setMe] = useState<any>(null)
  // 申请记录：null = 未申请；pending = 审核中；approved = 已通过
  const [apply, setApply] = useState<ApplyRecord | null>(null)
  const [form, setForm] = useState({ name: '', contact: '', intro: '' })
  const [showForm, setShowForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    ensureStudentLogin()
      .then(() => getIncubatorMy())
      .then((r: any) => setMe(r?.data || { member: false }))
      .catch(() => setMe({ member: false }))
    // 本地申请记录只在演示构建里读取。
    // 生产构建必须忽略它：设备上若残留演示期的 approved 记录，读出来就会
    // 让前端凭本地数据宣布「审核已通过」，既可被篡改也不符合 R2（权威状态只认服务端）。
    if (DEV_TOOLS_ENABLED) {
      try {
        const raw = Taro.getStorageSync(APPLY_KEY)
        if (raw && raw.status) setApply(raw)
      } catch { /* 本地存储不可用时当作未申请 */ }
    }
  }, [])

  const benefits = [t('incubB1'), t('incubB2'), t('incubB3'), t('incubB4')]
  const rules = [t('incubR1'), t('incubR2'), t('incubR3'), t('incubR4'), t('incubR5')]

  // 提交申请：只在演示构建里走本地闭环。
  // 生产构建不采集联系方式与作品原文、不落本地明文、更不自行宣布审核结果
  // （宪法 R2/R3：权威状态只能由服务端返回，前端本地 state 与 Storage 一律不算数）。
  // 后端目前只有 GET incubator/my，没有提交/审核接口，所以生产下如实告知未开放。
  const submitApplication = () => {
    if (!DEV_TOOLS_ENABLED) {
      Taro.showToast({ title: '申请通道暂未开放，请留意公告', icon: 'none' })
      return
    }
    if (submitting) return
    const name = form.name.trim()
    const contact = form.contact.trim()
    const intro = form.intro.trim()
    if (!name) { Taro.showToast({ title: '请填写申请人称呼', icon: 'none' }); return }
    if (!contact) { Taro.showToast({ title: '请填写联系方式', icon: 'none' }); return }
    if (!intro || intro.length > 50) { Taro.showToast({ title: '请填写 50 字以内的项目简介', icon: 'none' }); return }
    setSubmitting(true)
    const record: ApplyRecord = { name, contact, intro, status: 'pending', appliedAt: Date.now() }
    // 演示数据只写进演示包运行时的本地存储；生产包不会执行到这里。
    try { Taro.setStorageSync(APPLY_KEY, record) } catch { /* 忽略存储失败 */ }
    setApply(record)
    setShowForm(false)
    setSubmitting(false)
    Taro.showToast({ title: t('incubApplyOk'), icon: 'none' })
    // 只停留在「审核中」。审核结果必须由运营在后台操作并经接口同步，
    // 严禁用 setTimeout 或本地 Storage 把状态改成 approved —— 那是可被
    // 任意篡改的「已入选/已通过」，属于 R2 明令禁止的前端自判权威。
  }

  return (
    <ScrollView className='inc-wrap' scrollY>
      <View className='inc-hero'>
        <Text className='inc-name'>{t('incubName')}</Text>
        <Text className='inc-slogan'>{t('incubSlogan')}</Text>
        <Text className='inc-intro'>{t('incubIntro')}</Text>
      </View>

      <View className='inc-card'>
        <Text className='inc-card-title'>{t('incubWhatTitle')}</Text>
        <Text className='inc-what-text'>{t('incubWhatText')}</Text>
      </View>

      <View className='inc-card'>
        <Text className='inc-card-title'>{t('incubRulesTitle')}</Text>
        {rules.map((r, i) => (
          <View className='inc-benefit' key={i}>
            <Text className='inc-benefit-icon'>{`0${i + 1}`}</Text>
            <Text className='inc-benefit-text'>{r}</Text>
          </View>
        ))}
      </View>

      <View className='inc-card'>
        <Text className='inc-card-title'>{t('incubStatusTitle')}</Text>
        {me?.member ? (
          <View>
            <Text className='inc-status-ok'>★ {t('incubMember')}</Text>
            {me.since ? (
              <Text className='inc-status-no'>{'\n'}{me.since.slice(0, 10)} · {me.taskId}</Text>
            ) : null}
            {me.note ? <Text className='inc-status-no'>{'\n'}{me.note}</Text> : null}
            <Text className='inc-chain'>🔗 {t('incubChain')}</Text>
          </View>
        ) : (
          <Text className='inc-status-no'>{t('incubNotMember')}</Text>
        )}
      </View>

      <View className='inc-card'>
        <Text className='inc-card-title'>{t('incubBenefitsTitle')}</Text>
        {benefits.map((b, i) => (
          <View className='inc-benefit' key={i}>
            <Text className='inc-benefit-icon'>◆</Text>
            <Text className='inc-benefit-text'>{b}</Text>
          </View>
        ))}
      </View>

      {/* 申请孵化：生产下如实告知未开放（不采集 PII、不伪造审核结果）；演示构建保留本地闭环 */}
      <View className='inc-card inc-apply'>
        <Text className='inc-card-title'>{t('incubApplyTitle')}</Text>
        <Text className='inc-what-text'>{t('incubApplyRequire')}</Text>

        {!DEV_TOOLS_ENABLED && (
          <View className='inc-apply-status st-pending'>
            <Text className='inc-apply-status-t'>申请通道暂未开放</Text>
            <Text className='inc-apply-status-d'>孵化申请须由运营后台审核并同步结果，开放时间请留意公告。</Text>
          </View>
        )}

        {DEV_TOOLS_ENABLED && !apply && !showForm && (
          <Button className='inc-apply-btn' onClick={() => setShowForm(true)}>
            {t('incubApplyTitle')} ➔
          </Button>
        )}

        {DEV_TOOLS_ENABLED && apply && apply.status === 'pending' && (
          <View className='inc-apply-status st-pending'>
            <Text className='inc-apply-status-t'>⏳ {t('incubApplyPending')}</Text>
            <Text className='inc-apply-status-d'>{apply.intro}</Text>
          </View>
        )}

        {DEV_TOOLS_ENABLED && apply && apply.status === 'approved' && (
          <View className='inc-apply-status st-approved'>
            <Text className='inc-apply-status-t'>✅ {t('incubApplyApproved')}</Text>
            <Text className='inc-apply-status-d'>{apply.intro}</Text>
          </View>
        )}

        {DEV_TOOLS_ENABLED && showForm && (
          <View className='inc-apply-form'>
            <Input className='inc-apply-input' placeholder={t('incubApplyName')} value={form.name} onInput={(e: any) => setForm({ ...form, name: e.detail.value })} />
            <Input className='inc-apply-input' placeholder={t('incubApplyContact')} value={form.contact} onInput={(e: any) => setForm({ ...form, contact: e.detail.value })} />
            <Textarea className='inc-apply-textarea' maxlength={50} placeholder={t('incubApplyIntro')} value={form.intro} onInput={(e: any) => setForm({ ...form, intro: e.detail.value })} />
            <Button className={`inc-apply-btn ${submitting ? 'busy' : ''}`} onClick={submitApplication}>
              {submitting ? '…' : t('incubApplyBtn')}
            </Button>
          </View>
        )}

        {DEV_TOOLS_ENABLED && apply && apply.status === 'approved' && !showForm && (
          <Text className='inc-apply-again' onClick={() => { setForm({ name: '', contact: '', intro: '' }); setShowForm(true) }}>
            {t('incubApplyAgain')}
          </Text>
        )}
      </View>
    </ScrollView>
  )
}
