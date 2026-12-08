/**
 * 契约驱动的**自定义操作**路由：端点表来自 `lowcode_runtime_contract` 的两处操作声明，
 * 每条端点的业务内核由**拥有那张表的包**在自己的 `./controllers` 里注册。
 *
 * ## 与 `ContractCrudController` 的分工
 *
 * | | `ContractCrudController` | 本 Controller |
 * | --- | --- | --- |
 * | 端点从哪来 | `MODEL:*` 的 `route_config.enabledOperations`（九条标准 CRUD） | `MODEL:*` 的 `customOperations` + `CONTRACT:*` 的 `operations` |
 * | 基址 | 17 张表各**一个**基址（`/iot/protocol` …） | 每条操作**自己**的绝对路径（`/iot/fault-alarm/process`） |
 * | 谁实现 | 本包的通用读/写/Excel 三件套 | 拥有该表的包（`iot-alert` / `iot-overview` …） |
 * | 未实现时 | 契约声明了就注册（通用实现总能兜住） | **不注册**（契约有、内核没有 → 404） |
 *
 * 最后一行是最要紧的判据：自定义操作没有「通用实现」这一档 —— 每条的语义都不同
 * （处理告警、统计计数、发测试邮件）。所以「契约里有」只是**允许**注册，
 * 真正决定「这条端点存在」的是内核注册表。
 *
 * ## 为什么必须 404 而不是 501
 *
 * JVM 上一条操作如果不存在，匿名探测拿到的是 404。若这里注册一个
 * 「已注册但回 501」的桩，外部就能靠状态码把「哪些操作还没迁」读出来 ——
 * 与 `defineRouteApp` 的 `reserved` 注释是同一条纪律。
 *
 * ## 端点冲突仍由 `routeAppsOf` 兜底
 *
 * 本 Controller 注册的路径与 17 个 CRUD 基址、与手写包（`system-file` 的八条
 * 上传下载、`system-foundation` 的配置读取）都可能重叠。判据是**端点**粒度的
 * （`METHOD path`），撞了在装配期直接抛 —— 这一点靠「内核只为没有手写实现的操作
 * 注册」来避免撞车：`/infra/file/*` 十一条与 `/system/mail-template/simple-list`
 * 都已经有手写实现，它们**没有**注册内核，于是不会被本 Controller 注册。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ApiController,
  defineRouteApp,
  LEGACY_BODY_SHAPE_ERROR,
  rawSearchOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  KtorUrlDecodeException,
  ktorDecodeUrlQueryComponent,
  parseKtorSearchParams,
} from '@zjarlin/platform-wire/backend'
import {
  contractOperationHandlerOf,
  receiveOperationBody,
  type ContractOperationDb,
  type ContractOperationParameter,
  type ContractOperationSpec,
} from '@zjarlin/system-api/backend'
import { javaDoubleOrNullOf, javaIntOrNullOf, javaLongOrNullOf } from '@zjarlin/scalar-kit/shared'
import { ContractCatalogHolder } from '../contract-snapshot.ts'

/** 诊断用的基址标识（不可能是真实路径，避免被最长前缀匹配吸进来）。 */
export const CONTRACT_OPERATION_ROUTE_KEY = '/contract-operation'

/**
 * 一条可注册的操作：契约规格 + 它的基址/相对路径。
 *
 * 契约里 `path` 是**绝对路径**，而 `defineRouteApp(prefix, …)` 的处理器只看到
 * 相对路径。所以先切出基址（最后一个 `/` 之前），再把相对路径指给它 ——
 * 切法必须与适配器的 `pathMatches` 一致，否则会出现「路由表里有、请求匹配不到」。
 */
interface RunnableOperation {
  readonly spec: ContractOperationSpec
  readonly base: string
  readonly relative: string
}

/**
 * 契约操作的路由装配。
 *
 * `routeKey` 只作诊断标识：真正的基址有多个，写在 `routeApps` 里。
 */
@Single(ApiController)
export class ContractOperationController extends ApiController {
  readonly routeKey = CONTRACT_OPERATION_ROUTE_KEY

  /** 本 Controller 不贡献单条路由（每条操作一个基址，见 {@link routeApps}）。 */
  override readonly routeApp: RouteApp<HttpContext> | undefined = undefined

  declare readonly routeApps: readonly RouteApp<HttpContext>[]

  constructor(
    @inject(ContractCatalogHolder) snapshot: ContractCatalogHolder,
    // 库端口在这里注入一次，再**逐次调用**转交给内核（内核签名收 `db` 形参，
    // 理由见 `system-api/backend/contract-operations.ts` 的 `ContractOperationHandler`）。
    // 用 `GRM_DB` 而不是某个功能包的服务：本 Controller 不认识任何具体业务包，
    // 那正是「契约说有、内核说实现」这条判据的另一半。
    @inject(GRM_DB) private readonly db: Db,
  ) {
    super()
    const grouped = new Map<string, RunnableOperation[]>()
    for (const operation of runnableOperationsOf(snapshot.operations)) {
      const bucket = grouped.get(operation.base)
      if (bucket === undefined) grouped.set(operation.base, [operation])
      else bucket.push(operation)
    }
    const apps: RouteApp<HttpContext>[] = []
    for (const [base, operations] of grouped) {
      apps.push(defineRouteApp<HttpContext>(base, (app) => installAll(app, operations, base, this.db)))
    }
    this.routeApps = apps
  }
}

/**
 * 契约操作清单 → 真正要注册的那些。
 *
 * 三条过滤，顺序无关但它们合起来定义了「这条端点存在」：
 *
 * 1. **内核存在**（`contractOperationHandlerOf` 非空）—— 契约说有，代码没实现 → 不注册；
 * 2. **路径不与已注册的重复**（同 `METHOD path` 只留一条，先到先得）；
 * 3. 路径可切成基址 + 相对路径（切不出基址的绝对是契约写错了，跳过而不是抛）。
 */
function runnableOperationsOf(
  operations: readonly ContractOperationSpec[],
): readonly RunnableOperation[] {
  const result: RunnableOperation[] = []
  const seen = new Set<string>()
  for (const spec of operations) {
    if (contractOperationHandlerOf(spec.contractKey, spec.operationCode) === undefined) continue
    const key = `${spec.method} ${spec.path}`
    if (seen.has(key)) continue
    seen.add(key)
    const split = splitPathOf(spec.path)
    if (split === undefined) continue
    result.push({ spec, base: split.base, relative: split.relative })
  }
  return result
}

/**
 * `path` → `{base, relative}`：在**最后一个** `/` 处切。
 *
 * 反例说明为什么要「最后一个」而不是「第一个」：`/iot/fault-alarm/process` 的第一段是
 * `/iot`，按第一段切会让基址变成 `/iot` —— 那不但与 `iot-assembly` 的基址撞车，
 * 还会把 `/iot/**` 全部吸进本 Controller 的前缀匹配范围内。
 */
function splitPathOf(path: string): { readonly base: string; readonly relative: string } | undefined {
  const index = path.lastIndexOf('/')
  if (index <= 0) return undefined
  return { base: path.slice(0, index), relative: path.slice(index) }
}

/** 一个基址下的全部操作（同基址的两条操作共用同一个 Elysia 实例）。 */
function installAll(
  app: AnyElysia,
  operations: readonly RunnableOperation[],
  base: string,
  db: Db,
): AnyElysia {
  let configured = app
  for (const operation of operations) {
    configured = install(configured, operation, base, db)
  }
  return configured
}

function install(app: AnyElysia, operation: RunnableOperation, base: string, db: Db): AnyElysia {
  const { spec, relative } = operation
  const routePath = elysiaPathOf(relative)
  // `anonymous` 是**鉴权元数据**：适配器只对显式匿名路由使用匿名上下文，
  // 其余一律要求主体。自定义操作绝大多数来自 `authenticated: true` 的契约；
  // 漏标会让它们绕过统一的 401，甚至在内核里读到空身份后做出错误决策。
  const detail = {
    summary: spec.name,
    tags: [tagOf(base)],
    ...(spec.authenticated ? {} : { anonymous: true }),
  }
  // 鉴权在每一条 handler 的第一行（理由与 `ContractCrudController` 逐字相同）：
  // 功能包的用例直接调 `app.handle()`，不经过适配器，那时没人保证「一定先过了鉴权」。
  const dispatch = async (
    context: HttpContext,
    request: Request,
    rawBody: string,
  ) => {
    const handler = contractOperationHandlerOf(spec.contractKey, spec.operationCode)
    if (handler === undefined) {
      // 装配期已经过滤掉了「没有内核」的操作，走到这里说明注册表在运行期被清过一次
      // （只可能发生在用例里）。回 404 与「端点不存在」同形，不是 500。
      throw new Error(`system-contract-crud: 契约操作 ${spec.contractKey}#${spec.operationCode} 没有内核`)
    }
    const body = operationInputOf(spec, request, rawBody)
    // 收窄成 `ContractOperationDb`：内核能拿到的能力面越小，「顺手写裸 SQL」就越不可能。
    return handler(db as ContractOperationDb, context, body)
  }
  switch (spec.method) {
    case 'GET':
      // `GET` 不读请求体；契约里若声明了 query 参数，照样按声明绑定。
      return app.get(routePath, ({ context, rawBody, request }) => dispatch(context, request, rawBody), { detail })
    case 'POST':
      return app.post(routePath, ({ context, rawBody, request }) => dispatch(context, request, rawBody), { detail })
    case 'PUT':
      return app.put(routePath, ({ context, rawBody, request }) => dispatch(context, request, rawBody), { detail })
    case 'DELETE':
      // `DELETE` 的请求体是**可选**的（`DELETE /infra/file/delete?id=` 就没有体），
      // 但契约参数照旧要绑：`/iot/device-topology-domain/delete-node` 的四个参数
      // 全在 query。请求体若声明成 `null` 同样按空对象处理。
      return app.delete(routePath, ({ context, rawBody, request }) => dispatch(context, request, rawBody), { detail })
  }
}

/**
 * 契约路径里的 `{name}` → Elysia 的 `:name`。
 *
 * 冻结契约沿用 OpenAPI 风格的 `{id}`，Elysia 只把 `:id` 当路径参数。不转换时
 * `/content/{id}` 会被注册成一个字面量段，请求 `/content/42` 直接 404。
 * 已经写成 `:name` 的路径保持原样，函数第二次调用也不会继续变形。
 */
function elysiaPathOf(path: string): string {
  return path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1')
}

/**
 * 一次契约操作的入参：**请求体按契约读**，query/path/header 参数按契约合入。
 *
 * ## 为什么不能只透传请求体
 *
 * 冻结的生成控制器先按 `operation.parameters` 逐条绑定（`requiredLowcodeParameter`
 * / `lowcodeParameter`），再去读 `requestBody`。`/ai/power/fault-prediction/process`
 * 的 `id` 声明在 query，`start-processing` 则**连请求体都没有**。只透传体的写法
 * 会让前者读不到 `id`、后者在空体上被 `receiveOperationBody()` 拒成 400 ——
 * 而契约明明写着这条端点不读请求体。
 *
 * ## 读取顺序：先参数、后请求体；合并时请求体在前、契约参数在后
 *
 * 参数是**路径/查询/头**上的独立来源，与体里的同名键不是同一件事。契约参数覆盖
 * 体里的同名键，因为冻结生成器把它们作为独立形参传给服务；内核拿到的是一个入参
 * 映射，出现同名时只有「契约声明的那个来源」才可能是对的。
 *
 * 读取顺序同样对齐冻结生成器：参数先绑定，再读请求体。因此 `id` 缺失或格式
 * 错误时，即使请求体也缺失，返回的是参数错误而不是请求体错误。
 *
 * ## 请求体三种形状
 *
 * | 契约 | 处置 |
 * | --- | --- |
 * | `requestBody === null` | 不读体，给 `{}`（`start-processing` / 所有 GET） |
 * | `requestBody.required === true` | 必须 JSON 体，否则 `请求体缺失、格式错误…` |
 * | `requestBody.required === false` | 空体给 `{}`，非空仍必须是 JSON 对象 |
 *
 * `DELETE` 的旧行为（空体 = `{}`）因此被 `requestBody === null` 这条统一覆盖；
 * 两条 `DELETE` 契约都没有声明请求体，结果不变。
 */
function operationInputOf(
  spec: ContractOperationSpec,
  request: Request,
  rawBody: string,
): Readonly<Record<string, unknown>> {
  const pathParameters = pathParametersOf(spec.path, request)
  const query = queryParametersOf(request)
  /**
   * Cookie 表**惰性**构建：Kotlin 的 `call.request.cookies` 是 `by lazy`，只有真的
   * 有参数去读它时才解析并解码整条头。提前在这里建表会让「无 cookie 参数的操作
   * 带一个坏 cookie」从 200 变成 500 —— 实测 JVM `/iot/fault-alarm/statistics`
   * 带 `Cookie: session=%zz` 仍是 200。所以这里只传一个取值闭包。
   */
  let cookies: ReadonlyMap<string, string> | undefined
  const cookie = (name: string): string | undefined => {
    cookies ??= cookiesOf(request)
    return cookies.get(name)
  }
  const bound: Record<string, unknown> = {}
  for (const parameter of spec.parameters) {
    const value = parameterValueOf(parameter, request, query, pathParameters, cookie)
    if (value !== undefined) bound[parameter.name] = value
  }
  const declared = operationBodyOf(spec, request, rawBody)
  return { ...declared, ...bound }
}

/**
 * 按契约声明读请求体。
 *
 * `contentType` 的判据仍由 `receiveOperationBody()` 负责：它复刻的是 Ktor
 * `ContentNegotiation` 在反序列化阶段的拒绝，比契约里写的 `contentType` 字符串
 * 更严格也更准确（大小写、参数、逗号分隔）。契约字段只决定**要不要读**。
 */
function operationBodyOf(
  spec: ContractOperationSpec,
  request: Request,
  rawBody: string,
): Readonly<Record<string, unknown>> {
  const declared = spec.requestBody
  if (declared === null) return {}
  if (declared.required) {
    return receiveOperationBody(rawBody, request.headers.get('content-type'))
  }
  return rawBody.trim().length === 0
    ? {}
    : receiveOperationBody(rawBody, request.headers.get('content-type'))
}

/**
 * 一条契约参数的运行期值。
 *
 * 判据逐条对齐冻结生成器的 `adapterExpression` / Ktor 委托：
 *
 * | 契约 | 读法 | 失败 |
 * | --- | --- | --- |
 * | `PATH` | 按契约模板从请求 URL 提取并百分号解码 | — |
 * | `QUERY` | `URLSearchParams.getAll()`（重复键按 Ktor 的 `List` 语义） | 重复 + 非数组 = 400 |
 * | `HEADER` | `request.headers.get()` | — |
 * | `COOKIE` | `request.cookies[name]`：按 Ktor 的 `Cookie` 头正则解析，默认 URL 解码 | 解码失败走 500 |
 *
 * 冻结契约里 `GENERATED` 操作的 PATH/QUERY 标量参数由 Ktor 类型化委托绑定。
 * 对当前已注册的两条真实操作（`powerFaultPredictionApplication` 的 `process` /
 * `startProcessing`，`QUERY integer int64`），**键完全缺失**是
 * `请求参数 id 不能为空`；键存在但值为空串或纯空白时进入 `String.toLong()`，
 * 转换失败是 `请求参数 id 格式错误`。这里的绑定与这两句逐条一致。
 * 文案来源是 `PlatformWeb.kt` 的 `MissingRequestParameterException` /
 * `ParameterConversionException`，见 `legacy-parameters.ts`。
 *
 * `string` 类型**不 trim**：Ktor 的 `String` 委托保留原文，空串仍是空串。
 */
function parameterValueOf(
  parameter: ContractOperationParameter,
  request: Request,
  query: URLSearchParams,
  pathParameters: ReadonlyMap<string, string>,
  cookie: (name: string) => string | undefined,
): unknown {
  const raw = parameterRawValueOf(parameter, request, query, pathParameters, cookie)
  if (raw === undefined || raw === null) {
    if (parameter.required) throw missingParameterError(parameter.name)
    return undefined
  }
  if (parameter.type === 'array') {
    const values = Array.isArray(raw) ? raw : [raw]
    if (values.length === 0) {
      if (parameter.required) throw missingParameterError(parameter.name)
      return undefined
    }
    const itemType = parameter.itemsType ?? 'string'
    return values.map((value) => scalarParameterOf(itemType, parameter.itemsFormat, parameter.name, value))
  }
  const text = Array.isArray(raw) ? raw[0] : raw
  if (text === undefined) {
    if (parameter.required) throw missingParameterError(parameter.name)
    return undefined
  }
  return scalarParameterOf(parameter.type, parameter.format, parameter.name, String(text))
}

/**
 * 请求查询串 → Ktor 通道解析后的键值表。
 *
 * 不能用 `new URL(request.url).searchParams`：它按 WHATWG 规则解码，对坏百分号
 * 静默保留原文、把 `+` 解成空格（与 Ktor 一致）、但把非法 UTF-8 字节换成
 * **不同数量**的 U+FFFD；也不能用 Elysia 处理器给的那份 `query`：那是 Elysia
 * 自己解析的普通对象，重复键变数组、编码规则又是第三套。
 *
 * `rawSearchOf()` + `parseKtorSearchParams()` 是适配器在分发前用的同一条通道，
 * 这里复用同一份实现，于是「路由层认为合法的查询串」与「参数绑定读到的值」
 * 永远一致。
 */
function queryParametersOf(request: Request): URLSearchParams {
  const search = rawSearchOf(request) ?? ''
  try {
    return parseKtorSearchParams(search)
  } catch (error) {
    if (error instanceof KtorUrlDecodeException) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    throw error
  }
}

/**
 * 参数原文：数组只对 `QUERY` 出现（重复键），其余来源都是单值。
 */
function parameterRawValueOf(
  parameter: ContractOperationParameter,
  request: Request,
  query: URLSearchParams,
  pathParameters: ReadonlyMap<string, string>,
  cookie: (name: string) => string | undefined,
): string | readonly string[] | undefined {
  switch (parameter.location) {
    case 'QUERY': {
      const values = query.getAll(parameter.name)
      if (values.length === 0) return undefined
      if (parameter.type === 'array') return values
      if (values.length > 1) throw formatParameterError(parameter.name)
      return values[0]
    }
    case 'PATH':
      return pathParameters.get(parameter.name)
    case 'HEADER':
      return request.headers.get(parameter.name) ?? undefined
    case 'COOKIE':
      return cookie(parameter.name)
  }
}

/**
 * 按契约路径模板从请求 URL 取 PATH 参数。
 *
 * `defineRouteApp` 的 handler 只提供 `request`，不像原生 Elysia 那样暴露 `params`。
 * 这里按段匹配同一份契约模板，既供注册转换，也供取值使用。模板字面量段必须
 * 完全相同；`{name}` 段取 URL 对应段并解码。段数不一致或字面量不匹配时返回空表，
 * 后续按「参数缺失」处理。
 */
function pathParametersOf(templatePath: string, request: Request): ReadonlyMap<string, string> {
  const values = new Map<string, string>()
  const templateSegments = templatePath.split('/')
  const actualSegments = new URL(request.url).pathname.split('/')
  if (templateSegments.length !== actualSegments.length) return values
  for (const [index, template] of templateSegments.entries()) {
    const actual = actualSegments[index] ?? ''
    const placeholder = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(template)
      ?? /^:([A-Za-z_][A-Za-z0-9_]*)$/.exec(template)
    if (placeholder !== null) {
      values.set(placeholder[1] ?? '', decodePathSegment(actual))
      continue
    }
    if (template !== actual) return new Map()
  }
  return values
}

/**
 * 请求 `Cookie` 头 → 解码后的键值表，逐条复刻 Ktor 3.5.1 的
 * `RequestCookies.fetchCookies()` + `parseClientCookiesHeader()` + `decodeCookieValue()`。
 *
 * ## 为什么不能直接用 `request.headers.get('cookie')` 再按 `;` 切
 *
 * 冻结 Kotlin 的 `lowcodeParameter(COOKIE, name)` 读的是 `request.cookies[name]`，
 * 它有三层行为：
 *
 * 1. 正则 `(^|;)\s*([^;={}\s]+)\s*(=\s*("[^"]*"|[^;]*))?` 逐段匹配。
 *    名字里不许有 `;` / `=` / `{` / `}` / 空白；值可以是引号串或任意非 `;` 文本。
 * 2. `skipEscaped=true` 过滤掉名字以 `$` 开头的段（`$x-enc` / `$Version` 这类属性）。
 * 3. 去引号后按 `CookieEncoding.URI_ENCODING` 解码，也就是
 *    `decodeURLQueryComponent(plusIsSpace = true)` —— `+` 变空格，坏百分号抛
 *    `URLDecodeException`。
 *
 * 重复名后者覆盖（`HashMap.putAll` 逐段覆盖）；名字大小写敏感。
 *
 * ## 解码失败为什么不是 400
 *
 * Ktor 的 `URLDecodeException` 是普通 `Exception`，`StatusPages` 里既不是
 * `BadRequestException` 也不是 `IllegalArgumentException`，于是落到
 * `exception<Throwable>` 分支：`500 系统异常，请求标识：…`。若这里翻成
 * `LEGACY_BODY_SHAPE_ERROR`，就会把「cookie 值坏了」伪装成「请求体坏了」。
 *
 * 解析仍是**惰性**的：只有操作真的声明了 `COOKIE` 参数才会调用本函数。冻结 JVM
 * 实测 `/iot/fault-alarm/statistics` 带 `Cookie: session=%zz` 仍回 200。
 *
 * ## 为什么只拼一条头
 *
 * Fetch 的 `Headers` 把多个 `Cookie` 头合并成一个 `", "` 连接的串，而 Ktor 是
 * `getAll("Cookie")` 逐条解析后 `putAll`。HTTP/2 里客户端可以发多条 `Cookie`，
 * 但 Node/Bun 的服务器实现已先合并；这里按合并后的单串解析，是当前运行时能拿到
 * 的全部信息。合并引入的 `, ` 在正则里不是名字分隔符，所以它会被当作上一段的
 * 值的一部分 —— 这与 Ktor 单条头里出现逗号的行为一致。
 */
function cookiesOf(request: Request): ReadonlyMap<string, string> {
  const values = new Map<string, string>()
  const header = request.headers.get('cookie')
  if (header === null) return values
  /**
   * Ktor 的 `RequestCookies.rawCookies` 在**第一次访问**时就解析并解码整条头，
   * 所以只要端点声明了 `COOKIE` 参数，坏值就会在那一刻抛出。这里同样解析全部
   * 段 —— 不能因为当前参数是别的名字就跳过坏值，那会让同一请求在 Kotlin 上
   * 500、在 TS 上 200。
   *
   * 解码失败保持原样向上抛，由适配器按「未分类异常」走 500 信封。这与 Kotlin
   * 的落点一致：`URLDecodeException` 是普通 `Exception`，`StatusPages` 的
   * `BadRequestException` / `IllegalArgumentException` 两条都不命中，最终进
   * `exception<Throwable>`。对外文案由两侧各自的「未知异常」口径决定，本层
   * 不另造一句。
   */
  for (const match of header.matchAll(COOKIE_HEADER_PATTERN)) {
    const name = match[2] ?? ''
    let rawValue = match[4] ?? ''
    if (name.startsWith('$')) continue
    if (rawValue.startsWith('"') && rawValue.endsWith('"')) {
      rawValue = rawValue.slice(1, -1)
    }
    values.set(name, ktorDecodeUrlQueryComponent(rawValue))
  }
  return values
}

/**
 * Ktor `clientCookieHeaderPattern` 的逐字移植。
 *
 * 必须带 `g` 才能 `matchAll`；`lastIndex` 不由本模块持有，每次调用从 0 开始。
 */
const COOKIE_HEADER_PATTERN = /(^|;)\s*([^;={}\s]+)\s*(=\s*("[^"]*"|[^;]*))?/g

/** PATH 段解码；非法百分号编码保留原文，由调用方的类型转换给出统一 400。 */
function decodePathSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** 标量参数按契约 `type` / `format` 转换；int64 保持十进制字符串。 */
function scalarParameterOf(
  type: string,
  format: string | null | undefined,
  name: string,
  text: string,
): unknown {
  switch (type) {
    case 'integer': {
      if (format === 'int32') {
        const parsed = javaIntOrNullOf(text)
        if (parsed === null) throw formatParameterError(name)
        return parsed
      }
      const parsed = javaLongOrNullOf(text)
      if (parsed === null) throw formatParameterError(name)
      return parsed
    }
    case 'number': {
      const parsed = javaDoubleOrNullOf(text)
      if (parsed === null) throw formatParameterError(name)
      return parsed
    }
    case 'boolean':
      if (text === 'true') return true
      if (text === 'false') return false
      throw formatParameterError(name)
    default:
      return text
  }
}

function missingParameterError(name: string): Error {
  return platformError('validation', `请求参数 ${name} 不能为空`)
}

function formatParameterError(name: string): Error {
  return platformError('validation', `请求参数 ${name} 格式错误`)
}

/**
 * 接口库的分栏名。
 *
 * 复用 `ContractCrudController` 的三条规则（`/iot/*` → 物联网、`/system/mail*` →
 * 邮件、其余 → 系统）：两条端点族描述的是同一个领域，分栏名不同会让接口库的
 * 侧边栏把「产品分页」与「告警处理」分到两个抽屉里。
 */
function tagOf(base: string): string {
  if (base.startsWith('/iot/') || base === '/iot') return '物联网'
  if (base.startsWith('/system/mail')) return '邮件'
  if (base.startsWith('/infra/')) return '基础设施'
  return '系统'
}
