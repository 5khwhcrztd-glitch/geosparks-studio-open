import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, Swiper, SwiperItem, Video } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useLang } from '../../i18n'
import { getVideos, publishVideo, uploadMedia, ensureStudentLogin } from '../../services/api'
import { UGC_ENABLED } from '../../config/flags'
import { ensurePrivacyAuthorized } from '../../utils/privacy'
import './index.scss'

// ============================================================================
// 科学影像：面向所有用户的科学知识短视频频道（抖音式竖滑流，人人可发布）
//
// 定位（2026-11-09 用户改定）：这不是"学生专用"频道 —— 学生、家长、专家、
// 科研爱好者等所有注册用户都可以上传科学/知识类短视频，像抖音一样全民创作。
//
// 从首页拆出来的独立页：首页只负责讲理念和注册，内容消费放到这里，
// 首页才能保持"一屏一件事"的克制。
//
// 性能约定：只有当前帧挂载 <Video>，其余帧只显示封面占位，
// 避免一次性解码多个视频把低端机拖死。
// ============================================================================

const CHANNELS = [
  { key: 'ai', zh: '机器人与 AI', en: 'Robotics & AI' },
  { key: 'bio', zh: '生命科学', en: 'Life science' },
  { key: 'geo', zh: '地球数据', en: 'Earth data' },
  { key: 'space', zh: '深空工程', en: 'Deep space' },
  { key: 'arts', zh: '数字文创', en: 'Digital arts' }
]

export default function Film() {
  const { lang } = useLang()
  const en = lang === 'en'

  const [videos, setVideos] = useState<any[]>([])
  const [channel, setChannel] = useState('all')
  const [idx, setIdx] = useState(0)
  const [publishing, setPublishing] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    setLoading(true)
    getVideos()
      .then((list: any[]) => setVideos(Array.isArray(list) ? list : []))
      .catch(() => setVideos([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const list = channel === 'all' ? videos : videos.filter(v => v.category === channel)
  const safeIdx = Math.min(idx, Math.max(list.length - 1, 0))

  // 上传实验短片：选视频 → 填标题 → 选频道 → 上传 → 发布 → 刷新
  const handlePublish = async () => {
    if (publishing) return
    // 登录门槛前置：未登录统一回「我的」，别让用户选完视频、填完标题才被拦下
    try { await ensureStudentLogin() } catch { return }
    if (!await ensurePrivacyAuthorized()) return
    Taro.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album', 'camera'],
      maxDuration: 60,
      camera: 'back',
      success: (res: any) => {
        const filePath = res.tempFiles?.[0]?.tempFilePath
        if (!filePath) return
        Taro.showModal({
          title: en ? 'Title your short video' : '给短视频起个标题',
          editable: true,
          placeholderText: en ? '4–40 characters' : '4–40 个字',
          success: (m1) => {
            const title = (m1.content || '').trim()
            if (!m1.confirm) return
            if (title.length < 4 || title.length > 40) {
              Taro.showToast({ title: en ? 'Title must be 4–40 characters' : '标题需 4–40 个字', icon: 'none' })
              return
            }
            Taro.showActionSheet({
              itemList: CHANNELS.map(ch => (en ? ch.en : ch.zh)),
              success: async (m2) => {
                const ch = CHANNELS[m2.tapIndex]
                if (!ch) return
                setPublishing(true)
                Taro.showLoading({ title: en ? 'Uploading' : '上传中', mask: true })
                try {
                  await ensureStudentLogin()
                  const up = await uploadMedia(filePath, 'video', 'ugc')
                  await publishVideo({ title, category: ch.key, videoUrl: up.url })
                  Taro.hideLoading()
                  Taro.showToast({ title: en ? 'Published' : '发布成功', icon: 'success' })
                  setChannel(ch.key)
                  setIdx(0)
                  load()
                } catch (e: any) {
                  Taro.hideLoading()
                  Taro.showToast({ title: e?.message || (en ? 'Upload failed' : '上传失败'), icon: 'none' })
                } finally {
                  setPublishing(false)
                }
              }
            })
          }
        })
      }
    })
  }

  return (
    <View className='yj-page film'>
      <View className='film-head'>
        <Text className='yj-eyebrow'>{en ? 'Science channel' : '科学影像'}</Text>
        <Text className='film-title'>{en ? 'Science knowledge shorts, open to everyone' : '科学知识短视频 · 人人可发布'}</Text>
      </View>

      <ScrollView scrollX className='film-tabs' showScrollbar={false}>
        <View className='film-tabs-row'>
          <Text
            className={`film-tab ${channel === 'all' ? 'on' : ''}`}
            onClick={() => { setChannel('all'); setIdx(0) }}
          >{en ? 'All' : '全部'}</Text>
          {CHANNELS.map(ch => (
            <Text
              key={ch.key}
              className={`film-tab ${channel === ch.key ? 'on' : ''}`}
              onClick={() => { setChannel(ch.key); setIdx(0) }}
            >{en ? ch.en : ch.zh}</Text>
          ))}
        </View>
      </ScrollView>

      {list.length === 0 ? (
        <View className='film-empty'>
          <Text className='film-empty-t'>{loading ? (en ? 'Loading…' : '加载中…') : (en ? 'No films in this channel yet' : '这个频道还没有短片')}</Text>
          <Text className='film-empty-d'>
            {UGC_ENABLED
              ? (en ? 'Tap the button below to share your science knowledge as a short video.' : '点右下角按钮，把你的科学知识、实验记录拍成短视频发出来。')
              : (en ? 'Uploads open after content review is wired up.' : '投稿通道在接入内容安全审核后开放。')}
          </Text>
          <View className='film-empty-actions'>
            <Text className='film-empty-btn' onClick={load}>{en ? 'Reload' : '重新加载'}</Text>
            <Text className='film-empty-btn' onClick={() => Taro.switchTab({ url: '/pages/index/index' })}>{en ? 'Topic library' : '回到课题库'}</Text>
          </View>
        </View>
      ) : (
        <Swiper
          className='film-swiper'
          vertical
          current={safeIdx}
          onChange={(e) => setIdx(e.detail.current)}
        >
          {list.map((v, i) => (
            <SwiperItem key={v.id} className='film-item'>
              {i === safeIdx ? (
                <Video
                  className='film-video'
                  src={v.videoUrl}
                  autoplay
                  loop
                  muted
                  controls={false}
                  objectFit='cover'
                  showCenterPlayBtn={false}
                  showPlayBtn={false}
                />
              ) : (
                <View className='film-video film-cover' onClick={() => setIdx(i)}>
                  <Text className='film-cover-txt'>{en ? 'Tap to play' : '轻点播放'}</Text>
                </View>
              )}
              <View className='film-shade' />
              <View className='film-meta'>
                <Text className='film-tag'>{v.categoryName || ''}</Text>
                <Text className='film-item-title'>{v.title}</Text>
                <Text className='film-author'>{v.author}{v.views ? ` · ${v.views}` : ''}</Text>
              </View>
            </SwiperItem>
          ))}
        </Swiper>
      )}

      {UGC_ENABLED ? (
        <View className={`film-publish ${publishing ? 'busy' : ''}`} onClick={handlePublish}>
          <Text className='film-publish-txt'>{publishing ? (en ? 'Uploading' : '上传中') : (en ? 'Post a short video' : '发布短视频')}</Text>
        </View>
      ) : null}
    </View>
  )
}
