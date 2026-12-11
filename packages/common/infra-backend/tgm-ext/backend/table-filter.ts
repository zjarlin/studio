import { placeholderOf, type Dialect, type PlaceholderStyle } from './contract.ts'

/**
 * **按描述符**的条件判据（不经过 ts-grm 的谓词）。
 *
 * ## 为什么不是 `FieldFilter`（`filter.ts` 那一套）
 *
 * `renderFilter()` 的产物是 ts-grm 的 `Predicate`，而谓词必须挂在**模型**的列上
 * （`table[property]`）。低代码的动态表在运行期才有表名与列名，建不出模型
 * （`model()` 只收一个静态 `idKey`，见 `model.ts` 文件头），所以那条路径用不了。
 *
 * 但条件本身的语义是**与 ORM 无关**的：等值、包含、闭区间、集合命中。
 * 所以这里重画一份到「SQL 片段 + 参数」的渲染，供 {@link createPagePort} 使用。
 *
 * ## 与 `filter.ts` 的关系：语义同源，形状不同
 *
 * | 判据 | `filter.ts`（有模型） | 本文件（无模型） |
 * | --- | --- | --- |
 * | `equals` | `column.eq(value)` | `col = $n` |
 * | `contains` | `column.ilike(containsPattern(v), 'EXACT')` | `cast(col as text) <ilike|like> $n escape '\'` |
 * | `gte` / `lte` | `column.gte(v)` / `.lte(v)` | `col >= $n` / `col <= $n` |
 * | `oneOf` | `column.in(...values)` | `col in ($n, $n, …)` |
 * | `notEquals` | `column.ne(value)` | `col <> $n` |
 *
 * 两边的 `contains` **都**要满足同一条实测结论（见 `like.ts` 文件头）：模式由调用方
 * 拼（`%原文%`，通配符该逃的先逃），渲染侧只负责补 `escape '\'`。上游的
 * `likePattern()` 启发式不参与，否则输入 `\%` 与 `\` 会拼出同一个模式。
 */

/**
 * 一段「关联表」的规格：子查询里那张表的**已加引号表名**、它自己的条件、
 * 以及它拿哪一列去对主线行的外键。
 *
 * ## 为什么表名与条件都由调用方给，本文件不自己查描述符
 *
 * 「这张关联表的 `deleted` / `tenant_id` 口径是什么」是**逐表声明**的事实
 * （`declaration.ts` 的 `ASSOCIATION_SCOPE` 记着为什么不能按列名推）。让它留在
 * 调用方，`table-filter.ts` 就仍然是「只渲染、不判断」的那一层 —— 同一个文件名
 * 在两种方言上产出的 SQL 形状一致，可以由一份用例钉住。
 *
 * ## `conditions` 里的属性名是**关联表**的属性名
 *
 * 不是主线表的。渲染时用 `relationDeps`（列名解析到关联表的描述符）去翻 ——
 * 主线表的 `columnOf` 用不了，那会拼出「关联表上不存在的列」。
 */
export interface RelatedRelation {
  /**
   * 关联表的**描述符模型名**（`descriptorOfModelNamed()` 的口径，不是表名）。
   *
   * ## 为什么给模型名而不是表名 + 列名解析器
   *
   * 「模型名 → 表名 + 列名」这件事只有 `tgm-ext` 说得清：描述符在运行期登记，
   * 表名与列名由 `strategy` 引号策略决定。契约层只该说「去查哪个模型、按哪些条件」，
   * 让它在自己的文件里引一份 `quoteIdentifier` 就是把**方言知识**复制出第二份。
   *
   * 解析走 {@link TableFilterDeps.relationOf}（`page.ts` 用描述符实现）。
   */
  readonly model: string
  /**
   * 关联表自己的条件（逻辑删除 / 租户 / 用户给的那一条）。
   * 属性名是**关联表**的属性名。
   *
   * 空数组是合法的：关联表两列可见性都没有时（`iot_device_category`），
   * 这段就是空串。**但不能整段没有** —— 少了可见性就是越权读。
   */
  readonly conditions: readonly TableFilter[]
  /** 关联表拿哪一列去对主线行（**关联表**的模型属性名，通常是主键 `id`）。 */
  readonly targetProperty: string
}

/** 一条条件。`property` 是**模型属性名**（驼峰），列名由描述符给。 */
export type TableFilter =
  | {
    readonly kind: 'equals'
    /** `value` 已由调用方按列类型归一（整型走字符串以保精度）。 */
    readonly property: string
    readonly value: unknown
  }
  | {
    readonly kind: 'contains'
    /** **原文**（未转义、未加 `%`），`%` / `_` 的转义由渲染层做。 */
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * 大小写不敏感「包含」，但 `value` 是**已拼好的模式**（调用方自己加 `%`、
     * 自己决定要不要转义 `%` / `_`）。
     *
     * ## 为什么与 `contains` 并存，而不是把 `contains` 改掉
     *
     * 两族端点的通配符语义**相反**，而且都是实测的：
     *
     * | 端点族 | `?name=%` | 依据 |
     * | --- | --- | --- |
     * | 旧协议手写模块（岗位 / 部门 / 角色…） | 命中**全部**行（不转义） | `system-api` 的 `likeClause` 只拼两侧 `%` |
     * | 契约驱动 CRUD（18 个模型） | 同上 —— 但 `contains` 会 `escapeLikeValue`，方向相反 | JVM `?name=%` 实测 46 行 = `name is not null` 的行数 |
     *
     * `contains` 的转义是**为**「用户输入里的 `%` 是字面量」那类调用点准备的；
     * 契约驱动的 `queryFields` 与 `list-by-condition` 都照抄 JVM 的「不转义」，
     * 所以它们用这一支。把两支合成一支就必然让其中一族换个语义 ——
     * 而症状是「同一个 `?name=%` 在两个模块上给出不同的行数」，没有报错。
     */
    readonly kind: 'containsRaw'
    /** **已拼好的模式**（`%` + 原文 + `%`，通配符要不要逃由调用方定）。 */
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * JSON 数组的**有序等值**（`@Serialized List<…>`）。
     *
     * `value` 是已归一的 JSON 文本（归一规则在 `system-api` 的 `jsonArrayLiteral`：
     * Jackson 怎么读这个 token、`1.0` 要不要变 `1`）。渲染这一步只回答
     * 「两个方言怎么判两段 JSON 相等」：
     *
     * | 方言 | 语句 |
     * | --- | --- |
     * | `postgres` | `col is not null and col::jsonb = $n::jsonb` |
     * | `sqlite` | 两侧都编成规范签名再比（`jsonb` 的归一无处可借） |
     *
     * 与 `filter.ts` 的 `jsonArrayPredicate` **同一套 SQL**，差别只在那边挂在模型
     * 列上、这边挂在「已加引号的列名」上 —— 契约驱动的表建不出模型
     * （见 `model.ts` 文件头），所以只能走这一支。
     *
     * `IS NOT NULL` **不能省**：`jsonb_array_elements_text(NULL)` 回零行，
     * 而 sql.js 的 `json_each(NULL)` 直接是空；更关键的是「该列是 NULL 的行」
     * 不该被「空数组」判据命中（182 实测空数组应该 0 行）。
     */
    readonly kind: 'jsonArray'
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * JSON **值**等值（单值，不是数组）：契约里那些 `type: 'object'` 且**真有列**的属性
     * （`mailLog.params` / `iotRule.triggerWhen` / `iotThingModel.protocolSpec` …）。
     *
     * 与 {@link TableFilter.jsonArray} 分开是因为 SQLite 侧的编法不同：数组要逐个
     * 元素编签名（`json_each`），单值要整体比（`json(col) = json(?)` 不归一数字，
     * 所以两侧都先 `json()` 再比原文）。
     *
     * `value` 是已归一的 JSON 文本（`JSON.stringify` 的产物）。
     */
    readonly kind: 'jsonEquals'
    readonly property: string
    readonly value: string
  }
  | {
    readonly kind: 'gte' | 'lte'
    readonly property: string
    readonly value: unknown
  }
  | {
    readonly kind: 'oneOf'
    readonly property: string
    readonly values: readonly unknown[]
  }
  | {
    /**
     * `<>`：**逻辑删除**的判据（`deleted <> 1`）。
     *
     * ## 为什么是 `<> 1` 而不是 `= 0`
     *
     * 这是本轮逐表实测出来的（JVM `:48095`，9 张带 `deleted` 列的表各插
     * `deleted=1` 与 `deleted=2` 两行）：`deleted = 2` 的行**可见**，只有
     * `deleted = 1` 的行不可见。`= 0` 会把 `2` 一起藏掉，`= 1` 又会把判据写反。
     * 与 `filter.ts` 的 `notEquals`（`@LogicalDeleted("1")` 翻出来的
     * `deleted <> 1`）是**同一条**判据，那边是模型谓词、这边是无模型渲染。
     *
     * ## `NULL` 的处置：不命中
     *
     * SQL 的 `null <> 1` 结果是 `NULL`（不是 `true`），所以 `deleted` 为 `NULL`
     * 的行不会被这条条件选中。这是**照抄** JVM 的行为（`deleted` 列在契约里是
     * `NOT NULL DEFAULT 0`，`NULL` 只可能来自手工插入），不是遗漏 ——
     * 想「连 `NULL` 一起当未删除」得写 `(col is null or col <> $n)`，那会让
     * 这两种行在 TS 上可见、在 JVM 上不可见。
     */
    readonly kind: 'notEquals'
    readonly property: string
    readonly value: unknown
  }
  | {
    /**
     * **关联表上的条件**（`exists (select 1 from 关联表 where 外键 = 本表.主键 and …)`）。
     *
     * ## 为什么需要这一位
     *
     * 契约的 `queryFields` 里可以写**嵌套路径**：`/iot/fault-alarm` 有
     * `device.name`（参数名 `deviceName`）与 `device.deviceKey`（`deviceCode`）。
     * 这两个参数在 JVM 上是**真的会过滤**的（48099 实测：`?deviceName=%25` 回 19 行、
     * `?deviceCode=%25` 回 10 行，与手算的关联可见行数逐个相等），而
     * {@link TableFilter} 原来的七种形状都只能落在**本表**的列上。
     *
     * 没有这一位时的退路是「静默跳过这个参数」—— 那会让
     * 「筛选没生效」变成无声的：`?deviceName=不存在的设备` 回全量而不是 0 行。
     *
     * ## 语义：`exists`，不是 `join`
     *
     * 用 `exists` 而不是 `join` 有三条直接理由：
     *
     * - 一个告警只挂一个设备，`join` 不会让行数翻倍 —— 但那是**这一张**表的巧合。
     *   推广到「一对多关联」时 `join` 会静默复制行，而 `total` 也跟着翻倍；
     * - `count(*)` 那条语句与 `select` 那条语句共用同一段 `where`（见 `page.ts`），
     *   `exists` 不需要在 `from` 里多挂一张表，两条语句的字形仍然一致；
     * - 关联行不存在（外键为 `NULL` 或指向已删行）时 `join` + `where` 会**丢掉**
     *   主线行，而 JVM 的语义是「过滤条件不满足 ⇒ 不命中」，两者对 `inner join`
     *   恰好同结果。但 `exists` 让这条判据在 SQL 里显式，不依赖 `join` 种类。
     *
     * ## 两个表都要带**自身可见性**
     *
     * `where` 由调用方拼（它知道这张关联表的 `deleted` / `tenant_id` 口径，
     * 见 `declaration.ts` 的 `ASSOCIATION_SCOPE`），本文件只负责套一层 `exists`。
     * 少了关联侧的可见性就是越权读：`?deviceName=` 能把别的租户的设备名当过滤条件。
     *
     * 实测（`wt_imp_jvm`，`?deviceName=%25` = 19 行）同时要求 `d.deleted <> 1`
     * 与 `d.tenant_id = 2002` —— 只去掉后者会变 24 行。
     */
    readonly kind: 'related'
    /** 关联表的**已加引号表名**与它的 `where`（子查询里的那张表，别名由渲染层给）。 */
    readonly relation: RelatedRelation
    /** 本表拿哪一列去关联（**模型属性名**，通常是主键）。 */
    readonly property: string
  }

/** 渲染一条条件需要的能力。与 `SelectDeps` 同形，但不需要 `run()`。 */
export interface TableFilterDeps {
  /** 属性名 → **已加引号**的列名。未知属性必须抛（拼错的症状是「SQL 里出现不存在的列」）。 */
  columnOf(property: string): string
  placeholder(): PlaceholderStyle
  dialect(): Dialect
  /**
   * 关联表模型名 → 「表名 + 该表的列名解析器」。只在渲染 `related` 时用到。
   *
   * 做成**可选**：`renderTableFilters()` 的绝大多数调用方（`page.ts` 的普通分页、
   * 各功能包的等值筛选）一条 `related` 都不会遇到，逼它们实现一个恒抛的函数是
   * 噪音。省略时遇到 `related` 会显式抛错 —— 那比「悄悄少一个 exists」安全。
   */
  relationOf?(model: string): RelatedTable
}

/** 一张关联表的渲染面：`table` 已加引号，`columnOf` 翻该表自己的属性名。 */
export interface RelatedTable {
  readonly table: string
  columnOf(property: string): string
}

/** 一段可直接拼进 `where` 的条件：`sql` 里只有列名与占位符，值全在 `params`。 */
export interface RenderedWhere {
  readonly sql: string
  readonly params: readonly unknown[]
}

/**
 * 一批条件 → 一段 `where` 条件（恒为 **AND**）。
 *
 * 空数组回 `undefined`：**不是**回空片段。空片段的调用方会拼出
 * `select … from t where `（语法错）或 `delete from t where`（删全表），
 * 而「没有条件」在类型上就该是「没有 where」。与 `renderFilters()` 对空数组的
 * 处置逐字相同。
 *
 * `oneOf` 的空集合渲染成**恒假**（`1 = 0`）而不是丢条件：丢条件会让「这批值是空集」
 * 从「命中 0 行」变成「命中全部」—— 静默给错数据，是本仓反复钉过的坑
 * （`filter.ts` 的同一支用的是 `is null and is not null`，理由相同）。
 */
export function renderTableFilters(
  filters: readonly TableFilter[],
  deps: TableFilterDeps,
): RenderedWhere | undefined {
  if (filters.length === 0) return undefined
  const params: unknown[] = []
  /**
   * 占位符分配器**必须只有一个**，嵌套子查询与主语句共用。
   *
   * 各自一个计数器会拼出两段都从 `$1` 开始的 SQL，而参数数组是拼接成一维的 ——
   * 于是子查询的 `$1` 绑到主语句的第一个参数。症状不是一个明显的报错，
   * 而是「条件看起来生效了但行数不对」，所以这一位做成显式参数而不是各处 new。
   */
  const slot = slotAllocator(deps.placeholder(), params)
  const clauses = filters.map((filter): string => renderOne(filter, deps, slot))
  return { sql: clauses.join(' and '), params }
}

/** 占位符分配器：推一个参数进 `params`，回它这一次的占位符。 */
type Slot = (value: unknown) => string

/**
 * 造一个**共享**的参数槽位分配器。
 *
 * `params` 由调用方持有：嵌套子查询渲染完之后主语句还要往里推，两边必须看同一个
 * 数组的同一个长度（见 {@link renderTableFilters} 里那段注释）。
 */
function slotAllocator(style: PlaceholderStyle, params: unknown[]): Slot {
  return (value: unknown): string => {
    params.push(value)
    return placeholderOf(style, params.length)
  }
}

/**
 * 一条条件 → 一段 SQL 片段。
 *
 * 抽成独立函数是为了让 `related` 能**递归**调用它：子查询的 `where` 用的是一套
 * 不同的 `deps`（列名来自关联表的描述符），而槽位分配器必须是同一个。
 */
function renderOne(filter: TableFilter, deps: TableFilterDeps, slot: Slot): string {
  {
    if (filter.kind === 'related') {
      return relatedClause(filter, deps, slot)
    }
    if (filter.kind === 'oneOf') {
      if (filter.values.length === 0) return '1 = 0'
      const slots = filter.values.map((value) => slot(value)).join(', ')
      return `${deps.columnOf(filter.property)} in (${slots})`
    }
    if (filter.kind === 'containsRaw') {
      return `${castOf(deps, filter.property)} ${likeOf(deps)} ${slot(filter.value)} escape '\\'`
    }
    if (filter.kind === 'jsonArray') {
      return jsonArrayClause(deps, filter.property, slot(filter.value))
    }
    if (filter.kind === 'jsonEquals') {
      return jsonEqualsClause(deps, filter.property, slot(filter.value))
    }
    if (filter.kind === 'contains') {
      /**
       * `cast(col as text)` **恒加**，不按列类型分两支。
       *
       * PostgreSQL 上 `timestamp ilike $1` 直接报
       * `operator does not exist: timestamp without time zone ~~* text`（实测，
       * `okm252` / `wt_grm_db_test`）；而 `varchar` 列上再 cast 一次是空操作。
       * 一条规则覆盖两种列，就不存在「哪一列该 cast」这份需要第二处维护的清单。
       */
      const column = `cast(${deps.columnOf(filter.property)} as text)`
      // `ILIKE` 只有 PostgreSQL 有；SQLite（sql.js）的 `LIKE` 对 ASCII 本来就不区分
      // 大小写，两者结果一致 —— 与迁移前 `appendFilter()` 的分支逐字相同。
      const like = likeOf(deps)
      return `${column} ${like} ${slot(`%${escapeLikeValue(filter.value)}%`)} escape '\\'`
    }
    const column = deps.columnOf(filter.property)
    if (filter.kind === 'equals') return `${column} = ${slot(filter.value)}`
    if (filter.kind === 'notEquals') return `${column} <> ${slot(filter.value)}`
    return `${column} ${filter.kind === 'gte' ? '>=' : '<='} ${slot(filter.value)}`
  }
}

/**
 * 关联条件 → `exists (select 1 from <关联表> where <关联表>.target = <本表>.property and …)`。
 *
 * ## 别名为什么必须给
 *
 * 子查询里若不写别名，`device_id` 这类两侧同名的列会**静默**解析成子查询自己那张表
 * 的列（SQL 的最内层作用域优先），于是「外键对主键」这一条退化成恒真。
 * 别名让两侧的限定无歧义，也让读 SQL 的人一眼看出这是哪张表。
 *
 * ## `count(*)` 那条语句为什么可以直接套用
 *
 * 子查询是自足的（只引用它自己的表与它自己的条件），所以同一段 `where` 文本
 * 在 `select …` 与 `select count(*) as total …` 上都成立 —— 不需要像 `join` 那样
 * 在两条语句里同步 `from` 子句。
 */
function relatedClause(filter: Extract<TableFilter, { kind: 'related' }>, deps: TableFilterDeps, slot: Slot): string {
  const relation = filter.relation
  const table = deps.relationOf?.(relation.model)
  if (table === undefined) {
    throw new Error(
      `tgm-ext: 条件里引用了关联模型 "${relation.model}"，但这一层没有提供 relationOf()。`
      + '嵌套 queryFields（如 ?deviceName=）需要它把模型名翻成表名与列名 —— '
      + '省略它的症状是这条过滤条件静默不生效。',
    )
  }
  /**
   * 子查询内层的 `deps`：**同一个**占位符风格与方言，只有列名解析换了个表。
   *
   * 不能直接把关联表的 `columnOf` 塞给 `renderTableFilters()` —— 那会用一个新的
   * 槽位分配器（从 `$1` 起），与主线语句的计数撞车（见 `renderTableFilters()`）。
   * 所以这里手动渲染内层条件，只借 `renderOne()` 的分支逻辑。
   */
  const inner: TableFilterDeps = {
    columnOf: table.columnOf,
    placeholder: () => deps.placeholder(),
    dialect: () => deps.dialect(),
  }
  // 关联表一侧与主线行之间的连接条件：`别名.目标列 = 主表.本列`。
  const join = `${RELATED_ALIAS}.${table.columnOf(relation.targetProperty)}`
    + ` = ${deps.columnOf(filter.property)}`
  const extra = relation.conditions.map((condition) => renderOne(condition, inner, slot))
  const where = [join, ...extra].join(' and ')
  return `exists (select 1 from ${table.table} ${RELATED_ALIAS} where ${where})`
}

/**
 * 子查询里关联表的别名。
 *
 * 固定成一个短名而不是「按层递增」：本包目前只有一层关联（嵌套路径最多两段），
 * 一层以上还没有实测判据，写死比猜一个递归编号更安全 —— 真要两层时这一位会
 * 变成一个显式参数，而不是「看起来支持了其实撞名」。
 */
const RELATED_ALIAS = 'zr'

/** `cast(col as text)` 恒加，理由与 `contains` 那一支逐字相同（见那里）。 */
function castOf(deps: TableFilterDeps, property: string): string {
  return `cast(${deps.columnOf(property)} as text)`
}

/**
 * `ILIKE` 只有 PostgreSQL 有；SQLite 的 `LIKE` 对 ASCII 本来就不区分大小写。
 *
 * 其余方言**显式拒绝**：统一回 `like` 会让 mysql（`LIKE` 默认按列 collation）
 * 与 oracle（`LIKE` 区分大小写）得到与 PG 不同的结果，而调用方看不出差别。
 */
function likeOf(deps: TableFilterDeps): string {
  switch (deps.dialect()) {
    case 'postgres':
      return 'ilike'
    case 'sqlite':
      return 'like'
    default:
      throw new Error(`tgm-ext: 方言 ${JSON.stringify(deps.dialect())} 没有 contains 的大小写策略`)
  }
}

/**
 * `jsonArray` 的两种方言渲染（语义与 `filter.ts` 的 `jsonArrayPredicate` 逐字同源）。
 *
 * ## 为什么 SQLite 侧要比「规范签名」而不是 `json(x) = json(y)`
 *
 * sql.js 的 `json()` **不做** `jsonb` 那种归一：`json('[1.0]')` 与 `json('[1]')`
 * 在它那里是不等的（实测），而 PostgreSQL 的 `'[1.0]'::jsonb = '[1]'::jsonb` 为真。
 * 照抄 `json()` 会让同一份请求在单机包与生产上给出不同行数。
 *
 * 所以两侧都编成「每个元素 = 类型前缀 + 长度 + `:` + 文本」，再用 `char(31)`
 * （ASCII 单元分隔符）连接：
 *
 * | 元素 | 签名 |
 * | --- | --- |
 * | `"a"` | `s1:a` |
 * | `1` / `1.0` / `1.50` | `n1:1` / `n1:1` / `n3:1.5` |
 * | `true` / `false` / `null` | `bt` / `bf` / `bz` |
 * | 对象 / 嵌套数组 | `bo` / `ba`（存在即与任何提交值不等） |
 *
 * 长度前缀不能省：没有它，元素 `"1:a"` 与元素 `1` + `"a"` 会撞成同一个串。
 */
function jsonArrayClause(
  deps: TableFilterDeps,
  property: string,
  slot: string,
): string {
  const column = deps.columnOf(property)
  switch (deps.dialect()) {
    case 'postgres':
      return `${column} is not null and ${column}::jsonb = ${slot}::jsonb`
    case 'sqlite':
      return `${column} is not null and ${jsonSignatureOf(column)} = ${jsonSignatureOf(slot)}`
    default:
      throw new Error(`tgm-ext: 方言 ${JSON.stringify(deps.dialect())} 没有 jsonArray 判据的渲染实现`)
  }
}

/**
 * `jsonEquals` 的两种方言渲染。
 *
 * | 方言 | 语句 |
 * | --- | --- |
 * | `postgres` | `col is not null and col::jsonb = $n::jsonb`（`jsonb` 自己归一数字与键序） |
 * | `sqlite` | `col is not null and json(col) = json($n)` |
 *
 * SQLite 那一支用的是 `json()` 而不是原文比较：`json()` 会去掉元素间空白、把
 * 数字写成最短形式，于是「客户端发 `{"a": 1}`、库里存 `{"a":1}`」也能命中。
 * 它**不**排序键 —— 键序不同就是不相等，这与 `jsonb` 的行为不同，是本判据在
 * 单机包上的已知偏离（`docs/features/ts-backend-migration/migration-ledger.md` 记着）。
 */
function jsonEqualsClause(deps: TableFilterDeps, property: string, slot: string): string {
  const column = deps.columnOf(property)
  switch (deps.dialect()) {
    case 'postgres':
      return `${column} is not null and ${column}::jsonb = ${slot}::jsonb`
    case 'sqlite':
      return `${column} is not null and json(${column}) = json(${slot})`
    default:
      throw new Error(`tgm-ext: 方言 ${JSON.stringify(deps.dialect())} 没有 jsonEquals 判据的渲染实现`)
  }
}

/**
 * SQLite 侧把「一段 JSON 数组文本」或「一个绑定参数」编成规范签名。
 *
 * 数字走 `CAST(... AS TEXT)` 再 `rtrim` 补零：SQLite 的 `CAST` 对 `1.0` 给 `1`，
 * 与 `jsonb` 的归一一致；`1.50` 给 `1.5`。`instr(...) = 0`（没有小数点）那一支
 * 直接取原文，避免 `rtrim('10','0')` 把整十误伤成 `1`。
 *
 * 整段写在一个模板字符串里而不是用 `+` 拼两段 —— 这里只产出 SQL 文本，
 * 但保持与 `filter.ts` 的同名实现同形，便于两处对照阅读。
 */
function jsonSignatureOf(text: string): string {
  const numeric = 'CASE WHEN instr(CAST(je.value AS TEXT), \'.\') = 0'
    + ' THEN CAST(je.value AS TEXT)'
    + " ELSE rtrim(rtrim(CAST(je.value AS TEXT), '0'), '.') END"
  return `(SELECT coalesce(group_concat(code, char(31)), '') FROM (SELECT CASE je.type`
    + ` WHEN 'text' THEN 's' || length(je.value) || ':' || je.value`
    + ` WHEN 'integer' THEN 'n' || length(${numeric}) || ':' || ${numeric}`
    + ` WHEN 'real' THEN 'n' || length(${numeric}) || ':' || ${numeric}`
    + ` WHEN 'true' THEN 'bt' WHEN 'false' THEN 'bf' WHEN 'null' THEN 'bz'`
    /**
     * 对象 / 嵌套数组元素落 `bo` / `ba` 两个**常量**签名 —— 与 `filter.ts` 的
     * `jsonSignature()` 逐字相同。
     *
     * 本判据只服务 `arrayItemType ∈ {string, integer}` 的列（`toMails` /
     * `receiveTypes` / `scopes`…），那两类元素的归一规则由协议层给
     * （`jsonArrayLiteral`，对象元素在那里已经是 400）。`iotSceneRule.triggers`
     * 那种 `List<对象>` 走 {@link TableFilter.jsonEquals}（整体比较），不走这里 ——
     * 两条路各有各的归一，但**同一列只会走其中一条**，所以两份签名不会撞。
     */
    + ` WHEN 'array' THEN 'ba' ELSE 'bo' END AS code`
    + ` FROM json_each(${text}) AS je) AS d)`
}

/**
 * 把一段原文变成「字面匹配」的 `LIKE` 模式片段（**不**加两侧 `%`）。
 *
 * `\\` 必须先转，否则会把后面补的转义符再转一次：输入 `\%` 期望「字面百分号」，
 * 先转 `%` 会得到 `\\%` 再把 `\` 转成 `\\\\%` —— 匹配的是「反斜杠 + 任意串」。
 *
 * 与 `system-api` 的 `likeClause` **刻意不同**：那里不转义（旧行为，182 实测
 * `?name=%` 回全部 12 行）。两个端点族的协议不同，所以这里是**独立的**一个函数，
 * 不是那边的「修正版」。
 */
export function escapeLikeValue(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}
