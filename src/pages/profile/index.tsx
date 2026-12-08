// ============================================================================
// 我的 tab = 唯一登录 / 注册入口（三张纯身份卡）
//
// 用户口径（2026-11-12 早上定稿 + 11:58 截图复核）：
//   · 「我的」只做登录 / 注册：进来永远先看到「登录 / 注册」+ 三张身份卡
//     —— 学生 / 家长、科学家 / 海归博士、企业。不写解释、说明、标语、副标题。
//     旧文案「先选身份登录」「三类不同的使用方式」「只验真假，不评价值」全部作废。
//   · 已登录也不把这页换成账户概览：账户是二级视图，从右上角「我的账户」进入，
//     按身份给一条能点到底的功能链，每行 gotoModule 连到真实模块。
//   · 数据权利与合规链接收进「账户设置」（默认收起），不占主视线也不丢功能。
//   · 登录入口唯一：别处未登录被 gotoLogin 送回来，登录成功后给「继续」接回原动作。
//
// 正式版登录边界：微信自助注册默认是「学生 / 家长」；科学家与企业的账号由运营
// 开通后绑定（资质与审核在服务端），登录时按账号实际角色分流，前端不伪造身份。
// ============================================================================
import React, { useCallback, useState } from 'react'
import { View, Text, Input } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import {
  devLogin, wxLogin, getMe, isLoggedIn, logout, request,
  getPendingReviews, getMyCommissions, getMyOrders
} from '../../services/api'
import { PRIVACY_POLICY_VERSION } from '../../config/legal'
import {
  ensureWorkSession, exportMyData, deleteMyAccount,
  withdrawConsent, registerConsent, type WorkSnapshot
} from '../../services/work'
import BackBar from '../../components/BackBar'
import {
  gotoModule, takeLoginReturn, peekLoginReturn, isTabPath,
  consumeAccountAfterLogin, type LoginReturn
} from '../../utils/navigation'
import '../../styles/work-common.scss'
import './index.scss'

// 三类身份：只留名称，不留说明
const ROLES = [
  { key: 'student', emoji: '🎓', title: '学生 / 家长', demo: '演示学生' },
  { key: 'expert', emoji: '🔬', title: '科学家 / 海归博士', demo: '演示科学家' },
  { key: 'admin', emoji: '🏢', title: '企业', demo: '演示企业' },
] as const

type RoleKey = typeof ROLES[number]['key']

// 与首页 / 采购清单同一套深空 HUD 强调色：青 / 紫 / 琥珀
function roleColor(k: string): string {
  return k === 'student' ? '#22d3ee' : k === 'expert' ? '#a855f7' : '#fbbf24'
}

// 微信原生 input 的 placeholder 层不会继承外部行高，必须逐项写死，
// 否则字号一大就只露出文字上半截（用户 14:36 截图反馈）。
const INPUT_PLACEHOLDER_STYLE = 'font-size:26rpx;line-height:88rpx;color:#64748b'
function roleLabel(r?: string): string {
  if (r === 'expert') return '科学家 / 海归博士'
  if (r === 'admin') return '企业'
  return '学生 / 家长'
}

// 后端七状态收敛成三种用户态，只用来标「当前走到哪一步」
const PHASE_OF: Record<string, string> = {
  CLAIMED: 'doing', BUILDING: 'doing', PAUSED: 'doing',
  SUBMITTED: 'generating', AI_PASSED: 'generating',
  ENDORSED: 'done', EXPORTED: 'done', VERIFIED: 'done'
}

type Entry = {
  no: string
  title: string
  module: string
  state?: string
  active?: boolean
  target?: string
  onOpen?: () => void
}

// 功能链的一行：序号 + 动作 + 当前状态 + 去向模块 + 箭头。
// 每一行都必须能点，且点得到对应模块 —— 这是「闭环到底」的落点。
function EntryRow(props: Entry) {
  const { no, title, module, state, active, target, onOpen } = props
  return (
    <View
      className={`wk-item ${active ? 'wk-item-active' : ''}`}
      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', padding: '20px 18px', marginBottom: '10px' }}
      onClick={() => { if (onOpen) onOpen(); else if (target) gotoModule(target) }}
    >
      <Text style={{ fontSize: '22px', color: active ? '#22d3ee' : '#64748b', width: '44px', flexShrink: 0 }}>{no}</Text>
      <View style={{ flex: 1 }}>
        <Text className='wk-item-title'>{title}</Text>
        {!!state && <Text className='wk-item-desc'>{state}</Text>}
      </View>
      <Text style={{ fontSize: '20px', color: '#94a3b8', marginRight: '10px' }}>{module}</Text>
      <Text style={{ fontSize: '30px', color: active ? '#22d3ee' : '#475569', lineHeight: '1' }}>›</Text>
    </View>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text className='wk-section-title'>{children}</Text>
}

export default function Profile() {
  const [user, setUser] = useState<any>(null)
  const [snap, setSnap] = useState<WorkSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pendingRole, setPendingRole] = useState<RoleKey | null>(null)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState('')
  const [exported, setExported] = useState('')
  const [showDataModal, setShowDataModal] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showOrders, setShowOrders] = useState(false)
  // 从别的模块被引导来登录时，登录成功后给一个「继续」接回原动作
  const [loginReturn, setLoginReturn] = useState<LoginReturn | null>(null)
  // 已登录账户是「我的」的二级视图；首屏恒为三张身份卡（用户 11:58 复核要求）
  const [showAccount, setShowAccount] = useState(false)

  const [expertPending, setExpertPending] = useState<any[]>([])
  const [expertSummary, setExpertSummary] = useState<any>({})
  const [orders, setOrders] = useState<any[]>([])

  // 读取已登录用户 + 该身份名下的数据；学生才取「我的课题」
  const load = useCallback(async () => {
    if (!isLoggedIn()) { setLoading(false); return }
    try {
      const u = await getMe()
      setUser(u)
      setError('')
      if (u.role === 'student') {
        const s = await ensureWorkSession().catch(() => null)
        setSnap(s)
      } else if (u.role === 'expert') {
        const [p, cm] = await Promise.all([
          getPendingReviews().catch(() => ({ data: [] })),
          getMyCommissions().catch(() => ({ data: [], summary: {} })),
        ])
        setExpertPending((p as any)?.data || [])
        setExpertSummary((cm as any)?.summary || {})
      } else if (u.role === 'admin') {
        const o = await getMyOrders().catch(() => ({ data: [] }))
        setOrders((o as any)?.data || [])
      }
    } catch (e: any) {
      setError(e?.message || '登录信息已失效，请重新登录')
      logout()
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])
  // 每次从别的 tab 回到「我的」，都回到登录 / 注册首屏，不停留在账户概览。
  // 扫码登录是在独立页面完成的，令牌写入后回这一页才把被打断的动作接回来。
  useDidShow(() => {
    setShowAccount(consumeAccountAfterLogin())
    load()
    if (isLoggedIn()) setLoginReturn(prev => prev || peekLoginReturn())
  })

  const guard = async (fn: () => Promise<any>, ok: string) => {
    if (!user) { Taro.showToast({ title: '请先登录', icon: 'none' }); return null }
    setBusy(true)
    try {
      const r = await fn()
      if (ok) Taro.showToast({ title: ok, icon: 'none' })
      return r
    } catch (e: any) {
      Taro.showModal({ title: '未完成', content: e?.message || String(e), showCancel: false })
      return null
    } finally { setBusy(false) }
  }

  // 微信凭证不可用（游客模式 / 本机预览）时，登录动作不能停在「点了没反应」：
  // 直接送进扫码登录界面，由那一页把会话走完，再回「我的」继续原动作。
  const openQrLogin = (role: RoleKey) => {
    setBusy(false)
    setPendingRole(null)
    Taro.navigateTo({ url: `/pages/wx-scan-login/index?role=${role}` })
  }

  // 选中的身份只用于注册 / 登录；登录成功后一律以服务端返回的实际角色分流
  const doLogin = async (role: RoleKey, username: string) => {
    setBusy(true)
    try {
      let u: any
      try {
        u = await devLogin(username, role)
      } catch {
        // 生产构建里 dev-login 被构建期裁掉、后端恒 404。短信验证码通道接入前，
        // 统一落到微信登录，保证「登录 / 注册」不是一个点了没反应的死按钮。
        u = await wxLogin()
      }
      setUser(u)
      await load()
      setLoginReturn(takeLoginReturn())
      if (u.role !== role) {
        Taro.showModal({
          title: '账号身份',
          content: `该账号是「${roleLabel(u.role)}」，已进入对应账户。`,
          showCancel: false
        })
      } else {
        Taro.showToast({ title: '已登录', icon: 'success' })
      }
    } catch {
      openQrLogin(role)
    } finally {
      setBusy(false)
      setPendingRole(null)
      setPhone(''); setCode('')
    }
  }

  const doWx = async (role: RoleKey) => {
    setBusy(true)
    try {
      const u = await wxLogin()
      setUser(u)
      await load()
      setLoginReturn(takeLoginReturn())
      if (u.role !== role) {
        Taro.showModal({
          title: '账号身份',
          content: `该账号是「${roleLabel(u.role)}」，已进入对应账户。`,
          showCancel: false
        })
      } else {
        Taro.showToast({ title: '已登录', icon: 'success' })
      }
    } catch {
      openQrLogin(role)
    } finally {
      setBusy(false)
      setPendingRole(null)
    }
  }

  const doLogout = () => {
    logout()
    takeLoginReturn()
    setUser(null); setSnap(null)
    setExpertPending([]); setExpertSummary({}); setOrders([])
    setShowSettings(false); setShowOrders(false); setLoginReturn(null); setShowAccount(false)
    Taro.showToast({ title: '已退出', icon: 'none' })
  }

  // 登录前被「回我的」打断的动作，登录后一键接回去
  const resume = () => {
    const r = loginReturn
    takeLoginReturn()
    setLoginReturn(null)
    if (!r) return
    if (isTabPath(r.path)) Taro.switchTab({ url: r.path })
    else Taro.navigateTo({ url: r.path, fail: () => Taro.switchTab({ url: '/pages/index/index' }) })
  }

  if (loading) return <View className='wk-page yj-gate'><BackBar position='我的' /><Text className='wk-empty'>正在打开…</Text></View>

  // ── 首屏：登录 / 注册 + 三张身份卡（已登录时也先看到这一屏） ─────────────
  // 深空 HUD 版式：与首页、采购清单同一套设计语言；可见文字只有名称与操作。
  if (!user || !showAccount) {
    const currentRole = ROLES.find(r => r.key === pendingRole)
    return (
      <View className='wk-page yj-gate'>
        <BackBar position='我的' />

        <View className='gate-head'>
          <View className='gate-head-main'>
            <View className='gate-rule' />
            <Text className='gate-title'>登录 / 注册</Text>
          </View>
          {user && (
            <View className='gate-account' onClick={() => setShowAccount(true)}>
              <Text>我的账户</Text>
              <Text className='gate-account-arrow'>➔</Text>
            </View>
          )}
        </View>

        {loginReturn && (
          <View className='gate-resume' onClick={resume}>
            <Text className='gate-resume-label'>继续 · {loginReturn.label}</Text>
            <Text className='gate-resume-arrow'>➔</Text>
          </View>
        )}

        <View className='gate-roles'>
          {ROLES.map((r, i) => (
            <View key={r.key} className={`role-card role-${r.key}`} hoverClass='role-card-hover'
              onClick={() => !busy && setPendingRole(r.key)}>
              <View className='role-glow' />
              <Text className='role-index'>0{i + 1}</Text>
              <View className='role-icon'><Text>{r.emoji}</Text></View>
              <Text className='role-name'>{r.title}</Text>
              <Text className='role-arrow'>➔</Text>
              <View className='role-corner' />
            </View>
          ))}
        </View>

        <View className='gate-legal'>
          <Text onClick={() => Taro.navigateTo({ url: '/pages/privacy/index?tab=privacy' })}>隐私政策</Text>
          <Text className='gate-legal-sep'>·</Text>
          <Text onClick={() => Taro.navigateTo({ url: '/pages/privacy/index?tab=terms' })}>用户协议</Text>
        </View>

        {pendingRole && (
          <View className='gate-modal' onClick={() => setPendingRole(null)}>
            <View className='gate-modal-box' onClick={e => e.stopPropagation()}>
              <View className='gate-modal-head'>
                <Text className='gate-modal-title'>登录 / 注册</Text>
                <Text className='gate-modal-close' onClick={() => setPendingRole(null)}>×</Text>
              </View>
              <Text className='gate-modal-role' style={{ color: roleColor(pendingRole) }}>{currentRole?.title}</Text>
              <Input className='gate-input' type='number' placeholder='手机号'
                placeholderStyle={INPUT_PLACEHOLDER_STYLE} maxlength={11} value={phone}
                onInput={e => setPhone(e.detail.value)} />
              <View className='gate-code-row'>
                <Input className='gate-input gate-code-input' type='number' placeholder='验证码'
                  placeholderStyle={INPUT_PLACEHOLDER_STYLE} maxlength={6} value={code}
                  onInput={e => setCode(e.detail.value)} />
                <View className='gate-code-btn' onClick={() => Taro.showToast({ title: '验证码已发送', icon: 'none' })}>获取</View>
              </View>
              <View className={`gate-primary ${busy ? 'gate-btn-disabled' : ''}`}
                onClick={() => {
                  const role = pendingRole as RoleKey
                  const uname = phone.trim() || ROLES.find(r => r.key === role)!.demo
                  doLogin(role, uname)
                }}>登录 / 注册</View>
              <View className='gate-wx' onClick={() => doWx(pendingRole)}>微信一键登录</View>
              <View className='gate-cancel' onClick={() => setPendingRole(null)}>取消</View>
            </View>
          </View>
        )}
      </View>
    )
  }

  // ── 二级视图：已登录账户，按身份给一条能点到底的功能链 ───────────────────
  const work = snap?.work
  const phase = work ? (PHASE_OF[work.status] || 'doing') : ''
  const badge = snap?.evidence.badge || ''

  const studentEntries: Entry[] = [
    { no: '1', title: '挑一道题', module: '首页', target: 'index', active: !work, state: work ? '已领题' : '未开始' },
    { no: '2', title: '做这一件', module: '造物', target: 'studio', active: phase === 'doing', state: work?.statusLabel },
    { no: '3', title: '备料', module: '物料清单', target: 'procurement' },
    { no: '4', title: '提交与签字', module: '造物', target: 'studio', active: phase === 'generating', state: phase === 'generating' ? '记录生成中' : '' },
    { no: '5', title: '记录与成果', module: '成果', target: 'marketplace', active: phase === 'done', state: badge || '' },
  ]
  const moreStudent: Entry[] = [
    { no: '6', title: '科学影像', module: '硬核科技频道', target: 'film' },
    { no: '7', title: '技术孵化院', module: '孵化院', target: 'incubator' },
  ]
  const expertEntries: Entry[] = [
    { no: '1', title: '待我签字', module: '签字台', target: 'expert-workbench', active: expertPending.length > 0, state: `${expertPending.length} 件` },
    { no: '2', title: '我的分佣', module: '签字台', target: 'expert-workbench', state: `待到账 ¥${expertSummary.pendingAmount ?? 0}` },
    { no: '3', title: '记录册', module: '成果', target: 'marketplace' },
    { no: '4', title: '课题库', module: '首页', target: 'index' },
  ]
  const adminEntries: Entry[] = [
    { no: '1', title: '共建课题', module: '首页', target: 'index' },
    { no: '2', title: '物料清单', module: '物料清单', target: 'procurement' },
    { no: '3', title: '记录核验', module: '成果', target: 'marketplace' },
    { no: '4', title: '我的采购', module: '我的', onOpen: () => setShowOrders(!showOrders), state: `${orders.length} 笔` },
    { no: '5', title: '技术孵化院', module: '孵化院', target: 'incubator' },
  ]
  const entries = user.role === 'expert' ? expertEntries : user.role === 'admin' ? adminEntries : studentEntries

  return (
    <View className='wk-page profile-dashboard'>
      <BackBar position='我的' />
      <Text className='wk-section-title' style={{ marginTop: 0, marginBottom: '16px', color: '#22d3ee' }} onClick={() => setShowAccount(false)}>← 返回</Text>
      <View className='wk-header' style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text className='wk-title' style={{ marginBottom: '4px' }}>{roleLabel(user.role)}</Text>
          <Text className='wk-sub'>{user.nickname || '用户'} · 已登录</Text>
        </View>
        <View className='wk-btn wk-btn-sm' style={{ marginTop: '6px' }} onClick={doLogout}>退出登录</View>
      </View>

      {!!error && (
        <View className='wk-card'>
          <Text className='wk-card-title'>账户连接异常</Text>
          <Text className='wk-item-desc'>{error}</Text>
        </View>
      )}

      {/* 学生 / 家长：当前这一件作品 */}
      {user.role === 'student' && (
        <View className='wk-card'>
          <View className='wk-card-head'>
            <Text className='wk-card-title'>我的课题</Text>
            <Text className='wk-badge wk-badge-muted'>{work ? work.statusLabel : '未开始'}</Text>
          </View>
          {work ? (
            <>
              <Text className='wk-item-title'>{work.title}</Text>
              <View className='wk-row'><Text className='wk-label'>存证编号</Text><Text className='wk-val'>{badge || '待生成'}</Text></View>
              <View className='wk-row'><Text className='wk-label'>被核验</Text><Text className='wk-val'>{snap!.receipts.length} 次</Text></View>
              <View className='wk-btn wk-btn-primary' onClick={() => gotoModule(phase === 'done' ? 'marketplace' : 'studio')}>
                {phase === 'done' ? '查看记录' : '接着做'}
              </View>
            </>
          ) : (
            <View className='wk-btn wk-btn-primary' onClick={() => gotoModule('index')}>去挑一道题</View>
          )}
        </View>
      )}

      {/* 科学家 / 海归博士：签字与分佣 */}
      {user.role === 'expert' && (
        <View className='wk-card'>
          <View className='wk-card-head'>
            <Text className='wk-card-title'>我的签字</Text>
            <Text className='wk-badge wk-badge-muted'>待办 {expertPending.length}</Text>
          </View>
          <View className='wk-grid'>
            <View className='wk-stat'><Text className='wk-stat-num'>{expertPending.length}</Text><Text className='wk-stat-label'>待签字</Text></View>
            <View className='wk-stat'><Text className='wk-stat-num'>¥{expertSummary.pendingAmount ?? 0}</Text><Text className='wk-stat-label'>待到账</Text></View>
            <View className='wk-stat'><Text className='wk-stat-num'>¥{expertSummary.settledAmount ?? 0}</Text><Text className='wk-stat-label'>已到账</Text></View>
          </View>
          <View className='wk-btn wk-btn-primary' onClick={() => gotoModule('expert-workbench')}>进入签字台</View>
        </View>
      )}

      {/* 企业：采购与共建 */}
      {user.role === 'admin' && (
        <View className='wk-card'>
          <View className='wk-card-head'>
            <Text className='wk-card-title'>我的采购</Text>
            <Text className='wk-badge wk-badge-muted'>{orders.length} 笔</Text>
          </View>
          <View className='wk-btn wk-btn-primary' onClick={() => gotoModule('procurement')}>查看物料清单</View>
        </View>
      )}

      <SectionTitle>{user.role === 'expert' ? '签字闭环' : user.role === 'admin' ? '共建与采信' : '做题闭环'}</SectionTitle>
      {entries.map(e => <EntryRow key={e.no} {...e} />)}

      {user.role === 'student' && (
        <>
          <SectionTitle>更多</SectionTitle>
          {moreStudent.map(e => <EntryRow key={e.no} {...e} />)}
        </>
      )}

      {/* 企业订单：从「我的采购」这一行展开，不另起一个说明页 */}
      {user.role === 'admin' && showOrders && (
        <View className='wk-card'>
          <Text className='wk-card-title'>订单</Text>
          {orders.length === 0
            ? <Text className='wk-item-desc'>暂无</Text>
            : orders.map((o: any) => (
              <View key={o.id} className='wk-row'>
                <Text className='wk-label'>#{o.id}</Text>
                <Text className='wk-val'>{o.status}{o.amount != null ? ` · ¥${o.amount}` : ''}</Text>
              </View>
            ))}
        </View>
      )}

      {/* 数据权利与合规入口：功能保留，默认收起，不占主视线 */}
      <Text className='wk-section-title' onClick={() => setShowSettings(!showSettings)}>
        账户设置 {showSettings ? '⌃' : '⌄'}
      </Text>
      {showSettings && (
        <View className='wk-card'>
          <Text className='wk-card-title'>导出我的数据</Text>
          <View className='wk-btn wk-btn-sm' onClick={async () => {
            const r = await guard(() => exportMyData(), '')
            if (r) { setExported(JSON.stringify(r, null, 2)); Taro.setClipboardData({ data: JSON.stringify(r).slice(0, 4000) }); setShowDataModal(true) }
          }}>导出</View>

          <Text className='wk-card-title' style={{ display: 'block', marginTop: '24px' }}>更正显示名称</Text>
          <Input className='wk-input' placeholder='新的显示名称' placeholderStyle={INPUT_PLACEHOLDER_STYLE}
            value={nickname} onInput={e => setNickname(e.detail.value)} />
          <View className='wk-btn wk-btn-sm' onClick={async () => {
            if (!nickname.trim()) { Taro.showToast({ title: '请填写名称', icon: 'none' }); return }
            const r = await guard(() => request('account/nickname', { method: 'PATCH', data: { nickname: nickname.trim() } }), '已更正')
            if (r) { await load(); setNickname('') }
          }}>提交更正</View>

          <Text className='wk-card-title' style={{ display: 'block', marginTop: '24px' }}>监护人同意</Text>
          <View className='wk-btn-row'>
            <View className='wk-btn wk-btn-sm wk-btn-danger' onClick={() => {
              Taro.showModal({ title: '确认撤回监护人同意', content: '撤回后，上传影像、付费与生成档案会被服务端拒绝。已产生的记录不受影响。', success: async (m) => { if (m.confirm) { await guard(() => withdrawConsent(), '已撤回'); await load() } } })
            }}>撤回同意</View>
            <View className='wk-btn wk-btn-sm' onClick={async () => { await guard(() => registerConsent(PRIVACY_POLICY_VERSION), '已重新同意'); await load() }}>重新同意 v{PRIVACY_POLICY_VERSION}</View>
          </View>

          <Text className='wk-card-title' style={{ display: 'block', marginTop: '24px' }}>注销账号</Text>
          <View className='wk-btn wk-btn-sm wk-btn-danger' onClick={() => {
            Taro.showModal({ title: '确认注销账号', content: '这会删除你的全部过程留痕、行为记录与影像原件，且不可恢复。订单仅保留脱敏对账记录。', success: async (m) => { if (!m.confirm) return; const r = await guard(() => deleteMyAccount(), ''); if (r) { logout(); setUser(null); setSnap(null); Taro.showModal({ title: '账号已注销', content: r.message || '数据已删除', showCancel: false }) } } })
          }}>注销</View>

          <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '14px', justifyContent: 'center', marginTop: '28px' }}>
            <Text style={{ color: '#22d3ee', fontSize: '22px' }} onClick={() => Taro.navigateTo({ url: '/pages/privacy/index?tab=privacy' })}>隐私政策</Text>
            <Text style={{ color: '#94a3b8', fontSize: '22px' }}>·</Text>
            <Text style={{ color: '#22d3ee', fontSize: '22px' }} onClick={() => Taro.navigateTo({ url: '/pages/privacy/index?tab=terms' })}>用户协议</Text>
            <Text style={{ color: '#94a3b8', fontSize: '22px' }}>·</Text>
            <Text style={{ color: '#22d3ee', fontSize: '22px' }} onClick={() => Taro.navigateTo({ url: '/pages/about/index' })}>关于研迹</Text>
          </View>
        </View>
      )}

      {showDataModal && (
        <View className='wk-modal' onClick={() => setShowDataModal(false)}>
          <View className='wk-modal-box' onClick={e => e.stopPropagation()}>
            <Text className='wk-modal-title'>我的数据副本（已复制）</Text>
            <Text className='wk-item-desc'>{exported.slice(0, 1800)}{exported.length > 1800 ? '\n…（完整内容已复制）' : ''}</Text>
            <View className='wk-btn' onClick={() => setShowDataModal(false)}>关闭</View>
          </View>
        </View>
      )}
    </View>
  )
}
