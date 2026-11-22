import {
  computed,
  inject,
  onScopeDispose,
  shallowRef,
  type App,
  type ComputedRef,
  type InjectionKey,
  type Plugin
} from 'vue'
import type { ResolvableToken, ServiceResolver } from './index.ts'
import { installServiceResolver, resolveService, subscribeResolverChange } from './index.ts'

/** Vue 只注册这一份通用解析器，不按业务服务重复 app.provide。 */
export const SERVICE_RESOLVER_KEY: InjectionKey<ServiceResolver> = Symbol.for(
  'zjarlin.di.service-resolver'
)

/**
 * 把 Inversify/Cordis 的解析器接入 Vue 组件树。
 *
 * 同时把它安装成进程级的模块解析器（`installServiceResolver`）：这样 `@ui-kit/host`
 * 那批端口在模块顶层、非组件上下文里也能读到同一个容器，独立预览与截图夹具
 * 只需要构造一个容器，不必再写一遍 `configureHostXxx()`。
 *
 * 参数就是 `ServiceResolver`（`{ getAll }`）：`Container` 与 `InversifyBridge` 都满足，
 * 调用方传 `di.container` 或 `di` 均可。
 */
export function createVueDiPlugin(resolver: ServiceResolver): Plugin {
  return {
    install(app: App) {
      app.provide(SERVICE_RESOLVER_KEY, resolver)
      installServiceResolver(resolver)
    }
  }
}

/**
 * 从当前 Vue 组件上下文解析服务。
 *
 * 服务是可选装配的：没有 Vue resolver 或没有对应绑定时返回 undefined；
 * 同一个 token 出现多个绑定则属于宿主配置错误，不能静默取第一个实现。
 */
export function injectService<T>(token: ResolvableToken<T>): T | undefined {
  const resolver = inject(SERVICE_RESOLVER_KEY, undefined)
  if (!resolver) return resolveService<T>(token)
  const services = resolver.getAll<T>(token)
  if (services.length > 1) {
    throw new Error(`服务 ${describeToken(token)} 存在多个绑定，无法解析唯一实现`)
  }
  return services[0]
}

/**
 * 服务是否可用 —— **会随装卸变化**的版本。
 *
 * `injectService()` 只在 `setup` 里读一次，拿到的是那一刻的实现。热插拔下这是错的：
 * 市场里把一个功能包卸掉，容器里的绑定没了，但组件的 `setup` 不会重跑，
 * 于是它继续握着一个已经失效的实例（或者反过来，装上之后永远看不到）。
 *
 * 这个函数的返回值是计算属性，它订阅同一个解析器变更通知，装卸后自动重算。
 * 页面需要「服务没了要改口供」时必须用它，不要用 `injectService()` 的结果去猜。
 *
 * 只在组件 `setup` / `effectScope` 内调用：订阅随作用域一起释放。
 */
export function useService<T>(token: ResolvableToken<T>): ComputedRef<T | undefined> {
  const resolver = inject(SERVICE_RESOLVER_KEY, undefined)
  // 容器绑定的变化没有 Vue 响应式来源：它发生在 Inversify 容器里，`notifyResolverChange()`
  // 只广播给订阅者。这里把广播翻成一个 ref 版本号，计算属性读它一下就有了依赖。
  const revision = shallowRef(0)
  onScopeDispose(subscribeResolverChange(() => (revision.value += 1)))
  return computed(() => {
    void revision.value
    if (!resolver) return resolveService<T>(token)
    const services = resolver.getAll<T>(token)
    if (services.length > 1) {
      throw new Error(`服务 ${describeToken(token)} 存在多个绑定，无法解析唯一实现`)
    }
    return services[0]
  })
}

/** 必选服务未装配时提示具体 token。 */
export function requireService<T>(token: ResolvableToken<T>): T {
  const service = injectService<T>(token)
  if (service === undefined) {
    throw new Error(`未装配服务：${describeToken(token)}`)
  }
  return service
}

function describeToken(token: unknown): string {
  if (typeof token === 'symbol') return token.toString()
  if (typeof token === 'function') return token.name || 'anonymous'
  return 'anonymous'
}
