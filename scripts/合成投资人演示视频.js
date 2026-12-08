#!/usr/bin/env node
/**
 * 研迹投资人演示视频合成（方案 A：真实界面 + 口播 + 字幕，零 AI 积分）
 * 字幕改由 Chrome 无头渲染烘进底图（沙箱屏蔽了系统字体，ffmpeg drawtext 不可用）
 * 输出：output/研迹_投资人演示.mp4（1080x1920 竖屏，约 100 秒）
 */
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const FFMPEG = path.join(__dirname, '..', 'node_modules', '@ffmpeg-installer', 'darwin-arm64', 'ffmpeg')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DIR = path.join(__dirname, '..', 'output', 'video-shots')
const OUT = path.join(__dirname, '..', 'output', '研迹_投资人演示.mp4')

// [画面, 音频, 字幕] —— 13 段全模块版
const SEGMENTS = [
  ['01-home.png', 's1.aiff', '我们要做什么：孩子成果的可信档案'],
  ['02-hall.png', 's2.aiff', '像逛网店一样选课题（难度×方向）'],
  ['04-detail.png', 's3.aiff', '阶段化推进 · 物料自购 · 全程留痕'],
  ['05-workbench.png', 's8.aiff', '做题工作台 · 实验计划自动生成'],
  ['05b-stages.png', 's9.aiff', '拍照留痕带时间戳 · 一键导出防伪档案'],
  ['06-expert.png', 's10.aiff', '科学家/博士背书 · 分成自动结算 T+3'],
  ['07-procurement.png', 's11.aiff', '物料透明采购 · 平台一分钱不加价'],
  ['08-market.png', 's12.aiff', '成果市集 · 让作品产生真实收入'],
  ['09-profile.png', 's13.aiff', '三端角色：学生家长 · 专家 · 企业机构'],
  ['10-verify.png', 's4.aiff', '扫码验真 · 整链校验 · 未被篡改'],
  ['slide-s1.png', 's5.aiff', '商业模式：家长付费 · 专家分成 · 平台沉淀'],
  ['slide-s2.png', 's6.aiff', '盈利四维度：服务费/转化分成/机构订阅/验真'],
  ['slide-s3.png', 's7.aiff', '研迹 · 让每个孩子的真实努力被看见'],
]

const sh = (args) => execFileSync(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] })

// 读音频时长（故意不给出 output，ffmpeg 会 exit 1 并在 stderr 打印 Duration）
const audioDur = (f) => {
  try { sh(['-i', f]) } catch (e) {
    const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(e.stderr.toString())
    if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3]
  }
  throw new Error('无法读取时长: ' + f)
}

// 1. 生成统一画布底图（截图→模糊背景+居中前景；slide 已是 1080x1920 直接复制）
const stills = []
for (const [img] of SEGMENTS) {
  const src = path.join(DIR, img)
  const still = path.join(DIR, 'still-' + img)
  if (img.startsWith('slide-')) fs.copyFileSync(src, still)
  else sh(['-y', '-i', src, '-filter_complex',
    'split[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:2[bgk];[fg]scale=-2:1920[fgk];[bgk][fgk]overlay=(W-w)/2:0',
    '-frames:v', '1', still])
  stills.push(still)
}
console.log('底图完成', stills.length)

// 2. Chrome 无头把字幕烘进底图 → final-i.png
const finals = []
SEGMENTS.forEach(([img, , caption], i) => {
  const stillUrl = 'file://' + encodeURI(stills[i])
  const html = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;width:1080px;height:1920px;overflow:hidden}
img{position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover}
.cap{position:absolute;left:60px;right:60px;bottom:170px;text-align:center;
font-family:-apple-system,'PingFang SC','Hiragino Sans GB',sans-serif;font-size:44px;font-weight:600;
color:#fff;background:rgba(0,0,0,.55);border-radius:24px;padding:26px 30px;line-height:1.5}</style>
<img src="${stillUrl}">${i === 0 ? '<div style="position:absolute;left:54.5%;width:43%;top:63.2%;height:8.2%;backdrop-filter:blur(16px);border-radius:16px"></div>' : ''}<div class="cap">${caption}</div>`
  const htmlPath = path.join(DIR, `sub-${i}.html`)
  fs.writeFileSync(htmlPath, html)
  const finalPng = path.join(DIR, `final-${i}.png`)
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--window-size=1080,1920', '--screenshot=' + finalPng, 'file://' + encodeURI(htmlPath)],
    { stdio: ['ignore', 'ignore', 'ignore'] })
  if (!fs.existsSync(finalPng) || fs.statSync(finalPng).size < 10000) throw new Error('字幕图失败: ' + i)
  finals.push(finalPng)
})
console.log('字幕烘制完成', finals.length)

// 3. 逐段合成（Ken Burns + 口播；字幕已在底图里）
const parts = []
SEGMENTS.forEach(([, tts], i) => {
  const dur = +(audioDur(path.join(DIR, 'tts', tts)) + 1.0).toFixed(2)
  const frames = Math.round(dur * 30)
  const part = path.join(DIR, `part-${i}.mp4`)
  sh(['-y',
    '-loop', '1', '-i', finals[i],
    '-i', path.join(DIR, 'tts', tts),
    '-filter_complex',
    `[0:v]zoompan=z='min(1+0.00045*on,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30,format=yuv420p[v];[1:a]aresample=44100,apad=pad_dur=1.0[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(dur),
    '-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', '-b:a', '128k', part])
  parts.push(part)
  console.log(`✓ 段 ${i + 1}/${SEGMENTS.length} ${dur}s`)
})

// 4. 拼接 + 首尾淡入淡出
const listFile = path.join(DIR, 'concat.txt')
fs.writeFileSync(listFile, parts.map(p => `file '${p}'`).join('\n'))
const concatTmp = path.join(DIR, 'concat.mp4')
sh(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', concatTmp])
const total = +(audioDur(concatTmp)).toFixed(2)
sh(['-y', '-i', concatTmp,
  '-vf', 'fade=t=in:st=0:d=0.8,fade=t=out:st=' + (total - 1) + ':d=1',
  '-af', 'afade=t=out:st=' + (total - 1.2) + ':d=1.2',
  '-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', '-b:a', '128k', OUT])
fs.unlinkSync(concatTmp)
console.log('完成 →', OUT, `总时长 ${total}s`)
