/**
 * 四组旧协议路由：`/system/operate-log`、`/system/login-log`、
 * `/infra/api-access-log`、`/infra/api-error-log`。
 *
 * ## 端点表（`/root/wt-probe/logger/{l1,p4,p5,p7}.py` 逐格实测）
 *
 * | 端点 | operate-log | login-log | api-access-log | api-error-log |
 * | --- | --- | --- | --- | --- |
 * | `/page` `GET` | ✓ | ✓ | ✓ | ✓ |
 * | `/get` `GET` | ✓ | ✓ | ✓ | ✓ |
 * | 六个别名 `GET` | ✓ | ✓ | ✓ | ✓ |
 * | `POST /list-by-condition` | ✓ | ✓ | ✓ | ✓ |
 * | `/create` `POST` / `/upsert` `POST` / `/update` `PUT` | ✓ | ✓ | ✓ | ✓ |
 * | `/delete` / `/delete-list` `DELETE` | ✓ | ✓ | ✓ | ✓ |
 * | **`/page-list`** `GET` | ✓（手写） | ✓（手写） | **404** | **404** |
 * | **`/update-status`** `PUT` | **404** | **404** | **404** | ✓（手写） |
 * | `export-excel` / `get-import-template` / `import` | ✓ | ✓ | ✓ | ✓ |
 *
 * 两处「只有一两个模块有」的端点**不能顺手补全**：
 *
 * 1. `page-list` 只存在于 `OperateLogController` 与 `LoginLogController` 的
 *    `installEndpoints()` 里（`ApiAccessLogController` / `ApiErrorLogController`
 *    一个端点都没覆盖）。补上去会让匿名矩阵从 `404|404` 变成 `401`。
 * 2. `update-status` 只在 `ApiErrorLogController` 里。
 *
 * ## Excel 三条：注册但不实现
 *
 * 四个模型的契约里 `exportEnabled` / `importEnabled` **都是 true**（四个 `excel`
 * 对象的 `fileName` / `sheetName` / `importColumns` 都在），所以这三条在 JVM 上
 * 是**存在**的（匿名 401，带令牌回真 xls/xlsx 字节：操作日志 2.3MB、错误日志 9.1MB）。
 * 它们必须进路由表，但实现要落 POI/xlsx 那一层的导入导出，与日志语义无关，
 * 属于独立一轮工作 —— 与 `system-post` 的处置完全相同：走 `reserved`
 * （`NOT_HANDLED` → 404 `请求地址不存在`），台账已记账。
 *
 * **不注册空实现**：回一个空 xls 与回 404 在前端是两种故障 —— 前者让用户拿到
 * 一个「下载成功但打不开」的文件，后者立刻指向「端点没实现」。
 *
 * ## 请求体两条通道
 *
 * | 端点族 | 通道 | 空体 | `text/plain` + 合法 JSON |
 * | --- | --- | --- | --- |
 * | 五条写（`create` / `upsert` / `update`） | `receiveCrudWriteBody`（宽容） | 400 | 200 |
 * | `POST list-by-condition` | `receiveTextBody`（宽容） | **200**（全量） | 200 |
 *
 * 与短信、岗位同一处置：写侧是 `call.receiveCrudEntity<T>()` = `receiveText()` +
 * `readValue`，**不看 Content-Type**；`list-by-condition` 是
 * `receiveOptionalCrudEntity`，空体等于「不带条件」。
 */
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  crudRouteSpecs,
  convertToInt32,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  receiveCrudWriteBody,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import type { LegacyRouteSpec } from '@zjarlin/system-api/shared'
import {
  defineRouteApp,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { visitTenantIdOf, platformError } from '@zjarlin/platform-http/shared'
import { LoggerPageService } from './service/logger-page.ts'
import { LoggerReadService, type LoggerConditions, type LoggerModelCode } from './service/logger-read.ts'
import { LoggerWriteService } from './service/logger-write.ts'
import { ApiErrorLogCommandService } from './service/logger-error.ts'

/** 四个 `routeKey`（与 Kotlin 的 `override val routeKey` 逐字一致）。 */
export const OPERATE_LOG_ROUTE_KEY = '/system/operate-log'
export const LOGIN_LOG_ROUTE_KEY = '/system/login-log'
export const API_ACCESS_LOG_ROUTE_KEY = '/infra/api-access-log'
export const API_ERROR_LOG_ROUTE_KEY = '/infra/api-error-log'

/** `SIMPLE_LIST_PATHS` 的六个别名，顺序照抄 Kotlin。 */
const SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
]

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/** 四个模型都注册满了 CRUD 九项（契约 `enabledOperations` 逐字）。 */
const CRUD_OPERATIONS = [
  'CREATE', 'DELETE', 'DELETE_LIST', 'GET', 'LIST_BY_CONDITION', 'PAGE', 'SIMPLE_LIST', 'UPDATE', 'UPSERT',
] as const

/**
 * `/system/operate-log`：满 CRUD + 手写 `page-list`。
 *
 * `page-list` 注册在 `page` **之前**还是之后无关紧要（Elysia 按完整路径匹配，
 * `/page-list` 与 `/page` 是两条不同的路径），但写在前面更容易与 Kotlin 的
 * `installOperateLogEndpoints()` 对照。
 */
export function operateLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  pages: LoggerPageService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(OPERATE_LOG_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .get('/page-list', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            return pages.findOperateLogPage(
              pageNumberOf(query),
              pageSizeOf(query),
              conditionsOf(query),
              visitTenantIdOf(context),
            )
          })
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            // 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
            // `pageNo` → `pageSize` → 条件。**不要**内联进下面那次调用。
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('operateLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
          })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne(
              'operateLog',
              legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
              visitTenantIdOf(context),
            )
          })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('operateLog', receiveTextBody(rawBody), visitTenantIdOf(context))
          }),
        read,
        'operateLog',
      ),
      write,
      'operateLog',
    ),
    excelReserved(OPERATE_LOG_ROUTE_KEY),
  )
}

/** `/system/login-log`：满 CRUD + 手写 `page-list`。 */
export function loginLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  pages: LoggerPageService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(LOGIN_LOG_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .get('/page-list', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            return pages.findLoginLogPage(
              pageNumberOf(query),
              pageSizeOf(query),
              conditionsOf(query),
              visitTenantIdOf(context),
            )
          })
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('loginLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
          })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne(
              'loginLog',
              legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
              visitTenantIdOf(context),
            )
          })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('loginLog', receiveTextBody(rawBody), visitTenantIdOf(context))
          }),
        read,
        'loginLog',
      ),
      write,
      'loginLog',
    ),
    excelReserved(LOGIN_LOG_ROUTE_KEY),
  )
}

/** `/infra/api-access-log`：满 CRUD，**没有** `page-list`、**没有** `update-status`。 */
export function apiAccessLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(API_ACCESS_LOG_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('apiAccessLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
          })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne(
              'apiAccessLog',
              legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
              visitTenantIdOf(context),
            )
          })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('apiAccessLog', receiveTextBody(rawBody), visitTenantIdOf(context))
          }),
        read,
        'apiAccessLog',
      ),
      write,
      'apiAccessLog',
    ),
    excelReserved(API_ACCESS_LOG_ROUTE_KEY),
  )
}

/** `/infra/api-error-log`：满 CRUD + 手写 `PUT /update-status`。 */
export function apiErrorLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  commands: ApiErrorLogCommandService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(API_ERROR_LOG_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .put('/update-status', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            // 两个参数都是**必填**（Kotlin 侧 `val id: Long by …`、`val processStatus: Int by …`）。
            // 实测缺一个就是 400 `请求参数 X 不能为空`，不是「用默认值」。
            return commands.updateProcessStatus(
              legacyIdentifier(legacySingleParameter(query, 'id')),
              requiredIntOf(query, 'processStatus'),
              context,
            )
          })
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('apiErrorLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
          })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne(
              'apiErrorLog',
              legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
              visitTenantIdOf(context),
            )
          })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('apiErrorLog', receiveTextBody(rawBody), visitTenantIdOf(context))
          }),
        read,
        'apiErrorLog',
      ),
      write,
      'apiErrorLog',
    ),
    excelReserved(API_ERROR_LOG_ROUTE_KEY),
  )
}

/**
 * 六个 `SIMPLE_LIST` 别名（相对路径，`defineRouteApp` 已带前缀）。
 *
 * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
 * lambda。`/list-by-condition` 这一条与 `POST /list-by-condition` 是**两条**路由
 * （方法不同），GET 版本走的仍是 `operations.simpleList(conditions)`。
 */
function simpleListEndpoints(
  app: AnyElysia,
  read: LoggerReadService,
  model: LoggerModelCode,
): AnyElysia {
  let configured = app
  for (const alias of SIMPLE_LIST_ALIASES) {
    configured = configured.get(alias, ({ request, context }) => {
      requireLegacyPrincipal(context)
      return read.findSimpleList(model, conditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
    })
  }
  return configured
}

/**
 * 五条写端点。
 *
 * 四个模型的清单与语义完全相同（Kotlin 侧就是同一个 `PersistentCrudOperations`），
 * 差别只有「哪个模型」。
 */
function writeEndpoints(
  app: AnyElysia,
  write: LoggerWriteService,
  model: LoggerModelCode,
): AnyElysia {
  return app
    .post('/create', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.create(model, context, receiveCrudWriteBody(rawBody))
    })
    .post('/upsert', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.upsert(model, context, receiveCrudWriteBody(rawBody))
    })
    .put('/update', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.update(model, context, receiveCrudWriteBody(rawBody))
    })
    .delete('/delete', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return write.delete(
        model,
        legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
        context,
      )
    })
    .delete('/delete-list', ({ request, context }) => {
      requireLegacyPrincipal(context)
      // `?ids=1,2` 在 JVM 上是 **400**（每个取值各转一个 `Long`，逗号不是分隔符），
      // 只有 `?ids=1&ids=2` 合法（`p7.py` 实测）。
      return write.deleteList(model, legacyIdentifiers(searchParamsOf(request), 'ids'), context)
    })
}

/** 四个模型的 Excel 三条都是 `reserved`（见文件头）。 */
function excelReserved(routeKey: string): readonly LegacyRouteSpec[] {
  return crudRouteSpecs(routeKey, {
    operations: [],
    excel: { exportEnabled: true, importEnabled: true },
  })
}

/** 满 CRUD 的端点表（只为把 {@link CRUD_OPERATIONS} 挂到类型上，`reserved` 不用它）。 */
export const LOGGER_CRUD_OPERATIONS = crudRouteSpecs(OPERATE_LOG_ROUTE_KEY, {
  operations: CRUD_OPERATIONS,
})

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function pageNumberOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

/** 一个**必填**的 `Int` 查询参数（`val processStatus: Int by call.queryParameters`）。 */
function requiredIntOf(query: URLSearchParams, name: string): number {
  const raw = legacySingleParameter(query, name)
  if (raw === null) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  return convertToInt32(raw, name)
}

/**
 * 六别名 / `page` / `page-list` 共用的条件：**每个参数取第一个出现的值**。
 *
 * Kotlin 这里是 `request.queryParameters.entries().associate { … }`，重复键后覆盖前、
 * 净效果是取第一个且不报错。不做逗号切分、也不在这里解析 —— `values()` 的
 * 「按逗号切 / trim / 丢空段」与 `name[]` 回退都在 `system-api` 的
 * `parameterValues` 里，搬到这里就会出现第二份会分叉的实现。
 */
function conditionsOf(query: URLSearchParams): LoggerConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const [name, value] of query.entries()) {
    if (name === 'pageNo' || name === 'pageSize') {
      continue
    }
    if (!(name in conditions)) {
      conditions[name] = [value]
    }
  }
  return conditions
}
