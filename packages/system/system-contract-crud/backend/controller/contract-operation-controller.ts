/**
 * 契约驱动的**自定义操作**路由：端点表来自 `lowcode_runtime_contract` 的两处操作声明，
 * 每条端点的业务内核由**拥有那张表的包**在自己的 `./controllers` 里注册。
 *
 * ## 与 `ContractCrudController` 的分工
 *
 * | | `ContractCrudController` | 本 Controller |
 * | --- | --- | --- |
 * | 端点从哪来 | `MODEL:*` 的 `route_config.enabledOperations`（九条标准 CRUD） | `MODEL:*` 的 `customOperations` + `CONTRACT:*` 的 `operations` |
 * | 基址 | 18 张表各**一个**基址（`/iot/protocol` …） | 每条操作**自己**的绝对路径（`/iot/fault-alarm/process`） |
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
 * 本 Controller 注册的路径与 18 个 CRUD 基址、与手写包（`system-file` 的八条
 * 上传下载、`system-foundation` 的配置读取）都可能重叠。判据是**端点**粒度的
 * （`METHOD path`），撞了在装配期直接抛 —— 这一点靠「内核只为没有手写实现的操作
 * 注册」来避免撞车：`/infra/file/*` 十一条与 `/system/mail-template/simple-list`
 * 都已经有手写实现，它们**没有**注册内核，于是不会被本 Controller 注册。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  contractOperationHandlerOf,
  receiveOperationBody,
  requireLegacyPrincipal,
  type ContractOperationDb,
  type ContractOperationSpec,
} from '@zjarlin/system-api/backend'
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

  override readonly routeApps: readonly RouteApp<HttpContext>[]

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
  const detail = { summary: spec.name, tags: [tagOf(base)] }
  // 鉴权在每一条 handler 的第一行（理由与 `ContractCrudController` 逐字相同）：
  // 功能包的用例直接调 `app.handle()`，不经过适配器，那时没人保证「一定先过了鉴权」。
  const dispatch = async (context: HttpContext, body: Readonly<Record<string, unknown>>) => {
    requireLegacyPrincipal(context)
    const handler = contractOperationHandlerOf(spec.contractKey, spec.operationCode)
    if (handler === undefined) {
      // 装配期已经过滤掉了「没有内核」的操作，走到这里说明注册表在运行期被清过一次
      // （只可能发生在用例里）。回 404 与「端点不存在」同形，不是 500。
      throw new Error(`system-contract-crud: 契约操作 ${spec.contractKey}#${spec.operationCode} 没有内核`)
    }
    // 收窄成 `ContractOperationDb`：内核能拿到的能力面越小，「顺手写裸 SQL」就越不可能。
    return handler(db as ContractOperationDb, context, body)
  }
  switch (spec.method) {
    case 'GET':
      // `GET` 没有请求体：给 `{}` 而不是 `undefined`，让内核签名只有一种形状。
      return app.get(relative, ({ context }) => dispatch(context, {}), { detail })
    case 'POST':
      return app.post(
        relative,
        ({ context, rawBody, request }) => dispatch(context, receiveOperationBody(rawBody, request.headers.get('content-type'))),
        { detail },
      )
    case 'PUT':
      return app.put(
        relative,
        ({ context, rawBody, request }) => dispatch(context, receiveOperationBody(rawBody, request.headers.get('content-type'))),
        { detail },
      )
    case 'DELETE':
      // `DELETE` 的请求体是**可选**的（`DELETE /infra/file/delete?id=` 就没有体）。
      // 用宽容的读法而不是 `receiveOperationBody`：后者对空体回 400、也会判
      // `content-type`，那会让一条 JVM 上能过的 DELETE 变成 400 —— JVM 的
      // `DELETE` 读的是 query，不看这两个。判据：空体 = `{}`，非空就必须是 JSON 对象。
      return app.delete(relative, ({ context, rawBody }) => dispatch(context, optionalJsonBody(rawBody)), { detail })
  }
}

/**
 * `DELETE` 的请求体：空 → `{}`，非空就必须是 JSON 对象。
 *
 * 与 `receiveOperationBody` 的差别只有「空体」这一条，而它是有实测依据的：
 * JVM 的 `DELETE` 操作读的是 `call.parameters`（query），请求体通常是空的。
 * 把空体判成 400 会让 `/infra/file/delete?id=` 那条从 200 变 400。
 */
function optionalJsonBody(raw: string): Readonly<Record<string, unknown>> {
  return raw.trim().length === 0 ? {} : receiveOperationBody(raw)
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
