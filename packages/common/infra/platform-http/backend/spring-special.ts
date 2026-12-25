/**
 * SSE / 导入导出 / WebSocket 的注解与响应帮手（Spring 风格）。
 *
 * - `@SseMapping('/events')`：SSE 端点。方法返回 `Response` / `SseEmitter` 回调 /
 *   `AsyncIterable<unknown>`，本层编码成 `text/event-stream`。
 * - `@UploadMapping('/import')`：导入端点，`detail.rawBody` 已打开，`@RequestFile`
 *   与 `@RequestForm` 能读到 multipart。
 * - `@DownloadMapping('/export')`：导出端点，`detail.rawResponse` 已打开；方法返回
 *   `FilePayload` 时自动包成带 `Content-Disposition` 的 `Response`。
 * - `@Download`：加在任意映射方法上，同样把 `FilePayload` 包成下载响应。
 * - `@WebSocketMapping('/ws')`：WebSocket 端点，注册成 Elysia 的 `.ws()`；事件回调
 *   用 `@WebSocketEvent('open' | 'message' | 'close')` 标出，缺省按方法名推断。
 */

import { registerMapping, type MappingHook, type MappingMeta } from "./spring-mapping.ts"
import { asMethodDecorator, splitMapping, type MappingArgument } from "./spring-decorators.ts"

/** 一条特殊映射的形态。 */
export type SpecialKind = "sse" | "upload" | "download" | "websocket"

export interface SpecialMeta extends MappingMeta {
  readonly special: SpecialKind
}

const SPECIALS: unique symbol = Symbol.for("zjarlin.platform-http.spring.specials")
const WS_EVENTS: unique symbol = Symbol.for("zjarlin.platform-http.spring.ws-events")
const DOWNLOAD_METHODS: unique symbol = Symbol.for("zjarlin.platform-http.spring.downloads")

interface SpecialTable {
  readonly items: SpecialMeta[]
}

function specialTableOf(prototype: object): SpecialTable {
  const table = (prototype as Record<symbol, unknown>)[SPECIALS] as SpecialTable | undefined
  if (table !== undefined) return table
  const created: SpecialTable = { items: [] }
  Object.defineProperty(prototype, SPECIALS, {
    value: created,
    enumerable: false,
    configurable: true,
    writable: true,
  })
  return created
}

/** 读某类上登记的全部特殊映射。 */
export function specialsOf(prototype: object): readonly SpecialMeta[] {
  return specialTableOf(prototype).items
}

function specialMapping(
  special: SpecialKind,
  method: string,
  argument?: MappingArgument,
): (target: object, propertyKey: string | symbol, descriptor?: PropertyDescriptor) => void {
  const { paths, methods, hook } = splitMapping(argument)
  const httpMethods = methods.length === 0 ? [method] : methods.map((item) => item.toUpperCase())
  return asMethodDecorator((prototype, propertyKey) => {
    for (const httpMethod of httpMethods) {
      const meta: SpecialMeta = {
        kind: "http",
        method: httpMethod,
        methodName: propertyKey,
        paths,
        hook: withSpecialHook(special, hook),
        special,
      }
      registerMapping(prototype, meta)
      specialTableOf(prototype).items.push(meta)
    }
  })
}

/** 形态自带的路由开关：放进 `detail`，`routeSpecsOf` 与适配器读的是同一格。 */
export function withSpecialHook(special: SpecialKind, hook: MappingHook): MappingHook {
  const detail = { ...(hook.detail ?? {}) }
  if (special === "upload") {
    detail.rawBody = true
  } else if (special === "download" || special === "sse") {
    detail.rawResponse = true
  }
  const rest = { ...hook }
  if (Object.keys(detail).length === 0) return rest
  return { ...rest, detail }
}

/** SSE 端点：方法返回事件源，本层负责编码成 `text/event-stream`。 */
export function SseMapping(argument?: MappingArgument) {
  return specialMapping("sse", "GET", argument)
}

/** 导入端点：`detail.rawBody` 已打开，`@RequestFile` / `@RequestForm` 可读 multipart。 */
export function UploadMapping(argument?: MappingArgument) {
  return specialMapping("upload", "POST", argument)
}

/** 导出端点：`detail.rawResponse` 已打开，`FilePayload` 自动变成下载响应。 */
export function DownloadMapping(argument?: MappingArgument) {
  return specialMapping("download", "GET", argument)
}

/** WebSocket 端点：注册成 Elysia 的 `.ws()`；方法名缺省当 `onMessage`。 */
export function WebSocketMapping(argument?: MappingArgument) {
  return specialMapping("websocket", "WS", argument)
}

/** 给 WebSocket 的一个方法标上事件名（`open` / `message` / `close` / `drain`）。 */
export function WebSocketEvent(event: string) {
  return asMethodDecorator((prototype, propertyKey) => {
    const holder = prototype as Record<symbol, Map<string | symbol, string> | undefined>
    let events = holder[WS_EVENTS]
    if (events === undefined) {
      events = new Map()
      Object.defineProperty(prototype, WS_EVENTS, {
        value: events,
        enumerable: false,
        configurable: true,
        writable: true,
      })
    }
    events.set(propertyKey, event)
  })
}

/** 读某方法的 WebSocket 事件名；没有显式标时按方法名推断。 */
export function wsEventOf(prototype: object, methodKey: string | symbol): string {
  const holder = prototype as Record<symbol, Map<string | symbol, string> | undefined>
  const declared = holder[WS_EVENTS]?.get(methodKey)
  if (declared !== undefined) return declared
  const name = String(methodKey)
  if (name === "open" || name === "close" || name === "drain") return name
  return "message"
}

/** 一次 SSE 的事件发送器。 */
export interface SseEmitter {
  send(event: string, data?: unknown): void
  raw(chunk: string): void
  close(): void
  readonly signal?: AbortSignal | undefined
}

/**
 * 把一个 `SseEmitter` 回调包成 `Response`（`text/event-stream`）。
 *
 * 断开（`request.signal` abort）时自动收尾；`heartbeatMs` 默认 15s，与
 * `plugins/std-plugin-scada/backend/runtime/scada/runtime-stream.ts` 同一节奏。
 */
export function sseResponse(
  request: Request,
  configure: (emitter: SseEmitter) => void | (() => void),
  options: { readonly heartbeatMs?: number } = {},
): Response {
  const encoder = new TextEncoder()
  const heartbeatMs = options.heartbeatMs ?? 15_000
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let cleanup: (() => void) | undefined
      const stop = () => {
        if (closed) return
        closed = true
        if (heartbeat !== undefined) clearInterval(heartbeat)
        cleanup?.()
        request.signal.removeEventListener("abort", abort)
        try { controller.close() } catch { /* 连接已断开 */ }
      }
      const abort = () => stop()
      const write = (chunk: string) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(chunk))
        } catch {
          stop()
        }
      }
      const emitter: SseEmitter = {
        signal: request.signal,
        send(event, data = {}) {
          write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        },
        raw(chunk) {
          write(chunk)
        },
        close() {
          stop()
        },
      }
      cleanup = configure(emitter) ?? undefined
      if (closed) {
        cleanup?.()
        return
      }
      if (request.signal.aborted) {
        stop()
        return
      }
      heartbeat = setInterval(() => write(`event: heartbeat\ndata: {}\n\n`), heartbeatMs)
      ;(heartbeat as { unref?: () => void }).unref?.()
      request.signal.addEventListener("abort", abort, { once: true })
    },
    cancel() {
      request.signal.dispatchEvent(new Event("abort"))
    },
  })
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  })
}

/** 一个事件帧：`{ event, data }` 按事件名写，其余值按 `message` 写。 */
export interface SseEventFrame {
  readonly event: string
  readonly data: unknown
}

function isEventFrame(value: unknown): value is SseEventFrame {
  return value !== null && typeof value === "object"
    && typeof (value as { event?: unknown }).event === "string"
    && "data" in value
}

/**
 * 把 `AsyncIterable` 事件序列包成 SSE 响应。每个元素可以是 `{ event, data }`
 * 或任意 JSON 值。序列结束 / 请求断开时收流。
 */
export function sseFromStream(
  request: Request,
  events: AsyncIterable<unknown>,
  options: { readonly heartbeatMs?: number } = {},
): Response {
  return sseResponse(
    request,
    (emitter) => {
      void (async () => {
        try {
          for await (const item of events) {
            if (emitter.signal?.aborted === true) break
            if (isEventFrame(item)) emitter.send(item.event, item.data)
            else emitter.send("message", item)
          }
        } finally {
          emitter.close()
        }
      })()
    },
    options,
  )
}

/** 一个待下载的文件载荷。 */
export interface FilePayload {
  readonly body: Uint8Array | string
  readonly fileName: string
  readonly contentType?: string
  readonly status?: number
  /** `inline` 表示浏览器内联展示；缺省 `attachment`（下载）。 */
  readonly disposition?: "attachment" | "inline"
}

/** 造一个 {@link FilePayload}；`@Download` / `@DownloadMapping` 的方法直接 `return`。 */
export function file(
  body: Uint8Array | string,
  fileName: string,
  contentType = "application/octet-stream",
): FilePayload {
  return { body, fileName, contentType, disposition: "attachment" }
}

/** 判一个返回值是不是 {@link FilePayload}。 */
export function isFilePayload(value: unknown): value is FilePayload {
  if (value === null || typeof value !== "object") return false
  const candidate = value as Partial<FilePayload>
  return (candidate.body instanceof Uint8Array || typeof candidate.body === "string")
    && typeof candidate.fileName === "string"
}

/** 把 {@link FilePayload} 变成带 `Content-Disposition` 的 `Response`（与 JVM 出口同形）。 */
export function fileResponse(payload: FilePayload): Response {
  const encoded = encodeURIComponent(payload.fileName).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  const body = payload.body
  const headers = new Headers({
    "content-type": payload.contentType ?? "application/octet-stream",
    "content-disposition": `${payload.disposition ?? "attachment"}; filename*=UTF-8''${encoded}`,
    "content-length": String(
      typeof body === "string" ? new TextEncoder().encode(body).byteLength : body.byteLength,
    ),
  })
  return new Response(body as unknown as ConstructorParameters<typeof Response>[0], {
    status: payload.status ?? 200,
    headers,
  })
}

/**
 * `@Download()`：标在任意映射方法上，方法返回 {@link FilePayload} 时自动包成
 * 下载响应（返回 `Response` 的直接透传；其他返回值按原样走）。
 *
 * 它不改变该映射的 HTTP 方法，只登记「这个方法按下载出口处理」；`installControllers`
 * 读这张集合给 handler 套 `fileResponse`。`@DownloadMapping` 则同时是路由装饰器（GET）。
 */
export function Download(): (target: object, propertyKey: string | symbol, descriptor?: PropertyDescriptor) => void {
  return asMethodDecorator((prototype, propertyKey) => {
    let methods = (prototype as Record<symbol, Set<string | symbol> | undefined>)[DOWNLOAD_METHODS]
    if (methods === undefined) {
      methods = new Set()
      Object.defineProperty(prototype, DOWNLOAD_METHODS, {
        value: methods,
        enumerable: false,
        configurable: true,
      })
    }
    methods.add(propertyKey)
  })
}

/** 读某类上由 `@Download` 标出的方法名；注册路由时据此补下载形态与响应开关。 */
export function downloadMethodsOf(prototype: object): ReadonlySet<string | symbol> {
  return (prototype as Record<symbol, Set<string | symbol> | undefined>)[DOWNLOAD_METHODS] ?? new Set()
}

export type { MappingArgument }
