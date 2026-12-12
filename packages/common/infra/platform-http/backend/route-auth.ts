/**
 * 路由鉴权的**唯一**实现：一条切面守住全部非匿名路由。
 *
 * ## 它替掉的是什么
 *
 * 本仓曾经在 30 多个功能包、150 处路由处理器里手写：
 *
 * ```ts
 * .get('/pages/:code', ({ request, context }) => {
 *   requirePrincipalOf(context)      // ← 这一行
 *   return this.pages.read(context, …)
 * })
 * ```
 *
 * 三个结构性缺陷，都不是「人不够仔细」能修的：
 *
 * | 缺陷 | 后果 |
 * | --- | --- |
 * | 漏写不报错 | 那条端点静默变成匿名可访问；测试只覆盖写了的那些 |
 * | 与业务代码混在同一个函数里 | 「这个端点要求登录吗」要读完整段才能回答 |
 * | 每处各写一句文案 | 同一类失败出现两句提示 |
 *
 * 现在只剩一条声明（{@link installRouteAuthAspect}），并且 `createRoutePlugin`
 * 建路由时**自动装上** —— 「忘了加鉴权」从「可能发生」变成「结构上不可能」。
 *
 * ## 默认方向：拦住
 *
 * 判据是「路由的 `detail.anonymous !== true`」。`undefined`（没写）也拦 ——
 * 那是旧协议的默认（Kotlin 侧没标匿名就是受保护）。这条默认值方向在安全的那一侧：
 * 忘了标注 → 401（立刻发现），而不是忘了校验 → 200（发现不了）。
 *
 * ## 文案为什么是 `未登录或令牌已失效`
 *
 * 这是旧协议（Kotlin `INVALID_TOKEN_MESSAGE`）的原文，已发布的前端产物与 JVM
 * 都逐字比对过它。平台层 `PLATFORM_ERROR_MESSAGES.authentication`（`未登录`）
 * 是**另一条**通道：`requireCatalogInstaller` 这类「服务所有调用方」的校验用它。
 *
 * 两者并存是有意的，但**同一次会话失效只该给一句话**。所以本切面统一用旧协议文案：
 * 它守的是「路由层」（等价于 JVM 的网关），而网关那一层给的正是这句。
 */

import {
  createAspectRegistry,
  processAspectRegistry,
  type AspectRegistry,
} from "@zjarlin/aspectt/shared"
import {
  authenticationError,
  createAuthAspect,
  currentCall,
  currentContext,
  type CallFrame,
} from "@zjarlin/aspectt/http"
import type { HttpContext } from "@zjarlin/platform-http-contract/shared"

/**
 * 旧协议的「需要登录」文案（Kotlin `INVALID_TOKEN_MESSAGE`）。
 *
 * 与 `system-api` 的 `LEGACY_INVALID_TOKEN_MESSAGE` 是同一个值：那边是适配器
 * 网关抛的，这边是路由切面抛的，两处必须逐字一致 —— 否则「同一个请求取决于
 * 哪一层先拦到」就会给出两句不同的提示，而前端是按文案判断「跳登录」的。
 */
export const ROUTE_AUTH_MESSAGE = "未登录或令牌已失效"

/** 本平台鉴权切面的 id（诊断与冲突报错靠它）。 */
export const ROUTE_AUTH_ASPECT_ID = "platform-http.route-auth"

/** 装默认鉴权切面；已装过就返回 no-op 句柄（自动装配路径上不能抛）。 */
export function installRouteAuthAspect(
  registry: AspectRegistry = processAspectRegistry,
  options: { readonly message?: string; readonly id?: string } = {},
): () => void {
  const id = options.id ?? ROUTE_AUTH_ASPECT_ID
  // 幂等按 id 判：`createRoutePlugin` 每建一个 Elysia 插件 都会调一次，
  // 重复注册会抛「id 重复」—— 那条错误会让宿主在建第二个 Controller 时就起不来。
  if (registry.get(id) !== undefined) return () => {}
  return registry.register(createRouteAuthAspect(options))
}

/**
 * 造切面本体。
 *
 * 与 `@zjarlin/aspectt/http` 的 `createAuthAspect` 的分工：那个是**通用**的
 * （文案、开口清单都由调用方给），以「路由层」为唯一判据；这个是**本平台**的
 * （固定旧协议文案与默认 id）。库不替平台选策略，平台也不把策略塞进库。
 */
export function createRouteAuthAspect(options: { readonly message?: string; readonly id?: string } = {}) {
  return createAuthAspect({
    message: options.message ?? ROUTE_AUTH_MESSAGE,
    id: options.id ?? ROUTE_AUTH_ASPECT_ID,
  })
}

/**
 * 当前调用的身份载体（`HttpContext`）。
 *
 * 这是「从 DI 拿登录态」的入口：服务层不再需要 `context` 形参，直接调它。
 * 值来自 `Elysia 分发` 建的流程上下文（见 `aspects.ts` 的 `withCallFrame`），
 * 所以**并发请求之间不会串号**（每个异步调用链一份）。
 *
 * 不在任何调用里时返回 `undefined`：定时任务 / 启动期 / 单测直接调 service
 * 本来就没有登录态，给一个「匿名上下文」会让「定时任务被当成匿名用户」变成合法行为。
 */
export function currentHttpContext(): HttpContext | undefined {
  return currentContext<HttpContext>()
}

/** 当前调用帧（含 `label` / `routeKey`，供日志与诊断）。 */
export function currentRouteFrame(): CallFrame<HttpContext> | undefined {
  return currentCall<HttpContext>()
}

/**
 * 取当前登录主体；没有就抛 401（旧协议文案）。
 *
 * 它替代 `requirePrincipalOf(context)`：区别只在**入参从哪儿来** ——
 * 那个要你把 `context` 一路传下来，这个自己去流程上下文里取。
 *
 * ```ts
 * // 旧：每一层都要多一个形参
 * async read(context: HttpContext, code: string) {
 *   requirePrincipalOf(context)
 *   …
 * }
 *
 * // 新：服务不接收身份载体，需要主体时现取
 * async read(code: string) {
 *   const principal = requireCurrentPrincipal()
 *   …
 * }
 * ```
 *
 * 注意：路由层已经由切面拦过，所以这里通常**只为拿 `userId`**。它在服务层仍然
 * 保留一次判空 —— 定时任务与直接调 service 的路径不经过切面。
 */
export function requireCurrentPrincipal(): NonNullable<HttpContext["principal"]> {
  const principal = currentHttpContext()?.principal
  if (principal === undefined || principal === null) {
    throw authenticationError(ROUTE_AUTH_MESSAGE)
  }
  return principal
}

/** 当前访问租户：`visitTenantId` 优先，回落主体租户，都没有得到 `null`。 */
export function currentVisitTenantId(): string | null {
  const context = currentHttpContext()
  if (context === undefined) return null
  const visit = context.visitTenantId
  if (visit !== undefined && visit !== null) return visit
  return context.principal?.tenantId ?? null
}

/** 当前登录用户 id；未登录得到 `null`（与 `visitTenantIdOf` / `userIdOf` 同一条判据）。 */
export function currentUserId(): number | null {
  return currentHttpContext()?.principal?.userId ?? null
}

/** 用例与「重新装配」用：清空注册表（会一并清掉其它切面）。 */
export function resetRouteAuthAspect(registry: AspectRegistry = processAspectRegistry): void {
  registry.clear()
}

/** 独立注册表（用例、按请求装配）。 */
export const createRouteAuthRegistry: () => AspectRegistry = createAspectRegistry
