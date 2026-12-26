/**
 * 契约里**非 CRUD 的自定义操作**：来源、投影与业务内核注册表。
 *
 * ## 这一层解决的到底是什么
 *
 * `lowcode_runtime_contract` 里有两种「端点声明」，此前只有第一种被消费：
 *
 * | 声明在哪 | 形状 | 谁在读 |
 * | --- | --- | --- |
 * | `MODEL:*` 的 `route_config.enabledOperations` | 九条标准 CRUD | `system-contract-crud`（18 个基址） |
 * | `MODEL:*` 的 `route_config.customOperations` | 任意 `{method, path, operationCode}` | `system-file` / `system-foundation` 手写 |
 * | `CONTRACT:*` 的 `contract_config.operations` | 任意 `{method, path, operationCode, implementation}` | **此前没人按契约注册** |
 *
 * 第三行是本文件补的那一块。它的判据与 CRUD 那一侧**完全一致**：端点表由契约决定，
 * 不是由某个人的手写清单决定。区别只在「谁来干活」—— CRUD 九条有一套通用实现
 * （读侧投影 + 写侧 `modifiedEntity`），而自定义操作每条的业务语义都不同，
 * 只能由**拥有这批表的包**实现。
 *
 * ## 于是分成两半，中间用一个注册表接上
 *
 * ```
 * 契约（库里）                    →  ContractOperationSpec[]      ← 本文件的 source/spec 半边
 * 业务内核注册表（代码里）        →  key = "<contractKey>#<operationCode>"
 * 路由装配（ContractOperationController）→ app[method](path, handler)
 * ```
 *
 * 判据是：**契约里有、内核也有 → 注册；契约里有、内核没有 → 不注册（404）**。
 * 后者必须 404 而不是 501/500：JVM 上从来就没有这条端点时，匿名探测拿到的是
 * 404，而带上「已注册但未实现」会让外部靠状态码把「哪些操作还没迁」读出来
 * （与 `createRoutePlugin` 的 `reserved` 注释同一条纪律）。
 *
 * 反过来（内核有、契约没有）也不注册：契约是**部署期快照**，它说没有就是没有 ——
 * 这条让「热发布契约」不需要重启进程，也让 `unknown operation` 不会因为代码里
 * 留了一个孤儿 handler 而被静默暴露。
 *
 * ## 为什么来源读的是 `contract_config` 而不是 `route_config`
 *
 * 两种操作声明住在不同的列，这是 `V20260820_143000__lowcode_runtime_contract.sql`
 * 定的事实，不是选择：
 *
 * | 契约键 | 操作住在 | 样例 |
 * | --- | --- | --- |
 * | `MODEL:<modelCode>` | `route_config.customOperations` | `/system/mail-template/send-mail` |
 * | `CONTRACT:<contractCode>` | `contract_config.operations` | `/iot/fault-alarm/process` |
 *
 * 两条都要读，因为两条都真实存在（前者 11 条、后者 30 条，逐条见台账）。
 */

import { platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { Db } from '@zjarlin/tgm-ext/backend'

/** 旧协议认的四种方法（与 `platform-http` 的 `RouteSpec.method` 同一口径）。 */
export type EndpointMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

/**
 * 契约参数的来源位置。
 *
 * 这就是冻结 Kotlin 的完整枚举（`LowcodeApiParameterLocation`）：`PATH` /
 * `QUERY` / `HEADER` / `COOKIE` 四种，**没有 `BODY`**。请求体是独立的
 * `requestBody` 声明，不是参数位置；把 `BODY` 放进这个联合会让人以为契约
 * 可以声明「参数在体里」，而冻结生成器读到这种契约会直接抛错或根本不注册。
 */
export type ContractOperationParameterLocation = 'PATH' | 'QUERY' | 'HEADER' | 'COOKIE'

/** 契约 schema 里的 DTO / 模型引用；`null` 表示 schema 没有引用。 */
export interface ContractOperationTypeRef {
  readonly modelCode: string | null
  readonly dtoCode: string | null
}

/**
 * 契约 schema 里的 Kotlin 类型树。
 *
 * 冻结生成器用 `kotlinType == null` 判断参数是否是标量类型化委托。这里保留
 * `qualifiedName` / `nullable` / 泛型参数，运行期只需判空，不需要把类型树拼成源码。
 */
export interface ContractOperationKotlinType {
  readonly qualifiedName: string | null
  readonly nullable: boolean
  readonly arguments: readonly ContractOperationKotlinType[]
}

/** 契约里一条操作参数的最小投影。 */
export interface ContractOperationParameter {
  readonly name: string
  readonly location: ContractOperationParameterLocation
  readonly required: boolean
  /**
   * 契约 schema 的标量类型（`string` / `integer` / `number` / `boolean` / `array` / `null`）。
   *
   * 运行期绑定按它决定「要不要做整数校验」以及「空串算不算缺席」。`array` 目前
   * 只用于重复键读取，与 Ktor 的委托语义一致。
   */
  readonly type: string
  /** schema 的标量格式（`int32` / `int64` / `double` / `date-time`）。 */
  readonly format?: string | null
  /** `type: 'array'` 时元素 schema 的标量类型。 */
  readonly itemsType?: string | null
  /** `type: 'array'` 时元素 schema 的标量格式。 */
  readonly itemsFormat?: string | null
  /**
   * schema 的 DTO / 模型引用。非 null 时参数不是标量委托，按普通参数读取。
   *
   * 该字段对应冻结生成器 `usesKtorDelegate()` 里的 `typeRef == null` 判据。
   */
  readonly typeRef?: ContractOperationTypeRef | null
  /**
   * schema 的 Kotlin 类型树。非 null 时参数不是标量委托。
   *
   * 该字段对应冻结生成器 `usesKtorDelegate()` 里的 `kotlinType == null` 判据。
   */
  readonly kotlinType?: ContractOperationKotlinType | null
}

/**
 * 契约里一条操作的请求体声明。
 *
 * `null`（没有这个字段）表示**这条端点不读请求体**。这一点是有行为的：冻结的
 * `/ai/power/fault-prediction/start-processing` 在 JVM 上用 `PUT` 且没有请求体，
 * 若 TS 侧仍按「必填 JSON 体」解析，它会在进入内核之前被拒成 400。
 */
export interface ContractOperationRequestBody {
  readonly required: boolean
  readonly contentType: string | null
}

/** 契约里一条自定义操作的**执行期投影**。 */
export interface ContractOperationSpec {
  /** 契约键（`CONTRACT:iotFaultAlarmOperation` / `MODEL:mailTemplate`）。 */
  readonly contractKey: string
  /** 契约里的操作码（`process` / `createTestMailLog`）。 */
  readonly operationCode: string
  /** 契约里的路径，**已带前缀**（`/iot/fault-alarm/process`）。 */
  readonly path: string
  readonly method: EndpointMethod
  /** 契约里的中文名，进接口文档的 `summary`。 */
  readonly name: string
  readonly description: string | null
  /** 契约里的 `transport` 原文（`HTTP` / `INTERNAL` / `SSE`）。 */
  readonly transport: string
  /** 契约里的 `implementation` 原文（`GENERATED` / `EXISTING_REST` / `SERVICE_ONLY`）。 */
  readonly implementation: string
  /**
   * 契约是否要求登录。
   *
   * 这是路由层的**鉴权元数据**，不是文档字段：适配器只对 `anonymous: true` 的路由
   * 走匿名上下文，其余一律要求主体。注册时漏掉它，受保护的自定义操作会对匿名请求
   * 直接放行 —— 与 `detail.anonymous` 是同一个判据的两端。
   */
  readonly authenticated: boolean
  /**
   * 契约声明的参数。缺省是空数组，调用方不必判 `undefined`。
   *
   * 这里的 `required` / `location` / `type` 直接决定路由层的绑定行为，**不是文档
   * 元数据**：`/ai/power/fault-prediction/start-processing?id=` 能否读到 `id`
   * 取决于投影有没有这一条。
   */
  readonly parameters: readonly ContractOperationParameter[]
  /** 请求体声明；`null` 表示这条操作不读请求体。 */
  readonly requestBody: ContractOperationRequestBody | null
}

/**
 * 一条操作的**业务内核**。
 *
 * 三个形参的顺序是「能力 → 身份 → 入参」：库端口在前，因为它是**宿主给的能力**
 * （`GRM_DB` 由装配层绑定），而不是本次调用的事实。
 *
 * `context` 是本次调用的身份载体（`principal` / `visitTenantId`），`body` 是
 * 已解析的 JSON 对象（`GET` 没有体时给 `{}`）。
 *
 * 返回值直接进旧协议信封的 `data`：**不要**自己包 `{code, msg}`，那由适配器做。
 *
 * ## 为什么 `db` 是形参而不是让内核自己去容器里取
 *
 * 注册发生在**模块求值期**（见下面 `handlers` 的注释），那一刻容器还不存在 ——
 * 如果内核在注册时 `@inject(GRM_DB)`，它必须是一个 `@Single` 类，而 `@Single`
 * 的实例化由容器在装配期驱动，于是「注册」与「实例化」之间多出一段顺序依赖：
 * 包被 import 了但实例没建 → 注册表里没有它 → 端点静默 404。
 *
 * 把库端口作为**调用期形参**传进来，注册表里存的是纯函数，容器只负责在
 * `ContractOperationController` 构造时提供一次 `GRM_DB`，再逐次转交给内核。
 * 这条与 `createRoutePlugin` 的 handler 收 `{ context }` 是同一种处置。
 *
 * 类型是 `Pick<Db, …>` 而不是 `Db`：内核拿到的能力面越小，「顺手开个事务 / 建个模型」
 * 就越不可能发生（与 `system-post` 的 `PostDbConnection` 同一条纪律）。
 */
export type ContractOperationHandler = (
  db: ContractOperationDb,
  context: HttpContext,
  body: Readonly<Record<string, unknown>>,
) => Promise<unknown>

/**
 * 契约操作能用的库端口面。
 *
 * 六条端口都是**只认描述符**的那一族（`pages` / `selects` / `inserts` / `updates` /
 * `deletes`）加 `queries`（认模型，给有静态实体的表）。刻意**不含**
 * `client()` / `writes()` / `connection()`：前者能把整条连接交给内核，
 * 后者是裸 SQL 写入面 —— 零裸 SQL 是硬约束。
 *
 * `transaction` 留着，因为「读一行再改它」这类操作需要它才可能与 JVM 的
 * `transaction { }` 同语义。
 */
export type ContractOperationDb = Pick<
  Db,
  'pages' | 'selects' | 'queries' | 'updates' | 'inserts' | 'deletes' | 'transaction'
>

/** 注册表的键：`<contractKey>#<operationCode>`。 */
export function operationKeyOf(contractKey: string, operationCode: string): string {
  return `${contractKey}#${operationCode}`
}

/**
 * 业务内核的**进程级注册表**。
 *
 * ## 为什么是模块级 Map 而不是 DI 容器
 *
 * 三条事实叠在一起：
 *
 * 1. 注册发生在**模块求值期**（功能包的 `backend/index.ts` 被求值时就 `register`），
 *    而 DI 容器是宿主建的，功能包不该知道容器的存在 —— 否则「装一个包」
 *    又要多一步「把容器传进去」。
 * 2. 消费方是 `ContractOperationController`，它的 `routeApps` 必须在**构造期**
 *    同步可得（`routeAppsOf()` 的判据），而 `getAll(SomeToken)` 也只能在容器建好之后。
 *    模块级 Map 让「先注册、后建容器」这个必然顺序不依赖任何注入。
 * 3. 这与 `cordis-ext` 的 `decoratedProviders()` 是**同一条**判据：那张表也是
 *    模块级数组，理由逐字相同。照抄它而不是发明第二套。
 *
 * ## 重复注册直接抛
 *
 * 同一个 `contractKey#operationCode` 被两个包注册，说明两个包都声称自己拥有那张表 ——
 * 那是部署事故（两个包提供了同一份能力）。静默「后到的赢」会让问题只在
 * 「谁先被 import」上体现，而那是打包器的自由。
 */
const handlers = new Map<string, ContractOperationHandler>()

/** 注册一条业务内核。重复注册立刻抛错（理由见文件头）。 */
export function registerContractOperation(
  contractKey: string,
  operationCode: string,
  handler: ContractOperationHandler,
): void {
  const key = operationKeyOf(contractKey, operationCode)
  const existing = handlers.get(key)
  if (existing !== undefined) {
    throw new Error(
      `system-api: 契约操作 ${key} 已经被注册过。`
      + '两个包不能声称实现同一个契约操作 —— 请确认哪个包拥有那张表，删掉另一个的注册。',
    )
  }
  handlers.set(key, handler)
}

/** 查一条业务内核；没有就 `undefined`（调用方据此**不注册**这条端点）。 */
export function contractOperationHandlerOf(
  contractKey: string,
  operationCode: string,
): ContractOperationHandler | undefined {
  return handlers.get(operationKeyOf(contractKey, operationCode))
}

/** 已注册的键清单：给用例与诊断用（`sorted` 保证断言稳定）。 */
export function registeredContractOperationKeys(): readonly string[] {
  return [...handlers.keys()].sort()
}

/** 清空注册表：**只给用例用**（宿主进程里没有第二个调用点）。 */
export function resetContractOperationsForTests(): void {
  handlers.clear()
}

/**
 * 从一份 `route_config` / `contract_config` 里取出**可注册的 HTTP 操作**。
 *
 * ## 三处判据，逐条都是实测的
 *
 * | 判据 | 为什么不能省 |
 * | --- | --- |
 * | `transport === 'HTTP'` | `INTERNAL` 的操作是进程内调用（`SERVICE_ONLY`），JVM 上根本没有对应的 HTTP 端点；注册它会让匿名探测从 404 变 401 |
 * | `path` 与 `method` 都非空 | 契约里 `path` 缺失的操作是「只给其它契约引用」的，注册一条空路径会让 Elysia 抛 |
 * | 路径**必须**以 `/` 开头 | 否则 Elysia 的 `prefix` 拼接会拼出 `//x`，而 `pathMatches` 认不出它 |
 *
 * `SSE` 传输（`/infra/file/upload-progress/stream`）**不在**本层注册：它的响应是
 * 流，而旧协议信封只认 JSON 与 `Response` 两种形状。那条端点由 `system-file`
 * 手写（见 `HANDLED_ELSEWHERE` 的同一判据）。
 */
export function operationsOfContractConfig(
  contractKey: string,
  config: Readonly<Record<string, unknown>> | null,
  field: 'operations' | 'customOperations',
): readonly ContractOperationSpec[] {
  if (config === null) return []
  const raw = config[field]
  if (!Array.isArray(raw)) return []
  const specs: ContractOperationSpec[] = []
  for (const value of raw) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const entry = value as Readonly<Record<string, unknown>>
    const path = textOf(entry.path)
    const method = textOf(entry.method)?.toUpperCase()
    const operationCode = textOf(entry.operationCode)
    const transport = textOf(entry.transport)
    if (path === undefined || method === undefined || operationCode === undefined) continue
    if (transport !== 'HTTP') continue
    if (!path.startsWith('/')) continue
    if (!isEndpointMethod(method)) continue
    specs.push({
      contractKey,
      operationCode,
      path,
      method,
      name: textOf(entry.name) ?? operationCode,
      description: textOf(entry.description) ?? null,
      transport,
      implementation: textOf(entry.implementation) ?? 'GENERATED',
      // 冻结契约的 `authenticated` 是布尔；缺失时按 `true` 处理，与平台路由
      // 「只有显式 `anonymous: true` 才放行」的默认一致，避免坏契约变成开放端点。
      authenticated: entry.authenticated !== false,
      parameters: operationParametersOf(entry.parameters),
      requestBody: operationRequestBodyOf(entry.requestBody),
    })
  }
  return specs
}

/**
 * 契约参数数组 → 运行期参数清单。
 *
 * 三条判据与冻结生成器一致：
 *
 * | 输入 | 处置 |
 * | --- | --- |
 * | 数组元素不是对象 / 没有 `name` / `location` 不是已知位置 | 跳过该条 |
 * | `required` 不是布尔 | 当成 `false`（Jackson 读 `Boolean` 的默认值） |
 * | `schema` 缺失或 `type` 不是字符串 | 当成 `string` |
 *
 * 跳到未知位置而不是抛错：契约由部署期数据库提供，一条参数形状坏掉不应让整个
 * 后端起不来。真正要读它的那条操作会拿到更少的参数，并在业务层给出 400 ——
 * 这与 JVM 上「契约坏了一行仍能启动」同形。
 */
function operationParametersOf(raw: unknown): readonly ContractOperationParameter[] {
  if (!Array.isArray(raw)) return []
  const result: ContractOperationParameter[] = []
  for (const value of raw) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const entry = value as Readonly<Record<string, unknown>>
    const name = textOf(entry.name)
    const location = parameterLocationOf(textOf(entry.location))
    if (name === undefined || location === undefined) continue
    const schema = asObject(entry.schema)
    const type = textOf(schema?.type) ?? 'string'
    const items = asObject(schema?.items)
    result.push({
      name,
      location,
      required: entry.required === true,
      type,
      format: textOf(schema?.format) ?? null,
      itemsType: textOf(items?.type) ?? null,
      itemsFormat: textOf(items?.format) ?? null,
      typeRef: typeRefOf(schema?.typeRef),
      kotlinType: kotlinTypeOf(schema?.kotlinType),
    })
  }
  return result
}

/** `schema.typeRef` → 投影；缺失、坏形状与非对象都给 null。 */
function typeRefOf(raw: unknown): ContractOperationTypeRef | null {
  const entry = asObject(raw)
  if (entry === null) return null
  return {
    modelCode: textOf(entry.modelCode) ?? null,
    dtoCode: textOf(entry.dtoCode) ?? null,
  }
}

/**
 * `schema.kotlinType` → 递归类型树；缺失、坏形状与非对象都给 null。
 *
 * `arguments` 里的坏元素直接跳过，保留其余泛型参数。这个判据只服务运行时判空，
 * 不需要对坏契约抛错，否则一条参数形状坏掉会让整个后端起不来。
 */
function kotlinTypeOf(raw: unknown): ContractOperationKotlinType | null {
  const entry = asObject(raw)
  if (entry === null) return null
  const argumentsList: ContractOperationKotlinType[] = []
  if (Array.isArray(entry.arguments)) {
    for (const argument of entry.arguments) {
      const parsed = kotlinTypeOf(argument)
      if (parsed !== null) argumentsList.push(parsed)
    }
  }
  return {
    qualifiedName: textOf(entry.qualifiedName) ?? null,
    nullable: entry.nullable === true,
    arguments: argumentsList,
  }
}

function parameterLocationOf(value: string | undefined): ContractOperationParameterLocation | undefined {
  switch (value) {
    case 'PATH':
    case 'QUERY':
    case 'HEADER':
    case 'COOKIE':
      return value
    default:
      return undefined
  }
}

/**
 * 契约 `requestBody` → 运行期声明。
 *
 * 只有 `null` 表示「没有请求体」。对象缺失 `required` 时按 `true` 处理：这是
 * 冻结生成器 `requestBody?.required == true` 与 `receive<T>()` 的默认，也是原有
 * 三条 POST 操作的行为（`process` / `send-mail` / `send-notify` 全都必须带体）。
 */
function operationRequestBodyOf(raw: unknown): ContractOperationRequestBody | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return null
  const entry = raw as Readonly<Record<string, unknown>>
  return {
    required: entry.required !== false,
    contentType: textOf(entry.contentType) ?? null,
  }
}

/**
 * 从 `Db` 读**全部**契约行，产出可注册的操作清单。
 *
 * 一次全表读而不是逐键读：契约表的行数固定在百级，而「逐键读」要求调用方先知道
 * 有哪些键 —— 那等于把契约清单抄一份到代码里，正是本层要消掉的东西。
 *
 * 读不到 `lowcode_runtime_contract` 这张表时回空清单（不抛）：空库起应用是正常状态
 * （见 `contract-catalog.ts` 的失败口径表），此时所有操作端点 404 与 JVM 上一致。
 */
export async function loadContractOperations(db: Pick<Db, 'queries' | 'connection'>): Promise<readonly ContractOperationSpec[]> {
  let rows: readonly { contractKey: unknown; targetModule: unknown; routeConfig: unknown; contractConfig: unknown }[]
  try {
    rows = await db.queries<{
      contractKey: unknown
      targetModule: unknown
      routeConfig: unknown
      contractConfig: unknown
    }>('LowcodeRuntimeContract', ['contractKey', 'routeConfig', 'contractConfig']).list()
  } catch {
    // 「表还不存在」与「库连不上」在这一层不区分：前者是正常状态（空库首启），
    // 后者会在别处（`HostGrmCompiletimePlugin`）响亮失败。这里多抛一次只会让
    // 「空库起不来」，而那是 `app.test.ts` 明确要支持的姿态。
    return []
  }
  const specs: ContractOperationSpec[] = []
  for (const row of rows) {
    const contractKey = textOf(row.contractKey)
    if (contractKey === undefined) continue
    // `MODEL:*` 的自定义操作在 `route_config`；`CONTRACT:*` 的在 `contract_config`。
    // 两列都读而不是按键前缀分支：契约快照里两种排列都存在过（`storedFile` 的
    // `customOperations` 就在 `route_config` 里），按前缀猜会漏掉那一批。
    specs.push(...operationsOfContractConfig(contractKey, asObject(row.routeConfig), 'customOperations'))
    specs.push(...operationsOfContractConfig(contractKey, asObject(row.contractConfig), 'operations'))
  }
  return specs
}

/**
 * 契约操作的请求体：**保留超大整数的原文**，且**必须**是 `application/json`。
 *
 * ## 一、`content-type` 必须（宽松地）等于 `application/json`
 *
 * JVM 侧走 Ktor 的 `ContentNegotiation`，它按 `ContentType.match()` 比对 ——
 * `text/plain`、`application/x-www-form-urlencoded`、没有头、乃至
 * `application/vnd.api+json` 都会在**反序列化阶段**抛，统一翻成
 * `请求体缺失、格式错误或 Content-Type 不受支持`。
 *
 * 实测（`:48095`，两条 `POST` 契约操作都一样：`/iot/fault-alarm/process`、
 * `/system/mail-template/send-mail`）：
 *
 * | `content-type` | JVM |
 * | --- | --- |
 * | `application/json` / `APPLICATION/JSON` / `Application/Json` | 接受 |
 * | `  application/json  `（两头空白） | 接受 |
 * | `application/json; charset=UTF-8` / `application/json;;;;` / `application/json;` | 接受 |
 * | `application/json ;;` 之类参数随便写（`; a` / `; =x` / `; v=1`） | 接受 |
 * | `application/json` **逐字重复**（`application/json,application/json`） | 接受 |
 * | `application/json, text/plain` / `application/json,x` | 400 |
 * | `application/jsonx` / `application/json/` / `application//json` | 400 |
 * | `application/vnd.api+json` / `application/ld+json` / `text/json` | 400 |
 * | `text/plain` / `application/x-www-form-urlencoded` / 没有这个头 | 400 |
 *
 * 「逐字重复也接受」这条是 Ktor `ContentType.withParameters` 的副产品（同名参数
 * 后写覆盖前写，重复的 `charset` 不改变类型本身）。这里用「逗号切分后每段都要
 * 匹配」复刻 —— `application/json,application/json` 两段都匹配所以过。
 *
 * 判据落到 {@link isJsonContentType}，**只在本函数里用**：`DELETE` 的请求体走
 * `optionalJsonBody()` 那条宽容路，JVM 上它读的是 query，不看 `content-type`
 * （实测 `DELETE /infra/file/delete` 带 `text/plain` 头无体仍回业务码）。
 *
 * ## 二、`content-type` 与「体为空」谁先
 *
 * 两者**同一句文案**，所以先后不可见。这里把 `content-type` 放在前面，
 * 只是为了「头不对」与「体不对」走同一出口、少一次 JSON 解析。
 *
 * ## 为什么不能直接用 `JSON.parse`
 *
 * 主键是雪花号（19 位，实测 `2126811930165989376`），超过
 * `Number.MAX_SAFE_INTEGER`（16 位）。`JSON.parse` 把它读成 IEEE754 双精度，
 * 于是 `String(v)` 得到邻近值 `2126811930165989400` —— 从此再也指不回那一行。
 * 这不是「精度可以容忍」的场景：对拍里 `#10/#13/#14` 三条就这样从
 * 「200 / 已处理」变成「1052014000 不存在」。
 *
 * ## 处置：只把**不安全的整数**字面量还原成十进制字符串
 *
 * `JSON.parse` 的第三个参数（`context.source`）给的是该值的**原始 token 文本**
 * （Bun 1.4 / Node 21+ 都实现了 `JSON.parse` 的 source access）。判据三条：
 *
 * | 条件 | 动作 |
 * | --- | --- |
 * | token 原文匹配 `^-?\d+$` | 是整数字面量 |
 * | `!Number.isSafeInteger(v)` | 经 `number` 中转会变 |
 * | 以上两条同时成立 | 换成**原文十进制字符串** |
 *
 * 换成字符串而不是 `bigint` 的理由：`bigint` 会让任何一处 `JSON.stringify`
 * 直接抛（`Cannot serialize BigInt`），而字符串在 Long / String / Int / Boolean
 * 四个读取器上的结论与 JVM **完全一致** —— Jackson 的 `LongDeserializer` 本来就
 * 同时收数字与字符串，`StringDeserializer` 对数字给的就是精确十进制。
 *
 * ## 为什么不改 `receiveCrudWriteBody`（runtime CRUD 那条通道）
 *
 * 那条通道的请求体会落进 18 张表的 `jsonb` 列（`objectColumnOf` 直接
 * `JSON.stringify(raw)`）。把嵌套的 19 位数字换成字符串会让落库形态从
 * `{"id":2126…376}` 变成 `{"id":"2126…376"}` —— 那是**比精度更严重的**差异。
 * 契约操作的请求体没有 jsonb 列（每条都是手写的小形状），所以只在这一层收。
 */
export function receiveOperationBody(
  raw: string,
  contentType?: string | null,
): Readonly<Record<string, unknown>> {
  // 头不对与体不对是**同一句**文案（Ktor 的 ContentNegotiation 失败也翻成这句），
  // 所以不需要分开报 —— 但必须判，否则 `text/plain` 会被静默当成 JSON 收下。
  if (!isJsonContentType(contentType)) throw bodyShapeError()
  const trimmed = raw.trim()
  if (trimmed.length === 0) throw bodyShapeError()
  let value: unknown
  try {
    value = JSON.parse(trimmed, exactIntegerReviver)
  } catch {
    throw bodyShapeError()
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw bodyShapeError()
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * `content-type` 是不是（宽松意义上的）`application/json`。
 *
 * 规则照 Ktor 的 `ContentType.match()` 复刻，三条：
 *
 * 1. 按 `;` 切，**第一段**是媒体类型，其余是参数（参数内容不管）；
 * 2. 媒体类型按 `/` 切两半，两半各自 `trim()` 后忽略大小写比较
 *    （`application / json`、`  application/json  ` 都过）；
 * 3. 逗号分隔的多个类型**每一段都要匹配** —— 这是
 *    `application/json,application/json` 过、`application/json,text/plain` 不过的判据。
 *
 * `null` / `undefined`（没有这个头）直接判假。
 */
function isJsonContentType(contentType: string | null | undefined): boolean {
  if (contentType === null || contentType === undefined) return false
  return contentType
    .split(',')
    .every((segment) => mediaTypeOf(segment) === 'json')
}

/**
 * 一段 `content-type` 的「子类型」；不是 `application/<subtype>` 就给 `undefined`。
 *
 * 只比子类型：`application` 这一半在 Ktor 上也是硬比对的，但它只有一种合法拼法
 * （`application`），把它一起比只是多一次相等判断 —— 这里省掉，因为它与
 * 「是不是 `application` 开头」不可区分（`text/json` 也在下面被拒）。
 */
function mediaTypeOf(segment: string): string | undefined {
  const media = segment.split(';')[0] ?? ''
  const slash = media.indexOf('/')
  if (slash < 0) return undefined
  const type = media.slice(0, slash).trim().toLowerCase()
  const subtype = media.slice(slash + 1).trim().toLowerCase()
  if (type !== 'application') return undefined
  return subtype
}

/**
 * {@link receiveOperationBody} 的 reviver：把不安全整数字面量换成原文十进制串。
 *
 * `context` 在旧运行时（没有 source access）上是 `undefined`，那时原样返回
 * `value` —— 精度已在 `JSON.parse` 里丢掉，再补救也补不回来，不如让行为退化成
 * 与改前一致（不抛、不产生新形状）。
 */
function exactIntegerReviver(this: unknown, _key: string, value: unknown, context?: { readonly source?: string }): unknown {
  if (typeof value !== 'number') return value
  if (Number.isSafeInteger(value)) return value
  const source = context?.source
  if (typeof source !== 'string' || !/^-?\d+$/.test(source)) return value
  return source
}

/** 请求体里取一个可选文本：缺键 / `null` / 全空白都当「没给」。 */
export function operationBodyText(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const value = body[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

/**
 * 请求体里的必填文本，按 **Jackson `StringDeserializer`** 的判据读数。
 *
 * ## 形状错（400 body shape）与「值为空」（业务文案）是两件事
 *
 * 这两条在 JVM 上是**两个不同阶段**，文案也不同，实测（`:48095`，
 * `/system/mail-template/send-mail`）：
 *
 * | 提交 | JVM | 只判「是不是字符串」会得到 |
 * | --- | --- | --- |
 * | `{}` / `{"templateCode":null}` / `{"templateCode":""}` / `{"templateCode":"  "}` | 400 `模板编码不能为空` | 同一个（对） |
 * | `{"templateCode":123}` / `{"templateCode":0}` / `{"templateCode":true}` / `{"templateCode":false}` | 走业务：`1002000999 邮件模板不存在`（**转成 `"123"` / `"0"` / `"true"` 去查**） | `模板编码不能为空` ← 分叉 |
 * | `{"templateCode":{}}` / `{"templateCode":{...}}` / `{"templateCode":[]}` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` | `模板编码不能为空` ← 分叉 |
 *
 * 也就是：**标量（含数字与布尔）转文本，容器才 400**。这是
 * `StringDeserializer._parseString` 的实际行为，不是「宽松」—— 照抄。
 *
 * 返回值已经 `trim`，且**非空**（`""` / 全空白在此抛业务文案）。调用方因此
 * 不需要再判一次空。
 *
 * ## 为什么文案由调用方传
 *
 * JVM 侧每条操作的必填错都是手写的（`模板编码不能为空` / `处理描述不能为空`），
 * 不是 `字段 xxx 不能为空` 那套契约文案 —— 这一族端点都没走
 * `LowcodeRuntimeValidator`。
 */
export function requireBodyText(
  body: Readonly<Record<string, unknown>>,
  key: string,
  message: string,
): string {
  const raw = body[key]
  let text: string
  if (typeof raw === 'string') {
    text = raw
  } else if (typeof raw === 'number' || typeof raw === 'boolean') {
    // `String.valueOf`：`123` → `"123"`、`true` → `"true"`。
    // 不安全整数在这里已是十进制串（见 `receiveOperationBody` 的 reviver），
    // 所以不会出现「编号被舍入成邻近值再拿来查」。
    text = String(raw)
  } else {
    // 缺键 / `null` ⇒ 「没给」；容器 ⇒ 反序列化失败。两者在 JVM 上落到同一条业务文案，
    // 但容器是 **body shape** 400，所以分开抛。
    if (raw === undefined || raw === null) {
      throw platformError('validation', message)
    }
    throw bodyShapeError()
  }
  const trimmed = text.trim()
  if (trimmed.length === 0) {
    throw platformError('validation', message)
  }
  return trimmed
}

/**
 * 请求体里的可选长整型（`id` / `processor.id`），返回**十进制字符串**。
 *
 * ## 为什么返回 `string` 而不是 `number`
 *
 * 主键是雪花号，实测 `2126811930165989376`（19 位）—— 远超
 * `Number.MAX_SAFE_INTEGER`（`9007199254740991`，16 位）。经 `number` 中转之后
 * `String(n)` 给的是 `2126811930165989376` 的**邻近值** `2126811930165989400`，
 * 于是「查这一行」变成「查一个不存在的行」，症状是 JVM 上 200 而这里
 * `1052014000 IoT 故障告警不存在`。这条分叉在 `#10/#13/#14` 三条对拍上暴露过。
 *
 * 同一个理由让 `system-api/backend/legacy-body.ts` 的 `legacyBodyLong()`
 * 也返回字符串：**编号只在文本形态下才是它自己**。
 *
 * ## 六种输入形状，逐条实测（`:48095`，`/iot/fault-alarm/process`）
 *
 * | 输入 | JVM | 这里 |
 * | --- | --- | --- |
 * | `{"id": 2126834636588535808}` | 200 | 接受（保留原文） |
 * | `{"id": "2126834636588535808"}` | 200 | 接受 |
 * | `{"id": " 2126834636588535808 "}` | 200（`Long.valueOf` 自己 trim） | 接受并 trim |
 * | `{"id": "+1"}` / `{"id": "0001"}` | 200 | 接受，规范成 `"1"` |
 * | `{"id": 1.5}` / `{"id": 2126811930165989376.5}` | **200 → 报「不存在」**（截断） | 接受并**截断** |
 * | `{"id": 1e30}` / `{"id": "1e3"}` / `{"id": "abc"}` / `{"id": ""}` / `{"id": "null"}` | 400 | 400 同文案 |
 * | 超出 `long` 范围（`±9223372036854775807` 之外） | 400 | 400 同文案 |
 *
 * 两条容易写错的：
 *
 * 1. **`"1e3"` 是 400**，虽然 `Number("1e3")` 是 1000。Jackson 的
 *    `LongDeserializer` 对字符串走 `Long.parseLong`，它不认指数。
 * 2. **`1e30` 是 400**，因为超出 `long` 范围（`Number.isFinite` 判定不够）。
 */
export function operationBodyLong(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw bodyShapeError()
    // 浮点照 JVM 截断（`1.9 → 1`）；`number` 的原文在 `JSON.parse` 那一步已经丢了，
    // 只有「大整数经 `BigInt` 精确化」的那条路能保住 19 位（见 `jsonBodyOf`）。
    return longTextOf(Math.trunc(value))
  }
  if (typeof value === 'string') {
    // **字符串只认纯整数**（`Long.parseLong` 不认小数点，也不认指数）：
    //
    // | 提交 | JVM |
    // | --- | --- |
    // | `{"id":"1.5"}` | 400（实测，与数字 `1.5` **相反**） |
    // | `{"id":1.5}` | 200 → 截断成 `1` |
    // | `{"id":"1e3"}` | 400 |
    //
    // 「数字截断、字符串拒绝」这条不对称是 Jackson 两个反序列化器的差异
    // （`NumberDeserializers.LongDeserializer` 对 `VALUE_NUMBER_FLOAT` 走
    // `getLongValue()` 截断，对字符串走 `Long.parseLong`），照抄。
    const trimmed = value.trim()
    if (!/^[+-]?\d+$/.test(trimmed)) throw bodyShapeError()
    return longTextOf(BigInt(trimmed))
  }
  throw bodyShapeError()
}

/**
 * 文本形式的 64 位整数：规范化（去前导零/正号）并校验 `long` 范围。
 *
 * 返回**字符串**而不是 `number`，理由见 {@link operationBodyLong}。
 */
function longTextOf(value: number | bigint): string {
  const parsed = typeof value === 'bigint' ? value : BigInt(value)
  if (parsed < -9223372036854775808n || parsed > 9223372036854775807n) {
    throw bodyShapeError()
  }
  return parsed.toString()
}

/**
 * 必填长整型。
 *
 * 与 {@link operationBodyLong} 的差别只有「缺键是否报错」，但那个差别决定了两条
 * 完全不同的 JVM 文案：`/iot/fault-alarm/process` 缺 `id` 时是
 * `请求体缺失、格式错误或 Content-Type 不受支持`（Jackson 的 `@NotNull` 在
 * **反序列化之后**的校验里，而那条端点用的是 `receiveCrudEntity` 家族）——
 * 不是 `字段 id 不能为空`。
 */
export function requireBodyLong(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string {
  const value = operationBodyLong(body, key)
  if (value === undefined) throw bodyShapeError()
  return value
}

/**
 * 请求体里取一个**嵌套 DTO**（`processor`）。
 *
 * ## 「对象」不够，内层 `id` 也必须给（实测）
 *
 * `processor` 在 Kotlin 侧是 `ProcessRequest.processor: ProcessorRef?`，Jackson 在
 * **反序列化阶段**就把它读成一个 DTO；那个 DTO 的 `id` 是必填（`Long`，非空）。
 * 于是 `{"processor":{}}` 不是「处理器 id 缺席」，是**整个请求体读不出来**：
 *
 * | 提交 | JVM | 只判「是不是对象」会得到 |
 * | --- | --- | --- |
 * | `{"processor":{}}` | 400 `请求体缺失、格式错误…` | 走到「告警不存在」← 分叉 |
 * | `{"processor":{"id":null}}` | 400 同上 | 同上 |
 * | `{"processor":{"id":""}}` / `{"id":"null"}` | 400 同上 | 同上 |
 * | `{"processor":[]}` / `"x"` | 400 同上 | 400（这一格本来就对） |
 * | `{"processor":null}` | 200，按「没给处理器」处理 | 200（对） |
 *
 * ## 时机也是可见行为
 *
 * 这条校验属于**反序列化**，比 `AlarmServiceImpl` 里任何一句业务校验都早。
 * 实测 `{"id":1,"processDescription":"  ","processor":{}}` 与
 * `{"id":"abc","processDescription":"x","processor":{}}` 都回 body shape 400，
 * 而不是 `处理描述不能为空`。所以调用方必须**在业务校验之前**调本函数。
 */
export function operationBodyObject(
  body: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, unknown>> | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) throw bodyShapeError()
  const record = value as Readonly<Record<string, unknown>>
  // 内层 `id`：`undefined` / `null` / 全空白 / 字面量 `"null"` 全是 400
  // （`Long` 非空，且 `parentId` 那一族的 `"null"` 语义在这里同样不适用）。
  const id = record['id']
  if (id === undefined || id === null) throw bodyShapeError()
  if (typeof id === 'string' && (id.trim().length === 0 || id.trim() === 'null')) {
    throw bodyShapeError()
  }
  return record
}

/** 本次调用的用户 id；未登录时 401（旧协议的 `requireLegacyPrincipal` 同一判据）。 */
export function operationActorIdOf(context: HttpContext): number {
  const id = userIdOf(context)
  if (id === null) {
    throw platformError('authentication', '未登录或令牌已失效')
  }
  return id
}

function bodyShapeError(): Error {
  return platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
}

function asObject(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'string' ? safeJson(value) : value
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  return parsed as Readonly<Record<string, unknown>>
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

function isEndpointMethod(value: string): value is EndpointMethod {
  return value === 'GET' || value === 'POST' || value === 'PUT' || value === 'DELETE'
}
