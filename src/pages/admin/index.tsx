import React, { useState } from 'react'
import { View, Text, Input, Button, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { ENABLE_ADMIN, ADMIN_DEV_KEY } from '../../config/flags'
import { researchTopics } from '../../mock/indexData'
import { labxBridge } from '../../config/labxchangeBridge'
import './index.scss'

// ------------------------------------------------------------------------
// 🔒 内部资源库（仅后台可见，学生/家长/作者端一律不展示任何来源）
// 预习资源链接（mock/indexData warmup）+ 题库渠道检索入口（labxchangeBridge）
// 运营用法：给学员发资料时从这里复制链接，或按检索词在渠道站内搜索后手动整理
// ------------------------------------------------------------------------
// ------------------------------------------------------------------------
// 🧪 全流程演示舱入口（从首页移入：商业闭环是机密，仅运营者自用）
// ------------------------------------------------------------------------
function FlowDemoEntry() {
  return (
    <View
      onClick={() => Taro.navigateTo({ url: '/pages/flow-demo/index', fail: () => Taro.showToast({ title: '打开失败，请重试', icon: 'none' }) })}
      style={{ marginTop: '32rpx', background: 'linear-gradient(135deg, rgba(139,92,246,0.18), rgba(34,211,238,0.10))', border: '1px solid rgba(139,92,246,0.5)', borderRadius: '16rpx', padding: '22rpx' }}
    >
      <Text style={{ fontSize: '24rpx', fontWeight: '800', color: '#fff', display: 'block' }}>🧪 全流程演示舱（仅运营者）</Text>
      <Text style={{ fontSize: '18rpx', color: '#a5b4fc', display: 'block', marginTop: '6rpx' }}>联调工具：选题→留痕→AI 预审→付费→背书→分佣→转化 一键跑通</Text>
    </View>
  )
}

function ResourceLibrary() {
  const copy = (url: string) => {
    Taro.setClipboardData({ data: url, success: () => Taro.showToast({ title: '链接已复制', icon: 'none' }) })
  }
  const topicsWithWarmup = (researchTopics as any[]).filter(t => (t.warmup || []).length > 0)
  return (
    <View style={{ marginTop: '32rpx' }}>
      <Text style={{ fontSize: '24rpx', fontWeight: '800', color: '#f0b429', marginBottom: '12rpx', display: 'block' }}>
        🔒 内部资源库（仅后台可见 · 对外绝不展示来源）
      </Text>
      <Text style={{ fontSize: '18rpx', color: '#64748b', marginBottom: '16rpx', display: 'block' }}>
        用途：课题预习资源直链 + 题库渠道检索词。发给学员时请以“研迹配套资料”名义发送，不提及渠道来源。
      </Text>
      {topicsWithWarmup.map(t => (
        <View key={t.id} style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '16rpx', padding: '20rpx', marginBottom: '16rpx' }}>
          <Text style={{ fontSize: '22rpx', fontWeight: 'bold', color: '#fff', display: 'block', marginBottom: '10rpx' }}>
            {t.id} {t.title}
          </Text>
          {(t.warmup || []).map((w: any, i: number) => (
            <View key={i} onClick={() => copy(w.url)} style={{ padding: '10rpx 12rpx', background: '#0b0f19', borderRadius: '8rpx', marginBottom: '8rpx' }}>
              <Text style={{ fontSize: '20rpx', color: '#38bdf8', display: 'block' }}>📎 {w.title}（点击复制）</Text>
              {w.forStep ? <Text style={{ fontSize: '16rpx', color: '#64748b' }}>阶段：{w.forStep}</Text> : null}
            </View>
          ))}
          {(labxBridge as any)[t.id]?.length ? (
            <View style={{ marginTop: '8rpx', paddingTop: '8rpx', borderTop: '1px dashed #1e293b' }}>
              <Text style={{ fontSize: '18rpx', color: '#f59e0b', display: 'block', marginBottom: '6rpx' }}>题库渠道检索词（运营手动检索）：</Text>
              {(labxBridge as any)[t.id].map((it: any, i: number) => (
                <Text key={i} style={{ fontSize: '18rpx', color: '#94a3b8', display: 'block' }}>· {it.keyword}</Text>
              ))}
            </View>
          ) : null}
        </View>
      ))}
    </View>
  )
}

// ------------------------------------------------------------------------
// 🌐 后端接口配置与开关中心
// ------------------------------------------------------------------------
const API_CONFIG = {
  // 🔴 当前为 false：走前端智能 Mock 逻辑（模拟器可直接演示交互）
  // 🟢 改为 true 后：将正式向后端网关发起真实的 Taro.request 请求
  USE_REAL_BACKEND: false,

  // 后端 API 根路径（由 config/index.js defineConstants 注入，构建时可用环境变量覆盖）
  BASE_URL: API_BASE_URL
}

export default function AdminIndex() {
  const [keyInput, setKeyInput] = useState('')
  const [isUnlocked, setIsUnlocked] = useState(false)
  
  const [activeAgent, setActiveAgent] = useState(null)
  const [inputMessage, setInputMessage] = useState('')
  const [isSending, setIsSending] = useState(false)

  // 🌟 5大核心 Agent 助手矩阵
  const [agentList, setAgentList] = useState([
    {
      id: 'agent-0',
      name: 'GeoSparks 全局多 Agent 调度中枢',
      status: '运行中',
      role: '负责统筹管理全平台各实验节点与数据流向',
      chatHistory: [
        { sender: 'system', text: '调度中枢已就绪。后端 API 网关已预留，随时可切换生产环境。' }
      ]
    },
    {
      id: 'agent-1',
      name: 'PDL 课题推荐 Agent',
      status: '运行中',
      role: '自动匹配学员学术背景并推荐课题方案',
      chatHistory: [
        { sender: 'system', text: 'PDL 课题引擎已启动。请输入学员年级或兴趣方向（如：高二、具身智能）。' }
      ]
    },
    {
      id: 'agent-2',
      name: '1688 物料 BOM 解析 Agent',
      status: '运行中',
      role: '自动提取硬件清单并检索最优采购节点',
      chatHistory: [
        { sender: 'system', text: '1688 供应链 Agent 准备就绪。请发送硬件清单或物料需求。' }
      ]
    },
    {
      id: 'agent-3',
      name: '强基 Portfolio 生成 Agent',
      status: '待命',
      role: '一键把实验过程导出为国家软著与排版材料',
      chatHistory: [
        { sender: 'system', text: 'Portfolio 导师 Agent 待命中。随时可以为您生成强基履历材料。' }
      ]
    },
    {
      id: 'agent-4',
      name: '导师节点调度 Agent',
      status: '运行中',
      role: '对接中科院/清华导师时间窗口与专家认证',
      chatHistory: [
        { sender: 'system', text: '专家节点联络中枢已上线。请问需要预约哪位研究员的学术答疑？' }
      ]
    }
  ])

  const handleUnlock = () => {
    if (!ENABLE_ADMIN) {
      Taro.showToast({ title: '后台仅限开发环境使用', icon: 'none' })
      return
    }
    if (keyInput === ADMIN_DEV_KEY) {
      setIsUnlocked(true)
      Taro.showToast({ title: '开发环境:已进入', icon: 'success' })
    } else {
      Taro.showToast({ title: '密钥不正确', icon: 'none' })
    }
  }

  const handleBackToFront = () => {
    Taro.navigateBack().catch(() => {
      Taro.reLaunch({ url: '/pages/index/index' }).catch(() => {
        Taro.navigateTo({ url: '/pages/index/index' })
      })
    })
  }

  // 🌟 核心：发送指令函数
  const handleSendMessage = async () => {
    if (!inputMessage.trim() || !activeAgent || isSending) return

    const userText = inputMessage
    const updatedHistory = [...activeAgent.chatHistory, { sender: 'user', text: userText }]
    
    const tempAgent = { ...activeAgent, chatHistory: updatedHistory }
    setActiveAgent(tempAgent)
    setInputMessage('')
    setIsSending(true)

    let replyText = ''

    try {
      if (API_CONFIG.USE_REAL_BACKEND) {
        // ==========================================
        // 🌐 真实后端 API 请求逻辑（无语法错误）
        // ==========================================
        const res = await Taro.request({
          url: `${API_CONFIG.BASE_URL}/agents/chat`,
          method: 'POST',
          header: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + (Taro.getStorageSync('adminToken') || '')
          },
          data: {
            agentId: activeAgent.id,
            founderInput: userText,
            contextHistory: updatedHistory
          }
        })

        if (res.statusCode === 200 && res.data && res.data.code === 200) {
          replyText = res.data.data.reply
        } else {
          replyText = '【后端集群响应异常】请检查服务器网关配置。'
        }
      } else {
        // ==========================================
        // 🤖 前端智能 Mock 降级逻辑
        // ==========================================
        await new Promise(resolve => setTimeout(resolve, 600))

        replyText = `收到您的指令：“${userText}”。正在调用研迹底层模型进行实时计算与多维解析...`
        if (activeAgent.id === 'agent-1') {
          replyText = `【PDL课题分析】已为您匹配到高阶嵌入式与树莓派视觉避障课题，建议优先参考硬件BOM清单。`
        } else if (activeAgent.id === 'agent-2') {
          replyText = `【1688物料检索】已成功锁定源头供应商，BMS电池组与ESP32-S3模组库存充足，支持一件代发。`
        } else if (activeAgent.id === 'agent-3') {
          replyText = `【Portfolio生成】实验数据打包完毕，已自动排版并生成符合强基要求的软著前30页源码大纲。`
        } else if (activeAgent.id === 'agent-4') {
          replyText = `【导师节点对接】中科院自动化所王研究员本周六下午有 30 分钟学术连线窗口，已为您发送预约提醒。`
        }
      }
    } catch (error) {
      console.error('API Request Error:', error)
      replyText = '【网络连接失败】无法触达研迹后端服务集群，请稍后再试。'
    } finally {
      setIsSending(false)
    }

    const finalHistory = [...updatedHistory, { sender: 'agent', text: replyText }]
    const finalAgent = { ...activeAgent, chatHistory: finalHistory }
    setActiveAgent(finalAgent)
    setAgentList(agentList.map(a => a.id === finalAgent.id ? finalAgent : a))
  }

  if (!ENABLE_ADMIN) {
    return (
      <View style={{ minHeight: '100vh', background: '#030712', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '30rpx' }}>
        <Text style={{ color: '#94a3b8', fontSize: '26rpx' }}>该页面暂未开放</Text>
        <Button style={{ marginTop: '30rpx' }} onClick={handleBackToFront}>返回</Button>
      </View>
    )
  }

  if (!isUnlocked) {
    return (
      <View className='admin-login-container' style={{ minHeight: '100vh', background: '#030712', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '30rpx' }}>
        <View style={{ width: '100%', background: '#0f172a', border: '1px solid #1e293b', borderRadius: '24rpx', padding: '40rpx 30rpx', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '20rpx', textAlign: 'center' }}>
          <Text style={{ fontSize: '32rpx', fontWeight: '800', color: '#38bdf8' }}>🔒 ADMIN SECTOR 00</Text>
          <Text style={{ fontSize: '20rpx', color: '#94a3b8' }}>GeoSparks Studio 多 Agent 运维指挥舱</Text>

          <Input
            style={{ background: '#0b0f19', border: '1px solid #334155', borderRadius: '12rpx', height: '80rpx', color: '#ffffff', padding: '0 24rpx', fontSize: '24rpx', marginTop: '20rpx' }}
            password
            placeholder='请输入开发密钥(仅开发环境可用)'
            value={keyInput}
            onInput={(e) => setKeyInput(e.detail.value)}
          />

          <Button
            style={{ background: '#0284c7', color: '#ffffff', fontWeight: 'bold', fontSize: '26rpx', height: '84rpx', lineHeight: '84rpx', borderRadius: '12rpx', marginTop: '10rpx' }}
            onClick={handleUnlock}
          >
            解除隔离并进入指挥舱
          </Button>

          <Button
            style={{ background: 'transparent', color: '#64748b', fontSize: '22rpx', border: 'none' }}
            onClick={handleBackToFront}
          >
            返回前端
          </Button>
        </View>
      </View>
    )
  }

  if (activeAgent) {
    return (
      <View style={{ minHeight: '100vh', background: '#030712', color: '#f8fafc', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
        <View style={{ padding: '40rpx 24rpx 20rpx 24rpx', background: '#0f172a', borderBottom: '1px solid #1e293b', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ display: 'flex', alignItems: 'center', gap: '12rpx' }}>
            <Button style={{ background: '#1e293b', color: '#38bdf8', fontSize: '20rpx', padding: '0 16rpx', height: '50rpx', lineHeight: '50rpx', borderRadius: '8rpx', margin: 0 }} onClick={() => setActiveAgent(null)}>
              ← 返回列表
            </Button>
            <View>
              <Text style={{ fontSize: '24rpx', fontWeight: '800', color: '#ffffff', display: 'block' }}>{activeAgent.name}</Text>
              <Text style={{ fontSize: '16rpx', color: '#10b981' }}>● 状态: {activeAgent.status} {API_CONFIG.USE_REAL_BACKEND ? '[API实联]' : '[Mock模拟]'}</Text>
            </View>
          </View>
        </View>

        <ScrollView scrollY style={{ flex: 1, padding: '24rpx', boxSizing: 'border-box', maxHeight: 'calc(100vh - 220rpx)' }}>
          {activeAgent.chatHistory.map((msg, idx) => (
            <View key={idx} style={{ marginBottom: '20rpx', display: 'flex', flexDirection: 'column', alignItems: msg.sender === 'user' ? 'flex-end' : 'flex-start' }}>
              <Text style={{ fontSize: '16rpx', color: '#64748b', marginBottom: '4rpx' }}>{msg.sender === 'user' ? '我 (Founder)' : activeAgent.name}</Text>
              <View style={{ maxWidth: '80%', background: msg.sender === 'user' ? '#0284c7' : '#1e293b', color: '#fff', padding: '16rpx 20rpx', borderRadius: '14rpx', fontSize: '22rpx', lineHeight: '1.4' }}>
                {msg.text}
              </View>
            </View>
          ))}
          {isSending && (
            <View style={{ marginBottom: '20rpx', display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              <Text style={{ fontSize: '16rpx', color: '#64748b', marginBottom: '4rpx' }}>{activeAgent.name}</Text>
              <View style={{ background: '#1e293b', color: '#38bdf8', padding: '16rpx 20rpx', borderRadius: '14rpx', fontSize: '20rpx' }}>
                正在思考与调用底层算力...
              </View>
            </View>
          )}
        </ScrollView>

        <View style={{ padding: '16rpx 24rpx', background: '#0f172a', borderTop: '1px solid #1e293b', display: 'flex', gap: '12rpx', alignItems: 'center' }}>
          <Input
            style={{ flex: 1, background: '#0b0f19', border: '1px solid #334155', borderRadius: '8rpx', height: '70rpx', padding: '0 16rpx', fontSize: '22rpx', color: '#fff' }}
            placeholder={`向 ${activeAgent.name} 下达指令...`}
            value={inputMessage}
            onInput={(e) => setInputMessage(e.detail.value)}
            confirmType='send'
            onConfirm={handleSendMessage}
          />
          <Button style={{ background: '#0284c7', color: '#fff', fontSize: '22rpx', height: '70rpx', lineHeight: '70rpx', padding: '0 24rpx', borderRadius: '8rpx', margin: 0 }} onClick={handleSendMessage}>
            发送
          </Button>
        </View>
      </View>
    )
  }

  return (
    <View style={{ minHeight: '100vh', background: '#030712', color: '#f8fafc', padding: '30rpx 24rpx', boxSizing: 'border-box' }}>
      <View style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '20rpx', borderBottom: '1px solid #1e293b' }}>
        <View>
          <Text style={{ fontSize: '28rpx', fontWeight: '800', color: '#38bdf8' }}>🤖 AGENT CONTROL CENTER</Text>
          <Text style={{ fontSize: '18rpx', color: '#10b981', display: 'block', marginTop: '4rpx' }}>● 研迹中央集群：5大核心 Agent 就绪</Text>
        </View>
        <Button style={{ background: '#1e293b', color: '#94a3b8', fontSize: '20rpx', padding: '0 20rpx', height: '56rpx', lineHeight: '56rpx', borderRadius: '8rpx', margin: 0 }} onClick={handleBackToFront}>
          退出后台
        </Button>
      </View>

      <View style={{ marginTop: '24rpx' }}>
        <Text style={{ fontSize: '24rpx', fontWeight: '800', color: '#f59e0b', marginBottom: '16rpx', display: 'block' }}>⚡ 研迹 Agent 助手矩阵 (5)</Text>

        <ScrollView scrollY style={{ maxHeight: 'calc(100vh - 200rpx)' }}>
          {agentList.map((agent) => (
            <View
              key={agent.id}
              onClick={() => setActiveAgent(agent)}
              style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '16rpx', padding: '24rpx', marginBottom: '20rpx' }}
            >
              <View style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8rpx' }}>
                <Text style={{ fontSize: '26rpx', fontWeight: '800', color: '#ffffff' }}>{agent.name}</Text>
                <Text style={{ fontSize: '18rpx', color: agent.status === '运行中' ? '#10b981' : '#f59e0b', background: agent.status === '运行中' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)', padding: '4rpx 12rpx', borderRadius: '20rpx', fontWeight: '700' }}>
                  {agent.status}
                </Text>
              </View>
              <Text style={{ fontSize: '20rpx', color: '#cbd5e1', lineHeight: '1.4', marginBottom: '12rpx', display: 'block' }}>{agent.role}</Text>
              <Text style={{ fontSize: '18rpx', color: '#38bdf8', fontWeight: 'bold' }}>💬 对话与下达指令 ➔</Text>
            </View>
          ))}

          <FlowDemoEntry />
          <ResourceLibrary />
        </ScrollView>
      </View>
    </View>
  )
}