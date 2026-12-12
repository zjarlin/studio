/**
 * 无 Cordis 运行时用的窄入口：只有服务解析接缝。
 *
 * 端口模块（`@zjarlin/ui-ports/host/*`、`system-auth/host`、`system-permission/host`）与页面图元沙箱
 * 只需要「从唯一容器取实现」，不应该连带拉进 Cordis 运行时（`@deepseek-ai/cordis` 及其
 * 依赖会整包进沙箱，而那里根本没有 Fiber 生命周期）。
 *
 * 这个文件与 `@zjarlin/cordis-ext/frontend` 导出的是**同一个模块实例**（同一个 `active`），
 * 所以宿主用 Cordis 装载、预览用裸容器装载，端口模块读到的都是同一份解析结果。
 */
export {
  activeResolver,
  hasActiveResolver,
  installServiceResolver,
  notifyResolverChange,
  onResolverChange,
  createStaticResolver,
  resolveRequiredService,
  getServiceOptional,
  subscribeResolverChange,
  type UseServiceOptions,
  type ResolvableToken,
  type ServiceResolver
} from './backend/resolver.ts'
export { di, type DiView } from './shared/api.ts'
export type {
  AbstractServiceConstructor,
  ServiceConstructor,
  ServiceToken,
  Token
} from './backend/tokens.ts'
