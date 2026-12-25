/**
 * Runtime 编程式路由：不用类、不用装饰器，手头有实例就能挂。
 *
 * `@Controller` 那套是声明式（类体里贴注解）。运行时场景不一样：`runtime-crud`
 * 的六条端点由 `RuntimeCrud` 实例驱动，资源清单是数据，不是源码里的类 —— 这里给
 * 它一条等价的手写路径，落点与声明式完全一样（同一次 `createRoutePlugin`、
 * 同一组切面、同一份 `app.routes`），区别只是没有类这个容器。
 *
 * ```ts
 * export function runtimeCrudHttpPlugin(runtime: RuntimeCrudApi) {
 *   return createRoutePlugin('/runtime-crud', (app) =>
 *     defineRuntimeRoutes(app)
 *       .get('/resources', ({ context }) => runtime.resources(context), { summary: '查询已登记的运行期资源清单' })
 *       .get('/:code/metadata', ({ request, context }) => runtime.metadata(codeOf(request), context))
 *       // …)
 * }
 * ```
 *
 * 与声明式的对照：
 *
 * | 声明式 | 运行时 |
 * | --- | --- |
 * | `@GetMapping('/page')` 方法 | `routes.get('/page', handler, hook)` |
 * | `@PathVariable('id')` / `@RequestParam` | 处理器参数直接拿 Elysia 的 `{ params, query, request, context }` |
 * | `@RequestBody()` | `receiveObjectBody(rawBody)` / `receiveJsonBody` |
 * | `@SseMapping` | `routes.sse(path, handler)` 或 processor 返回 `sseResponse` |
 * | `@UploadMapping` + `@RequestFile` | `routes.upload(path, handler)`，`ctx.files` 已解析 |
 * | `@DownloadMapping` | `routes.download(path, handler)`，返回 `file()` 即可 |
 * | `@WebSocketMapping` | `routes.ws(path, handlers)` |
 *
 * 所有方法都是「链式返回同一个对象」，内部只调用宿主 Elysia 的 verb；不创建新的
 * Elysia，也就不会在功能包里出现第二个 `new Elysia()`。
 */

import type { AnyElysia } from "./route-app.ts"
import type { MappingHook } from "./spring-mapping.ts"
import { fileResponse, isFilePayload, type FilePayload } from "./spring-special.ts"
import { parseMultipartBody, isMultipartContentType, type MultipartPart } from "@zjarlin/platform-wire/backend"
import type { HttpContext } from "@zjarlin/platform-http-contract/shared"

/** 运行时处理器收到的那一份上下文：Elysia 给什么就是什么，额外附上已解析的 multipart。 */
export interface RouteHandlerContext {
  readonly request: Request
  readonly params: Readonly<Record<string, string>>
  readonly query: Readonly<Record<string, unknown>>
  readonly body?: unknown
  /** 原文（`createRoutePlugin` 的 `derive` 给的是空串，永不为 `undefined`）。 */
  readonly rawBody: string
  /** 原始字节；`derive` 永远给 `Uint8Array`（空体是空数组）。 */
  readonly rawBytes: Uint8Array
  /** 平台鉴权后的上下文；缺令牌时是匿名上下文对象，不是 `undefined`。 */
  readonly context: HttpContext
  /** multipart 表单（仅 `upload` 形态有）；键是 part 名，值是文本或 {@link MultipartPart}。 */
  readonly files?: Readonly<Record<string, RuntimeMultipartPart>>
  readonly set?: { status?: number | string; headers: Record<string, string> }
}

/** multipart 里一个 part 的运行时形状（与声明式的 `MultipartFile` 同形）。 */
export interface RuntimeMultipartPart {
  readonly name: string
  readonly fileName: string | null
  readonly contentType: string | null
  readonly bytes: Uint8Array
  text(): string
  readonly size: number
}

type RuntimeHandler = (context: RouteHandlerContext) => unknown
type RuntimeVerb = "get" | "post" | "put" | "delete" | "patch" | "head" | "options" | "all"

/** WebSocket 事件的运行时处理器，直接收 Elysia 的 `ws` 对象。 */
export interface RuntimeWebSocketHandlers {
  open?: (ws: unknown) => unknown
  message?: (ws: unknown, message: unknown) => unknown
  close?: (ws: unknown, code: unknown, reason: unknown) => unknown
  drain?: (ws: unknown) => unknown
}

/** 入口：把一个 Elysia（`createRoutePlugin` 的产物）包成链式注册器。 */
export interface RuntimeRoutes {
  get(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  post(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  put(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  delete(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  patch(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  /** 不限方法。 */
  all(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  /** SSE 端点：处理器返回 `Response` / `AsyncIterable` / `SseEmitter` 都行。 */
  sse(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  /** 上传端点：`ctx.files` 已按 multipart 解好。 */
  upload(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  /** 下载端点：处理器返回 `FilePayload` 时自动包成带 `Content-Disposition` 的响应。 */
  download(path: string, handler: RuntimeHandler, detail?: RouteDetailLike): RuntimeRoutes
  /** WebSocket 端点。 */
  ws(path: string, handlers: RuntimeWebSocketHandlers, detail?: RouteDetailLike): RuntimeRoutes
}

/**
 * 路由文档字段（摘要 / 栏目 / 鉴权开关），与声明式的 `detail` 同一格。
 *
 * 接受两类来源：字面量 `{ summary, tags, ... }` 与现成的 `LegacyRouteDetail`
 * （`crudDetailOf(...)` / `authDetailOf(...)` 这些**接口**类型，接口没有索引签名，
 * 不能直接赋给 `Record<string, unknown>`）。所以这里用一组可选的具名键 + 宽索引。
 */
export type RouteDetail = {
  readonly summary?: string
  readonly tags?: readonly string[]
  readonly anonymous?: boolean
  readonly [key: string]: unknown
}

/**
 * 路由方法的 `detail` 入参：宽松到能接住 `LegacyRouteDetail` 这类**接口**（无索引
 * 签名），也接住任意字面量。接口值在结构上就是 `{ summary?, tags?, ... }`，TS 只
 * 是不允许把接口赋给带索引签名的类型；这里用 `RouteDetailLike` 绕开那一条。
 */
export type RouteDetailLike =
  | RouteDetail
  | { readonly summary?: string; readonly tags?: readonly string[]; readonly anonymous?: boolean }

function routeDetail(detail: RouteDetailLike | undefined): MappingHook {
  if (detail === undefined || Object.keys(detail).length === 0) return {}
  return { detail: { ...detail } }
}

/**
 * 把宿主实例包成运行时注册器。
 *
 * 不创建新实例、不碰 `app.routes`（Elysia 自己会在注册时追加），所以之后
 * `routeSpecsOf(app)` / `app.routes` 能反查到这些路由，与声明式一条链。
 */
export function defineRuntimeRoutes(app: AnyElysia): RuntimeRoutes {
  const host = app as unknown as Record<string, unknown>
  const register = (verb: RuntimeVerb, path: string, handler: RuntimeHandler, detail: RouteDetailLike | undefined): void => {
    const fn = host[verb]
    if (typeof fn !== "function") {
      throw new Error(`宿主路由实例不支持 ${verb.toUpperCase()}（路径 ${path}）。`)
    }
    const wrapped = (context: unknown) => handler(runtimeContextOf(context))
    const hook = routeDetail(detail)
    if (Object.keys(hook).length === 0) {
      ;(fn as (path: string, handler: RuntimeHandler) => unknown).call(app, path, wrapped)
      return
    }
    ;(fn as (path: string, handler: RuntimeHandler, hook: MappingHook) => unknown).call(app, path, wrapped, hook)
  }

  const routes: RuntimeRoutes = {
    get: (path, handler, detail) => {
      register("get", path, handler, detail)
      return routes
    },
    post: (path, handler, detail) => {
      register("post", path, handler, detail)
      return routes
    },
    put: (path, handler, detail) => {
      register("put", path, handler, detail)
      return routes
    },
    delete: (path, handler, detail) => {
      register("delete", path, handler, detail)
      return routes
    },
    patch: (path, handler, detail) => {
      register("patch", path, handler, detail)
      return routes
    },
    all: (path, handler, detail) => {
      register("all", path, handler, detail)
      return routes
    },
    sse: (path, handler, detail) => {
      register("get", path, handler, { ...(detail ?? {}), rawResponse: true })
      return routes
    },
    upload: (path, handler, detail) => {
      // 上传面的两个开关：`rawBody`（平台保留原始字节给 multipart 解析）、
      // `rawResponse`（处理器返回 `FilePayload`/`Response` 时别信封化）。
      register("post", path, (context) => handler(context), { ...(detail ?? {}), rawBody: true, rawResponse: true })
      return routes
    },
    download: (path, handler, detail) => {
      register("get", path, (context) => {
        const value = handler(context)
        return isFilePayload(value) ? fileResponse(value) : value
      }, { ...(detail ?? {}), rawResponse: true })
      return routes
    },
    ws: (path, handlers, detail) => {
      const fn = host["ws"]
      if (typeof fn !== "function") {
        throw new Error(`宿主路由实例不支持 WebSocket（路径 ${path}）。`)
      }
      const hook = routeDetail(detail)
      if (Object.keys(hook).length === 0) {
        ;(fn as (path: string, handlers: RuntimeWebSocketHandlers) => unknown).call(app, path, handlers)
      } else {
        ;(fn as (path: string, handlers: RuntimeWebSocketHandlers, hook: MappingHook) => unknown)
          .call(app, path, handlers, hook)
      }
      return routes
    },
  }
  return routes
}

/** Elysia 上下文 → 运行时上下文：补上 multipart 解析（同一份字节，按请求缓存）。 */
function runtimeContextOf(context: unknown): RouteHandlerContext {
  const raw = context !== null && typeof context === "object"
    ? (context as Record<string, unknown>)
    : {}
  const request = raw["request"]
  const rawBytes = contextRawBytes(raw) ?? new Uint8Array(0)
  const set = raw["set"] === undefined ? undefined : (raw["set"] as RouteHandlerContext["set"])
  const base: RouteHandlerContext = {
    request: request as Request,
    params: (raw["params"] ?? {}) as Readonly<Record<string, string>>,
    query: (raw["query"] ?? {}) as Readonly<Record<string, unknown>>,
    ...(raw["body"] === undefined ? {} : { body: raw["body"] }),
    rawBody: typeof raw["rawBody"] === "string" ? raw["rawBody"] : "",
    rawBytes,
    // `context` 永远有一个值：`createRoutePlugin` 的 `derive` 缺令牌时给匿名上下文对象。
    context: raw["context"] as HttpContext,
    ...(set === undefined ? {} : { set }),
  }
  if (request instanceof Request && isMultipartContentType(request.headers.get("content-type"))) {
    return { ...base, files: multipartFilesOf(raw) }
  }
  return base
}

/**
 * 取原始字节：`rawBytes` 是 `createRoutePlugin` 的 `derive` 挂在上下文上的那份
 * （`Uint8Array`）；没有时退回落 `rawBody` 文本的 UTF-8 编码。
 */
function contextRawBytes(raw: Record<string, unknown>): Uint8Array | undefined {
  const bytes = raw["rawBytes"]
  if (bytes instanceof Uint8Array) return bytes
  const text = raw["rawBody"]
  if (typeof text === "string") return new TextEncoder().encode(text)
  return undefined
}

const parsedFiles = new WeakMap<Request, Readonly<Record<string, RuntimeMultipartPart>>>()

function multipartFilesOf(raw: Record<string, unknown>): Readonly<Record<string, RuntimeMultipartPart>> {
  const request = raw["request"]
  if (!(request instanceof Request)) return {}
  const cached = parsedFiles.get(request)
  if (cached !== undefined) return cached
  const bytes = contextRawBytes(raw)
  if (bytes === undefined) return {}
  const parts: readonly MultipartPart[] = parseMultipartBody(request.headers.get("content-type"), bytes)
  const files: Record<string, RuntimeMultipartPart> = {}
  for (const part of parts) {
    files[part.name] = {
      name: part.name,
      fileName: part.fileName,
      contentType: part.contentType,
      bytes: part.bytes,
      size: part.bytes.byteLength,
      text: () => new TextDecoder("utf-8").decode(part.bytes),
    }
  }
  parsedFiles.set(request, files)
  return files
}

/** 处理器之间传递的「已解析正文」：从 `rawBody` 文本取 JSON。 */
export function objectBodyOf(context: RouteHandlerContext): Record<string, unknown> | undefined {
  const raw = context.rawBody
  if (typeof raw !== "string" || raw.length === 0) return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed !== null && typeof parsed === "object" ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

export type { FilePayload }
