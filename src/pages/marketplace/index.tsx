// ============================================================================
// 成果 tab = 记录册 / 作品出口（U1 五模块之一）
// 唯一动作：展出已签字作品 + 四个成果出口 + 验真核对
// 旧版是「MART.EXCHANGE 交易舱」：虚构商品、假哈希、模拟运行网、自动回复聊天舱，
// 且企业可直连未成年人 —— 已按宪法 §4 / 附录 A 整页删除，改为真实档案橱窗。
// ============================================================================
import React, { useCallback, useState } from 'react'
import { View, Text, Input } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { getMarketWorks, request } from '../../services/api'
import BackBar from '../../components/BackBar'
import {
  ensureWorkSession, getCurrentWork, exportWork, getReceipts,
  EXPORT_OPTIONS, formatTime, type WorkSnapshot
} from '../../services/work'
import '../../styles/work-common.scss'

const CHANNEL_LABEL: Record<string, string> = {
  software_copyright: '软件著作权', patent: '专利申请', open_source: '开源贡献',
  competition: '科创赛事', comprehensive_eval: '综评佐证材料'
}

export default function Marketplace() {
  const [snap, setSnap] = useState<WorkSnapshot | null>(null)
  const [works, setWorks] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [queryBadge, setQueryBadge] = useState('')
  const [verifyResult, setVerifyResult] = useState<any>(null)

  const load = useCallback(async () => {
    try {
      const [s, w] = await Promise.all([
        ensureWorkSession().catch(() => null),
        getMarketWorks().catch(() => [])
      ])
      setSnap(s)
      setWorks(Array.isArray(w) ? w : [])
      setError('')
    } catch (e: any) {
      setError(e?.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])
  useDidShow(() => { load() })

  const doExport = async (channel: string) => {
    if (!snap || busy) return
    setBusy(true)
    try {
      const r: any = await exportWork(snap.work.id, channel)
      Taro.showModal({
        title: '出口材料已生成',
        content: `${CHANNEL_LABEL[channel]} · 编号 ${r.refNo}\n验真编号 ${r.badge}\n材料不承诺「包过」，只陈述事实与过程。`,
        showCancel: false
      })
      setSnap(await getCurrentWork())
    } catch (e: any) {
      Taro.showModal({ title: '未能生成', content: e?.message || String(e), showCancel: false })
    } finally { setBusy(false) }
  }

  const doVerify = async (badgeArg?: string) => {
    const badge = String(badgeArg || queryBadge).trim().toUpperCase()
    if (!/^EVID-[0-9A-F]{4}-[0-9A-F]{4}$/.test(badge)) {
      Taro.showToast({ title: '编号格式应为 EVID-XXXX-XXXX', icon: 'none' }); return
    }
    try {
      const [v, r] = await Promise.all([
        request(`verify/${badge}`).catch((e: any) => ({ error: e?.message || '验真失败' })),
        getReceipts(badge)
      ])
      setVerifyResult({ ...v, receipts: r?.data || [], receiptCount: r?.count ?? 0 })
    } catch (e: any) {
      setVerifyResult({ error: e?.message || String(e) })
    }
  }

  if (loading) return <View className='wk-page'><BackBar position='成果' /><Text className='wk-empty'>正在打开…</Text></View>

  const canExport = snap && ['ENDORSED', 'EXPORTED', 'VERIFIED'].includes(snap.work.status)
  const badge = snap?.evidence.badge

  return (
    <View className='wk-page'>
      <BackBar position='成果' />
      <View className='wk-header'>
        <Text className='wk-eyebrow'>成果</Text>
        <Text className='wk-title'>我的成果</Text>
        <Text className='wk-sub'>被签字确认过的作品，可以在这里生成提交给学校或比赛的材料。</Text>
      </View>
      {!!error && <View className='wk-note'>{error}</View>}

      {/* 我的课题：材料生成只对签字之后的阶段开放 */}
      <View className='wk-card'>
        <View className='wk-card-head'>
          <Text className='wk-card-title'>我的课题</Text>
          <Text className='wk-badge wk-badge-muted'>{snap ? snap.work.statusLabel : '还没开始'}</Text>
        </View>
        {!snap && (
          <>
            <Text className='wk-item-desc'>做完一件课题并经专家签字后，就能在这里生成对外材料。</Text>
            <View className='wk-btn wk-btn-primary' onClick={() => Taro.switchTab({ url: '/pages/index/index' })}>去挑一道题</View>
          </>
        )}
        {snap && !canExport && (
          <View className='wk-note'>这件作品现在是「{snap.work.statusLabel}」。先做完、提交，等专家签字之后，这里就能生成材料。</View>
        )}
        {snap && canExport && (
          <>
            <Text className='wk-item-desc'>{snap.work.title}</Text>
            <View className='wk-btn-row'>
              {EXPORT_OPTIONS.map(o => (
                <View key={o.channel} className={`wk-btn wk-btn-sm wk-btn-primary ${busy ? 'wk-btn-disabled' : ''}`}
                  onClick={() => doExport(o.channel)}>{o.label}</View>
              ))}
            </View>
          </>
        )}
      </View>

      {snap && snap.exports.length > 0 && (
        <View className='wk-card'>
          <Text className='wk-card-title'>已生成的出口材料</Text>
          {snap.exports.map(x => (
            <View key={x.id} className='wk-item'>
              <Text className='wk-item-title'>{CHANNEL_LABEL[x.channel] || x.channel}</Text>
              <Text className='wk-item-desc'>编号 {x.ref_no} · {formatTime(x.created_at)}</Text>
            </View>
          ))}
        </View>
      )}

      {/* 验真：被采信方核对后的回执回写档案 */}
      {snap && badge && (
        <View className='wk-card'>
          <View className='wk-card-head'>
            <Text className='wk-card-title'>验真与核验记录</Text>
            <Text className='wk-badge'>{snap.evidence.valid ? '整链通过' : '链异常'}</Text>
          </View>
          <View className='wk-row'><Text className='wk-label'>存证编号</Text><Text className='wk-val'>{badge}</Text></View>
          <View className='wk-row'><Text className='wk-label'>链上节点</Text><Text className='wk-val'>{snap.evidence.count} 个</Text></View>
          <View className='wk-row'><Text className='wk-label'>被外部核对</Text><Text className='wk-val'>{snap.receipts.length} 次</Text></View>
          {snap.receipts.map(r => (
            <View key={r.id} className='wk-item'>
              <Text className='wk-item-title'>{r.verifier_name}</Text>
              <Text className='wk-item-desc'>{r.result === 'confirmed' ? '已确认' : '存疑'} · {formatTime(r.created_at)} · {r.note}</Text>
            </View>
          ))}
          <View className='wk-note'>存证链只作内部完整性日志，不替代真人签字，也不构成升学依据。核验回执不改动链头，已发出的二维码长期有效。</View>
          <View className='wk-btn wk-btn-sm' onClick={() => { setQueryBadge(badge); doVerify(badge) }}>核对这个编号</View>
          <View className='wk-btn wk-btn-sm' onClick={() => Taro.setClipboardData({ data: badge })}>复制编号</View>
        </View>
      )}

      {/* 核验台：任何人凭编号可查，只回节点类型/时间/指纹，不含个人信息 */}
      <View className='wk-card'>
        <Text className='wk-card-title'>核验台 · 按编号查验</Text>
        <Input className='wk-input' placeholder='EVID-XXXX-XXXX' value={queryBadge}
          onInput={e => setQueryBadge(e.detail.value)} />
        <View className='wk-btn wk-btn-primary' onClick={() => doVerify()}>查验</View>
        {verifyResult && (
          verifyResult.error
            ? <View className='wk-note'>{verifyResult.error}</View>
            : <View>
              <View className='wk-row'><Text className='wk-label'>结论</Text><Text className='wk-val'>{verifyResult.valid ? '整链校验通过' : '未通过'}</Text></View>
              <View className='wk-row'><Text className='wk-label'>节点数</Text><Text className='wk-val'>{verifyResult.nodeCount}</Text></View>
              <View className='wk-row'><Text className='wk-label'>外部核对</Text><Text className='wk-val'>{verifyResult.receiptCount ?? 0} 次</Text></View>
              <Text className='wk-meta'>验真页不展示姓名、影像等个人信息。</Text>
            </View>
        )}
      </View>

      {/* 已签字作品橱窗：真实档案，脱敏作者 */}
      <Text className='wk-section-title'>已签字作品（公开橱窗）</Text>
      {works.length === 0
        ? <View className='wk-card'>
            <Text className='wk-empty'>还没有已签字作品。第一件被外部核对过的记录，才是这套台账的起点。</Text>
            <View className='wk-btn wk-btn-sm' onClick={() => Taro.switchTab({ url: '/pages/studio/index' })}>去造物做第一件</View>
          </View>
        : works.map(w => (
          <View key={w.id} className='wk-item'>
            <Text className='wk-item-title'>{w.title}</Text>
            <Text className='wk-item-desc'>{w.author} · 签字 {formatTime(w.verifiedAt)}{w.sig ? ` · 签名 ${w.sig}` : ''}</Text>
          </View>
        ))}

      {/* 链路相关资源：技术孵化院接在「出口 / 成果」这一段 —— 优秀作品可入孵 */}
      <View className='wk-card'>
        <Text className='wk-card-title'>走得更远</Text>
        <Text className='wk-item-desc'>作品被签字、被外部核验后，可进入技术孵化院参与共建与培养。</Text>
        <View className='wk-btn wk-btn-sm' onClick={() => Taro.navigateTo({ url: '/pages/incubator/index' })}>🏆 技术孵化院 · 优秀作品入孵</View>
      </View>

      <Text className='wk-footer'>研迹 · 学生课题记录与验收台账{'\n'}不包装成升学依据，不提供按人检索</Text>
    </View>
  )
}
