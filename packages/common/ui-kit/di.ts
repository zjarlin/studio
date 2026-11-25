// ui-kit 的 DI 入口：**两条半边在这里汇合**。
//
// `exports['./di']` 只能有一条，而本包两侧都有 provider：
//   * `backend/di.ts` —— 服务端验证码的 HTTP 实现（`@inject(HOST_REQUEST_CLIENT)`）；
//   * `frontend/di.ts` —— 内核插件（请求端口、缓存端口、旧系统服务、Element Plus、
//     排查工具、图标渲染、配置中心输入）。
//
// 宿主依赖发现器（`virtual:cordis-plugins`）读 `exports['./di']` 并显式 import，
// 于是 `@Single` 在模块求值期登记，组合根一次 `getAll(CompiletimePlugin)` 就能见到它们。
// 与 `@zjarlin/database-settings` 同一个形状（根 `di.ts` 汇合 `backend/` 与 `frontend/`），
// 不把某一侧藏进另一侧：`backend` 的文件拿传输层，`frontend` 的只绑端口，两侧装配条件不同。
export { HttpServerCaptchaService } from './backend/di.ts'
export {
  DevToolsCompiletimePlugin,
  ElementPlusCompiletimePlugin,
  HostConfigurationInput,
  HostRequestCompiletimePlugin,
  IconRendererCompiletimePlugin,
  PageCacheCompiletimePlugin,
  SystemServicesCompiletimePlugin
} from './frontend/di.ts'
