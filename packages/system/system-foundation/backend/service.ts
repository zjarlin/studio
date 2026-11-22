import { platformError } from '@zjarlin/platform-http/shared'
import {
  ConditionBuilder,
  ilikeClause,
  isUnlimitedPageSize,
  NOT_DELETED_CLAUSE,
  NOT_DELETED_PARAMETER,
  repoOf,
} from '@zjarlin/entity-model/backend'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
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
 * 实体元数据名（`@zjarlin/entity-model` 的 `DictData` / `DictType` / `SystemConfig`）。
 *
 * 用**元数据名**而不是 import 那几个 `EntitySchema` 常量：本包只依赖
 * `platform-db` + `entity-model` 的形状，实体注册是宿主的责任
 * （`db.setEntities([...SYSTEM_ENTITIES])`）。名字打错会在第一次查询时报
 * `No metadata for "X"`，这是可诊断的失败。
 */
const DICT_DATA_ENTITY = 'DictData'
const DICT_TYPE_ENTITY = 'DictType'
const CONFIG_ENTITY = 'SystemConfig'

/**
 * 逻辑删除谓词。
 *
 * `deleted` 列带 `@LogicalDeleted("1")`，Jimmer 会给**每一条**实体查询自动补上
 * 「未删除」谓词 —— 模拟分页也不例外（`findDictDataPage` 是 `createQuery`，
 * 不是裸 SQL）。少这一条时，被逻辑删除的字典项会重新出现在下拉里，
 * 而前端按 `dictType` 取字典是「全站每个表单都走」的路径。
 *
 * 谓词本体在 `entity-model` 的 {@link NOT_DELETED_CLAUSE}：三个包（本包、
 * `system-user`、后续迁移的模块）都要用它，写在各自文件里会漂。这里保留
 * 一个本地别名只是为了让下面每一处 `andWhere` 读起来与以前的 SQL 同形。
 */
const NOT_DELETED = NOT_DELETED_CLAUSE
const NOT_DELETED_PARAMS = NOT_DELETED_PARAMETER

/**
 * 列投影：**读出来仍是原始列名（快照键）**。
 *
 * `rows.ts` 的 `dictDataView(row)` 等函数按 `dict_data.dict_type` 这种**列名键**
 * 取值，而 TypeORM 的默认投影给的是 `p_dictType` 这种 `别名_属性名`。两条路都
 * 能用，这里选「显式 `AS 列名`」是为了让 `rows.ts` 原样不动 —— 它是协议形状的
 * 唯一事实源（哪个键省略、哪个键写 null、键序如何），换掉它就等于重写一遍协议。
 *
 * `CAST(… AS TEXT)` 的理由见 `entity-model` 的 `column.ts`：两种方言对 `bigint`
 * 的驱动返回值不同（sql.js 给 number 且已丢精度、pg 给字符串），只有 SQL 侧
 * CAST 能让 19 位雪花编号在两边都精确。
 */
const DICT_DATA_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
  { select: 'd.createTime', as: 'create_time' },
  { select: 'd.updateTime', as: 'update_time' },
  { select: 'd.colorType', as: 'color_type' },
  { select: 'd.cssClass', as: 'css_class' },
  { select: 'd.dictType', as: 'dict_type' },
  { select: 'd.label', as: 'label' },
  { select: 'd.remark', as: 'remark' },
  { select: 'd.sort', as: 'sort' },
  { select: 'd.status', as: 'status' },
  { select: 'd.value', as: 'value' },
]

/** 字典数据的整行投影（多出审计关联与 `deleted`）。 */
const DICT_DATA_AUDITED_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
  { select: 'd.createTime', as: 'create_time' },
  { select: 'd.updateTime', as: 'update_time' },
  { select: 'CAST(d.updater AS TEXT)', as: 'updater' },
  { select: 'CAST(d.creator AS TEXT)', as: 'creator' },
  { select: 'd.deleted', as: 'deleted' },
  { select: 'd.colorType', as: 'color_type' },
  { select: 'd.cssClass', as: 'css_class' },
  { select: 'd.dictType', as: 'dict_type' },
  { select: 'd.label', as: 'label' },
  { select: 'd.remark', as: 'remark' },
  { select: 'd.sort', as: 'sort' },
  { select: 'd.status', as: 'status' },
  { select: 'd.value', as: 'value' },
]

const DICT_TYPE_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(t.id AS TEXT)', as: 'id' },
  { select: 't.createTime', as: 'create_time' },
  { select: 't.updateTime', as: 'update_time' },
  { select: 't.enumOutputMode', as: 'enum_output_mode' },
  { select: 't.enumOutputPackage', as: 'enum_output_package' },
  { select: 't.enumTargetModule', as: 'enum_target_module' },
  { select: 't.name', as: 'name' },
  { select: 't.ownerPackage', as: 'owner_package' },
  { select: 't.remark', as: 'remark' },
  { select: 't.status', as: 'status' },
  { select: 't.type', as: 'type' },
]

const DICT_TYPE_AUDITED_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(t.id AS TEXT)', as: 'id' },
  { select: 't.createTime', as: 'create_time' },
  { select: 't.updateTime', as: 'update_time' },
  { select: 'CAST(t.updater AS TEXT)', as: 'updater' },
  { select: 'CAST(t.creator AS TEXT)', as: 'creator' },
  { select: 't.deleted', as: 'deleted' },
  { select: 't.enumOutputMode', as: 'enum_output_mode' },
  { select: 't.enumOutputPackage', as: 'enum_output_package' },
  { select: 't.enumTargetModule', as: 'enum_target_module' },
  { select: 't.name', as: 'name' },
  { select: 't.ownerPackage', as: 'owner_package' },
  { select: 't.remark', as: 'remark' },
  { select: 't.status', as: 'status' },
  { select: 't.type', as: 'type' },
]

const CONFIG_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(c.id AS TEXT)', as: 'id' },
  { select: 'c.createTime', as: 'create_time' },
  { select: 'c.updateTime', as: 'update_time' },
  { select: 'c.category', as: 'category' },
  { select: 'c.key', as: 'config_key' },
  { select: 'c.name', as: 'name' },
  { select: 'c.remark', as: 'remark' },
  { select: 'c.type', as: 'type' },
  { select: 'c.visible', as: 'visible' },
  { select: 'c.value', as: 'value' },
]

/**
 * 一列「怎么选、叫什么」。
 *
 * `select` 写**实体属性名**（`d.dictType`），不写列名：TypeORM 的
 * `replacePropertyNames` 会把 `别名.属性名` 翻译成真实列名（实测两种方言都翻，
 * 见 `entity-model` 的 `column.ts`）。用属性名的好处是实体改名时这里跟着报错，
 * 而写 `dict_type` 只会在真库上静默返回 `undefined`。
 */
interface ProjectionColumn {
  readonly select: string
  readonly as: string
}

/**
 * 排序子句**必须用表别名限定的属性名**。
 *
 * 投影里 `id` 被改名成 `CAST(d.id AS TEXT) AS id`，而 `ORDER BY id` 在两种方言里
 * 都会优先解析成**输出别名**（也就是那个文本列）—— 于是 `id DESC` 变成按字典序倒排
 * （`'9…'` < `'2120…'` 里 `9` 更大，`2120913414637051904` 会掉到中间），
 * 分页顺序与 `total` 对不上，前端翻页会重复/漏行。写成 `别名.属性名` 就没有这个
 * 歧义，TypeORM 再把它翻成 `ORDER BY "d"."id"`。这一条是跑真 sql.js 时暴露出来
 * 的缺陷，不是理论风险。
 */
const DICT_DATA_ORDER_BY_SORT: readonly Ordering[] = [
  { column: 'd.sort', direction: 'ASC' },
  { column: 'd.id', direction: 'ASC' },
]
const DICT_DATA_ORDER_BY_ID: readonly Ordering[] = [{ column: 'd.id', direction: 'DESC' }]
const DICT_TYPE_ORDER_BY_ID: readonly Ordering[] = [{ column: 't.id', direction: 'DESC' }]
const DICT_TYPE_ORDER_BY_TYPE: readonly Ordering[] = [{ column: 't.type', direction: 'ASC' }]
const CONFIG_ORDER_BY_ID: readonly Ordering[] = [{ column: 'c.id', direction: 'DESC' }]

interface Ordering {
  readonly column: string
  readonly direction: 'ASC' | 'DESC'
}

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
 *
 * ## 为什么这里用 `QueryBuilder` 而不是 `repository.find()`
 *
 * 三条硬约束把 `find()` 排除了，每一条都有实测：
 *
 * 1. **投影必须是原始列名**（`dict_type` 而不是 `dictType`）：`rows.ts` 按列名键
 *    取值，改键名等于重写协议形状。`find({ select })` 只能按属性名选，给不了别名。
 * 2. **`bigint` 必须 `CAST(… AS TEXT)`**：sql.js 把 19 位编号给成已丢精度的
 *    JS number，`find()` 拿到手时精度已经没了（`entity-model/column.ts` 有对照表）。
 * 3. **`ILIKE … ESCAPE`、`LIMIT/OFFSET` 的字符串偏移、`COUNT(*)` 的方言差异**
 *    都是 `find()` 表达不了的。`entity-model/query.ts` 记了 `ILike()` 为什么会
 *    在两个方言上给出不同行数。
 *
 * `find()` 仍用在「按主键取一行」这类无投影需求的路径上（见 `system-area`）。
 */
export class FoundationService implements FoundationApi {
  constructor(private readonly db: FoundationDbConnection) {}

  async dictDataSimpleList(): Promise<readonly DictDataView[]> {
    // **没有 ORDER BY**：Kotlin `PersistentCrudOperations.simpleList` 不排序，
    // 顺序就是表的物理顺序。前端 `useMenuNavigation` 与 `setDictMap` 只按
    // `dictType` 建映射，不依赖顺序；但加一个 `ORDER BY sort, id` 会让
    // 「同一 dictType 下 sort 相同的两项」在前端下拉里换位 —— 那是可见的变化，
    // 不是「顺手优化」。
    const rows = await this.selectRows<DictDataRow>(
      DICT_DATA_ENTITY,
      'd',
      DICT_DATA_COLUMNS,
      (qb) => qb.where(NOT_DELETED, NOT_DELETED_PARAMS),
    )
    return rows.map(dictDataView)
  }

  async dictDataByType(type: string): Promise<readonly DictDataAuditedView[]> {
    const rows = await this.selectRows<DictDataRow>(
      DICT_DATA_ENTITY,
      'd',
      DICT_DATA_AUDITED_COLUMNS,
      (qb) => qb
        .where('d.dictType = :dictType', { dictType: type })
        .andWhere(NOT_DELETED, NOT_DELETED_PARAMS),
      DICT_DATA_ORDER_BY_SORT,
    )
    return rows.map(dictDataAuditedView)
  }

  async dictDataPage(query: DictDataPageQuery): Promise<FoundationPage<DictDataAuditedView>> {
    return this.page<DictDataRow, DictDataAuditedView>(
      DICT_DATA_ENTITY,
      'd',
      DICT_DATA_AUDITED_COLUMNS,
      (qb) => {
        let next = qb.where(NOT_DELETED, NOT_DELETED_PARAMS)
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
          next = next.andWhere(
            `(${this.ilike('d.label', 'keywordLabel')}`
              + ` OR ${this.ilike('d.value', 'keywordValue')}`
              + ` OR ${this.ilike('d.dictType', 'keywordDictType')})`,
            { keywordLabel: anywhere, keywordValue: anywhere, keywordDictType: anywhere },
          )
        }
        if (query.status !== null) {
          next = next.andWhere('d.status = :status', { status: query.status })
        }
        if (query.dictType !== null) {
          next = next.andWhere('d.dictType = :dictType', { dictType: query.dictType })
        }
        return next
      },
      DICT_DATA_ORDER_BY_SORT,
      query,
      dictDataAuditedView,
    )
  }

  async dictDataGet(id: string): Promise<DictDataView | null> {
    const rows = await this.selectRows<DictDataRow>(
      DICT_DATA_ENTITY,
      'd',
      DICT_DATA_COLUMNS,
      (qb) => qb
        .where('CAST(d.id AS TEXT) = :id', { id })
        .andWhere(NOT_DELETED, NOT_DELETED_PARAMS),
      [],
      1,
    )
    const row = rows[0]
    return row === undefined ? null : dictDataView(row)
  }

  async dictDataListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictDataView[]> {
    const built = entityConditions(condition, DICT_DATA_FIELDS, this.db.dialect, 'd')
    const rows = await this.selectRows<DictDataRow>(
      DICT_DATA_ENTITY,
      'd',
      DICT_DATA_COLUMNS,
      (qb) => andCondition(qb.where(NOT_DELETED, NOT_DELETED_PARAMS), built),
      DICT_DATA_ORDER_BY_ID,
    )
    return rows.map(dictDataView)
  }

  async dictTypeSimpleList(): Promise<readonly DictTypeView[]> {
    const rows = await this.selectRows<DictTypeRow>(
      DICT_TYPE_ENTITY,
      't',
      DICT_TYPE_COLUMNS,
      (qb) => qb.where(NOT_DELETED, NOT_DELETED_PARAMS),
    )
    return rows.map(dictTypeView)
  }

  async dictTypePage(query: DictTypePageQuery): Promise<FoundationPage<DictTypeAuditedView>> {
    return this.page<DictTypeRow, DictTypeAuditedView>(
      DICT_TYPE_ENTITY,
      't',
      DICT_TYPE_AUDITED_COLUMNS,
      (qb) => {
        let next = qb.where(NOT_DELETED, NOT_DELETED_PARAMS)
        if (query.keyword !== null) {
          const anywhere = `%${query.keyword}%`
          next = next.andWhere(
            `(${this.ilike('t.name', 'keywordName')} OR ${this.ilike('t.type', 'keywordType')})`,
            { keywordName: anywhere, keywordType: anywhere },
          )
        }
        if (query.status !== null) {
          next = next.andWhere('t.status = :status', { status: query.status })
        }
        if (query.dictType !== null) {
          // 这里的 `dictType` 参数是**模糊**匹配 `type` 列（不是 `dict-data/page` 的
          // 精确等于）。同一个参数名在两张表上语义不同是 Kotlin 侧的既成事实
          // （`table.type ilike value` vs `table.dictType eq value`），照搬不改名 ——
          // 改名会让前端把同一个筛选框的值发到两个不同语义的参数上。
          next = next.andWhere(this.ilike('t.type', 'dictTypePattern'), {
            dictTypePattern: `%${query.dictType}%`,
          })
        }
        return next
      },
      DICT_TYPE_ORDER_BY_ID,
      query,
      dictTypeAuditedView,
    )
  }

  async dictTypeGet(id: string): Promise<DictTypeView | null> {
    const rows = await this.selectRows<DictTypeRow>(
      DICT_TYPE_ENTITY,
      't',
      DICT_TYPE_COLUMNS,
      (qb) => qb
        .where('CAST(t.id AS TEXT) = :id', { id })
        .andWhere(NOT_DELETED, NOT_DELETED_PARAMS),
      [],
      1,
    )
    const row = rows[0]
    return row === undefined ? null : dictTypeView(row)
  }

  async dictTypeListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly DictTypeView[]> {
    const built = entityConditions(condition, DICT_TYPE_FIELDS, this.db.dialect, 't')
    const rows = await this.selectRows<DictTypeRow>(
      DICT_TYPE_ENTITY,
      't',
      DICT_TYPE_COLUMNS,
      (qb) => andCondition(qb.where(NOT_DELETED, NOT_DELETED_PARAMS), built),
      DICT_TYPE_ORDER_BY_ID,
    )
    return rows.map(dictTypeView)
  }

  async dictJdbc2EnumOptions(): Promise<DictJdbc2EnumOptions> {
    const rows = await this.selectRows<DictTypeRow>(
      DICT_TYPE_ENTITY,
      't',
      DICT_TYPE_COLUMNS,
      (qb) => qb.where(NOT_DELETED, NOT_DELETED_PARAMS),
      DICT_TYPE_ORDER_BY_TYPE,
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
    const built = configConditions(condition, this.db.dialect, 'c')
    return this.page<ConfigRow, ConfigView>(
      CONFIG_ENTITY,
      'c',
      CONFIG_COLUMNS,
      (qb) => andCondition(qb, built),
      CONFIG_ORDER_BY_ID,
      query,
      configView,
    )
  }

  async configSimpleList(condition: ConfigCondition): Promise<readonly ConfigView[]> {
    const built = configConditions(condition, this.db.dialect, 'c')
    // 同样**没有 ORDER BY**：Kotlin `simpleList()` 不排序，实测真库顺序是插入顺序。
    const rows = await this.selectRows<ConfigRow>(
      CONFIG_ENTITY,
      'c',
      CONFIG_COLUMNS,
      (qb) => andCondition(qb, built),
    )
    return rows.map(configView)
  }

  async configListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly ConfigView[]> {
    const built = entityConditions(condition, CONFIG_FIELDS, this.db.dialect, 'c')
    const rows = await this.selectRows<ConfigRow>(
      CONFIG_ENTITY,
      'c',
      CONFIG_COLUMNS,
      (qb) => andCondition(qb, built),
      CONFIG_ORDER_BY_ID,
    )
    return rows.map(configView)
  }

  async configGet(id: string): Promise<ConfigView | null> {
    const rows = await this.selectRows<ConfigRow>(
      CONFIG_ENTITY,
      'c',
      CONFIG_COLUMNS,
      (qb) => qb.where('CAST(c.id AS TEXT) = :id', { id }),
      [],
      1,
    )
    const row = rows[0]
    return row === undefined ? null : configView(row)
  }

  async configValuesByKey(key: string): Promise<readonly string[]> {
    // `config_key` 上有唯一约束，但 Kotlin 用的是 `createQuery(...).execute()`
    // 而不是 `findById`，回的是**列表**；保留列表形状是协议的一部分
    // （`getConfigKey` 的前端调用方直接拿 `data[0]`）。
    const rows = await this.selectRows<{ value: unknown }>(
      CONFIG_ENTITY,
      'c',
      [{ select: 'c.value', as: 'value' }],
      (qb) => qb.where('c.key = :key', { key }),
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
   *
   * 两条被实测钉住的实现细节：
   *
   * 1. **`getCount()` 不受 `limit` / `offset` 影响**（okm252 实测：带
   *    `limit(2).offset(1)` 的 qb 仍回 4）。所以先 `limit` 再 `getCount` 是安全的，
   *    不需要 clone —— 也就不会出现「clone 忘了带条件」这类缺陷。
   * 2. **`total` 必须是字符串**：Kotlin `PageResult.total` 是 `Long`，
   *    PostgreSQL 的 `COUNT(*)` 是 `int8`（驱动给字符串）、sql.js 给 number，
   *    `String(...)` 之前两种形状都出现过。
   */
  private async page<Row extends object, View>(
    entity: string,
    alias: string,
    columns: readonly ProjectionColumn[],
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[],
    query: FoundationPageQuery,
    map: (row: Row) => View,
  ): Promise<FoundationPage<View>> {
    const base = () => this.queryBuilder(entity, alias, columns, where, order)
    // `isUnlimitedPageSize` 认 -1 / 0 / 2147483647 三个值（Jimmer `limit <= 0` 跳过
    // LIMIT，而前端 `el-pagination` 在 total 很大时会送 2147483647）。只判 0 / -1
    // 会让那第三支变成 `LIMIT 2147483647` —— 结果对，但把全表扫的意图写成了
    // 「一页两百多万行」，索引选择会跟着变。
    if (isUnlimitedPageSize(query.pageSize)) {
      const rows = await base().getRawMany<Row>()
      return { list: rows.map(map), total: String(rows.length) }
    }
    if (query.pageSize < 0) {
      // 只剩 `pageSize === -2` 及更小的负数走到这里（-1 已被上面吃掉）。
      throw platformError('validation', '分页范围非法')
    }
    if (query.pageNo < 1) {
      return { list: [], total: '0' }
    }
    const offset = (query.pageNo - 1) * query.pageSize
    if (!Number.isSafeInteger(offset)) {
      // 见类注释第 2 条：这一页不可能有数据，但 `total` 仍要真实（前端拿它算总页数）。
      return { list: [], total: String(await base().getCount()) }
    }
    const [total, rows] = await Promise.all([
      base().getCount(),
      base().limit(query.pageSize).offset(offset).getRawMany<Row>(),
    ])
    return { list: rows.map(map), total: String(total) }
  }

  /** 大小写不敏感的 `%value%` 匹配；列名是常量，只有模式是参数。 */
  private ilike(column: string, parameter: string): string {
    return ilikeClause(column, this.db.dialect, parameter)
  }

  /**
   * 一条带投影的读查询。
   *
   * `projection` 用 `select([])` 起手：TypeORM 会**丢弃实体默认投影**，于是读回的
   * 是 `getRawMany()` 的扁平对象而不是 `{ d_id, d_label }` 这种带别名前缀的形状。
   * 不加 `select([])` 时 `addSelect` 只是**追加**在默认投影之后，键名会变成
   * `d_id` —— 那条路径能跑，但让 `rows.ts` 的列名取值全部取不到。
   */
  private queryBuilder(
    entity: string,
    alias: string,
    columns: readonly ProjectionColumn[],
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
  ): SelectQueryBuilder<ObjectLiteral> {
    const qb = repoOf(this.db.manager(), entity).createQueryBuilder(alias).select([])
    for (const column of columns) {
      qb.addSelect(column.select, column.as)
    }
    let built: SelectQueryBuilder<ObjectLiteral> = qb
    for (const clause of order) {
      built = built.addOrderBy(clause.column, clause.direction)
    }
    return where(built)
  }

  /**
   * 用一行 qb 描述「投影 + 条件 + 排序 + 上限」，一次取回。
   *
   * `limit` 只在「按主键/唯一键取一行」时给 1。**不要**把 `limit(0)` 当成
   * 「不要数据」：实测两种方言都生成 `LIMIT 0` 且回 0 行，与「不限」正好相反
   * （「不限」的判据是 {@link isUnlimitedPageSize}）。
   */
  private async selectRows<Row extends object>(
    entity: string,
    alias: string,
    columns: readonly ProjectionColumn[],
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    limit?: number,
  ): Promise<Row[]> {
    const qb = this.queryBuilder(entity, alias, columns, where, order)
    if (limit !== undefined) {
      qb.limit(limit)
    }
    return qb.getRawMany<Row>()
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

/**
 * 一个可当查询条件的属性。
 *
 * 只写**实体属性名**（`colorType`），不写列名（`color_type`）：条件片段里用
 * `别名.属性名` 交给 TypeORM 翻译（实测两种方言都会翻，见 `entity-model/column.ts`）。
 * 写列名的话，实体属性改名后这里会静默失效 —— 一类只在真库上表现为「筛选没生效」
 * 的缺陷。
 */
interface FieldSpec {
  readonly property: string
  readonly type: FieldType
}

/**
 * 条件片段 + 它的参数。
 *
 * `isEmpty` 是必需的一项而不是可以现场算：`where("")` 在 TypeORM 上会生成
 * `WHERE  AND ...`（语法错的 SQL），所以空条件必须整段跳过。
 */
interface ConditionClause {
  readonly clause: string
  readonly params: Readonly<Record<string, unknown>>
  readonly isEmpty: boolean
}

/**
 * 有条件的把 {@link ConditionClause} 挂到 qb 上。
 *
 * **不能**写成 `qb.andWhere(built.clause, built.params)` 再用 `isEmpty` 判——那样每
 * 一个调用点都要自己记得判，漏一处就得到 `WHERE deleted <> 1 AND  ORDER BY …`
 * （两种方言都是 `syntax error near "ORDER"`）。第一次跑这份测试时就踩了这个：
 * `dictDataListByCondition({})` 传的是空条件。
 *
 * `qb` 没有任何条件时用 `where`、否则 `andWhere`：TypeORM 的 `andWhere` 作为第一个
 * 条件时会生成 `WHERE  AND x`，同样非法。
 */
function andCondition(
  qb: SelectQueryBuilder<ObjectLiteral>,
  built: ConditionClause,
): SelectQueryBuilder<ObjectLiteral> {
  if (built.isEmpty) {
    return qb
  }
  return qb.expressionMap.wheres.length === 0
    ? qb.where(built.clause, built.params)
    : qb.andWhere(built.clause, built.params)
}

const DICT_DATA_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { property: 'id', type: 'long' },
  colorType: { property: 'colorType', type: 'string' },
  cssClass: { property: 'cssClass', type: 'string' },
  dictType: { property: 'dictType', type: 'string' },
  label: { property: 'label', type: 'string' },
  remark: { property: 'remark', type: 'string' },
  value: { property: 'value', type: 'string' },
  status: { property: 'status', type: 'int' },
  sort: { property: 'sort', type: 'int' },
  updater: { property: 'updater', type: 'association' },
  creator: { property: 'creator', type: 'association' },
}

const DICT_TYPE_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { property: 'id', type: 'long' },
  name: { property: 'name', type: 'string' },
  type: { property: 'type', type: 'string' },
  remark: { property: 'remark', type: 'string' },
  ownerPackage: { property: 'ownerPackage', type: 'string' },
  enumOutputMode: { property: 'enumOutputMode', type: 'string' },
  enumOutputPackage: { property: 'enumOutputPackage', type: 'string' },
  enumTargetModule: { property: 'enumTargetModule', type: 'string' },
  status: { property: 'status', type: 'int' },
  updater: { property: 'updater', type: 'association' },
  creator: { property: 'creator', type: 'association' },
}

const CONFIG_FIELDS: Readonly<Record<string, FieldSpec>> = {
  id: { property: 'id', type: 'long' },
  category: { property: 'category', type: 'string' },
  key: { property: 'key', type: 'string' },
  name: { property: 'name', type: 'string' },
  remark: { property: 'remark', type: 'string' },
  value: { property: 'value', type: 'string' },
  type: { property: 'type', type: 'int' },
  visible: { property: 'visible', type: 'boolean' },
  updater: { property: 'updater', type: 'association' },
  creator: { property: 'creator', type: 'association' },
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
  alias = '',
): ConditionClause {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}
  const columnOf = (field: FieldSpec): string =>
    alias.length === 0 ? field.property : `${alias}.${field.property}`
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
        const parameter = `condition${name}`
        clauses.push(ilikeClause(columnOf(field), dialect, parameter))
        params[parameter] = `%${text}%`
        break
      }
      case 'long': {
        const text = scalarInteger(raw)
        if (text === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        const parameter = `condition${name}`
        clauses.push(`${columnOf(field)} = :${parameter}`)
        params[parameter] = text
        break
      }
      case 'int': {
        const text = scalarInteger(raw)
        if (text === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        const parameter = `condition${name}`
        clauses.push(`${columnOf(field)} = :${parameter}`)
        params[parameter] = Number(text)
        break
      }
      case 'boolean': {
        const flag = scalarBoolean(raw)
        if (flag === null) {
          throw platformError('validation', `请求参数 ${name} 格式错误`)
        }
        const parameter = `condition${name}`
        clauses.push(`${columnOf(field)} = :${parameter}`)
        params[parameter] = flag
        break
      }
    }
  }
  return { clause: clauses.join(' AND '), params, isEmpty: clauses.length === 0 }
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
 *
 * 参数名带 `condition` 前缀：`configConditions` 与 `entityConditions` 会在同一类
 * 请求里出现（`page` 走前者、`list-by-condition` 走后者的同名字段），共用
 * `:type` / `:value` 这类名字会让「两个条件共用一个值」——TypeORM 不报错，
 * 直接把后一个值盖到前一个条件上。
 */
function configConditions(
  condition: ConfigCondition,
  dialect: string,
  alias = 'c',
): ConditionClause {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}
  /** 按 Kotlin `values()`：逗号切分 → trim → 丢空段 → 取第一个。 */
  const first = (value: string | undefined): string | null => {
    if (value === undefined) return null
    const segment = value.split(',').map((part) => part.trim()).find((part) => part.length > 0)
    return segment ?? null
  }
  const category = first(condition.category)
  if (category !== null) {
    clauses.push(`${alias}.category = :conditionCategory`)
    params.conditionCategory = category
  }
  // `key` 的属性名就是 `key`（协议里叫 `key`、列名是 `config_key`）：写成
  // `别名.key` 让 TypeORM 翻成 `"c"."config_key"`，不要写成列名。
  for (const [property, value, parameter] of [
    ['key', condition.key, 'conditionKey'],
    ['name', condition.name, 'conditionName'],
  ] as const) {
    const text = first(value)
    if (text === null) continue
    clauses.push(ilikeClause(`${alias}.${property}`, dialect, parameter))
    params[parameter] = `%${text}%`
  }
  const remark = first(condition.remark)
  if (remark !== null) {
    clauses.push(`${alias}.remark = :conditionRemark`)
    params.conditionRemark = remark
  }
  const type = first(condition.type)
  if (type !== null) {
    // `Int` 的 `convertTo` 失败文案是 `请求参数 type 格式错误`（真库实测）。
    if (!/^[+-]?\d+$/.test(type)) {
      throw platformError('validation', '请求参数 type 格式错误')
    }
    clauses.push(`${alias}.type = :conditionType`)
    params.conditionType = Number(type)
  }
  const value = first(condition.value)
  if (value !== null) {
    clauses.push(`${alias}.value = :conditionValue`)
    params.conditionValue = value
  }
  const visible = first(condition.visible)
  if (visible !== null) {
    // `Boolean.toBooleanStrict()` 只认 `true` / `false`；`1` / `t` / `TRUE` 是 400
    // （真库实测 `?visible=1` → `请求参数 visible 格式错误`）。
    if (visible !== 'true' && visible !== 'false') {
      throw platformError('validation', '请求参数 visible 格式错误')
    }
    clauses.push(`${alias}.visible = :conditionVisible`)
    params.conditionVisible = visible === 'true'
  }
  return { clause: clauses.join(' AND '), params, isEmpty: clauses.length === 0 }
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
