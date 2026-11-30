/**
 * `/system/tenant` 与 `/system/tenant-package` 的旧协议路由。
 *
 * 两条 `routeKey` 各自一个 `defineRouteApp`（Elysia 的 `prefix` 是单值）：
 *
 * | 端点 | 方法 | 归谁 |
 * | --- | --- | --- |
 * | `simple-list` / `list` / `list-all` / `list-by-condition`(GET) / `list-simple` / `list-all-simple` | GET | 读侧 |
 * | `page` / `get` | GET | 读侧 |
 * | `list-by-condition` | POST | 读侧 |
 * | `get-by-website`（**只有租户有**） | GET（匿名） | {@link TenantSiteService} |
 *
 * ## 写侧
 *
 * Kotlin 两个 Controller 都是纯 `CrudController<T>`，写侧走平台的
 * `PersistentCrudOperations`。TS 侧对应 {@link TenantWriteService} /
 * {@link TenantPackageWriteService}（`tenant-write.ts`）：契约校验、审计列、
 * 关联 upsert 与 `data` 计数都在那里，路由只做「鉴权 → 收请求体 → 交给 Service」。
 *
 * 五条端点的方法与参数形态照平台：`POST /create`、`POST /upsert`、
 * `PUT /update`（JSON 体）、`DELETE /delete?id=`、`DELETE /delete-list?ids=`。
 *
 * ## Excel 三端点：JVM 上不存在
 *
 * 两个契约的 `excel` 都是 `null`（`R__lowcode_runtime_contract_…system_tenant.sql`），
 * 所以 `export-excel` / `get-import-template` / `import` 在真 JVM 上**四个方法全 404**
 * （182 实测）。这里一个字都不写 —— 不是用 `reserved` 补，那会让它们变成 405。
 *
 * 这与岗位相反：岗位的 `excel` 全开，三条路径匿名 401。
 *
 * ## 匿名矩阵（182 实测，`tenant-anon3.py`）
 *
 * | 端点 | GET | POST | PUT | DELETE |
 * | --- | --- | --- | --- | --- |
 * | `get` / `page` / 六个别名 | `200\|401` | `405\|-` | `405\|-` | `405\|-` |
 * | `list-by-condition` | `200\|401` | `200\|401` | `405\|-` | `405\|-` |
 * | `get-by-website` | `200\|400`（缺 `website` 就是 400） | `405\|-` | `405\|-` | `405\|-` |
 * | `create` / `upsert` / `import` | `405\|-` | `200\|401` | `405\|-` | `405\|-` |
 * | `update` | `405\|-` | `405\|-` | `200\|401` | `405\|-` |
 * | `delete` / `delete-list` | `405\|-` | `405\|-` | `405\|-` | `200\|401` |
 *
 * 这张表由宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts` 逐格回放。
 */
import {
  SIMPLE_LIST_ALIASES,
  crudDetailOf,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  defineRouteApp,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import type { TenantConditions, TenantPackageReadService, TenantReadService } from './tenant-read.ts'
import type { TenantSiteService } from './tenant-site.ts'
import {
  receiveTenantWriteBody,
  type TenantPackageWriteService,
  type TenantWriteService,
} from './tenant-write.ts'

/** `/system/tenant`，与 Kotlin `TenantController.routeKey` 一致。 */
const TENANT_ROUTE_KEY = '/system/tenant'

/** `/system/tenant-package`，与 Kotlin `TenantPackageController.routeKey` 一致。 */
const TENANT_PACKAGE_ROUTE_KEY = '/system/tenant-package'

/**
 * 两资源在接口库里的名字与分栏。
 *
 * **分栏共用同一个词**：租户与租户套餐在页面上是「租户管理」的两张 tab，
 * 接口库按 `tags` 分栏，一端点一栏会把这 29 条端点劈成两块，找一条要在两处看。
 *
 * `displayName` 是**显示名**而不是路径末段：`/system/tenant-package` 的末段拼进
 * 标题会得到「分页查询 tenant-package」。动作词表（「新建」「分页查询」…）只有一份，
 * 在 `system-api/backend/legacy-routes.ts` 的 `crudDetailOf` 里 —— 这里只给对象名。
 */
const TENANT_META: LegacyCrudMetadata = { displayName: '租户', tag: '租户' }
const TENANT_PACKAGE_META: LegacyCrudMetadata = { displayName: '租户套餐', tag: '租户' }

/**
 * 六个 `SIMPLE_LIST` 别名（相对 routeKey）**不在这里再列一遍**：
 * `SIMPLE_LIST_ALIASES` 从 `@zjarlin/system-api/backend` 导入 —— 那份与
 * `crudRouteSpecs` 用的是同一个常量。抄第二份的后果是「路由注册了六条、
 * 端点表声明了七个」，匿名矩阵里就会有一格从 `200|401` 变成 `404|404`。
 *
 * `list-by-condition` 也在列表里，是 **GET** 版；下面还有一条同路径的 POST。
 * 两者在 Elysia 里是两条独立路由（方法不同）。
 */

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`（那两个 `?:` 就在源码里）。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * `MODEL:tenant.queryFields` 的 8 个参数名，顺序逐字照抄契约：
 * `accountCount`、`contactMobile`、`contactName`、`contactUserId`、`expireTime`、
 * `name`、`status`、`tenantPackageId`。
 *
 * `pageNo` / `pageSize` 不在这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从条件里
 * 排除（`page` 专属），六个别名上它们被完全忽略 —— 实测 `?pageNo=abc&pageSize=abc`
 * 在 `/list` 上不报错。
 */
const TENANT_QUERY_PARAMETERS: readonly string[] = [
  'accountCount', 'contactMobile', 'contactName', 'contactUserId', 'expireTime',
  'name', 'status', 'tenantPackageId',
]

/**
 * `MODEL:tenantPackage.queryFields` 的 3 个参数名，顺序逐字照抄契约：
 * `name`、`remark`、`status`。
 */
const PACKAGE_QUERY_PARAMETERS: readonly string[] = ['name', 'remark', 'status']

/** `/system/tenant` 的读侧 + 站点解析 + 写侧。 */
export function tenantRouteApp(
  read: TenantReadService,
  site: TenantSiteService,
  write: TenantWriteService,
): RouteApp<HttpContext> {
  /**
   * 六个 `SIMPLE_LIST` 别名。
   *
   * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
   * lambda，手抄之后「改了一处漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。
   * `app.routes` 反查出来的仍然是六条独立路由（Elysia 按 `(方法, 完整路径)` 登记）。
   */
  const installSimpleListAliases = (app: AnyElysia): AnyElysia => {
    let configured = app
    for (const alias of SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ request, context }) => {
        // 鉴权兜底：适配器已按路由表匹配过、并按 `anonymous` 收过主体。功能包用例
        // 直接调 `handle`（不经过适配器），不能靠上游保证「一定先过了鉴权」。
        requireLegacyPrincipal(context)
        return read.findSimpleList(tenantConditionsOf(searchParamsOf(request)))
      }, { detail: crudDetailOf(TENANT_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  return defineRouteApp<HttpContext>(
    TENANT_ROUTE_KEY,
    (app) =>
      installSimpleListAliases(app)
        /**
         * `get-by-website`：这条端点是**匿名**的（登录页没有令牌就要按域名找租户）。
         *
         * `website` 用 `legacyFirstParameter` 而不是 `legacySingleParameter`：
         * 后者在重复键时抛 400，而 Kotlin 这里是 `val website: String by
         * call.queryParameters`（委托取**第一个**，重复键不报错）。实测
         * `?website=a&website=b` 与 `?website=a` 同结果。
         *
         * 缺参数时传空串给 Service，由它统一报 `请求参数 website 不能为空` ——
         * 实测匿名探测 `GET /get-by-website`（无参数）回 `200|400`，
         * 那条 400 就是这句话。
         */
        .get(
          '/get-by-website',
          ({ request }) => site.resolve(legacyFirstParameter(searchParamsOf(request), 'website') ?? ''),
          // 匿名标注**必须**与文档字段合并，不能各写一份 `detail`：
          // Elysia 的 `detail` 是单槽，后写的会整个替换掉前者，
          // 「标了但没生效」这条在匿名矩阵里表现为 `200|401` 而不是 `200|400`。
          { detail: { summary: '按域名解析租户', tags: [TENANT_META.tag], anonymous: true } },
        )
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // ⚠️ 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
          // `pageNo` → `pageSize` → `crudQueryConditions`。**不要**内联进下面那次调用：
          // 内联之后实参顺序变成「条件在前」，而 JVM 是先解析两个分页参数 ——
          // 实测 `?pageNo=abc&pageSize=abc` 报 `pageNo`（不是条件里的问题）。
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return read.findPage(pageNo, pageSize, tenantConditionsOf(query))
        }, { detail: crudDetailOf(TENANT_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return read.findOne(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
        }, { detail: crudDetailOf(TENANT_META, 'GET') })
        // `POST list-by-condition` 是**读**：Kotlin 走
        // `receiveOptionalCrudEntity` = `receiveText()` + `readValue`，
        // 所以判据是宽容的 `receiveTextBody`（空体 / `null` / 坏 Content-Type 都能进）。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition(receiveTextBody(rawBody))
        }, { detail: crudDetailOf(TENANT_META, 'LIST_BY_CONDITION') })
        // 写侧：先鉴权，再读请求体（无令牌 + 坏 JSON 在 JVM 上是 401 而不是 400）。
        .post('/create', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.create(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.upsert(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_META, 'UPSERT') })
        .put('/update', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.update(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return write.delete(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
        }, { detail: crudDetailOf(TENANT_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          // `?ids=1,2` 是 **400**（`List<Long>` 逐值转 Long，逗号不是分隔符），
          // 只有 `?ids=1&ids=2` 合法 —— 与岗位、角色同一条判据。
          return write.deleteList(legacyIdentifiers(searchParamsOf(request), 'ids'))
        }, { detail: crudDetailOf(TENANT_META, 'DELETE_LIST') }),
  )
}

/** `/system/tenant-package` 的读侧 + 写侧（Excel 不存在：两端契约的 `excel` 都是 `null`）。 */
export function tenantPackageRouteApp(
  read: TenantPackageReadService,
  write: TenantPackageWriteService,
): RouteApp<HttpContext> {
  const installSimpleListAliases = (app: AnyElysia): AnyElysia => {
    let configured = app
    for (const alias of SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ request, context }) => {
        requireLegacyPrincipal(context)
        return read.findSimpleList(packageConditionsOf(searchParamsOf(request)))
      }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  return defineRouteApp<HttpContext>(
    TENANT_PACKAGE_ROUTE_KEY,
    (app) =>
      installSimpleListAliases(app)
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return read.findPage(pageNo, pageSize, packageConditionsOf(query))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return read.findOne(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'GET') })
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition(receiveTextBody(rawBody))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'LIST_BY_CONDITION') })
        .post('/create', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.create(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.upsert(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'UPSERT') })
        .put('/update', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return write.update(context, receiveTenantWriteBody(rawBody))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return write.delete(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return write.deleteList(legacyIdentifiers(searchParamsOf(request), 'ids'))
        }, { detail: crudDetailOf(TENANT_PACKAGE_META, 'DELETE_LIST') }),
  )
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * 六个别名与 `page` 的条件：**每个参数取第一个出现的值**。
 *
 * 与 `id` / `pageNo` / `pageSize` 那类「委托参数」不同：Kotlin 这里是
 * `request.queryParameters.entries().associate { … }`，重复键后覆盖前、净效果是
 * 取第一个且不报错（`?status=1&status=0` 实测按 1）。
 *
 * 不做逗号切分、也不在这里解析 —— `values()` 的「按逗号切 / trim / 丢空段」与
 * `name[]` 回退都在 `parameterConditions` 里（`system-api`），搬到这里就会出现
 * 第二份会分叉的实现。
 */
function tenantConditionsOf(query: URLSearchParams): TenantConditions {
  return conditionsOf(query, TENANT_QUERY_PARAMETERS)
}

function packageConditionsOf(query: URLSearchParams): TenantConditions {
  return conditionsOf(query, PACKAGE_QUERY_PARAMETERS)
}

function conditionsOf(query: URLSearchParams, parameters: readonly string[]): TenantConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const parameter of parameters) {
    const value = legacyFirstParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
  }
  return conditions
}

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function pageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

