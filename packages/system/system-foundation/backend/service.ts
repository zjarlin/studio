import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/tgm-ext/backend'
import {
  entityFilters,
  type EntityFilterSpec,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  ConfigCondition,
  ConfigRow,
  ConfigView,
  DictDataAuditedView,
  DictDataPageQuery,
  DictDataRow,
  DictDataView,
  DictJdbc2EnumOptions,
  DictJdbc2EnumTargetModuleOption,
  DictTypeAuditedView,
  DictTypePageQuery,
  DictTypeRow,
  DictTypeView,
  FoundationApi,
  FoundationDbConnection,
  FoundationPage,
  FoundationPageQuery,
} from './contract.ts'
import {
  configView,
  dictDataAuditedView,
  dictDataView,
  dictTypeAuditedView,
  dictTypeView,
} from './rows.ts'

/** 与 `FoundationConstants` 逐字一致：枚举生成的缺省输出模式与包名。 */
const DEFAULT_ENUM_OUTPUT_MODE = 'source'
const DEFAULT_ENUM_OUTPUT_PACKAGE = 'site.addzero.generated'

/**
 * 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。
 *
 * 用**模型名**而不是 import 那几个实体常量：本包只依赖 `tgm-ext` 的端口
 * 形状，实体注册是宿主的责任（`registerGrmModels()` 从 `SYSTEM_ENTITIES` 建模型）。
 * 名字打错会在第一次查询时报 `tgm-ext: 模型 "X" 没有对应的描述符` —— 可诊断的失败。
 */
const DICT_DATA_MODEL = 'DictData'
const DICT_TYPE_MODEL = 'DictType'
const CONFIG_MODEL = 'SystemConfig'

/**
 * 逻辑删除判据：`deleted <> 1`。
 *
 * `deleted` 列带 `@LogicalDeleted("1")`（`entity-model/entities.ts`），Jimmer 会给
 * **每一条**实体查询自动补上「未删除」谓词 —— 模拟分页也不例外（`findDictDataPage`
 * 是 `createQuery`，不是裸 SQL）。换 ORM 之后那一位语义没有自动来源，所以它是
 * **显式**判据。少这一条时被逻辑删除的字典项会重新出现在下拉里，而前端按
 * `dictType` 取字典是「全站每个表单都走」的路径。
 *
 * 判据本体写在一处（而不是每个调用点各写一遍）：六个读端点 + 三条 `page` +
 * 三条 `get` + 三条 `list-by-condition` 全都要它。
 */
const NOT_DELETED: FieldFilter = { kind: 'notEquals', property: 'deleted', value: 1 }

/**
 * 三个模型的投影属性（**模型属性名**，驼峰）。
 *
 * 不手写 `CAST(... AS TEXT)`：描述符把 `id` / `updater` / `creator` 声明成 `bigint`，
 * `db.queries()` 就自动投影成 `cast(<列> as text)`（见 `tgm-ext/backend/text.ts`）。
 * 迁移前那份 14 行 × 5 张的手写投影列表连同它「为什么必须写字面列名」的注释一起删掉了
 * —— 现在读侧与 `db.view()` 是同一套口径，不会再出现「某条路径忘了 cast」。
 *
 * 两份字典数据列表的差别（CRUD 形状 vs 整行形状）照抄 Jimmer 的 fetcher 差异，
 * 见 `contract.ts` 的 `DictDataView` 注释。
 */
const DICT_DATA_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'colorType', 'cssClass', 'dictType', 'label',
  'remark', 'sort', 'status', 'value',
]

const DICT_DATA_AUDITED_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'colorType',
  'cssClass', 'dictType', 'label', 'remark', 'sort', 'status', 'value',
]

/**
 * 字典类型的 CRUD 投影。
 *
 * `enumOutputPackage` **在这里**（`jdbc2enum-options` 要读它算 `outputPackages` 与
 * 默认输出包），但 `dictTypeView()` 不把它写进响应 —— 真库这一列全为 NULL，而
 * Kotlin 的 `responseFetcher` 不含它。两件事分开：投影是「读什么」，形状是「报什么」。
 */
const DICT_TYPE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'name', 'remark', 'status', 'type',
  'ownerPackage', 'enumOutputMode', 'enumOutputPackage', 'enumTargetModule',
]

const DICT_TYPE_AUDITED_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'name',
  'remark', 'status', 'type', 'ownerPackage', 'enumOutputMode', 'enumOutputPackage',
  'enumTargetModule',
]

/** `infra_config` 的投影；没有 `deleted`，也没有 `updater` / `creator`（见 `configView`）。 */
const CONFIG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'category', 'key', 'name', 'remark', 'type',
  'visible', 'value', 'deletable',
]

/**
 * 排序子句：写**模型属性名**，端口把它翻成 `ExpressionOrder(table[property], desc)`。
 *
 * 迁移前这里写的是 `别名.属性名`（`d.sort`），理由是被投影改过名的 `ORDER BY id`
 * 会解析到**输出别名**那个文本列，于是 `9…` < `2120…` 变成字典序倒排。端口走的是
 * `ExpressionOrder(table.id, …)`，别名不参与解析，所以那个坑在结构上消失了 ——
 * 这也正是 `tgm-ext/backend/query.ts` 不用 `fetchPage` 的原因之一（见该文件头）。
 */
const DICT_DATA_ORDER_BY_SORT: readonly QueryOrder[] = [
  { property: 'sort', direction: 'asc' },
  { property: 'id', direction: 'asc' },
]
const ORDER_BY_ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]
const DICT_TYPE_ORDER_BY_TYPE: readonly QueryOrder[] = [{ property: 'type', direction: 'asc' }]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * `pageSize` 的三个「不限」取值，逐字对齐 Jimmer `fetchPage` 的判据。
 *
 * `-1` 是平台约定（部门、字典、参数、角色都用它）；`0` 与 `Int.MAX_VALUE` 是 Jimmer
 * 自己的判据（`limit <= 0` 就不下发 `LIMIT`）。只抄显式的那一条会让 `pageSize=0`
 * 掉进「offset 越界」分支 —— 而 JVM 回全量（182 实测 `pageSize=0&pageNo=0` 回 831 行）。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** `system_dict_data` 的两条 `page` 端点共用的 `queryFields` 判据。 */
const DICT_DATA_PAGE_FIELDS_KEYWORD_COLUMNS: readonly string[] = ['label', 'value', 'dictType']

/**
 * `MODEL:systemConfig.queryFields`（`page` / `simple-list` 共用）。
 *
 * 顺序是可见行为：两个参数都非法时先报靠前的那个。条目的 `kind` 来自契约的运算符
 * ——`category` / `remark` / `type` / `value` / `visible` 是 **EQ**，`key` / `name` 是
 * **LIKE(ANYWHERE)**。把 `category` 也做成模糊会让 `category=url` 连
 * `category=url-extra` 一起带出来（182 实测 `?category=biz` 只回 1 行）。
 */
const CONFIG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'category', property: 'category', kind: 'text', errorName: 'category' },
  { parameter: 'key', property: 'key', kind: 'like', errorName: 'key' },
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'type', property: 'type', kind: 'int', errorName: 'type' },
  { parameter: 'value', property: 'value', kind: 'text', errorName: 'value' },
  { parameter: 'visible', property: 'visible', kind: 'boolean', errorName: 'visible' },
]

/**
 * `POST …/list-by-condition` 的判据表（Jimmer `buildCondition`，不是 `queryFields`）。
 *
 * - 字符串属性一律 `ilike '%v%'`（**不 trim**，空白视为「没提交」）；
 * - `id` / `sort` / `status` 是精确等于，`coerceIntegerText` 会把 JSON 数字 `1.9`
 *   截成 `1`（`ACCEPT_FLOAT_AS_INT`）而把字符串 `"1.9"` 判成 400；
 * - `updater` / `creator` 是关联：**对象或 `null` 合法但不过滤**，标量是 400
 *   `请求参数 <name> 格式错误`（182 实测 `{"creator":1}` 是 Jackson 英文栈、
 *   `{"creator":{"id":1}}` 回全量）；
 * - 未登记的键（含 `deleted` / `createTime` / `updateTime`）静默忽略
 *   （JVM `FAIL_ON_UNKNOWN_PROPERTIES` 是关的，`{"zzz":1}` 实测回 831 行）。
 */
const DICT_DATA_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    colorType: { property: 'colorType', kind: 'text' },
    cssClass: { property: 'cssClass', kind: 'text' },
    dictType: { property: 'dictType', kind: 'text' },
    label: { property: 'label', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    value: { property: 'value', kind: 'text' },
    status: { property: 'status', kind: 'int' },
    sort: { property: 'sort', kind: 'int' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
  },
}

const DICT_TYPE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    type: { property: 'type', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    ownerPackage: { property: 'ownerPackage', kind: 'text' },
    enumOutputMode: { property: 'enumOutputMode', kind: 'text' },
    enumOutputPackage: { property: 'enumOutputPackage', kind: 'text' },
    enumTargetModule: { property: 'enumTargetModule', kind: 'text' },
    status: { property: 'status', kind: 'int' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
  },
}

const CONFIG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    category: { property: 'category', kind: 'text' },
    key: { property: 'key', kind: 'text' },
    name: { property: 'name', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    value: { property: 'value', kind: 'text' },
    type: { property: 'type', kind: 'int' },
    visible: { property: 'visible', kind: 'boolean' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
  },
}

/**
 * 字典与系统参数的读侧实现。
 *
 * 逐条对齐 Kotlin `SystemFoundationQueriesImpl` 与 `PersistentCrudOperations` 的读路径。
 * 这里有**三处**刻意与 JVM 不同，都是为了把 500 变成可解释的 400：
 *
 * 1. `pageSize < -1` → 400 `分页范围非法`。Kotlin 把它交给 Jimmer 算 offset，
 *    真库上回 500 `offset is too big`（182 实测 `pageSize=-2` 与 `-5` 都是）。
 *    前端没有任何一处在传负的 pageSize，这条只是「别让笔误变成 500」。
 * 2. 分页偏移超出安全整数时直接回空页 + 真实 `total`。`(pageNo-1)*pageSize`
 *    在 int32 边界上乘积可达 2^62，`Number` 已不能精确表示；把它绑进 SQL 会让
 *    PostgreSQL 收到一个被四舍五入的偏移。这类页永远不可能有数据。
 * 3. `list-by-condition` 的关联字段（`updater` / `creator`）回 400
 *    `请求参数 <name> 格式错误`。JVM 由 Jackson 抛一段英文
 *    （`Cannot construct instance of …SystemUserDraft$Builder`），
 *    照抄那段英文对前端毫无用处，也对不上任何既有文案分支。
 *
 * ## 为什么读侧走 `db.queries()` 而不是 `db.reads(view)`
 *
 * `reads()` 走 `SqlClient.findMany(view, { criteria })`，条件是 `Criteria` 那组固定
 * 操作符；而本仓的条件层产出的是**判据**（`FieldFilter[]`：`contains` 要 `EXACT`
 * 模式的 `ilike`、逻辑删除要 `<>`、`keyword` 要三列 `or`），`Criteria` 表达不了。
 * 谓词端口 `db.queries()` 走 `createQuery(model, fn)` + `where(predicate)`，判据的
 * 渲染（含两种方言的 `LIKE ... ESCAPE '\'`）收在 `tgm-ext` 一处。
 *
 * `@Single()` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致）。宿主因此
 * 不再 `new FoundationService(options.db)` —— 构造参数是 `Db`（ts-grm）而不是
 * `platform-db` 的 TypeORM 连接，手工 `new` 的两半都不成立。
 */
@Single()
export class FoundationService implements FoundationApi {
  constructor(@inject(GRM_DB) private readonly db: FoundationDbConnection) {}

  async dictDataSimpleList(): Promise<readonly DictDataView[]> {
    // **没有 ORDER BY**：Kotlin `PersistentCrudOperations.simpleList` 不排序，
    // 顺序就是表的物理顺序。前端 `useMenuNavigation` 与 `setDictMap` 只按
    // `dictType` 建映射，不依赖顺序；但加一个 `ORDER BY sort, id` 会让
    // 「同一 dictType 下 sort 相同的两项」在前端下拉里换位 —— 那是可见的变化，
    // 不是「顺手优化」。
    const rows = await this.port<DictDataRow>(DICT_DATA_MODEL, DICT_DATA_PROPERTIES)
      .list({ filters: [NOT_DELETED] })
    return rows.map(dictDataView)
  }

  async dictDataByType(type: string): Promise<readonly DictDataAuditedView[]> {
    const rows = await this.port<DictDataRow>(DICT_DATA_MODEL, DICT_DATA_AUDITED_PROPERTIES)
      .list({
        filters: [{ kind: 'equals', property: 'dictType', value: type }, NOT_DELETED],
        orders: DICT_DATA_ORDER_BY_SORT,
      })
    return rows.map(dictDataAuditedView)
  }

  async dictDataPage(query: DictDataPageQuery): Promise<FoundationPage<DictDataAuditedView>> {
    return this.page<DictDataRow, DictDataAuditedView>(
      DICT_DATA_MODEL,
      DICT_DATA_AUDITED_PROPERTIES,
      () => dictDataPageFilters(query),
      DICT_DATA_ORDER_BY_SORT,
      query,
      dictDataAuditedView,
    )
  }

  async dictDataGet(id: string): Promise<DictDataView | null> {
    const [row] = await this.port<DictDataRow>(DICT_DATA_MODEL, DICT_DATA_PROPERTIES)
      .list({ filters: [idFilter(id), NOT_DELETED] })
    return row === undefined ? null : dictDataView(row)
  }

  async dictDataListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictDataView[]> {
    const rows = await this.port<DictDataRow>(DICT_DATA_MODEL, DICT_DATA_PROPERTIES)
      .list({
        filters: [NOT_DELETED, ...entityFilters(condition, DICT_DATA_ENTITY_SPEC)],
        orders: ORDER_BY_ID_DESC,
      })
    return rows.map(dictDataView)
  }

  async dictTypeSimpleList(): Promise<readonly DictTypeView[]> {
    const rows = await this.port<DictTypeRow>(DICT_TYPE_MODEL, DICT_TYPE_PROPERTIES)
      .list({ filters: [NOT_DELETED] })
    return rows.map(dictTypeView)
  }

  async dictTypePage(query: DictTypePageQuery): Promise<FoundationPage<DictTypeAuditedView>> {
    return this.page<DictTypeRow, DictTypeAuditedView>(
      DICT_TYPE_MODEL,
      DICT_TYPE_AUDITED_PROPERTIES,
      () => dictTypePageFilters(query),
      ORDER_BY_ID_DESC,
      query,
      dictTypeAuditedView,
    )
  }

  async dictTypeGet(id: string): Promise<DictTypeView | null> {
    const [row] = await this.port<DictTypeRow>(DICT_TYPE_MODEL, DICT_TYPE_PROPERTIES)
      .list({ filters: [idFilter(id), NOT_DELETED] })
    return row === undefined ? null : dictTypeView(row)
  }

  async dictTypeListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictTypeView[]> {
    const rows = await this.port<DictTypeRow>(DICT_TYPE_MODEL, DICT_TYPE_PROPERTIES)
      .list({
        filters: [NOT_DELETED, ...entityFilters(condition, DICT_TYPE_ENTITY_SPEC)],
        orders: ORDER_BY_ID_DESC,
      })
    return rows.map(dictTypeView)
  }

  async dictJdbc2EnumOptions(): Promise<DictJdbc2EnumOptions> {
    const rows = await this.port<DictTypeRow>(DICT_TYPE_MODEL, DICT_TYPE_PROPERTIES)
      .list({ filters: [NOT_DELETED], orders: DICT_TYPE_ORDER_BY_TYPE })
    const types = rows.map(dictTypeView)
    const ownerPackages = distinctSorted(types.map((row) => row.ownerPackage))
    const outputPackages = distinctSorted(types.map((row) => row.enumOutputPackage))
    const grouped = new Map<string, DictTypeView[]>()
    for (const row of types) {
      const module = row.enumTargetModule
      if (module === undefined || module.trim().length === 0) continue
      const bucket = grouped.get(module) ?? []
      bucket.push(row)
      grouped.set(module, bucket)
    }
    const targetModules: DictJdbc2EnumTargetModuleOption[] = [...grouped.entries()]
      .map(([module, bucket]) => {
        const first = bucket[0] as DictTypeView
        return {
          value: module,
          label: module,
          ownerPackage: first.ownerPackage ?? '',
          ownerPackages: distinctSorted(bucket.map((row) => row.ownerPackage)),
          outputMode: first.enumOutputMode ?? DEFAULT_ENUM_OUTPUT_MODE,
          outputPackage: first.enumOutputPackage ?? DEFAULT_ENUM_OUTPUT_PACKAGE,
        }
      })
      .sort((left, right) => (left.value < right.value ? -1 : left.value > right.value ? 1 : 0))
    return {
      targetModules,
      ownerPackages,
      outputPackages,
      defaultOutputMode: DEFAULT_ENUM_OUTPUT_MODE,
      // `outputPackages.first() ?? DEFAULT`：真库这一列全为 NULL，所以实际总是缺省值；
      // 一旦有行填了输出包名，默认值会跟着取字典序最小的那个 —— 这是 Kotlin 的行为。
      defaultOutputPackage: outputPackages[0] ?? DEFAULT_ENUM_OUTPUT_PACKAGE,
    }
  }

  async configPage(
    query: FoundationPageQuery,
    condition: ConfigCondition,
  ): Promise<FoundationPage<ConfigView>> {
    return this.page<ConfigRow, ConfigView>(
      CONFIG_MODEL,
      CONFIG_PROPERTIES,
      () => configFilters(condition),
      ORDER_BY_ID_DESC,
      query,
      configView,
    )
  }

  async configSimpleList(condition: ConfigCondition): Promise<readonly ConfigView[]> {
    // 同样**没有 ORDER BY**：Kotlin `simpleList()` 不排序，实测真库顺序是插入顺序。
    // 但它**认条件**（`?category=biz` 实测回 1 行）—— 与「忽略一切参数」不同。
    const rows = await this.port<ConfigRow>(CONFIG_MODEL, CONFIG_PROPERTIES)
      .list({ filters: configFilters(condition) })
    return rows.map(configView)
  }

  async configListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly ConfigView[]> {
    const rows = await this.port<ConfigRow>(CONFIG_MODEL, CONFIG_PROPERTIES)
      .list({
        filters: entityFilters(condition, CONFIG_ENTITY_SPEC),
        orders: ORDER_BY_ID_DESC,
      })
    return rows.map(configView)
  }

  async configGet(id: string): Promise<ConfigView | null> {
    const [row] = await this.port<ConfigRow>(CONFIG_MODEL, CONFIG_PROPERTIES)
      .list({ filters: [idFilter(id)] })
    return row === undefined ? null : configView(row)
  }

  async configValuesByKey(key: string): Promise<readonly string[]> {
    // `config_key` 上有唯一约束，但 Kotlin 用的是 `createQuery(...).execute()`
    // 而不是 `findById`，回的是**列表**；保留列表形状是协议的一部分
    // （`getConfigKey` 的前端调用方直接拿 `data[0]`）。
    const rows = await this.port<{ readonly value: unknown }>(CONFIG_MODEL, ['value'])
      .list({ filters: [{ kind: 'equals', property: 'key', value: key }] })
    return rows.map((row) => (row.value === null || row.value === undefined ? '' : String(row.value)))
  }

  /**
   * 分页读。
   *
   * 五支的**次序**是契约（换顺序就换结果），照抄 Jimmer `fetchPage` 在真库上的行为
   * （182 逐条实测，`pageNo` / `pageSize` 交叉验证）：
   *
   * | 顺序 | 条件 | 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, 2147483647}` | 全量、`total` = 行数，**无视 `pageNo`**（含 0 / 负数） |
   * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize < -1` | 400 `分页范围非法` |
   * | 4 | 其余，但 `offset >= total` | `{list: [], total: <真实总数>}` |
   * | 5 | 其余 | `COUNT` + `LIMIT/OFFSET` |
   *
   * 第 2 支在第 3 支**之前**：实测 `pageNo=0&pageSize=-2` 回 `{[],"0"}` 不报错，
   * 而 `pageSize=-2` 单独是 400。这一版之前的实现把两支写反了（`pageSize < 0` 先判），
   * 于是同一个载荷得到 400 —— 与 `system-post` / `system-tenant` / `system-user`
   * 四处的次序都不一致，而那份次序正是 182 上实测出来的。
   *
   * `total` 必须是**字符串**：Kotlin `PageResult.total` 是 `Long`，PostgreSQL 的
   * `COUNT(*)` 是 `int8`、sql.js 给 number。`String(...)` 之前两种形状都出现过。
   *
   * 越界那一支（第 4 支）仍要**真实** `total`：前端拿它算总页数，`{list: [], total: "0"}`
   * 会让翻页控件直接塌成 1 页。实测 `?pageNo=99999&pageSize=2` 是 `{[], "831"}`。
   */
  private async page<Row extends object, View>(
    model: string,
    properties: readonly string[],
    filters: () => readonly FieldFilter[],
    orders: readonly QueryOrder[],
    query: FoundationPageQuery,
    map: (row: Row) => View,
  ): Promise<FoundationPage<View>> {
    const port = this.port<Row>(model, properties)
    if (UNLIMITED_PAGE_SIZES.has(query.pageSize)) {
      const rows = await port.list({ filters: filters(), orders })
      return { list: rows.map(map), total: String(rows.length) }
    }
    if (query.pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (query.pageSize < 0) {
      // 只剩 `pageSize === -2` 及更小的负数走到这里（-1 已被上面吃掉）。
      throw platformError('validation', '分页范围非法')
    }
    const offset = (query.pageNo - 1) * query.pageSize
    const total = await port.count({ filters: filters() })
    if (!Number.isSafeInteger(offset) || offset >= total) {
      // 见类注释第 2 条：这一页不可能有数据，但 `total` 仍要真实（前端拿它算总页数）。
      return { list: [], total: String(total) }
    }
    const rows = await port.range({ filters: filters(), orders, limit: query.pageSize, offset })
    return { list: rows.map(map), total: String(total) }
  }

  /**
   * 某模型的谓词读端口。
   *
   * 每次调用新取一个：`db.queries()` 内部按 `(modelName, properties)` 现建一个端口，
   * 而**投影**是端口的构造参数。缓存它等于把「某个端点少读一列」固化下来 —— 那不是
   * 性能问题，是键会静默消失。
   */
  private port<Row>(model: string, properties: readonly string[]): QueryPort<Row> {
    return this.db.queries<Row>(model, properties)
  }
}

/**
 * `?id=` / `get?id=` 的判据。
 *
 * `id` 是 `long`：值走**字符串**（19 位雪花编号过 `Number` 会丢精度），端口把它
 * 绑到 `id = $1` 上 —— PostgreSQL 按列类型推断参数类型，SQLite 按列亲和性转换，
 * 两种方言都精确。这里**不**写 `cast(id as text) = ...`：那会把主键上的索引废掉。
 */
function idFilter(id: string): FieldFilter {
  return { kind: 'equals', property: 'id', value: id }
}

/**
 * `system_dict_data/page` 的三条件。
 *
 * `keyword` 是**一个关键字同时搜三列**（JVM 手写了
 * `label ilike %kw% or value ilike %kw% or dictType ilike %kw%`），所以它是
 * `anyContains` 而不是三条 `contains` —— 判据之间恒为 AND，三条相邻就是
 * 「三列同时包含」，那是完全不同的一句话。
 *
 * `%` / `_` **不转义**（`keyword=%` 回全量、`keyword=_` 也回全量），反斜杠是转义符
 * （`keyword=\` 只命中真的含 `%` 的那行）。这一条由 `containsPattern()` 保证：模式由
 * 我们拼成 `%原文%`，上游 `$icontains` 的「已带 `%` 就不补」启发式不参与
 * （见 `tgm-ext/backend/like.ts` 文件头的 10 组对拍表）。
 */
function dictDataPageFilters(query: DictDataPageQuery): readonly FieldFilter[] {
  const filters: FieldFilter[] = [NOT_DELETED]
  if (query.keyword !== null) {
    filters.push({
      kind: 'anyContains',
      properties: DICT_DATA_PAGE_FIELDS_KEYWORD_COLUMNS,
      value: query.keyword,
    })
  }
  if (query.status !== null) {
    filters.push({ kind: 'equals', property: 'status', value: query.status })
  }
  if (query.dictType !== null) {
    // 精确等于（不是模糊）：与下面 `dict-type/page` 的同名参数**语义不同**，是
    // Kotlin 侧的既成事实（`table.dictType eq value` vs `table.type ilike value`）。
    filters.push({ kind: 'equals', property: 'dictType', value: query.dictType })
  }
  return filters
}

/** `system_dict_type/page` 的三条件。`dictType` 在这里是**模糊搜 `type` 列**。 */
function dictTypePageFilters(query: DictTypePageQuery): readonly FieldFilter[] {
  const filters: FieldFilter[] = [NOT_DELETED]
  if (query.keyword !== null) {
    filters.push({ kind: 'anyContains', properties: ['name', 'type'], value: query.keyword })
  }
  if (query.status !== null) {
    filters.push({ kind: 'equals', property: 'status', value: query.status })
  }
  if (query.dictType !== null) {
    filters.push({ kind: 'contains', property: 'type', value: query.dictType })
  }
  return filters
}

/**
 * `infra_config` 的列表条件（`page` / `simple-list` 共用）。
 *
 * ## 为什么要先「逗号切分、trim、丢空段、取第一个」，再转类型
 *
 * Kotlin 的 `CrudQueryPredicates.values()` 就是这个顺序，然后才交给
 * `QueryValueConverter.convertTo`。182 实测据此：
 *
 * ```
 * ?type=1,2          → 只按 `1` 过滤
 * ?visible=true,false→ 只按 `true` 过滤
 * ?category=biz,url  → 只按 `biz` 过滤
 * ?type= ,           → 不报错（丢空段后列表为空）
 * ```
 *
 * **先切分再转类型**才会得到这个结果；反过来在路由里先转类型会把这些载荷变成 400。
 * 这一段判据在 `system-api` 的 `parameterValues()` 里（六个模块共用一份），这里只
 * 把 `ConfigCondition` 的原始字符串包成它收的形状 —— 路由**不**解析它们
 * （见 `contract.ts` 的 `ConfigCondition` 注释）。
 */
function configFilters(condition: ConfigCondition): readonly FieldFilter[] {
  const raw: Record<string, readonly string[]> = {}
  for (const [name, value] of Object.entries(condition)) {
    if (value === undefined) continue
    raw[name] = [value]
  }
  return parameterFilters(raw as ParameterConditions, CONFIG_QUERY_FIELDS)
}

/** 非空值的去重升序；`undefined` / 空白被丢掉（`filter(String::isNotBlank)`）。 */
function distinctSorted(values: readonly (string | undefined)[]): string[] {
  const kept = new Set<string>()
  for (const value of values) {
    if (value === undefined || value.trim().length === 0) continue
    kept.add(value)
  }
  return [...kept].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}
