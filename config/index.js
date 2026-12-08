const path = require('path')

// ---------------------------------------------------------------------------
// 演示模式（APP_MODE=demo）
//
// 现状：项目处于"设计与验证全局跑通"阶段，链路全部是模拟的，用来给投资人演示。
// 上线后所有模拟点换成真实服务（见 docs/演示模式与真实接入清单.md）。
//
// 关键设计：演示能力是**构建期开关**，不是运行时开关。
//   · 演示构建（npm run build:demo:weapp）：带兜底数据、开发页、模拟支付、UGC 开关
//   · 生产构建（npm run build:weapp）：__DEMO__=false，上面这些分支被整段裁掉，
//     连演示数据的字节都不会进包 —— 所以"能演示"和"不裸奔"不冲突。
//
// 默认值必须是 false：万一忘了传 APP_MODE，出来的应该是干净的生产包，
// 而不是一个悄悄带着后门的包。
// ---------------------------------------------------------------------------
const IS_DEMO = process.env.APP_MODE === 'demo'
// 本机预览档（APP_MODE=preview）：给开发者工具 / 真机连本机后端用。
// 与 demo 档的区别是关键的：
//   · __DEMO__ 仍为 false → demoFallback 不启用，课题/轮播/影像全部走真实接口，没有假数据；
//   · __DEV__ 为 true     → dev-login 可用，本机没有微信凭证也能登录；
//   · alias 仍指向 empty.ts → 演示字典一个字节都不进包。
// 这个包只用于本机 / 局域网预览，绝不上传。
const IS_PREVIEW = process.env.APP_MODE === 'preview'

// 上线构建 = 既不是演示包、也不是本机预览包、也不是开发 watch（dev:* 会带 INCLUDE_DEV_PAGES=1）。
// 只有这个包会被传到微信后台，所以它必须带一个真实、已备案的 https 域名。
// 默认值 localhost 只服务于本地联调；一旦被误打进上线包，用户端 100% 请求失败，
// 而且失败表现是「页面空白/一直加载」，最难排查 —— 在构建期就挡死，不靠人记。
const IS_RELEASE_BUILD = !IS_DEMO && !IS_PREVIEW && process.env.INCLUDE_DEV_PAGES !== '1'
const API_BASE = process.env.API_BASE_URL || 'http://127.0.0.1:10087/api'
if (IS_RELEASE_BUILD && !/^https:\/\//.test(API_BASE)) {
  throw new Error(
    '[build] 上线构建必须提供 https 公网 API 域名：\n' +
    '  API_BASE_URL=https://api.你的域名.cn/api npm run build:weapp\n' +
    `当前值 ${API_BASE} 会把请求打到本机，真机上完全不可用。`
  )
}

// 隐私政策运营主体四项必须由运营方注入，代码绝不代填、绝不编造：
// 填假公司名比留空更危险（审核会直接判为虚假主体）。未注入时构建仍可完成，
// 但 preflight-prod.js 会硬拦，所以这种包不可能被当成上线包传上去。
if (IS_RELEASE_BUILD && !process.env.LEGAL_OPERATOR_NAME) {
  console.warn('[build] 未提供 LEGAL_OPERATOR_*：隐私政策运营主体为空，上线前必须补齐（preflight 会阻断）');
}

const config = {
  projectName: 'geosparks-studio',
  date: '2024-10-24',
  designWidth: 750,
  deviceRatio: {
    640: 2.34 / 2,
    750: 1,
    828: 181 / 96
  },
  sourceRoot: 'src',
  // 产物目录按构建类型分开：
  //   生产 → dist-weapp / dist-h5         （只有这个能上传）
  //   演示 → dist-weapp-demo / dist-h5-demo
  // 分开的原因很实际：两个包的目录长得一模一样，混着用一次就可能把带演示数据的包
  // 传上微信后台。用目录名把这件事变得不可能。
  // OUTPUT_ROOT 可覆盖输出目录。原因：Taro 在「输出目录已存在且非空」时先删再建，
  // 本工程历史上多次卡在 emit（app.json 被删后永不生成，见 11-08 复核清单）。
  // 上线构建可先输出到一个全新目录，验证通过后再覆盖回 dist-weapp，绕开这个坑。
  outputRoot: process.env.OUTPUT_ROOT ||
    ((process.env.TARO_ENV === 'h5' ? 'dist-h5' : 'dist-weapp') + (IS_DEMO ? '-demo' : '')),
  plugins: [
    '@tarojs/plugin-platform-h5',
    '@tarojs/plugin-platform-weapp'
  ],
  defineConstants: {
    // 前端请求的 API 根地址；构建时用环境变量覆盖：
    //   API_BASE_URL=https://api.xxx.cn/api npm run build:weapp
    API_BASE_URL: JSON.stringify(API_BASE),
    // 法律文本运营主体（构建期注入，见 src/config/legal.ts）：
    //   LEGAL_OPERATOR_NAME / _EMAIL / _ADDRESS / _MINOR_CONTACT
    LEGAL_OPERATOR: JSON.stringify({
      name: process.env.LEGAL_OPERATOR_NAME || '',
      contactEmail: process.env.LEGAL_OPERATOR_EMAIL || '',
      address: process.env.LEGAL_OPERATOR_ADDRESS || '',
      minorContact: process.env.LEGAL_OPERATOR_MINOR_CONTACT || ''
    }),
    // 构建期常量：是否为开发构建。生产构建下 __DEV__ = false，
    // 前端所有"开发态降级"分支（如 dev-login 兜底）会被打包器整段裁掉。
    // 判断依据是构建命令本身（taro build 默认 NODE_ENV=production），不依赖运行时。
    // 预览档虽然用 production 编译（产物干净、无 watch），但必须能走 dev-login，
    // 否则本机没有微信凭证时每个页面都会卡在「登录或加载失败」。
    __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production' || IS_PREVIEW),
    // 构建期常量：是否为演示构建。见文件顶部说明。
    __DEMO__: JSON.stringify(IS_DEMO)
  },
  // 演示兜底数据的模块替换：
  //   演示构建 → src/demo/fixtures.ts（带数据）
  //   生产构建 → src/demo/empty.ts  （空数组，零依赖）
  // 这样生产包里既没有兜底数据，也没有对 src/mock 的引用。
  alias: {
    '@demo-fallback': path.resolve(
      __dirname,
      '..',
      'src',
      'demo',
      IS_DEMO ? 'fixtures.ts' : 'empty.ts'
    )
  },
  copy: {
    patterns: [],
    options: {}
  },
  framework: 'react',
  compiler: {
    type: 'webpack5',
    prebundle: {
      enable: false
    }
  },
  mini: {
    postcss: {
      pxtransform: {
        enable: true,
        config: {}
      },
      url: {
        enable: true,
        config: {
          limit: 1024
        }
      },
      cssModules: {
        enable: false,
        config: {
          namingPattern: 'module',
          generateScopedName: '[name]__[local]___[hash:base64:5]'
        }
      }
    }
  },
  h5: {
    publicPath: '/',
    staticDirectory: 'static',
    template: 'src/index.html',
    postcss: {
      autoprefixer: {
        enable: true,
        config: {}
      },
      cssModules: {
        enable: false,
        config: {
          namingPattern: 'module',
          generateScopedName: '[name]__[local]___[hash:base64:5]'
        }
      }
    }
  }
}

module.exports = function (merge) {
  if (process.env.NODE_ENV === 'development') {
    return merge({}, config, require('./dev'))
  }
  return merge({}, config, require('./prod'))
}

