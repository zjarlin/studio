import 'reflect-metadata'
import { Context } from '@deepseek-ai/cordis'
import {
  inject as inversifyInject,
  multiInject as inversifyMultiInject,
  optional,
  unmanaged as inversifyUnmanaged,
} from 'inversify'

import type { ServiceIdentifier } from 'inversify'
import type { ServiceToken } from './tokens.ts'
import { registerOptionalInjection } from './optional-injection.ts'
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
export { di, type DiView } from '../shared/di.ts'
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

/**
 * 参数注入：token 保持为类型化 class/symbol。
 *
 * 装饰器只登记元数据，不依赖宿主是哪一半 —— 放在这里是为了后端功能包
 * 只 import `@zjarlin/cordis-ext/backend` 就能拿到完整装配面。
 */
export function inject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyInject(token)
}

/**
 * 「有就注入，没有就是 `undefined`」—— 只给**可选的宿主端口**用。
 *
 * 与 `inject` 的区别只有一条，但后果很大：`inject` 在没有绑定时抛
 * `BINDING_NOT_FOUND`（实测 `kind === 2`），而 `getAll()` 会把这个异常原样抛出去
 * —— 于是**一个可选端口缺失，整批 provider 一起解析失败**。
 *
 * 用它的纪律：功能包内部依赖缺失是装配错误，必须继续用 `inject` 响亮失败；
 * 消费方要显式判空并给出确定语义（典型是 Controller 把 `routeApp` 置为
 * `undefined`，由 `routeAppsOf` 跳过）。
 */
export function optionalInject<T>(token: ServiceToken<T>): ParameterDecorator {
  const markInjected = inversifyInject(token) as ParameterDecorator
  const markOptional = optional() as ParameterDecorator
  // 顺序不能反：`optional()` 是**改已有元数据**（`updateMetadataOptional`），
  // 它作用在 `inject()` 刚写下的那条记录上。反过来先标 optional、再注入，
  // `inject()` 会整条覆盖掉可选位，症状是「标了可选却仍然 BINDING_NOT_FOUND」。
  return (target, propertyKey, parameterIndex) => {
    markInjected(target, propertyKey, parameterIndex)
    markOptional(target, propertyKey, parameterIndex)
    // 额外记一笔「这个类的这一位是可选的」：桥接用它决定「现在能不能安全实例化」。
    // 少了这一步，`publishDecoratedProviders()` 会在端口绑定之前就把单例建出来、
    // 把 `undefined` 冻进去（见 `optional-injection.ts` 文件头的实测）。
    // 构造参数装饰器的 `target` **就是类本身**（不是原型，也不是实例）：
    // 实测 `typeof target === 'function'`、`target.constructor.name === 'Function'`。
    // 写成 `target.constructor` 会把登记键记成 `Function`，于是桥接永远查不到
    // 「这个类有可选端口没绑」，缺陷照旧。
    registerOptionalInjection(target as Function, token as ServiceIdentifier<unknown>)
  }
}

/** 多实现注入，等价于 Inversify 的 multiInject。 */
export function multiInject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyMultiInject(token)
}

/**
 * 「这一位容器不要管」—— 等价于 Inversify 的 `unmanaged`。
 *
 * 用在**可选的第二参数**上（用例要注入夹具实现的那种）：
 *
 * ```ts
 * constructor(
 *   @inject(GRM_DB) private readonly db: PostDbConnection,
 *   @unmanaged() contracts?: LowcodeContractResolver,
 * ) { … }
 * ```
 *
 * 不标它会直接炸，而且炸在**桥接构造期**而不是取用时：TypeScript 里可选参数的
 * `constructor.length` 仍然把它算进去（实测 `length = 2`），Inversify 于是要求
 * 两位都有注入元数据，缺一位就抛
 * `Found unexpected missing metadata on type "X"` —— 那时所有 `@Single` 都还没装配，
 * 整个宿主起不来。标了 `@unmanaged()` 之后这一位既不计入「必须注入」，
 * 调用方仍然可以手动传。
 */
export function unmanaged(): ParameterDecorator {
  return inversifyUnmanaged()
}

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
