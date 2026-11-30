/**
 * 契约驱动的**通用 CRUD 路由**：一个 Controller 挂 18 个基址。
 *
 * ## 为什么是一个类而不是十八个
 *
 * 每个基址的端点表都由**契约**决定（`endpointsOf(spec)`），而规格来自
 * `CONTRACT_CATALOG` 那份快照。十八个薄壳类每个只会写一行
 * `this.routeApps.push(defineRouteApp(spec.path, …))`，除了让 `routeKey` 说得通
 * 之外没有任何逻辑 —— 而每加一个受管模型就要加一个类、改一次 `CONTROLLERS`。
 * `ApiController.routeApps` 的注释里记着同一条判断（`system-message` 的四条基址、
 * `iot-assembly` 的四条基址都吃过那个形态）。
 *
 * ## 端点表由契约给，不由人写
 *
 * ```ts
 * for (const spec of catalog.values())      // 18 个受管模型
 *   for (const endpoint of endpointsOf(spec))  // 契约 enabledOperations 裁剪后的那些
 *     app[method](`${spec.path}${suffix}`, handler)
 * ```
 *
 * 这条循环替代了 Kotlin 的 18 个 `CrudController<X>.installEndpoints()`。它成立的
 * 前提是「端点表只取决于契约」：`/iot/protocol` 的契约里没有 `DELETE_LIST`，
 * 于是 `DELETE /iot/protocol/delete-list` 恒 404（JVM 实测），而
 * `/iot/alert-config/delete-list` 是 200。**不要**在这里补一层「有 DELETE 就顺带
 * 注册 DELETE_LIST」的推演 —— 那会让匿名矩阵多出四条 JVM 上不存在的端点。
 *
 * ## 五类 handler，各自只有一处差异
 *
 * | 端点 | 入参 | 服务 |
 * | --- | --- | --- |
 * | `page` | `pageNo`（默认 1）/ `pageSize`（默认 10）+ 契约 `queryFields` | `ContractReadService.page` |
 * | `get` | `?id=`（`legacyIdentifier`） | `findOne` |
 * | 六个 `SIMPLE_LIST` 别名 | 同上那组条件 | `simpleList` |
 * | `POST list-by-condition` | 请求体**原文**（`receiveTextBody`） | `listByCondition` |
 * | `create` / `upsert` / `update` | 请求体（`receiveCrudWriteBody`） | `ContractWriteService` |
 * | `delete` / `delete-list` | `?id=` / `?ids=` | `remove` / `removeList` |
 *
 * 三条读端点**先**解析分页参数再解析条件：JVM 的 `CrudController.page` 就是那个顺序，
 * 而 `?pageSize=2147483648&sort=abc` 在它上面报的是 `请求参数 pageSize 格式错误`
 * （实测）—— 顺序错了文案就换了。
 *
 * ## 鉴权在每一条 handler 的第一行
 *
 * `requireLegacyPrincipal(context)` 必须逐条调，不能指望适配器：功能包的用例直接调
 * `app.handle()`（不经过 `LegacyHttpApplication`），那时没有上游保证「一定先过了鉴权」。
 * 顺序也有讲究 —— 无令牌打 `POST /create` 带坏 JSON 在 JVM 上是 **401**，
 * 所以鉴权必须**先于**读请求体（否则文案泄露「这个端点存在」）。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  crudDetailOf,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  receiveCrudWriteBody,
  requireLegacyPrincipal,
  withExcelValidation,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { ContractCrudSpec, ContractEndpointOperation } from '../model/contract-spec.ts'
import { endpointsOf } from '../model/contract-spec.ts'
import { conditionsOf, type Conditions } from '../model/contract-conditions.ts'
import { ContractCatalogHolder } from '../contract-snapshot.ts'
import { ContractExcelService } from '../service/contract-excel.ts'
import { ContractReadService } from '../service/contract-read.ts'
import { ContractWriteService } from '../service/contract-write.ts'

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`（那两个 `?:` 就在源码里）。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * 十八个基址的通用 CRUD。
 *
 * `routeKey` 只作诊断标识（真正的基址在 `routeApps` 里，一个 spec 一条）：
 * 它的值是 `CONTRACT_CRUD`，不会与任何真实路径前缀冲突。
 */
@Single(ApiController)
export class ContractCrudController extends ApiController {
  /**
   * 诊断用的基址标识。
   *
   * 刻意不是某个真实路径（`/iot` 之类）：适配器按**最长前缀**匹配，
   * 一个宽前缀会把相邻模块的请求吸进来，而那些请求应当 404。
   */
  readonly routeKey = CONTRACT_CRUD_ROUTE_KEY

  /** 本 Controller 不贡献单条路由（十八个基址在 {@link routeApps} 里）。 */
  override readonly routeApp: RouteApp<HttpContext> | undefined = undefined

  /** 十八个基址的路由模块，顺序 = 契约清单顺序。 */
  override readonly routeApps: readonly RouteApp<HttpContext>[]

  constructor(
    @inject(ContractCatalogHolder) private readonly snapshot: ContractCatalogHolder,
    @inject(ContractReadService) private readonly read: ContractReadService,
    @inject(ContractWriteService) private readonly write: ContractWriteService,
    @inject(ContractExcelService) private readonly excel: ContractExcelService,
  ) {
    super()
    const apps: RouteApp<HttpContext>[] = []
    for (const spec of this.snapshot.catalog.values()) {
      apps.push(this.routeAppOf(spec))
    }
    this.routeApps = apps
  }

  /**
   * 一个基址的路由树。
   *
   * 循环注册而不是逐个手写：Kotlin 那九条是
   * `CrudController.registerCrudOperations()` 里的同一个 `for`，而这里连
   * 「哪九条」都不该写死 —— `endpointsOf(spec)` 按契约的 `enabledOperations`
   * 裁剪，`HANDLED_ELSEWHERE` 再剔掉手写包已经认领的那几条。
   */
  private routeAppOf(spec: ContractCrudSpec): RouteApp<HttpContext> {
    const meta: LegacyCrudMetadata = { displayName: spec.displayName, tag: tagOf(spec) }
    return defineRouteApp<HttpContext>(spec.path, (app) => {
      let configured = app
      for (const endpoint of endpointsOf(spec)) {
        configured = this.install(configured, spec, meta, endpoint.operation, endpoint.suffix)
      }
      return configured
    })
  }

  /**
   * 一条端点。
   *
   * 分派用 `switch` 而不是「按方法猜」：`SIMPLE_LIST` 与 `LIST_BY_CONDITION`
   * 有同名路径（`/list-by-condition` 的 GET 与 POST），只有操作名能区分它们。
   */
  private install(
    app: AnyElysia,
    spec: ContractCrudSpec,
    meta: LegacyCrudMetadata,
    operation: ContractEndpointOperation,
    suffix: string,
  ): AnyElysia {
    const detail = endpointDetailOf(meta, operation)
    switch (operation) {
      case 'PAGE':
        return app.get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // ⚠️ 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
          // `pageNo` → `pageSize` → `crudQueryConditions`。内联进下面那次调用会让
          // 实参顺序变成「条件在前」，而 JVM 是先解析两个分页参数 ——
          // `?pageSize=abc&sort=abc` 在 JVM 上回 `请求参数 pageSize 格式错误`。
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.page(spec, pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
        }, { detail })
      case 'GET':
        return app.get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.read.findOne(
            spec,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
            visitTenantIdOf(context),
          )
        }, { detail })
      case 'SIMPLE_LIST':
        // 六个别名在 `endpointsOf()` 里是**六条独立端点**（相对路径各不同），
        // 所以路径取 `suffix` 而不是常量：漏了这一点会让六个别名全落到第一条上，
        // 而 `app.routes` 反查会看到五条重复的 `/simple-list`（装配期直接抛冲突）。
        return app.get(suffix, ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.read.simpleList(spec, conditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
        }, { detail })
      case 'LIST_BY_CONDITION':
        return app.post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          // 读侧的 `list-by-condition` 走 `receiveTextBody`（Ktor 的
          // `receiveText()` + `readValue`）：空体与字面量 `null` 是「不带条件」，
          // **不是**错误 —— 与写侧那条严格的 `receiveCrudWriteBody` 相反。
          return this.read.listByCondition(spec, receiveTextBody(rawBody), visitTenantIdOf(context))
        }, { detail })
      case 'CREATE':
        return app.post('/create', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.write.create(context, spec, receiveCrudWriteBody(rawBody))
        }, { detail })
      case 'UPSERT':
        return app.post('/upsert', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.write.upsert(context, spec, receiveCrudWriteBody(rawBody))
        }, { detail })
      case 'UPDATE':
        return app.put('/update', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.write.update(context, spec, receiveCrudWriteBody(rawBody))
        }, { detail })
      case 'DELETE':
        return app.delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.write.remove(
            context,
            spec,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail })
      case 'EXPORT':
        // 导出的条件是**全量透传**（`excelExportConditionsOf`）：与六个别名不同，
        // 它把整个 query 交给读路径，由契约 `queryFields` 自己挑 —— 因为「导出与页面
        // 同一套筛选」是契约承诺，而哪些键算筛选属于契约的职责。
        //
        // `detail.rawResponse = true` 是**必须**的：不写它，适配器会把
        // `{__rawResponse, response}` 这个包装当成业务返回值再套一层信封，
        // 症状是 `content-type: application/json`、正文是 28 KB 的
        // `{"code":0,"data":{...}}` —— 用户下载到的是一份 JSON 而不是 .xls。
        return app.get('/export-excel', async ({ request, context }) => {
          requireLegacyPrincipal(context)
          const file = await withExcelValidation(() => this.excel.export(
            context,
            spec,
            excelExportConditionsOf(searchParamsOf(request)),
          ))
          return excelFileResponse(file)
        }, { detail: { ...detail, rawResponse: true } })
      case 'TEMPLATE':
        return app.get('/get-import-template', async ({ context }) => {
          requireLegacyPrincipal(context)
          return excelFileResponse(await withExcelValidation(() => this.excel.template(context, spec)))
        }, { detail: { ...detail, rawResponse: true } })
      case 'IMPORT':
        // `rawBytes` 而不是 `receiveCrudWriteBody`：导入是 multipart，判据有六步
        // （见 `excelUploadOf` 的表），而 `receiveCrudWriteBody` 只认 JSON。
        //
        // 用 `rawBytes` 而不是 `rawBody`：Excel 是**二进制**，`rawBody` 那条走的是
        // 文本解码（非法字节会被替换成 U+FFFD），症状是「解析失败」而不是「导入成功」。
        return app.post('/import', async ({ request, context, rawBytes }) => {
          requireLegacyPrincipal(context)
          const upload = excelUploadOf(rawBytes, request)
          return await withExcelValidation(() =>
            this.excel.import(context, spec, upload.bytes, upload.updateSupport))
        }, { detail: { ...detail, rawBody: true } })
      case 'DELETE_LIST':
        return app.delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`val ids: List<Long>` 每个取值各转一个
          // `Long`，逗号不是分隔符），只有 `?ids=1&ids=2` 合法。前端的
          // `deleteXxxList()` 正是 `ids.join(',')` —— 补一层逗号切分就等于悄悄
          // 修掉一个前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.removeList(context, spec, legacyIdentifiers(searchParamsOf(request), 'ids'))
        }, { detail })
    }
  }
}

/**
 * 端点 → 接口文档字段。
 *
 * 分两族：九个 CRUD 操作走 `crudDetailOf`，Excel 三条走 `excelDetailOf`
 * （动作词表不同：`导出 / 下载模板 / 导入`）。合成一个函数是因为它们在
 * **动作词表**上就是两套 —— `system-api` 的 `crudDetailOf` 只收 `CrudOperation`，
 * 而 Excel 那三条在 Kotlin 侧从来不属于那个枚举。
 */
function endpointDetailOf(
  meta: LegacyCrudMetadata,
  operation: ContractEndpointOperation,
): ReturnType<typeof crudDetailOf> {
  switch (operation) {
    case 'EXPORT':
    case 'TEMPLATE':
    case 'IMPORT':
      return excelDetailOf(meta, operation)
    default:
      return crudDetailOf(meta, operation)
  }
}

/** 诊断用的基址标识（见 {@link ContractCrudController.routeKey}）。 */
export const CONTRACT_CRUD_ROUTE_KEY = '/contract-crud'

/**
 * 接口库的分栏名。
 *
 * 三条规则，按顺序命中：`/iot/*` 归「物联网」，`/system/mail-*` 归「邮件」，
 * `/infra/*` 归「基础设施」。**不按基址末段**：那会让侧边栏变成 18 个分栏
 * （`protocol` / `protocol-field` / `thing-model`…），而它们本来就是同一个领域。
 */
function tagOf(spec: ContractCrudSpec): string {
  if (spec.path.startsWith('/iot/')) return '物联网'
  if (spec.path.startsWith('/system/mail')) return '邮件'
  if (spec.path.startsWith('/infra/')) return '基础设施'
  return '系统'
}

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function pageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** 供用例与宿主断言「本包接管了哪些基址」。 */
export type { Conditions }
export { userIdOf }
