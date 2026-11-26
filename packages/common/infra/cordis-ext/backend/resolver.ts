import type { ServiceConstructor, AbstractServiceConstructor, ServiceToken, Token } from './tokens.ts'

/** 解析结果由服务契约的构造器或类型化 symbol 决定。 */
export type ResolvableToken<T> = ServiceToken<T>

/**
 * 全局唯一的服务解析器接缝。
 *
 * 有些消费者必须在**模块顶层**、非 Vue 环境或独立预览里就能读宿主能力
 * （`settings`、`t()`、`checkPermi`），那时既没有 `Context` 也没有 `app.provide()`。
 * 全仓只保留这一个指针：由 `InversifyBackend` / `InversifyUi`（Cordis 宿主）或
 * `createVueDiPlugin`（独立预览 / 截图夹具）安装，卸载时回落到空解析器。
 *
 * 业务包禁止再自建模块级 `configureXxx()` 注册表 —— 那会形成第二个真相源，
 * 且没有生命周期、没有卸载语义、与容器里的绑定各自漂移。
 */
export interface ServiceResolver {
  getAll<T>(token: ResolvableToken<T>, options?: { optional: true }): T[]
}

/** 主动解析服务的选项；后端与 Vue 共用这层语义，Vue 额外提供 reactive 扩展。 */
export interface UseServiceOptions {
  optional?: true
}

const emptyResolver: ServiceResolver = {
  getAll: <T>() => [] as T[]
}

const listeners = new Set<() => void>()

const installations: { resolver: ServiceResolver }[] = []

/** 订阅「解析器或容器绑定发生变化」；返回退订函数。 */
export function subscribeResolverChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * 通知订阅者重新解析。
 *
 * `InversifyBackend` / `InversifyUi` 在每次绑定 / 解绑后调用；端口模块靠它把容器里的实现对象
 * 重新赋给自己的 live binding，因此不需要第二套 `configureXxx()` setter。
 */
export function notifyResolverChange(): void {
  for (const listener of [...listeners]) listener()
}

/** 模块级端口使用最后一个仍存活的宿主，允许多个宿主乱序卸载。 */
export function installServiceResolver(resolver: ServiceResolver): () => void {
  const entry = { resolver }
  installations.push(entry)
  notifyResolverChange()
  return () => {
    const index = installations.indexOf(entry)
    if (index < 0) return
    installations.splice(index, 1)
    if (index === installations.length) notifyResolverChange()
  }
}

/**
 * 由一组固定绑定构造解析器。
 *
 * 页面图元沙箱没有 Cordis Fiber，也不该为几个端口把 Inversify（连同装饰器反射）
 * 打进每个图元包：它只需要让 `resolveService(HOST_DICT)` 这类调用读到装配好的对象。
 * 这里给出同一个 `ServiceResolver` 契约的最小实现 —— 接缝只有一个，实现可以有多份，
 * 同一进程里同一时刻只有一份生效。
 */
export function createStaticResolver(
  bindings: ReadonlyArray<readonly [ResolvableToken<any>, unknown]>
): ServiceResolver {
  const table = new Map<unknown, unknown>(bindings)
  return {
    getAll<T>(token: ResolvableToken<T>): T[] {
      return table.has(token) ? [table.get(token) as T] : []
    }
  }
}

/** 当前解析器；没有宿主时返回空解析器（`getAll` 恒为空数组）。 */
export const activeResolver = (): ServiceResolver => installations.at(-1)?.resolver ?? emptyResolver

/**
 * 解析唯一实现；未装配返回 undefined，存在多个绑定则报错。
 */
export function resolveService<T>(token: ResolvableToken<T>, resolver = activeResolver()): T | undefined {
  const services = resolver.getAll<T>(token, { optional: true })
  if (services.length > 1) {
    throw new Error(`服务 ${describeToken(token)} 存在多个绑定，无法解析唯一实现`)
  }
  return services[0]
}

/**
 * 解析唯一实现；未装配时抛出带 token 名称的错误。
 *
 * 这是**无 Vue 的底层原语**：Vue 页面统一用 `useService(token)`
 * （`@zjarlin/cordis-ext/frontend/vue`），它把必选语义委托到这里。
 */
export function resolveRequiredService<T>(token: ResolvableToken<T>, resolver = activeResolver()): T {
  const service = resolveService<T>(token, resolver)
  if (service === undefined) {
    throw new Error(`未装配服务：${describeToken(token)}`)
  }
  return service
}

/** 主动取一个服务；缺省是必选服务，optional 只表示确实允许未装配。 */
export function useService<T>(token: ResolvableToken<T>, resolver?: ServiceResolver): T
export function useService<T>(token: ResolvableToken<T>, options: { optional: true }, resolver?: ServiceResolver): T | undefined
export function useService<T>(
  token: ResolvableToken<T>,
  optionsOrResolver?: UseServiceOptions | ServiceResolver,
  resolver?: ServiceResolver,
): T | undefined {
  const options = isServiceResolver(optionsOrResolver) ? undefined : optionsOrResolver
  const active = isServiceResolver(optionsOrResolver) ? optionsOrResolver : resolver
  return options?.optional
    ? resolveService(token, active ?? activeResolver())
    : resolveRequiredService(token, active ?? activeResolver())
}

/** 服务替换后重跑 `refresh`；模块用它维持 `export let` 的 live binding。 */
export function onResolverChange(refresh: () => void): void {
  refresh()
  subscribeResolverChange(refresh)
}

/** 供调用方构造自定义解析器（预览 / 测试）时复用同一套形状。 */
export type {
  AbstractServiceConstructor,
  ServiceConstructor,
  ServiceToken,
  Token
}

function describeToken(token: unknown): string {
  if (typeof token === 'symbol') return token.toString()
  if (typeof token === 'function') return token.name || 'anonymous'
  return 'anonymous'
}

function isServiceResolver(value: unknown): value is ServiceResolver {
  return typeof value === 'object' && value !== null && 'getAll' in value
}
