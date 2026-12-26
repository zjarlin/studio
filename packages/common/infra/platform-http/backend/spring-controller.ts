/**
 * Spring Web 注解驱动路由：`@Controller` 类 → 一组 Elysia 路由。
 *
 * 设计约束（与仓内 `docs/agents/controller-and-response.md` 的边界一致）：
 *
 * - **没有独立的路由表**：每条映射都调 `app.get/post/…`（WebSocket 走 `app.ws`），
 *   与手写 Elysia 路由落在同一个 `createRoutePlugin` 实例上，切面（鉴权、访问日志）
 *   与 `app.routes`（OpenAPI、端点判重）自动生效。
 * - **实例化交给调用方**：`installControllers(app, controllers)` 收的已经是实例
 *   （通常是 `root.di.getAll(...)` 或按类名从容器 `get()` 来的）。
 *   本层不做 `new`，也不猜构造参数。
 *
 * ## 四种形态
 *
 * | 装饰器 | 注册 | 方法返回值 |
 * | --- | --- | --- |
 * | `@GetMapping` 等 | `app.get(path, handler, hook)` | 业务值（Elysia 序列化）或 `Response` |
 * | `@SseMapping` | 同上 + `detail.rawResponse` | `Response` / `AsyncIterable` |
 * | `@UploadMapping` | 同上 + `detail.rawBody` | 业务值；参数用 `@RequestFile` / `@RequestForm` |
 * | `@DownloadMapping` / `@Download` | 同上 + `detail.rawResponse` | `file(...)` 自动包成下载响应 |
 * | `@WebSocketMapping` | `app.ws(path, handlers)` | 事件回调（`open` / `message` / `close`） |
 */

import type { AnyElysia } from "./route-app.ts"
import { controllerMetaOf, joinPrefix, mappingsOf, type MappingHook, type MappingMeta } from "./spring-mapping.ts"
import { parameterBindingsOf, responseStatusOf, type ParameterBinding } from "./spring-decorators.ts"
import { argumentOf, type ArgumentSource, type BoundParameter } from "./spring-binding.ts"
import {
  downloadMethodsOf,
  fileResponse,
  isFilePayload,
  specialsOf,
  withSpecialHook,
  wsEventOf,
  type SpecialKind,
} from "./spring-special.ts"

/** 装机结果：每个 Controller 实例实际挂上过的端点，供诊断与用例断言。 */
export interface InstalledController {
  readonly controller: string
  readonly prefix: string
  readonly endpoints: readonly string[]
}

type VerbName = "get" | "post" | "put" | "delete" | "patch" | "head" | "options" | "all" | "ws"
type VerbFunction = (path: string, handler: unknown, hook?: unknown) => unknown

const HTTP_VERBS: readonly VerbName[] = ["get", "post", "put", "delete", "patch", "head", "options", "all"]

/**
 * 把一批 `@Controller` 实例装到宿主的路由实例上。
 *
 * `app` 必须是 `createRoutePlugin` 建出来的实例（或任意 Elysia 实例）：本函数只调用
 * 它已有的 verb 方法，不创建新的 Elysia。装饰器里写的路径按「实例前缀 + 类前缀 +
 * 方法路径」落成绝对路径 —— 实例自带 `prefix`（`/api`），所以每条路由注册时只给
 * 相对路径，由 Elysia 拼上实例前缀，不会变成 `/api/api/...`。
 *
 * `routePrefix` 是挂在所有 Controller 前面的部署前缀（例如 `/admin-api`）。
 *
 * 同一个 Controller 实例装两次直接跳过（返回的清单里不会出现重复端点），不会
 * 静默覆盖已有路由。没有 `@Controller` 方法映射的类被跳过。同一端点被两个
 * Controller 声明时装机期抛错。
 *
 * ## 失败路径
 *
 * - 不认识的 HTTP 方法（`@RequestMapping({ method: 'BREW' })`）在装机时抛错；
 * - 宿主实例缺这个 verb 方法（精简夹具）也在装机时抛错，不假装注册成功；
 * - 处理器缺参数（没有查询串、没有路径段）时参数是 `undefined`，由方法体决定怎么处理。
 */
export function installControllers(
  app: AnyElysia,
  controllers: Iterable<object>,
  routePrefix = "",
): readonly InstalledController[] {
  const installed: InstalledController[] = []
  const seen = new Set<object>()
  const claimed = new Map<string, string>()
  const pluginPrefix = pluginPrefixOf(app)
  for (const controller of controllers) {
    if (controller === null || typeof controller !== "object") continue
    if (seen.has(controller)) continue
    seen.add(controller)
    const ctor = controller.constructor as { readonly prototype: object; readonly name: string }
    const prototype = ctor.prototype
    const prefix = controllerMetaOf(prototype)?.prefix ?? ""
    const mappings = mappingsOf(prototype)
    if (mappings.length === 0) continue
    const specials = specialTableOf(prototype, mappings)
    const endpoints: string[] = []
    for (const mapping of mappings) {
      const special = specials.get(mapping) ?? inferredSpecial(prototype, mapping)
      if (special === "websocket") {
        const wsPaths = mapping.paths.length === 0 ? [prefix] : mapping.paths.map((path) => joinPrefix(prefix, path))
        for (const displayPath of wsPaths) {
          // 与 HTTP 路由同一口径：注册给相对路径，Elysia 拼实例前缀；只在展示时拼全。
          const routerPath = toElysiaPath(joinPrefix(routePrefix, displayPath))
          claim(claimed, `WS ${routerPath}`, ctor.name)
          registerWebSocket(app, controller, prototype, mapping, routerPath)
          endpoints.push(`WS ${routerPath}`)
        }
        continue
      }
      const method = mapping.method.toUpperCase()
      const paths = (mapping.paths.length === 0 ? [""] : mapping.paths)
        .map((path) => toElysiaPath(joinPrefix(routePrefix, joinPrefix(prefix, path))))
      const verb = method === "" ? "all" : resolveVerb(app, method, ctor.name, paths[0] ?? prefix)
      const parameters = bindParameters(prototype, mapping)
      const status = responseStatusOf(prototype, mapping.methodName)
      const wrap = wrapForSpecial(special)
      const handler = (...args: unknown[]) => wrap(dispatch(controller, mapping, parameters, args[0]))
      for (const routerPath of paths) {
        claim(claimed, `${method === "" ? "ALL" : method} ${routerPath}`, ctor.name)
        registerVerb(app, verb, routerPath, handler, mapping.hook, status)
      }
      for (const routerPath of paths) {
        endpoints.push(`${method === "" ? "ALL" : method} ${routerPath}`)
      }
    }
    installed.push({
      controller: ctor.name,
      prefix: joinPrefix(pluginPrefix, joinPrefix(routePrefix, prefix)),
      endpoints,
    })
  }
  return installed
}

function claim(claimed: Map<string, string>, endpointKey: string, owner: string): void {
  const previous = claimed.get(endpointKey)
  if (previous !== undefined) {
    throw new Error(`同一个端点被两个 Controller 认领：${endpointKey}（${previous} 与 ${owner}）。`)
  }
  claimed.set(endpointKey, owner)
}

/** 映射 → 特殊形态（`sse` / `upload` / `download` / `websocket`）。普通 HTTP 映射不在表里。 */
function specialTableOf(prototype: object, mappings: readonly MappingMeta[]): Map<MappingMeta, SpecialKind> {
  const table = new Map<MappingMeta, SpecialKind>()
  for (const special of specialsOf(prototype)) {
    for (const mapping of mappings) {
      if (mapping.methodName !== special.methodName) continue
      if (mapping.method !== special.method || mapping.paths.length !== special.paths.length) continue
      table.set(mapping, special.special)
    }
  }
  const downloads = downloadMethodsOf(prototype)
  for (const mapping of mappings) {
    if (!downloads.has(mapping.methodName) || table.get(mapping) === "websocket") continue
    table.set(mapping, "download")
    mapping.hook = withSpecialHook("download", mapping.hook)
  }
  return table
}

/** 方法返回值的外层包装（只在需要时加，不改变普通映射的调用约定）。 */
function wrapForSpecial(special: SpecialKind | undefined): (value: unknown) => unknown {
  if (special === "download") {
    return (value) => (isFilePayload(value) ? fileResponse(value) : value)
  }
  return (value) => value
}

/**
 * 只修饰不注册的形态（`@Download`）：它不在 `specials` 表里（那张表只放装饰器
 * 自己登记的映射形态），所以按方法名补一次。
 */
function inferredSpecial(prototype: object, mapping: MappingMeta): SpecialKind | undefined {
  if (downloadMethodsOf(prototype).has(mapping.methodName)) return "download"
  return undefined
}

function pluginPrefixOf(app: AnyElysia): string {
  const holder = app as unknown as { readonly config?: unknown; readonly "~Prefix"?: unknown }
  const config = holder.config
  if (config !== null && typeof config === "object") {
    const prefix = (config as Record<string, unknown>).prefix
    if (typeof prefix === "string") return prefix
  }
  const prefix = holder["~Prefix"]
  return typeof prefix === "string" ? prefix : ""
}

/** Spring 的 `{id}` 路径参数改写成 Elysia 的 `:id`。 */
function toElysiaPath(path: string): string {
  return path.replace(/\{([^{}/]+)\}/g, (_match, name: string) => `:${name}`)
}

function resolveVerb(app: AnyElysia, method: string, owner: string, path: string): VerbName {
  if (!HTTP_VERBS.includes(method.toLowerCase() as VerbName)) {
    throw new Error(`Controller ${owner} 声明了不支持的 HTTP 方法 ${method}（路径 ${path}）。`)
  }
  const verb = method.toLowerCase() as VerbName
  const candidate = app as unknown as Record<string, unknown>
  if (typeof candidate[verb] !== "function") {
    throw new Error(`宿主路由实例不支持 ${method}（Controller ${owner}，路径 ${path}）。`)
  }
  return verb
}

function bindParameters(prototype: object, mapping: MappingMeta): readonly BoundParameter[] {
  const bindings: readonly ParameterBinding[] = parameterBindingsOf(prototype, mapping.methodName)
  return bindings.map((binding) => ({ index: binding.index, source: sourceOf(binding.binding) }))
}

function sourceOf(binding: ParameterBinding["binding"]): ArgumentSource {
  switch (binding.kind) {
    case "pathVariable":
      return { kind: "pathVariable", name: binding.name ?? "" }
    case "requestParam":
      return { kind: "requestParam", name: binding.name ?? "" }
    case "requestBody":
      return binding.mode === undefined ? { kind: "requestBody" } : { kind: "requestBody", mode: binding.mode }
    case "requestHeader":
      return { kind: "requestHeader", name: binding.name }
    case "request":
      return { kind: "request" }
    case "context":
      return { kind: "context" }
    case "httpContext":
      return { kind: "httpContext" }
    case "rawBody":
      return { kind: "rawBody" }
    case "requestQuery":
      return { kind: "requestQuery" }
    case "requestUrl":
      return { kind: "requestUrl" }
    case "requestFile":
      return { kind: "requestFile", name: binding.name }
    case "requestForm":
      return { kind: "requestForm", name: binding.name }
  }
}

function registerVerb(
  app: AnyElysia,
  verb: VerbName,
  path: string,
  handler: (...args: unknown[]) => unknown,
  hook: MappingHook,
  status: number | undefined,
): void {
  const target = app as unknown as Record<VerbName, VerbFunction | undefined>
  const register = target[verb]
  if (typeof register !== "function") {
    throw new Error(`宿主路由实例不支持 ${verb.toUpperCase()}。`)
  }
  const wrapped = status === undefined
    ? handler
    : (context: unknown) => {
        const value = handler(context)
        const set = readSet(context)
        if (set !== undefined) set.status = status
        return value
      }
  if (Object.keys(hook).length === 0) {
    register.call(app, path, wrapped)
    return
  }
  register.call(app, path, wrapped, hook)
}

function readSet(context: unknown): { status?: number | string } | undefined {
  if (context === null || typeof context !== "object") return undefined
  if (!("set" in context)) return undefined
  const set = context.set as unknown
  if (set === null || typeof set !== "object") return undefined
  // Elysia 的 `set` 是它自己的可变状态袋：只有 `status` 这一格本层会写。
  return set as { status?: number | string }
}

/**
 * 按参数绑定把 Elysia 上下文拆成方法实参，再以原形参顺序调用 Controller 方法。
 *
 * `name` 缺省时退化成「容器里唯一那个键」：运行时拿不到 TS 形参名（转译后是
 * `a0`），所以缺名字只在容器里恰好一项时可用，多项时返回 `undefined`。
 */
function dispatch(
  controller: object,
  mapping: MappingMeta,
  parameters: readonly BoundParameter[],
  context: unknown,
): unknown {
  const fn = (controller as Record<string | symbol, unknown>)[mapping.methodName]
  if (typeof fn !== "function") {
    throw new Error(`Controller ${(controller as object).constructor.name} 缺少方法 ${String(mapping.methodName)}`)
  }
  const args: unknown[] = []
  for (const parameter of parameters) {
    args[parameter.index] = argumentOf(parameter.source, context)
  }
  return (fn as (...input: unknown[]) => unknown).apply(controller, args)
}

interface WebSocketHandlers {
  open?: (ws: unknown) => unknown
  message?: (ws: unknown, message: unknown) => unknown
  close?: (ws: unknown, code: unknown, reason: unknown) => unknown
  drain?: (ws: unknown) => unknown
}

/**
 * 把一个 `@WebSocketMapping` 方法（连同同类的 `open` / `message` / `close` / `drain`
 * 方法）注册成 Elysia 的 `.ws(path, handlers)`。
 *
 * 回调实参就是 Elysia 原样给的（`message` 收到的是 `(ws, message)`），方法体里
 * 直接解构 `ws.send` / `ws.data`。`ws.data` 是建立连接时的上下文（Elysia 把
 * `request` 放在那里）。
 */
function registerWebSocket(
  app: AnyElysia,
  controller: object,
  prototype: object,
  mapping: MappingMeta,
  path: string,
): void {
  const register = (app as unknown as { ws?: (path: string, handlers: WebSocketHandlers) => unknown }).ws
  if (typeof register !== "function") {
    throw new Error("宿主路由实例不支持 WebSocket（没有 .ws()）。")
  }
  const handlers: WebSocketHandlers = {}
  const keys: Array<string | symbol> = [mapping.methodName]
  for (const key of Reflect.ownKeys(prototype)) {
    if (key === "constructor" || key === mapping.methodName) continue
    if (typeof (prototype as Record<string | symbol, unknown>)[key] !== "function") continue
    keys.push(key)
  }
  for (const key of keys) {
    const event = WebSocketEventOf(key, mapping.methodName, wsEventOf(prototype, key))
    if (event === undefined || handlers[event] !== undefined) continue
    handlers[event] = (ws: unknown, ...rest: unknown[]) => {
      const method = (controller as Record<string | symbol, unknown>)[key]
      if (typeof method !== "function") return undefined
      return (method as (...input: unknown[]) => unknown).apply(controller, [ws, ...rest])
    }
  }
  register.call(app, path, handlers)
}

function WebSocketEventOf(
  key: string | symbol,
  mappedKey: string | symbol,
  declared: string,
): keyof WebSocketHandlers | undefined {
  if (key === mappedKey) return declared as keyof WebSocketHandlers
  if (declared === "open" || declared === "close" || declared === "drain") return declared
  return undefined
}

export type { MappingMeta, AnyElysia }
