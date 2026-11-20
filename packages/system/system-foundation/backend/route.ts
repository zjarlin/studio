import {
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type LegacyRouteSpec,
} from '@zjarlin/system-api/shared'
import {
  SIMPLE_LIST_ALIASES,
  crudRouteSpecs,
  jsonObjectBody,
  legacyFirstParameter,
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
} from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { ConfigCondition, FoundationApi } from './contract.ts'
import {
  configKeyOf,
  dictionaryTypeOf,
  optionalBooleanOf,
  optionalTextOf,
  pageNumberOf,
  pageSizeOf,
} from './parameters.ts'

/**
 * `SIMPLE_LIST` 的六个别名路径。
 *
 * 从 `@zjarlin/system-api/backend` 引入而不是本地抄一份：同一份
 * `CrudController.SIMPLE_LIST_PATHS` 现在有三个消费方（本包的路由匹配表、
 * `crudRouteSpecs` 生成的声明、以及各功能包的 `handle`），三份副本必然漂移。
 * 少一个的症状是「某个下拉框安静地变空」—— 请求被 `request.ts` 吞成空数组，
 * 页面照常渲染。
 *
 * `/list-by-condition` 同时出现在这里和写侧：`GET` 走 `simpleList`，
 * `POST` 走 `listByCondition`（Kotlin 两处各注册一次，路径相同、方法不同）。
 */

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

/**
 * 三个模块共用的 CRUD 端点声明。
 *
 * 三者契约的 `enabledOperations` 完全一样（`CREATE` / `UPSERT` / `UPDATE` /
 * `DELETE` / `DELETE_LIST` / `GET` / `PAGE` / `SIMPLE_LIST` /
 * `LIST_BY_CONDITION`），**都没有** Excel 能力（182 实测三个模块的
 * `/export-excel` 全是 404）。逐模块重复一遍只会制造「改了其中一个漏掉另两个」
 * 的机会。
 */
function foundationRoutes(routeKey: string): readonly LegacyRouteSpec[] {
  return crudRouteSpecs(routeKey, {
    operations: [
      'CREATE', 'UPSERT', 'UPDATE', 'DELETE', 'DELETE_LIST',
      'GET', 'PAGE', 'SIMPLE_LIST', 'LIST_BY_CONDITION',
    ],
  })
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
    routes: [
      ...foundationRoutes(DICT_DATA_ROUTE_KEY),
      // `DictDataController` 手写的第六个读端点。
      //
      // 这一条曾经漏登记：`handle` 里明明实现了，但 `routes` 只列了 CRUD 那九个，
      // 于是适配器在**匹配阶段**就 404 了 —— `handle` 根本没被调用。症状是
      // 「端点写了、单测直接调 `handle` 也过、打真宿主却 404」，比「没实现」
      // 难查得多：两者的响应逐字相同（都是 `请求地址不存在`）。
      // 所以每个手写端点都必须同时出现在 `routes` 与 `handle` 两处。
      { method: 'GET', path: '/system/dict-data/type' },
    ],
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && DICT_DATA_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.dictDataSimpleList()
      }
      if (request.method === 'GET' && path === '/system/dict-data/page') {
        return foundation.dictDataPage({
          pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
          status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
          dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
        })
      }
      if (request.method === 'GET' && path === '/system/dict-data/get') {
        return foundation.dictDataGet(legacyIdentifier(legacySingleParameter(query, 'id')))
      }
      if (request.method === 'GET' && path === '/system/dict-data/type') {
        return foundation.dictDataByType(dictionaryTypeOf(legacySingleParameter(query, 'type')))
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
    routes: [
      ...foundationRoutes(DICT_TYPE_ROUTE_KEY),
      // `DictTypeController` 手写的第六个读端点（其余五个由 CRUD/别名派生）。
      { method: 'GET', path: '/system/dict-type/jdbc2enum-options' },
    ],
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && DICT_TYPE_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.dictTypeSimpleList()
      }
      if (request.method === 'GET' && path === '/system/dict-type/page') {
        return foundation.dictTypePage({
          pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
          pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
          status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
          dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
        })
      }
      if (request.method === 'GET' && path === '/system/dict-type/get') {
        return foundation.dictTypeGet(legacyIdentifier(legacySingleParameter(query, 'id')))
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
    routes: [
      ...foundationRoutes(CONFIG_ROUTE_KEY),
      // `SystemConfigController` 手写的第六个读端点：宿主读系统参数的官方入口
      // （前端 `getConfigKey`），回**数组**而不是单值。
      { method: 'GET', path: '/infra/config/get-value-by-key' },
    ],
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && CONFIG_SIMPLE_LIST_PATHS.has(path)) {
        return foundation.configSimpleList(configCondition(query))
      }
      if (request.method === 'GET' && path === '/infra/config/page') {
        return foundation.configPage(
          {
            pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
            pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
          },
          configCondition(query),
        )
      }
      if (request.method === 'GET' && path === '/infra/config/get') {
        return foundation.configGet(legacyIdentifier(legacySingleParameter(query, 'id')))
      }
      if (request.method === 'GET' && path === '/infra/config/get-value-by-key') {
        return foundation.configValuesByKey(configKeyOf(legacySingleParameter(query, 'key')))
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

