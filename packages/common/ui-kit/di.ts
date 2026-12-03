// ui-kit 的 DI 入口：**两边 provider 在这里汇合**。
//
// `exports['./di']` 只能有一条，而本包两边都有 provider：
//   * `shared/api.ts` —— 服务端验证码的 HTTP 端口实现（`@inject(HOST_REQUEST_CLIENT)`）；
//   * `frontend/di.ts` —— 内核插件（请求端口、缓存端口、旧系统服务、Element Plus、
//     图标渲染、配置中心输入）。
//
// 宿主依赖发现器（`virtual:cordis-plugins`）读 `exports['./di']` 并显式 import，
// 于是 `@Single` 在模块求值期登记，组合根一次 `getAll(CompiletimePlugin)` 就能见到它们。
// 与 `@zjarlin/database-settings` 同一个形状（根 `di.ts` 汇合 `shared/api.ts` 与 `frontend/di.ts`），
// 不把某一边藏进另一边：`shared/api.ts` 拿传输层，`frontend/di.ts` 的只绑端口，装配条件不同。
export { HttpServerCaptchaService } from './shared/api.ts'
export {
  ElementPlusCompiletimePlugin,
  HostConfigurationInput,
  HostRequestCompiletimePlugin,
  HostViewportCompiletimePlugin,
  IconRendererCompiletimePlugin,
  PageCacheCompiletimePlugin,
  SystemServicesCompiletimePlugin
} from './frontend/di.ts'
