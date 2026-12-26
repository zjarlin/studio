import { platformError, type HttpContext, type LoginPrincipal } from '@zjarlin/platform-http-contract/shared'
import { LEGACY_INVALID_TOKEN_MESSAGE } from '../shared/index.ts'

/**
 * 旧协议下的「要求已登录」。
 *
 * 为什么不能用 `@zjarlin/platform-http-contract/shared` 的 `requirePrincipal`：那个函数的
 * 401 文案是平台默认的 `未登录`，而旧协议（也就是 JVM 那一侧）统一是
 * `未登录或令牌已失效`。前端按文案判断「跳登录」，两句话会让同一次会话失效
 * 在不同端点上表现成两种行为。
 *
 * 适配器网关已经在调用功能包之前拦过匿名请求，所以这个函数在 HTTP 路径上
 * 通常不会触发；保留它是因为功能包的 `handle` 也被包内用例直接调用
 * （不经适配器），以及将来可能有第二条装配路径。**文案必须与网关一致**，
 * 否则「同一个请求，取决于哪一层先拦到」就会给出两句话。
 */
export function requireLegacyPrincipal(context: HttpContext): LoginPrincipal {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authentication', LEGACY_INVALID_TOKEN_MESSAGE)
  }
  return principal
}
