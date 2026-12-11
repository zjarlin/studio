/**
 * 鉴权切面：**一条**声明守住全部非匿名路由。
 *
 * ## 它替掉的是什么
 *
 * 旧写法是每条路由第一行手写 `requirePrincipalOf(context)`（本仓 150 处）。它有三个
 * 结构性缺陷，都不是「人不够仔细」能解决的：
 *
 * | 缺陷 | 后果 |
 * | --- | --- |
 * | 漏写不报错 | 那条端点静默变成匿名可访问，测试通常只覆盖到已写的那几条 |
 * | 与参数解析的次序靠人守 | 鉴权放到读体之后 → 坏 JSON 先报 400，泄露「端点存在」 |
 * | 每处各写一句文案 | 同一类失败出现两句提示，前端按文案判断登出就会分裂 |
 *
 * 切面把这三条一次解决：**默认守全部路由**，而不是「记得守的那几条」。
 *
 * ## 默认守 + 显式开口
 *
 * 判据只有一条：路由的 `anonymous` 不是 `true` 就需要主体。
 * `undefined` 也拦 —— 那是旧协议的默认（没写 `detail.anonymous` 就是受保护）。
 * 这条默认值方向是安全的那一侧：**忘了标注**得到 401（可发现），
 * 而「忘了加校验」得到 200（不可发现）。
 *
 * ## 为什么文案可配
 *
 * 旧协议（JVM）是 `未登录或令牌已失效`，平台层默认是 `未登录`。两个都真实存在：
 * 走适配器网关的请求看到前者，直接 `handle` 的用例看到后者。文案是**宿主协议**的
 * 一部分，本包不替宿主选，只要求显式给一个 —— 缺省时用平台默认，并在诊断里可见。
 */

import type { JoinPoint } from '../shared/advice.ts'
import { defineAspect, type CompiledAspect } from '../shared/aspect.ts'
import { currentContext } from './call-context.ts'
import { routeTargetOf, ROUTE_KIND_MARK } from './route-target.ts'

/** 平台默认的 401 文案（与 `@zjarlin/platform-http-contract/shared` 的 `PLATFORM_ERROR_MESSAGES.authentication` 一致）。 */
export const DEFAULT_UNAUTHENTICATED_MESSAGE = '未登录'

/** 鉴权切面的选项。 */
export interface AuthAspectOptions {
  /**
   * 缺主体时的报错文案。
   *
   * 旧协议（JVM / 适配器网关）用 `未登录或令牌已失效`；平台层默认是 `未登录`。
   * 同一个进程里只该有一个值 —— 否则「同一次会话失效」在两个端点上给出两句提示。
   */
  readonly message?: string
  /** 切面 id。默认 `route.auth`（诊断与冲突报错靠它）。 */
  readonly id?: string
  /**
   * 额外判定：返回 `true` 表示这条路由**确实**可以匿名。
   *
   * 用于「路由没标 `anonymous`，但它在语义上确实是公开的」那类历史端点
   * （登录、验证码、健康检查）。给一个**声明式**的清单而不是在 handler 里写
   * `if (path === …) return` —— 后者会把「哪些端点是公开的」散进业务代码，
   * 而审计要的是一处能读全的清单。
   */
  readonly anonymousRoutes?: (route: { readonly method: string; readonly path: string }) => boolean
  /** 切面顺序；默认 `-1000`（鉴权必须最先跑：它决定了后面能不能看到任何数据）。 */
  readonly order?: number
}

/**
 * 造一条鉴权切面。
 *
 * ```ts
 * const auth = createAuthAspect({ message: '未登录或令牌已失效' })
 * registry.register(auth)
 * ```
 *
 * 抛的错形状必须与 `platformError('authentication')` 一致（`kind` + `status`），
 * 而不是自定义 Error 子类：适配器与 Elysia 的 `onError` 都按**形状**判断
 * （`isPlatformError` 只看 `kind` 是否在表里），做成 `instanceof` 会在跨包 /
 * 跨 realm 时失效。
 */
export function createAuthAspect(options: AuthAspectOptions = {}): CompiledAspect {
  const message = options.message ?? DEFAULT_UNAUTHENTICATED_MESSAGE
  return defineAspect({
    id: options.id ?? 'route.auth',
    // 只谈路由：`marked('Route')` 由路由织入器给每条路由打上，业务类上不会有这个标记。
    pointcut: `marked('${ROUTE_KIND_MARK}')`,
    order: options.order ?? -1000,
    before: (joinPoint) => {
      const target = routeTargetOf(joinPoint.context)
      if (target === undefined) {
        // 没有路由事实 = 这条切面被织到了非路由成员上。抛错而不是放行：
        // 「写法不对所以永远不生效」是本包反复要避免的静默失效形态。
        throw new Error(
          `鉴权切面 \`${options.id ?? 'route.auth'}\` 只能在路由层生效，`
            + `但它命中了 ${joinPoint.member.className}.${joinPoint.member.name}（没有路由上下文）。`,
        )
      }
      if (target.anonymous === true) return
      if (options.anonymousRoutes?.(target) === true) return
      if (principalOf(joinPoint) === undefined) throw authenticationError(message)
    },
  })
}

/**
 * 从连接点里取登录主体。
 *
 * 两条来源，按可信度排：
 * 1. **连接点入参**里的 `context.principal`（Elysia 的处理器上下文；适配器已经把它
 *    解析好并挂在 Request 符号上，再由 `derive` 取出来 —— 这是唯一经过验证的那份）；
 * 2. **流程上下文**（{@link currentContext}）：给「处理器不接收 `context` 形参，
 *    只在服务里取」的那种写法。这正是把登录态从逐层传参改成 DI 的那条路。
 *
 * 刻意**不看**入参的其它字段：处理器可能把上下文拆开传，那属于业务层的自由，
 * 切面去猜会把「某个恰好叫 principal 的业务字段」当成登录态。
 */
export function principalOf(joinPoint: JoinPoint): unknown {
  const fromArgs = principalInRouteContext(joinPoint.args[0])
  if (fromArgs !== undefined) return fromArgs
  return principalInRouteContext(currentContext())
}

/** 从一个「处理器上下文或 `HttpContext`」里取主体；取不到回 `undefined`。 */
function principalInRouteContext(context: unknown): unknown {
  if (context === null || typeof context !== 'object') return undefined
  // 处理器上下文形态（Elysia）：`{ context: HttpContext }`。
  const nested = (context as { context?: { principal?: unknown } }).context
  if (nested !== null && typeof nested === 'object') {
    const principal = (nested as { principal?: unknown }).principal
    if (principal !== undefined && principal !== null) return principal
  }
  // 直接的 `HttpContext` 形态（流程上下文里放的就是它）。
  const principal = (context as { principal?: unknown }).principal
  return principal === null ? undefined : principal
}

/**
 * 平台形状的 401。
 *
 * 字段与 `@zjarlin/platform-http-contract/shared` 的 `platformError` 逐字一致：
 * `kind` 是**平台错误种类**（适配器与 Elysia 的 `onError` 都按它查表），
 * `status` 是 HTTP 语义的状态码。本包不 import 那个工厂 —— 它也属于某个具体平台，
 * 而 `aspectt` 要能被任何宿主用；形状相同、来源独立是有意的。
 */
export function authenticationError(message: string): Error & { readonly kind: 'authentication'; readonly status: 401 } {
  return Object.assign(new Error(message), { kind: 'authentication' as const, status: 401 as const })
}
