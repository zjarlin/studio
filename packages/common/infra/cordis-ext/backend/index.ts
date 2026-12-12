import 'reflect-metadata'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBridgeBase } from './bridge.ts'
import type { ResolvableToken } from './resolver.ts'

// 两半边共享的容器实现与装饰器注册表都从这里出；插件身份由各自入口定义，
// 避免后端功能包为了拿 `@Single` 而 import 到 UI 入口。
export {
  ActivateWith,
  ConditionalOnDemo,
  ConditionalOnProperty,
  ConditionalOnRole,
  ConditionalOnSession,
  Profile,
  activationOf,
  evaluateActivation,
  explainActivation,
  type ActivationContext,
  type ActivationResult,
  type ActivationSpec,
  type PropertyCondition,
} from './activation.ts'
export {
  activationContext,
  publishActivationContext,
  resetActivationContext,
} from './activation-context.ts'
export { InversifyBridgeBase } from './bridge.ts'
export { createDiContainer, type DiContainerHandle } from './container.ts'
export { Contribution } from './contribution.ts'
export {
  Component,
  createToken,
  decoratedProviderModule,
  decoratedProviders,
  Provides,
  Single,
  type DecoratedProviderRegistration,
} from './providers.ts'
export {
  activeResolver,
  hasActiveResolver,
  installServiceResolver,
  notifyResolverChange,
  onResolverChange,
  resolveRequiredService,
  getServiceOptional,
  subscribeResolverChange,
  type ServiceResolver,
  type UseServiceOptions,
} from './resolver.ts'
export { di, type DiView } from '../shared/api.ts'
export type { ResolvableToken } from './resolver.ts'
// 生命周期契约是**两半边共用**的：后端组合根同样需要「按阶段装载一组插件」，
// 而 CompiletimePlugin 只依赖 Cordis 类型、不碰 Vue。放在 backend 是因为它属于
// 装配契约而不是 UI 能力；frontend/index.ts 继续转出，页面包的 import 不用改。
export {
  CompiletimePlugin,
  DEFAULT_COMPILETIME_PLUGIN_CATEGORY,
  DEFAULT_COMPILETIME_PLUGIN_PUBLISHER,
  resolveCompiletimePluginOrder,
  type CompiletimePluginManifest,
  type CompiletimePluginPhase,
  type CompiletimePluginType,
  type ResolvedCompiletimePluginManifest,
} from './compiletime-plugin.ts'
// 前后端**同构的启动那一段**：建根 + 装桥、排序 + 复核 + 逐个 `apply()`。
// 两个宿主以前各写一份，漂移的症状（前端调了 `shouldApply()`、后端没调）没有报错。
export {
  applyCompiletimePlugins,
  createCompiletimeContext,
  type CompiletimeContextOptions,
} from './bootstrap.ts'
export type { ServiceToken, Token } from './tokens.ts'
export { Container, ContainerModule } from './container.ts'
export type { BindOptions } from './bridge.ts'

// 参数装饰器与纯 Inversify 契约另住 `injection.ts`：共享入口
// `@zjarlin/cordis-ext/shared` 也要转出同一批函数，但不能顺带把 Cordis 宿主带进浏览器。
// 这里继续转出，后端功能包的 `import { inject, Single } from '@zjarlin/cordis-ext/backend'` 不变。
export { inject, multiInject, optionalInject, unmanaged } from './injection.ts'

/**
 * 后端宿主的 DI 插件：Cordis Fiber ↔ Inversify 容器。
 *
 * 与 `InversifyUi` 共用同一份 `InversifyBridgeBase` 实现，只是入口与名字分开：
 * 后端功能包只允许 import `/backend`，UI 包只允许 import `/frontend`，
 * 依赖方向由出口而不是口头约定来钉住。
 */
export class InversifyBackend extends InversifyBridgeBase {
  static override provide = 'di'
}

export const name = 'zjarlin/cordis-ext/backend'
export const provide = InversifyBackend.provide

/** Cordis 插件入口。 */
export function apply(ctx: Context): void {
  ctx.plugin(InversifyBackend)
}

export default { name, provide, apply }
