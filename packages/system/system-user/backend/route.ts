import { NOT_HANDLED, type LegacyRouteModule, type LegacyRouteRequest } from '@zjarlin/system-api/shared'
import {
  jsonObjectBody,
  legacyFirstParameter,
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
} from '@zjarlin/system-api/backend'
import { platformError, requirePrincipal, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import { requireCatalogInstaller } from './access.ts'
import { menuIdOf } from './parameters.ts'
import type { MenuCatalog, MenuCatalogApi, MenuDeclaration } from './contract.ts'
import type { DeptConditions, DeptReadService } from './dept-read.ts'
import type { MenuReadService } from './menu-read.ts'

/**
 * `/system/dept` 的旧协议路由。
 *
 * 装的是**读侧**：六个 `SIMPLE_LIST` 别名、`page`、`get`、`tree`、`breadcrumb`、
 * `POST list-by-condition`。写侧（`create` / `upsert` / `update` / `delete` /
 * `delete-list` / `change-parent` / `move` / `export-excel`）依赖 Kotlin
 * `CrudMutationSpi` 的生命周期钩子（部门这边是 `SystemDeptCrudMutationImpl`
 * 的父级成环校验与 `sort` 重排），TS 侧还没有对应 SPI，所以这些路径回
 * `NOT_HANDLED` → 适配器翻成 HTTP 404 `请求地址不存在`。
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
export function deptRouteModule(read: DeptReadService): LegacyRouteModule {
  return {
    routeKey: DEPT_ROUTE_KEY,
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
        requirePrincipal(context)
        return read.findListByCondition(await deptConditionBody(request), tenant)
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

