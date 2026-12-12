// 前端半边唯一的公开入口：宿主与功能包只从 `@zjarlin/cordis-ext/frontend` 引用，
// 不伸手进 `backend/` 或具体实现文件（跨包深路径由 feature-package-check 拦）。
//
// 与后端入口的关系：装饰器（`Single` / `inject` / `Contribution`）、容器句柄与解析器
// 是**同一份实现**，这里显式转出，不再 `export * from '../backend/index.ts'` ——
// 星号导出会把 `InversifyBackend` 也带进 UI 入口，等于没拆。
export {
  Component,
  Container,
  ContainerModule,
  Contribution,
  createDiContainer,
  createToken,
  decoratedProviderModule,
  inject,
  installServiceResolver,
  multiInject,
  notifyResolverChange,
  onResolverChange,
  optionalInject,
  Provides,
  resolveRequiredService,
  getServiceOptional,
  Single,
  subscribeResolverChange,
  unmanaged,
  type BindOptions,
  type DecoratedProviderRegistration,
  type DiContainerHandle,
  type ResolvableToken,
  type ServiceResolver,
  type ServiceToken,
  type Token,
  type UseServiceOptions,
} from "../backend/index.ts";
export { InversifyBridgeBase } from "../backend/bridge.ts";
export { activeResolver, hasActiveResolver } from "../backend/resolver.ts";
export { di, type DiView } from "../shared/api.ts";
// 生命周期契约的实现住在 `/backend`（只依赖 Cordis，不碰 Vue）；这里继续转出，
// 页面包与宿主仍只 import `@zjarlin/cordis-ext/frontend`。
export {
  ActivateWith,
  ConditionalOnDemo,
  ConditionalOnProperty,
  ConditionalOnRole,
  ConditionalOnSession,
  Profile,
  activationOf,
  evaluateActivation,
  evaluateBuildTimeActivation,
  explainActivation,
  type ActivationContext,
  type ActivationResult,
  type ActivationSpec,
  type PropertyCondition,
} from "../backend/activation.ts";
export {
  activationContext,
  publishActivationContext,
  registerActivationSource,
  resetActivationContext,
  unregisterActivationSource,
  type ActivationSource,
} from "../backend/activation-context.ts";
export {
  CompiletimePlugin,
  DEFAULT_COMPILETIME_PLUGIN_CATEGORY,
  DEFAULT_COMPILETIME_PLUGIN_PUBLISHER,
  resolveCompiletimePluginOrder,
  type CompiletimePluginManifest,
  type CompiletimePluginPhase,
  type CompiletimePluginType,
  type ResolvedCompiletimePluginManifest,
} from "../backend/compiletime-plugin.ts";
// 无 Cordis 宿主（独立预览 / 截图夹具 / 验收脚本 / 页面图元沙箱）的容器与解析接缝
// 只从窄入口给：`@zjarlin/cordis-ext/container`、`@zjarlin/cordis-ext/resolver`。
// 这里只留「装饰器容器」——它需要 Cordis 侧的注解收集运行时，不属于窄入口。
export { createDecoratedContainer } from "./container.ts";
// 启动同构面与后端共用同一份实现（`backend/bootstrap.ts` 只依赖 Cordis 类型，
// 不碰 Vue）：UI 侧传 `InversifyUi`，后端传 `InversifyBackend`，顺序逻辑只有一份。
// 与 `createDecoratedContainer` 是两件事：那是「没有 Cordis 根时造容器」，
// 这是「有 Cordis 根时按声明把插件装完」，不要合并。
export {
  applyCompiletimePlugins,
  createCompiletimeContext,
  type CompiletimeContextOptions,
} from "../backend/bootstrap.ts";
export { InversifyUi, apply, default, name, provide } from "./bridge.ts";
