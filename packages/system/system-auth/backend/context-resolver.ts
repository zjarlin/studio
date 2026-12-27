import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { isPlatformError, platformError } from '@zjarlin/platform-http-contract/shared'
import {
  LEGACY_INVALID_TOKEN_MESSAGE,
  type SystemRequestContextResolver,
} from '@zjarlin/system-api/shared'
import { buildAuthenticatedHttpContext, buildHttpContext, parseTenantHeaders } from './context.ts'
import type { JwtTokenService } from './tokens.ts'

/**
 * 把令牌服务接到旧协议的上下文解析器上。
 *
 * 为什么要有这一层：`@zjarlin/system-api` 的 REST 适配器只声明「怎么拿上下文」
 * （`SystemRequestContextResolver`），它不读 JWT 密钥、不建 `jose` 实例 —— 那些是
 * 认证包的事。反过来认证包也不该知道 `/admin-api/**` 有哪些端点。
 *
 * `anonymous` 不是「什么都不做」：租户请求头仍要校验。少这一步，匿名请求带
 * 非法 `tenant-id` 会被当成合法（Kotlin 侧 `configureTenantContextValidation`
 * 对所有请求生效），而登录页刚好是唯一会带租户号的匿名请求。
 *
 * 放在 `system-auth` 而不是宿主：这两个函数的全部输入都是本包的
 * （`JwtTokenService` + `buildAuthenticatedHttpContext`），留在宿主的唯一后果
 * 是「那份副本只有这个宿主有」，换宿主就要重写一遍。
 */
export function createRequestContextResolver(
  tokens: Pick<JwtTokenService, 'verifyAccess'>,
): SystemRequestContextResolver {
  return {
    validate(headers: Headers) {
      // 只解析、不要结果：目的是让非法的 `tenant-id` / `visit-tenant-id` 在**路由
      // 匹配之前**就抛 400。Kotlin 的 `TenantContextValidation` 是 `Application.onCall`，
      // 182 实测 `GET /nope` 带坏租户头回的是 `请求头 tenant-id 必须是整数`，不是 404。
      parseTenantHeaders(headers)
    },
    anonymous(headers: Headers) {
      return buildHttpContext(headers, null, null)
    },
    async authenticated(headers: Headers) {
      try {
        return await buildAuthenticatedHttpContext(headers, tokens)
      } catch (error) {
        // 验签失败在旧协议上必须是 JVM 那句 `未登录或令牌已失效`（缺令牌与坏令牌
        // 同一句）。`buildAuthenticatedHttpContext` 是共享能力，报的是平台默认文案
        // `未登录`，所以在**协议适配这一侧**翻译一次 —— 改共享函数会让所有调用方
        // 一起跟着变，而那些调用方没有必须对齐的 JVM 文案。
        if (isPlatformError(error) && error.kind === 'authentication') {
          throw platformError('authentication', LEGACY_INVALID_TOKEN_MESSAGE)
        }
        throw error
      }
    },
  }
}


/** 请求上下文解析器工厂；适配器选项的构造归认证包。 */
export const REQUEST_CONTEXT_RESOLVER_FACTORY: ServiceToken<RequestContextResolverFactory> =
  Symbol.for('zjarlin.system-auth.request-context-resolver-factory') as ServiceToken<RequestContextResolverFactory>

@Single(REQUEST_CONTEXT_RESOLVER_FACTORY)
export class RequestContextResolverFactory {
  create(tokens: Pick<JwtTokenService, 'verifyAccess'>): SystemRequestContextResolver {
    return createRequestContextResolver(tokens)
  }
}
