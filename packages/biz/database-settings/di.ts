// 本包的 DI 总入口：**前后两边 provider 在这里汇合**。
//
// `exports['./di']` 只能有一条，而本包两边的装配条件不同：
//   * `shared/api.ts` —— 数据库连接/配置中心管理的 HTTP 默认实现（`@inject(HOST_REQUEST_CLIENT)`），
//     浏览器与 Node 编译同一份代码；
//   * `frontend/starter.ts` —— 前端启动器插件（读宿主页签、装设置面板）。
//
// 宿主依赖发现器（`virtual:cordis-plugins`）读 `exports['./di']` 并显式 import，
// 于是 `@Single` 在模块求值期登记，组合根一次 `getAll(CompiletimePlugin)` 就能见到它们。
export { HttpDatabaseSettingsServiceImpl, HttpConfigCenterManagementServiceImpl } from './shared/api.ts'
export { DatabaseSettingsStarter } from './frontend/starter.ts'
