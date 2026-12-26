/**
 * Spring 参数绑定：把 Elysia 的上下文变成 Controller 方法的实参。
 *
 * 装饰器（`@PathVariable` 等）只负责登记「第几个形参从哪儿取」；运行时这一层
 * 负责真正取值并把值交给方法。来源分四类：
 *
 * - `@PathVariable` / `@RequestParam`：从 `params` / `query` 取；
 * - `@RequestBody`：JSON 正文；`multipart/form-data` 时给「字段 + 文件」对象；
 * - `@RequestHeader`：请求头；`@Request`：整个 Elysia 上下文（逃生口）；
 * - `@RequestFile('file')` / `@RequestForm('updateSupport')` / `@RawBody`：
 *   上传端点的 multipart 文件、表单字段与原文。
 *
 * ## 上传端点为什么要自己解析 multipart，而不是 `request.formData()`
 *
 * `createRoutePlugin` 的 `onParse`（`route-plugin.ts` 的 `captureBody`）已经把
 * 请求体读成字节并挂在 `rawBody` / `rawBytes` 符号上，再重造的 `Request` 是
 * 「已经读过体」的。在它上面调 `request.formData()` 会抛 `Body already used`
 * （2026-12-25 实测）。所以这里走 `platform-wire` 的 `parseMultipartBody` —— 与
 * `system-file`、`opcua-certificate` 两个上传端点是同一条解析器，结果按请求缓存
 * 一次，同一请求里多个参数读同一份表单。
 */

import { isMultipartContentType, parseMultipartBody, type MultipartPart } from "@zjarlin/platform-wire/backend"
import { receiveCrudWriteBody, receiveJsonBody, receiveObjectBody, receiveTextBody } from "./route-app.ts"
import type { BodyMode } from "./spring-decorators.ts"

/** 方法形参的取值来源。 */
export type ArgumentSource =
  | { readonly kind: "pathVariable"; readonly name: string }
  | { readonly kind: "requestParam"; readonly name: string }
  | { readonly kind: "requestBody"; readonly mode?: BodyMode }
  | { readonly kind: "requestHeader"; readonly name: string }
  | { readonly kind: "request" }
  | { readonly kind: "context" }
  | { readonly kind: "httpContext" }
  | { readonly kind: "rawBody" }
  | { readonly kind: "requestQuery" }
  | { readonly kind: "requestUrl" }
  | { readonly kind: "requestFile"; readonly name: string }
  | { readonly kind: "requestForm"; readonly name: string }

export interface BoundParameter {
  readonly index: number
  readonly source: ArgumentSource
}

/** 上下文里本层会读的那几格。 */
interface RouteContext {
  readonly request?: unknown
  readonly params?: unknown
  readonly query?: unknown
  readonly body?: unknown
  readonly rawBody?: unknown
  readonly rawBytes?: unknown
  /** 平台鉴权后的 `HttpContext`（`createRoutePlugin` 的 `derive` 挂在 ctx 上）。 */
  readonly context?: unknown
}

function contextOf(value: unknown): RouteContext {
  return value !== null && typeof value === "object" ? (value as RouteContext) : {}
}

function pick(container: unknown, name: string): unknown {
  if (container === null || typeof container !== "object") return undefined
  const record = container as Record<string, unknown>
  if (name.length === 0) {
    const values = Object.values(record)
    return values.length === 1 ? values[0] : undefined
  }
  return record[name]
}

/**
 * 请求体：优先 `rawBody` 符号通道（平台把原字节挂上去，再按 UTF-8 解成文本），
 * 其次才是 Elysia 解析的 `ctx.body`。
 *
 * 之所以要绕过 `ctx.body`：`createRoutePlugin` 的 `onParse` 为了让处理器自己
 * 决定怎么解，把解析结果换成 `{ captured: true }`（见 `route-plugin.ts` 的
 * `captureBody`）。真正能用的只有 `rawBody`。
 */
function bodyOf(context: RouteContext): unknown {
  const raw = context.rawBody
  if (typeof raw === "string") {
    if (raw.length === 0) return undefined
    try {
      return JSON.parse(raw)
    } catch {
      return undefined
    }
  }
  return context.body
}

function rawBytesOf(context: RouteContext): Uint8Array | undefined {
  if (context.rawBytes instanceof Uint8Array) return context.rawBytes
  if (typeof context.rawBody === "string") return new TextEncoder().encode(context.rawBody)
  return undefined
}

const parsedParts = new WeakMap<Request, readonly MultipartPart[]>()

function partsOf(context: RouteContext): readonly MultipartPart[] {
  const request = context.request
  if (!(request instanceof Request)) return []
  const cached = parsedParts.get(request)
  if (cached !== undefined) return cached
  const bytes = rawBytesOf(context)
  if (bytes === undefined) return []
  const contentType = request.headers.get("content-type")
  const parts = isMultipartContentType(contentType) ? parseMultipartBody(contentType, bytes) : []
  parsedParts.set(request, parts)
  return parts
}

/** multipart 里一个文件 part 的「Spring `MultipartFile`」形状。 */
export interface MultipartFile {
  readonly name: string
  readonly originalFilename: string
  readonly contentType: string | null
  readonly size: number
  readonly bytes: Uint8Array
  text(): string
}

function multipartFileOf(part: MultipartPart): MultipartFile {
  return {
    name: part.name,
    originalFilename: part.fileName ?? "",
    contentType: part.contentType,
    size: part.bytes.byteLength,
    bytes: part.bytes,
    text: () => new TextDecoder("utf-8").decode(part.bytes),
  }
}

function multipartValidationError(message: string): Error {
  return Object.assign(new Error(message), { kind: "validation", status: 400 })
}

/** 取名为 `name` 的文件 part（通常 `file`）；没有时 `undefined`，多个时抛 400。 */
function filePartOf(parts: readonly MultipartPart[], name: string): MultipartFile | undefined {
  const files = parts.filter((part) => part.name === name && part.fileName !== null)
  if (files.length === 0) return undefined
  if (files.length > 1) throw multipartValidationError(`${name} 文件不能上传多个`)
  // 长度已判过；`noUncheckedIndexedAccess` 下 `files[0]` 仍可能是 `undefined`。
  const first = files[0]
  if (first === undefined) return undefined
  return multipartFileOf(first)
}

/** 非文件 part 的文本值；同名字段重复时取最后一个（Kotlin `associate` 语义）。 */
function formTextOf(parts: readonly MultipartPart[], name: string): string | undefined {
  const fields = parts.filter((part) => part.name === name && part.fileName === null)
  if (fields.length === 0) return undefined
  const last = fields[fields.length - 1]
  if (last === undefined) return undefined
  return new TextDecoder("utf-8").decode(last.bytes)
}

/**
 * multipart 表单 → 对象：文本字段是字符串，文件 part 是 {@link MultipartFile}。
 * 非 multipart 时返回 `undefined`，调用方按「解析不了」处理。
 */
export function multipartBodyOf(context: unknown): Record<string, unknown> | undefined {
  const parts = partsOf(contextOf(context))
  if (parts.length === 0) return undefined
  const body: Record<string, unknown> = {}
  for (const part of parts) {
    if (part.fileName !== null) {
      body[part.name] = multipartFileOf(part)
      continue
    }
    body[part.name] = new TextDecoder("utf-8").decode(part.bytes)
  }
  return body
}

/**
 * `@RequestBody()` 的解析：`multipart/form-data` → 字段/文件对象；其余按通道取值。
 *
 * 通道与平台 `route-app.ts` 的四条 `receive*Body` 一一对应，行为不能合并：
 * 严格 JSON 要 `application/json`、宽容读把空体折 `{}`、旧协议写侧不看
 * Content-Type、`object` 空体也是「不是对象」。
 */
export function requestBodyOf(context: unknown, mode?: BodyMode): unknown {
  const route = contextOf(context)
  const request = route.request
  if (request instanceof Request && isMultipartContentType(request.headers.get("content-type"))) {
    const multipart = multipartBodyOf(route)
    if (multipart !== undefined) return multipart
  }
  const raw = typeof route.rawBody === "string" ? route.rawBody : ""
  const contentType = request instanceof Request ? request.headers.get("content-type") : null
  switch (mode) {
    case undefined:
    case "json":
      // 严格通道与 `receiveJsonBody` 同判据：必须 `application/json`、空体 400。
      return receiveJsonBody(raw, contentType)
    case "text":
      return receiveTextBody(raw)
    case "crud-write":
      return receiveCrudWriteBody(raw)
    case "object":
      return receiveObjectBody(raw)
  }
}

/** 解析一个参数来源；缺省值由处理器的默认参数决定。 */
export function argumentOf(source: ArgumentSource, context: unknown): unknown {
  const route = contextOf(context)
  switch (source.kind) {
    case "pathVariable":
      return pick(route.params, source.name)
    case "requestParam":
      return pick(route.query, source.name)
    case "requestBody":
      return requestBodyOf(route, source.mode)
    case "requestHeader": {
      const request = route.request
      if (!(request instanceof Request)) return ""
      return request.headers.get(source.name) ?? ""
    }
    case "request":
      return route.request
    case "context":
      return context
    case "httpContext":
      return route.context
    case "rawBody":
      return route.rawBody
    case "requestQuery":
      return requestQueryOf(route)
    case "requestUrl":
      return (route.request as Request | undefined)?.url ?? ""
    case "requestFile":
      return filePartOf(partsOf(route), source.name)
    case "requestForm":
      return formTextOf(partsOf(route), source.name)
  }
}

/** 请求的 `URLSearchParams`（旧协议控制器几乎每条端点都用它）。 */
function requestQueryOf(context: RouteContext): URLSearchParams {
  const request = context.request
  if (request instanceof Request) return new URL(request.url).searchParams
  // `@RequestQuery()` 用在非 Request 上下文（极少）时给空串表，不抛。
  return new URLSearchParams()
}
