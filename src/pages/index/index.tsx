import React, { useState, useEffect, useRef } from 'react'
import { View, Text, ScrollView, Button, Swiper, SwiperItem, Video, Image, Input } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { WELCOME_CONFIG } from '../../config/welcomeText'
import { getBanners, getTopics, getVideos, getComments, ensureStudentLogin, enrollTopic, uploadMedia, publishVideo, setActiveTrack, getActiveTrack, TOPIC_TRACKS, TRACK_NAMES, DOMAIN_NAMES, LEVEL_NAMES } from '../../services/api'
import { materialMap } from '../../config/materialMap'
import LangToggle from '../../components/LangToggle'
import { useLang, localizeTopic, localizeTopics, fill, fill2 } from '../../i18n'
import { bannersEn } from '../../i18n/strings'
import { videosEn, commentsEn } from '../../i18n/contentEn'
import { ensurePrivacyAuthorized } from '../../utils/privacy'
// 交付版架构 v2：首页＝任务台，领题创建唯一 Work，并把状态条挂在这里
import { claimWork } from '../../services/work'
import '../../styles/work-common.scss'
import './index.scss'

// 科普短视频频道（抖音式垂直社区：只做科学类，注册即可上传）
const VIDEO_CHANNELS = [
  { key: 'ai', name: '🤖 机器人AI', nameEn: '🤖 Robotics & AI' },
  { key: 'bio', name: '🧬 极客生命', nameEn: '🧬 Life Science' },
  { key: 'geo', name: '🌍 地球数据', nameEn: '🌍 Earth Data' },
  { key: 'space', name: '🚀 深空工程', nameEn: '🚀 Deep Space' },
  { key: 'arts', name: '🎨 数字文创', nameEn: '🎨 Digital Arts' }
]

// ---------------------------------------------------------------------------
// 抖音式竖滑视频流：全屏沉浸、上滑切换、右侧操作栏、频道顶栏、浮动发布键
// 只有当前帧挂载 <Video>（自动播放/循环/静音），其余帧显示封面，保证性能
// ---------------------------------------------------------------------------
function DouyinFeed(props: {
  videos: Array<any>;
  activeCategory: string;
  onCategory: (key: string) => void;
  onOpenFullscreen: () => void;
  onPublish: () => void;
}) {
  const { videos, activeCategory, onCategory, onOpenFullscreen, onPublish } = props;
  const { lang, t } = useLang();
  const [idx, setIdx] = useState(0);
  const [liked, setLiked] = useState<Record<number, boolean>>({});
  const safeIdx = Math.min(idx, Math.max(videos.length - 1, 0));

  if (videos.length === 0) {
    // 无短片时不能再铺一块 1060rpx 的全黑区域（用户实测：「首页都是黑的」）。
    // 收成一张紧凑说明卡，并给出去独立频道的真实入口。
    return (
      <View className='dy-feed dy-feed-empty'>
        <View className='dy-tabs'>
          <Text className='dy-tab on'>{t('tabRecommend')}</Text>
        </View>
        <View className='dy-empty'>
          <Text className='dy-empty-txt'>{t('dyEmpty')}</Text>
          <View className='dy-empty-go' onClick={() => Taro.navigateTo({ url: '/pages/film/index' })}>进入科学影像频道 ➔</View>
        </View>
      </View>
    );
  }

  return (
    <View className='dy-feed'>
      {/* 频道顶栏（抖音式：推荐 + 五频道，当前项白色加粗带下划线） */}
      <View className='dy-tabs'>
        <ScrollView scrollX className='dy-tabs-scroll' scrollWithAnimation showScrollbar={false}>
          <View className='dy-tabs-row'>
            <Text className={`dy-tab ${activeCategory === 'all' ? 'on' : ''}`} onClick={() => onCategory('all')}>{t('tabRecommend')}</Text>
            {VIDEO_CHANNELS.map(c => (
              <Text key={c.key} className={`dy-tab ${activeCategory === c.key ? 'on' : ''}`} onClick={() => onCategory(c.key)}>{lang === 'en' ? c.nameEn : c.name}</Text>
            ))}
          </View>
        </ScrollView>
        <View className='dy-fullscreen' onClick={onOpenFullscreen}>
          <Text className='dy-fullscreen-icon'>⛶</Text>
        </View>
      </View>

      {/* 竖滑全屏视频流 */}
      <Swiper
        className='dy-swiper'
        vertical
        circular={false}
        current={safeIdx}
        onChange={(e) => setIdx(e.detail.current)}
      >
        {videos.map((v, i) => (
          <SwiperItem key={v.id} className='dy-item'>
            {i === safeIdx ? (
              <Video
                className='dy-video'
                src={v.videoUrl}
                autoplay
                loop
                muted
                controls={false}
                objectFit='cover'
                showCenterPlayBtn={false}
                showPlayBtn={false}
                enableProgressGesture={false}
              />
            ) : (
              <View className='dy-video dy-cover' onClick={() => setIdx(i)}>
                <Text className='dy-cover-play'>▶</Text>
              </View>
            )}

            {/* 底部渐变遮罩 + 作品信息（抖音式排版） */}
            <View className='dy-shade' />
            <View className='dy-meta'>
              <Text className='dy-author'>{v.author}</Text>
              <Text className='dy-title'>{v.title}</Text>
              <Text className='dy-stag'>{v.categoryName} · {fill(t('dyPlays'), v.views)}</Text>
            </View>

            {/* 右侧操作栏：点赞 / 评论 / 分享 */}
            <View className='dy-rail'>
              <View className='dy-rail-item' onClick={() => setLiked({ ...liked, [v.id]: !liked[v.id] })}>
                <Text className={`dy-rail-icon ${liked[v.id] ? 'liked' : ''}`}>{liked[v.id] ? '❤️' : '🤍'}</Text>
                <Text className='dy-rail-num'>{v.likes}</Text>
              </View>
              <View className='dy-rail-item'>
                <Text className='dy-rail-icon'>💬</Text>
                <Text className='dy-rail-num'>{t('dyComment')}</Text>
              </View>
              <View className='dy-rail-item' onClick={() => Taro.showShareMenu({}).catch(() => {})}>
                <Text className='dy-rail-icon'>↗️</Text>
                <Text className='dy-rail-num'>{t('dyShare')}</Text>
              </View>
            </View>

            {/* 底部细分隔（进度线视觉） */}
            <View className='dy-divider' />
          </SwiperItem>
        ))}
      </Swiper>

      {/* 浮动发布键（抖音式 + 号，注册即可上传） */}
      <View className='dy-publish' onClick={onPublish}>
        <Text className='dy-publish-plus'>{props.publishing ? '⏳' : '+'}</Text>
        <Text className='dy-publish-txt'>{t('dyPublish')}</Text>
      </View>
    </View>
  );
}

export default function Index(props) {
  const { lang, t } = useLang();
  const [role, setRole] = useState<'expert' | 'student' | 'enterprise'>('student');
  const [showTopicHall, setShowTopicHall] = useState<boolean>(false);
  // 🛍 课题库大厅筛选：难度级别 × 方向域（网店式，与工作台选题大厅同款）
  const [hallLevel, setHallLevel] = useState<string>('');
  const [hallDomain, setHallDomain] = useState<string>('');
  // 详情页返回大厅：从大厅点进详情时记住来路，✕ 返回大厅而不是直接关掉
  const [fromHall, setFromHall] = useState<boolean>(false);
  const closeDetail = () => {
    setSelectedTopic(null);
    if (fromHall) { setShowTopicHall(true); setFromHall(false); }
  };
  const [showBrandIntro, setShowBrandIntro] = useState<boolean>(false); // 点击 VI 模块呼出公司简介与宣传片
  const [selectedBanner, setSelectedBanner] = useState<any>(null);
  const [selectedTopic, setSelectedTopic] = useState<any>(null);
  const [step, setStep] = useState<string>('detail');

  // 全屏沉浸播放器状态
  const [showFeedPlayer, setShowFeedPlayer] = useState<boolean>(false);
  const [videoCategory, setVideoCategory] = useState<string>('all');
  const [currentVideoIndex, setCurrentVideoIndex] = useState<number>(0);
  const [commentText, setCommentText] = useState<string>('');
  const [commentsList, setCommentsList] = useState<Array<any>>([])
  const [muskBannerList, setBannerList] = useState<Array<any>>([])
  const [researchTopics, setTopicList] = useState<Array<any>>([])
  const [scienceVideoFeed, setVideoFeed] = useState<Array<any>>([])

  // 页面打开时一律走服务端真实接口；预览包不启用任何前端假数据兜底
  // 🔒 隐形赛道预览通道：仅当启动参数带 ?track=art|lit|music|sport 时生效
  const [previewTrack, setPreviewTrack] = useState<string>('')
  const trackTaps = useRef(0)
  const TRACK_ORDER = ['', ...TOPIC_TRACKS]

  // 「赛道」筛选：后端 /api/topics 默认只出科技赛道 35 题，另有 12 题属于
  // 美育/文体赛道。以前那 12 题只能靠连点版本号的彩蛋进入，家长找不到，
  // 首页却写着「全部课题 35 题」—— 数量不实、入口也没有。现在做成可见筛选，
  // 「全部」直接向服务端取 ?track=all 的 47 题，计数由接口回读，不再写死。
  const [hallTrack, setHallTrack] = useState<string>('')
  const [libraryTotal, setLibraryTotal] = useState<number>(0)
  const TRACK_CHIPS: Array<[string, string]> = [
    ['', '科技'], ['all', '全部'], ['art', '美育·美术'],
    ['lit', '美育·文学'], ['music', '文体·音乐'], ['sport', '文体·体育']
  ]

  // 后端可达性诊断 + 全库计数：取不到数据时不再是一片空白，而是说明原因并给重试
  const [dataError, setDataError] = useState<string>('')
  const [dataLoading, setDataLoading] = useState<boolean>(true)
  const reloadAll = (track?: string) => {
    const t = (track === undefined ? getActiveTrack() : track) || ''
    setHallTrack(t)
    setDataLoading(true)
    getBanners().then(setBannerList).catch(() => setBannerList([]))
    // 传 'tech' 而不是 undefined：undefined 会被 getTopics 解释成「跟随本地激活赛道」，
    // 彩蛋切过隐藏赛道后再点「科技」就回不来了。
    const req = getTopics(t || 'tech')
    req
      .then((list: any[]) => {
        setTopicList(Array.isArray(list) ? list : [])
        setDataError(Array.isArray(list) && list.length ? '' : '暂时没有加载到课题')
        if (t === 'all') setLibraryTotal(Array.isArray(list) ? list.length : 0)
      })
      .catch(() => setDataError('网络异常，课题暂时加载失败'))
      .finally(() => setDataLoading(false))
    if (t !== 'all') {
      getTopics('all')
        .then((all: any[]) => setLibraryTotal(Array.isArray(all) ? all.length : 0))
        .catch(() => setLibraryTotal(0))
    }
    getVideos().then(setVideoFeed).catch(() => setVideoFeed([]))
    getComments().then(setCommentsList).catch(() => setCommentsList([]))
  }
  const pickTrack = (v: string) => {
    setHallLevel('')
    setHallDomain('')
    // 选中的赛道同时同步给工作台/采购等页面，避免首页看到 A 赛道、二级页却读 B 赛道
    if (TOPIC_TRACKS.includes(v)) setActiveTrack(v); else setActiveTrack('')
    setPreviewTrack(TOPIC_TRACKS.includes(v) ? v : '')
    reloadAll(v)
  }
  // 🔒 隐藏彩蛋：连点版本号 5 次 = 循环切换赛道（能力保留，但已不是唯一入口）
  const handleVerTap = () => {
    trackTaps.current += 1
    if (trackTaps.current < 5) return
    trackTaps.current = 0
    const next = TRACK_ORDER[(TRACK_ORDER.indexOf(previewTrack) + 1) % TRACK_ORDER.length]
    setPreviewTrack(next)
    setActiveTrack(next)
    reloadAll(next)
    Taro.showToast({ title: next ? `已切换：${TRACK_NAMES[next]}（全页生效）` : '已切回科技赛道', icon: 'none' })
  }
  // 2026-11-10：按用户要求，首页不再放「我这一件」入口，改由「我的」页承载（学生专属内容）。
  // 首页只保留课题库这一个入口，不再重复展示。

  useEffect(() => {
    const raw = ((Taro.getCurrentInstance().router?.params?.track as string) || '').trim()
    const track = TOPIC_TRACKS.includes(raw) ? raw : getActiveTrack()
    setPreviewTrack(track)
    reloadAll(track)
  }, [])

  const config = (WELCOME_CONFIG && WELCOME_CONFIG[role]) || {
    title: '欢迎来到研迹',
    subtitle: '每一个小小的科学好奇，都值得被认真对待',
    badgeText: '科创成长档案',
    theme: 'navy'
  };
  // 英文模式：欢迎语走 i18n（welcomeText 配置为中文主数据）
  const heroTitle = lang === 'en' ? t('welcomeTitle') : config.title;
  const heroSub = lang === 'en' ? t('welcomeSub') : config.subtitle;

  // 英文模式：Banner 走英文覆盖层（按 banner id 叠加，缺省回退中文）
  const displayedBanners = lang === 'en'
    ? muskBannerList.map(b => (bannersEn[b.id] ? { ...b, ...bannersEn[b.id] } : b))
    : muskBannerList;
  // 英文模式：课题标题/简介/阶段走 topicsEn 覆盖层
  const localizedTopics = localizeTopics(researchTopics, lang);

  // 英文模式：演示视频/留言按 id 叠加英文覆盖层（用户自发布内容保持原文）
  const overlay = <T extends Record<string, any>>(item: T, en: Record<string, any> | undefined): T =>
    (en ? { ...item, ...Object.fromEntries(Object.entries(en).filter(([, v]) => v)) } : item) as T;
  const localizedVideos = lang === 'en'
    ? scienceVideoFeed.map(v => overlay(v, videosEn[v.id]))
    : scienceVideoFeed;
  const localizedComments = lang === 'en'
    ? commentsList.map(c => overlay(c, commentsEn[c.id]))
    : commentsList;

  // 点题目里的任意一步：记住第几步，领题后直接进造物并展开它，顺着题目顺序做下去。
  const handleStartResearch = (stepNo = 1) => {
    try { Taro.setStorageSync('yj_focus_step', stepNo) } catch { /* 存储不可用不阻断做题 */ }
    handleConfirmTopic();
  };

  // 确认选题：未登录由 ensureStudentLogin 引导回「我的」；已登录 → 落库（幂等）→ 进造物
  const [confirmingTopic, setConfirmingTopic] = useState(false);
  // 科普短视频发布流程状态
  const [publishing, setPublishing] = useState(false);
  const handleConfirmTopic = async () => {
    if (!selectedTopic || confirmingTopic) return;
    setConfirmingTopic(true);
    try {
      // 从「做题步骤」进来的，登录后要回造物接着做，不是回首页
      await ensureStudentLogin('/pages/studio/index');
      await claimWork(selectedTopic.id);
      setSelectedTopic(null);
      // 造物页 useDidShow 自己拉 /work/current；这里不再调一个并不存在的 loadMyWork()
      Taro.switchTab({ url: '/pages/studio/index' });
    } catch (e: any) {
      // NEED_LOGIN 时 gotoLogin 已经弹过提示并切到「我的」，别再弹一次盖掉它
      if (e?.code !== 'NEED_LOGIN') Taro.showToast({ title: e?.message || t('toastTopicFail'), icon: 'none' });
    } finally {
      setConfirmingTopic(false);
    }
  };

  const filteredVideoFeed = videoCategory === 'all'
    ? localizedVideos
    : localizedVideos.filter(v => v.category === videoCategory)

  // 只用后端真实存在的字段筛选：level / domain。
  // 旧版还按 tp.type + currentCategory 过滤，而 topics.json 根本没有 type 字段，
  // 一旦分类被切走就会把整屏课题过滤成 0 —— 用户看到的「课题都不见了」。
  const filteredTopics = localizedTopics.filter(tp =>
    (!hallLevel || String(tp.level) === hallLevel) &&
    (!hallDomain || tp.domain === hallDomain)
  )

  // tabBar 页面不能用 navigateTo（微信限制），必须 switchTab —— 这是"成果转化点击失败"的根因
  const TAB_PAGES = ['pages/index/index', 'pages/studio/index', 'pages/marketplace/index', 'pages/profile/index'];
  const safeNavigate = (url) => {
    const path = url.replace(/^\//, '').split('?')[0];
    if (TAB_PAGES.includes(path)) {
      Taro.switchTab({ url: `/${path}`, fail: () => Taro.showToast({ title: t('toastNavFail'), icon: 'none' }) });
      return;
    }
    Taro.navigateTo({
      url,
      fail: (err) => {
        console.warn('Navigate fail:', err)
        // navigateTo 页面栈满（10层）时回退用 redirectTo 兜底
        Taro.redirectTo({ url, fail: () => Taro.showToast({ title: t('toastNavFail'), icon: 'none' }) })
      }
    })
  }

  const closeVideoPlayerToHome = () => {
    setShowFeedPlayer(false)
  }

  const handleSendComment = () => {
    if (!commentText.trim()) return
    setCommentsList([...commentsList, { id: Date.now(), user: lang === 'en' ? 'Me (demo)' : '当前运营者/学员', text: commentText }])
    setCommentText('')
    Taro.showToast({ title: t('toastCommentSynced'), icon: 'success' })
  }

  // 🌟 科普短视频发布：登录 → 选视频 → 填标题 → 选频道 → 上传 → 落库刷新
  const handlePublishVideo = async () => {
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
          title: t('publishPromptTitle'),
          editable: true,
          placeholderText: t('publishPlaceholder'),
          success: (m1) => {
            if (!m1.confirm || !m1.content?.trim()) return
            const title = m1.content.trim().slice(0, 40)
            Taro.showActionSheet({
              itemList: VIDEO_CHANNELS.map(c => (lang === 'en' ? c.nameEn : c.name)),
              success: async (m2) => {
                const ch = VIDEO_CHANNELS[m2.tapIndex]
                if (!ch) return
                setPublishing(true)
                try {
                  await ensureStudentLogin()
                  Taro.showLoading({ title: t('uploading'), mask: true })
                  const up = await uploadMedia(filePath, 'video', 'ugc')
                  await publishVideo({ title, category: ch.key, videoUrl: up.url })
                  Taro.hideLoading()
                  Taro.showToast({ title: t('toastPublishOk'), icon: 'success' })
                  const fresh = await getVideos()
                  setVideoFeed(fresh)
                  setVideoCategory(ch.key)
                  setCurrentVideoIndex(0)
                  setShowFeedPlayer(true)
                } catch (e: any) {
                  Taro.hideLoading()
                  Taro.showToast({ title: e?.message || t('toastPublishFail'), icon: 'none' })
                } finally { setPublishing(false) }
              }
            })
          }
        })
      }
    })
  }

  return (
    <View className={`index-container theme-${config.theme}`}>
      {/* 🌟 HUD 吸顶控制栏：品牌 + 系统状态 */}
      <View className='hud-topbar'>
        <View className='brand-box' onClick={() => setShowBrandIntro(true)}>
          <Text className='brand-logo'>⚛️</Text>
          <Text className='brand-name'>GeoSparks 研迹</Text>
          <Text className='brand-ver' onClick={(e) => { e.stopPropagation(); handleVerTap(); }}>v2.6.0</Text>
        </View>
        <View className='topbar-right'>
          <LangToggle />
          <View className='sys-status'>
            <View className='pulse-dot'></View>
            <Text className='sys-text'>ONLINE</Text>
          </View>
        </View>
      </View>

      {/* 🔒 隐形赛道预览条：版本号连点 5 次后显示，固定在顶栏正下方，不再跑进内容流 */}
      {previewTrack ? (
        <View className='track-preview-bar' onClick={() => { setPreviewTrack(''); setActiveTrack(''); reloadAll('') }}>
          <Text className='track-bar-text'>🔒 赛道预览：{{ art: '美育·美术', lit: '美育·文学', music: '文体·音乐', sport: '文体·体育' }[previewTrack]}（隐藏课题 {researchTopics.length} 个）· 点此退出</Text>
        </View>
      ) : null}

      <ScrollView scrollY className='main-scroll'>
        <View className='content-wrapper'>

          {/* 🌟 Hero 欢迎区：居中 + 纯净（无开发者口吻、无指标）
              点击整块进入「关于研迹」：公司简介、理念介绍与我们的主张 */}
          <View className='hero-header' onClick={() => safeNavigate('/pages/about/index')}>
            <Text className='hero-title'>{heroTitle}</Text>
            <Text className='hero-sub'>{heroSub}</Text>
            <Text className='hero-more'>{lang === 'en' ? 'About GeoSparks ➔' : '了解研迹 · 公司简介与理念 ➔'}</Text>
          </View>

          {/* 课题大厅：整块卡片就是一个按钮，点任意处都进二级目录；箭头只是视觉提示。
              用户原话（2026-11-12）：「模块本身就是一个按钮，不是现在这样要点击箭头才行」。 */}
          <View className='home-library' hoverClass='home-library-active' onClick={() => setShowTopicHall(true)}>
            <View className='home-library-head'>
              <View>
                <Text className='home-library-eyebrow'>TOPIC HALL · 课题大厅</Text>
                <Text className='home-library-title'>课题大厅</Text>
              </View>
              <Text className='home-library-all'>全部课题 ➔</Text>
            </View>
            {!!dataError && (
              <View className='home-data-error'>
                <Text className='home-data-error-txt'>{dataError}</Text>
                <View className='home-retry' onClick={(e) => { e.stopPropagation(); reloadAll(hallTrack) }}>重新加载课题库</View>
              </View>
            )}
          </View>

          {/* 赛道预览条已移至顶栏正下方（见 hud-topbar 之后） */}

          {/* 🌟 轮播 Banner 专区：点击任意 Banner 直接联动打开对应课题详情 */}
          <Swiper
            className='hero-swiper'
            indicatorColor='rgba(34,211,238,0.25)'
            indicatorActiveColor='#22d3ee'
            circular
            indicatorDots
            autoplay
            interval={4500}
          >
            {displayedBanners.map((item, bIdx) => (
              <SwiperItem key={item.id} onClick={() => {
                const foundTopic = localizedTopics.find(tp => tp.id === item.targetTopicId) || localizedTopics[0]
                setSelectedTopic(foundTopic)
                setStep('detail')
              }}>
                <View className={`banner-card ${item.bgClass}`}>
                  <Image className='banner-bg' src={item.coverImg || item.imageUrl} mode='aspectFill' />
                  <View className='banner-shade'></View>
                  <View className='banner-content'>
                    <View className='banner-header'>
                      <Text className='tag'>{item.tag}</Text>
                      <Text className='badge'>{item.badge || `${bIdx + 1} / ${displayedBanners.length}`}</Text>
                    </View>
                    <Text className='category'>{item.category}</Text>
                    <Text className='title'>{item.title}</Text>
                    <Text className='subtitle'>{item.subtitle}</Text>
                  </View>
                  <View className='banner-footer'>
                    <Text className='overlay-tip'>{t('bannerCta')}</Text>
                  </View>
                </View>
              </SwiperItem>
            ))}
          </Swiper>

          {/* 旧四宫格入口已从首页撤下。它们本来就是做题链路里的环节：物料→制作、签字人→签字、
              培养→出口、影像→留痕，各自在对应用户流程里自然出现，不必在首页单独成模块。 */}

          {/* 硬核科技频道：科普短视频 */}
          <View className='module-head'>
            <Text className='module-title'>硬核科技频道</Text>
          </View>
          <DouyinFeed
            videos={filteredVideoFeed}
            activeCategory={videoCategory}
            onCategory={(key) => setVideoCategory(key)}
            onOpenFullscreen={() => { setCurrentVideoIndex(0); setShowFeedPlayer(true) }}
            onPublish={handlePublishVideo}
            publishing={publishing}
          />
        </View>
      </ScrollView>

      {/* 🌟 研迹企业 VI：点击顶栏品牌呼出的公司简介与宣传片 */}
      {showBrandIntro && (
        <View className='modal-overlay' onClick={() => setShowBrandIntro(false)}>
          <View className='modal-box' onClick={(e) => e.stopPropagation()}>
            <Text className='modal-title'>{t('aboutTitle')}</Text>

            <View className='modal-section'>
              <Text className='label'>{t('aboutCoreLabel')}</Text>
              <Text className='val'>{t('aboutCoreText')}</Text>
            </View>

            <View className='modal-section' style={{ marginTop: '16rpx' }}>
              <Text className='label'>{t('aboutVideoLabel')}</Text>
              <Video
                src='https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
                style={{ width: '100%', height: '280rpx', borderRadius: '12rpx', marginTop: '10rpx' }}
                controls
                autoplay
              />
            </View>

            <View className='modal-actions' style={{ marginTop: '20rpx' }}>
              <Button className='btn-primary' onClick={() => setShowBrandIntro(false)}>{t('aboutClose')}</Button>
            </View>
          </View>
        </View>
      )}

      {/* 🌟 全屏沉浸播放器：带有左上角明显的返回键和首页键 */}
      {showFeedPlayer && (
        <View className='fullscreen-feed-player'>
          <View className='feed-header'>
            <View className='player-left-actions'>
              <View className='back-btn' onClick={() => setShowFeedPlayer(false)}>{t('fpBack')}</View>
              <View className='home-back-btn' onClick={closeVideoPlayerToHome}>{t('fpHome')}</View>
            </View>

            <ScrollView scrollX className='feed-category-scroll' scrollWithAnimation>
              <View className='feed-category-row'>
                <Text className={`feed-cat-item ${videoCategory === 'all' ? 'active' : ''}`} onClick={() => setVideoCategory('all')}>{t('fpCatAll')}</Text>
                {VIDEO_CHANNELS.map(c => (
                  <Text key={c.key} className={`feed-cat-item ${videoCategory === c.key ? 'active' : ''}`} onClick={() => setVideoCategory(c.key)}>
                    {lang === 'en' ? c.nameEn : c.name}
                  </Text>
                ))}
              </View>
            </ScrollView>
          </View>

          <Swiper
            className='vertical-video-swiper'
            vertical
            current={currentVideoIndex}
            onChange={(e) => setCurrentVideoIndex(e.detail.current)}
          >
            {filteredVideoFeed.map((item, idx) => (
              <SwiperItem key={item.id} className='video-swiper-item'>
                <Swiper className='horizontal-action-swiper' circular={false}>

                  {/* 第一屏：纯净清屏模式 */}
                  <SwiperItem className='h-swiper-pane'>
                    <View className='video-wrapper'>
                      <Video src={item.videoUrl} className='full-video' autoplay={idx === currentVideoIndex} loop controls={false} objectFit='cover' />
                    </View>
                  </SwiperItem>

                  {/* 第二屏：主视频画面与信息 */}
                  <SwiperItem className='h-swiper-pane'>
                    <View className='video-wrapper'>
                      <Video src={item.videoUrl} className='full-video' autoplay={idx === currentVideoIndex} loop controls={false} objectFit='cover' />

                      <View className='video-overlay-bottom'>
                        <Text className='v-author-tag'>[{item.categoryName}] {item.author}</Text>
                        <Text className='v-title-text'>{item.title}</Text>
                      </View>

                      <View className='video-overlay-right'>
                        <View className='action-btn' onClick={() => Taro.showToast({ title: t('fpLikeOk'), icon: 'success' })}>
                          <Text className='icon'>❤️</Text>
                          <Text className='num'>{item.likes}</Text>
                        </View>
                      </View>
                    </View>
                  </SwiperItem>

                  {/* 第三屏：留言互动面板 */}
                  <SwiperItem className='h-swiper-pane comment-pane-bg'>
                    <View className='comment-container'>
                      <Text className='comment-header-title'>{t('fpCommentTitle')}</Text>
                      <ScrollView scrollY className='comment-scroll-list'>
                        {localizedComments.map(c => (
                          <View key={c.id} className='comment-item'>
                            <Text className='c-user'>{c.user}：</Text>
                            <Text className='c-text'>{c.text}</Text>
                          </View>
                        ))}
                      </ScrollView>
                      <View className='comment-input-box'>
                        <Input
                          className='c-input'
                          value={commentText}
                          onInput={(e) => setCommentText(e.detail.value)}
                          placeholder={t('fpPlaceholder')}
                        />
                        <Button className='c-send-btn' onClick={handleSendComment}>{t('fpSend')}</Button>
                      </View>
                    </View>
                  </SwiperItem>

                </Swiper>
              </SwiperItem>
            ))}
          </Swiper>
        </View>
      )}

      {/* 🌟 弹窗组件：课题大厅 */}
      {showTopicHall && (
        <View className='modal-overlay' onClick={() => setShowTopicHall(false)}>
          <View className='topic-hall-box' onClick={(e) => e.stopPropagation()}>
            <View className='hall-top-bar'>
              <Text className='hall-title'>{t('hallTitle')}</Text>
              <Text className='close-icon' onClick={() => setShowTopicHall(false)}>✕</Text>
            </View>

            {/* 🛍 网店式筛选：难度 × 方向 */}
            <View className='hall-filter-bar'>
              <View className='hall-filter-row'>
                <Text className='hall-filter-label'>难度</Text>
                {[['', '全部'], ['1', 'L1 启蒙'], ['2', 'L2 探索'], ['3', 'L3 前沿']].map(([v, label]) => (
                  <Text key={v} className={`hall-filter-chip ${hallLevel === v ? 'active' : ''}`} onClick={() => setHallLevel(v)}>{label}</Text>
                ))}
              </View>
              <View className='hall-filter-row'>
                <Text className='hall-filter-label'>方向</Text>
                {[['', '全部'], ['basic', '基础学科'], ['applied', '科研转化'], ['frontier', '未来前沿']].map(([v, label]) => (
                  <Text key={v} className={`hall-filter-chip ${hallDomain === v ? 'active' : ''}`} onClick={() => setHallDomain(v)}>{label}</Text>
                ))}
              </View>
              <Text className='hall-filter-count'>当前筛选 {filteredTopics.length} 题 / 本赛道 {localizedTopics.length} 题 / 全库 {libraryTotal || localizedTopics.length} 题</Text>
            </View>

            <ScrollView scrollY className='hall-scroll-list'>
              {filteredTopics.length === 0 ? (
                <View className='hall-empty'>
                  <Text className='hall-empty-icon'>🔍</Text>
                  <Text className='hall-empty-title'>该组合暂无课题</Text>
                  <Text className='hall-empty-sub'>换个难度或方向看看</Text>
                  <Text className='hall-empty-reset' onClick={() => { setHallLevel(''); setHallDomain(''); }}>一键重置筛选</Text>
                </View>
              ) : filteredTopics.map(topic => (
                <View key={topic.id} className='topic-card' onClick={() => {
                  setFromHall(true)
                  setSelectedTopic(topic)
                  setStep('detail')
                  setShowTopicHall(false)
                }}>
                  <View className='card-top'>
                    {/* 后端课题只有 domain / summary / duration，没有 category / description / mentor。
                        旧版直接渲染这三个不存在的字段：分类标签空白、导师位置显示 undefined。 */}
                    <Text className='category-tag'>{DOMAIN_NAMES[topic.domain] || topic.direction || '课题'}</Text>
                    {topic.level ? <Text className='hall-level-badge'>{LEVEL_NAMES[Number(topic.level)] || `L${topic.level}`}</Text> : null}
                    <Text className='price-tag'>¥{topic.price}</Text>
                  </View>
                  <Text className='topic-title'>{topic.title}</Text>
                  <Text className='topic-desc'>{topic.summary || topic.direction || ''}</Text>
                  <View className='card-footer' style={{ marginTop: '12rpx', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: '18rpx', color: '#64748b' }}>家庭场地独立完成 · {topic.duration || '周期见详情'}</Text>
                    <Text style={{ fontSize: '20rpx', color: '#22d3ee', fontWeight: 'bold' }}>{t('viewDetail')}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      )}

      {/* 🌟 核心下钻闭环：点击任意课题或 Banner 后的详情弹窗 */}
      {selectedTopic && (() => {
        const shownTopic = localizeTopic(selectedTopic, lang) || selectedTopic;
        return (
        <View className='modal-overlay' onClick={closeDetail}>
          <View className='modal-box' onClick={(e) => e.stopPropagation()} style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
            <View style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #1e293b', paddingBottom: '16rpx', marginBottom: '16rpx' }}>
              <Text className='modal-title' style={{ fontSize: '28rpx', color: '#22d3ee', margin: 0 }}>{t('detailTitle')}</Text>
              <View style={{ display: 'flex', alignItems: 'center', gap: '18rpx' }}>
                {fromHall ? <Text style={{ fontSize: '22rpx', color: '#22d3ee' }} onClick={closeDetail}>← 返回大厅</Text> : null}
                <Text className='close-icon' onClick={closeDetail} style={{ fontSize: '32rpx', color: '#94a3b8' }}>✕</Text>
              </View>
            </View>

            <ScrollView scrollY style={{ flex: 1, paddingRight: '6rpx' }}>
              <Text className='val' style={{ fontWeight: 'bold', fontSize: '26rpx', color: '#f8fafc', marginBottom: '8rpx', display: 'block' }}>{shownTopic.title}</Text>
              <Text className='val' style={{ fontSize: '20rpx', color: '#94a3b8', marginBottom: '20rpx', display: 'block' }}>{shownTopic.description || shownTopic.direction || ''}</Text>

              {/* 「节点导师与硬件支撑」是内部标注，对用户顺着题目做题没有作用，已整块删除。 */}

              {/* 📦 物料与设备：确认选题前先看要准备什么 */}
              {(materialMap[shownTopic.id] || []).length > 0 && (
                <View style={{ background: '#0b0f19', padding: '16rpx', borderRadius: '12rpx', border: '1px solid rgba(251, 191, 36, 0.35)', marginBottom: '20rpx' }}>
                  <Text style={{ fontSize: '22rpx', color: '#fbbf24', fontWeight: 'bold', display: 'block', marginBottom: '10rpx' }}>{t('matEstimate')}</Text>
                  {materialMap[shownTopic.id].map((m: any, mi: number) => (
                    <Text key={mi} style={{ fontSize: '20rpx', color: '#cbd5e1', display: 'block', marginTop: '4rpx' }}>• {m.keyword} {m.qty || ''} <Text style={{ color: '#34d399' }}>{m.price || ''}</Text></Text>
                  ))}
                  {/* 只进「本课题」的完整清单：把课题 id 带过去，采购页据此只渲染这一项并默认展开。
                      以前不带参数直接落整体采购清单，用户点进来看到的是全部课题列表（逻辑错误）。 */}
                  <Text style={{ fontSize: '20rpx', color: '#22d3ee', display: 'block', marginTop: '10rpx' }} onClick={() => safeNavigate(`/pages/procurement/index?topicId=${encodeURIComponent(String(shownTopic.id || selectedTopic.id || ''))}`)}>{t('matFullList')}</Text>
                </View>
              )}

              <Text style={{ fontSize: '24rpx', fontWeight: 'bold', color: '#f59e0b', marginBottom: '12rpx', display: 'block' }}>{t('stageDirs')}</Text>

              {shownTopic.children && shownTopic.children.map((stepItem: any, idx: number) => (
                <View key={stepItem.stepId} style={{ background: '#121826', padding: '16rpx', borderRadius: '10rpx', border: '1px solid #1e293b', marginBottom: '12rpx', display: 'flex', gap: '16rpx', alignItems: 'flex-start' }} onClick={() => handleStartResearch(idx + 1)}>
                  <View style={{ width: '36rpx', height: '36rpx', background: '#0891b2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20rpx', fontWeight: 'bold', color: '#fff', flexShrink: 0 }}>{idx + 1}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: '22rpx', fontWeight: 'bold', color: '#f8fafc', display: 'block', marginBottom: '4rpx' }}>{stepItem.title}</Text>
                    <Text style={{ fontSize: '20rpx', color: '#94a3b8', lineHeight: '1.4', display: 'block' }}>{stepItem.desc}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>

            <View className='modal-actions' style={{ marginTop: '16rpx' }}>
              <Button className='btn-primary' disabled={confirmingTopic} onClick={handleConfirmTopic}>{confirmingTopic ? t('confirmingTopic') : `${t('confirmTopic')} (${shownTopic.price})`}</Button>
              <Button className='btn-close' onClick={() => setSelectedTopic(null)} style={{ marginTop: '10rpx' }}>{t('goBack')}</Button>
            </View>
          </View>
        </View>
        );
      })()}
    </View>
  )
}
