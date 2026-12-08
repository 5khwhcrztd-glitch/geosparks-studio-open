import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, Textarea } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useLang } from '../../i18n'
import { getPendingReviews, reviewDossier, getMyCommissions } from '../../services/api'
import { endorseWork, getMentorRequests, mentorReply } from '../../services/work'
import './index.scss'

// ============================================================================
// 专家工作台（仅 role = expert 可通过服务端校验）
//
// 这是整条链路里最容易被忽略的一环：学生把档案推到 AI_PASSED 之后，
// 如果没有人能"背书"，档案就永远停在半路，综评材料也出不来。
// 之前只有开发期的 flow-demo 能触发背书，等于生产环境没有出口。
//
// 安全边界：本页所有数据都来自 requireRole('expert') 的接口，
// 前端不做任何权限判断（前端判断只是体验，不是安全）。
// ============================================================================

const COPY = {
  zh: {
    eyebrow: '专家通道',
    title: '待背书的档案',
    sub: '',
    empty: '暂时没有待背书的档案',
    emptyD: '',
    questions: '学生提问',
    noQuestions: '暂时没有问题',
    replyTitle: '回复',
    replyPh: '写下你的建议',
    replySubmit: '发出回复',
    replyOk: '已回复',
    needReply: '先写一句回复',
    noteTitle: '背书意见',
    notePh: '例：实验设计完整，变量控制合理，对异常数据的解释符合物理直觉。建议补充对照组。',
    submit: '签章背书',
    submitting: '提交中…',
    needNote: '请填写背书意见（至少 10 个字）',
    ok: '背书完成',
    fail: '提交失败',
    ledger: '我的分佣台账',
    pending: '待到账',
    settled: '已到账',
    rule: '平台从学生付费中抽成 8%~20%（按订单来源与履约档位自动定档），签字人实得 80%~92%，T+3 到账。',
    noLedger: '还没有分佣记录',
    forbidden: '当前账号没有专家权限。请联系运营为你的账号开通专家身份。',
    back: '返回',
    close: '关闭'
  },
  en: {
    eyebrow: 'Expert desk',
    title: 'Archives awaiting endorsement',
    sub: '',
    empty: 'Nothing to review',
    emptyD: '',
    questions: 'Student questions',
    noQuestions: 'No questions yet',
    replyTitle: 'Reply',
    replyPh: 'Write your advice',
    replySubmit: 'Send reply',
    replyOk: 'Replied',
    needReply: 'Write a reply first',
    noteTitle: 'Endorsement note',
    notePh: 'e.g. Sound design, controlled variables, and the explanation of outliers is physically plausible. Add a control group next time.',
    submit: 'Sign & endorse',
    submitting: 'Submitting…',
    needNote: 'Please write at least 10 characters',
    ok: 'Endorsed',
    fail: 'Failed to submit',
    ledger: 'My commission ledger',
    pending: 'Pending',
    settled: 'Settled',
    rule: 'Platform fee 8%-20% by order source and track record; expert keeps 80%-92%, settled T+3.',
    noLedger: 'No commission records yet',
    forbidden: 'This account has no expert role. Ask the operator to enable it.',
    back: 'Back',
    close: 'Close'
  }
}

const fmtDate = (ts?: number) => (ts ? new Date(ts).toISOString().slice(0, 10) : '—')

export default function ExpertWorkbench() {
  const { lang } = useLang()
  const c = COPY[lang] || COPY.zh

  const [pending, setPending] = useState<any[]>([])
  const [commissions, setCommissions] = useState<any[]>([])
  const [summary, setSummary] = useState<any>({})
  const [forbidden, setForbidden] = useState(false)
  const [active, setActive] = useState<any>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [questions, setQuestions] = useState<any[]>([])
  const [replyTo, setReplyTo] = useState<any>(null)
  const [replyText, setReplyText] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [p, cm, qs] = await Promise.all([
        getPendingReviews(),
        getMyCommissions().catch(() => ({ data: [], summary: {} })),
        getMentorRequests().catch(() => [])
      ])
      setPending((p as any)?.data || [])
      setCommissions((cm as any)?.data || [])
      setSummary((cm as any)?.summary || {})
      setQuestions(Array.isArray(qs) ? qs : [])
      setForbidden(false)
    } catch (e: any) {
      if (e?.code === 403) setForbidden(true)
      else Taro.showToast({ title: e?.message || c.fail, icon: 'none' })
    } finally {
      setLoading(false)
    }
  }, [c.fail])

  useEffect(() => { load() }, [load])

  const submit = async () => {
    if (!active || busy) return
    if (note.trim().length < 10) {
      Taro.showToast({ title: c.needNote, icon: 'none' })
      return
    }
    setBusy(true)
    try {
      // 优先走统一 Work 签字台（服务端硬拦「评分/推荐/升学」等价值判断措辞）；
      // 老档案没有 work_id 时仍可走旧接口，由 syncFromLegacy 汇入同一条事件流。
      if (active.work_id) await endorseWork(active.work_id, note.trim())
      else await reviewDossier(active.id, note.trim())
      Taro.showToast({ title: c.ok, icon: 'success' })
      setActive(null)
      setNote('')
      await load()
    } catch (e: any) {
      Taro.showToast({ title: e?.message || c.fail, icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  // 做题过程中的求助回复：回复原文同样进入学生的过程记录流
  const sendReply = async () => {
    if (!replyTo || busy) return
    if (!replyText.trim()) {
      Taro.showToast({ title: c.needReply, icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await mentorReply({ workId: replyTo.work_id, recordId: replyTo.id, content: replyText.trim() })
      Taro.showToast({ title: c.replyOk, icon: 'success' })
      setReplyTo(null)
      setReplyText('')
      await load()
    } catch (e: any) {
      Taro.showToast({ title: e?.message || c.fail, icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  if (forbidden) {
    return (
      <View className='yj-page p-page'>
        <View className='p-head'>
          <Text className='yj-eyebrow'>{c.eyebrow}</Text>
          <Text className='p-title'>{c.title}</Text>
          <Text className='p-sub'>{c.forbidden}</Text>
        </View>
      </View>
    )
  }

  return (
    <View className='yj-page p-page'>
      <ScrollView scrollY className='ew-scroll'>
        <View className='p-head'>
          <Text className='yj-eyebrow'>{c.eyebrow}</Text>
          <Text className='p-title'>{c.title}</Text>
          {!!c.sub && <Text className='p-sub'>{c.sub}</Text>}
        </View>

        {pending.length === 0 ? (
          <View className='empty'>
            <Text className='empty-t'>{loading ? '…' : c.empty}</Text>
            {!loading && !!c.emptyD ? <Text className='empty-d'>{c.emptyD}</Text> : null}
          </View>
        ) : (
          <View className='p-section'>
            <View className='list'>
              {pending.map((d, i) => (
                <View key={d.id} className='list-row' onClick={() => { setActive(d); setNote('') }}>
                  <View className='list-main'>
                    <Text className='list-t'>{d.task_id}</Text>
                    <Text className='list-d'>#{d.id} · {fmtDate(d.created_at)}</Text>
                  </View>
                  <Text className='pill pill--wait'>{c.pending}</Text>
                  <Text className='ew-arrow'>›</Text>
                  {i < pending.length - 1 ? <View className='list-line' /> : null}
                </View>
              ))}
            </View>
          </View>
        )}

        <View className='p-section'>
          <Text className='p-label'>{c.questions}</Text>
          {questions.length === 0 ? (
            <Text className='notice'>{c.noQuestions}</Text>
          ) : (
            <View className='list'>
              {questions.map((q, i) => (
                <View key={q.id} className='list-row' onClick={() => { setReplyTo(q); setReplyText('') }}>
                  <View className='list-main'>
                    <Text className='list-t'>{q.title}</Text>
                    <Text className='list-d'>{q.content}</Text>
                  </View>
                  <Text className='ew-arrow'>›</Text>
                  {i < questions.length - 1 ? <View className='list-line' /> : null}
                </View>
              ))}
            </View>
          )}
        </View>

        <View className='p-section'>
          <Text className='p-label'>{c.ledger}</Text>
          <View className='ew-ledger'>
            <View className='ew-ledger-cell'>
              <Text className='ew-ledger-num'>¥{summary.pendingAmount ?? 0}</Text>
              <Text className='ew-ledger-cap'>{c.pending}</Text>
            </View>
            <View className='ew-ledger-cell'>
              <Text className='ew-ledger-num'>¥{summary.settledAmount ?? 0}</Text>
              <Text className='ew-ledger-cap'>{c.settled}</Text>
            </View>
          </View>

          {commissions.length > 0 ? (
            <View className='list ew-list'>
              {commissions.map((r, i) => (
                <View key={r.id} className='list-row'>
                  <View className='list-main'>
                    <Text className='list-t'>¥{r.amount}</Text>
                    <Text className='list-d'>
                      #{r.order_id} · {Math.round((r.rate || 0) * 100)}% · {fmtDate(r.available_at)}
                    </Text>
                  </View>
                  <Text className={`pill ${r.status === 'settled' ? 'pill--ok' : 'pill--wait'}`}>
                    {r.status === 'settled' ? c.settled : c.pending}
                  </Text>
                  {i < commissions.length - 1 ? <View className='list-line' /> : null}
                </View>
              ))}
            </View>
          ) : (
            <Text className='notice'>{c.noLedger}</Text>
          )}
          <Text className='ew-rule'>{c.rule}</Text>
        </View>

        <View className='ew-foot' />
      </ScrollView>

      {active ? (
        <View className='sheet-mask' onClick={() => setActive(null)}>
          <View className='sheet' onClick={(e) => e.stopPropagation()}>
            <View className='sheet-head'>
              <Text className='sheet-title'>{c.noteTitle}</Text>
              <Text className='sheet-close' onClick={() => setActive(null)}>✕</Text>
            </View>
            <View className='sheet-body'>
              <Text className='ew-target'>{active.task_id} · #{active.id}</Text>
              <Textarea
                className='ew-textarea'
                value={note}
                maxlength={1000}
                placeholder={c.notePh}
                onInput={(e) => setNote(e.detail.value)}
              />
            </View>
            <View className={`yj-btn sheet-btn ${busy ? 'is-disabled' : ''}`} onClick={submit}>
              {busy ? c.submitting : c.submit}
            </View>
          </View>
        </View>
      ) : null}

      {replyTo ? (
        <View className='sheet-mask' onClick={() => setReplyTo(null)}>
          <View className='sheet' onClick={(e) => e.stopPropagation()}>
            <View className='sheet-head'>
              <Text className='sheet-title'>{c.replyTitle}</Text>
              <Text className='sheet-close' onClick={() => setReplyTo(null)}>✕</Text>
            </View>
            <View className='sheet-body'>
              <Text className='ew-target'>{replyTo.title}</Text>
              <Text className='ew-target'>{replyTo.content}</Text>
              <Textarea
                className='ew-textarea'
                value={replyText}
                maxlength={2000}
                placeholder={c.replyPh}
                onInput={(e) => setReplyText(e.detail.value)}
              />
            </View>
            <View className={`yj-btn sheet-btn ${busy ? 'is-disabled' : ''}`} onClick={sendReply}>
              {busy ? c.submitting : c.replySubmit}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}
