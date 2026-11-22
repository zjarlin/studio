import {
  legacyFirstParameter,
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
} from '@zjarlin/system-api/backend'
import { defineRouteApp, receiveTextBody, type RouteApp } from '@zjarlin/platform-http/backend'
import type { ConfigCondition, FoundationApi } from './contract.ts'
import {
  configKeyOf,
  dictionaryTypeOf,
  optionalBooleanOf,
  optionalTextOf,
  pageNumberOf,
  pageSizeOf,
} from './parameters.ts'

/** 三个模块的 `routeKey`；与 Kotlin `Controller.routeKey` 逐字一致。 */
const DICT_DATA_ROUTE_KEY = '/system/dict-data'
const DICT_TYPE_ROUTE_KEY = '/system/dict-type'
const CONFIG_ROUTE_KEY = '/infra/config'

/** 分页端点的默认值，与 `CrudController` 的 `?: 1` / `?: 10` 一致。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * `/system/dict-data` 的旧协议路由。
 *
 * 只装**读**端点。写侧（`create` / `upsert` / `update` / `delete` / `delete-list` /
 * `export-excel`）与 `/system/post` 尚未迁移，打过来由适配器按「路由没注册」处理
 * （HTTP 404 `请求地址不存在`，Ktor `StatusPages` 里唯一真 404 的分支），与迁移前一致。
 *
 * 为什么不先装半个写侧：`/infra/config/create` 依赖
 * `SystemConfigCrudMutationImpl`（`type` 未提交时补 2）与审计字段填充，两件事都在
 * CRUD 事务里；只搬 `INSERT` 会让「新增成功但 `type` 是 NULL」——而 `type` 列是
 * `NOT NULL DEFAULT 2`，于是失败变成 500 而不是 400。**半搬比不搬更难排查。**
 */
export function dictDataRouteApp(foundation: FoundationApi): RouteApp {
  return defineRouteApp(DICT_DATA_ROUTE_KEY, (app) =>
    app
      // 六个 `simple-list` 别名：Kotlin `CrudController` 在 `route(path)` 内部
      // 逐个 `get(alias)` 注册，所以它们与 `/page` 是**并列**的三条真实路由。
      .get('/simple-list', () => foundation.dictDataSimpleList())
      .get('/list', () => foundation.dictDataSimpleList())
      .get('/list-all', () => foundation.dictDataSimpleList())
      .get('/list-simple', () => foundation.dictDataSimpleList())
      .get('/list-all-simple', () => foundation.dictDataSimpleList())
      .get('/list-by-condition', () => foundation.dictDataSimpleList())
      .get('/page', ({ request }) => {
        const query = searchParamsOf(request)
        return foundation.dictDataPage({
          pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
          status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
          dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
        })
      })
      .get('/get', ({ request }) =>
        foundation.dictDataGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))))
      // `DictDataController` 手写的第六个读端点。它曾经漏在声明表里，于是
      // 「端点写了、单测直接调 handle 也过、打真宿主却 404」—— 两者的响应逐字相同。
      // 现在声明由 `app.routes` 反查，这一类不会再发生。
      .get('/type', ({ request }) =>
        foundation.dictDataByType(dictionaryTypeOf(legacySingleParameter(searchParamsOf(request), 'type'))))
      .post('/list-by-condition', ({ rawBody }) => foundation.dictDataListByCondition(receiveTextBody(rawBody))),
    CRUD_RESERVED(DICT_DATA_ROUTE_KEY),
  )
}

/** `/system/dict-type` 的旧协议路由。 */
export function dictTypeRouteApp(foundation: FoundationApi): RouteApp {
  return defineRouteApp(DICT_TYPE_ROUTE_KEY, (app) =>
    app
      .get('/simple-list', () => foundation.dictTypeSimpleList())
      .get('/list', () => foundation.dictTypeSimpleList())
      .get('/list-all', () => foundation.dictTypeSimpleList())
      .get('/list-simple', () => foundation.dictTypeSimpleList())
      .get('/list-all-simple', () => foundation.dictTypeSimpleList())
      .get('/list-by-condition', () => foundation.dictTypeSimpleList())
      .get('/page', ({ request }) => {
        const query = searchParamsOf(request)
        return foundation.dictTypePage({
          pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
          status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
          dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
        })
      })
      .get('/get', ({ request }) =>
        foundation.dictTypeGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))))
      .get('/jdbc2enum-options', () => foundation.dictJdbc2EnumOptions())
      .post('/list-by-condition', ({ rawBody }) => foundation.dictTypeListByCondition(receiveTextBody(rawBody))),
    CRUD_RESERVED(DICT_TYPE_ROUTE_KEY),
  )
}

/**
 * `/infra/config` 的旧协议路由。
 *
 * `get-value-by-key` 是宿主读系统参数的官方入口（前端 `getConfigKey`），
 * 它回**数组**而不是单值 —— 保留这个形状是协议的一部分。
 */
export function configRouteApp(foundation: FoundationApi): RouteApp {
  return defineRouteApp(CONFIG_ROUTE_KEY, (app) =>
    app
      .get('/simple-list', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/list', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/list-all', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/list-simple', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/list-all-simple', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/list-by-condition', ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))))
      .get('/page', ({ request }) => {
        const query = searchParamsOf(request)
        return foundation.configPage(
          {
            pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
            pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          },
          configCondition(query),
        )
      })
      .get('/get', ({ request }) =>
        foundation.configGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))))
      .get('/get-value-by-key', ({ request }) =>
        foundation.configValuesByKey(configKeyOf(legacySingleParameter(searchParamsOf(request), 'key'))))
      .post('/list-by-condition', ({ rawBody }) => foundation.configListByCondition(receiveTextBody(rawBody))),
    CRUD_RESERVED(CONFIG_ROUTE_KEY),
  )
}

/**
 * 处理器里取 `URLSearchParams`。
 *
 * 用 `request.url` 而不是 Elysia 的 `query` 对象：旧协议对**重复键**有硬语义
 * （`legacySingleParameter` 在 `?pageNo=2&pageNo=1` 时抛 400，182 逐条实测），
 * 而 Elysia 的 query 对象在重复键时给的是数组、`?a` 与 `?a=` 都给空串 ——
 * 部分语义相同但拿不到「出现了几次」。`request.url` 里的原始串是唯一无损来源，
 * 且 `defineRouteApp` 已保证它未被重新编码。
 */
function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * 系统参数的查询条件。
 *
 * 条件名固定为契约 `MODEL:systemConfig` 的 `queryFields` 那七个；**未知参数静默忽略**
 * （真库实测 `?foo=bar` 回全部 18 行）。这与 `simple-list` 的「忽略一切参数」不同：
 * 后者是 Kotlin `simpleList()` 根本不读条件，而 `page` / `simple-list` 在这里
 * 走的是同一套 `queryFields` 过滤 —— `simple-list` 也认条件（实测 `?category=biz` 回 1 行）。
 */
function configCondition(query: URLSearchParams): ConfigCondition {
  // 原样透传，**不**在这里解析：逗号切分与类型转换在 `configConditions` 里
  // 按 Kotlin `values()` → `convertTo()` 的同一顺序做（见 `ConfigCondition` 注释）。
  const raw = (name: string): string | undefined => legacyFirstParameter(query, name) ?? undefined
  return {
    ...(raw('category') === undefined ? {} : { category: raw('category') as string }),
    ...(raw('key') === undefined ? {} : { key: raw('key') as string }),
    ...(raw('name') === undefined ? {} : { name: raw('name') as string }),
    ...(raw('remark') === undefined ? {} : { remark: raw('remark') as string }),
    ...(raw('value') === undefined ? {} : { value: raw('value') as string }),
    ...(raw('type') === undefined ? {} : { type: raw('type') as string }),
    ...(raw('visible') === undefined ? {} : { visible: raw('visible') as string }),
  }
}

/**
 * 读一个「Ktor 委托参数」。
 *
 * 三个分支必须分开，因为真库上是三条不同的结果（182 逐条实测）：
 * - 参数**不存在** → `null`，由调用方取默认值（`pageNo` 默认 1）；
 * - 出现**一次** → 原值；
 * - 出现**多次** → Kotlin `val x: T by call.queryParameters` 的委托实现
 *   `getAll()` 拿到多个值后抛 `ParameterConversionException`，
 *   `PlatformWeb.kt` 翻成 `请求参数 <name> 格式错误`。实测
 *   `?pageNo=2&pageNo=1`、`?keyword=a&keyword=b`、`?id=16&id=29` 全部 400。
 *
 * 用 `URLSearchParams.get` 会静默取第一个，于是「前端拼 URL 时重复拼了一个参数」
 * 在 JVM 上是 400、在 TS 上是 200 —— 这类分叉只会在切换后端那天暴露。
 */

/**
 * 三个模块**尚未实现**的写侧端点。
 *
 * 它们必须出现在路由表里：旧协议里「路由匹配 → 鉴权 → 参数解析 → 实现」是四个
 * 独立步骤，未实现的端点仍是一条真实路由 —— 匿名访问得 401，带令牌访问得
 * 「端点没迁」的 404。若干脆不声明，匿名探测会拿到 404，外部就能靠 401/404 的
 * 差别把「哪些端点没迁」读出来。
 *
 * 三个模块的清单完全一样（`enabledOperations` 相同），所以写成一处；逐个手工
 * 重复只会制造「改了其中一个漏掉另两个」。
 *
 * ## `export-excel` **不在**这里，它是真 404
 *
 * 上一版把它当「已注册、未实现」列了进来，于是 `/infra/config/export-excel`
 * 的匿名 GET 从 JVM 的 `404|404` 变成 `200|401` —— `tests/contracts/anonymous-matrix.test.ts`
 * 的 204 × 4 逐格矩阵当场抓出 12 处错位（三个模块 × 4 方法）。
 *
 * 这三个模块的契约里没有 `EXPORT` 能力（Kotlin `enabledOperations` 不导出它，
 * 与 role 相反：role 的 `export-excel` 匿名是 401）。「预留」只适用于
 * **路由树里真实存在**的端点，路径根本不存在时补进路由表就是凭空造端点 ——
 * 而且造出来的是一条匿名可见的端点，方向正好反了。
 */
function CRUD_RESERVED(routeKey: string): readonly { method: string; path: string }[] {
  return [
    { method: 'POST', path: `${routeKey}/create` },
    { method: 'POST', path: `${routeKey}/upsert` },
    { method: 'PUT', path: `${routeKey}/update` },
    { method: 'DELETE', path: `${routeKey}/delete` },
    { method: 'DELETE', path: `${routeKey}/delete-list` },
  ]
}
