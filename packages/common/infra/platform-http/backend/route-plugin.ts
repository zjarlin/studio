/**
 * Elysia 官方插件入口。
 *
 * 兼容期的 `defineRouteApp` 会把 Elysia 包成 `RouteApp`，再由旧宿主统一分发。
 * 新传输不再需要那层分发：功能包直接返回 Elysia 实例，宿主用 `.use()` 组合，
 * `~Routes` 由 Elysia 自身累积给 Eden 使用。
 *
 * 这个工厂只补齐平台级横切能力（鉴权、访问日志、请求上下文），不改变官方的
 * 路由链与类型累积。每次调用都会创建独立实例，禁止把工厂产物当容器单例复用。
 */
import { Elysia, type AnyElysia, type RouteBase } from "elysia"

import {
  ANONYMOUS_CONTEXT,
  platformError,
  type HttpContext,
} from "@zjarlin/platform-http-contract/shared"
import { installMultipartErrorFactory } from "@zjarlin/platform-wire/backend"

import { installRouteAspects } from "./aspects.ts"
import { ROUTE_CONTEXT, assertRouteKey } from "./route-app.ts"
import { installRouteAuthAspect } from "./route-auth.ts"
import { installRouteLog } from "./route-log.ts"

/** 功能包交给宿主 `.use()` 的 Elysia 插件契约。 */
export type ElysiaPlugin<Routes extends RouteBase = RouteBase> = Elysia<
  any,
  any,
  any,
  any,
  Routes,
  any,
  any
>

/** 建插件时固定下来的模块身份与前缀。 */
export interface RoutePluginOptions<Prefix extends string> {
  /** Elysia 插件名；同一宿主内应保持唯一。 */
  readonly name: string
  /** 本功能包的绝对路径前缀，例如 `/tunnel`。 */
  readonly prefix: Prefix
}

/**
 * 传给 `configure` 的 Elysia 实例。
 *
 * 路由处理器可以像官方写法一样直接解构 `context`，其值来自宿主鉴权后挂在
 * `Request` 上的平台上下文。缺失时使用匿名上下文，后续非匿名路由由切面给出 401。
 */
export type RoutePluginApp<Prefix extends string> = Elysia<
  Prefix,
  {
    decorator: {}
    store: {}
    derive: { context: HttpContext }
    resolve: {}
  }
>

/**
 * 取请求携带的平台上下文。
 *
 * 官方 Elysia 组合根负责在鉴权完成后把 `HttpContext` 挂到 `Request` 符号上；
 * 这里不重新解析令牌，也不建立第二套登录态。未挂上下文时显式返回匿名上下文，
 * 让鉴权切面按默认拦截规则给出 401。
 */
export function requestHttpContext(request: Request): HttpContext {
  const context = (request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT]
  if (context === null || context === undefined) return ANONYMOUS_CONTEXT
  return context as HttpContext
}

/**
 * 创建一个独立的功能包插件。
 *
 * `configure` 收到的实例已经安装平台切面与上下文派生。返回类型保留
 * `configure` 的真实链式结果，因此调用方的 `~Routes` 不会因为经过工厂而擦除。
 */
export function createRoutePlugin<
  const Prefix extends string,
  const Plugin extends AnyElysia,
>(
  options: RoutePluginOptions<Prefix>,
  configure: (app: RoutePluginApp<Prefix>) => Plugin,
): Plugin {
  assertRouteKey(options.prefix)
  installRouteAuthAspect()
  installMultipartErrorFactory((message) => platformError("validation", message))

  const elysia = new Elysia({
    name: options.name,
    aot: false,
    prefix: options.prefix,
  })

  installRouteAspects(elysia)
  installRouteLog(elysia, { routeKey: options.prefix })

  const app = elysia.derive({ as: "global" }, ({ request }) => ({
    context: requestHttpContext(request),
  })) as RoutePluginApp<Prefix>

  return configure(app)
}
