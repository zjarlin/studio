import { NOT_HANDLED, type LegacyRouteModule, type LegacyRouteRequest } from '@zjarlin/system-api/shared'
import { jsonObjectBody } from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { ConfigCondition, FoundationApi } from './contract.ts'
import {
  configKeyOf,
  dictionaryTypeOf,
  identifierOf,
  optionalBooleanOf,
  optionalIntOf,
  optionalTextOf,
  pageNumberOf,
  pageSizeOf,
} from './parameters.ts'

/**
 * `SIMPLE_LIST` 的六个别名路径。
 *
 * 逐字对齐 `CrudController.registerCrudOperations` 的 `SIMPLE_LIST_PATHS`。
 * 六个都要装：`/list` 是旧 Avue 页面用的、`/list-all-simple` 是选择器用的，
 * 少装一个的症状是「某个下拉框安静地变空」—— 请求 404 被 `request.ts` 的
 * 错误处理吞成空数组，页面照常渲染。
 *
 * `/list-by-condition` 同时出现在这里和写侧：`GET` 走 `simpleList`，
 * `POST` 走 `listByCondition`（Kotlin 两处各注册一次，路径相同、方法不同）。
 */
const SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list',
  '/list',
  '/list-all',
  '/list-simple',
  '/list-all-simple',
  '/list-by-condition',
]

/**
 * 把相对别名展开成绝对路径。
 *
 * Kotlin 侧这六个串是**挂在 `route(spec.path)` 内部**注册的（`get(path)` 相对于
 * 该 Route 节点），所以源码里是 `"/list"` 这种相对写法；一旦照抄成常量再和
 * `path`（适配器给的绝对路径，如 `/system/dict-data/list`）比较，六个别名**全部
 * 静默不命中** —— 请求落到路由的兜底 `NOT_HANDLED`，宿主再翻成 404。
 * 症状是「下拉框安静地变空」（`request.ts` 把 404 吞成空数组），比报错更难查。
 * 这一条是跑 `route.test.ts` 时暴露出来的：`get('/system/dict-data/simple-list')`
 * 回 `NOT_HANDLED`。
 */
function simpleListPaths(routeKey: string): ReadonlySet<string> {
  return new Set(SIMPLE_LIST_ALIASES.map((alias) => `${routeKey}${alias}`))
}

/** 三个模块的 `routeKey`；与 Kotlin `Controller.routeKey` 逐字一致。 */
const DICT_DATA_ROUTE_KEY = '/system/dict-data'
const DICT_TYPE_ROUTE_KEY = '/system/dict-type'
const CONFIG_ROUTE_KEY = '/infra/config'

const DICT_DATA_SIMPLE_LIST_PATHS = simpleListPaths(DICT_DATA_ROUTE_KEY)
const DICT_TYPE_SIMPLE_LIST_PATHS = simpleListPaths(DICT_TYPE_ROUTE_KEY)
const CONFIG_SIMPLE_LIST_PATHS = simpleListPaths(CONFIG_ROUTE_KEY)

/** 分页端点的默认值，与 `CrudController` 的 `?: 1` / `?: 10` 一致。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * `/system/dict-data` 的旧协议路由。
 *
 * 只装**读**端点。写侧（`create` / `upsert` / `update` / `delete` / `delete-list` /
 * `export-excel`）与 `/system/post` 尚未迁移，打过来回 `NOT_HANDLED`，适配器翻成
 * HTTP 404 `请求地址不存在`（Ktor `StatusPages` 里唯一真 404 的分支），与迁移前完全一致。
 *
 * 为什么不先装半个写侧：`/infra/config/create` 依赖
 * `SystemConfigCrudMutationImpl`（`type` 未提交时补 2）与审计字段填充，两件事都在
 * CRUD 事务里；只搬 `INSERT` 会让「新增成功但 `type` 是 NULL」——而 `type` 列是
 * `NOT NULL DEFAULT 2`，于是失败变成 500 而不是 400。**半搬比不搬更难排查。**
 */
export function dictDataRouteModule(foundation: FoundationApi): LegacyRouteModule {
  return {
    routeKey: DICT_DATA_ROUTE_KEY,
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && DICT_DATA_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.dictDataSimpleList()
      }
      if (request.method === 'GET' && path === '/system/dict-data/page') {
        return foundation.dictDataPage({
          pageNo: pageNumberOf(single(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(single(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(single(query, 'keyword'), 'keyword'),
          status: optionalIntOf(single(query, 'status'), 'status'),
          dictType: optionalTextOf(single(query, 'dictType'), 'dictType'),
        })
      }
      if (request.method === 'GET' && path === '/system/dict-data/get') {
        return foundation.dictDataGet(identifierOf(single(query, 'id')))
      }
      if (request.method === 'GET' && path === '/system/dict-data/type') {
        return foundation.dictDataByType(dictionaryTypeOf(single(query, 'type')))
      }
      if (request.method === 'POST' && path === '/system/dict-data/list-by-condition') {
        return foundation.dictDataListByCondition(await jsonObjectBody(request))
      }
      return NOT_HANDLED
    },
  }
}

/** `/system/dict-type` 的旧协议路由。 */
export function dictTypeRouteModule(foundation: FoundationApi): LegacyRouteModule {
  return {
    routeKey: DICT_TYPE_ROUTE_KEY,
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && DICT_TYPE_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.dictTypeSimpleList()
      }
      if (request.method === 'GET' && path === '/system/dict-type/page') {
        return foundation.dictTypePage({
          pageNo: pageNumberOf(single(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(single(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(single(query, 'keyword'), 'keyword'),
          status: optionalIntOf(single(query, 'status'), 'status'),
          dictType: optionalTextOf(single(query, 'dictType'), 'dictType'),
        })
      }
      if (request.method === 'GET' && path === '/system/dict-type/get') {
        return foundation.dictTypeGet(identifierOf(single(query, 'id')))
      }
      if (request.method === 'GET' && path === '/system/dict-type/jdbc2enum-options') {
        return foundation.dictJdbc2EnumOptions()
      }
      if (request.method === 'POST' && path === '/system/dict-type/list-by-condition') {
        return foundation.dictTypeListByCondition(await jsonObjectBody(request))
      }
      return NOT_HANDLED
    },
  }
}

/**
 * `/infra/config` 的旧协议路由。
 *
 * `get-value-by-key` 是宿主读系统参数的官方入口（前端 `getConfigKey`），
 * 它回**数组**而不是单值 —— 保留这个形状是协议的一部分。
 */
export function configRouteModule(foundation: FoundationApi): LegacyRouteModule {
  return {
    routeKey: CONFIG_ROUTE_KEY,
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && CONFIG_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.configSimpleList(configCondition(query))
      }
      if (request.method === 'GET' && path === '/infra/config/page') {
        return foundation.configPage(
          {
            pageNo: pageNumberOf(single(query, 'pageNo'), DEFAULT_PAGE_NO),
            pageSize: pageSizeOf(single(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          },
          configCondition(query),
        )
      }
      if (request.method === 'GET' && path === '/infra/config/get') {
        return foundation.configGet(identifierOf(single(query, 'id')))
      }
      if (request.method === 'GET' && path === '/infra/config/get-value-by-key') {
        return foundation.configValuesByKey(configKeyOf(single(query, 'key')))
      }
      if (request.method === 'POST' && path === '/infra/config/list-by-condition') {
        return foundation.configListByCondition(await jsonObjectBody(request))
      }
      return NOT_HANDLED
    },
  }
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
  const raw = (name: string): string | undefined => firstValue(query, name) ?? undefined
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
function single(query: URLSearchParams, name: string): string | null {
  const values = query.getAll(name)
  if (values.length === 0) {
    return null
  }
  if (values.length > 1) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return values[0] ?? null
}

/**
 * 读一个「CRUD 条件参数」。
 *
 * 与 `single` 的区别不是随手写的：条件走 `crudQueryConditions()`
 * （`request.queryParameters.entries().associate { … }`），重复键是**后覆盖前**，
 * 最终值是一个 `List<String>`，而各运算符取 `firstOrNull()` —— 净效果是
 * **取第一个**且**不报错**。真库实测 `?key=a&key=b` 回 7 行（按 `a` 过滤）、
 * `?visible=true&visible=false` 回 16 行（按 `true` 过滤）。
 */
function firstValue(query: URLSearchParams, name: string): string | null {
  const values = query.getAll(name)
  return values.length === 0 ? null : values[0] ?? null
}
