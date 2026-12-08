import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, Input, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  getAgentToken, agentLogin, agentLogout, getAgentMe, getAgentOverview,
  getAgentCommissions, getAgentCustomers, getAgentLeads, createAgentLead
} from '../../services/api'
import { DEV_TOOLS_ENABLED } from '../../config/flags'
// 演示兜底：生产构建里 @demo-fallback 指向 empty.ts（全空），演示数据不进包
import {
  demoAgentMe, demoAgentOverview, demoAgentLedger, demoAgentCustomers, demoAgentLeads
} from '@demo-fallback'
import './index.scss'

// ============================================================================
// 代理专属账户（隐藏页面）
//
// 进入路径只有两条：代理专属小程序码的 scene（agent=1），或「我的」页版本号连点 5 次。
// 页面本身不判断「谁是代理」：所有数据都来自 requireAgent 校验过的接口，
// 普通学生 token 调这些接口一律 403 —— 前端隐藏只是体验，不是安全边界。
//
// 口径：支付即实时记账（待结算），满 T+3 自动结算；退款自动冲正。
//       佣金按「客户归属」算，不按省市；地区只作报备与仲裁标签。
//       只提学生/家长付款的 C 端采购单，导师服务单一律不计；比例按品类 + 阶梯逐笔解析。
// ============================================================================

const pad = (n: number) => String(n).padStart(2, '0')
const fmtTime = (ts?: number) => {
  if (!ts) return '—'
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fmtDate = (ts?: number) => (ts ? fmtTime(ts).slice(0, 10) : '—')
const yuan = (n: any) => `¥${Number(n || 0).toFixed(2)}`

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '待结算', cls: 'st-pending' },
  settled: { label: '已结算', cls: 'st-settled' },
  reversed: { label: '已冲正', cls: 'st-reversed' }
}

const ORDER_TYPE: Record<string, string> = {
  topic: '课题造物盒',
  expert_service: '导师服务（不计佣）',
  eval_pdf: '终评材料包',
  record_kit: '签字核验记录包'
}

const SOURCE: Record<string, string> = {
  invite: '邀请码首触',
  lead: '学校报备',
  reassign: '运营改判',
  admin: '后台指派'
}

export default function AgentPortal() {
  const [authed, setAuthed] = useState(false)
  const [checking, setChecking] = useState(true)
  const [code, setCode] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [me, setMe] = useState<any>({})
  const [overview, setOverview] = useState<any>({ summary: {}, recent: [] })
  const [ledger, setLedger] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [leads, setLeads] = useState<any[]>([])
  const [tab, setTab] = useState<'ledger' | 'customers' | 'leads'>('ledger')
  const [leadForm, setLeadForm] = useState<any>({ orgName: '', orgCode: '', city: '', contact: '', leadType: 'school' })

  const load = useCallback(async () => {
    try {
      const [m, o, c, cu, l] = await Promise.all([
        getAgentMe(),
        getAgentOverview(),
        getAgentCommissions().catch(() => ({ data: [] })),
        getAgentCustomers().catch(() => ({ data: [] })),
        getAgentLeads().catch(() => ({ data: [] }))
      ])
      setMe(m)
      setOverview(o)
      setLedger(c?.data || [])
      setCustomers(cu?.data || [])
      setLeads(l?.data || [])
      setAuthed(true)
    } catch (e: any) {
      if (e?.code === 401 || e?.code === 403) {
        setAuthed(false)
        agentLogout()
      } else {
        Taro.showToast({ title: e?.message || '加载失败', icon: 'none' })
      }
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    if (getAgentToken()) load()
    else setChecking(false)
  }, [load])

  const doLogin = async () => {
    if (!code.trim() || !pass.trim()) {
      Taro.showToast({ title: '请输入代理编号与访问口令', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await agentLogin(code.trim(), pass.trim())
      setPass('')
      await load()
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '登录失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  // 演示登录：没有后端 / 没有真实代理账号时，用演示数据把佣金后台整条链路看全。
  // 只在开发/演示构建里出现这个按钮；生产构建里 DEV_TOOLS_ENABLED=false，按钮不渲染、
  // fixtures 也是空的，普通用户依旧只能走「编号 + 口令」的真实登录。
  const demoLogin = () => {
    if (!DEV_TOOLS_ENABLED) return
    setMe(demoAgentMe || {})
    setOverview(demoAgentOverview || { summary: {}, recent: [] })
    setLedger(demoAgentLedger || [])
    setCustomers(demoAgentCustomers || [])
    setLeads(demoAgentLeads || [])
    setAuthed(true)
    Taro.showToast({ title: '已进入演示账户（数据为演示数据）', icon: 'none' })
  }

  const copy = (text: string, label: string) => {
    Taro.setClipboardData({ data: text })
      .then(() => Taro.showToast({ title: `${label}已复制`, icon: 'success' }))
      .catch(() => Taro.showToast({ title: '复制失败', icon: 'none' }))
  }

  const submitLead = async () => {
    if (!leadForm.orgName.trim()) {
      Taro.showToast({ title: '请填写学校/机构名称', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await createAgentLead(leadForm)
      Taro.showToast({ title: '报备已提交', icon: 'success' })
      setLeadForm({ orgName: '', orgCode: '', city: '', contact: '', leadType: leadForm.leadType })
      const l: any = await getAgentLeads()
      setLeads(l?.data || [])
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '提交失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  if (checking) {
    return <View className='ap-container'><Text className='ap-loading'>正在核验账户…</Text></View>
  }

  if (!authed) {
    return (
      <View className='ap-container'>
        <View className='ap-topbar'>
          <Text className='ap-logo'>◈</Text>
          <Text className='ap-mod'>ACCOUNT.CENTER</Text>
        </View>
        <ScrollView scrollY className='ap-scroll'>
          <View className='ap-login'>
            <Text className='ap-login-title'>专属账户登录</Text>
            <Text className='ap-login-sub'>此入口仅向合作代理开放。编号与访问口令由运营线下发放。</Text>
            <Text className='ap-label'>代理编号</Text>
            <Input className='ap-input' placeholder='例：CD-8F3A' value={code} onInput={(e: any) => setCode(e.detail.value)} />
            <Text className='ap-label'>访问口令</Text>
            <Input className='ap-input' password placeholder='请输入口令' value={pass} onInput={(e: any) => setPass(e.detail.value)} />
            <Button className={`ap-btn ${busy ? 'busy' : ''}`} onClick={doLogin}>{busy ? '核验中…' : '进入账户'}</Button>
            {DEV_TOOLS_ENABLED && (
              <Button className='ap-btn demo-btn' onClick={demoLogin}>演示登录（查看佣金后台界面）</Button>
            )}
            <Text className='ap-login-foot'>佣金相关页面不对学生与家长开放。</Text>
          </View>
        </ScrollView>
      </View>
    )
  }

  const s = overview.summary || {}
  const rule = me.rule || {}
  const agent = me.agent || {}

  return (
    <View className='ap-container'>
      <View className='ap-topbar'>
        <View className='ap-top-left'>
          <Text className='ap-logo'>◈</Text>
          <Text className='ap-mod'>ACCOUNT.CENTER</Text>
        </View>
        <Text className='ap-refresh' onClick={load}>刷新</Text>
      </View>

      <ScrollView scrollY className='ap-scroll'>
        <View className='ap-content'>
          <View className='ap-hero'>
            <Text className='ap-eyebrow'>合作账户 · {agent.type === 'region' ? '地区销售代理' : '大V代理'}</Text>
            <Text className='ap-hi'>{agent.name || '合作伙伴'}</Text>
            <Text className='ap-region'>报备范围：{agent.regionLabel || '未限定'}　·　课题盒 {((rule.categoryRates?.topic || 0.08) * 100).toFixed(0)}% 起 · 记录包 {((rule.categoryRates?.record_kit || 0.15) * 100).toFixed(0)}%　·　T+{agent.settlementDays || 3}</Text>
            <Text className='ap-note'>地区仅用于报备与线索仲裁，不作为计佣依据；客户归属以邀请码首触 / 学校报备为准。导师服务单不计代理佣金。</Text>
          </View>

          <View className='ap-stats'>
            <View className='ap-stat'>
              <Text className='ap-stat-l'>累计佣金</Text>
              <Text className='ap-stat-v'>{yuan(s.totalAmount)}</Text>
            </View>
            <View className='ap-stat'>
              <Text className='ap-stat-l'>待结算</Text>
              <Text className='ap-stat-v amber'>{yuan(s.pendingAmount)}</Text>
            </View>
            <View className='ap-stat'>
              <Text className='ap-stat-l'>已结算</Text>
              <Text className='ap-stat-v green'>{yuan(s.settledAmount)}</Text>
            </View>
          </View>

          <View className='ap-live'>
            <Text className='ap-live-dot'>●</Text>
            <Text className='ap-live-txt'>支付成功即时入账并显示「待结算」，满 T+{agent.settlementDays || 3} 自动转「已结算」；订单退款自动冲正。</Text>
          </View>

          <View className='ap-card'>
            <Text className='ap-card-t'>计佣规则</Text>
            <Text className='ap-hint'>只提学生和家长付款的课题盒与记录包；导师服务费不进计佣基数。</Text>
            <Text className='ap-hint'>课题盒 {((rule.categoryRates?.topic || 0.08) * 100).toFixed(0)}% / 记录包 {((rule.categoryRates?.record_kit || 0.15) * 100).toFixed(0)}%；累计成交 5 单 +2 点、15 单 +4 点，学校报备团购再 +2 点，最高 {((rule.maxRate || 0.2) * 100).toFixed(0)}%，单笔封顶 ¥{rule.maxPerOrder || 600}。</Text>
            <Text className='ap-hint'>低于 ¥{rule.minAmountByType?.topic || 1000} 的启蒙引流课题不参与计佣；报备审核通过记过程奖：学校 ¥{rule.leadBonus?.school?.onApprove ?? 50} / 区县教育局 ¥{rule.leadBonus?.district?.onApprove ?? 300}，首单再记 ¥{rule.leadBonus?.school?.onFirstOrder ?? 100} / ¥{rule.leadBonus?.district?.onFirstOrder ?? 800}（只记账，暂不发放）。待发过程奖：{yuan(overview.bonusPending)}</Text>
          </View>

          <View className='ap-card'>
            <Text className='ap-card-t'>我的专属邀请码</Text>
            <View className='ap-code-row'>
              <Text className='ap-code'>{agent.code}</Text>
              <Text className='ap-copy' onClick={() => copy(String(agent.code || ''), '邀请码')}>复制</Text>
            </View>
            <Text className='ap-hint'>小程序码 scene：{me.scene}</Text>
            <View className='ap-code-row'>
              <Text className='ap-scene'>{me.scene}</Text>
              <Text className='ap-copy' onClick={() => copy(String(me.scene || ''), 'scene')}>复制</Text>
            </View>
            <Text className='ap-hint'>家长扫这个码进小程序，首次登录即绑定归属（有效期 {rule.attributionDays || 180} 天）；一个客户只认第一个码。</Text>
          </View>

          <View className='ap-tabs'>
            {([['ledger', '佣金明细'], ['customers', '我的客户'], ['leads', '学校报备']] as const).map(([k, label]) => (
              <Text key={k} className={`ap-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k as any)}>{label}</Text>
            ))}
          </View>

          {tab === 'ledger' && (
            <View className='ap-list'>
              {ledger.length === 0 && <Text className='ap-empty'>还没有佣金记录。客户完成支付后，这里会实时出现账目。</Text>}
              {ledger.map((r: any) => {
                const st = STATUS[r.status] || STATUS.pending
                return (
                  <View key={r.id} className='ap-item'>
                    <View className='ap-item-head'>
                      <Text className='ap-item-title'>订单 #{r.order_id} · {ORDER_TYPE[r.order_type] || r.order_type}</Text>
                      <Text className={`ap-status ${st.cls}`}>{st.label}</Text>
                    </View>
                    <View className='ap-item-line'>
                      <Text className='ap-item-k'>{yuan(r.gross)} × {(Number(r.rate) * 100).toFixed(0)}%　归属：{SOURCE[r.attribution_source] || r.attribution_source || '—'}</Text>
                      <Text className={`ap-amount ${r.amount < 0 ? 'neg' : ''}`}>{r.amount < 0 ? '-' : '+'}{yuan(Math.abs(r.amount))}</Text>
                    </View>
                    <Text className='ap-item-foot'>{fmtTime(r.created_at)}　·　{r.status === 'pending' ? `预计 ${fmtTime(r.available_at)} 结算` : (r.settled_at ? `结算于 ${fmtDate(r.settled_at)}` : '—')}</Text>
                    {!!r.rule_note && <Text className='ap-item-rule'>{r.rule_note}</Text>}
                  </View>
                )
              })}
            </View>
          )}

          {tab === 'customers' && (
            <View className='ap-list'>
              <Text className='ap-privacy'>仅显示归属与成交概览，不提供学生姓名、学校、联系方式与影像。</Text>
              {customers.length === 0 && <Text className='ap-empty'>还没有绑定客户。把专属码发给家长即可。</Text>}
              {customers.map((c: any) => (
                <View key={c.userId} className='ap-item'>
                  <View className='ap-item-head'>
                    <Text className='ap-item-title'>{c.nickname} · 客户 #{c.userId}</Text>
                    <Text className={`ap-status ${c.expired ? 'st-reversed' : 'st-settled'}`}>{c.expired ? '归属已到期' : '归属有效'}</Text>
                  </View>
                  <Text className='ap-item-foot'>来源：{SOURCE[c.source] || c.source}　·　绑定 {fmtDate(c.boundAt)}　·　至 {fmtDate(c.expiresAt)}</Text>
                  <View className='ap-item-line'>
                    <Text className='ap-item-k'>成交 {c.orderCount} 单</Text>
                    <Text className='ap-amount'>累计 {yuan(c.commissionTotal)}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          {tab === 'leads' && (
            <View className='ap-list'>
              <Text className='ap-privacy'>做学校前先报备，运营审核通过后进入 {rule.leadProtectionDays || 90} 天保护期；保护期内该校团购单归你。能接洽到区县教育局 / 多校集团的，选「区县级」，过程奖加倍。</Text>
              <View className='ap-form'>
                <View className='ap-type-row'>
                  {([['school', '单所学校/机构'], ['district', '区县教育局/集团']] as const).map(([k, label]) => (
                    <Text key={k} className={`ap-type ${leadForm.leadType === k ? 'on' : ''}`} onClick={() => setLeadForm({ ...leadForm, leadType: k as string })}>
                      {label}{k === 'district' ? '（G 端·奖加倍）' : ''}
                    </Text>
                  ))}
                </View>
                <Input className='ap-input' placeholder={leadForm.leadType === 'district' ? '教育局 / 教育集团名称 *' : '学校 / 机构名称 *'} value={leadForm.orgName} onInput={(e: any) => setLeadForm({ ...leadForm, orgName: e.detail.value })} />
                <Input className='ap-input' placeholder='学校标识码 / 统一社会信用代码（建议填）' value={leadForm.orgCode} onInput={(e: any) => setLeadForm({ ...leadForm, orgCode: e.detail.value })} />
                <Input className='ap-input' placeholder='城市（如 成都）' value={leadForm.city} onInput={(e: any) => setLeadForm({ ...leadForm, city: e.detail.value })} />
                <Input className='ap-input' placeholder='联系人备注（不填学生个人信息）' value={leadForm.contact} onInput={(e: any) => setLeadForm({ ...leadForm, contact: e.detail.value })} />
                <Button className={`ap-btn ${busy ? 'busy' : ''}`} onClick={submitLead}>提交报备</Button>
              </View>
              {leads.length === 0 && <Text className='ap-empty'>还没有报备记录。</Text>}
              {leads.map((l: any) => (
                <View key={l.id} className='ap-item'>
                  <View className='ap-item-head'>
                    <Text className='ap-item-title'>{l.org_name}{l.lead_type === 'district' ? '（区县级）' : ''}</Text>
                    <Text className={`ap-status ${l.status === 'approved' ? 'st-settled' : (l.status === 'rejected' ? 'st-reversed' : 'st-pending')}`}>
                      {l.status === 'approved' ? '保护期内' : (l.status === 'rejected' ? '未通过' : '待审核')}
                    </Text>
                  </View>
                  <Text className='ap-item-foot'>{l.city || '—'}　·　组织码 {l.org_code || '未填'}　·　报备 {fmtDate(l.created_at)}</Text>
                  {!!l.protected_until && <Text className='ap-item-foot'>保护期至 {fmtDate(l.protected_until)}</Text>}
                </View>
              ))}
            </View>
          )}

          <Text className='ap-foot'>账目仅供对账查询，提现需完成实名与税务流程；只做一级佣金，不设下线抽成。</Text>
          <Button className='ap-logout' onClick={() => { agentLogout(); setAuthed(false); setMe({}); setLedger([]); }}>退出账户</Button>
        </View>
      </ScrollView>
    </View>
  )
}
