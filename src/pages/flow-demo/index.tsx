import React, { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  devLogin, enrollTopic, addProcessLog, submitFinal, validateVideo,
  createOrder, payOrder, getExpertDirectory, createExpertServiceOrder,
  getPendingReviews, reviewDossier, getMyCommissions, settleDueCommissions,
  getMarketWorks
} from '../../services/api'
import './index.scss'

// ---------------------------------------------------------------------------
// 全流程演示舱：用真实后端接口把"一个课题从选题到成果转化"完整跑一遍。
// 演示环境身份切换走 dev-login（生产环境该接口 404，全链路换成微信登录）。
// ---------------------------------------------------------------------------

const TASK_ID = 'TOPIC-010' // 绿豆水培实验（占位价）：便宜、零硬件门槛，适合演示
const TOPIC_PRICE = 0.01   // 占位价

type StepDef = {
  key: string
  actor: string
  title: string
  desc: string
  run: (ctx: any) => Promise<string>
}

const DEMO_STEPS: StepDef[] = [
  {
    key: 'student', actor: '👤 学生', title: '学生登录', desc: '演示环境快捷登录（上线后为微信一键登录）',
    run: async () => { const u: any = await devLogin('演示学员', 'student'); return `学生身份就绪（ID ${u.user.id}）` }
  },
  {
    key: 'enroll', actor: '👤 学生', title: '锁定课题', desc: `选题落库：${TASK_ID} 绿豆水培与声波刺激实验（课题价 ¥${TOPIC_PRICE}）`,
    run: async () => { await enrollTopic(TASK_ID); return '选题成功，已进入学习看板' }
  },
  {
    key: 'logs', actor: '👤 学生', title: '过程留痕 ×4', desc: '四个实验阶段各交一次"照片+视频+笔记"（服务端校验 URL 与视频时长）',
    run: async () => {
      const notes = ['浸泡绿豆并分组', '搭建水培装置并接入声波源', '每日测量株高并记录数据', '数据汇总与结论整理']
      for (let i = 1; i <= 4; i++) {
        await addProcessLog({
          taskId: TASK_ID,
          stepId: `STEP-0${i}`,
          photoUrl: `https://picsum.photos/seed/yjdemo${i}/640/480`,
          videoUrl: 'https://www.w3schools.com/html/mov_bbb.mp4',
          videoDuration: 45,
          note: `[演示] ${notes[i - 1]}`
        })
      }
      return '4 个阶段留痕全部入库（真实校验通过）'
    }
  },
  {
    key: 'submit', actor: '👤 学生', title: '最终提交', desc: '服务端校验留痕完整性（4/4）后创建结题档案',
    run: async () => { await submitFinal(TASK_ID); return '结题档案已创建（DRAFT）' }
  },
  {
    key: 'ai', actor: '🤖 AI', title: 'AI 视频预审', desc: '硬件闭环与过程真实性初审，通过即进入专家抽检池',
    run: async () => { await validateVideo(TASK_ID, true); return 'AI 预审通过（AI_PASSED）' }
  },
  {
    key: 'payTopic', actor: '👨‍👩‍👧 家长', title: '家长支付课题费', desc: `下单并支付 ¥${TOPIC_PRICE}（模拟支付，上线为微信支付）`,
    run: async (ctx) => {
      const o: any = await createOrder(TASK_ID as any, { name: '演示家长', phone: '13800000000', address: '演示市演示区 demo 路 1 号' })
      await payOrder(o.orderId)
      ctx.topicOrderId = o.orderId
      return `课题订单 #${o.orderId} 支付成功 ¥${TOPIC_PRICE}`
    }
  },
  {
    key: 'buySvc', actor: '👨‍👩‍👧 家长', title: '购买科学家评价背书', desc: '下单评价背书并支付（占位价） → 服务端按 8%~20% 抽成，导师实得 80%~92%（T+3 到账）；导师服务单不计代理佣金',
    run: async (ctx) => {
      const dir: any = await getExpertDirectory()
      const expert = (dir?.data || dir || [])[0]
      const o: any = await createExpertServiceOrder('scientist', TASK_ID, expert?.id || undefined)
      const p: any = await payOrder(o.orderId)
      return `背书订单 #${o.orderId} 支付成功（占位价）；分佣账目 #${p.commissionId || '已生成'}：专家所得按抽成规则计算（T+3）`
    }
  },
  {
    key: 'review', actor: '👨‍🔬 专家', title: '专家背书签章', desc: '专家在待审池看到该档案，撰写背书评语 → 数字签名 + 课题单分佣自动落账',
    run: async (ctx) => {
      await devLogin('演示专家', 'expert', 'scientist')
      const pool: any = await getPendingReviews()
      const list = pool?.data || pool || []
      const mine = list.filter((d: any) => d.task_id === TASK_ID).pop()
      if (!mine) throw new Error('待审池中未找到演示档案')
      const r: any = await reviewDossier(mine.id, '[演示] 实验数据完整、留痕真实、方法规范，同意权威背书。')
      ctx.dossierId = mine.id
      return `档案 #${mine.id} 背书完成（EXPERT_VERIFIED）${r.commissionId ? `；课题单分佣 ¥${(TOPIC_PRICE * 0.7).toFixed(2)} 已落账` : ''}`
    }
  },
  {
    key: 'ledger', actor: '👨‍🔬 专家', title: '查专家分佣台账', desc: '专家本人的 T+3 分佣账目：待到账 / 已到账一目了然',
    run: async () => {
      const c: any = await getMyCommissions()
      const s = c?.summary || {}
      return `专家台账：待到账 ${s.pendingCount ?? 0} 笔 / ¥${s.pendingAmount ?? 0}（T+3 自动到账）`
    }
  },
  {
    key: 'settle', actor: '🛠 平台', title: '平台结算检查', desc: '管理员触发到期结算：T+3 未到的账目如实显示"暂不可结"',
    run: async () => {
      await devLogin('演示管理员', 'admin')
      const r: any = await settleDueCommissions()
      return r.message || `本轮结算 ${r.settled} 笔（未到 T+3 属正常）`
    }
  },
  {
    key: 'market', actor: '🌍 闭环', title: '成果自动上架认证橱窗', desc: '背书通过的档案自动进入"成果转化"市集，企业可直接洽谈',
    run: async (ctx) => {
      const w: any = await getMarketWorks()
      const list = w?.data || w || []
      const hit = list.find((x: any) => x.taskId === TASK_ID)
      if (!hit) throw new Error('认证橱窗中未找到演示成果')
      return `成果《${hit.title}》已上架（档案 #${hit.id}，签章 ${hit.sig || '—'}）🎉 全流程闭环完成`
    }
  },
  {
    key: 'restore', actor: '👤 学生', title: '恢复学生身份', desc: '演示结束，切回学生视角，可继续正常使用',
    run: async () => { await devLogin('演示学员', 'student'); return '已恢复学生身份' }
  }
]

export default function FlowDemo() {
  const [status, setStatus] = useState<Record<string, 'idle' | 'running' | 'done' | 'fail'>>({})
  const [results, setResults] = useState<Record<string, string>>({})
  const [runningAll, setRunningAll] = useState(false)

  const setStep = (key: string, s: any, msg?: string) => {
    setStatus(prev => ({ ...prev, [key]: s }))
    if (msg !== undefined) setResults(prev => ({ ...prev, [key]: msg }))
  }

  const runStep = async (step: StepDef, ctx: any) => {
    setStep(step.key, 'running', '')
    try {
      const msg = await step.run(ctx)
      setStep(step.key, 'done', msg)
      return true
    } catch (e: any) {
      setStep(step.key, 'fail', e?.message || '执行失败')
      return false
    }
  }

  const runAll = async () => {
    if (runningAll) return
    setRunningAll(true)
    setStatus({}); setResults({})
    const ctx: any = {}
    for (const step of DEMO_STEPS) {
      const ok = await runStep(step, ctx)
      if (!ok) { Taro.showToast({ title: `在「${step.title}」中断`, icon: 'none' }); break }
    }
    setRunningAll(false)
  }

  const reset = () => { setStatus({}); setResults({}) }

  const iconOf = (s: any) => s === 'done' ? '✅' : s === 'running' ? '⏳' : s === 'fail' ? '❌' : '⚪️'

  return (
    <View className='flow-container'>
      <View className='hud-topbar'>
        <View className='hud-left'>
          <Text className='hud-icon'>🧪</Text>
          <Text className='hud-mod'>E2E.FLOW.DEMO</Text>
        </View>
        <Text className='flow-note'>真实接口 · 模拟支付</Text>
      </View>

      <ScrollView scrollY className='flow-scroll'>
        <View className='content-wrapper'>
          <View className='flow-hero'>
            <Text className='flow-title'>全流程演示舱</Text>
            <Text className='flow-sub'>一键跑通：选题 → 留痕 → 提交 → AI预审 → 家长付费 → 专家背书 → 自动分佣(T+3) → 成果上架转化</Text>
            <View className='flow-actions'>
              <Text className={`flow-btn primary ${runningAll ? 'busy' : ''}`} onClick={runAll}>{runningAll ? '全流程执行中…' : '▶ 一键跑通全流程'}</Text>
              <Text className='flow-btn' onClick={reset}>重置</Text>
            </View>
          </View>

          {DEMO_STEPS.map((step, i) => {
            const s = status[step.key] || 'idle'
            return (
              <View key={step.key} className={`flow-step ${s}`}>
                <View className='step-head'>
                  <Text className='step-no'>{String(i + 1).padStart(2, '0')}</Text>
                  <Text className='step-icon'>{iconOf(s)}</Text>
                  <View className='step-tt'>
                    <Text className='step-title'>{step.title}</Text>
                    <Text className='step-actor'>{step.actor}</Text>
                  </View>
                  <Text className={`step-run ${s === 'running' ? 'busy' : ''}`} onClick={() => { if (s !== 'running' && !runningAll) runStep(step, {}) }}>执行</Text>
                </View>
                <Text className='step-desc'>{step.desc}</Text>
                {results[step.key] ? <Text className={`step-result ${s === 'fail' ? 'err' : ''}`}>{results[step.key]}</Text> : null}
              </View>
            )
          })}

        </View>
      </ScrollView>
    </View>
  )
}
