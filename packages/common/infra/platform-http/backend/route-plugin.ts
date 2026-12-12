/**
 * Elysia 官方插件入口。
 *
 * 兼容期的 `createRoutePlugin` 会把 Elysia 包成 `Elysia 插件`，再由旧宿主统一分发。
 * 新传输不再需要那层分发：功能包直接返回 Elysia 实例，宿主用 `.use()` 组合，
 * `~Routes` 由 Elysia 自身累积给 Eden 使用。
 *
 * 这个工厂只补齐平台级横切能力（鉴权、访问日志、请求上下文），不改变官方的
 * 路由链与类型累积。每次调用都会创建独立实例，禁止把工厂产物当容器单例复用。
 */
import { Elysia, type AnyElysia, type RouteBase } from "elysia"

import {
  ANONYMOUS_CONTEXT,
  isPlatformError,
  isRawRouteResponse,
  platformError,
  type HttpContext,
} from "@zjarlin/platform-http-contract/shared"
import { installMultipartErrorFactory } from "@zjarlin/platform-wire/backend"

import { installRouteAspects } from "./aspects.ts"
import { RAW_BODY, RAW_BYTES, ROUTE_BUSINESS_CODE, ROUTE_CONTEXT, assertRouteKey } from "./route-app.ts"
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
/**
 * `createRoutePlugin("/system/post", app => ...)` 与
 * `createRoutePlugin({ name, prefix }, app => ...)` 都是官方插件工厂。
 *
 * 第一种给现有功能包的迁移用：前缀就是插件身份，名字自动唯一，避免两个
 * Controller 挂同一前缀时被 Elysia 按 name 去重丢掉。
 */
export function createRoutePlugin<Ctx = unknown, const Plugin extends AnyElysia = AnyElysia>(
  prefix: string,
  configure: (app: AnyElysia) => Plugin,
): Plugin
export function createRoutePlugin<
  const Prefix extends string,
  const Plugin extends AnyElysia,
>(
  options: RoutePluginOptions<Prefix>,
  configure: (app: RoutePluginApp<Prefix>) => Plugin,
): Plugin
export function createRoutePlugin(
  prefixOrOptions: string | RoutePluginOptions<string>,
  configure: (app: AnyElysia) => AnyElysia,
): AnyElysia {
  const options = typeof prefixOrOptions === "string"
    ? { name: uniquePluginName(prefixOrOptions), prefix: prefixOrOptions }
    : prefixOrOptions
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

  const app = elysia
    .onParse({ as: "global" }, async ({ request, contentType }) => captureBody(request, contentType))
    .derive({ as: "global" }, async ({ request }) => {
      await ensureRawBody(request)
      return {
        context: requestHttpContext(request),
        rawBody: rawBodyOf(request),
        rawBytes: rawBytesOf(request),
      }
    })
    .onAfterHandle({ as: "global" }, ({ response }) =>
      isRawRouteResponse(response) ? response.response : undefined,
    )
    /**
     * 字符串业务值也按 JSON 写回。
     *
     * Elysia 默认把裸字符串当 `text/plain`（实测：`/system/area/get-by-ip`
     * 回 `新星市`、`/infra/file/upload` 回裸 url，`content-type` 为空）。
     * 但本仓的契约是「成功体是业务 JSON」：前端 `session-client` 用
     * `JSON.parse` / 保真解析读正文，裸文本会直接抛解析错误 —— 文件上传与
     * 地区名查询在浏览器里静默失败，而路由与类型检查都是绿的。
     *
     * 只处理**字符串**这一种：对象/数组/布尔/数字本来就是合法 JSON；`Response`
     * （文件字节、SSE）在上一钩子已经原样返回。报错路径返回的是错误对象，不进这里。
     */
    .onAfterHandle({ as: "global" }, ({ response, set }) => {
      if (typeof response !== "string") return undefined
      set.headers["content-type"] = "application/json; charset=utf-8"
      return JSON.stringify(response)
    })
    .onError({ as: "global" }, ({ code, error, request, set }) => officialError(code, error, set, request)) as unknown as RoutePluginApp<string>

  return configure(app)
}

let pluginSerial = 0

function uniquePluginName(prefix: string): string {
  const slug = prefix.replace(/^\//, "").replace(/\//g, "-") || "root"
  pluginSerial += 1
  return `${slug}-${pluginSerial}`
}

async function captureBody(request: Request, contentType: string | undefined): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined
  const carrier = request as unknown as Record<symbol, unknown>
  // 组合根已经挂过原文时不要再读流，也不要把空串交回给 Elysia 再解析一次。
  if (typeof carrier[RAW_BODY] === "string") return { captured: true }
  if (request.body === null) {
    // 空体也是「原始字节」的一种：与 `request.arrayBuffer()` 对空体的结果一致。
    // 不挂 `RAW_BYTES` 会让带 `rawBody` 的端点（上传）把「客户端没发体」
    // 误判成装配缺陷（`bytesOf(undefined)` 抛普通 Error → 500）。
    carrier[RAW_BODY] = ""
    carrier[RAW_BYTES] = new Uint8Array(0)
    return { captured: true }
  }
  const bytes = new Uint8Array(await request.arrayBuffer())
  carrier[RAW_BYTES] = bytes
  carrier[RAW_BODY] = new TextDecoder("utf-8").decode(bytes)
  const type = (contentType ?? request.headers.get("content-type") ?? "").toLowerCase()
  if (type.includes("multipart/form-data") || type.includes("application/octet-stream")) {
    return bytes
  }
  // 返回对象，避免 Elysia 把原文再当 JSON 解析。处理器读的是上面的原文符号，
  // 空体、空白和字面量 null 仍由 receiveTextBody 自己决定。
  return { captured: true }
}

async function ensureRawBody(request: Request): Promise<void> {
  const carrier = request as unknown as Record<symbol, unknown>
  if (typeof carrier[RAW_BODY] === "string") return
  if (request.method === "GET" || request.method === "HEAD" || request.body === null || request.bodyUsed) {
    carrier[RAW_BODY] = ""
    if (carrier[RAW_BYTES] === undefined) carrier[RAW_BYTES] = new Uint8Array(0)
    return
  }
  const bytes = new Uint8Array(await request.arrayBuffer())
  carrier[RAW_BYTES] = bytes
  carrier[RAW_BODY] = new TextDecoder("utf-8").decode(bytes)
}

function rawBodyOf(request: Request): string {
  const value = (request as unknown as Record<symbol, unknown>)[RAW_BODY]
  return typeof value === "string" ? value : ""
}

function rawBytesOf(request: Request): Uint8Array | undefined {
  const value = (request as unknown as Record<symbol, unknown>)[RAW_BYTES]
  return value instanceof Uint8Array ? value : undefined
}

function officialError(
  code: string | number | undefined,
  error: unknown,
  set: { status?: number | string },
  request?: Request,
): unknown {
  const businessCode = businessCodeOf(error)
  if (businessCode !== undefined) {
    set.status = 400
    const message = messageOf(error)
    return { code: businessCode, message, msg: message }
  }
  if (isPlatformError(error)) {
    set.status = error.status
    return { message: error.message, msg: error.message, kind: error.kind }
  }
  // 未注册路径与方法不匹配都交给 Elysia 原生 404，不再翻译成信封。
  if (code === "NOT_FOUND") return undefined
  if (code === "VALIDATION" || code === "PARSE" || error instanceof SyntaxError) {
    // 没登录时先 401，避免坏 JSON 的解析文案把「端点存在」泄漏出去。
    if (request !== undefined && !hasPrincipal(request)) {
      set.status = 401
      return { message: "未登录或令牌已失效", msg: "未登录或令牌已失效", kind: "authentication" }
    }
    set.status = 400
    const message = messageOf(error)
    const visible = message.startsWith("JSON Parse error") ? "JSON 格式非法" : message
    return { message: visible, msg: visible }
  }
  set.status = 500
  return { message: "服务器内部错误", msg: "服务器内部错误" }
}

function hasPrincipal(request: Request): boolean {
  const context = (request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] as
    | { principal?: unknown }
    | undefined
  return context?.principal !== undefined && context.principal !== null
}

function businessCodeOf(error: unknown): number | undefined {
  if (error === null || typeof error !== "object") return undefined
  const value = (error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]
  return typeof value === "number" ? value : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== "" ? error.message : "服务器内部错误"
}
