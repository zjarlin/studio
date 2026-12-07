import {
  crudDetailOf,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  receiveCrudWriteBody,
  SIMPLE_LIST_ALIASES,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { defineRouteApp, receiveTextBody, type AnyElysia, type RouteApp } from '@zjarlin/platform-http/backend'
import type {
  ConfigCondition,
  FoundationApi,
  FoundationWriteApi,
  FoundationWriteModelCode,
} from './contract.ts'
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
 * 三个模块在接口库里的名字与分栏。
 *
 * 字典数据与字典类型同属「字典」一栏（它们是同页左右两块），系统参数单独一栏
 * 「系统参数」—— 它虽然落在 `/infra/**` 前缀下，但页面在系统管理里，
 * 按前缀兜底会把它分到「基础设施」，与它实际的位置不符。
 */
const DICT_DATA_META: LegacyCrudMetadata = { displayName: '字典数据', tag: '字典' }
const DICT_TYPE_META: LegacyCrudMetadata = { displayName: '字典类型', tag: '字典' }
const CONFIG_META: LegacyCrudMetadata = { displayName: '系统参数', tag: '系统参数' }

/**
 * 六个 `simple-list` 别名：Kotlin `CrudController` 在 `route(path)` 内部逐个
 * `get(alias)` 注册，所以它们与 `/page` 是**并列**的六条真实路由。
 *
 * 抽成函数而不是在两个工厂里各抄六遍：字典数据与字典类型走的是同一个
 * `FoundationApi`，六条各自的处理器逐字相同。`crudDetailOf(meta, 'SIMPLE_LIST')`
 * 给它们同一句说明 —— 接口库里它们本来就该是同一张卡片的六个地址。
 */
function installSimpleListAliases(
  app: AnyElysia,
  foundation: FoundationApi,
  model: 'dictData' | 'dictType',
  meta: LegacyCrudMetadata,
): AnyElysia {
  let configured = app
  for (const alias of SIMPLE_LIST_ALIASES) {
    configured = configured.get(
      alias,
      () => model === 'dictData' ? foundation.dictDataSimpleList() : foundation.dictTypeSimpleList(),
      { detail: crudDetailOf(meta, 'SIMPLE_LIST') },
    )
  }
  return configured
}

/**
 * `/infra/config` 的六个别名：与字典那两条**不同**，它们**认条件**
 * （`?category=biz` 实测回 1 行），条件解析与 `page` 共用 `configCondition()`。
 */
function installConfigSimpleListAliases(app: AnyElysia, foundation: FoundationApi): AnyElysia {
  let configured = app
  for (const alias of SIMPLE_LIST_ALIASES) {
    configured = configured.get(
      alias,
      ({ request }) => foundation.configSimpleList(configCondition(searchParamsOf(request))),
      { detail: crudDetailOf(CONFIG_META, 'SIMPLE_LIST') },
    )
  }
  return configured
}

/**
 * 五条写端点：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 三个模块的清单与语义**完全相同**（Kotlin 侧就是同一个 `PersistentCrudOperations`），
 * 差别只有「哪个模型」。写三遍的后果不是多 30 行，而是三份会各自漂移的
 * 「哪个方法配哪个路径」。
 *
 * ## 请求体走宽容通道
 *
 * `receiveCrudWriteBody` 而不是 `receiveJsonBody`：这两个模块的写端点在 JVM 上是
 * `call.receiveCrudEntity<T>()` = `receiveText()` + `readValue`，**不看 Content-Type**
 * —— `text/plain` 与完全不带 Content-Type 的合法 JSON 都是 200（`g4.py` 前两组）。
 * `receiveJsonBody` 会在这两条载荷上给 400，那是 `/system/post` 抄 role/dept 的旧口径。
 *
 * ## `delete-list` 的 `ids` 只认重复参数
 *
 * `?ids=a&ids=b` 合法，`?ids=a,b` 在 JVM 上是 `400 请求参数 ids 格式错误`
 * （`g2.py`：`val ids: List<Long>` 每个取值各转一个 `Long`，逗号不是分隔符）。
 * `legacyIdentifiers` 逐字复刻这条，**不要**在这里补一层逗号切分 —— 前端的
 * `deleteXxxList()` 正是 `ids.join(',')`，补切分就等于悄悄修掉一个前端 bug，
 * 而迁移的判据是「同一请求两端同结果」。
 */
function writeEndpoints(
  app: AnyElysia,
  write: FoundationWriteApi,
  model: FoundationWriteModelCode,
  meta: LegacyCrudMetadata,
): AnyElysia {
  return app
    .post('/create', ({ context, rawBody }) =>
      write.create(model, context, receiveCrudWriteBody(rawBody)),
      { detail: crudDetailOf(meta, 'CREATE') })
    .post('/upsert', ({ context, rawBody }) =>
      write.upsert(model, context, receiveCrudWriteBody(rawBody)),
      { detail: crudDetailOf(meta, 'UPSERT') })
    .put('/update', ({ context, rawBody }) =>
      write.update(model, context, receiveCrudWriteBody(rawBody)),
      { detail: crudDetailOf(meta, 'UPDATE') })
    .delete('/delete', ({ request }) =>
      write.delete(model, legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))),
      { detail: crudDetailOf(meta, 'DELETE') })
    .delete('/delete-list', ({ request }) =>
      write.deleteList(model, legacyIdentifiers(searchParamsOf(request), 'ids')),
      { detail: crudDetailOf(meta, 'DELETE_LIST') })
}

/**
 * `/system/dict-data` 的旧协议路由：读侧 15 条 + 写侧 5 条。
 *
 * 读端点走 {@link FoundationApi}，写端点走 {@link FoundationWriteApi}（同一个引擎跑
 * 三个模型，见 `service/foundation-write.ts`）。三段路由的差别只有 `routeKey` 与
 * 模型名，所以写端点抽成 {@link writeEndpoints} 一份。
 *
 * ## 为什么写端点要在路由表里
 *
 * 旧协议里「路由匹配 → 鉴权 → 参数解析 → 实现」是四个**独立**步骤：少注册一条，
 * 匿名探测拿到的是 404 而不是 401，外部就能靠这个差别读出「哪些端点没迁」。
 * `tests/contracts/anonymous-matrix.test.ts` 逐格回放这一列 ——
 * `create` / `upsert` / `update` / `delete` / `delete-list` 全是 `200|401`。
 *
 * ## `export-excel` **不**注册
 *
 * 三个模型的契约 `enabledOperations` 里没有 `EXPORT`（与 `role` 相反）：
 * 真 JVM 上 `GET /infra/config/export-excel` 匿名也是 `404|404` —— 那条路径根本
 * 不存在。补一条「注册但未实现」会让它从 404 变成 401，等于凭空造了一个端点。
 */
export function dictDataRouteApp(
  foundation: FoundationApi,
  write: FoundationWriteApi,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(DICT_DATA_ROUTE_KEY, (app) =>
    writeEndpoints(
      installSimpleListAliases(
        app
          .get('/page', ({ request }) => {
            const query = searchParamsOf(request)
            return foundation.dictDataPage({
              pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
              pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
              keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
              status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
              dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
            })
          }, { detail: crudDetailOf(DICT_DATA_META, 'PAGE') })
          .get('/get', ({ request }) =>
            foundation.dictDataGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))),
          { detail: crudDetailOf(DICT_DATA_META, 'GET') })
          // `DictDataController` 手写的第六个读端点。它曾经漏在声明表里，于是
          // 「端点写了、单测直接调 handle 也过、打真宿主却 404」—— 两者的响应逐字相同。
          // 现在声明由 `app.routes` 反查，这一类不会再发生。
          .get('/type', ({ request }) =>
            foundation.dictDataByType(dictionaryTypeOf(legacySingleParameter(searchParamsOf(request), 'type'))),
          { detail: { summary: '按字典类型取字典数据', tags: [DICT_DATA_META.tag] } })
          .post('/list-by-condition', ({ rawBody }) =>
            foundation.dictDataListByCondition(receiveTextBody(rawBody)),
          { detail: crudDetailOf(DICT_DATA_META, 'LIST_BY_CONDITION') }),
        foundation,
        'dictData',
        DICT_DATA_META,
      ),
      write,
      'dictData',
      DICT_DATA_META,
    ),
  )
}

/** `/system/dict-type` 的旧协议路由（读侧带一个 `jdbc2enum-options`）。 */
export function dictTypeRouteApp(
  foundation: FoundationApi,
  write: FoundationWriteApi,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(DICT_TYPE_ROUTE_KEY, (app) =>
    writeEndpoints(
      installSimpleListAliases(
        app
          .get('/page', ({ request }) => {
            const query = searchParamsOf(request)
            return foundation.dictTypePage({
              pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
              pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
              keyword: optionalTextOf(legacySingleParameter(query, 'keyword'), 'keyword'),
              status: legacyOptionalInt(legacySingleParameter(query, 'status'), 'status'),
              dictType: optionalTextOf(legacySingleParameter(query, 'dictType'), 'dictType'),
            })
          }, { detail: crudDetailOf(DICT_TYPE_META, 'PAGE') })
          .get('/get', ({ request }) =>
            foundation.dictTypeGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))),
          { detail: crudDetailOf(DICT_TYPE_META, 'GET') })
          .get('/jdbc2enum-options', () => foundation.dictJdbc2EnumOptions(),
            { detail: { summary: '取枚举型字典的可选值', tags: [DICT_TYPE_META.tag] } })
          .post('/list-by-condition', ({ rawBody }) =>
            foundation.dictTypeListByCondition(receiveTextBody(rawBody)),
          { detail: crudDetailOf(DICT_TYPE_META, 'LIST_BY_CONDITION') }),
        foundation,
        'dictType',
        DICT_TYPE_META,
      ),
      write,
      'dictType',
      DICT_TYPE_META,
    ),
  )
}

/**
 * `/infra/config` 的旧协议路由。
 *
 * `get-value-by-key` 是宿主读系统参数的官方入口（前端 `getConfigKey`），
 * 它回**数组**而不是单值 —— 保留这个形状是协议的一部分。
 *
 * 这个模块的删除是**物理**删除（`infra_config` 没有 `deleted` 列），由写服务按
 * 模型元数据分派，路由层看不出来也不该看出来。
 */
export function configRouteApp(
  foundation: FoundationApi,
  write: FoundationWriteApi,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(CONFIG_ROUTE_KEY, (app) =>
    writeEndpoints(
      installConfigSimpleListAliases(
        app
          .get('/page', ({ request }) => {
            const query = searchParamsOf(request)
            return foundation.configPage(
              {
                pageNo: pageNumberOf(legacySingleParameter(query, 'pageNo'), DEFAULT_PAGE_NO),
                pageSize: pageSizeOf(legacySingleParameter(query, 'pageSize'), DEFAULT_PAGE_SIZE),
              },
              configCondition(query),
            )
          }, { detail: crudDetailOf(CONFIG_META, 'PAGE') })
          .get('/get', ({ request }) =>
            foundation.configGet(legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'))),
          { detail: crudDetailOf(CONFIG_META, 'GET') })
          .get('/get-value-by-key', ({ request }) =>
            foundation.configValuesByKey(configKeyOf(legacySingleParameter(searchParamsOf(request), 'key'))),
          { detail: { summary: '按参数键取参数值', tags: [CONFIG_META.tag] } })
          .post('/list-by-condition', ({ rawBody }) =>
            foundation.configListByCondition(receiveTextBody(rawBody)),
          { detail: crudDetailOf(CONFIG_META, 'LIST_BY_CONDITION') }),
        foundation,
      ),
      write,
      'systemConfig',
      CONFIG_META,
    ),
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
