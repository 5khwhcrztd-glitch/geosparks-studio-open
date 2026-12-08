module.exports = {
  env: {
    NODE_ENV: '"production"'
  },
  defineConstants: {},
  mini: {
    // 生产包禁止携带 source map。
    // .map 文件 + sourceMappingURL 注释等于把源码、内部注释与目录结构一起交给逆向者，
    // 小程序包又是最容易被完整下载和反编译的载体。scripts/preflight-prod.js 的 A1
    // 会硬拦这两项，所以这里在构建期就关掉，而不是靠上传时勾选「不上传 source map」。
    webpackChain(chain) {
      chain.devtool(false)
    }
  },
  h5: {}
}
