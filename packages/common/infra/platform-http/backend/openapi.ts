/**
 * 路由表 → OpenAPI 3.1 文档（**纯函数**，不碰网络、不读配置、不发请求）。
 *
 * ## 为什么不装 `@elysiajs/openapi`
 *
 * 那个插件按「一个 Elysia 实例 = 一份文档」工作，而本仓的应用是**一个** Elysia
 * 之外的装配：`官方 Elysia App` 把 45 个功能包的 `Elysia 插件` 合到一条请求链上
 * （最长前缀分发、信封、鉴权、404/405 判定都在适配器里）。插件看到的是单包实例，
 * 于是每份文档只描述自己那几十条端点，而接口库要的是**整套**。另外它会往里塞
 * Swagger UI 的静态资源与一个可关的暴露开关，那是宿主部署策略，不该由路由层决定。
 *
 * 所以这里只做一件事：把 `RouteSpec[]` 投影成标准文档。谁能变、谁不能变一目了然，
 * 也就能被纯函数用例逐条钉住（`tests/openapi.test.ts`）。
 *
 * ## 三条不编造的原则
 *
 * 1. **没有 schema 就没有 schema。** 请求体/查询参数只在功能包真的用 TypeBox 声明过
 *    校验时出现（`hooks.body` / `hooks.query`），否则留空。多数旧端点靠
 *    `receiveJsonBody` + 手写判据，凭空补一个 `{type:'object'}` 会让接口库生成一个
 *    「什么都不用填」的请求，然后在后端 400。
 * 2. **路径参数从路径模板来。** `:code` / `{code}` 是路由本身的事实，不需要额外声明。
 * 3. **响应只有信封形状。** 旧协议把业务码放在 `{code,data,msg}` 里、HTTP 恒 200，
 *    510 条端点各编一份 200 响应 schema 只会让文档变成「看起来精确的猜测」。
 *    唯一的例外是 `rawResponse` 端点（文件字节），它们标 `x-envelope: false`。
 */

import type { HttpPlugin, RouteInput, RouteSpec } from "./route-app.ts"

/** 文档头。`version` 由宿主给（通常是构建版本或应用版本），不在这里编一个。 */
export interface OpenApiInfo {
  readonly title: string
  readonly version: string
  readonly description?: string
}

/** 服务器基址；`url` 建议写成根相对前缀（`/admin-api`），与前端 `base_url` 同一口径。 */
export interface OpenApiServer {
  readonly url: string
  readonly description?: string
}

/** 安全方案；本仓只有一种（旧协议的 `Authorization: Bearer <token>`）。 */
export interface OpenApiSecurityScheme {
  readonly type: string
  readonly scheme?: string
  readonly bearerFormat?: string
  readonly description?: string
}

export interface OpenApiDocumentOptions {
  /** 已装配好的路由模块（宿主把 `routeAppsOf(...)` 的结果直接给它）。 */
  readonly apps?: readonly HttpPlugin[]
  /**
   * 或者直接给路由表。与 {@link apps} 二选一：`routes` 优先（用例里更直观），
   * 两者都给时只读 `routes`，不做合并 —— 合并会造出「同一条路由此刻在、此刻不在」
   * 这种只在特定调用顺序下复现的差异。
   */
  readonly routes?: readonly RouteSpec[]
  /** 未实现的预留端点；{@link routes} 里也可能含它们（`Elysia 插件.routes` 是合并结果）。 */
  readonly reserved?: readonly RouteSpec[]
  readonly info: OpenApiInfo
  readonly servers?: readonly OpenApiServer[]
  /** 安全方案名，缺省 `bearer`（操作上的 `security` 引用它）。 */
  readonly securitySchemeName?: string
  readonly securitySchemes?: Readonly<Record<string, OpenApiSecurityScheme>>
}

/** 未知来源的 JSON 值：文档里大部分格子都是「原样透传的 schema」。 */
type Json = unknown

export interface OpenApiOperation {
  readonly operationId: string
  readonly summary?: string
  readonly description?: string
  readonly tags?: readonly string[]
  readonly deprecated?: boolean
  readonly parameters?: readonly unknown[]
  readonly requestBody?: unknown
  readonly responses: Readonly<Record<string, unknown>>
  readonly security: readonly unknown[]
  readonly "x-envelope"?: false
  readonly "x-reserved"?: true
}

export interface OpenApiDocument {
  readonly openapi: string
  readonly info: OpenApiInfo
  readonly paths: Readonly<Record<string, Readonly<Record<string, OpenApiOperation>>>>
  readonly components?: Readonly<Record<string, unknown>>
  readonly servers?: readonly OpenApiServer[]
  readonly tags?: readonly { readonly name: string }[]
}

/**
 * `paths[key][method]` 的**固定**顺序。
 *
 * 固定而不是按注册顺序：注册顺序取决于 45 个 Controller 的模块求值顺序（打包器可以
 * 改），而「同一份代码两次生成的文档应该逐字节相同」是接口库增量同步的前提
 * —— 顺序抖动会让每条端点都被判成「新增」。
 */
const METHODS = ["get", "post", "put", "patch", "delete", "head"] as const

/**
 * 平台自己管理的请求头，不作为业务参数出现在文档里。
 *
 * `authorization` 是安全方案（`security` 已经表达），租户头与 SCADA 工程头由前端宿主统一注入
 * —— 把它们列成「可选参数」会让接口库为每条端点生成多余的空输入框，而填了也不生效
 * （`system-api` 的适配器只认自己那一份）。
 */
const PLATFORM_HEADERS = new Set(["authorization", "tenant-id", "visit-tenant-id", "scada-project-id"])

/** 旧协议信封的通用响应形状：业务码 + 数据 + 文案，HTTP 恒 200。 */
const ENVELOPE_SCHEMA = {
  type: "object",
  required: ["code", "msg"],
  properties: {
    code: { type: "integer", description: "业务码：0 成功，其余为失败码" },
    data: { description: "业务数据，形状随端点而定（失败时为 null）" },
    msg: { type: "string", description: "失败文案；成功时为空串" },
  },
} as const

/**
 * 生成文档。
 *
 * 幂等：同一份路由表生成两次，`JSON.stringify` 结果逐字节相同（键序全部由这里的
 * 显式顺序决定，不依赖对象插入顺序之外的任何东西）。
 */
export function openApiDocumentOf(options: OpenApiDocumentOptions): OpenApiDocument {
  // 路由的两个来源：显式 `routes`（用例）或装配好的 `apps`（宿主）。两者都给时只读
  // `routes` —— 合并会造出「同一条路由此刻在、此刻不在」这种只在特定调用顺序下复现的差异。
  const implemented = options.routes ?? options.apps?.flatMap((app) => app.routes) ?? []
  const reserved = [
    ...(options.reserved ?? []),
    ...(options.apps?.flatMap((app) => app.reserved ?? []) ?? []),
  ]
  const reservedKeys = new Set(reserved.map(keyOf))
  // `Elysia 插件.routes` 已经是「实现 + 预留」的合并结果，而 `reserved` 又单独列了一遍。
  // 按 `METHOD path` 去重，且**先**遍历已实现的那批：同一条端点在两处出现时，
  // 留下的是实现那条（它的 schema / summary 才是文档该描述的东西）。
  const seenRoute = new Set<string>()
  const routes: RouteSpec[] = []
  for (const route of [...implemented, ...reserved]) {
    const key = keyOf(route)
    if (seenRoute.has(key)) continue
    seenRoute.add(key)
    routes.push(route)
  }

  const schemeName = options.securitySchemeName ?? "bearer"
  const securitySchemes = options.securitySchemes ?? {
    [schemeName]: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description: "旧协议的访问令牌：`Authorization: Bearer <accessToken>`",
    },
  }

  /** `METHOD path` → 该端点是否只是预留（`Elysia 插件.routes` 已合并两者）。 */
  const documented = routes
    // 内部通道（文档端点自己、健康检查这类）不进文档：它们不是给应用调的，
    // 混进接口库只会多出几张点了也白点的卡片。
    .filter((route) => route.internal !== true)
    // `HEAD` 由适配器从 `GET` 派生（`AutoHeadResponse`），文档里多一条 HEAD 会让人
    // 以为要单独调它。`ALL` / `WS` 根本不是 REST 方法，`routesOf` 早已过滤，这里再挡一次。
    .filter((route) => route.method.toUpperCase() !== "HEAD")
    .map((route) => ({
      method: route.method.toLowerCase(),
      path: openApiPathOf(route.path),
      route,
      reserved: reservedKeys.has(keyOf(route)),
    }))
    .filter((entry) => (METHODS as readonly string[]).includes(entry.method))
    // 同一 `{路径, 方法}` 只留一条：`path` 参数化之后两条不同模板可能撞成同一个
    // `{name}`（`/a/:id` 与 `/a/{id}` 在 Kotlin 与 Elysia 两种写法下都可能出现）。
    // 撞了就留**已实现**的那条 —— 预留项的存在感只值一个 404。
    .sort((left, right) => compare(documentedOrderOf(left), documentedOrderOf(right)))

  const seen = new Set<string>()
  const operations = new Map<string, Record<string, OpenApiOperation>>()
  const operationIds = new Set<string>()
  for (const entry of documented) {
    const key = `${entry.method} ${entry.path}`
    if (seen.has(key)) continue
    seen.add(key)
    const operationId = uniqueOperationId(
      operationIdBaseOf(entry.method, entry.path),
      operationIds,
    )
    const tag = tagOf(entry.path)
    const operation: OpenApiOperation = {
      operationId,
      ...(entry.route.summary === undefined ? {} : { summary: entry.route.summary }),
      ...(entry.route.description === undefined ? {} : { description: entry.route.description }),
      tags: entry.route.tags === undefined || entry.route.tags.length === 0 ? [tag] : routeTagsOf(entry.route.tags),
      ...(entry.route.deprecated === true ? { deprecated: true } : {}),
      ...parametersOf(entry),
      ...requestBodyOf(entry.route),
      responses: responsesOf(entry.route, entry.reserved),
      security: entry.route.anonymous === true ? [] : [{ [schemeName]: [] }],
      ...(entry.route.rawResponse === true ? { "x-envelope": false as const } : {}),
      ...(entry.reserved ? { "x-reserved": true as const } : {}),
    }
    const path = operations.get(entry.path) ?? {}
    path[entry.method] = operation
    operations.set(entry.path, path)
  }

  // 路径字典序：生成器与人的肉眼都能稳定对照；也保证两次生成的键序一致。
  const paths: Record<string, Readonly<Record<string, OpenApiOperation>>> = {}
  for (const path of [...operations.keys()].sort(compare)) {
    const methods = operations.get(path) ?? {}
    const ordered: Record<string, OpenApiOperation> = {}
    for (const method of METHODS) {
      const operation = methods[method]
      if (operation !== undefined) ordered[method] = operation
    }
    paths[path] = ordered
  }

  const tags = [...new Set(documented.map((entry) => tagOf(entry.path)))].sort(compare)

  return {
    openapi: "3.1.0",
    info: options.info,
    ...(options.servers === undefined || options.servers.length === 0
      ? {}
      : { servers: options.servers }),
    tags: tags.map((name) => ({ name })),
    paths,
    components: { securitySchemes },
  }
}

/** 文档 → JSON 文本。缩进 2 空格：接口库与人都要能读，而体积不是这里的约束。 */
export function openApiTextOf(options: OpenApiDocumentOptions): string {
  return `${JSON.stringify(openApiDocumentOf(options), null, 2)}\n`
}

/**
 * Elysia 的 `:name` 模板 → OpenAPI 的 `{name}`。
 *
 * 两种写法在仓里都出现过：Elysia 路由用 `:code`，Kotlin `installEndpoints()` 的注释
 * 和已有的 `RouteSpec` 断言里是 `{code}`（历史资源的 code 本身带花括号）。
 * 统一成 OpenAPI 的那一种，但**已经是花括号的原样保留** —— 二次包装会得到
 * `{{code}}`，而那个在接口库那边正好是「运行时占位符」的语法。
 *
 * `:name?`（Elysia 的可选段）保留成 `{name}`：OpenAPI 没有可选路径段这回事，
 * 补一句 `required: false` 会声称「可以不传」，而实际不传就是另一条路径。
 */
export function openApiPathOf(path: string): string {
  return path.replace(/:([A-Za-z_][A-Za-z0-9_]*)\??/g, "{$1}")
}

/** 路径模板里的参数名（去重、保持出现顺序）。 */
export function pathParametersOf(path: string): readonly string[] {
  const names: string[] = []
  for (const match of openApiPathOf(path).matchAll(/\{([^{}]+)\}/g)) {
    const name = match[1] ?? ""
    if (name !== "" && !names.includes(name)) names.push(name)
  }
  return names
}

/** 文档里的路径 → 分组标签：取前两段（`/system/post/page` → `system/post`）。 */
function tagOf(path: string): string {
  const segments = path.split("/").filter((segment) => segment !== "")
  if (segments.length === 0) return "root"
  return segments.slice(0, 2).join("/")
}

function routeTagsOf(tags: readonly string[]): readonly string[] {
  return [...new Set(tags.filter((tag) => tag.trim() !== ""))]
}

function keyOf(route: RouteSpec): string {
  return `${route.method.toUpperCase()} ${openApiPathOf(route.path)}`
}

function documentedOrderOf(entry: {
  readonly method: string
  readonly path: string
}): string {
  return `${entry.path} ${entry.method}`
}

/** `get_system_post_page`：稳定、可读、满足接口标识的字符集（`^[A-Za-z_]\w{0,79}$`）。 */
function operationIdBaseOf(method: string, path: string): string {
  const segments = path
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => segment.replace(/[{}]/g, ""))
  const body = segments
    .join("_")
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
  const base = `${method}_${body === "" ? "root" : body}`.slice(0, 72)
  return /^[A-Za-z_]/.test(base) ? base : `api_${base}`
}

/**
 * 去重。
 *
 * 后缀是**确定性**的（按出现顺序 2、3、…），而出现顺序由路径字典序决定 ——
 * 所以同一份路由表每次生成得到同一批 id，接口库的增量同步不会把它们当成「新接口」。
 */
function uniqueOperationId(base: string, taken: Set<string>): string {
  let candidate = base
  let index = 2
  while (taken.has(candidate)) {
    const suffix = `_${index}`
    candidate = `${base.slice(0, 80 - suffix.length)}${suffix}`
    index += 1
  }
  taken.add(candidate)
  return candidate
}

/** `parameters` + （没有参数时）一个空对象，便于 `{...}` 展开。 */
function parametersOf(entry: {
  readonly path: string
  readonly route: RouteSpec
}): { readonly parameters?: readonly unknown[] } {
  const parameters: unknown[] = []
  const pathParams = new Set(pathParametersOf(entry.path))
  const declared = entry.route.input?.params
  for (const name of pathParams) {
    parameters.push({
      name,
      in: "path",
      required: true,
      // 声明过就带上类型；没声明就是字符串 —— 这是 URL 段里唯一诚实的信息。
      schema: propertySchemaOf(declared, name) ?? { type: "string" },
    })
  }
  for (const parameter of declaredParametersOf(entry.route.input?.query, "query")) {
    parameters.push(parameter)
  }
  for (const parameter of declaredParametersOf(entry.route.input?.headers, "header")) {
    // 同一个名字既在路径里又在头里时，头那一条仍然有独立含义，不去重。
    if (PLATFORM_HEADERS.has(String((parameter as { name?: unknown }).name).toLowerCase())) continue
    parameters.push(parameter)
  }
  return parameters.length === 0 ? {} : { parameters }
}

/** 声明过的 `query` / `headers` schema → OpenAPI 参数对象数组。 */
function declaredParametersOf(schema: unknown, location: "query" | "header"): readonly unknown[] {
  const object = asRecord(schema)
  const properties = asRecord(object?.properties)
  if (properties === undefined) return []
  const required = new Set(
    Array.isArray(object?.required)
      ? object.required.filter((name): name is string => typeof name === "string")
      : [],
  )
  return Object.keys(properties).map((name) => ({
    name,
    in: location,
    required: required.has(name),
    schema: properties[name] ?? { type: "string" },
  }))
}

function requestBodyOf(route: RouteSpec): { readonly requestBody?: unknown } {
  const schema = route.input?.body
  if (schema === undefined) return {}
  return {
    requestBody: {
      required: false,
      content: { "application/json": { schema } },
    },
  }
}

/**
 * 响应。
 *
 * 只有一种形状（信封）与一个例外（`rawResponse` 的原始响应），理由见文件头。
 * `x-reserved: true` 的预留端点不声称任何响应：它现在回的是 404 信封。
 */
function responsesOf(route: RouteSpec, reserved: boolean): Readonly<Record<string, unknown>> {
  if (reserved) {
    return { "404": { description: "端点已登记但尚未实现：回 `请求地址不存在` 信封" } }
  }
  if (route.rawResponse === true) {
    return {
      "200": {
        description: "原始响应（文件字节 / 文本），**不套** `{code,data,msg}` 信封",
        content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
      },
    }
  }
  return {
    "200": {
      description: "旧协议信封：HTTP 恒 200，失败时 `code != 0`",
      content: { "application/json": { schema: ENVELOPE_SCHEMA } },
    },
  }
}

/** 从对象 schema 里取某个属性的 schema（`required` 不影响它）。 */
function propertySchemaOf(schema: Json, name: string): Json {
  const properties = asRecord(asRecord(schema)?.properties)
  return properties?.[name]
}

function asRecord(value: Json): Record<string, Json> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined
  return value as Record<string, Json>
}

/**
 * 字典序比较。
 *
 * 用码元比较而不是 `localeCompare`：后者随 ICU 与系统语言变化，同一份路由表在
 * CI 机器与开发机上可能排出不同顺序，而「两次生成逐字节相同」是接口库增量同步的前提。
 */
function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}
