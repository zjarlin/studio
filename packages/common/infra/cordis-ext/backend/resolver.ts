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
  /**
   * 全量读取。**没有 `options`**：多个绑定是正常形态（贡献点），没有绑定返回空数组
   * 也是正常形态。曾经挂过一个恒为 `{ optional: true }` 的参数，等于逼每个实现
   * 都写一个永远不改的默认值，且让「有没有这个参数」看起来像一种语义差别。
   */
  getAll<T>(token: ResolvableToken<T>): T[]
}

/**
 * 「取一个服务」的选项；Vue 侧的 `useService` 在它之上追加 `reactive`。
 *
 * 名字留在 `backend/` 而不是 `frontend/`：判据（缺省必选、`optional` 才是可选）
 * 是容器语义的一部分，Vue 只是把它包成 `ComputedRef`。将来若要改名，
 * 该跟着 Vue 的 `UseServiceOptions` 一起改，不要只改一边。
 */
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
 * 打进每个图元包：它只需要让 `getServiceOptional(HOST_DICT)` 这类调用读到装配好的对象。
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
 * 是否有宿主安装过解析器。
 *
 * 与「解析器里有没有绑定」是两件事：独立预览可以装一个还没有任何绑定的容器，
 * 那也是「装了」。`di.installed` 用它回答「现在是哪个宿主在答话」这件事是否存在。
 */
export function hasActiveResolver(): boolean {
  return installations.length > 0
}

/**
 * 解析唯一实现：**容错**语义，未装配返回 `undefined`。
 *
 * 名字与 {@link getService} 的关系容易被读反（一个叫 `resolve`，
 * 一个叫 `resolveRequired`，但前者才是「不保证有」的那个）。所以这条边界不靠
 * 名字记住，靠**类型**：返回 `T | undefined`，调用方必须写 `?? 默认值` 或判空，
 * 漏了就是编译错误。需要「缺装配立刻响亮失败」时用 `resolveRequiredService`。
 *
 * 多个绑定两种情况都抛错（实测 `getAll` 拿到两个就是两个，没有「随便挑一个」
 * 的兜底 —— 静默挑一个的症状是页面用错了实现而日志干净）。
 */
export function getServiceOptional<T>(token: ResolvableToken<T>, resolver = activeResolver()): T | undefined {
  const services = resolver.getAll<T>(token)
  if (services.length > 1) {
    throw new Error(`服务 ${describeToken(token)} 存在多个绑定，无法解析唯一实现`)
  }
  return services[0]
}

/**
 * 解析唯一实现：**必选**语义，未装配抛出带 token 名称的错误。
 *
 * 这是无 Vue 的底层原语：Vue 页面统一用 `useService(token)`
 * （`@zjarlin/cordis-ext/frontend/vue`），它把必选语义委托到这里。
 * 返回值是 `T` 而不是 `T | undefined` —— 与容器的 `get(token)` 同一条判据。
 */
export function resolveRequiredService<T>(token: ResolvableToken<T>, resolver = activeResolver()): T {
  const service = getServiceOptional<T>(token, resolver)
  if (service === undefined) {
    throw new Error(`未装配服务：${describeToken(token)}`)
  }
  return service
}

/**
 * 无 Cordis 运行时的取服务入口只有上面两句话：`resolveRequiredService`
 * （缺装配抛错）与 `getServiceOptional`（缺装配返回 `undefined`）。
 * 想要「与 `ctx.di` 同形」的调用点用 `di` 视图（`backend/di.ts`）：它把这两句
 * 包成 `get(token)` / `get(token, { optional: true })`，方法名与容器逐字一致。
 *
 * 这里曾有过第三个名字 `useService(token, options?)`，它逐字等于前两者的
 * 「按 `optional` 二选一」包装。删掉的理由不是省行数，而是名字：`use*` 在本仓
 * 已经**只表示 Vue 组合式函数**（返回 `ComputedRef`、必须在 `setup` 里调用），
 * 一个同名的普通函数混进来，调用点看不出要不要 `.value`。容器侧的读入口也统一
 * 叫 `get` / `getAll`，于是三层各只有一个名字，不再靠记性区分。
 */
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

