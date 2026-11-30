import {
  crudDetailOf,
  crudRouteSpecs,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  requireLegacyPrincipal,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  LEGACY_BODY_SHAPE_ERROR,
  queryDateTimeRange,
  withExcelValidation,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'

import type { LegacyRouteSpec } from '@zjarlin/system-api/shared'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  defineRouteApp,
  queryFirst,
  queryText,
  receiveJsonBody,
  receiveObjectBody,
  receiveTextBody,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { requireCatalogInstaller } from './access.ts'
import { menuIdOf } from './parameters.ts'
import type { MenuCatalog, MenuCatalogApi, MenuDeclaration } from './contract.ts'
import type { DeptConditions, DeptReadService } from './dept-read.ts'
import type { DeptTreeWriteService } from './dept-tree-write.ts'
import { receiveDeptWriteBody, type DeptWriteService } from './dept-write.ts'

import type { MenuConditions, MenuReadService } from './menu-read.ts'
import { receiveMenuWriteBody, type MenuWriteService } from './menu-write.ts'
import type { MenuTreeWriteService } from './menu-tree-write.ts'
import type { RoleConditions, RolePageQuery, RoleReadService } from './role-read.ts'
import type { RoleExcelService } from './role-excel.ts'
import type { RoleWriteService } from './role-write.ts'
import { normalizeApplication, type UserPreferenceService } from './preference-service.ts'

/**
 * `/system/dept` 的旧协议路由。
 *
 * 装的是**读侧**：六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、
 * `POST list-by-condition`，加上两个**手写树写端点** `change-parent` / `move`
 * （→ {@link DeptTreeWriteService}，逐条翻译 `DepartmentServiceImpl`）。
 *
 * 通用 CRUD 写侧（`create` / `upsert` / `update` / `delete` / `delete-list`）走
 * {@link DeptWriteService}，翻译 `PersistentCrudOperations` 的五个方法，外面套两层
 * 钩子（`SystemDeptCrudMutationImpl.beforeDelete` 的级联删用户 + 契约校验）。
 *
 * 那条「卡在 `LowcodeRuntimeValidator` 未迁」的前置**已经解掉**：
 * `@zjarlin/system-api` 的 `LowcodeContractResolver` 现在直接读
 * `lowcode_runtime_contract` 的 86 行快照，`validateModelValues` 逐条翻译
 * `LowcodeRuntimeValidation.kt`，所以 `POST /system/dept/create` 缺 `leafFlag`
 * 回的是 `400 字段 leafFlag 不能为空`，而**不是**像 role 那样撞 NOT NULL 得 500。
 * `MODEL:systemDept` 的 18 个契约属性全部来自那张表，没有一处硬编码字段表。
 *
 * **不注册空实现**：`/system/dept/tree` 回 `[]` 与回 404 在前端是两种故障 ——
 * 前者会让用户页左栏的部门树安静地变空、排查时先怀疑数据，后者立刻指向
 * 「端点没实现」。
 *
 * ## 与 `/system/menu` 是两个模块
 *
 * 两者 `routeKey` 不同（`/system/dept` 对 `/system/menu`），适配器按最长前缀分发，
 * 所以可以各自实现、互不知道对方。**不要**为了「省一个模块」把它们并在一个
 * `routeKey` 下：那样任一侧的 `NOT_HANDLED` 都会落到另一侧的兜底上。
 */
export function deptRouteApp(
  read: DeptReadService,
  write: DeptTreeWriteService,
  /**
   * 通用 CRUD 写侧五个端点（`create` / `upsert` / `update` / `delete` /
   * `delete-list`）。与树写侧分成两个服务：前者是平台通用实现
   * `PersistentCrudOperations` 的翻译（含低代码契约校验），后者是
   * `DepartmentServiceImpl` 里手写的树操作，两者的钩子与次序都不同。
   */
  crud?: DeptWriteService,
): RouteApp<HttpContext> {
  /**
   * 六个别名共用一份实现。
   *
   * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS` 里的同一个 lambda，
   * 手抄之后「改了一处漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。
   * `app.routes` 反查出来的仍然是六条独立路由（Elysia 按 `(方法, 完整路径)` 登记），
   * 所以对外的端点表与手写完全一致。
   */
  const installSimpleListAliases = (app: AnyElysia): AnyElysia => {
    let configured = app
    for (const alias of DEPT_SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ request, context }) =>
        read.findSimpleList(deptConditionsOf(searchParamsOf(request)), tenantOf(context)),
      { detail: crudDetailOf(DEPT_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  return defineRouteApp<HttpContext>(
    DEPT_ROUTE_KEY,
    (app) =>
      installSimpleListAliases(app)
        .get('/page', ({ request, context }) => {
          const query = searchParamsOf(request)
          // 三个委托参数先解析（重复键 → 400），再解析条件 —— 顺序是契约：
          // 实测 `?pageNo=abc&status=abc` 报 `pageNo`、`?status=abc&pageSize=abc`
          // 报 `pageSize`，而 `?pageSize=-2&status=abc` 报 `status`
          // （条件在 service 里、`pageSize<-1` 的判定在条件之后）。
          const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
            ?? DEFAULT_PAGE_NO
          const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
            ?? DEFAULT_PAGE_SIZE
          return read.findPage(
            pageNo,
            pageSize,
            deptConditionsOf(query),
            tenantOf(context),
          )
        }, { detail: crudDetailOf(DEPT_META, 'PAGE') })
        .get('/get', ({ request, context }) =>
          read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
            tenantOf(context),
          ), { detail: crudDetailOf(DEPT_META, 'GET') })
        .get('/tree', ({ request, context }) =>
          // `keyword` 是「剪枝」不是过滤，空白等于没给（service 里判）。
          read.findTree(
            legacySingleParameter(searchParamsOf(request), 'keyword'),
            tenantOf(context),
          ), { detail: { summary: '查询部门树', tags: [DEPT_META.tag] } })
        .get('/breadcrumb', ({ request, context }) =>
          read.findBreadcrumb(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'nodeId'), 'nodeId'),
            tenantOf(context),
          ), { detail: { summary: '查询部门面包屑', tags: [DEPT_META.tag] } })
        // `POST list-by-condition` 是**读**（`receiveText()` 路径）。
        //
        // 鉴权在解析请求体**之前**：无令牌打 `POST` 带坏 JSON 回 401 而不是 400
        // （182 实测），否则错误文案会泄露「这个端点存在」。适配器已经拦过一次，
        // 这里是与 role 一致的**兜底** —— 功能包的用例会直接调 `handle`。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition(deptConditionBody(rawBody), tenantOf(context))
        }, { detail: crudDetailOf(DEPT_META, 'LIST_BY_CONDITION') })
        // 两个手写树写端点，走 `receive<T>()` 路径（只认 `application/json`）。
        // 次序与 role 的写侧一致：**先过鉴权，再解析请求体**。
        .put('/change-parent', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return write.changeParent(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '调整部门父节点', tags: [DEPT_META.tag] } })
        .put('/move', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return write.move(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '移动部门节点', tags: [DEPT_META.tag] } })
        // 通用 CRUD 写侧：`receiveText()` 通道（**不看** `Content-Type`，
        // 空体/坏 JSON/字面量 `null` 一律 400），与上面两条 `receive<T>()`
        // 不是同一条路径 —— 见 `dept-write.ts` 第九节。
        //
        // 次序与 role 一致：**先鉴权，再解析请求体**。无令牌打 `POST /create`
        // 带坏 JSON 在 JVM 上是 401（不是 400），否则错误文案会泄露「端点存在」。
        .post('/create', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireCrudWrite(crud).create(context, receiveDeptWriteBody(rawBody))
        }, { detail: crudDetailOf(DEPT_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireCrudWrite(crud).upsert(context, receiveDeptWriteBody(rawBody))
        }, { detail: crudDetailOf(DEPT_META, 'UPSERT') })
        .put('/update', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireCrudWrite(crud).update(context, receiveDeptWriteBody(rawBody))
        }, { detail: crudDetailOf(DEPT_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return requireCrudWrite(crud).delete(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(DEPT_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return requireCrudWrite(crud).deleteList(
            context,
            legacyIdentifiers(searchParamsOf(request), 'ids'),
          )
        }, { detail: crudDetailOf(DEPT_META, 'DELETE_LIST') }),
  )
}

const DEPT_ROUTE_KEY = '/system/dept'

/**
 * 接口文档元数据：`displayName` 进每条的 `summary`（「新建部门」），`tag` 进分栏。
 *
 * 与 `/system/post` 的 `POST_META` 同一形状 —— 动作词表只有一份，在
 * `system-api/backend/legacy-routes.ts` 的 `crudDetailOf` 里；这里只给「对象名」。
 */
const DEPT_META: LegacyCrudMetadata = { displayName: '部门', tag: '部门' }

/**
 * 通用 CRUD 写侧的服务实例。
 *
 * 声明成可选参数而不是必填：功能包的 `dept-role-route.test.ts` 只测读侧与树写侧的
 * 路由形状，不必为了「构造得出实例」去造一个真库。缺省时那五条路由**仍然存在**
 * （`app.routes` 反查得到），只是调用即抛 —— 那比「路由悄悄消失」好：
 * 后者会让匿名探测靠 404/401 的差别把端点表读出来。
 */
function requireCrudWrite(crud: DeptWriteService | undefined): DeptWriteService {
  if (crud === undefined) {
    throw new Error('部门通用 CRUD 写侧未装配：请在 deptRouteApp 传入 DeptWriteService')
  }
  return crud
}

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，**相对** `DEPT_ROUTE_KEY`。
 *
 * 改成相对路径是本轮 `new Elysia()` 改造的直接结果：`defineRouteApp` 建实例时
 * 已经带了 `prefix: routeKey`，注册用相对路径、`app.routes` 反查出来是绝对路径。
 *
 * 旧实现是手写模块，`handle` 拿到的是**绝对** path，所以必须自己把别名拼成绝对
 * 再比较 —— 一旦忘了拼就全部静默不命中（`system-foundation` 与 `/system/menu`
 * 都在这个坑上踩过一次）。现在这个坑从结构上消失了：没有第二份绝对路径。
 */
const DEPT_SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple', '/list-by-condition',
]

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * 处理器里取 `URLSearchParams`。
 *
 * 不用 Elysia 的 `query` 对象：旧协议对**重复键**有硬语义
 * （`legacySingleParameter` 在 `?pageNo=2&pageNo=1` 时抛 400，`legacyFirstParameter`
 * 则在 `?sort=1&sort=2` 时取第一个），而 Elysia 的 query 对象在重复键时给数组 ——
 * 「出现了几次」在它上面只能靠 `Array.isArray` 间接推断，且 `?a` 与 `?a=` 都给空串，
 * 分不出「键存在但值为空」与「键不存在」这两条在旧协议里结果不同的形状。
 *
 * `request.url` 里的原始串是唯一无损来源，`defineRouteApp` 已保证它未被重新编码。
 */
function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * 本次调用实际访问的租户；两者都没有时是 `null`。
 *
 * `context` 可能整个缺失（功能包的用例直接调 `handle` 时只传一部分字段），
 * `visitTenantIdOf` 对 `undefined` 与 `null` 一视同仁。
 */
function tenantOf(context: HttpContext | undefined): number | null {
  return visitTenantIdOf(context ?? {})
}

/**
 * 把 `queryFields` 的八个参数原样带出去。
 *
 * **不在这里解析**：`values()` 的逗号切分、`name[]` 回退与「丢空段」都在 service 里，
 * 与 Kotlin `crudQueryConditions` → `values()` 的同一顺序。这里若先 `?? undefined`
 * 把空串压没，`?status=`（等于没给）与 `?status=,`（也等于没给）就分不出来了 ——
 * 它们碰巧结果相同，但 `?status=,0` 必须按 `0` 过滤，压掉就变成不过滤。
 *
 * **取第一个而不是最后一个**：Kotlin 用
 * `request.queryParameters.entries().associate { … }`，同键多次时后覆盖前 ——
 * 净效果是第一个（`values()` 再 `firstOrNull()`）。实测
 * `?sort=1&sort=2` 按 1、`?leafFlag=false&leafFlag=true` 按 false。
 */
function deptConditionsOf(query: URLSearchParams): DeptConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const { parameter } of DEPT_QUERY_PARAMETERS) {
    const value = legacyFirstParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
    // `name[]` 是 Kotlin `values()` 的第二候选，同样只取第一个。
    const bracketed = legacyFirstParameter(query, `${parameter}[]`)
    if (bracketed !== null) {
      conditions[`${parameter}[]`] = [bracketed]
    }
  }
  return conditions
}

/**
 * `queryFields` 的八个参数名，与契约 `MODEL:systemDept` 逐字一致。
 *
 * `pageNo` / `pageSize` **不在**这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从
 * 条件里排除（`page` 专属），六个别名上它们被完全忽略（实测
 * `?pageNo=abc&pageSize=abc` 在 `/list` 上回 12 行、不报错）。
 */
const DEPT_QUERY_PARAMETERS: readonly { readonly parameter: string }[] = [
  { parameter: 'email' },
  { parameter: 'leafFlag' },
  { parameter: 'name' },
  { parameter: 'parentId' },
  { parameter: 'personInChargeId' },
  { parameter: 'phone' },
  { parameter: 'sort' },
  { parameter: 'status' },
]

/**
 * 把 `queryFields` 的十二个参数原样带出去。
 *
 * **不在这里解析**：`values()` 的逗号切分、`name[]` 回退与「丢空段」都在 service 里，
 * 与 Kotlin `crudQueryConditions` → `values()` 的同一顺序。这里若先 `?? undefined`
 * 把空串压没，`?status=`（等于没给）与 `?status=,`（也等于没给）就分不出来了 ——
 * 它们碰巧结果相同，但 `?status=,0` 必须按 `0` 过滤，压掉就变成不过滤。
 *
 * **取第一个而不是最后一个**：Kotlin 用
 * `request.queryParameters.entries().associate { … }`，同键多次时后覆盖前 ——
 * 净效果是第一个（`values()` 再 `firstOrNull()`）。182 实测 `pv58`：
 * `?name=a&name=b` 回 44 行、不报错。
 */
function menuConditionsOf(query: URLSearchParams): MenuConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const parameter of MENU_QUERY_PARAMETERS) {
    const value = legacyFirstParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
    // `name[]` 是 Kotlin `values()` 的第二候选，同样只取第一个。
    const bracketed = legacyFirstParameter(query, `${parameter}[]`)
    if (bracketed !== null) {
      conditions[`${parameter}[]`] = [bracketed]
    }
  }
  return conditions
}

/**
 * `queryFields` 的十二个参数名，与契约 `MODEL:systemMenu` 逐字一致。
 *
 * `pageNo` / `pageSize` **不在**这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从
 * 条件里排除（`page` 专属）。
 */
const MENU_QUERY_PARAMETERS: readonly string[] = [
  'alwaysShow',
  'component',
  'componentName',
  'icon',
  'keepAlive',
  'name',
  'parentId',
  'path',
  'permission',
  'sort',
  'type',
  'visible',
]

/** `POST /system/menu/list-by-condition` 的请求体（`receiveText()` 通道，宽松）。 */
function menuConditionBody(rawBody: string): Readonly<Record<string, unknown>> {
  return receiveTextBody(rawBody)
}

/**
 * 读 `change-parent` / `move` 的请求体（两个 `call.receive<T>()` 端点）。
 *
 * **不能用 `jsonObjectBody`**：那条给的是 `JSON 格式非法` / `请求必须是 JSON 对象`
 * 两句，而 `receive<T>()` 这条路径的失败在 JVM 上**只有一句**
 * `请求体缺失、格式错误或 Content-Type 不受支持`（`PlatformWeb.kt` 把
 * `ContentTransformationException` 统一翻成它）。
 *
 * 182 干净库实测（`wp-body.py`，两个端点逐条同结果）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | 空体 / 全空白 | 那一句 |
 * | 截断 JSON（`{"nodeId":`） | 那一句 |
 * | 尾随垃圾（`{"nodeId":105}x`） | 那一句 |
 * | 字面量 `null` | **那一句**（不是「不带条件」—— 与 `list-by-condition` 相反） |
 * | `[]` / `123` / `"str"` / `true` | 那一句 |
 * | `{}`（缺必填键） | 那一句（必填键由服务层按同文案再判一次） |
 * | `content-type: text/plain` + 合法 JSON 体 | **那一句** |
 *
 * 最后一行是这条路径与 `list-by-condition` 的第二个反例：那边 `receiveText()`
 * 完全不看 Content-Type，这边 `receive<T>()` 只认 JSON。
 *
 * 但它**不做字段校验** —— 「形状对、字段缺」由 `DeptTreeWriteService` 的
 * `requiredLongOf` / `requiredTextOf` 报同一句，那是 Jackson 构造 DTO 的阶段。
 *
 * ## 判据实现放在平台层
 *
 * 上面这张表的每一行都只依赖于「原字节 + Content-Type」，与 dept 无关；
 * `system/area` 的两个端点用的是**完全相同**的 `receive<T>()` 形态。
 * 四处各写一份必然分叉，而「哪个端点回哪句文案」是前端按文案分支的地方，
 * 所以实现收敛到 `@zjarlin/platform-http/backend` 的 `receiveJsonBody`，
 * 这里只留这张表作为它的实测依据。
 */
/**
 * 读 `POST list-by-condition` 的请求体。
 *
 * 判据由 `@zjarlin/platform-http/backend` 的 `receiveTextBody` 提供，三个模块
 * （dept / role / foundation）共用同一份 —— 这一层只留实测表作为依据：
 *
 * - 空体、空白体、`null` → `{}`（无条件，`ORDER BY id DESC`）；
 * - 非对象（`[]` / `123` / `"str"` / `true`）→ 400 `请求必须是 JSON 对象`；
 * - 坏 JSON（尾随垃圾、截断）→ 400 `JSON 格式非法`；
 * - **Content-Type 不参与判定**（`text/plain` 与完全不带都能正常读）。
 *
 * 四条都与 `receive<T>()` 那条路径（{@link receiveJsonBody}）**相反**，
 * 不要因为「都是读 JSON」就把两个函数合成一个。
 */
function deptConditionBody(rawBody: string): Readonly<Record<string, unknown>> {
  return receiveTextBody(rawBody)
}

/**
 * `/system/role` 的旧协议路由。
 *
 * **两半都装**：
 *
 * - 读侧：六个 `SIMPLE_LIST` 别名（含 GET 版 `list-by-condition`）、`page`、`get`、
 *   `POST list-by-condition` → {@link RoleReadService}；
 * - 写侧：`create` / `upsert` / `update` / `delete` / `delete-list` →
 *   {@link RoleWriteService}（`RoleServiceImpl` 的逐条翻译，含超管保护、业务码与
 *   `menus` 三态；细节在那个文件的头部）。
 *
 * 仍然**没有** Excel（`export-excel` / `get-import-template` / `import`）：
 * 那三条在 182 上与写侧一样是已注册的（匿名 401），但实现要走 POI 层的导入导出，
 * 与角色语义无关，属于独立一轮工作。它们继续回 `NOT_HANDLED` → 404
 * `请求地址不存在`，台账已记账。
 *
 * ## 两个入口的参数语义**不一样**，这是最容易写错的一处
 *
 * | 入口 | 参数读法 | 重复键 | 空串 |
 * | --- | --- | --- | --- |
 * | 六个别名（`queryFields`） | `queryParameters.entries().associate{…}` + `values()` | **取第一个，不报错** | 等于没给 |
 * | `page`（`toRolePageQuery()`） | `val x: T? by call.queryParameters` | **400 `请求参数 x 格式错误`** | `name`/`code` 等于没给；`status`/`pageNo`/`pageSize` 是 **400** |
 *
 * 实测：`/system/role/list?status=0&status=1` 按 `0` 过滤回 `[]`，而
 * `/system/role/page?pageNo=1&pageNo=2` 是 400；`/system/role/list?status=` 回全 4 行，
 * 而 `/system/role/page?status=` 是 400 `请求参数 status 格式错误`。
 * 所以别名用 `legacyFirstParameter`、`page` 用 `legacySingleParameter` —— 两个函数
 * 并存就是为这两条路径，不要统一。
 *
 * ## `page` 的参数**解析顺序**也是契约
 *
 * `toRolePageQuery()` 逐行委托：`createTime` → `name` → `code` → `status` →
 * `pageNo` → `pageSize`。两处都非法时先出现的先报错，实测
 * `?createTime=bad&name=x&name=y` 报 `createTime`（哪怕 `name` 重复也该报 name）、
 * `?name=x&name=y&status=abc` 报 `name`、`?status=abc&pageNo=abc` 报 `status`、
 * `?status=0,1&sort=abc` 报 `status`（`0,1` 不是 Int）。所以这里的求值顺序
 * 必须与 Kotlin 一致，**不能**为了「先拿到分页参数」把它提到前面。
 *
 * ## 三段次序由适配器保证，本模块只补兜底
 *
 * 次序是 **路由匹配 → 鉴权 → 参数解析**。182 上逐条探过（全是匿名请求 ——
 * 只有匿名响应才能看出「哪一段先跑」）：
 *
 * | 请求 | JVM | 说明 |
 * | --- | --- | --- |
 * | `GET /system/role/no-such` | 404 | 路由没命中，拦截器根本没跑 |
 * | `GET /system/role/tree` | 404 | role 契约没有 `TREE` 能力 |
 * | `GET /system/role/list?status=abc` | 401 | 路由命中，鉴权先于参数 |
 * | `POST /system/role/create` | 401 | 写侧**已注册**，只是 TS 还没实现 |
 * | `GET /system/role/create` | 405 空体 | 路径存在、方法不对 |
 *
 * 一开始把 `requirePrincipal` 放在函数**第一句**，于是 `/no-such` 匿名也回 401 ——
 * 与 JVM 的 404 不符。错在把「鉴权在路由之前」当成了结论：Ktor 里
 * `RestPermissionAuthorization` 挂的是 `AuthenticationChecked`，发生在**路由树
 * 选中叶子之后**。
 *
 * 第一段（路由匹配、405/404 分流）现在由适配器按下面的 `routes` 表完成。
 * 搬上去的理由不是「更整齐」：`POST /system/role/create` 这类**未实现**的写侧
 * 也必须先被 401 挡住；若让 `handle` 自己先返回 `NOT_HANDLED`，适配器只能看到
 * 「没命中」，于是匿名探测靠 401/404 的差别就能把端点表读出来。
 */
export function roleRouteApp(
  read: RoleReadService,
  write: RoleWriteService,
  /**
   * Excel 三端点（`export-excel` / `get-import-template` / `import`）。
   *
   * 可选形参只为**单元用例**（只测读侧/写侧端点形状时不必造真库与契约）。
   * 容器里它由 `RoleController` 注入（`@inject(RoleExcelService)`），没有
   * 「缺一个」的正当情形 —— 缺省时三条路由**仍在表里**，调用即抛，见
   * {@link requireExcel}。与 `deptRouteApp(crud?)` 同一手法。
   */
  excel?: RoleExcelService,
): RouteApp<HttpContext> {
  /**
   * 六个 `SIMPLE_LIST` 别名，**相对**路径（`defineRouteApp` 已带前缀）。
   *
   * 其中 `list-by-condition` 是 **GET** 版，与下面那个 POST 同路径不同方法 ——
   * 两者在 Elysia 里是两条独立路由（按 `(方法, 完整路径)` 登记），不存在
   * 「POST 那条把 GET 吃掉」的问题。旧实现靠 `handle` 里的分支顺序保证这件事，
   * 现在从结构上消失了。
   */
  const installSimpleListAliases = (app: AnyElysia): AnyElysia => {
    let configured = app
    for (const alias of ROLE_SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ request, context }) => {
        // ① 鉴权：适配器已经按路由表匹配过、并按 `anonymous` 收过主体。这里保留
        // 一次兜底判断 —— 功能包的用例直接调 `handle`（不经过适配器），
        // 不能靠上游保证「一定先过了鉴权」。
        requireLegacyPrincipal(context)
        return read.findSimpleList(roleConditionsOf(searchParamsOf(request)), tenantOf(context))
      }, { detail: crudDetailOf(ROLE_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  return defineRouteApp<HttpContext>(
    ROLE_ROUTE_KEY,
    (app) =>
      installSimpleListAliases(app)
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // ⚠️ 四条 `const` 的顺序就是 `toRolePageQuery()` 的解析顺序，**不要**把它们
          // 内联进下面的调用：JS 的实参求值顺序是从左到右，而 `findPage(pageNo,
          // pageSize, query)` 的形参顺序是分页在前。内联之后 `?createTime=bad&pageNo=abc`
          // 会报 `pageNo`，而 JVM 报 `createTime` —— 这类分叉在正常输入下永远看不见。
          const pageQuery = rolePageQueryOf(query)
          const pageNo = rolePageNoOf(query)
          const pageSize = rolePageSizeOf(query)
          return read.findPage(pageNo, pageSize, pageQuery, tenantOf(context))
        }, { detail: crudDetailOf(ROLE_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
            tenantOf(context),
          )
        }, { detail: crudDetailOf(ROLE_META, 'GET') })
        // `POST list-by-condition` 是**读**（`receiveText()` 路径）。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition(roleConditionBody(rawBody), tenantOf(context))
        }, { detail: crudDetailOf(ROLE_META, 'LIST_BY_CONDITION') })
        // ③ 写侧：先鉴权，再读请求体。无令牌打 `POST /create` 带坏 JSON 在 JVM 上
        // 是 401（182 实测），而不是 400 —— 否则错误文案泄露「这个端点存在」。
        //
        // 请求体走 `receive<SystemRole>()`（`SystemRoleController.kt` 逐条可见），
        // 所以判据是 {@link receiveJsonBody}，不是宽容的 `receiveTextBody`。
        .post('/create', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return write.create(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(ROLE_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return write.upsert(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(ROLE_META, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return write.update(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(ROLE_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return write.delete(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(ROLE_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return write.deleteList(context, legacyIdentifiers(searchParamsOf(request), 'ids'))
        }, { detail: crudDetailOf(ROLE_META, 'DELETE_LIST') })
        // ③ Excel 三端点。两条是**二进制响应**（`rawResponse`），一条是**原始字节
        // 请求体**（`rawBody`）—— 四个开关里两个各自只出现一次。
        //
        // 语义全部在平台层（`@zjarlin/system-api/backend` 的 `excel/`）：这里只做
        // 「HTTP → 那层的入参」的翻译，逐条与 `/system/post` 的同名端点相同。
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requireLegacyPrincipal(context)
            const file = await requireExcel(excel).export(
              excelExportConditionsOf(searchParamsOf(request)),
              tenantOf(context),
            )
            return excelFileResponse(file)
          },
          { detail: { ...excelDetailOf(ROLE_META, 'EXPORT'), rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requireLegacyPrincipal(context)
            return excelFileResponse(await requireExcel(excel).importTemplate())
          },
          { detail: { ...excelDetailOf(ROLE_META, 'TEMPLATE'), rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requireLegacyPrincipal(context)
            const upload = excelUploadOf(rawBytes, request)
            // `ExcelValidationError` → 400（其余异常照旧 500）：见
            // `withExcelValidation` 的文件头。不翻的话「表头不匹配 / 缺必填 /
            // 强转失败 / 解析失败」会一路冒成 `500 服务器内部错误`，
            // 而 JVM 是 400 加一句具体文案。
            return await withExcelValidation(
              () => requireExcel(excel).import(upload.bytes, upload.updateSupport, context),
            )
          },
          { detail: { ...excelDetailOf(ROLE_META, 'IMPORT'), rawBody: true } },
        ),
  )
}

const ROLE_ROUTE_KEY = '/system/role'

/** 接口文档元数据：`summary` = 动作 + 「角色」，分栏只有一个词。 */
const ROLE_META: LegacyCrudMetadata = { displayName: '角色', tag: '角色' }

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，**相对** `ROLE_ROUTE_KEY`。
 *
 * 六条而不是五条：`list-by-condition` **同时**是 GET 别名与 POST 端点
 * （`CrudController.SIMPLE_LIST_PATHS` 里它就在列表里）。它出现在两处不是笔误 ——
 * 在 Elysia 里它们是两条独立路由（方法不同），所以不需要任何顺序豁免。
 */
const ROLE_SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple', '/list-by-condition',
]

/**
 * 角色的 Excel 能力是**全开**的（契约 `MODEL:systemRole.excel` 的
 * `exportEnabled` + `importEnabled`）。
 *
 * 与部门不同：部门三个路径在 JVM 上四个方法全 404（没有 `ExcelController`），
 * 角色与岗位则有 —— 匿名矩阵里这三条必须是 `200|401` 而不是 `404|404`。
 *
 * 这三条**曾经**在这个文件里叫 `roleExcelReserved()`（`NOT_HANDLED` → 404
 * `请求地址不存在`）。现在是真实现：`mergeRoutes` 的判据是「已实现的端点不能再
 * 列进 `reserved`」，两边同时改才不留清单。
 */
export const ROLE_EXCEL_ROUTE_SPECS: readonly LegacyRouteSpec[] = crudRouteSpecs(ROLE_ROUTE_KEY, {
  operations: [],
  excel: { exportEnabled: true, importEnabled: true },
  metadata: ROLE_META,
})

/** Excel 服务实例；缺省是**装配事故**，不是「这条端点不存在」。 */
function requireExcel(excel: RoleExcelService | undefined): RoleExcelService {
  if (excel === undefined) {
    throw new Error('角色 Excel 能力未装配：请在 roleRouteApp 传入 RoleExcelService')
  }
  return excel
}

/** `CrudController` 的 `pageNo ?: 1` / `toRolePageQuery()` 的 `DEFAULT_ROLE_PAGE_SIZE = 10`。 */
const ROLE_DEFAULT_PAGE_NO = 1
const ROLE_DEFAULT_PAGE_SIZE = 10

/**
 * 六个别名的七个条件参数，与契约 `MODEL:systemRole` 逐字一致。
 *
 * `pageNo` / `pageSize` **不在**这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从
 * 条件里排除（`page` 专属），六个别名上它们被完全忽略（实测
 * `?pageNo=abc&pageSize=abc` 在 `/list` 上回 4 行、不报错）。
 */
const ROLE_QUERY_PARAMETERS: readonly string[] = [
  'code',
  'dataScope',
  'name',
  'remark',
  'sort',
  'status',
  'type',
]

/**
 * 六个别名的条件：**每个参数取第一个出现的值**，`name[]` 作为第二候选。
 *
 * 不做逗号切分 —— 那是 service 里 `values()` 的事（`?status=0,1` 按 `0` 过滤），
 * 放到这里会让「逗号切分」与「重复键取第一个」两条规则各实现一遍。
 */
function roleConditionsOf(query: URLSearchParams): RoleConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const parameter of ROLE_QUERY_PARAMETERS) {
    const value = legacyFirstParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
    // `name[]` 是 Kotlin `values()` 的第二候选，同样只取第一个。
    const bracketed = legacyFirstParameter(query, `${parameter}[]`)
    if (bracketed !== null) {
      conditions[`${parameter}[]`] = [bracketed]
    }
  }
  return conditions
}

/**
 * `page` 的四组条件（`createTime` / `name` / `code` / `status`）。
 *
 * **求值顺序是契约**：`createTime` 最先、`status` 最后，与 `toRolePageQuery()`
 * 的逐行委托一致。写成「先构造对象再逐个赋值」会让顺序依赖属性书写顺序，
 * 而 JS 对象字面量的求值顺序恰好是书写顺序 —— 但那是**巧合**，不是保证：
 * 有人把 `status` 挪到 `createTime` 上面就静默改了错误优先级。
 * 所以这里用显式 `const` 逐条求值。
 */
function rolePageQueryOf(query: URLSearchParams): RolePageQuery {
  const createTime = queryDateTimeRange(query, 'createTime')
  const name = legacySingleParameter(query, 'name')
  const code = legacySingleParameter(query, 'code')
  const status = legacyOptionalInt(legacySingleParameter(query, 'status'), 'status')
  return {
    name,
    code,
    status,
    createTimeStart: createTime[0] ?? null,
    createTimeEnd: createTime[1] ?? null,
  }
}

/** `toRolePageQuery()` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function rolePageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
    ?? ROLE_DEFAULT_PAGE_NO
}

/**
 * `toRolePageQuery()` 的 `pageSize ?: DEFAULT_ROLE_PAGE_SIZE`。
 *
 * 单独一个函数是为了让它**排在** {@link rolePageQueryOf} 之后求值：Kotlin 里
 * `pageNo` / `pageSize` 在 `status` 之后解析，实测 `?status=abc&pageSize=abc`
 * 报 `status`。若把两个分页参数提到前面，这一条会变成报 `pageSize`。
 */
function rolePageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
    ?? ROLE_DEFAULT_PAGE_SIZE
}

/**
 * 读 `POST list-by-condition` 的请求体（`receiveText()` 路径）。
 *
 * 与部门那份**逐字相同**，判据在 `@zjarlin/platform-http/backend` 的
 * {@link receiveTextBody}。上一版把两份各写一遍，理由是「将来一边改成
 * `receive<T>()` 另一边保持 `receiveText()`，共享会让两条一起变」——
 * 但那个担心指错了层：**分叉的是「哪条端点用哪个判据」，不是「判据怎么实现」**。
 * 判据本身由 Kotlin 的 `receiveText()` / `receive<T>()` 两个基础函数决定，
 * 与端点无关；各抄一份只会让修文案时漏掉一处。
 *
 * 这里保留一个转发函数而不是直接调 `receiveTextBody`，是为了让上面那张实测表
 * 还挂在「role 的这条端点」上 —— 将来 role 改成 `receive<T>()` 时，改的是这个
 * 函数体（换成 `receiveJsonBody`），而不是要去翻三个模块的调用点。
 */
function roleConditionBody(rawBody: string): Readonly<Record<string, unknown>> {
  return receiveTextBody(rawBody)
}

/**
 * 写侧三个端点的请求体判据说明。
 *
 * `SystemRoleController.kt` 的 `create` / `upsert` / `update` 三处都是
 * `call.receive<SystemRole>()`，所以判据是严格的 `receiveJsonBody`
 * （只认 `application/json`、字面量 `null` 也拒），**不是**宽松的
 * `receiveTextBody`。两者对同一个请求体给不同结果，见那两个函数的对照表。
 *
 * 不在这里再包一层转发函数：判据已经完全由平台层的一个函数表达，
 * 中间那层只会让人以为「这里有 role 专属逻辑」。
 */

/**
 * `SIMPLE_LIST_PATHS` 的**菜单**别名。
 *
 * JVM 上菜单只有 `simple-list` 与 `list-all-simple` 两个名字，**没有**
 * `list` / `list-all` / `list-simple`（`pv42` 附近逐条探过：那三条是 404，不是
 * 「回空集」）。而 `list` 这个名字在菜单上被 `MenuServiceImpl.findList` 占着，
 * 与部门/角色那边「`list` 是个 SIMPLE_LIST 别名」**完全不同** ——
 * 复制部门那六条会让 `GET /system/menu/list` 变成精简形状。
 */
const MENU_SIMPLE_LIST_ALIASES: readonly string[] = ['/simple-list', '/list-all-simple']

/**
 * `/system/menu` 的旧协议路由。
 *
 * 三半都在这里：
 *
 * - **目录元数据**（`metadata/{sync,exists,reset}`）→ `MenuCatalogApi`，对应
 *   Kotlin `SystemMenuController` 里后加的那三段。
 * - **读侧**（`list` / `simple-list` / `list-all-simple` / `tree` / `breadcrumb` /
 *   `page` / `get` / `POST list-by-condition`）→ `MenuReadService`，对应
 *   `MenuServiceImpl` 的五个读方法 + `PersistentCrudOperations` 的三个读方法
 *   + `MenuHierarchy.kt`。
 * - **写侧**：通用 CRUD 五条 → `MenuWriteService`（`PersistentCrudOperations`
 *   的逐条翻译 + `MenuOverrides` 的 `record` 钩子），树操作两条 →
 *   `MenuTreeWriteService`（`MenuServiceImpl.{changeParent,move}`）。
 *
 * ## `GET /list-by-condition` 是 405，且必须留在预留表里
 *
 * JVM 上 `POST list-by-condition` 已注册，所以那条**静态路径**在路由树里存在、
 * `GET` 落到「路径存在、方法不对」→ **405** 而不是 404。这与
 * `DELETE /runtime-crud/orders/page`（动态段没有 `DELETE` 叶子 → 404）是同一套
 * 规则的两个方向。所以这里仍留一条 `{ method: 'POST', path: … }` 在 `reserved`
 * 里 —— 它不是「未实现」，而是「让 GET 走 405 而不是 404」。
 *
 * ## 写侧的服务是可选参数
 *
 * 与 `deptRouteApp` 同一个理由：功能包的 `route.test.ts` 只测读侧与目录元数据的
 * 路由形状，不必为了「构造得出实例」去造一个真库。缺省时那十条路由**仍然存在**
 * （`app.routes` 反查得到），只是调用即抛 —— 那比「路由悄悄消失」好：后者会让
 * 匿名探测靠 404/401 的差别把端点表读出来。
 */
export function menuRouteApp(
  read: MenuReadService,
  catalog: MenuCatalogApi,
  write?: MenuWriteService,
  treeWrite?: MenuTreeWriteService,
): RouteApp<HttpContext> {
  /** 两个 `SIMPLE_LIST` 别名共用一份实现（Kotlin 两处都是 `findSimpleList()`）。 */
  const installSimpleListAliases = (app: AnyElysia): AnyElysia => {
    let configured = app
    for (const alias of MENU_SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, () => read.findSimpleList(),
        { detail: crudDetailOf(MENU_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  return defineRouteApp<HttpContext>(
    MENU_ROUTE_KEY,
    (app) =>
      installSimpleListAliases(app)
        // ---- 目录元数据：只有这三段要求 `super_admin` ----
        //
        // 鉴权在解析请求体**之前**：非管理员不该触发一次 JSON 解析，更不该借
        // 错误文案差异（`请求体缺失…` vs `只有平台管理员…`）判断出「这个端点存在、
        // 只是我没权限」之外的任何东西。
        .post('/metadata/sync', ({ context, rawBody, request }) => {
          requireCatalogInstaller(context)
          return catalog.synchronize(
            catalogBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '同步菜单目录元数据', tags: [MENU_META.tag] } })
        .get('/metadata/exists', ({ context, request }) => {
          requireCatalogInstaller(context)
          return catalog.hasDefaults(menuIdOf(searchParamsOf(request).get('id')))
        }, { detail: { summary: '查询菜单目录是否有默认元数据', tags: [MENU_META.tag] } })
        .put('/metadata/reset', ({ context, request }) => {
          requireCatalogInstaller(context)
          return catalog.reset(menuIdOf(searchParamsOf(request).get('id')))
        }, { detail: { summary: '重置菜单目录元数据', tags: [MENU_META.tag] } })
        // ---- 读侧 ----
        //
        // 不要求 `super_admin`：这些都是「登录后当前用户能看什么」，准入由
        // `get-permission-info` 的菜单集合与本文件之外的鉴权层决定，Kotlin 侧
        // 也没有给它们加角色门（只有 `metadata/*` 有）。
        .get('/list', ({ request }) => read.findList(menuListQueryOf(searchParamsOf(request))),
          { detail: { summary: '查询菜单列表（含隐藏项）', tags: [MENU_META.tag] } })
        .get('/tree', ({ request }) =>
          read.findTree(legacySingleParameter(searchParamsOf(request), 'keyword')),
        { detail: { summary: '查询菜单树', tags: [MENU_META.tag] } })
        .get('/breadcrumb', ({ request }) =>
          // `nodeId` 缺失 → `请求参数 nodeId 不能为空`；非整数 → `… 格式错误`。
          // 用 `legacyIdentifier` 是因为它与 Kotlin `val nodeId: Long by call.queryParameters`
          // 的三种边界（缺、空串、非数字）逐条对齐；返回的是十进制字符串。
          read.findBreadcrumb(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'nodeId'), 'nodeId'),
          ), { detail: { summary: '查询菜单面包屑', tags: [MENU_META.tag] } })
        .get('/page', ({ request }) => {
          const query = searchParamsOf(request)
          // 三个委托参数先解析（重复键 → 400），再解析条件 —— 顺序是契约：
          // 实测 `?pageNo=abc&status=abc` 报 `pageNo`、`?pageSize=-2&status=abc`
          // 报 `status`（条件在 service 里、`pageSize<-1` 的判定在条件之后）。
          const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
            ?? DEFAULT_PAGE_NO
          const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
            ?? DEFAULT_PAGE_SIZE
          return read.findPage(pageNo, pageSize, menuConditionsOf(query))
        }, { detail: crudDetailOf(MENU_META, 'PAGE') })
        .get('/get', ({ request }) =>
          read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          ), { detail: crudDetailOf(MENU_META, 'GET') })
        // `POST list-by-condition` 是**读**（`receiveText()` 路径）。
        //
        // 鉴权在解析请求体**之前**：无令牌打 `POST` 带坏 JSON 回 401 而不是 400
        // （182 实测），否则错误文案会泄露「这个端点存在」。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition(menuConditionBody(rawBody))
        }, { detail: crudDetailOf(MENU_META, 'LIST_BY_CONDITION') })
        // ---- 写侧：两个手写树操作（`call.receive<T>()` 通道）----
        //
        // 次序与 role / dept 一致：**先过鉴权，再解析请求体**。
        .put('/change-parent', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return requireTreeWrite(treeWrite).changeParent(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '调整菜单父节点', tags: [MENU_META.tag] } })
        .put('/move', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return requireTreeWrite(treeWrite).move(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '移动菜单节点', tags: [MENU_META.tag] } })
        // ---- 写侧：通用 CRUD 五条（`receiveText()` 通道）----
        //
        // **不看** `Content-Type`，空体/坏 JSON/字面量 `null` 一律 400，与上面两条
        // `receive<T>()` 不是同一条路径 —— 见 `menu-write.ts` 第十节。
        .post('/create', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireMenuCrudWrite(write).create(context, receiveMenuWriteBody(rawBody))
        }, { detail: crudDetailOf(MENU_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireMenuCrudWrite(write).upsert(context, receiveMenuWriteBody(rawBody))
        }, { detail: crudDetailOf(MENU_META, 'UPSERT') })
        .put('/update', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return requireMenuCrudWrite(write).update(context, receiveMenuWriteBody(rawBody))
        }, { detail: crudDetailOf(MENU_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return requireMenuCrudWrite(write).delete(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(MENU_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return requireMenuCrudWrite(write).deleteList(
            context,
            legacyIdentifiers(searchParamsOf(request), 'ids'),
          )
        }, { detail: crudDetailOf(MENU_META, 'DELETE_LIST') }),
    /**
     * **没有预留项**：菜单的十二条端点全部真实注册了。
     *
     * 三处「看起来该有却没有」的路径在 JVM 上本来就缺席，180+ 次探针逐方法确认过：
     *
     * | 路径 | JVM | 为什么 |
     * | --- | --- | --- |
     * | `GET /system/menu/list-all` | **404** | 菜单没有这个别名 |
     * | `GET /system/menu/list-simple` | **404** | 同上 |
     * | `GET /system/menu/list-by-condition` | **405** | 只有 `POST`；`GET` 落到静态节点上但没有 method 叶子 |
     *
     * 前两行「没有注册就没有路径」自然成立；第三行的 405 不需要预留也能出来 ——
     * `POST /list-by-condition` 已注册，适配器的 `matchRoute` 在方法不匹配时只要
     * 发现有一条**静态**路径匹配就抛 `MethodNotAllowed`（`legacy-app.ts` 那一节）。
     * 早先那条 `{ method: 'POST', path: … }` 预留现在反而会撞上
     * `mergeRoutes` 的「已实现不能再列进 reserved」当场抛错 —— 那正是它要挡的。
     */
    [],
  )
}

/** 菜单通用 CRUD 写侧实例；缺省时调用即抛（见 {@link menuRouteApp} 的文件头说明）。 */
function requireMenuCrudWrite(write: MenuWriteService | undefined): MenuWriteService {
  if (write === undefined) {
    throw new Error('菜单通用 CRUD 写侧未装配：请在 menuRouteApp 传入 MenuWriteService')
  }
  return write
}

/** 树写侧服务实例；同上。 */
function requireTreeWrite(treeWrite: MenuTreeWriteService | undefined): MenuTreeWriteService {
  if (treeWrite === undefined) {
    throw new Error('菜单树写侧未装配：请在 menuRouteApp 传入 MenuTreeWriteService')
  }
  return treeWrite
}

const MENU_ROUTE_KEY = '/system/menu'

/**
 * 接口文档元数据。
 *
 * 菜单只有两个 `SIMPLE_LIST` 别名（`simple-list` / `list-all-simple`），且 `/list`
 * 是 `MenuServiceImpl.findList` 这个**另一个**读方法 —— 见
 * {@link MENU_SIMPLE_LIST_ALIASES} 的说明。所以 `SIMPLE_LIST` 词表只落在那两个
 * 别名上，不会把 `/list` 的卡片说成「查询菜单列表」。
 */
const MENU_META: LegacyCrudMetadata = { displayName: '菜单', tag: '菜单' }

/** 声明里每个字段的类型，与 Kotlin `MenuDeclaration` 的属性声明一致。 */
const DECLARATION_TEXT_FIELDS = [
  'metaId', 'packageName', 'name', 'component', 'componentName', 'path', 'icon', 'permission',
] as const
const DECLARATION_NUMBER_FIELDS = ['sort', 'type'] as const
const DECLARATION_BOOLEAN_FIELDS = ['visible', 'keepAlive', 'alwaysShow'] as const

/**
 * 解析前端构建产物 `virtual:page-catalog` 的载荷。
 *
 * 不直接 `as MenuCatalog`：那个断言在类型上成立、在运行时什么都不检查，
 * 于是 `{"menus": {"0": ...}}` 会一路走到 `validateCatalog` 的
 * `catalog.menus.map(...)` 上炸成 TypeError → 500，而它本该是 400。
 *
 * 文案统一用 `请求体缺失、格式错误或 Content-Type 不受支持`：Kotlin 侧这类形状错误
 * 由 Ktor 包成 `ContentTransformationException`，`PlatformWeb.kt` 把它翻成这一句。
 * 换一句新话会让前端「按文案分类」的地方多出一个无分支的值。
 */
function catalogBody(rawBody: string, contentType: string | null): MenuCatalog {
  // 请求体层先按 `receive<MenuCatalog>()` 的判据读（只认 `application/json`，
  // 字面量 `null` 也拒），**再**校验形状。两层错误给同一句文案，因为 Kotlin 侧
  // 它们都落在 `ContentTransformationException` → `respondRequestBodyError()` 上。
  const body = receiveJsonBody(rawBody, contentType)
  try {
    return parseCatalog(body)
  } catch (error) {
    if (isShapeError(error)) {
      throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
    }
    throw error
  }
}

/** 形状错误的标记：只在 `parseCatalog` 内部抛，出了这个函数一律转成固定文案。 */
class ShapeError extends Error {}

function isShapeError(error: unknown): boolean {
  return error instanceof ShapeError
}

function parseCatalog(body: Readonly<Record<string, unknown>>): MenuCatalog {
  const schemaVersion = body.schemaVersion
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    throw new ShapeError('schemaVersion')
  }
  const application = text(body.application)
  const packages = body.packages
  if (!Array.isArray(packages)) {
    throw new ShapeError('packages')
  }
  const menus = body.menus
  if (!Array.isArray(menus)) {
    throw new ShapeError('menus')
  }
  return {
    schemaVersion,
    application,
    packages: packages.map((item) => text(item)),
    menus: menus.map((item) => parseDeclaration(item)),
  }
}

function parseDeclaration(value: unknown): MenuDeclaration {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ShapeError('menus[]')
  }
  const raw = value as Record<string, unknown>
  const declaration: Record<string, unknown> = {}
  for (const field of DECLARATION_TEXT_FIELDS) {
    declaration[field] = text(raw[field])
  }
  for (const field of DECLARATION_NUMBER_FIELDS) {
    declaration[field] = integer(raw[field])
  }
  for (const field of DECLARATION_BOOLEAN_FIELDS) {
    declaration[field] = boolean(raw[field])
  }
  const parent = raw.parentMetaId
  declaration.parentMetaId = parent === undefined || parent === null ? null : text(parent)
  // 字段集合必须与 `MenuDeclaration` 完全一致：漏一个（例如以后给声明加字段）
  // 会让它变成 `undefined` 再被 `String(undefined)` 写进 defaults JSON。
  return declaration as unknown as MenuDeclaration
}

/**
 * 文本字段：接受字符串，也接受标量数字/布尔并转成字符串。
 *
 * 后半条不是宽容，而是**对齐 Jackson**：JVM 侧的 `platformObjectMapper()` 没有关掉
 * `ALLOW_COERCION_OF_SCALARS`，`{"name": 1}` 在 Kotlin 上会读成 `"1"`。这里若只收字符串，
 * 同一份载荷就会出现「JVM 收、TS 拒」的分叉，而这类分叉只会在切换后端的那天才暴露。
 */
function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  throw new ShapeError('text')
}

/** 整数字段：JSON number 必须落在 int32 内；`1.0` 这种「值是整数的小数」照 Kotlin 收下。 */
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ShapeError('integer')
  }
  if (!Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) {
    throw new ShapeError('integer')
  }
  return value
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new ShapeError('boolean')
  }
  return value
}

/**
 * `/system/menu/list` 的唯一条件：`name`。
 *
 * 走 `single`（重复键 → 400）：Kotlin 这里是
 * `val name: String? by call.queryParameters`，Ktor 对重复参数抛
 * `ParameterConversionException`，`PlatformWeb.kt` 翻成 `请求参数 name 格式错误`。
 * 与 CRUD 条件参数的「取第一个」不是同一条路径，不要统一。
 *
 * 历史上这里还有第二个条件 `status`（`optionalIntOf`，0/1 之外在 service 里判
 * `状态只能是 0 或 1`）。`system_menu.status` 已被迁移 `20261124.120000` 删除，
 * 那个参数与那句业务文案一并取消 —— 现在再传 `?status=` 只会被静默忽略，
 * 与「菜单只认 visible」的模型一致。
 */
function menuListQueryOf(query: URLSearchParams): { name: string | null } {
  return { name: legacySingleParameter(query, 'name') }
}

/**
 * `/system/user/preferences` 的旧协议路由（设置中心偏好，两条）。
 *
 * ## 为什么在 `system-user` 而不是宿主
 *
 * 上一版这两个端点是宿主 `backend-ts/src/legacy/preferences.ts` 里的一个手写
 * `LegacyRouteModule`：`if (request.method === 'GET' && path === …)`。它写的是
 * **用户的**偏好（`system_user_preference` 表，主键 `(user_id, application)`），
 * 数据访问已经在本包的 `UserPreferenceService` 里 —— 路由却留在宿主，
 * 于是「一个功能的全部代码住在同一个包」这条被打破，而宿主多了一份与业务无关的
 * 路径知识。
 *
 * ## 与 `get` 的 `application` 参数
 *
 * 走**查询参数**而不是请求体（Kotlin `call.request.queryParameters["application"]`），
 * 而 `update` 的两个字段在请求体里。两者不能统一：`get` 是没有请求体的 `GET`。
 *
 * ## `save` 的请求体判据
 *
 * 用 `receiveObjectBody`（`request.json()` 那一套）：`application` / `value` 的
 * 形状校验留给 Service 与这里的两条文案，因为它们是**业务**文案
 * （`应用标识不能为空` / `设置必须是 JSON 对象`），不是协议层的
 * `JSON 格式非法` / `请求必须是 JSON 对象`。
 */
export function userPreferenceRouteApp(preferences: UserPreferenceService): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(PREFERENCE_ROUTE_KEY, (app) =>
    app
      .get('/get', ({ context, query }) =>
        preferences.load(context, normalizeApplication(queryText(query, 'application'))),
      { detail: { summary: '读取当前用户的偏好设置', tags: [PREFERENCE_META.tag] } })
      .put('/update', ({ context, rawBody }) => {
        // 先要主体，再解析请求体 —— 顺序在这里显式写出来，不靠 `save()` 内部那一步。
        //
        // 真实链路上适配器已经挡过匿名请求（本路由没标 `anonymous`），所以这条
        // 在线上永远不触发；它服务的是**直接调处理器**的调用方（用例、进程内全栈装配）。
        // 少了它，`POST` 空体对匿名者是
        // `400 JSON 格式非法` —— 一句话就能探出「这条端点读请求体」。
        // `profileRouteApp` 的几个端点也是这个形状（`requirePrincipalOf` 放在最前）。
        requirePrincipalOf(context)
        const body = receiveObjectBody(rawBody)
        return preferences.save(
          context,
          preferenceTextField(body, 'application', '应用标识'),
          preferenceObjectField(body, 'value', '设置'),
        )
      }, { detail: { summary: '保存当前用户的偏好设置', tags: [PREFERENCE_META.tag] } }))
}

/** `/system/user/preferences`，与 Kotlin `UserPreferenceController` 的 `routeKey` 一致。 */
const PREFERENCE_ROUTE_KEY = '/system/user/preferences'

/**
 * 偏好的分栏。
 *
 * 只有两条端点、且是「设置中心」独占的一小块，所以 `tag` 用 `设置中心` 而不是
 * 跟着路径前缀叫 `user` —— 接口库里它该和「用户管理」分成两栏。
 */
const PREFERENCE_META: LegacyCrudMetadata = { displayName: '偏好设置', tag: '设置中心' }

/**
 * 文本字段：非空、最长 128 字符。
 *
 * 上限与 `normalizeApplication` 一致 —— 两处都判不是重复，而是**不同阶段**：
 * 这里判「客户端给了个像样的值」，`normalizeApplication` 判「落库用的键合法」。
 * 少掉这里的上限，一个 1 MB 的 `application` 会先被序列化进错误消息。
 */
function preferenceTextField(
  body: Readonly<Record<string, unknown>>,
  key: string,
  label: string,
): string {
  const value = body[key]
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 128) {
    throw platformError('validation', `${label}不能为空`)
  }
  return value
}

/** 对象字段：`null` / 数组 / 标量都不是「一份设置」。 */
function preferenceObjectField(
  body: Readonly<Record<string, unknown>>,
  key: string,
  label: string,
): Record<string, unknown> {
  const value = body[key]
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', `${label}必须是 JSON 对象`)
  }
  return value as Record<string, unknown>
}
