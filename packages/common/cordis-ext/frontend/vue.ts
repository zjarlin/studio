import { inject, type App, type InjectionKey, type Plugin } from 'vue'
import type { ServiceToken, Token } from './index.ts'

export interface ServiceResolver {
  getAll<T>(token: ServiceToken<T> | Token<T>): T[]
}

/** Vue 只注册这一份通用解析器，不按业务服务重复 app.provide。 */
export const SERVICE_RESOLVER_KEY: InjectionKey<ServiceResolver> = Symbol.for(
  'zjarlin.di.service-resolver',
)

/** 把 Inversify/Cordis 的解析器接入 Vue 组件树。 */
export function createVueDiPlugin(resolver: ServiceResolver): Plugin {
  return {
    install(app: App) {
      app.provide(SERVICE_RESOLVER_KEY, resolver)
    },
  }
}

/**
 * 从当前 Vue 组件上下文解析服务。
 *
 * 服务是可选装配的：没有 Vue resolver 或没有对应绑定时返回 undefined；
 * 同一个 token 出现多个绑定则属于宿主配置错误，不能静默取第一个实现。
 */
export function injectService<T>(token: ServiceToken<T> | Token<T>): T | undefined {
  const resolver = inject(SERVICE_RESOLVER_KEY)
  const services = resolver?.getAll(token) ?? []
  if (services.length > 1) {
    throw new Error(`服务 ${describeToken(token)} 存在多个绑定，无法解析唯一实现`)
  }
  return services[0]
}

/** 必选服务未装配时提示具体 token。 */
export function requireService<T>(token: ServiceToken<T> | Token<T>): T {
  const service = injectService(token)
  if (service === undefined) {
    throw new Error(`未装配服务：${describeToken(token)}`)
  }
  return service
}

function describeToken(token: ServiceToken<unknown> | Token<unknown>): string {
  if (typeof token === 'symbol') return token.toString()
  return (token as Function).name || 'anonymous'
}
