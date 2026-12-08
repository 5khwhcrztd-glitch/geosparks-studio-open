// ============================================================================
// 研迹 · 统一 Work 数据层（交付版架构 v2）
//
// 五个模块（任务台/提交台/签字台/记录册/核验台）只读同一份 Work 快照：
//   GET /api/work/current 一次返回 work + 困难节点 + 提示 + 行为 + 留痕 +
//   档案 + 出口 + 核验回执 + 订单 + 时间线 + 五闭环判据 + 下一步动作。
// 页面之间靠 workId 串联，不再各自持有 state；任何「已支付/已签字/已核验」
// 一律由服务端落库后回读，前端不得自判（宪法 R2）。
// ============================================================================
import { request, ensureStudentLogin } from './api'

export type WorkNode = {
  id: number; node_key: string; step_id: string; title: string; trigger_desc: string
  sort: number; status: string; hintCount: number; behaviorKinds: string[]
}
export type WorkEvent = {
  id: number; action: string; from_status: string; to_status: string
  actor_role: string; closure: string; payload: any; evidence_hash: string | null; created_at: number
  label: string
}
export type ClosureCheck = { key: string; name: string; ok: boolean; checks: Array<[string, boolean, string]> }
// 过程记录：课题不同，过程不同。系统只按来源把真实发生过的事结构化留下来。
export type ProcessRecord = {
  id: number; nodeId: number | null
  source: 'student' | 'system' | 'library' | 'ai' | 'mentor' | 'discussion'
  kind: string; content: string
  refUrl: string | null; refId: string | null; refTitle: string | null
  media: string[]; evidenceShort: string | null; createdAt: number
}
export type WorkSnapshot = {
  work: { id: number; work_no: string; task_id: string; title: string; status: string; statusLabel: string; updated_at: number }
  topic: any | null
  nodes: WorkNode[]
  processRecords: ProcessRecord[]
  hints: Array<{ id: number; node_id: number; level: number; content: string }>
  behaviors: Array<{ id: number; node_id: number; kind: string; note: string; created_at: number }>
  logs: Array<{ id: number; step_id: string; note: string; created_at: number }>
  dossier: any | null
  exports: Array<{ id: number; channel: string; ref_no: string; status: string; created_at: number }>
  receipts: Array<{ id: number; verifier_name: string; verifier_type: string; badge: string; result: string; note: string; created_at: number }>
  orders: Array<{ id: number; sku: string; status: string; amount: number; created_at: number }>
  evidence: { valid: boolean; count: number; badge: string | null; headHash: string | null; brokenAt: number | null }
  timeline: WorkEvent[]
  nextActions: Array<{ code: string; label: string; target: string; enabled: boolean }>
  summary: {
    closures: ClosureCheck[]; passed: number; total: number; allOk: boolean
    // 学生业务闭环（前 4 条）与工程交付闸门（第 5 条）分开计数，避免把构建报告算进学生进度
    studentPassed?: number; studentTotal?: number; deliveryGeneratedAt?: number | null; deliveryFresh?: boolean
  }
}

export const BEHAVIOR_OPTIONS = [
  { kind: 'independent', label: '独立解决' },
  { kind: 'lookup', label: '查资料自学' },
  { kind: 'ai_help', label: 'AI 求助' },
  { kind: 'human_help', label: '人工求助' },
  { kind: 'abandon', label: '放弃 / 暂停' }
]
export const EXPORT_OPTIONS = [
  { channel: 'software_copyright', label: '软件著作权' },
  { channel: 'patent', label: '专利申请' },
  { channel: 'open_source', label: '开源贡献' },
  { channel: 'competition', label: '科创赛事' },
  { channel: 'comprehensive_eval', label: '综评佐证材料' }
]
export const STAGE_LABELS: Record<string, string> = {
  CLAIMED: '已选题', BUILDING: '制作中', SUBMITTED: '待预审', AI_PASSED: '预审通过',
  ENDORSED: '专家已签字', EXPORTED: '成果已出具', VERIFIED: '已核验', PAUSED: '已暂停'
}
export const STAGE_ORDER = ['CLAIMED', 'BUILDING', 'SUBMITTED', 'AI_PASSED', 'ENDORSED', 'EXPORTED', 'VERIFIED']

// ---------------------------------------------------------------------------
// 做题提醒的唯一判据：这一步是不是真的「查过、学过、问过」
//
// 输入全部是服务端已经落库的事件，这里只做派生，不新增状态、不改写 Work：
//   · 查 → behavior_logs.kind = lookup（点了「查资料」，检索词已复制）
//   · 学 → work_events.action = HINT（点了「学一学」，看了该节点的一条提示）
//   · 问 → behavior_logs.kind = human_help / ai_help（写下了要问的问题）
//
// 四层判定：
//   ① 归属：按 node_id / nodeKey 归到具体某一步，跨步骤的信号互不串用；
//   ② 去重：同类信号只算一种，连点十次「查资料」也只算「查」；
//   ③ 阈值：≥2 种信号 且 ≥2 次真实动作才算「过了求解过程」（READY_MIN_* 可调）；
//   ④ 出口：该步已有过程留痕就不再提醒；点「稍后」可消隐，但产生新信号会重新出现。
//
// shouldRemind 只驱动一张提醒卡，不做任何状态流转。真正的留痕与步骤推进仍由
// /work/log 落库后回读决定（宪法 R2：前端不得自判状态）。
// ---------------------------------------------------------------------------
export type SolveSignal = 'lookup' | 'learn' | 'ask'
export type NodeReadiness = {
  signals: SolveSignal[]; actionCount: number; ready: boolean
  hasLog: boolean; shouldRemind: boolean
}
const READY_MIN_KINDS = 2
const READY_MIN_ACTIONS = 2
const SIGNAL_OF_KIND: Record<string, SolveSignal> = {
  lookup: 'lookup', ai_help: 'ask', human_help: 'ask'
}

export function deriveReadiness (snap: WorkSnapshot): Record<number, NodeReadiness> {
  const out: Record<number, NodeReadiness> = {}
  const events = snap.timeline || []
  const behaviors = snap.behaviors || []
  const logs = snap.logs || []
  ;(snap.nodes || []).forEach(n => {
    const kinds = new Set<SolveSignal>()
    let actionCount = 0
    behaviors.filter(b => b.node_id === n.id).forEach(b => {
      const s = SIGNAL_OF_KIND[b.kind]
      if (s) { kinds.add(s); actionCount += 1 }
    })
    events
      .filter(e => e.action === 'HINT' && (e.payload?.nodeKey === n.node_key || e.payload?.nodeId === n.id))
      .forEach(() => { kinds.add('learn'); actionCount += 1 })
    const hasLog = logs.some(l => l.step_id === n.step_id)
    const ready = kinds.size >= READY_MIN_KINDS && actionCount >= READY_MIN_ACTIONS
    out[n.id] = {
      signals: [...kinds], actionCount, ready, hasLog,
      shouldRemind: ready && !hasLog
    }
  })
  return out
}

const post = (path: string, data: any = {}) => request(path, { method: 'POST', data })
const unwrap = (r: any) => r?.data ?? r

/** 确保已登录再取 Work 全貌：所有 tab 的唯一数据入口 */
export async function ensureWorkSession(): Promise<WorkSnapshot | null> {
  await ensureStudentLogin()
  return getCurrentWork()
}
export const getCurrentWork = (workId?: number): Promise<WorkSnapshot | null> =>
  request(`work/current${workId ? `?workId=${workId}` : ''}`).then(unwrap)
export const getWorkSummary = (): Promise<any> => request('work/summary').then(unwrap)
export const getWorkTimeline = (workId?: number): Promise<WorkEvent[]> =>
  request(`work/timeline${workId ? `?workId=${workId}` : ''}`).then(r => r?.data || [])

// ① 任务台
export const claimWork = (taskId: string) => post('work/claim', { taskId })
export const startBuilding = (workId: number) => post('work/build/start', { workId })

// ② 提交台
export const requestHint = (workId: number, nodeId: number, level: number) =>
  post('work/node/hint', { workId, nodeId, level })
export const recordBehavior = (workId: number, nodeId: number, kind: string, note: string) =>
  post('work/node/behavior', { workId, nodeId, kind, note })
export const addWorkLog = (data: {
  workId: number; stepId: string; photoUrl: string; videoUrl: string; videoDuration: number; note: string
}) => post('work/log', data)
export const submitWork = (workId: number) => post('work/submit', { workId })
export const aiPassWork = (workId: number) => post('work/ai-pass', { workId })
export const pauseWork = (workId: number, reason: string) => post('work/pause', { workId, reason })
export const resumeWork = (workId: number) => post('work/resume', { workId })

// ③ 签字台（需 expert 角色，服务端判定）
export const endorseWork = (workId: number, note: string) => post('work/endorse', { workId, note })

// ④ 记录册 / 成果出口
export const exportWork = (workId: number, channel: string, refNo = '') =>
  post('work/export', { workId, channel, refNo })

// ⑤ 核验台（公开接口，不需要学生令牌）
export const submitVerification = (data: {
  badge: string; verifierName: string; verifierType: string; result: string; note: string
}) => post('work/verification', data)
export const getReceipts = (badge: string): Promise<any> =>
  request(`work/receipts?badge=${encodeURIComponent(badge)}`).then(r => r || { data: [], count: 0 })

// 账户与数据权利（合规闭环）
export const registerConsent = (policyVersion: string) =>
  post('account/consent', { guardianName: '', policyVersion })
export const withdrawConsent = () => post('account/withdraw-consent', {})
export const exportMyData = () => request('account/export')
export const deleteMyAccount = () => request('account', { method: 'DELETE' })

export const formatTime = (ts: number) => {
  if (!ts) return '—'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
export const stageProgress = (status: string) => {
  const i = STAGE_ORDER.indexOf(status)
  return i < 0 ? 0 : Math.round(((i + 1) / STAGE_ORDER.length) * 100)
}

// ---------------------------------------------------------------------------
// 过程记录：六类来源统一入口。每条都由服务端挂存证指纹，前端不生成、不判定。
// 学生主动记、资料查询、AI 问答、讨论、导师回复都落同一条流。
// ---------------------------------------------------------------------------
export const recordProcess = (data: {
  workId: number; nodeId?: number | null; content?: string; media?: string[]
  refUrl?: string; refTitle?: string
}) => post('work/process/record', data)

export const recordResource = (data: {
  workId: number; nodeId?: number | null; keyword?: string; refUrl?: string
  refId?: string; refTitle?: string; note?: string
}) => post('work/process/resource', data)

export const askAi = (data: { workId: number; nodeId?: number | null; question: string }) =>
  post('work/process/ai-chat', data).then((r: any) => ({
    answer: String(r?.answer || ''), provider: String(r?.provider || '')
  }))

export const postDiscussion = (data: { workId: number; nodeId?: number | null; content: string }) =>
  post('work/process/discuss', data)

export const mentorReply = (data: { workId: number; recordId?: number; content: string }) =>
  post('work/process/mentor-reply', data)

export const getMentorRequests = (): Promise<any[]> =>
  request('work/process/mentor-requests').then((r: any) => r?.data || [])

export const getProcessRecords = (workId?: number): Promise<ProcessRecord[]> =>
  request(`work/process/records${workId ? `?workId=${workId}` : ''}`).then((r: any) => r?.data || [])

export const SOURCE_LABEL: Record<string, string> = {
  student: '自己记的', system: '系统', library: '资料', ai: 'AI 辅助',
  mentor: '导师指导', discussion: '讨论'
}
