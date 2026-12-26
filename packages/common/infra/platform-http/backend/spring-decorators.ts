/**
 * Spring Web 风格装饰器：`@Controller` / `@RequestMapping` / `@GetMapping` 等，
 * `@PathVariable` / `@RequestParam` / `@RequestBody` / `@RequestHeader`、`@ResponseStatus`。
 *
 * ```ts
 * @Controller('/system/user')
 * class UserController {
 *   constructor(private readonly service: UserService) {}
 *
 *   @GetMapping('/page')
 *   page(@RequestParam('pageNo') pageNo: number, @RequestParam('pageSize') pageSize: number) {
 *     return this.service.page(pageNo, pageSize)
 *   }
 *
 *   @PostMapping('/create')
 *   create(@RequestBody() body: UserCreate) {
 *     return this.service.create(body)
 *   }
 *
 *   @GetMapping('/{id}')
 *   get(@PathVariable('id') id: string) {
 *     return this.service.get(id)
 *   }
 * }
 * ```
 *
 * 约定与 Spring 对齐之处：**方法返回值直接就是响应体**（对象/数组写 JSON）。
 * 需要改状态码时返回 `Response`，或在方法上加 `@ResponseStatus(201)`。
 */

import { registerController, registerMapping, type MappingHook } from './spring-mapping.ts'

type DecoratorReturn = void | object

/**
 * 方法装饰器的统一入口：只在 `descriptor` 存在（真的装饰的是方法）时执行 `run`。
 * 实验装饰器与标准装饰器给的两个参数顺序不同，这里只读 `descriptor` 是否存在，
 * 不依赖 `target` 是原型还是构造函数。
 */
export function asMethodDecorator(
  run: (prototype: object, propertyKey: string | symbol) => void,
): (target: object, propertyKey: string | symbol, descriptor?: PropertyDescriptor) => DecoratorReturn {
  return (target, propertyKey, descriptor) => {
    if (descriptor !== undefined) run(target, propertyKey)
    return undefined
  }
}

/**
 * `@Controller(prefix?)` 与 `@RestController(prefix?)`。
 *
 * 两者在这个运行时里是同一件事：Spring 的 `@RestController` 只是 `@Controller` +
 * `@ResponseBody`，而本层所有处理器都直接返回响应体，没有视图渲染那一半。
 */
export function Controller(prefix = ''): (target: object) => void {
  return (target) => {
    // 类装饰器拿到的 target 就是构造函数，原型上挂元数据。
    registerController((target as { prototype: object }).prototype, { kind: 'controller', prefix })
  }
}

/** 与 {@link Controller} 等价；保留 Spring 的写法习惯。 */
export function RestController(prefix = ''): (target: object) => void {
  return Controller(prefix)
}

/** 一条映射的配置：路径或 `{ path, body, query, params, headers, detail }`。 */
export interface MappingOptions {
  readonly path?: string | readonly string[]
  /** `@RequestMapping({ method: 'GET' })` 之类：显式声明方法，缺省不限。 */
  readonly method?: string | readonly string[]
  /** 请求体模式（Zod / TypeBox / 任意 Standard Schema）。 */
  readonly body?: unknown
  readonly query?: unknown
  readonly params?: unknown
  readonly headers?: unknown
  /** Elysia `detail`：`summary` / `description` / `tags` / `anonymous` 等。 */
  readonly detail?: Record<string, unknown>
  /**
   * 文档字段的扁平写法（与 Spring 的 `@Get…(value, summary, tags)` 无关，是本层
   * 为了让 `crudDetailOf(meta, 'PAGE')` 这类现成的 `{ summary, tags }` 直接可传）：
   * 写了 `summary` / `tags` / `anonymous` / `rawBody` / `rawResponse` 时合并进
   * `hook.detail`，`routeSpecsOf` 与适配器读到的仍是同一格。
   */
  readonly summary?: string
  readonly description?: string
  readonly tags?: readonly string[]
  readonly anonymous?: boolean
  readonly rawBody?: boolean
  readonly rawResponse?: boolean
  readonly [key: string]: unknown
}

export type MappingArgument = string | readonly string[] | MappingOptions


export interface SplitMapping {
  readonly paths: readonly string[]
  readonly methods: readonly string[]
  readonly hook: MappingHook
}

export function splitMapping(argument: MappingArgument | undefined): SplitMapping {
  if (argument === undefined) return { paths: [], methods: [], hook: {} }
  if (typeof argument === 'string') return { paths: [argument], methods: [], hook: {} }
  if (Array.isArray(argument)) return { paths: argument as readonly string[], methods: [], hook: {} }
  const options = argument as MappingOptions
  const paths = options.path === undefined
    ? []
    : (typeof options.path === 'string' ? [options.path] : options.path)
  const methods = options.method === undefined
    ? []
    : (typeof options.method === 'string' ? [options.method] : options.method)
  const { path: _path, method: _method, summary, description, tags, anonymous, rawBody, rawResponse, detail: explicitDetail, ...rest } = options
  // 文档字段（`summary` / `tags` / `anonymous` / `rawBody` / `rawResponse`）统一落
  // 进 `hook.detail`：`routeSpecsOf` 与鉴权切面、适配器读的是那一格，不认根上的键。
  const detail: Record<string, unknown> = fromDetailParts({
    ...(explicitDetail ?? {}),
    ...(summary === undefined ? {} : { summary }),
    ...(description === undefined ? {} : { description }),
    ...(tags === undefined ? {} : { tags }),
    ...(anonymous === undefined ? {} : { anonymous }),
    ...(rawBody === undefined ? {} : { rawBody }),
    ...(rawResponse === undefined ? {} : { rawResponse }),
  })
  const hook: Record<string, unknown> = { ...rest }
  if (Object.keys(detail).length > 0) hook['detail'] = detail
  return { paths, methods, hook: hook as MappingHook }
}

/**
 * 把文档字段里值为 `undefined` 的键剔掉：`{ summary: undefined }` 会把
 * `routeSpecsOf` 的 `detail?.summary` 变成 `undefined`（无害），但 `anonymous: undefined`
 * 会让鉴权切面读成「没声明」—— 作者显式写了 `anonymous: true` 才是放开。
 */
function fromDetailParts(parts: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parts)) {
    if (value === undefined) continue
    result[key] = value
  }
  return result
}

/**
 * 路径装饰器的底层：`@RequestMapping` / `@GetMapping` 等都走它。
 *
 * `method` 为空串表示「不限方法」——Elysia 的 `all(path, handler, hook)`。
 */
function mapping(
  method: string,
  argument?: MappingArgument,
): (target: object, propertyKey: string | symbol, descriptor?: PropertyDescriptor) => DecoratorReturn {
  const { paths, methods, hook } = splitMapping(argument)
  // `@RequestMapping({ method: ['GET', 'POST'] })` 声明多个方法时展开成多条映射；
  // 装饰器里没写方法就用装饰器自己的动词（`@GetMapping` → GET）。
  const httpMethods = methods.length === 0 ? [method] : methods.map((item) => item.toUpperCase())
  return asMethodDecorator((prototype, propertyKey) => {
    for (const httpMethod of httpMethods) {
      registerMapping(prototype, { kind: 'http', method: httpMethod, methodName: propertyKey, paths, hook })
    }
  })
}

/** `@RequestMapping('/path')` 或 `@RequestMapping({ path, ... })`。 */
export function RequestMapping(argument?: MappingArgument) {
  return mapping('', argument)
}

export function GetMapping(argument?: MappingArgument) {
  return mapping('GET', argument)
}

export function PostMapping(argument?: MappingArgument) {
  return mapping('POST', argument)
}

export function PutMapping(argument?: MappingArgument) {
  return mapping('PUT', argument)
}

export function DeleteMapping(argument?: MappingArgument) {
  return mapping('DELETE', argument)
}

export function PatchMapping(argument?: MappingArgument) {
  return mapping('PATCH', argument)
}

/** 参数位置（与 `spring-binding.ts` 的 `ArgumentSource` 一一对应）。 */
export type ParameterKind =
  | { readonly kind: 'pathVariable'; readonly name?: string }
  | { readonly kind: 'requestParam'; readonly name?: string }
  | { readonly kind: 'requestBody'; readonly mode?: BodyMode }
  | { readonly kind: 'requestHeader'; readonly name: string }
  | { readonly kind: 'request' }
  | { readonly kind: 'context' }
  | { readonly kind: 'httpContext' }
  | { readonly kind: 'rawBody' }
  | { readonly kind: 'requestQuery' }
  | { readonly kind: 'requestUrl' }
  | { readonly kind: 'requestFile'; readonly name: string }
  | { readonly kind: 'requestForm'; readonly name: string }

export interface ParameterBinding {
  /** 处理器第几个形参。 */
  readonly index: number
  readonly binding: ParameterKind
}

const PARAMETERS: unique symbol = Symbol.for('zjarlin.platform-http.spring.parameters')
const RESPONSE_STATUS: unique symbol = Symbol.for('zjarlin.platform-http.spring.response-status')

interface ParameterTable {
  readonly items: ParameterBinding[]
}

function parameterTableOf(prototype: object, propertyKey: string | symbol): ParameterTable {
  const container = prototype as Record<symbol, Map<string | symbol, ParameterTable> | undefined>
  let table = container[PARAMETERS]
  if (table === undefined) {
    table = new Map()
    Object.defineProperty(container, PARAMETERS, { value: table, enumerable: false, configurable: true })
  }
  let entry = table.get(propertyKey)
  if (entry === undefined) {
    entry = { items: [] }
    table.set(propertyKey, entry)
  }
  return entry
}

function pushParameter(target: object, propertyKey: string | symbol, index: number, binding: ParameterKind): void {
  parameterTableOf(target, propertyKey).items.push({ index, binding })
}

/** `@PathVariable('id')`：取 `/users/{id}`（或 `:id`）里的路径参数。 */
export function PathVariable(name?: string): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'pathVariable', ...(name === undefined ? {} : { name }) })
  }
}

/** `@RequestParam('pageNo')`：取查询参数。 */
export function RequestParam(name?: string): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestParam', ...(name === undefined ? {} : { name }) })
  }
}

/**
 * 请求体通道（与平台 `route-app.ts` 的三条 `receive*Body` 一一对应）：
 *
 * - `'json'`：`receiveJsonBody`（严格：必须 `application/json`、空体 400）—— 默认；
 * - `'text'`：`receiveTextBody`（宽容读：空体 / `null` 折 `{}`，不看 Content-Type）；
 * - `'crud-write'`：`receiveCrudWriteBody`（旧协议写侧：不看 Content-Type，空体 400）；
 * - `'object'`：`receiveObjectBody`（空体 400，`请求必须是 JSON 对象`）。
 *
 * 四条**不能合并**：JVM 侧它们是四个不同入口（`call.receive<T>()` /
 * `receiveOptionalCrudEntity` / `call.receiveCrudEntity<T>()` / `jsonObjectBody()`），
 * 实测行为确实不同。
 */
export type BodyMode = 'json' | 'text' | 'crud-write' | 'object'

/** `@RequestBody('text')` 等：按通道解析请求体后传入。 */
export function RequestBody(mode: BodyMode = 'json'): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestBody', mode })
  }
}

/** `@RequestHeader('x-tenant-id')`：取请求头。 */
export function RequestHeader(name: string): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestHeader', name })
  }
}

/** `@Request()`：把 Elysia 的完整上下文交进来（逃生口，等价于手写 Elysia 处理器）。 */
export function Request(): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'request' })
  }
}

/**
 * `@RequestContext()`：把平台鉴权后的 `HttpContext`（`principal` / `visitTenantId` /
 * `accessToken`）交进来 —— 与 `@Request()`（拿 `Request` 对象）不同。
 *
 * 旧协议控制器里几乎每条端点都要它（`write.create(model, context, body)` 之类）。
 */
export function RequestContext(): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'httpContext' })
  }
}

/** `@ResponseStatus(201)`：处理器返回普通值时改 HTTP 状态码。 */
export function ResponseStatus(status: number): (target: object, propertyKey: string | symbol) => DecoratorReturn {
  return asMethodDecorator((prototype, propertyKey) => {
    const container = prototype as Record<symbol, Map<string | symbol, number> | undefined>
    let table = container[RESPONSE_STATUS]
    if (table === undefined) {
      table = new Map()
      Object.defineProperty(container, RESPONSE_STATUS, { value: table, enumerable: false, configurable: true })
    }
    table.set(propertyKey, status)
  })
}

/** 读某方法上声明的参数绑定，按形参下标排好序。 */
export function parameterBindingsOf(prototype: object, propertyKey: string | symbol): readonly ParameterBinding[] {
  const container = prototype as Record<symbol, Map<string | symbol, ParameterTable> | undefined>
  const entry = container[PARAMETERS]?.get(propertyKey)
  if (entry === undefined) return []
  return [...entry.items].sort((left, right) => left.index - right.index)
}

/** 读某方法上声明的响应状态码。 */
export function responseStatusOf(prototype: object, propertyKey: string | symbol): number | undefined {
  const container = prototype as Record<symbol, Map<string | symbol, number> | undefined>
  return container[RESPONSE_STATUS]?.get(propertyKey)
}


/** `@RequestFile('file')`：取 multipart 的文件 part，类型为 `MultipartFile`。 */
export function RequestFile(name = 'file'): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestFile', name })
  }
}

/** `@RequestForm('updateSupport')`：取 multipart 的非文件 part 文本值。 */
export function RequestForm(name: string): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestForm', name })
  }
}

/** `@RawBody()`：未解析的请求体原文（`receiveText()` 一类旧判据用）。 */
export function RawBody(): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'rawBody' })
  }
}

/** `@RequestQuery()`：请求的 `URLSearchParams`（旧协议端点几乎每条都要它）。 */
export function RequestQuery(): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestQuery' })
  }
}

/** `@RequestUrl()`：请求的完整 URL 文本（少见的逃生口）。 */
export function RequestUrl(): (target: object, propertyKey: string | symbol, index: number) => void {
  return (target, propertyKey, index) => {
    pushParameter(target, propertyKey, index, { kind: 'requestUrl' })
  }
}
