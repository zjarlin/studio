import { platformError } from '@zjarlin/platform-http/shared'
import { toDialectPlaceholders } from '@zjarlin/platform-db/shared'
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
 * 逻辑删除的过滤条件。
 *
 * `deleted` 列带 `@LogicalDeleted("1")`，Jimmer 会给**每一条**实体查询自动补上
 * 「未删除」谓词 —— 模拟分页也不例外（`findDictDataPage` 是 `createQuery`，
 * 不是裸 SQL）。少这一条时，被逻辑删除的字典项会重新出现在下拉里，
 * 而前端按 `dictType` 取字典是「全站每个表单都走」的路径。
 *
 * 写成 `<> 1` 而不是 `= 0`：Jimmer 对显式 `@LogicalDeleted("1")` 生成的是
 * 「不等于已删除值」。当前库两类行的取值只有 0/1，两者等价；`<> 1` 在出现
 * 其它历史取值时不会把行漏掉。
 */
const NOT_DELETED = 'deleted <> 1'

/** 字典数据的列投影（CRUD 形状：不含 `deleted` 与审计关联）。 */
const DICT_DATA_COLUMNS = `
  CAST(id AS TEXT) AS id,
  create_time, update_time,
  color_type, css_class, dict_type, label, remark, sort, status, value`.trim()

/** 字典数据的列投影（整行形状）。 */
const DICT_DATA_AUDITED_COLUMNS = `
  CAST(id AS TEXT) AS id,
  create_time, update_time,
  CAST(updater AS TEXT) AS updater,
  CAST(creator AS TEXT) AS creator,
  deleted, color_type, css_class, dict_type, label, remark, sort, status, value`.trim()

const DICT_TYPE_COLUMNS = `
  CAST(id AS TEXT) AS id,
  create_time, update_time,
  enum_output_mode, enum_output_package, enum_target_module,
  name, owner_package, remark, status, type`.trim()

const DICT_TYPE_AUDITED_COLUMNS = `
  CAST(id AS TEXT) AS id,
  create_time, update_time,
  CAST(updater AS TEXT) AS updater,
  CAST(creator AS TEXT) AS creator,
  deleted, enum_output_mode, enum_output_package, enum_target_module,
  name, owner_package, remark, status, type`.trim()

/**
 * 排序子句**必须写表限定的原始列名**。
 *
 * 投影里 `id` 被改名成 `CAST(id AS TEXT) AS id`，而 `ORDER BY id` 在两种方言里
 * 都会优先解析成**输出别名**（也就是那个文本列）—— 于是 `id DESC` 变成按字典序倒排
 * （`'9…'` < `'2120…'` 里 `9` 更大，`2120913414637051904` 会掉到中间），
 * 分页顺序与 `total` 对不上，前端翻页会重复/漏行。写成 `表.列` 就没有这个歧义。
 * 这一条是跑真 sql.js 时暴露出来的缺陷，不是理论风险。
 */
const DICT_DATA_ORDER_BY_SORT = 'ORDER BY system_dict_data.sort ASC, system_dict_data.id ASC'
const DICT_DATA_ORDER_BY_ID = 'ORDER BY system_dict_data.id DESC'
const DICT_TYPE_ORDER_BY_ID = 'ORDER BY system_dict_type.id DESC'
const DICT_TYPE_ORDER_BY_TYPE = 'ORDER BY system_dict_type.type ASC'
const CONFIG_ORDER_BY_ID = 'ORDER BY infra_config.id DESC'

const CONFIG_COLUMNS = `
  CAST(id AS TEXT) AS id,
  create_time, update_time,
  category, config_key, name, remark, type, visible, value`.trim()

/**
 * 字典与系统参数的读侧实现。
 *
 * 逐条对齐 Kotlin `SystemFoundationQueriesImpl` 与 `PersistentCrudOperations` 的
 * 读路径。这里有**三处**刻意与 JVM 不同，都是为了把 500 变成可解释的 400：
 *
 * 1. `pageSize < -1` → 400 `分页范围非法`。Kotlin 把它交给 Jimmer 算 offset，
 *    真库上回 500 `offset is too big`（实测 `pageSize=-2` 与 `-5` 都是）。
 *    前端没有任何一处在传负的 pageSize，这条只是「别让笔误变成 500」。
 * 2. 分页偏移超出安全整数时直接回空页 + 真实 `total`。`(pageNo-1)*pageSize`
 *    在 int32 边界上乘积可达 2^62，`Number` 已不能精确表示；把它绑进 SQL 会让
 *    PostgreSQL 收到一个被四舍五入的偏移。这类页永远不可能有数据。
 * 3. `list-by-condition` 的关联字段（`updater` / `creator`）回 400
 *    `请求参数 <name> 格式错误`。JVM 由 Jackson 抛一段英文
 *    （`Cannot construct instance of …SystemUserDraft$Builder`），
 *    照抄那段英文对前端毫无用处，也对不上任何既有文案分支。
 */
export class FoundationService implements FoundationApi {
  constructor(private readonly db: FoundationDbConnection) {}

  async dictDataSimpleList(): Promise<readonly DictDataView[]> {
    // **没有 ORDER BY**：Kotlin `PersistentCrudOperations.simpleList` 不排序，
    // 顺序就是表的物理顺序。前端 `useMenuNavigation` 与 `setDictMap` 只按
    // `dictType` 建映射，不依赖顺序；但加一个 `ORDER BY sort, id` 会让
    // 「同一 dictType 下 sort 相同的两项」在前端下拉里换位 —— 那是可见的变化，
    // 不是「顺手优化」。
    const rows = await this.rows<DictDataRow>(
      `SELECT ${DICT_DATA_COLUMNS} FROM system_dict_data WHERE ${NOT_DELETED}`,
    )
    return rows.map(dictDataView)
  }

  async dictDataByType(type: string): Promise<readonly DictDataAuditedView[]> {
    const rows = await this.rows<DictDataRow>(
      `SELECT ${DICT_DATA_AUDITED_COLUMNS} FROM system_dict_data
       WHERE dict_type = ? AND ${NOT_DELETED}
       ${DICT_DATA_ORDER_BY_SORT}`,
      [type],
    )
    return rows.map(dictDataAuditedView)
  }

  async dictDataPage(query: DictDataPageQuery): Promise<FoundationPage<DictDataAuditedView>> {
    const conditions: string[] = [NOT_DELETED]
    const values: unknown[] = []
    if (query.keyword !== null) {
      // `likeMode ANYWHERE` 只加两侧 `%`，**不转义**用户输入里的 `%` / `_` / `\`：
      // 真库实测 `keyword=%` 回全部 831 行、`keyword=_` 也回 831 行、
      // `keyword=\` 只回 value 恰为 `%` 的那一行（反斜杠是 LIKE 的转义符）。
      // 转义成字面量会让「搜 `_`」从「匹配任意单字符」变成「只匹配下划线」，
      // 那是行为变化，不是修复。
      // `LikeMode.ANYWHERE` 是**在两侧各加一个 `%`**，不是「把原文给 LIKE」。
      // 漏掉包裹时 `keyword=产品` 会变成「`label` 恰等于 `产品`」，真库实测
      // `keyword=产品` 回 2 行（`产品分类` / `产品`）、`keyword=目录` 回 1 行 ——
      // 都是子串匹配。这条是跑真库用例时暴露的：sql.js 上 `keyword=产品` 只回 1 行。
      const anywhere = `%${query.keyword}%`
      conditions.push(`(${this.ilike('label')} OR ${this.ilike('value')} OR ${this.ilike('dict_type')})`)
      values.push(anywhere, anywhere, anywhere)
    }
    if (query.status !== null) {
      conditions.push('status = ?')
      values.push(query.status)
    }
    if (query.dictType !== null) {
      conditions.push('dict_type = ?')
      values.push(query.dictType)
    }
    return this.page(
      `SELECT ${DICT_DATA_AUDITED_COLUMNS} FROM system_dict_data`,
      conditions,
      values,
      DICT_DATA_ORDER_BY_SORT,
      query,
      dictDataAuditedView,
    )
  }

  async dictDataGet(id: string): Promise<DictDataView | null> {
    const rows = await this.rows<DictDataRow>(
      `SELECT ${DICT_DATA_COLUMNS} FROM system_dict_data WHERE id = ? AND ${NOT_DELETED} LIMIT 1`,
      [id],
    )
    const row = rows[0]
    return row === undefined ? null : dictDataView(row)
  }

  async dictDataListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictDataView[]> {
    const { conditions, values } = entityConditions(condition, DICT_DATA_FIELDS, this.db.dialect)
    const where = [NOT_DELETED, ...conditions]
    const rows = await this.rows<DictDataRow>(
      `SELECT ${DICT_DATA_COLUMNS} FROM system_dict_data WHERE ${where.join(' AND ')} ${DICT_DATA_ORDER_BY_ID}`,
      values,
    )
    return rows.map(dictDataView)
  }

  async dictTypeSimpleList(): Promise<readonly DictTypeView[]> {
    const rows = await this.rows<DictTypeRow>(
      `SELECT ${DICT_TYPE_COLUMNS} FROM system_dict_type WHERE ${NOT_DELETED}`,
    )
    return rows.map(dictTypeView)
  }

  async dictTypePage(query: DictTypePageQuery): Promise<FoundationPage<DictTypeAuditedView>> {
    const conditions: string[] = [NOT_DELETED]
    const values: unknown[] = []
    if (query.keyword !== null) {
      const anywhere = `%${query.keyword}%`
      conditions.push(`(${this.ilike('name')} OR ${this.ilike('type')})`)
      values.push(anywhere, anywhere)
    }
    if (query.status !== null) {
      conditions.push('status = ?')
      values.push(query.status)
    }
    if (query.dictType !== null) {
      // 这里的 `dictType` 参数是**模糊**匹配 `type` 列（不是 `dict-data/page` 的
      // 精确等于）。同一个参数名在两张表上语义不同是 Kotlin 侧的既成事实
      // （`table.type ilike value` vs `table.dictType eq value`），照搬不改名 ——
      // 改名会让前端把同一个筛选框的值发到两个不同语义的参数上。
      conditions.push(this.ilike('type'))
      values.push(`%${query.dictType}%`)
    }
    return this.page(
      `SELECT ${DICT_TYPE_AUDITED_COLUMNS} FROM system_dict_type`,
      conditions,
      values,
      DICT_TYPE_ORDER_BY_ID,
      query,
      dictTypeAuditedView,
    )
  }

  async dictTypeGet(id: string): Promise<DictTypeView | null> {
    const rows = await this.rows<DictTypeRow>(
      `SELECT ${DICT_TYPE_COLUMNS} FROM system_dict_type WHERE id = ? AND ${NOT_DELETED} LIMIT 1`,
      [id],
    )
    const row = rows[0]
    return row === undefined ? null : dictTypeView(row)
  }

  async dictTypeListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictTypeView[]> {
    const { conditions, values } = entityConditions(condition, DICT_TYPE_FIELDS, this.db.dialect)
    const where = [NOT_DELETED, ...conditions]
    const rows = await this.rows<DictTypeRow>(
      `SELECT ${DICT_TYPE_COLUMNS} FROM system_dict_type WHERE ${where.join(' AND ')} ${DICT_TYPE_ORDER_BY_ID}`,
      values,
    )
    return rows.map(dictTypeView)
  }

  async dictJdbc2EnumOptions(): Promise<DictJdbc2EnumOptions> {
    const rows = await this.rows<DictTypeRow>(
      `SELECT ${DICT_TYPE_COLUMNS} FROM system_dict_type WHERE ${NOT_DELETED} ${DICT_TYPE_ORDER_BY_TYPE}`,
    )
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
    const { conditions, values } = configConditions(condition, this.db.dialect)
    return this.page(
      `SELECT ${CONFIG_COLUMNS} FROM infra_config`,
      conditions,
      values,
      CONFIG_ORDER_BY_ID,
      query,
      configView,
    )
  }

  async configSimpleList(condition: ConfigCondition): Promise<readonly ConfigView[]> {
    const { conditions, values } = configConditions(condition, this.db.dialect)
    const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`
    // 同样**没有 ORDER BY**：Kotlin `simpleList()` 不排序，实测真库顺序是插入顺序。
    const rows = await this.rows<ConfigRow>(`SELECT ${CONFIG_COLUMNS} FROM infra_config${where}`, values)
    return rows.map(configView)
  }

  async configListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly ConfigView[]> {
    const { conditions, values } = entityConditions(condition, CONFIG_FIELDS, this.db.dialect)
    const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`
    const rows = await this.rows<ConfigRow>(
      `SELECT ${CONFIG_COLUMNS} FROM infra_config${where} ${CONFIG_ORDER_BY_ID}`,
      values,
    )
    return rows.map(configView)
  }

  async configGet(id: string): Promise<ConfigView | null> {
    const rows = await this.rows<ConfigRow>(
      `SELECT ${CONFIG_COLUMNS} FROM infra_config WHERE id = ? LIMIT 1`,
      [id],
    )
    const row = rows[0]
    return row === undefined ? null : configView(row)
  }

  async configValuesByKey(key: string): Promise<readonly string[]> {
    // `config_key` 上有唯一约束，但 Kotlin 用的是 `createQuery(...).execute()`
    // 而不是 `findById`，回的是**列表**；保留列表形状是协议的一部分
    // （`getConfigKey` 的前端调用方直接拿 `data[0]`）。
    const rows = await this.rows<{ value: unknown }>(
      `SELECT value FROM infra_config WHERE config_key = ?`,
      [key],
    )
    return rows.map((row) => (row.value === null || row.value === undefined ? '' : String(row.value)))
  }

  /**
   * 分页读。
   *
   * 语义逐条对齐 `PersistentCrudOperations.page` + `toPageResult`（实测于真库）：
   * - `pageSize == -1` → 全量，`total` 是行数（Kotlin 显式短路这一支）；
   * - `pageSize == 0` → 也是全量。Jimmer 把 `limit = 0` 当成「不限」，
   *   实测 `pageSize=0` 回 831 行、`pageNo=2&pageSize=0` 也回 831 行；
   * - `pageNo < 1`（且不是上面两支）→ 空列表 + `total: "0"`。
   *   Jimmer 的 `fetchPage(负索引, …)` 返回的总数就是 0，不是全表数；
   * - 其余 → `LIMIT/OFFSET`，`total` 来自同一 `WHERE` 的 `COUNT(*)`。
   */
  private async page<Row extends object, View>(
    select: string,
    conditions: readonly string[],
    values: readonly unknown[],
    order: string,
    query: FoundationPageQuery,
    map: (row: Row) => View,
  ): Promise<FoundationPage<View>> {
    const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`
    if (query.pageSize === -1 || query.pageSize === 0) {
      const rows = await this.rows<Row>(`${select}${where} ${order}`, values)
      return { list: rows.map(map), total: String(rows.length) }
    }
    if (query.pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    if (query.pageNo < 1) {
      return { list: [], total: '0' }
    }
    const offset = (query.pageNo - 1) * query.pageSize
    if (!Number.isSafeInteger(offset)) {
      // 见类注释第 2 条：这一页不可能有数据，但 `total` 仍要真实（前端拿它算总页数）。
      const total = await this.count(select, where, values)
      return { list: [], total }
    }
    const [total, rows] = await Promise.all([
      this.count(select, where, values),
      this.rows<Row>(`${select}${where} ${order} LIMIT ? OFFSET ?`, [...values, query.pageSize, offset]),
    ])
    return { list: rows.map(map), total }
  }

  private async count(select: string, where: string, values: readonly unknown[]): Promise<string> {
    // 从投影里剪掉 `SELECT … FROM`，只保留表名与 `WHERE`：`COUNT(*)` 不需要列。
    const from = select.slice(select.indexOf(' FROM '))
    const rows = await this.rows<{ total: unknown }>(`SELECT COUNT(*) AS total${from}${where}`, values)
    const raw = rows[0]?.total
    // PostgreSQL 的 `COUNT(*)` 是 `int8`（驱动给字符串），sql.js 给 number。
    return raw === null || raw === undefined ? '0' : String(raw)
  }

  /** 大小写不敏感的 `%value%` 匹配；`?` 只作为模式参数传，列名是常量。 */
  private ilike(column: string): string {
    return likeClause(column, this.db.dialect)
  }

  private async rows<Row extends object>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<Row[]> {
    const result = await this.db.query<Row>(toDialectPlaceholders(this.db.dialect, text), values)
    return result.rows
  }
}

/**
 * 实体条件的字段表。
 *
 * 键是**实体属性名**（前端提交的形状），值是列名与「Kotlin 里的属性类型」。
 * 类型不是可选的装饰：`CrudQueryPredicates.buildCondition` 按 `value is String`
 * 分叉 —— 字符串走 `ilike '%value%'`、其余走 `eq`。所以 `id` 必须是 `long`
 * （`{"id":29}` 精确命中 1 行，实测），`label` 必须是 `string`
 * （`{"label":1}` 被 Jackson 按 `ALLOW_COERCION_OF_SCALARS` 收成 `"1"` 再模糊匹配）。
 * 把 `id` 也当字符串会让 `{"id":2}` 命中 `29`、`2082…`、`12` 等一串行。
 *
 * `updater` / `creator` 单列一个类型：它们是关联对象，JVM 侧收到裸 id 会在
 * Jackson 里抛一段英文（`Cannot construct instance of …SystemUserDraft$Builder`），
 * 这里翻成 `请求参数 <name> 格式错误` —— 见 `entityConditions` 的注释。
 */
type FieldType = 'string' | 'long' | 'int' | 'boolean' | 'association'

interface FieldSpec {
  readonly column: string
  readonly type: FieldType
}

const DICT_DATA_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { column: 'id', type: 'long' },
  colorType: { column: 'color_type', type: 'string' },
  cssClass: { column: 'css_class', type: 'string' },
  dictType: { column: 'dict_type', type: 'string' },
  label: { column: 'label', type: 'string' },
  remark: { column: 'remark', type: 'string' },
  value: { column: 'value', type: 'string' },
  status: { column: 'status', type: 'int' },
  sort: { column: 'sort', type: 'int' },
  updater: { column: 'updater', type: 'association' },
  creator: { column: 'creator', type: 'association' },
}

const DICT_TYPE_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { column: 'id', type: 'long' },
  name: { column: 'name', type: 'string' },
  type: { column: 'type', type: 'string' },
  remark: { column: 'remark', type: 'string' },
  ownerPackage: { column: 'owner_package', type: 'string' },
  enumOutputMode: { column: 'enum_output_mode', type: 'string' },
  enumOutputPackage: { column: 'enum_output_package', type: 'string' },
  enumTargetModule: { column: 'enum_target_module', type: 'string' },
  status: { column: 'status', type: 'int' },
  updater: { column: 'updater', type: 'association' },
  creator: { column: 'creator', type: 'association' },
}

const CONFIG_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { column: 'id', type: 'long' },
  category: { column: 'category', type: 'string' },
  key: { column: 'config_key', type: 'string' },
  name: { column: 'name', type: 'string' },
  remark: { column: 'remark', type: 'string' },
  value: { column: 'value', type: 'string' },
  type: { column: 'type', type: 'int' },
  visible: { column: 'visible', type: 'boolean' },
  updater: { column: 'updater', type: 'association' },
  creator: { column: 'creator', type: 'association' },
}

/**
 * `POST …/list-by-condition` 的条件（逐条对齐 `buildParameterCondition` 之外的
 * `buildCondition`，也就是「拿一个实体当条件」那条路径）。
 *
 * - 只认**提交了**且非 `null` 的字段；
 * - 字符串空/空白视为「没提交」（`value.isBlank()` 直接跳过）；
 * - 字符串一律 `ilike %value%`，其余 `eq`；
 * - 未知属性**静默忽略**（JVM 的 `FAIL_ON_UNKNOWN_PROPERTIES` 是关的），
 *   否则前端多带一个 UI 字段就会被挡下；
 * - `deleted` / `createTime` / `updateTime` 不是查询条件：前者的过滤由
 *   `@LogicalDeleted` 负责（`{"deleted":0}` 实测仍是 831 行 = 不加条件），
 *   后两者在 `supportsEntityCondition()` 之外。
 *
 * 关联字段（`updater` / `creator`）与 JVM 的分歧是**有意的**：Kotlin 把裸 id
 * 交给 Jackson 反序列化 `SystemUserDraft$Builder`，抛出的是一段含类名的英文
 * （`Cannot construct instance of …`），前端没有任何分支按它分类。这里统一成
 * `请求参数 <name> 格式错误`，与平台其它参数错误同形。
 */
function entityConditions(
  condition: Readonly<Record<string, unknown>>,
  fields: Readonly<Record<string, FieldSpec>>,
  dialect = 'postgres',
): { readonly conditions: string[]; readonly values: unknown[] } {
  const conditions: string[] = []
  const values: unknown[] = []
  for (const [name, raw] of Object.entries(condition)) {
    const field = fields[name]
    if (field === undefined || raw === null || raw === undefined) {
      continue
    }
    switch (field.type) {
      case 'association':
        throw platformError('validation', `请求参数 ${name} 格式错误`)
      case 'string': {
        // Jackson 的 `ALLOW_COERCION_OF_SCALARS`：数字 / 布尔也读成字符串。
        const text = typeof raw === 'object' ? null : String(raw)
        if (text === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        if (text.trim().length === 0) {
          continue
        }
        conditions.push(likeClause(field.column, dialect))
        values.push(`%${text}%`)
        break
      }
      case 'long': {
        const text = scalarInteger(raw)
        if (text === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        conditions.push(`${field.column} = ?`)
        values.push(text)
        break
      }
      case 'int': {
        const text = scalarInteger(raw)
        if (text === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        conditions.push(`${field.column} = ?`)
        values.push(Number(text))
        break
      }
      case 'boolean': {
        const flag = scalarBoolean(raw)
        if (flag === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        conditions.push(`${field.column} = ?`)
        values.push(flag)
        break
      }
    }
  }
  return { conditions, values }
}

/** 标量 → 十进制整数字符串；对象 / 数组 / 小数一律 `null`。 */
function scalarInteger(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null
    return Number.isSafeInteger(value) ? String(value) : null
  }
  if (typeof value === 'string' && /^[+-]?\d+$/.test(value.trim())) {
    return value.trim().replace(/^\+/, '')
  }
  return null
}

/** 标量 → 布尔；只认布尔与 `"true"` / `"false"`（`toBooleanStrict`）。 */
function scalarBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 'true') return true
  if (value === 'false') return false
  return null
}

/**
 * 系统参数的列表条件（`page` / `simple-list` 共用）。
 *
 * 与 `entityConditions` 的差别不是随手写的：这两个端点的条件来自契约
 * `MODEL:systemConfig` 的 `queryFields`，每条自带运算符 —— `category` / `remark` /
 * `type` / `value` / `visible` 是 **EQ**，`key` / `name` 是 **LIKE(ANYWHERE)**。
 * 把 `category` 也做成模糊会让 `category=url` 连 `category=url-extra` 一起带出来。
 *
 * 另一条必须照搬的是 **`values()` 的切分顺序**：Kotlin 先把查询串按逗号切成多段、
 * trim、丢空段，再取 `firstOrNull()` 交给 `convertTo` 转类型。实测据此：
 * `?type=1,2` 只按 `1` 过滤、`?visible=true,false` 只按 `true` 过滤、
 * `?category=biz,url` 只按 `biz` 过滤。**先切分再转类型**才会得到这个结果；
 * 反过来在路由里先转类型会把这些载荷变成 400，同一个筛选框就 JVM 正常、TS 报错。
 */
function configConditions(
  condition: ConfigCondition,
  dialect: string,
): { readonly conditions: string[]; readonly values: unknown[] } {
  const conditions: string[] = []
  const values: unknown[] = []
  /** 按 Kotlin `values()`：逗号切分 → trim → 丢空段 → 取第一个。 */
  const first = (value: string | undefined): string | null => {
    if (value === undefined) return null
    const segment = value.split(',').map((part) => part.trim()).find((part) => part.length > 0)
    return segment ?? null
  }
  const category = first(condition.category)
  if (category !== null) {
    conditions.push('category = ?')
    values.push(category)
  }
  for (const [column, value] of [['config_key', condition.key], ['name', condition.name]] as const) {
    const text = first(value)
    if (text === null) continue
    conditions.push(likeClause(column, dialect))
    values.push(`%${text}%`)
  }
  const remark = first(condition.remark)
  if (remark !== null) {
    conditions.push('remark = ?')
    values.push(remark)
  }
  const type = first(condition.type)
  if (type !== null) {
    // `Int` 的 `convertTo` 失败文案是 `请求参数 type 格式错误`（真库实测）。
    if (!/^[+-]?\d+$/.test(type)) {
      throw platformError('validation', '请求参数 type 格式错误')
    }
    conditions.push('type = ?')
    values.push(Number(type))
  }
  const value = first(condition.value)
  if (value !== null) {
    conditions.push('value = ?')
    values.push(value)
  }
  const visible = first(condition.visible)
  if (visible !== null) {
    // `Boolean.toBooleanStrict()` 只认 `true` / `false`；`1` / `t` / `TRUE` 是 400
    // （真库实测 `?visible=1` → `请求参数 visible 格式错误`）。
    if (visible !== 'true' && visible !== 'false') {
      throw platformError('validation', '请求参数 visible 格式错误')
    }
    conditions.push('visible = ?')
    values.push(visible === 'true')
  }
  return { conditions, values }
}

/**
 * 大小写不敏感的 `%value%` 匹配子句。
 *
 * PostgreSQL 用 `ILIKE`，sql.js 用 `LOWER(x) LIKE LOWER(?)`（sql.js 没有 ILIKE）。
 * **两种方言都写显式 `ESCAPE '\'`**：PostgreSQL 的默认转义符本来就是反斜杠，
 * 写出来是让 sql.js 与它对齐 —— 否则同一个 `keyword=a\b` 在 JVM 与 SQLite 上
 * 会匹配到不同行数。模式里的 `%` / `_` **不转义**（实测 `keyword=%` 回全部 831 行、
 * `keyword=_` 也回 831 行），那是既有行为，转义等于换语义。
 */
function likeClause(column: string, dialect: string): string {
  return dialect === 'postgres'
    ? `${column} ILIKE ? ESCAPE '\\'`
    : `LOWER(${column}) LIKE LOWER(?) ESCAPE '\\'`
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
