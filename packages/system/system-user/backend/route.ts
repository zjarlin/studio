import {
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type LegacyRouteSpec,
} from '@zjarlin/system-api/shared'
import {
  crudRouteSpecs,
  jsonObjectBody,
  requireLegacyPrincipal,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  LEGACY_BODY_SHAPE_ERROR,
} from '@zjarlin/system-api/backend'
import { platformError, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import { requireCatalogInstaller } from './access.ts'
import { menuIdOf } from './parameters.ts'
import type { MenuCatalog, MenuCatalogApi, MenuDeclaration } from './contract.ts'
import type { DeptConditions, DeptReadService } from './dept-read.ts'
import type { DeptTreeWriteService } from './dept-tree-write.ts'
import { queryDateTimeRange } from './legacy-conditions.ts'
import type { MenuReadService } from './menu-read.ts'
import type { RoleConditions, RolePageQuery, RoleReadService } from './role-read.ts'
import type { RoleWriteService } from './role-write.ts'

/**
 * `/system/dept` 的旧协议路由。
 *
 * 装的是**读侧**：六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、
 * `POST list-by-condition`，加上两个**手写树写端点** `change-parent` / `move`
 * （→ {@link DeptTreeWriteService}，逐条翻译 `DepartmentServiceImpl`）。
 *
 * 通用 CRUD 写侧（`create` / `upsert` / `update` / `delete` / `delete-list`）仍回
 * `NOT_HANDLED`。它卡在一条**不是本模块的**前置上：Kotlin 的
 * `LowcodeRouteRuntime.mutationHook(entityClass, modelCode)` 把每个实体的
 * `CrudMutationSpi` 包进 `MetadataValidatedCrudMutationImpl`，在钩子外面套一层
 * `LowcodeRuntimeValidator.validateModel(code, phase, entity)` —— 于是
 * `POST /system/dept/create` 缺 `leafFlag` 回 `400 字段 leafFlag 不能为空`，
 * 而**不是**像 role 那样撞 NOT NULL 得 500。那份校验读的是
 * `lowcode_runtime_contract` 表（86 行契约快照，`R__lowcode_runtime_contract_*.sql`
 * 灌的），TS 侧一行都没有。先把它做出来再谈 CRUD 写侧，否则只能硬编码字段表，
 * 那会与契约表分叉（`fetchPaths` / `required` / `maxLength` / `enumValues` 四处都要跟）。
 *
 * **它们的 404 只在「方法也对」时可见**：`routes` 里照样声明了（匿名探测必须
 * 是 401，不能靠 401/404 的差别把端点表读出来），而 `GET /system/dept/create`
 * 在适配器层就是 405 空体了，走不到这里。这正是「路由匹配 → 鉴权 → 参数」
 * 与「实现有没有」三件事互不干扰的体现。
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
export function deptRouteModule(
  read: DeptReadService,
  write: DeptTreeWriteService,
): LegacyRouteModule {
  return {
    routeKey: DEPT_ROUTE_KEY,
    routes: [
      ...crudRouteSpecs(DEPT_ROUTE_KEY, {
        // 按 Kotlin `MODEL:systemDept` 的 `enabledOperations` 展开：
        // `CREATE` / `UPSERT` / `UPDATE` / `DELETE` / `DELETE_LIST` / `GET` /
        // `PAGE` / `SIMPLE_LIST` / `LIST_BY_CONDITION`。
        //
        // **没有 Excel 能力**：182 实测 `/system/dept/export-excel` 与
        // `/get-import-template` 都是 404，而 role 的同名路径是 401 ——
        // 三个模块在这一点上确实不同，不能按「都是 CRUD」推断。
        operations: [
          'CREATE', 'UPSERT', 'UPDATE', 'DELETE', 'DELETE_LIST',
          'GET', 'PAGE', 'SIMPLE_LIST', 'LIST_BY_CONDITION',
        ],
      }),
      // `SystemDeptController.installDepartmentEndpoints` 手写的两个树端点。
      { method: 'GET', path: `${DEPT_ROUTE_KEY}/tree` },
      { method: 'GET', path: `${DEPT_ROUTE_KEY}/breadcrumb` },
      { method: 'PUT', path: `${DEPT_ROUTE_KEY}/change-parent` },
      { method: 'PUT', path: `${DEPT_ROUTE_KEY}/move` },
    ],
    async handle({ request, context, path, query }: LegacyRouteRequest) {
      const tenant = visitTenantIdOf(context)
      if (request.method === 'GET' && DEPT_SIMPLE_LIST_PATHS.has(path)) {
        return read.findSimpleList(deptConditionsOf(query), tenant)
      }
      if (request.method === 'GET' && path === `${DEPT_ROUTE_KEY}/page`) {
        // 三个委托参数先解析（重复键 → 400），再解析条件 —— 顺序是契约：
        // 实测 `?pageNo=abc&status=abc` 报 `pageNo`、`?status=abc&pageSize=abc`
        // 报 `pageSize`，而 `?pageSize=-2&status=abc` 报 `status`
        // （条件在 service 里、`pageSize<-1` 的判定在条件之后）。
        const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
          ?? DEFAULT_PAGE_NO
        const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
          ?? DEFAULT_PAGE_SIZE
        return read.findPage(pageNo, pageSize, deptConditionsOf(query), tenant)
      }
      if (request.method === 'GET' && path === `${DEPT_ROUTE_KEY}/get`) {
        return read.findOne(legacyIdentifier(legacySingleParameter(query, 'id')), tenant)
      }
      if (request.method === 'GET' && path === `${DEPT_ROUTE_KEY}/tree`) {
        // `keyword` 是「剪枝」不是过滤，空白等于没给（service 里判）。
        return read.findTree(legacySingleParameter(query, 'keyword'), tenant)
      }
      if (request.method === 'GET' && path === `${DEPT_ROUTE_KEY}/breadcrumb`) {
        return read.findBreadcrumb(
          legacyIdentifier(legacySingleParameter(query, 'nodeId'), 'nodeId'),
          tenant,
        )
      }
      if (request.method === 'POST' && path === `${DEPT_ROUTE_KEY}/list-by-condition`) {
        // 鉴权在解析请求体**之前**，与 JVM 一致：无令牌打 `POST` 带坏 JSON 回 401
        // 而不是 400（182 实测），否则错误文案会泄露「这个端点存在」。
        //
        // 适配器已经拦过一次，这里是与 role 一致的**兜底**：功能包的用例直接调
        // `handle`（不经过适配器），不能假设上游一定先过了鉴权。
        requireLegacyPrincipal(context)
        return read.findListByCondition(await deptConditionBody(request), tenant)
      }
      // 两个手写树写端点。次序与 role 的写侧一致：**先过鉴权，再读请求体** ——
      // 无令牌打 `PUT /change-parent` 带坏 JSON 在 JVM 上是 401 而不是 400
      // （182 实测），否则错误文案会泄露「这个端点存在」。
      if (request.method === 'PUT' && path === `${DEPT_ROUTE_KEY}/change-parent`) {
        requireLegacyPrincipal(context)
        return write.changeParent(context, await deptCommandBody(request))
      }
      if (request.method === 'PUT' && path === `${DEPT_ROUTE_KEY}/move`) {
        requireLegacyPrincipal(context)
        return write.move(context, await deptCommandBody(request))
      }
      return NOT_HANDLED
    },
  }
}

const DEPT_ROUTE_KEY = '/system/dept'

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，展开成绝对路径。
 *
 * Kotlin 里它们是挂在 `route("/system/dept")` 内部的**相对**路径，所以照抄成
 * `'/list'` 再与 `path`（绝对）比较会全部静默不命中 —— `system-foundation` 与
 * `/system/menu` 都在这个坑上踩过一次。
 */
const DEPT_SIMPLE_LIST_PATHS: ReadonlySet<string> = new Set(
  ['/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple', '/list-by-condition']
    .map((alias) => `${DEPT_ROUTE_KEY}${alias}`),
)

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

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
 */
async function deptCommandBody(request: Request): Promise<Readonly<Record<string, unknown>>> {
  // **Content-Type 必须显式判**：`request.json()` 自己完全不看它，
  // 于是 `text/plain` + 合法 JSON 体会照常解析成功 —— 而 JVM 拒。
  //
  // 接受面实测（`wp-ctype.py`，两个端点同结果）：
  //
  // | `Content-Type` | JVM |
  // | --- | --- |
  // | `application/json` | 接受 |
  // | `application/json;charset=UTF-8` / `; charset=utf-8` | 接受（参数与大小写都容忍） |
  // | 不带 | 形状那一句 |
  // | `text/plain` / `text/json` / `application/vnd.api+json` / `application/x-www-form-urlencoded` | 形状那一句 |
  //
  // 注意 `text/json` 与 `+json` 后缀**都不接受** —— 别按 RFC 6839 的
  // 「`+json` 也算 JSON」去放宽，Ktor 没有那条。
  if (!isJsonContentType(request.headers.get('content-type'))) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  let value: unknown
  try {
    value = await request.json()
  } catch {
    // 到这里就只剩「不是 JSON」、「被截断」与「尾随垃圾」三种。
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * `Content-Type` 是不是 Ktor 认的 JSON：媒体类型必须**正好**是 `application/json`。
 *
 * 容忍的只有参数段（`; charset=...`）与大小写；`text/json`、`+json` 后缀与缺省
 * 都不算（实测见 `deptCommandBody` 的表）。缺省也拒是要点 —— 脚本与探针很容易忘，
 * 两边在这件事上必须一致，否则会出现「本地通、线上 400」。
 */
function isJsonContentType(value: string | null): boolean {
  if (value === null) {
    return false
  }
  const mediaType = value.split(';')[0]?.trim().toLowerCase() ?? ''
  return mediaType === 'application/json'
}


/**
 * 读 `POST list-by-condition` 的请求体。
 *
 * 不能直接用 `jsonObjectBody`：那一条把 `null` 判成「请求必须是 JSON 对象」，
 * 而 Kotlin 这边是 `receiveText()` + `readValue<E?>` ——
 * **空体 / 全空白 / 字面量 `null` 都是「不带条件」**（182 逐条实测都回 12 行）。
 *
 * 其余边界照抄实测：
 * - 空体、空白体、`null` → `{}`（无条件，`ORDER BY id DESC`）；
 * - 非对象（`[]` / `123` / `"str"` / `true`）→ 400 `请求必须是 JSON 对象`；
 * - 坏 JSON（尾随垃圾、截断）→ 400 `JSON 格式非法`；
 * - **Content-Type 不参与判定**（`text/plain` 与完全不带都能正常读）。
 */
async function deptConditionBody(request: Request): Promise<Readonly<Record<string, unknown>>> {
  let text: string
  try {
    text = await request.text()
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed === 'null') {
    return {}
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  // 只拦「解析出来不是对象」：`null` 已经在上面的文本分支处理掉了
  // （`JSON.parse("null")` 也是 `null`，两条路径给同一个结果）。
  if (value === null) {
    return {}
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  return value as Readonly<Record<string, unknown>>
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
export function roleRouteModule(
  read: RoleReadService,
  write: RoleWriteService,
): LegacyRouteModule {
  return {
    routeKey: ROLE_ROUTE_KEY,
    routes: [
      ...crudRouteSpecs(ROLE_ROUTE_KEY, {
        // 角色是唯一带 Excel 能力的模块：`export-excel`、`get-import-template`、
        // `import` 三条在 182 上匿名都是 401（dept / menu / foundation / config 的
        // 同名路径是 404）。
        operations: [
          'CREATE', 'UPSERT', 'UPDATE', 'DELETE', 'DELETE_LIST',
          'GET', 'PAGE', 'SIMPLE_LIST', 'LIST_BY_CONDITION',
        ],
        excel: { exportEnabled: true, importEnabled: true },
      }),
    ],
    async handle({ request, context, path, query }: LegacyRouteRequest) {
      // ① 鉴权：适配器已经按 `routes` 匹配过、并按 `anonymous` 收过主体。
      // 这里保留一次兜底判断 —— 功能包的用例直接调 `handle`（不经过适配器），
      // 不能靠上游保证「一定先过了鉴权」。
      requireLegacyPrincipal(context)
      // ② 到这里才开始解析参数 / 读请求体。
      const tenant = visitTenantIdOf(context)
      if (request.method === 'GET' && ROLE_SIMPLE_LIST_PATHS.has(path)) {
        // ⚠️ 别名里的 `list-by-condition` 是 **GET** 版，与下面那个 POST 同路径不同方法。
        // 这一支必须排在 POST 判定之外，否则同一个 path 会被 POST 那条吃掉。
        return read.findSimpleList(roleConditionsOf(query), tenant)
      }
      if (request.method === 'GET' && path === `${ROLE_ROUTE_KEY}/page`) {
        // ⚠️ 四条 `const` 的顺序就是 `toRolePageQuery()` 的解析顺序，**不要**把它们
        // 内联进下面的调用：JS 的实参求值顺序是从左到右，而 `findPage(pageNo,
        // pageSize, query)` 的形参顺序是分页在前。内联之后 `?createTime=bad&pageNo=abc`
        // 会报 `pageNo`，而 JVM 报 `createTime` —— 这类分叉在正常输入下永远看不见。
        const pageQuery = rolePageQueryOf(query)
        const pageNo = rolePageNoOf(query)
        const pageSize = rolePageSizeOf(query)
        return read.findPage(pageNo, pageSize, pageQuery, tenant)
      }
      if (request.method === 'GET' && path === `${ROLE_ROUTE_KEY}/get`) {
        return read.findOne(legacyIdentifier(legacySingleParameter(query, 'id')), tenant)
      }
      if (request.method === 'POST' && path === `${ROLE_ROUTE_KEY}/list-by-condition`) {
        return read.findListByCondition(await roleConditionBody(request), tenant)
      }
      // ③ 写侧：先读请求体，再交给服务。读请求体放在鉴权之后 —— 无令牌打
      // `POST /create` 带坏 JSON 在 JVM 上是 401（182 实测），而不是 400。
      if (request.method === 'POST' && path === `${ROLE_ROUTE_KEY}/create`) {
        return write.create(context, await jsonObjectBody(request))
      }
      if (request.method === 'POST' && path === `${ROLE_ROUTE_KEY}/upsert`) {
        return write.upsert(context, await jsonObjectBody(request))
      }
      if (request.method === 'PUT' && path === `${ROLE_ROUTE_KEY}/update`) {
        return write.update(context, await jsonObjectBody(request))
      }
      if (request.method === 'DELETE' && path === `${ROLE_ROUTE_KEY}/delete`) {
        return write.delete(context, legacyIdentifier(legacySingleParameter(query, 'id')))
      }
      if (request.method === 'DELETE' && path === `${ROLE_ROUTE_KEY}/delete-list`) {
        return write.deleteList(context, legacyIdentifiers(query, 'ids'))
      }
      // 路径命中但 method 不匹配（或落在未迁移的 Excel 侧）：JVM 分别是 405 /
      // 已注册的 401 之后 200。这里统一 `NOT_HANDLED` → 404，见上面「仍然偏离的一处：405」。
      return NOT_HANDLED
    },
  }
}

const ROLE_ROUTE_KEY = '/system/role'

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，展开成绝对路径。
 *
 * Kotlin 里它们是挂在 `route("/system/role")` 内部的**相对**路径，照抄成
 * `'/list'` 再与 `path`（绝对）比较会全部静默不命中 —— 部门与菜单都在这个坑上
 * 踩过一次。
 *
 * 六条而不是五条：`list-by-condition` **同时**是 GET 别名与 POST 端点
 * （`CrudController.SIMPLE_LIST_PATHS` 里它就在列表里）。它出现在两处不是笔误。
 */
const ROLE_SIMPLE_LIST_PATHS: ReadonlySet<string> = new Set(
  ['/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple', '/list-by-condition']
    .map((alias) => `${ROLE_ROUTE_KEY}${alias}`),
)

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
 * 读 `POST list-by-condition` 的请求体。
 *
 * 与部门那份**逐字相同**的判据（空体 / 空白体 / 字面量 `null` 都是「不带条件」，
 * 非对象是 400 `请求必须是 JSON 对象`，坏 JSON 是 400 `JSON 格式非法`），
 * 但**不去共享**：两份各自对应一个 Kotlin 控制器方法，将来一边改成 `receive<T>()`
 * 另一边保持 `receiveText()` 时，共享函数会让两条路径一起变，而分叉恰恰是要被看见的。
 * 真正该共享的是「怎么解析 JSON」这一层，那是 `system-api` 的 `jsonObjectBody`。
 */
async function roleConditionBody(request: Request): Promise<Readonly<Record<string, unknown>>> {
  let text: string
  try {
    text = await request.text()
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed === 'null') {
    return {}
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  if (value === null) {
    return {}
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * `/system/menu` 的旧协议路由。
 *
 * 两半都在这里：
 *
 * - **目录元数据**（`metadata/{sync,exists,reset}`）→ `MenuCatalogApi`，对应
 *   Kotlin `SystemMenuController` 里后加的那三段。
 * - **读侧**（`list` / `simple-list` / `list-all-simple` / `tree` / `breadcrumb`）→
 *   `MenuReadService`，对应 `MenuServiceImpl` 的五个读方法加 `MenuHierarchy.kt`。
 *
 * 剩下 `change-parent` / `move` 与 CRUD 走的是**写侧**，依赖
 * `MenuOverrides`（Kotlin `CrudMutationSpi`：把后台表单提交转成人工覆盖）。
 * TS 侧没有 CRUD 生命周期 SPI，所以这两个端点仍未迁移，回 `NOT_HANDLED`，
 * 适配器翻成 HTTP 404 `请求地址不存在`（「路由没注册」，与业务
 * `请求资源不存在` 是两条不同文案）。菜单页的拖拽排序因此暂时不可用，
 * 但**树能正常显示** —— 这不是「看起来能点但结果为空」。
 *
 * 为什么不把未迁移端点也注册成「空实现」：`/system/menu/tree` 返回 `[]` 与返回 404
 * 在前端是两种完全不同的故障 —— 前者让侧栏安静地变空、排查时先怀疑数据，
 * 后者立刻指向「端点没实现」。
 */
export function menuRouteModule(
  read: MenuReadService,
  catalog: MenuCatalogApi,
): LegacyRouteModule {
  return {
    routeKey: '/system/menu',
    /**
     * 菜单的端点集合**不完全等于** CRUD 派生集合，所以整张表手写。
     *
     * Kotlin `SystemMenuController` 同时装了两种东西：手写的读端点
     * （`list` / `list-all-simple` / `simple-list` / `tree` / `breadcrumb`）与
     * `CrudController` 按 `enabledOperations` 导出的 CRUD 端点。
     *
     * 照抄 `crudRouteSpecs` 会在三处造出 JVM 上不存在的路由（182 逐个方法探过）：
     *
     * | 路径 | JVM | 为什么 |
     * | --- | --- | --- |
     * | `GET /system/menu/list-all` | **404** | 菜单没有这个别名 |
     * | `GET /system/menu/list-simple` | **404** | 同上 |
     * | `GET /system/menu/list-by-condition` | **405** | 只有 `POST`；`GET` 落到静态节点上但没有 method 叶子 |
     *
     * 最后一条正好说明「405 是路径性质的」：`/list-by-condition` 这个**静态**路径
     * 在路由树里因为挂了 `POST` 而存在，所以 `GET` 是 405 不是 404 ——
     * 与 `DELETE /runtime-crud/orders/page`（动态段没有 `DELETE` 叶子 → 404）
     * 是同一套规则的两个方向。
     */
    routes: [
      // 手写的五个读端点（`simple-list` 与 `list-all-simple` 是同一份实现）。
      { method: 'GET', path: '/system/menu/list' },
      { method: 'GET', path: '/system/menu/simple-list' },
      { method: 'GET', path: '/system/menu/list-all-simple' },
      { method: 'GET', path: '/system/menu/tree' },
      { method: 'GET', path: '/system/menu/breadcrumb' },
      // CRUD 派生：五个写端点 + `get` / `page`，外加 `POST list-by-condition`。
      { method: 'POST', path: '/system/menu/create' },
      { method: 'POST', path: '/system/menu/upsert' },
      { method: 'PUT', path: '/system/menu/update' },
      { method: 'DELETE', path: '/system/menu/delete' },
      { method: 'DELETE', path: '/system/menu/delete-list' },
      { method: 'GET', path: '/system/menu/get' },
      { method: 'GET', path: '/system/menu/page' },
      { method: 'POST', path: '/system/menu/list-by-condition' },
      // Controller 里后加的三段，只有它们要求 `super_admin`。
      { method: 'POST', path: '/system/menu/metadata/sync' },
      { method: 'GET', path: '/system/menu/metadata/exists' },
      { method: 'PUT', path: '/system/menu/metadata/reset' },
      // 两个树操作：Kotlin 侧手写，TS 侧尚未迁移（依赖 `MenuOverrides`）。
      { method: 'PUT', path: '/system/menu/change-parent' },
      { method: 'PUT', path: '/system/menu/move' },
    ],
    async handle({ request, context, path, query }: LegacyRouteRequest) {
      if (request.method === 'POST' && path === '/system/menu/metadata/sync') {
        // 鉴权在解析请求体**之前**：非管理员不该触发一次 JSON 解析，
        // 更不该借错误文案差异（`JSON 格式非法` vs `只有平台管理员…`）
        // 判断出「这个端点存在、只是我没权限」之外的任何东西。
        requireCatalogInstaller(context)
        return catalog.synchronize(await catalogBody(request))
      }
      if (request.method === 'GET' && path === '/system/menu/metadata/exists') {
        requireCatalogInstaller(context)
        return catalog.hasDefaults(menuIdOf(query.get('id')))
      }
      if (request.method === 'PUT' && path === '/system/menu/metadata/reset') {
        requireCatalogInstaller(context)
        return catalog.reset(menuIdOf(query.get('id')))
      }
      // ---- 读侧 ----
      //
      // 不要求 `super_admin`：五个端点都是「登录后当前用户能看什么」，
      // 准入由 `get-permission-info` 的菜单集合与本文件之外的鉴权层决定，
      // Kotlin 侧也没有给它们加角色门（只有 `metadata/*` 有）。
      if (request.method === 'GET' && path === '/system/menu/list') {
        return read.findList(menuListQueryOf(query))
      }
      // `simple-list` 与 `list-all-simple` 是同一份实现的两个路径名。
      // Kotlin 两处都 `service.findSimpleList()`，不是「一个全量一个简化」。
      if (
        request.method === 'GET' &&
        (path === '/system/menu/simple-list' || path === '/system/menu/list-all-simple')
      ) {
        return read.findSimpleList()
      }
      if (request.method === 'GET' && path === '/system/menu/tree') {
        return read.findTree(legacySingleParameter(query, 'keyword'))
      }
      if (request.method === 'GET' && path === '/system/menu/breadcrumb') {
        // `nodeId` 缺失 → `请求参数 nodeId 不能为空`；非整数 → `… 格式错误`。
        // 用 `identifierOf` 是因为它与 Kotlin `val nodeId: Long by call.queryParameters`
        // 的三种边界（缺、空串、非数字）逐条对齐；返回的是十进制字符串，
        // 正好就是 `buildMenuBreadcrumb` 要的编号形态。
        return read.findBreadcrumb(legacyIdentifier(legacySingleParameter(query, 'nodeId'), 'nodeId'))
      }
      return NOT_HANDLED
    },
  }
}

/** 声明里每个字段的类型，与 Kotlin `MenuDeclaration` 的属性声明一致。 */
const DECLARATION_TEXT_FIELDS = [
  'metaId', 'packageName', 'name', 'component', 'componentName', 'path', 'icon', 'permission',
] as const
const DECLARATION_NUMBER_FIELDS = ['sort', 'type', 'status'] as const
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
async function catalogBody(request: Request): Promise<MenuCatalog> {
  const body = await jsonObjectBody(request)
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
 * `/system/menu/list` 的两个条件。
 *
 * `name` 走 `single`（重复键 → 400）：Kotlin 这里是
 * `val name: String? by call.queryParameters`，Ktor 对重复参数抛
 * `ParameterConversionException`，`PlatformWeb.kt` 翻成 `请求参数 name 格式错误`。
 * 与 CRUD 条件参数的「取第一个」不是同一条路径，不要统一。
 *
 * `status` 走 `optionalIntOf`：`?status=`（空串）是 400 `请求参数 status 格式错误`，
 * 而完全不带 `status` 才是「不过滤」。0 / 1 之外的取值在 service 里再判
 * （`状态只能是 0 或 1`），因为那是业务规则、文案也不同。
 */
function menuListQueryOf(query: URLSearchParams): { name: string | null; status: number | null } {
  return {
    name: legacySingleParameter(query, 'name'),
    status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
  }
}

