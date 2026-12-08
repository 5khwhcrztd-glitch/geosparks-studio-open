#!/usr/bin/env node
// ============================================================================
// GeoSparks Studio（研迹）· 上线前预检
//
// 目的：把「不该进生产的东西」在上传前挡住。跑法：
//   node scripts/preflight-prod.js            # 检查 dist-weapp + 当前环境变量
//   node scripts/preflight-prod.js --env-only # 只检查环境变量（部署机上用）
//
// 检查项：
//   A. 包体：source map / 开发页 / 开发登录接口名 / 演示兜底数据 / 本地 API 地址
//   B. 环境：开发开关 / 密钥占位符 / 公网地址 / PDF 字体许可
//   C. 数据：课题 / 交付物目录 / 采购清单 / 英文层 / 硬件字段 五表一致
//
// 退出码 0 = 全部通过，1 = 有阻断项。
// ============================================================================
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
// DIST_DIR 可指向用 OUTPUT_ROOT 生成的独立产物目录，便于「新目录构建 → 预检 → 再覆盖」；
// 默认仍是 dist-weapp，不改名，避免上传时选错包。
const DIST = path.resolve(ROOT, process.env.DIST_DIR || 'dist-weapp');
const envOnly = process.argv.includes('--env-only');

// ---------------------------------------------------------------------------
// 双轨预检（宪法附录 A4）：能跑通 ≠ 能上线
//   release（默认）：严格档，演示主体 / 演示域名 / 占位值一律硬拦，是上传闸门
//   demo：只用于「给合伙人看全部能跑通的过程」，载入一套格式合法的虚拟凭证，
//         结论明确写「链路验证通过（演示凭证）」，绝不写「可以上线」。
// 关键：demo 档只在这一个分支里加载 fixture；release 档完全不碰它，
//       并且会主动检测演示值 —— 谁把演示 env 带到上线构建都过不了。
// ---------------------------------------------------------------------------
const demoProfile = process.argv.includes('--profile=demo');
const DEMO_OPERATOR_MARK = /链路验证|演示主体|演示凭证/;
const DEMO_HOST_MARK = /yanji-closure\.cn/;
const ENV_FIXTURE = path.join(ROOT, 'demo', 'closure-env.json');
let demoFixture = null;
if (demoProfile) {
  if (!fs.existsSync(ENV_FIXTURE)) {
    console.error('✗ 演示档缺少 demo/closure-env.json');
    process.exit(1);
  }
  const fixture = JSON.parse(fs.readFileSync(ENV_FIXTURE, 'utf8'));
  demoFixture = fixture;
  if (fixture.profile !== 'demo') {
    console.error('✗ 演示档 fixture 的 profile 必须是 demo');
    process.exit(1);
  }
  for (const [k, v] of Object.entries(fixture.env || {})) {
    if (process.env[k] === undefined) process.env[k] = String(v);
  }
  console.log('[preflight] 演示档：已载入 demo/closure-env.json（虚拟凭证，仅链路验证，不可上线）\n');
}

const fatal = [];
const warn = [];
const ok = [];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// --- A. 包体检查 ---
if (!envOnly) {
  if (!fs.existsSync(DIST)) {
    fatal.push(`找不到生产包目录：${path.relative(ROOT, DIST)}（先跑 npm run build:weapp）`);
  } else {
    const files = walk(DIST);

    // A1. source map：等于把源码和注释一起送人
    const maps = files.filter(f => f.endsWith('.map'));
    if (maps.length) fatal.push(`包内含 source map ${maps.length} 个（例如 ${path.relative(ROOT, maps[0])}）`);
    else ok.push('无 source map');

    const leaks = files.filter(f => /\.(js|json|wxs)$/.test(f))
      .filter(f => fs.readFileSync(f, 'utf8').includes('sourceMappingURL'));
    if (leaks.length) fatal.push(`${leaks.length} 个产物仍带 sourceMappingURL 注释`);

    // A2. 开发页 / 开发登录
    const devPages = ['pages/admin/index', 'pages/flow-demo/index']
      .filter(p => fs.existsSync(path.join(DIST, p)));
    if (devPages.length) fatal.push(`生产包含开发页：${devPages.join(', ')}`);
    else ok.push('无 admin / flow-demo 开发页');

    const devLogin = files.filter(f => f.endsWith('.js'))
      .filter(f => fs.readFileSync(f, 'utf8').includes('dev-login'));
    if (devLogin.length) fatal.push(`${devLogin.length} 个 JS 里残留 dev-login 字面量（例如 ${path.relative(ROOT, devLogin[0])}）`);
    else ok.push('无 dev-login 字面量');

    // A3. 演示兜底数据（虚构学员 / 假哈希 / 假设备会被当成真成果展示）
    // 重要：Taro 生产包经 terser 后中文会变成 \uXXXX 转义，
    // 直接 includes('演示学员') 会 100% 漏报 —— 必须先反转义再比对。
    // 这里只查页面产物；公共 chunk 的字典文案另列 A6 警告，
    // 避免把「未渲染的遗留文案」和「用户真会看到的假数据」混为一谈。
    const decodeUnicode = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    const demoMarks = ['林小满', '陈明远', '演示学员', '演示专家', '虚构', 'DEMO MODE', 'ESP32-S3 ONLINE', '模拟运行网', '研迹课题组（试点）'];
    const pageFiles = files.filter(x => /\.(js|wxml|json)$/.test(x) && x.includes(`${path.sep}pages${path.sep}`));
    const demoHits = [];
    for (const f of pageFiles) {
      const s = decodeUnicode(fs.readFileSync(f, 'utf8'));
      for (const m of demoMarks) {
        if (s.includes(m)) { demoHits.push(`${path.relative(ROOT, f)}:${m}`); break; }
      }
    }
    if (demoHits.length) fatal.push(`生产包含演示兜底数据（${demoHits.length} 处）：${demoHits.slice(0, 3).join(', ')}`);
    else ok.push('页面产物无演示兜底数据');

    // A4. API 地址：本机回环与示例域名都必须挡住。
    // config/index.js 已在构建期禁止上线包使用非 https 地址，这里是第二道闸：
    // 防止有人为了「先跑通构建」塞一个 example.com 就把包传上去。
    const jsFiles = files.filter(f => f.endsWith('.js'));
    const apiText = jsFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');
    const localApi = jsFiles.filter(f => /127\.0\.0\.1:\d+\/api|localhost:\d+\/api/.test(fs.readFileSync(f, 'utf8')));
    if (localApi.length) fatal.push(`包内 API 地址仍是本机地址：${path.relative(ROOT, localApi[0])}（用 API_BASE_URL=https://... 重新构建）`);
    else if (/https:\/\/[^"'\s]*(example|invalid|localhost|your[-_]?domain)[^"'\s]*\/api/i.test(apiText)) {
      fatal.push('包内 API 域名仍是示例/占位值：上线前须换成真实已备案域名重新构建');
    } else if (DEMO_HOST_MARK.test(apiText) && !demoProfile) {
      fatal.push('上线包装的是链路验证演示域名 yanji-closure.cn，须用已备案真实域名重新构建');
    } else ok.push(demoProfile ? 'API 地址：链路验证演示域名（仅演示档放行）' : 'API 地址已指向 https 公网域名');

    // A4b. 上传包 appid 与后端 WX_APPID 必须配套：微信登录用 code 换 openid 时，
    // 两边 appid 不一致会直接失败，而且这个错只会在真机上暴露。
    // 演示档不硬校验（虚拟 WX_APPID 本来就不对应任何真实小程序），但如实列警告。
    {
      const cfgFile = path.join(ROOT, 'project.config.json');
      let uploadAppid = '';
      try { uploadAppid = String(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).appid || ''); } catch { /* 下面统一判定 */ }
      const backendAppid = String(process.env.WX_APPID || '');
      if (!/^wx[a-z0-9]{16}$/.test(uploadAppid)) {
        fatal.push(`project.config.json 的 appid 不是合法小程序 appid：${uploadAppid || '(空)'}`);
      } else if (demoProfile) {
        warn.push(`上传包 appid ${uploadAppid} 未在演示档校验；上线前须与后端真实 WX_APPID 配套`);
      } else if (uploadAppid !== backendAppid) {
        fatal.push(`上传包 appid 与后端 WX_APPID 不一致：${uploadAppid} ≠ ${backendAppid || '(空)'}（微信登录换 openid 会失败）`);
      } else ok.push('上传包 appid 与后端 WX_APPID 一致');
    }

    // A5. 体积粗检（小程序主包 2MB 限制）
    const total = files.reduce((s, f) => s + fs.statSync(f).size, 0);
    if (total > 2 * 1024 * 1024) warn.push(`包体积 ${(total / 1024 / 1024).toFixed(2)}MB，接近/超过小程序 2MB 主包限制`);
    else ok.push(`包体积 ${(total / 1024).toFixed(0)}KB`);

    // A6. 公共 chunk 里残留的演示字典文案：不会被真实用户渲染，
    // 但会被逆向者看到、也会让审核误判产品仍是 demo。列为警告而非阻断。
    // 交付版架构 v2 已把旧 PORTAL / MART 死字典整块移除，这里扩成全量标记，
    // 防止以后有人把「演示学员 / 模拟支付 / 虚构数据」重新塞回公共 chunk。
    {
      const leak = [];
      const marks = ['演示学员', '演示专家', '演示企业', '演示数据', '演示占位', '演示模式',
        '虚构', '模拟支付', '模拟运行网', 'DEMO ACCOUNT', 'DEMO MODE'];
      for (const f of files.filter(x => /\.(js|json)$/.test(x) && !x.includes(`${path.sep}pages${path.sep}`))) {
        const s = decodeUnicode(fs.readFileSync(f, 'utf8'));
        const hit = marks.filter(m => s.includes(m));
        if (hit.length) leak.push(`${path.relative(ROOT, f)}:${hit.join('/')}`);
      }
      if (leak.length) warn.push(`公共 chunk 仍含演示字典文案：${leak.slice(0, 2).join(', ')}（不渲染，但应清理）`);
      else ok.push('公共 chunk 无旧演示字典文案');
    }

    // A7. 隐私政策运营主体：带「待公示 / TODO」的包绝不许上传。
    // 小程序审核必查运营主体，填假公司名比留空更危险，所以只能由运营方注入真值。
    {
      const bad = [];
      let allText = '';
      for (const f of files.filter(x => /\.(js|wxml|json)$/.test(x))) {
        const s = decodeUnicode(fs.readFileSync(f, 'utf8'));
        allText += `${s}\n`;
        if (/TODO 公司全称|TODO 联系邮箱/.test(s)) { bad.push(path.relative(ROOT, f)); break; }
        // 严格档：演示主体混进上线包，比留空更危险（审核会当成虚假主体）
        if (!demoProfile && /链路验证演示主体|演示未成年人信息保护负责人/.test(s)) {
          bad.push(path.relative(ROOT, f)); break;
        }
      }
      // 真正的判据：构建期注入的主体必须出现在产物里。
      // 只查「有没有占位字样」会被 fallback 死代码误伤（注入了真值也永远过不了），
      // 也查不出「构建用 A 主体、预检环境写 B 主体」这种错位。
      const injected = process.env.LEGAL_OPERATOR_NAME || '';
      if (!injected) {
        fatal.push('未提供 LEGAL_OPERATOR_NAME：隐私主体无法核验（构建与预检须注入同一真值）');
      } else if (!allText.includes(injected)) {
        bad.push('LEGAL_OPERATOR_NAME 未出现在产物中（构建期未注入或注入了另一套值）');
      }
      if (bad.length) fatal.push(`隐私政策运营主体未配置或仍是演示值：${bad[0]}（上线构建用 LEGAL_OPERATOR_* 注入真实主体）`);
      else ok.push(demoProfile ? '隐私主体：链路验证演示值（仅演示档放行）' : '隐私政策运营主体已配置');
    }
  }
}

// --- B. 环境变量检查 ---
const env = process.env;
// 严格档：即使包体是干净的，部署环境本身也不能拿演示凭证充数
if (!demoProfile && (DEMO_OPERATOR_MARK.test(env.LEGAL_OPERATOR_NAME || '') || DEMO_HOST_MARK.test(env.PUBLIC_BASE_URL || ''))) {
  fatal.push('部署环境仍是链路验证演示凭证（主体 / 域名），不得作为上线配置');
}
if (env.NODE_ENV === 'production') ok.push('NODE_ENV=production');
else fatal.push(`NODE_ENV=${env.NODE_ENV || '(未设置)'}，生产必须是 production`);

for (const k of ['ALLOW_DEV_TOOLS', 'ALLOW_MOCK_PAY']) {
  if (env[k] === '1') fatal.push(`${k}=1：生产环境禁止开启`);
  else ok.push(`${k} 未开启`);
}
for (const k of ['SESSION_SECRET', 'EXPERT_SECRET']) {
  const v = env[k];
  if (!v || v.length < 16) fatal.push(`${k} 缺失或过短（≥16 位）`);
  else if (/change[-_]?me|your[-_]?secret|example|placeholder/i.test(v)) fatal.push(`${k} 仍是模板占位值`);
  else ok.push(`${k} 已配置`);
}
if (!env.WX_APPID || !env.WX_SECRET) fatal.push('缺少 WX_APPID / WX_SECRET（微信登录）');
else ok.push('微信登录凭证已配置');

if (!env.PUBLIC_BASE_URL) fatal.push('缺少 PUBLIC_BASE_URL');
else if (!/^https:\/\//.test(env.PUBLIC_BASE_URL)) fatal.push('PUBLIC_BASE_URL 必须是 https 公网地址');
else ok.push('PUBLIC_BASE_URL 为 https');

if (!env.WX_MCH_ID) warn.push('未配置微信支付商户参数：下单会返回 501（PAY_NOT_CONFIGURED），上线收真钱前必须补齐');
else ok.push('微信支付商户参数已配置');

if (env.CONTENT_SECURITY !== '1') warn.push('CONTENT_SECURITY 未开启：影像与文本不会送内容安全检测，含未成年人影像的功能不建议此状态上线');
else ok.push('内容安全已开启');

// PDF 字体许可
const font = env.PDF_FONT_PATH;
if (!font) {
  warn.push('未设置 PDF_FONT_PATH：PDF 会回退英文版式（不会嵌入任何商业字体）');
} else {
  const base = path.basename(font);
  const allowed = /noto[\s_-]?sans[\s_-]?(cjk|sc|tc)|notoserif(cjk|sc)|source[\s_-]?han|思源|wqy|wenquanyi|sarasa|uming|ukai/i.test(base);
  if (!allowed || /^\/System\/Library\/Fonts\//.test(font)) {
    fatal.push(`PDF_FONT_PATH 指向非自由许可字体：${font}（苹方/微软雅黑等商业字体不能嵌入 PDF）`);
  } else if (!fs.existsSync(font)) {
    fatal.push(`PDF_FONT_PATH 指向的文件不存在：${font}`);
  } else {
    ok.push(`PDF 字体 ${base} 许可合规`);
  }
}

// 课题数据五表一致性：主数据 / 交付物目录 / 采购清单 / 英文层 / 硬件字段。
// 这类不一致不会让代码报错，只会让用户下单失败、买错物料、英文页夹中文，
// 所以放在预检里硬拦，而不是等人肉发现。
{
  const r = spawnSync(process.execPath, [path.join(__dirname, '检查数据一致性.js')], { encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  if (r.status !== 0) {
    const bad = out.split('\n').filter((l) => /^\s+·/.test(l)).map((l) => l.trim().slice(2));
    fatal.push(`课题数据不一致（npm run check:data）：${bad.slice(0, 3).join('；')}${bad.length > 3 ? ` 等 ${bad.length} 项` : ''}`);
  } else if (out.includes('⚠ 警告')) {
    const w = out.split('\n').filter((l) => /^\s+·/.test(l)).map((l) => l.trim().slice(2));
    warn.push(`课题数据待办：${w.join('；')}`);
  } else {
    ok.push('课题数据五张表一致');
  }
}

// --- 输出 ---
console.log('\n通过：');
for (const s of ok) console.log('  ✓ ' + s);
if (warn.length) {
  console.log('\n警告（不阻断，但上线前应处理）：');
  for (const s of warn) console.log('  ! ' + s);
}
if (fatal.length) {
  console.log('\n阻断项：');
  for (const s of fatal) console.log('  ✗ ' + s);
  console.log(`\n预检未通过：${fatal.length} 项阻断，${warn.length} 项警告。\n`);
  process.exit(1);
}
if (demoProfile) {
  console.log('\n链路验证通过（演示凭证）—— 这不是上线许可，也不是「可以上传」的结论。');
  console.log(`  判定：${ok.length} 项通过 / ${warn.length} 项警告 / 0 项阻断，仅证明工程链路自洽。`);
  console.log('  本次用 demo/closure-env.json 的虚拟值验证了构建与配置；上线前必须由运营方本人替换：');
  const list = [
    '公司全称 / 联系邮箱 / 注册地址 / 未成年人信息保护负责人',
    'WX_APPID + WX_SECRET',
    '已备案的 https API 域名（当前为演示域名）',
    '微信支付商户参数（未配置时下单返回 501）',
    '服务器上的 Noto Sans CJK 字体（当前 PDF 回退英文版式）',
    '至少一位愿意真实署名的签字人',
    '第一个真实学生成果案例',
    'U4 合规裁决（专家分佣 / ¥2,000 预约 / 按人查看档案收费）'
  ];
  list.forEach((s, i) => console.log(`    ${i + 1}. ${s}`));
  console.log('  上线请跑：npm run preflight:prod（严格档，演示值一律硬拦）。\n');
} else {
  console.log(`\n上线预检通过（${warn.length} 项警告）。\n`);
}
