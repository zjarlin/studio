/**
 * 「默认实现从哪来」的显式导出点。
 *
 * 这个文件**不声明 provider**：`@Single` 走的是 `cordis-ext` 的全局装饰器清单，
 * `InversifyBackend` 在构造时就把它们全绑进容器 —— 那是宿主启动期、与市场状态无关的绑定，
 * 于是「卸掉这个功能」永远只是把卡片变回可安装：容器里那份实现还在，页面照旧能开。
 *
 * 绑定动作归 `../frontend/cordis-plugin.ts` 的市场 Fiber：装 = 绑，卸 = 解绑。
 * 本文件保留为 `./di` 导出的落点，并把 HTTP 实现转出去，给「不跑插件市场、
 * 只要一个 DI 入口」的宿主直接用（那种宿主装完就不会再卸）。
 *
 * 判据见 `backend/tests/device-di.test.ts`：未装市场条目时解析不到服务，卸载后立刻解析不到。
 * HTTP 适配器本身住在 `./http-service.ts`：它只依赖 `RequestClient` 契约，
 * 是 `shared/index.ts` 的默认实现，与页面契约同属 `shared` 半边。
 */
export { HttpIotDeviceService } from './http-service.ts'
