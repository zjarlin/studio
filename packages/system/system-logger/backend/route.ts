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
 * ## Excel 三条：已实现（R3.56）
 *
 * 四个模型的契约里 `exportEnabled` / `importEnabled` **都是 true**，所以这三条
 * 在 JVM 上一直是**存在**的（匿名 401，带令牌回真 `.xls` 字节：操作日志 2.3 MB、
 * 错误日志 9.1 MB）。R3.56 之前它们走 `reserved`（带令牌 404 `请求地址不存在`）——
 * 前端「导出操作日志」按钮点了没反应，而控制台里连一条错误都没有。
 *
 * 现在三层分工（与 `/system/post`、`/system/role`、`/system/user` 逐条同形）：
 *
 * | 层 | 在哪 | 管什么 |
 * | --- | --- | --- |
 * | 格式 + 语义 | `@zjarlin/system-api/backend` 的 `excel/` | 表头合并、必填表头、类型强转、容器编码 |
 * | 行来源 / 行去处 | {@link LoggerExcelService} | `page(1, -1, conditions)` 与 `importRows` |
 * | 协议翻译 | 本文件的 {@link excelEndpoints} | 两个响应头、6 步上传判据、错误翻 400 |
 *
 * **三种失败形状不能混**：404 是「端点没有」、400 是「文件有问题」、500 是
 * 「服务炸了」。`withExcelValidation` 只把前者里的第二类翻成 400。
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
  crudDetailOf,
  crudRouteSpecs,
  convertToInt32,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  receiveCrudWriteBody,
  requireLegacyPrincipal,
  withExcelValidation,
  type LegacyCrudMetadata,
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
import { LoggerExcelService } from './logger-excel.ts'

/** 四个 `routeKey`（与 Kotlin 的 `override val routeKey` 逐字一致）。 */
export const OPERATE_LOG_ROUTE_KEY = '/system/operate-log'
export const LOGIN_LOG_ROUTE_KEY = '/system/login-log'
export const API_ACCESS_LOG_ROUTE_KEY = '/infra/api-access-log'
export const API_ERROR_LOG_ROUTE_KEY = '/infra/api-error-log'

/** `SIMPLE_LIST_PATHS` 的六个别名，顺序照抄 Kotlin。 */
const SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
]

/**
 * 四张表在接口库里的名字与分栏。
 *
 * 四张都归「日志」一栏（它们在上同一个页面、「系统日志」菜单下四张 tab），
 * 而不是按前缀分成「系统日志」与「基础设施日志」两块 —— 用户在页面上看到的是
 * 同一张表切 tab，在接口库里被劈开只会让人找两遍。
 */
const OPERATE_LOG_META: LegacyCrudMetadata = { displayName: '操作日志', tag: '日志' }
const LOGIN_LOG_META: LegacyCrudMetadata = { displayName: '登录日志', tag: '日志' }
const API_ACCESS_LOG_META: LegacyCrudMetadata = { displayName: 'API 访问日志', tag: '日志' }
const API_ERROR_LOG_META: LegacyCrudMetadata = { displayName: 'API 错误日志', tag: '日志' }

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
  /** Excel 三端点；缺省是**装配事故**，见 {@link requireExcel}。 */
  excel?: LoggerExcelService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(OPERATE_LOG_ROUTE_KEY, (app) =>
    excelEndpoints(
      'operateLog',
      OPERATE_LOG_META,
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
            }, { detail: { summary: '分页查询操作日志（含操作人信息）', tags: [OPERATE_LOG_META.tag] } })
            .get('/page', ({ request, context }) => {
              requireLegacyPrincipal(context)
              const query = searchParamsOf(request)
              // 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
              // `pageNo` → `pageSize` → 条件。**不要**内联进下面那次调用。
              const pageNo = pageNumberOf(query)
              const pageSize = pageSizeOf(query)
              return read.findPage('operateLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
            }, { detail: crudDetailOf(OPERATE_LOG_META, 'PAGE') })
            .get('/get', ({ request, context }) => {
              requireLegacyPrincipal(context)
              return read.findOne(
                'operateLog',
                legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
                visitTenantIdOf(context),
              )
            }, { detail: crudDetailOf(OPERATE_LOG_META, 'GET') })
            .post('/list-by-condition', ({ context, rawBody }) => {
              requireLegacyPrincipal(context)
              return read.findListByCondition('operateLog', receiveTextBody(rawBody), visitTenantIdOf(context))
            }, { detail: crudDetailOf(OPERATE_LOG_META, 'LIST_BY_CONDITION') }),
          read,
          'operateLog',
          OPERATE_LOG_META,
        ),
        write,
        'operateLog',
        OPERATE_LOG_META,
      ),
      excel,
    ),
  )
}

/** `/system/login-log`：满 CRUD + 手写 `page-list`。 */
export function loginLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  pages: LoggerPageService,
  /** Excel 三端点；缺省是**装配事故**，见 {@link requireExcel}。 */
  excel?: LoggerExcelService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(LOGIN_LOG_ROUTE_KEY, (app) =>
    excelEndpoints(
      'loginLog',
      LOGIN_LOG_META,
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
            }, { detail: { summary: '分页查询登录日志（含用户信息）', tags: [LOGIN_LOG_META.tag] } })
            .get('/page', ({ request, context }) => {
              requireLegacyPrincipal(context)
              const query = searchParamsOf(request)
              const pageNo = pageNumberOf(query)
              const pageSize = pageSizeOf(query)
              return read.findPage('loginLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
            }, { detail: crudDetailOf(LOGIN_LOG_META, 'PAGE') })
            .get('/get', ({ request, context }) => {
              requireLegacyPrincipal(context)
              return read.findOne(
                'loginLog',
                legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
                visitTenantIdOf(context),
              )
            }, { detail: crudDetailOf(LOGIN_LOG_META, 'GET') })
            .post('/list-by-condition', ({ context, rawBody }) => {
              requireLegacyPrincipal(context)
              return read.findListByCondition('loginLog', receiveTextBody(rawBody), visitTenantIdOf(context))
            }, { detail: crudDetailOf(LOGIN_LOG_META, 'LIST_BY_CONDITION') }),
          read,
          'loginLog',
          LOGIN_LOG_META,
        ),
        write,
        'loginLog',
        LOGIN_LOG_META,
      ),
      excel,
    ),
  )
}

/** `/infra/api-access-log`：满 CRUD，**没有** `page-list`、**没有** `update-status`。 */
export function apiAccessLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  /** Excel 三端点；缺省是**装配事故**，见 {@link requireExcel}。 */
  excel?: LoggerExcelService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(API_ACCESS_LOG_ROUTE_KEY, (app) =>
    excelEndpoints(
      'apiAccessLog',
      API_ACCESS_LOG_META,
      writeEndpoints(
        simpleListEndpoints(
          app
            .get('/page', ({ request, context }) => {
              requireLegacyPrincipal(context)
              const query = searchParamsOf(request)
              const pageNo = pageNumberOf(query)
              const pageSize = pageSizeOf(query)
              return read.findPage('apiAccessLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
            }, { detail: crudDetailOf(API_ACCESS_LOG_META, 'PAGE') })
            .get('/get', ({ request, context }) => {
              requireLegacyPrincipal(context)
              return read.findOne(
                'apiAccessLog',
                legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
                visitTenantIdOf(context),
              )
            }, { detail: crudDetailOf(API_ACCESS_LOG_META, 'GET') })
            .post('/list-by-condition', ({ context, rawBody }) => {
              requireLegacyPrincipal(context)
              return read.findListByCondition('apiAccessLog', receiveTextBody(rawBody), visitTenantIdOf(context))
            }, { detail: crudDetailOf(API_ACCESS_LOG_META, 'LIST_BY_CONDITION') }),
          read,
          'apiAccessLog',
          API_ACCESS_LOG_META,
        ),
        write,
        'apiAccessLog',
        API_ACCESS_LOG_META,
      ),
      excel,
    ),
  )
}

/** `/infra/api-error-log`：满 CRUD + 手写 `PUT /update-status`。 */
export function apiErrorLogRouteApp(
  read: LoggerReadService,
  write: LoggerWriteService,
  commands: ApiErrorLogCommandService,
  /** Excel 三端点；缺省是**装配事故**，见 {@link requireExcel}。 */
  excel?: LoggerExcelService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(API_ERROR_LOG_ROUTE_KEY, (app) =>
    excelEndpoints(
      'apiErrorLog',
      API_ERROR_LOG_META,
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
            }, { detail: { summary: '标记 API 错误日志已处理', tags: [API_ERROR_LOG_META.tag] } })
            .get('/page', ({ request, context }) => {
              requireLegacyPrincipal(context)
              const query = searchParamsOf(request)
              const pageNo = pageNumberOf(query)
              const pageSize = pageSizeOf(query)
              return read.findPage('apiErrorLog', pageNo, pageSize, conditionsOf(query), visitTenantIdOf(context))
            }, { detail: crudDetailOf(API_ERROR_LOG_META, 'PAGE') })
            .get('/get', ({ request, context }) => {
              requireLegacyPrincipal(context)
              return read.findOne(
                'apiErrorLog',
                legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
                visitTenantIdOf(context),
              )
            }, { detail: crudDetailOf(API_ERROR_LOG_META, 'GET') })
            .post('/list-by-condition', ({ context, rawBody }) => {
              requireLegacyPrincipal(context)
              return read.findListByCondition('apiErrorLog', receiveTextBody(rawBody), visitTenantIdOf(context))
            }, { detail: crudDetailOf(API_ERROR_LOG_META, 'LIST_BY_CONDITION') }),
          read,
          'apiErrorLog',
          API_ERROR_LOG_META,
        ),
        write,
        'apiErrorLog',
        API_ERROR_LOG_META,
      ),
      excel,
    ),
  )
}

/**
 * Excel 三端点：`GET /export-excel`、`GET /get-import-template`、`POST /import`。
 *
 * 四张表的这三条**逐字同形**（Kotlin 侧是同一个 `CrudExcelController` 混入），
 * 差别只有「哪个模型」—— 所以是这一个包装函数，而不是四份抄写。
 *
 * 两处 `detail` 开关各自只出现一次，且**必须**出现：
 *
 * | 路由 | 开关 | 不写会怎样 |
 * | --- | --- | --- |
 * | 两条 `GET` | `rawResponse: true` | 文件字节被 `JSON.stringify`，客户端拿到 `{}` |
 * | `POST /import` | `rawBody: true` | `rawBytes` 恒 `undefined` → 每条上传都 `Excel 文件不能为空` |
 *
 * 都不是编译错误，也不报运行错 —— 只有端到端用例能抓到，所以它们写在这里而不是
 * 各工厂的链式调用里（四个工厂共用一处，漏一个的概率从 4 次降到 1 次）。
 *
 * 鉴权在**第一句**：`requireLegacyPrincipal` 抛 401 时请求体还没解析，与 JVM
 * 「`AuthenticationChecked` 先于 `receiveMultipart()`」一致（匿名带坏 multipart
 * 打 `import` 在 JVM 上是 401，不是 400）。
 */
function excelEndpoints(
  model: LoggerModelCode,
  meta: LegacyCrudMetadata,
  app: AnyElysia,
  excel: LoggerExcelService | undefined,
): AnyElysia {
  return app
    .get(
      '/export-excel',
      async ({ request, context }) => {
        requireLegacyPrincipal(context)
        const file = await requireExcel(excel).export(
          model,
          // 导出的条件是**全量透传**（不是六别名那五个/七个白名单）：
          // Kotlin 把整个 query 交给 `operations.page(1, -1, conditions)`，
          // 由 `queryFields` 自己挑 —— 哪些键算筛选属于契约的职责。
          excelExportConditionsOf(searchParamsOf(request)),
          visitTenantIdOf(context),
        )
        return excelFileResponse(file)
      },
      { detail: { ...excelDetailOf(meta, 'EXPORT'), rawResponse: true } },
    )
    .get(
      '/get-import-template',
      async ({ context }) => {
        requireLegacyPrincipal(context)
        return excelFileResponse(await requireExcel(excel).importTemplate(model))
      },
      { detail: { ...excelDetailOf(meta, 'TEMPLATE'), rawResponse: true } },
    )
    .post(
      '/import',
      async ({ rawBytes, request, context }) => {
        requireLegacyPrincipal(context)
        const upload = excelUploadOf(rawBytes, request)
        // `ExcelValidationError` → 400（其余异常照旧 500）：见 `withExcelValidation`
        // 的文件头。不翻的话「表头不匹配 / 缺必填 / 强转失败 / 解析失败」会一路冒成
        // `500 服务器内部错误`，而 JVM 是 400 加一句具体文案。
        return await withExcelValidation(
          () => requireExcel(excel).import(model, upload.bytes, upload.updateSupport, context),
        )
      },
      { detail: { ...excelDetailOf(meta, 'IMPORT'), rawBody: true } },
    )
}

/** Excel 服务实例；缺省是**装配事故**，不是「这条端点不存在」。 */
function requireExcel(excel: LoggerExcelService | undefined): LoggerExcelService {
  if (excel === undefined) {
    throw new Error('日志 Excel 能力未装配：请在 xxxRouteApp 传入 LoggerExcelService')
  }
  return excel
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
  meta: LegacyCrudMetadata,
): AnyElysia {
  let configured = app
  for (const alias of SIMPLE_LIST_ALIASES) {
    configured = configured.get(alias, ({ request, context }) => {
      requireLegacyPrincipal(context)
      return read.findSimpleList(model, conditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
    }, { detail: crudDetailOf(meta, 'SIMPLE_LIST') })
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
  meta: LegacyCrudMetadata,
): AnyElysia {
  return app
    .post('/create', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.create(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'CREATE') })
    .post('/upsert', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.upsert(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPSERT') })
    .put('/update', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.update(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPDATE') })
    .delete('/delete', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return write.delete(
        model,
        legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
        context,
      )
    }, { detail: crudDetailOf(meta, 'DELETE') })
    .delete('/delete-list', ({ request, context }) => {
      requireLegacyPrincipal(context)
      // `?ids=1,2` 在 JVM 上是 **400**（每个取值各转一个 `Long`，逗号不是分隔符），
      // 只有 `?ids=1&ids=2` 合法（`p7.py` 实测）。
      return write.deleteList(model, legacyIdentifiers(searchParamsOf(request), 'ids'), context)
    }, { detail: crudDetailOf(meta, 'DELETE_LIST') })
}

/**
 * 四个基址与它们在接口库里的名字，**成对**列一次。
 *
 * 下面两份端点账都要「四个基址 × 自己的名字」，分两处各写一遍四个基址的数组，
 * 就等于给了「加了第五张表只改一处」的机会 —— 而症状是那张表在端点账里
 * 有名字、在接口库里没有（或者反过来），两边都不会报错。
 *
 * ## 为什么它必须排在两份端点账**之前**
 *
 * 那两份是 `LOGGER_MODELS.flatMap(...)` 的**顶层求值**（`export const`），
 * 而 `const` 在初始化前不可访问：把这张表放在文件末尾，`route.ts` 一被 import 就
 * 抛 `ReferenceError: Cannot access 'LOGGER_MODELS' before initialization`。
 *
 * 这个错不是「某个端点的用例红了」，而是**整个 `route.ts` 模块求值失败** ——
 * 症状是所有 import 它的用例（`dict` / `file` / `user` / `runtime-plugin` …）
 * 一起报同一句话，看起来像四个模块各坏了一次。ESM 的求值顺序按模块图，
 * 谁先 import 谁先炸，所以报错文件与真实原因完全对不上。
 */
const LOGGER_MODELS: readonly (readonly [string, LegacyCrudMetadata])[] = [
  [OPERATE_LOG_ROUTE_KEY, OPERATE_LOG_META],
  [LOGIN_LOG_ROUTE_KEY, LOGIN_LOG_META],
  [API_ACCESS_LOG_ROUTE_KEY, API_ACCESS_LOG_META],
  [API_ERROR_LOG_ROUTE_KEY, API_ERROR_LOG_META],
]

/**
 * 四张表的 Excel 三条（九条端点）的**端点账**。
 *
 * 这九条**曾经**在 `reserved` 里（`NOT_HANDLED` → 404 `请求地址不存在`）。
 * 现在是真实现：`mergeRoutes` 的判据是「已实现的端点不能再列进 `reserved`」，
 * 所以四个工厂的 `defineRouteApp` 一律不传第二个实参 —— 端点表完全由
 * `app.routes` 反查出来。留着这份常量是为了让用例能问「这九条应该有吗」，
 * 它**不参与**路由装配。
 *
 * 四张表全开（契约 `excel` 段 `exportEnabled` / `importEnabled` 都是 true），
 * 与部门相反（部门在 JVM 上四条全 404，没有 `ExcelController`）。
 */
export const LOGGER_EXCEL_ROUTE_SPECS: readonly LegacyRouteSpec[] = LOGGER_MODELS.flatMap(([routeKey, metadata]) =>
  crudRouteSpecs(routeKey, {
    operations: [],
    excel: { exportEnabled: true, importEnabled: true },
    metadata,
  }),
)

/**
 * 四张表的满 CRUD 端点表（`reserved` 不用它，用例用它问「应该有哪几条」）。
 *
 * `crudRouteSpecs` 只认契约里那九项 CRUD 与 Excel 三条，**不含**两条手写端点
 * （`page-list` 只有 operate-log / login-log、`update-status` 只有 api-error-log）——
 * 那两条在 `route.ts` 的工厂里手写注册，没有「声明表」可抄。
 */
export const LOGGER_CRUD_ROUTE_SPECS: readonly LegacyRouteSpec[] = LOGGER_MODELS.flatMap(([routeKey, metadata]) =>
  crudRouteSpecs(routeKey, {
    operations: CRUD_OPERATIONS,
    excel: { exportEnabled: true, importEnabled: true },
    metadata,
  }),
)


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
