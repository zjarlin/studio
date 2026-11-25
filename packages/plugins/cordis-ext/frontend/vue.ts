import {
    computed, getCurrentInstance, onScopeDispose, shallowRef,
    type App, type ComponentInternalInstance, type ComputedRef, type Plugin
} from 'vue'
import {
    activeResolver, createStaticResolver, installServiceResolver,
    resolveService, subscribeResolverChange, useService as useCoreService,
    type ResolvableToken, type ServiceResolver, type UseServiceOptions as CoreUseServiceOptions
} from '../resolver.ts'
import type { Contribution } from '../backend/contribution.ts'

// Vue 只用于确定当前组件所属的容器。应用之间不继承；嵌入工作区可替换整棵子树的容器。
const apps = new WeakMap<App, ServiceResolver>()
const scopes = new WeakMap<ComponentInternalInstance, ServiceResolver>()
const empty = createStaticResolver([])

function currentResolver(): ServiceResolver {
  const instance = getCurrentInstance()
  if (!instance) return activeResolver()
  for (let owner: ComponentInternalInstance | null = instance; owner; owner = owner.parent) {
    const resolver = scopes.get(owner)
    if (resolver) return resolver
  }
  return apps.get(instance.appContext.app) ?? empty
}

export function createVueDiPlugin(resolver: ServiceResolver): Plugin {
  return {
    install(app) {
      apps.set(app, resolver)
      // 浏览器中的非组件模块也读宿主端口。SSR 的应用容器不可发布到进程全局。
      if (typeof window !== 'undefined') app.onUnmount(installServiceResolver(resolver))
    }
  }
}

/** 嵌入独立工作区时隔离整个容器，包括未绑定的可选服务。 */
export function useResolverScope(resolver: ServiceResolver): void {
  const owner = getCurrentInstance()
  if (!owner) throw new Error('组件 DI 作用域只能在 setup 中创建')
  scopes.set(owner, resolver)
}

/** 当前布局拥有的服务（如设置抽屉）；其它 token 仍由原容器负责。 */
export function bindScopedService<T>(token: ResolvableToken<T>, value: T): void {
  const parent = currentResolver()
  // 用 Map 按 token 分派：直接 `key === token` 会在「同一个包被两个 program 各加载一次」时
  // 被判成无重叠比较（TS2367），而这里本来就是「是不是同一个 token」的身份判断。
  const overrides = new Map<unknown, ServiceResolver>([[token, createStaticResolver([[token, value]])]])
  useResolverScope({ getAll: (key, options) => (overrides.get(key) ?? parent).getAll(key, options) })
}

/**
 * `useService(token)` 的可选参数。
 *
 * 取服务只有这一个入口，三种形态靠参数表达，不再有 `injectService` / `requireService` 两个别名：
 *
 * - 缺省：**必选**。未装配立即抛错 —— 缺装配是宿主接线错误，静默降级只会让页面看起来坏了。
 * - `optional`：可选能力。未装配返回 `undefined`，由调用方决定「这个功能在不在」。
 * - `reactive`：服务会随插件装卸变化时用。返回 `ComputedRef`，订阅容器变更后重算；
 *   隐含 `optional`（能被卸掉就必然可能是 `undefined`）。必须在 `setup` / `effectScope` 内调用。
 */
export interface UseServiceOptions extends CoreUseServiceOptions {
  reactive?: boolean
}

/** 必选服务：未装配立即抛错。 */
export function useService<T>(token: ResolvableToken<T>): T
/** 热插拔下会变化的服务：返回随容器装卸重算的计算属性。 */
export function useService<T>(token: ResolvableToken<T>, options: { reactive: true }): ComputedRef<T | undefined>
/** 可选能力：未装配返回 `undefined`，调用方自己判在不在。 */
export function useService<T>(token: ResolvableToken<T>, options: { optional: true; reactive?: false }): T | undefined
export function useService<T>(
  token: ResolvableToken<T>,
  options?: UseServiceOptions
): T | undefined | ComputedRef<T | undefined>
export function useService<T>(
  token: ResolvableToken<T>,
  options: UseServiceOptions = {}
): T | undefined | ComputedRef<T | undefined> {
  if (options.reactive) return reactiveService(token)
  const resolver = currentResolver()
  return options.optional
    ? useCoreService(token, { optional: true }, resolver)
    : useCoreService(token, resolver)
}

/** 热装卸会使计算属性重新解析；捕获 setup 时的容器，而非重算时的活动组件。 */
function reactiveService<T>(token: ResolvableToken<T>): ComputedRef<T | undefined> {
  const resolver = getCurrentInstance() ? currentResolver() : undefined
  const revision = shallowRef(0)
  onScopeDispose(subscribeResolverChange(() => (revision.value += 1)))
  return computed(() => {
    void revision.value
    return useCoreService(token, { optional: true }, resolver)
  })
}

/**
 * 取一个贡献点的**全部**实现，按 `order` 升序，随容器绑定变化重算。
 *
 * 这是 `getAll` 在 Vue 侧的唯一入口：页面不再自己 `subscribe + shallowRef`，
 * 也不再有第二个「贡献注册表」对象需要注入 —— 容器就是那张表。
 *
 * 三个约定（与 {@link Contribution} 一致）：
 *
 * - 返回 `ComputedRef`，因为贡献会随插件装卸变化；挂载时读一次布尔值，之后就一直错。
 * - 已按 `order` 升序排好，省略 `order` 视为 `0`；消费方**不要**再排一次。
 * - 引用稳定：绑定发生变化但贡献列表逐项相同（同一个对象、同样顺序）时，返回上一次
 *   的数组。否则任何一次无关的容器变更都会让下游 `computed` 重新求值、重渲染顶栏。
 *
 * 必须在 `setup` / `effectScope` 内调用（要注册解绑订阅）。
 */
export function useAll<T extends Contribution>(token: ResolvableToken<T>): ComputedRef<readonly T[]> {
  // 与 `reactiveService` 同一手法：捕获 setup 时的容器，重算时不再问「当前组件是谁」。
  const resolver = getCurrentInstance() ? currentResolver() : undefined
  const revision = shallowRef(0)
  onScopeDispose(subscribeResolverChange(() => (revision.value += 1)))
  let previous: readonly T[] = []
  return computed<readonly T[]>(() => {
    void revision.value
    const items = [...(resolver ?? activeResolver()).getAll<T>(token, { optional: true })]
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
    if (items.length === previous.length && items.every((item, index) => item === previous[index])) {
      return previous
    }
    previous = items
    return items
  })
}
