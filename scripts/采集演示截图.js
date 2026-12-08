#!/usr/bin/env node
/**
 * 投资人演示视频·真实界面截图采集 V3（零依赖：Node 内置 WebSocket 直连 Chrome CDP）
 * 模块：首页/课题大厅/详情/工作台选题/阶段留痕/专家大厅/采购/市集/我的/验真
 * 输出：output/video-shots/*.png
 */
const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'http://127.0.0.1:10087'
const OUT = path.join(__dirname, '..', 'output', 'video-shots')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// ---- 极简 CDP 驱动 ----
async function launchChrome () {
  const proc = execFile(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=9333', '--user-data-dir=/tmp/chrome-cdp-capture', 'about:blank'])
  proc.stderr.on('data', () => {}) // 静默
  for (let i = 0; i < 30; i++) {
    await sleep(300)
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
      const page = list.find(t => t.type === 'page')
      if (page) return { proc, ws: page.webSocketDebuggerUrl }
    } catch {}
  }
  throw new Error('Chrome 调试端口未就绪')
}

function connect (url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let id = 0
    const pending = new Map()
    const events = []
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
      else if (m.method) events.push(m)
    }
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const mid = ++id
        pending.set(mid, (m) => m.error ? rej(new Error(method + ': ' + JSON.stringify(m.error))) : res(m.result))
        ws.send(JSON.stringify({ id: mid, method, params }))
      }),
      waitEvent: async (name, timeout = 15000) => {
        const t0 = Date.now()
        while (Date.now() - t0 < timeout) {
          const i = events.findIndex(e => e.method === name)
          if (i >= 0) return events.splice(i, 1)[0]
          await sleep(100)
        }
        return null
      },
      close: () => ws.close()
    })
    ws.onerror = reject
  })
}

;(async () => {
  // 0. 学生 token
  const loginRes = await fetch(`${BASE}/api/auth/dev-login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '演示学生', role: 'student' })
  })
  const login = await loginRes.json()
  if (!login.token) throw new Error('登录失败: ' + JSON.stringify(login))
  console.log('✓ 学生登录成功')

  const { proc, ws: wsUrl } = await launchChrome()
  const cdp = await connect(wsUrl)
  await cdp.send('Page.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride',
    { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  // 每次导航前注入 token
  await cdp.send('Page.addScriptToEvaluateOnNewDocument',
    { source: `localStorage.setItem('yj_token', ${JSON.stringify(login.token)})` })

  const nav = async (url) => {
    await cdp.send('Page.navigate', { url })
    await cdp.waitEvent('Page.loadEventFired', 20000)
    await sleep(2600) // 等数据与渲染
  }
  const shot = async (name) => {
    const { result, data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    if (!data) throw new Error(name + ' 截图失败: ' + JSON.stringify(result))
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'))
    console.log('✓', name)
  }
  const js = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr })).result?.value
  const clickText = (text) => js(`(() => {
    const el = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(text)})
    if (el) { el.click(); return true } return false
  })()`)

  // 1. 首页
  await nav(`${BASE}/#/pages/index/index`)
  await shot('01-home')

  // 2. 课题库大厅
  await clickText('进入课题库大厅')
  await sleep(1400)
  await shot('02-hall')

  // 3. 筛选效果
  await clickText('L1 启蒙')
  await sleep(900)
  await shot('03-hall-filter')

  // 4. 课题详情
  await js(`document.querySelector('.topic-card')?.click()`)
  await sleep(1400)
  await shot('04-detail')

  // 5. 工作台选题大厅
  await nav(`${BASE}/#/pages/research-trail/index`)
  await shot('05-workbench')

  // 6. 阶段推进 + 留痕
  await js(`document.querySelector('.pick-card')?.click()`)
  await sleep(3500)
  await shot('05b-stages')

  // 7. 专家大厅
  await nav(`${BASE}/#/pages/expert-hall/index`)
  await shot('06-expert')

  // 8. 采购清单
  await nav(`${BASE}/#/pages/procurement/index`)
  await shot('07-procurement')

  // 9. 成果市集
  await nav(`${BASE}/#/pages/marketplace/index`)
  await shot('08-market')

  // 10. 我的
  await nav(`${BASE}/#/pages/profile/index`)
  await shot('09-profile')

  // 11. 公开验真页
  await nav(`${BASE}/verify/EVID-13B6-A1FC`)
  await sleep(1500)
  await shot('10-verify')

  cdp.close()
  proc.kill()
  console.log('完成')
})().catch(e => { console.error('采集失败:', e.message); process.exit(1) })
