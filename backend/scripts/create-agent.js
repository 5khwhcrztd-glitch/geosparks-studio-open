#!/usr/bin/env node
// ============================================================================
// 运营侧：给地区销售代理 / 大V代理开一个独立账户
//
//   node backend/scripts/create-agent.js --name "成都宝妈" --type region --region 成都
//   node backend/scripts/create-agent.js --name "教育类大V" --type kol
//   node backend/scripts/create-agent.js --name "特殊代理" --rate 0.10   # 人工覆盖为统一 10%
//   node backend/scripts/create-agent.js --list
//
// rate 默认 0 = 按 config/pricing.js 的分品类 + 阶梯规则自动算（推荐）。
//
// 明文访问口令只在创建时打印一次，库里只存 sha256。
// 与之配套的 scene 交给小程序码生成接口（wxacode.getUnlimited）即可。
// ============================================================================
'use strict'
const { db } = require('../db')
const { AGENT_COMMISSION } = require('../config/pricing')
const { generateAgentCode, hashAccessCode } = require('../lib/attribution')

function parseArgs (argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (!k.startsWith('--')) continue
    const key = k.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) { out[key] = next; i++ }
    else out[key] = '1'
  }
  return out
}

const args = parseArgs(process.argv.slice(2))

if (args.list) {
  const rows = db.prepare(`
    SELECT a.code, a.name, a.type, a.region_label, a.rate, a.status,
      (SELECT COUNT(*) FROM agent_attributions t WHERE t.agent_id = a.id AND t.revoked_at IS NULL) AS customers
    FROM agents a ORDER BY a.id ASC
  `).all()
  console.log(JSON.stringify(rows, null, 2))
  process.exit(0)
}

const name = String(args.name || '').trim()
if (!name) {
  console.error('用法：node backend/scripts/create-agent.js --name "姓名" [--type region|kol] [--region 成都] [--rate 0.10] [--access-code XXXX] [--login-openid openid]')
  process.exit(1)
}
const type = args.type === 'region' ? 'region' : 'kol'
// 0 表示「按系统分品类规则」；显式 --rate 才写死统一比例
const rate = args.rate == null ? 0 : Number(args.rate)
if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) {
  console.error('佣金比例须在 0~0.5 之间')
  process.exit(1)
}
const region = String(args.region || '').trim() || null
const accessCode = String(args['access-code'] || '').trim() ||
  require('crypto').randomBytes(4).toString('hex').toUpperCase()
const loginOpenid = String(args['login-openid'] || '').trim() || null

let code = generateAgentCode(region)
for (let i = 0; i < 5 && db.prepare('SELECT id FROM agents WHERE code = ?').get(code); i++) {
  code = generateAgentCode(region)
}

const r = db.prepare(`
  INSERT INTO agents (code, name, type, region_label, rate, settlement_days, access_code_hash, login_openid, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(code, name, type, region, rate, AGENT_COMMISSION.settlementDays,
  hashAccessCode(accessCode), loginOpenid, Date.now())

const out = {
  id: Number(r.lastInsertRowid),
  code, name, type, regionLabel: region, rate,
  accessCode,
  scene: `${AGENT_COMMISSION.scenePrefix}${code}`,
  invitePath: `pages/index/index?a=${code}`,
  agentEntryPath: `pages/agent-portal/index?agent=1&a=${code}`,
  rateMode: rate > 0 ? `统一 ${(rate * 100).toFixed(0)}%` : '按系统分品类规则（课题盒 8% / 记录包 15% + 累计阶梯 + 学校团购加成）',
  note: '访问口令只显示这一次，请线下交给代理本人。地区只用于报备与仲裁，不参与计佣；导师服务单不计代理佣金。'
}
console.log(JSON.stringify(out, null, 2))
