// 浏览器入口：只导出运行期能力。构建期插件在 `./vite`（node 侧，含 node:fs），
// 不要从这里再导出，否则浏览器包会跟着拖进 Node 内置模块。
export {
  DEVTOOLS_CLIENT_PATH,
  devToolsClientUrl,
  installDevTools,
  isDevToolsInstalled,
  openDevTools,
  type DevToolsClientOptions,
  type InstallDevToolsOptions,
  type OpenDevToolsOptions
} from './runtime'
