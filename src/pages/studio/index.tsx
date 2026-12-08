// ============================================================================
// 造物 tab = 学生做这一道题时留下的真实过程
//
// 课题库里每道题的难度、器材、可用资料都不同，过程（查资料 / 问 AI / 找导师 /
// 讨论 / 动手 / 失败重来）是自然长出来的，这里不排顺序、不设达标、不判完成度。
//
// 记录不靠学生自觉"另写一份作业"：学生在产品里真的做了某个动作，服务端就
// 把这件事连同题目、阶段、时间挂指纹留下来；唯一需要动手的一刻是求助——
// 问 AI / 找导师 / 讨论时自动带一张现场照，照片本来就是给对方看现状用的。
// 前端只如实呈现，判断权在家长与用人单位。
// ============================================================================
import React, { useCallback, useState } from 'react'
import { View, Text, Textarea } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { uploadMedia, signMediaUrls } from '../../services/api'
import { ensurePrivacyAuthorized } from '../../utils/privacy'
import BackBar from '../../components/BackBar'
import { NEXT_LABEL } from '../../utils/navigation'
import {
  ensureWorkSession, getCurrentWork, startBuilding, submitWork, resumeWork,
  recordBehavior, recordProcess, recordResource, askAi, postDiscussion,
  formatTime, SOURCE_LABEL,
  type WorkSnapshot, type WorkNode, type ProcessRecord
} from '../../services/work'
import '../../styles/work-common.scss'

const cleanTitle = (s: string) => (s || '').replace(/^第[一二三四五六七八九十\d]+阶段[：:]\s*/, '')
const cleanDesc = (s: string) => s || ''

type Phase = 'doing' | 'generating' | 'done'
const PHASE_OF: Record<string, Phase> = {
  CLAIMED: 'doing', BUILDING: 'doing', PAUSED: 'doing',
  SUBMITTED: 'generating', AI_PASSED: 'generating',
  ENDORSED: 'done', EXPORTED: 'done', VERIFIED: 'done'
}
const PHASE_LABEL: Record<Phase, string> = {
  doing: '进行中', generating: '记录生成中', done: '记录已生成'
}
const PHASE_HEAD: Record<Phase, string> = {
  doing: '正在做这一件', generating: '记录生成中', done: '记录已生成'
}

type ModalKind = 'note' | 'media' | 'ai' | 'discuss' | 'mentor' | 'library' | null
type ModalName = Exclude<ModalKind, null>
const MODAL_TITLE: Record<ModalName, string> = {
  note: '记下这一步', media: '拍一张', ai: '问一问', discuss: '讨论', mentor: '找导师', library: '资料库'
}
const MODAL_PLACEHOLDER: Record<ModalName, string> = {
  note: '这一阶段看到了什么？没成功也照实写',
  media: '选填',
  ai: '把卡住的地方写清楚',
  discuss: '说一句你的想法',
  mentor: '写出要问的问题',
  library: ''
}
const MODAL_ACTION: Record<ModalName, string> = {
  note: '记下来', media: '记下这一张',
  ai: '拍一张并提问', discuss: '拍一张并发出', mentor: '拍一张并找导师', library: ''
}

export default function Studio() {
  const [snap, setSnap] = useState<WorkSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showStages, setShowStages] = useState(false)
  const [openRecord, setOpenRecord] = useState<number | null>(null)
  const [modal, setModal] = useState<ModalKind>(null)
  const [draft, setDraft] = useState('')
  const [aiAnswer, setAiAnswer] = useState('')

  const load = useCallback(async () => {
    try {
      const s = await ensureWorkSession()
      setSnap(s)
      setError('')
    } catch (e: any) {
      setError(e?.message || '加载作品失败')
    } finally { setLoading(false) }
  }, [])
  useDidShow(() => { load() })

  const act = async (fn: () => Promise<any>, success: string) => {
    setBusy(true)
    try {
      await fn()
      if (success) Taro.showToast({ title: success, icon: 'none' })
      setSnap(await getCurrentWork())
      setError('')
      return true
    } catch (e: any) {
      Taro.showModal({ title: '操作未完成', content: e?.message || String(e), showCancel: false })
      return false
    } finally { setBusy(false) }
  }

  const openModal = (kind: Exclude<ModalKind, null>) => {
    setDraft(''); setAiAnswer(''); setModal(kind)
  }
  const closeModal = () => { setModal(null); setDraft(''); setAiAnswer('') }

  const activeNode: WorkNode | undefined = snap
    ? (snap.nodes.find(n => n.status === 'active') || snap.nodes[0])
    : undefined
  const nodeIdOf = (n?: WorkNode) => n ? n.id : null

  // 现场照：优先当场拍一张；没有摄像头的环境退回相册。
  // 服务端把照片连同题目、阶段、时间挂指纹，文字一律选填。
  const pickPhoto = async (): Promise<string | null> => {
    let file: string | null = null
    try {
      const p: any = await Taro.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['camera'], camera: 'back' })
      file = p?.tempFiles?.[0]?.tempFilePath || null
    } catch { /* 相机不可用 */ }
    if (!file) {
      try {
        const p: any = await Taro.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album'] })
        file = p?.tempFiles?.[0]?.tempFilePath || null
      } catch { return null }
    }
    return file
  }

  // 求助时自动带上现场照：照片是给对方看现状用的，系统顺手把它记进过程。
  const captureScene = async (): Promise<boolean> => {
    if (!snap) return false
    const ok = await ensurePrivacyAuthorized()
    if (!ok) return false
    setBusy(true)
    try {
      const file = await pickPhoto()
      if (!file) { Taro.showToast({ title: '还没拍到现场', icon: 'none' }); return false }
      const up = await uploadMedia(file, 'photo')
      await recordProcess({ workId: snap.work.id, nodeId: nodeIdOf(activeNode), content: '', media: [up.url] })
      return true
    } catch (e: any) {
      Taro.showToast({ title: '没拍成，再试一次', icon: 'none' })
      return false
    } finally { setBusy(false) }
  }

  // 主动补一张：一张现场照就能留痕，不再要视频、不再必写说明
  const doMediaLog = async () => {
    if (!snap || busy) return
    const ok = await ensurePrivacyAuthorized()
    if (!ok) return
    setBusy(true)
    try {
      const file = await pickPhoto()
      if (!file) return
      const up = await uploadMedia(file, 'photo')
      await recordProcess({
        workId: snap.work.id, nodeId: nodeIdOf(activeNode),
        content: draft.trim(), media: [up.url]
      })
      Taro.showToast({ title: '已记下', icon: 'none' })
      closeModal()
      setSnap(await getCurrentWork())
      setError('')
    } catch (e: any) {
      Taro.showModal({ title: '没能记下', content: e?.message || String(e), showCancel: false })
    } finally { setBusy(false) }
  }

  // 一次弹窗对应一种真实动作；每种动作都由服务端落一条带指纹的过程记录
  const submitModal = async () => {
    if (!snap || !modal || busy) return
    if (modal === 'media') { await doMediaLog(); return }
    if (modal === 'library') return
    const text = draft.trim()
    if (!text) { Taro.showToast({ title: '先写一句', icon: 'none' }); return }
    const workId = snap.work.id
    const nid = nodeIdOf(activeNode)
    let ok = false
    if (modal === 'note') {
      ok = await act(() => recordProcess({ workId, nodeId: nid, content: text }), '已记下')
      if (ok) closeModal()
    } else if (modal === 'discuss') {
      const captured = await captureScene()
      if (!captured) return
      ok = await act(() => postDiscussion({ workId, nodeId: nid, content: text }), '已发出')
      if (ok) closeModal()
    } else if (modal === 'mentor') {
      const captured = await captureScene()
      if (!captured) return
      ok = await act(() => recordBehavior(workId, nid || 0, 'human_help', text), '问题已记下')
      if (ok) closeModal()
    } else if (modal === 'ai') {
      const captured = await captureScene()
      if (!captured) return
      setBusy(true)
      try {
        const r = await askAi({ workId, nodeId: nid, question: text })
        setAiAnswer(r.answer)
        setDraft('')
        setSnap(await getCurrentWork())
      } catch (e: any) {
        Taro.showModal({ title: '没能问到', content: e?.message || String(e), showCancel: false })
      } finally { setBusy(false) }
    }
  }

  const doLookup = async () => {
    if (!snap || !activeNode || busy) return
    const kw = `${snap.work.title} ${cleanTitle(activeNode.title)} 原理 资料`
    try {
      const p: any = Taro.setClipboardData({ data: kw })
      if (p?.catch) p.catch(() => {})
    } catch { /* 剪贴板不可用不影响记录 */ }
    await act(() => recordResource({ workId: snap.work.id, nodeId: activeNode.id, keyword: kw }), '检索词已复制')
  }

  // 资料库里的资源只做链接引用，点开即把「查过哪一份」连同链接摘要一起留下
  const pickResource = async (w: any) => {
    if (!snap || busy) return
    try { Taro.setClipboardData({ data: w.url }) } catch { /* 剪贴板不可用不影响记录 */ }
    const ok = await act(() => recordResource({
      workId: snap.work.id, nodeId: nodeIdOf(activeNode),
      refUrl: w.url, refTitle: w.title, note: w.desc
    }), '链接已复制，在浏览器打开')
    if (ok) closeModal()
  }

  const copyRef = (r: ProcessRecord) => {
    if (!r.refUrl) return
    Taro.setClipboardData({ data: r.refUrl })
    Taro.showToast({ title: '链接已复制，在浏览器打开', icon: 'none' })
  }

  const previewMedia = async (r: ProcessRecord) => {
    if (!r.media?.length) return
    const map = await signMediaUrls(r.media)
    Taro.previewImage({ urls: r.media.map(u => map[u] || u), current: map[r.media[0]] || r.media[0] })
  }

  if (loading) return <View className='wk-page'><BackBar position='我的课题' /><Text className='wk-empty'>正在打开…</Text></View>

  if (!snap) return (
    <View className='wk-page'>
      <BackBar position='我的课题' />
      <View className='wk-header'>
        <Text className='wk-eyebrow'>我的课题</Text>
        <Text className='wk-title'>还没开始做课题</Text>
      </View>
      <View className='wk-card'>
        <View className='wk-btn wk-btn-primary' onClick={() => Taro.switchTab({ url: '/pages/index/index' })}>去挑一道题</View>
      </View>
      {!!error && <View className='wk-note'>{error}</View>}
    </View>
  )

  const { work, nodes, logs, processRecords } = snap
  const phase = PHASE_OF[work.status] || 'doing'
  const building = work.status === 'BUILDING'
  const records: ProcessRecord[] = processRecords || []
  const canSubmit = logs.length >= 1 || records.length >= 1

  return (
    <View className='wk-page'>
      <BackBar position='我的课题' />
      <View className='wk-header'>
        <Text className='wk-eyebrow'>我的课题</Text>
        <Text className='wk-title'>{work.title}</Text>
        <Text className='wk-sub'>{PHASE_LABEL[phase]} · 最近更新 {formatTime(work.updated_at)}</Text>
      </View>

      {!!error && <View className='wk-note'>{error}</View>}

      <View className='wk-card'>
        <View className='wk-card-head'>
          <Text className='wk-card-title'>{PHASE_HEAD[phase]}</Text>
          <Text className={`wk-badge ${phase === 'done' ? '' : 'wk-badge-muted'}`}>{PHASE_LABEL[phase]}</Text>
        </View>

        {phase === 'generating' && (
          <Text className='wk-note'>已提交。签字人正在为你的真实过程签字，记录生成后可在「成果」查看。</Text>
        )}
        {phase === 'done' && (
          <>
            <Text className='wk-note'>记录已生成，含每一步的真实过程与签字，可对外出示与查验。</Text>
            <View className='wk-btn wk-btn-primary' onClick={() => Taro.switchTab({ url: '/pages/marketplace/index' })}>去查看我的记录</View>
          </>
        )}
        {phase === 'doing' && work.status === 'CLAIMED' && (
          <View className={`wk-btn wk-btn-primary ${busy ? 'wk-btn-disabled' : ''}`}
            onClick={() => !busy && act(() => startBuilding(work.id), '开始了')}>开始做</View>
        )}
        {phase === 'doing' && work.status === 'PAUSED' && (
          <View className={`wk-btn wk-btn-primary ${busy ? 'wk-btn-disabled' : ''}`}
            onClick={() => !busy && act(() => resumeWork(work.id), '接着做')}>{NEXT_LABEL.RESUME}</View>
        )}
      </View>

      {phase === 'doing' && (
        <>
          <Text className='wk-section-title'>过程记录</Text>
          <View className='wk-card'>
            <View style={{ display: 'flex', flexWrap: 'wrap', gap: '12rpx' }}>
              <View className='wk-btn wk-btn-sm' onClick={doLookup}>查资料</View>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('ai')}>问一问</View>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('mentor')}>找导师</View>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('discuss')}>讨论</View>
            </View>
            <View style={{ display: 'flex', flexWrap: 'wrap', gap: '12rpx', marginTop: '12rpx' }}>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('media')}>拍一张</View>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('note')}>写一句</View>
              <View className='wk-btn wk-btn-sm' onClick={() => openModal('library')}>资料库</View>
            </View>
          </View>

          {records.length > 0 && (
            <>
              <Text className='wk-section-title'>已记下的过程</Text>
              {records.map(r => {
                const opened = openRecord === r.id
                const shown = r.content || (r.media?.length ? `现场照 ${r.media.length} 张` : '')
                return (
                  <View key={r.id} className='wk-item' onClick={() => setOpenRecord(opened ? null : r.id)}>
                    <View className='wk-card-head'>
                      <Text className='wk-card-title'>{SOURCE_LABEL[r.source] || r.source}</Text>
                      <Text className='wk-meta'>{formatTime(r.createdAt)}</Text>
                    </View>
                    <Text className='wk-item-desc'>
                      {opened ? shown : `${shown.slice(0, 60)}${shown.length > 60 ? '…' : ''}`}
                    </Text>
                    {opened && (
                      <>
                        {r.media?.length > 0 && (
                          <Text className='wk-note' onClick={(e: any) => { e.stopPropagation(); previewMedia(r) }}>查看照片</Text>
                        )}
                        {!!r.refUrl && (
                          <Text className='wk-note' onClick={(e: any) => { e.stopPropagation(); copyRef(r) }}>
                            {r.refTitle || r.refUrl}
                          </Text>
                        )}
                        {!!r.evidenceShort && <Text className='wk-meta'>编号 {r.evidenceShort}</Text>}
                      </>
                    )}
                  </View>
                )
              })}
            </>
          )}

          <View className='wk-card'>
            <View className='wk-card-head' onClick={() => setShowStages(!showStages)}>
              <Text className='wk-card-title'>题目里的阶段</Text>
              <Text className='wk-meta'>{showStages ? '收起' : '展开'}</Text>
            </View>
            {showStages && nodes.map(n => (
              <View key={n.id} className='wk-item'>
                <Text className='wk-card-title'>{n.sort}. {cleanTitle(n.title)}</Text>
                <Text className='wk-item-desc'>{cleanDesc(n.trigger_desc)}</Text>
              </View>
            ))}
          </View>

          {building && (
            <View className='wk-card'>
              <Text className='wk-card-title'>做好了，提交</Text>
              <View className={`wk-btn wk-btn-primary ${!canSubmit || busy ? 'wk-btn-disabled' : ''}`}
                onClick={() => { if (canSubmit && !busy) act(() => submitWork(work.id), '已提交') }}>{NEXT_LABEL.SUBMIT}</View>
            </View>
          )}
        </>
      )}

      <Text className='wk-footer'>研迹 · 每一步都会留在这件作品里</Text>

      {modal && (
        <View className='wk-modal' onClick={closeModal}>
          <View className='wk-modal-box' onClick={e => e.stopPropagation()}>
            <Text className='wk-modal-title'>{MODAL_TITLE[modal]}</Text>
            {modal === 'library' && (
              <>
                {(snap.topic?.warmup || []).length === 0
                  ? <Text className='wk-note'>这道题暂无资料</Text>
                  : (snap.topic.warmup || []).map((w: any, i: number) => (
                      <View key={i} className='wk-item' onClick={() => pickResource(w)}>
                        <Text className='wk-card-title'>{w.title}</Text>
                        <Text className='wk-item-desc'>{w.desc}</Text>
                      </View>
                    ))}
              </>
            )}
            {aiAnswer && <View className='wk-note'>{aiAnswer}</View>}
            {modal !== 'library' && (
              <>
                <Textarea className='wk-input' style={{ height: '120px' }} placeholder={MODAL_PLACEHOLDER[modal]}
                  value={draft} onInput={e => setDraft(e.detail.value)} />
                <View className={`wk-btn wk-btn-primary ${busy ? 'wk-btn-disabled' : ''}`} onClick={submitModal}>
                  {busy ? '正在记…' : MODAL_ACTION[modal]}
                </View>
              </>
            )}
            <View className='wk-btn' onClick={closeModal}>{aiAnswer ? '好' : '关闭'}</View>
          </View>
        </View>
      )}
    </View>
  )
}
