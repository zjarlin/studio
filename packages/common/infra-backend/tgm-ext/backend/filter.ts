import { dsl, type Predicate } from '@ts-grm/core'
import type { Dialect } from './contract.ts'
import { containsPattern } from './like.ts'

/**
 * **与方言无关的过滤判据**，以及它到 ts-grm 谓词的渲染。
 *
 * ## 为什么需要这一层，而不是让功能包自己拼条件
 *
 * 本仓的旧协议读侧有一份 924 行的条件判据（`system-api` 的 `legacy-conditions.ts`）：
 * 整型怎么强转、`"null"` 字面量算不算提交、日期怎么钳位、重复键取哪一个 ——
 * 逐条都是 182 实测出来的 Jackson / Ktor 行为。那部分**与数据库无关**，
 * 迁 ORM 时一行都不该动。
 *
 * 真正要换的只是最后一步：以前它拼出 `{ clause: 'p.code ILIKE :query_code', params: {...} }`
 * 交给 TypeORM 的命名参数，现在要拼出 ts-grm 的谓词。所以判据与渲染分开：
 *
 * ```
 * 请求  →（system-api 的强转判据）→ FieldFilter[]  →（本文件）→ ts-grm 谓词 → SQL
 * ```
 *
 * 第一段是纯 JS（不需要数据库，可以在浏览器里跑），第二段由本包负责 —— 于是
 * 「同一个 `?status=abc` 在三个端点给出三种结局」这类缺陷仍然只有一处判据。
 *
 * ## 为什么渲染要收 `table` 而不是列名字符串
 *
 * 列名（`code` / `create_time`）是本仓的**命名策略**算出来的，而 ts-grm 从模型属性
 * （`code` / `createTime`）推。让功能包写列名就等于在业务代码里复制一份命名规则，
 * 而两份会在「某张表加了例外」时悄悄分叉（`SystemConfig.key → config_key` 就是
 * 一条真实例外）。收 `table` 之后，渲染走的是 `table[property]`，列名由策略给。
 *
 * ## 支持的判据
 *
 * 只收旧协议里**确实出现过**的两种：
 *
 * | 判据 | 旧协议来源 | 渲染 |
 * | --- | --- | --- |
 * | `equals` | `queryFields` 的 `text` / `int` / `long` / `boolean` / `datetime`，`buildCondition` 的全部非字符串标量 | `=` |
 * | `contains` | `queryFields` 的 `like`（`ilike(value, ANYWHERE)`）、`buildCondition` 的字符串标量 | 大小写不敏感的 `%v%` |
 * | `oneOf` | 「按一批主键再查一次」（关联对象、边表目标行） | `in (…)` |
 * | `notEquals` | `@LogicalDeleted("1")` 的 `deleted <> 1` | `<>` |
 * | `isNull` | `base_node_relation.graph_id is null`（「默认图」的边，Kotlin `where(graphId.isNull())`） | `is null` |
 * | `anyContains` | 「一个关键字同时搜三列」（`dict-data/page` 的 `keyword`） | `or(ilike, ilike, ilike)` |
 * | `gte` / `lte` | 角色的 `createTime` 区间（`RolePageQuery.createTimeStart/End`） | `>=` / `<=` |
 *
 * `longset` / `jsonArray` 那两种（角色的 `dataScopeDeptIds`、租户的 `websites` /
 * `menuIds`）在本层**有**支持，但要多一位 {@link RenderContext.dialect}：它们要按
 * 方言拼 `jsonb` 等值 / `json_each` 规范签名（见 {@link jsonArrayPredicate}）。
 * 方言由**连接**给（`DbConnection.dialect`），不是由功能包传 —— 功能包仍然只写
 * 属性名与判据，一个字面量列名、一处方言判断都不出现。
 */

/** 一条过滤判据：属性名 + 判据 + 已强转的值。 */
export type FieldFilter =
  | {
    /** 等值。`value` 已由调用方的强转判据归一（整型走字符串以保精度）。 */
    readonly kind: 'equals'
    /** 模型属性名（驼峰），不是列名。 */
    readonly property: string
    readonly value: unknown
  }
  | {
    /** 大小写不敏感的「包含」。`value` 是**原文**，`%` 由渲染层补。 */
    readonly kind: 'contains'
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * `is null`：**这一列没有值**。
     *
     * 唯一的使用者是 `base_node_relation.graph_id`：Kotlin `PersistentGraphOperations`
     * 的 `queryRelations()` 里写死
     *
     * ```kotlin
     * if (query.graphId == null) where(table.get<Long>("graphId").isNull())
     * else where(table.get<Long>("graphId") eq query.graphId)
     * ```
     *
     * 也就是「不指定 `graphId` 时只认默认图（`graph_id IS NULL`）的边」——
     * 少了这一位，带 `graph_id` 的其它图的边会混进分类树，症状是树上多出几条
     * 现实中不存在的父子关系（而不是报错）。
     *
     * 为什么不做成 `equals: null`：`equals` 的渲染是 `column = $1`，而
     * `= NULL` 在两种方言上恒为 `NULL`（不是 `true`），命中 0 行 —— 静默空结果。
     * 那是本仓反复踩的那类「不报错但给错数据」，所以判据单开一支。
     */
    readonly kind: 'isNull'
    readonly property: string
  }
  | {
    /**
     * JSON 数组的**有序等值**（`@Serialized List<…>`）：`["a","b"]` 与 `["b","a"]`
     * 不等，`[1,1]` 与 `[1]` 也不等。
     *
     * `value` 是**已经归一成库内形状的 JSON 文本**（由调用方的判据给，例如
     * `system-api` 的 `jsonArrayLiteral()`）：元素转义、`1.0 → 1` 这一步依赖
     * 「Jackson 怎么读这个 token」，属于协议层而不是渲染层。渲染层只负责
     * 「两段 JSON 文本怎么在**这个方言**上判等」，那是纯 SQL 构造。
     */
    readonly kind: 'jsonArray'
    readonly property: string
    /** 归一后的 JSON 文本（`'["a","b"]'`）。 */
    readonly value: string
  }
  | {
    /**
     * `in (…)`：一列命中给定集合里的任意一个值。
     *
     * 用在「按一批主键再查一次」这类读上（租户读侧取 `contactUser` / `tenantPackage`
     * 的关联对象、集合关联取边表的目标行）。`value` 是**已强转**的值数组，
     * 每个元素都走 `eq` 的同一套判据（编号是字符串，见 {@link FieldFilter.equals}）。
     *
     * 空数组渲染成**恒假**而不是不发条件：`in ()` 是语法错，而「一条都不命中」
     * 才是调用方「这批 id 是空集合」的真意。丢条件会让调用点从「没有关联」
     * 变成「全部关联」—— 那是静默给错数据。
     */
    readonly kind: 'oneOf'
    readonly property: string
    readonly value: readonly unknown[]
  }
  | {
    /**
     * `<>`：一列不等于给定值。
     *
     * 唯一的使用者是逻辑删除：`system_dict_data` / `system_dict_type` 的 `deleted`
     * 列带 `@LogicalDeleted("1")`，Jimmer 给**每一条**实体读自动补 `deleted <> 1`。
     * 换成 ORM 之后那一位语义没有自动来源，所以它必须是一条显式判据 ——
     * 否则被逻辑删除的字典项会重新出现在下拉里，而前端按 `dictType` 取字典是
     * 「全站每个表单都走」的路径。
     *
     * 为什么不写成 `oneOf` 的补集（`notIn`）：`deleted <> 1` 与 `deleted not in (1)`
     * 在 `deleted` 为 `NULL` 时结果相同（都不命中），把判据写成一条更接近
     * `traits.ts` 里 `readFilter` 的原文 `"deleted <> 1"`，对拍时能一眼对上。
     */
    readonly kind: 'notEquals'
    readonly property: string
    readonly value: unknown
  }
  | {
    /**
     * `>=`：闭区间下界。
     *
     * 唯一的使用者是角色的 `page`：`RoleServiceImpl.findPage` 手写了
     * `where(table.createTime.ge(from))` 与 `le(to)`，两侧各自可选
     * （只给起点 = 「>= 起点」，只给终点 = 「<= 终点」）。
     *
     * 为什么做成判据而不是让调用方用 `QueryOptions.where` 构造器拼谓词：
     * `tgm-ext` 的文件头把「怎么拼谓词」收在本包一处，功能包只写属性名与判据。
     * 让 `role-read` 自己 `import { dsl }` 就把这条纪律破在第一个调用点上。
     *
     * 值的口径与 `equals` 逐字相同：`coerceDateTime` 已经把时间补零到
     * `yyyy-MM-dd HH:mm:ss` 定宽，于是**文本比较与时间比较同序** ——
     * PostgreSQL 上 `timestamp >= '...'` 走隐式转换，SQLite 上 TEXT 的字典序
     * 对定宽格式就是时间序。两种方言因此同一份原文。
     */
    readonly kind: 'gte'
    readonly property: string
    readonly value: unknown
  }
  | {
    /** `<=`：闭区间上界。见 {@link FieldFilter.gte}。 */
    readonly kind: 'lte'
    readonly property: string
    readonly value: unknown
  }
  | {
    /**
     * 「同一个关键字，任意一列包含即可」：`or(ilike(a), ilike(b), …)`。
     *
     * 唯一的使用者是 `dict-data/page` 的 `keyword`（JVM `findDictDataPage` 手写了
     * `label ilike %kw% or value ilike %kw% or dictType ilike %kw%`）。把它做成一列
     * 一列的三条判据再由调用方 `or` 不行：{@link FieldFilter} 之间恒为 AND，
     * 三条 `contains` 相邻就是「三列同时包含」，那是完全不同的一句话。
     *
     * 模块化而不是让调用方拼谓词：功能包还不能 import `@ts-grm/core`（那会把
     * 「怎么拼谓词」这件事漏到业务层，而本仓刚把它收在 `query.ts` 一处）。
     */
    readonly kind: 'anyContains'
    readonly properties: readonly string[]
    /** 原文；`%` 由渲染层补（与 `contains` 同一口径）。 */
    readonly value: string
  }
  | {
    /**
     * JSON 数组的**集合等值**（`@Serialized Set<Long>`）：顺序无关、重复折叠。
     *
     * `value` 是**规范串**（`'17,100,5'`，升序、去重、逗号连接），由调用方的判据给
     * —— 两边用同一份规范才能判等，而「Java 的 `HashSet` 元素怎么强转成 `Long`」
     * 是协议层的事。渲染层按方言把**列**也编成同一份规范串再比。
     */
    readonly kind: 'longset'
    readonly property: string
    /** 规范串（升序、去重、逗号连接）。 */
    readonly value: string
  }

/**
 * 一个 ts-grm 谓词。
 *
 * 类型就是上游 `Predicate`：它已经在 `@ts-grm/core` 的包根导出，**不是**内部形状。
 * 写成 `unknown` 反而会让调用方在 `where(...)` 处多一次断言。
 */
export type RenderedPredicate = Predicate

/**
 * 渲染上下文里本层用到的**一小撮**表达：按属性名取列。
 *
 * 与 `like.ts` 的 `RenderContextLike` 同一种手法：结构化收窄，不 import 上游的表类型。
 */
interface TableLike {
  readonly [property: string]: unknown
}

/**
 * 一列必须有的方法。
 *
 * | 方法 | 谁用 |
 * | --- | --- |
 * | `eq` | `equals` |
 * | `ne` | `notEquals`（逻辑删除的 `deleted <> 1`） |
 * | `ilike` | `contains` / `anyContains`（配 `EXACT`） |
 * | `in` | `oneOf` |
 * | `gte` / `lte` | `gte` / `lte`（角色 `page` 的时间区间） |
 * | `isNull` / `isNotNull` | `oneOf` 的空数组分支（恒假）、`isNull` 判据 |
 */
interface FilterableColumn {
  eq(value: unknown): unknown
  ne(value: unknown): unknown
  ilike(value: string, mode: 'EXACT'): unknown
  in(...values: readonly unknown[]): unknown
  gte(value: unknown): unknown
  lte(value: unknown): unknown
  isNull(): Predicate
  isNotNull(): Predicate
}

/**
 * 渲染时的方言 + 列引用，`jsonArray` / `longset` 两条判据需要它们。
 *
 * `renderFilter(table, filter)` 那条老签名保持不变（两参 = 只支持 `equals` /
 * `contains`），新增的第三种参数是**可选的**第三位。这样：
 *
 * - 已经迁移完的 `system-post` / `system-area` 一行都不用改；
 * - 需要 `json` 判据的包显式传方言（`db.queries()` 已经从连接取到了它）；
 * - 忘了传方言、又真给了 `jsonArray` 判据时**显式抛错**，不猜 —— 猜错的方向是
 *   「0 行」或者「全命中」，两者都不会报错。
 */
export interface RenderContext {
  /** 连接上的方言（`DbConnection.dialect`）。 */
  readonly dialect: Dialect
}

/**
 * 把一条判据渲染成谓词。
 *
 * `equals` 的 `value` 原样交给 `eq`：整型已经由调用方归一成**字符串**（19 位编号
 * 走 `Number` 会丢精度），`pg` 与 sql.js 都接受字符串与整型列比较；布尔列接受
 * `true`/`false`；时间列接受 `yyyy-MM-dd HH:mm:ss` 文本（`timestamp` 隐式转换，
 * sql.js 是 TEXT 精确比较 —— 两边口径相同，因为调用方的 `coerceDateTime` 已经
 * 补零到定宽）。
 *
 * `context` 只在 `jsonArray` / `longset` 两条判据上是必需的。**不给就抛错**，
 * 不回落任何一个方言分支：`json` 等值在 PG 与 SQLite 上是两套完全不同的 SQL，
 * 猜错的方向是「静默 0 行」或「静默全命中」，两者都不会报错。
 */
export function renderFilter(table: TableLike, filter: FieldFilter, context?: RenderContext): unknown {
  // `anyContains` 是**多列**判据，没有单一 `property`，所以先分出去：这一支
  // 自己逐个属性校验（`columnOf()` 的报错文案与下面那份逐字相同）。
  if (filter.kind === 'anyContains') {
    return renderAnyContains(table, filter)
  }
  const column = columnOfProperty(table, filter.property)
  if (filter.kind === 'equals') {
    return column.eq(filter.value)
  }
  if (filter.kind === 'contains') {
    /**
     * `contains` 用 `EXACT` + {@link containsPattern}，**不用**默认的 `CONTAINS`。
     *
     * 上游 `likePattern()` 的「已经以 `%` 结尾就不补」判的是原文而不是转义后的意思，
     * 于是输入 `\%`（字面百分号）会拼出与输入 `\` 相同的模式 —— 与旧实现
     * `'%' + text + '%'` 分叉。实测 10 组输入里只有这一格分叉，而它恰好是
     * 「反斜杠转义」的核心用法（`like.ts` 文件头第二节有完整对拍表）。
     */
    return column.ilike(containsPattern(filter.value), 'EXACT')
  }
  if (filter.kind === 'notEquals') {
    return column.ne(filter.value) as Predicate
  }
  if (filter.kind === 'isNull') {
    // `is null` 是**一元**谓词：只取列、不带值。用 `isNull()` 而不是 `eq(null)`，
    // 理由见 `FieldFilter.isNull` 的注释（`= NULL` 恒为 NULL，静默空结果）。
    return column.isNull()
  }
  if (filter.kind === 'gte') {
    return column.gte(filter.value) as Predicate
  }
  if (filter.kind === 'lte') {
    return column.lte(filter.value) as Predicate
  }
  if (filter.kind === 'oneOf') {
    if (filter.value.length === 0) {
      // 恒假：`in ()` 是语法错，而「这批 id 是空集合」的真意就是一条都不命中。
      // 用 `is null and is not null` 而不是 `1 = 0`：前者的两个方法在任何列上都有
      // （`FilterableColumn` 已经在类型里声明），不必再为「字面量谓词」开一条原生 SQL 口。
      return dsl.and(column.isNull(), column.isNotNull())
    }
    return column.in(...filter.value)
  }
  const dialect = requireDialect(context, filter)
  return filter.kind === 'jsonArray'
    ? jsonArrayPredicate(table, filter.property, filter.value, dialect)
    : longSetPredicate(table, filter.property, filter.value, dialect)
}

/**
 * 按属性名取列，取不到就点名。
 *
 * 属性名写的是**模型属性**（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列，
 * 或者 sql.js 上「静默 0 行」（读者会先去查数据）。所以校验提前到发语句之前。
 */
function columnOfProperty(table: TableLike, property: string): FilterableColumn {
  const column = table[property] as FilterableColumn | undefined
  if (column === undefined) {
    throw new Error(
      `tgm-ext: 模型没有属性 "${property}"，无法渲染过滤条件。`
      + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
    )
  }
  return column
}

/**
 * {@link FieldFilter} 的 `anyContains`：多列 `or`。
 *
 * 零列是**显式拒绝**：`dsl.or()` 在没有子句时的行为没有文档，而「一个都没列」
 * 只可能是调用点写错了表 —— 症状会是「关键字筛选静默失效 = 回全量」，
 * 那是用户在页面上看得见、但在代码里查不出来的那类。
 */
function renderAnyContains(
  table: TableLike,
  filter: { readonly properties: readonly string[]; readonly value: string },
): Predicate {
  if (filter.properties.length === 0) {
    throw new Error('tgm-ext: anyContains 没有给出任何属性，无法渲染关键字条件')
  }
  const pattern = containsPattern(filter.value)
  const predicates = filter.properties.map(
    (property) => columnOfProperty(table, property).ilike(pattern, 'EXACT') as Predicate,
  )
  return dsl.or(...predicates) as Predicate
}

/** 渲染期点名未实现的方言：不回落任何一支，避免把 mysql 静默当成 sqlite。 */
function throwUnsupportedDialect(dialect: Dialect, feature: string): never {
  throw new Error(`tgm-ext: 方言 ${JSON.stringify(dialect)} 没有 ${feature} 的渲染实现`)
}

/**
 * 取方言；缺了就点名是哪条判据要它。
 *
 * 报错里带属性名，因为同一个端点上「哪一列是 `jsonArray`」只有调用方的判据表知道
 * （`TENANT_ENTITY_SPEC` 那种），从调用栈上看不出来。
 */
function requireDialect(
  context: RenderContext | undefined,
  filter: { readonly property: string; readonly kind: string },
): Dialect {
  if (context !== undefined) {
    return context.dialect
  }
  throw new Error(
    `tgm-ext: 判据 "${filter.property}" 是 ${filter.kind}，渲染需要方言（RenderContext.dialect）。`
    + '`db.queries()` 已经从连接取到了它，手工调用 renderFilter 时请显式传第三参。',
  )
}

/**
 * 一段原生 SQL 片段的构造器。
 *
 * `dsl.native.str` 的插值位是 `NativeValueType`：**表达式**原样拼进去、**标量**
 * （这里是 `string`）交给上游的 `createLiteral()`，最终由 `visitLiteral` 变成
 * `Value` —— 也就是**绑参**而不是拼串。所以下面每一段都用它而不是 `+` 拼字符串，
 * 注入面与老的命名参数写法一致。
 *
 * 类型擦一次的类型只有「插值位」这一处：上游的 `NativeValueType` 里数组那两支
 * 收的是 `ExpressionLike` / `ExpressionOrder`，而本文件拿到的是运行期取出来的列，
 * 静态类型只能是 `unknown`。属性名已经在 `renderFilter()` 入口对 `table` 校验过。
 */
const nativeStr = dsl.native.str as unknown as (
  strings: TemplateStringsArray,
  ...values: readonly unknown[]
) => { eq(value: unknown): Predicate }

/**
 * `jsonArray` 的**有序等值**（`@Serialized List<…>`，含重复元素）。
 *
 * ## 两种方言各一份 SQL
 *
 * | 方言 | 表达式 | 为什么 |
 * | --- | --- | --- |
 * | PostgreSQL | `col::jsonb = $1::jsonb` | `jsonb` 自带值归一：`1.0` = `1`、元素间空白忽略、对象键序无关 —— 正是 Jimmer 在 JVM 上观察到的等价关系 |
 * | SQLite | 规范签名 = 规范签名 | sql.js 的列是 `TEXT`，`json('[1.0]')` 与 `json('[1]')` **不等**（实测），所以不能照抄 `json(x) = json(y)` |
 *
 * ## 规范签名是什么，为什么必须自己编
 *
 * 每个元素编成「类型前缀 + 长度 + 文本」再按原序用 `char(31)` 连接：
 *
 * | 元素 | 签名 |
 * | --- | --- |
 * | 字符串 `"a"` | `s1:a`（长度前缀，避免 `"1:a"` 与 `"a"` 撞车） |
 * | 数字 `1` / `1.0` / `1.50` | `n1:1` / `n1:1` / `n3:1.5` |
 * | `true` / `false` | `bt` / `bf` |
 * | `null` | `bz` |
 * | 对象 / 嵌套数组 | `bo` / `ba`（不在本域出现，存在即与任何提交值不等） |
 *
 * `char(31)` 是 ASCII 单元分隔符，不可能出现在正常业务文本里；逗号会与元素文本混在
 * 一起（`["a,b","c"]` 与 `["a","b,c"]` 拼出同一个串），所以不用。
 *
 * 右侧的提交值已经是**同一套签名的等价 JSON 文本**（由协议层归一，见
 * `FieldFilter` 的 `jsonArray` 注释）：SQLite 在 SQL 里拿不到「原始 token 文本」，
 * 而这条判等需要它（`["1"]` 与 `[1]` 必须不等）。所以两侧都走同一个函数。
 *
 * `IS NOT NULL` 单独判：`json_each(NULL)` 是零行、`coalesce` 于是给空串，不判空的话
 * 「提交空数组」会把「该列是 NULL 的行」也命中（182 实测空数组应该 0 行）。
 */
function jsonArrayPredicate(
  table: TableLike,
  property: string,
  json: string,
  dialect: Dialect,
): Predicate {
  const column = table[property]
  const isNotNull = (column as unknown as { isNotNull(): Predicate }).isNotNull()
  switch (dialect) {
    case 'postgres':
      return dsl.and(
        isNotNull,
        nativeStr`${column}::jsonb`.eq(nativeStr`${json}::jsonb`),
      ) as Predicate
    case 'sqlite':
      return dsl.and(isNotNull, jsonSignature(column).eq(jsonSignature(json))) as Predicate
    default:
      // 不回落 sqlite：`mysql` / `oracle` 上跑 `json_each` 只会得到一句语法错，
      // 而真正的缺陷是「这个方言根本没接线」。渲染期点名比数据库报错好查。
      throw new Error(`tgm-ext: 方言 ${JSON.stringify(dialect)} 没有 jsonArray 判据的渲染实现`)
  }
}

/**
 * SQLite 侧把一段 JSON 数组文本编成规范签名（见 {@link jsonArrayPredicate}）。
 *
 * 数字走 `CAST(... AS TEXT)` 再 `rtrim` 补零：SQLite 的 `CAST` 对 `1.0` 给 `1`，
 * 与 `jsonb` 的归一一致；`1.50` 给 `1.5`。`instr(...) = 0`（没有小数点）那一支
 * 直接取原文，避免 `rtrim('10','0')` 把整十误伤成 `1`。
 */
function jsonSignature(json: unknown): { eq(value: unknown): Predicate } {
  const numeric = dsl.native.str as unknown as (
    strings: TemplateStringsArray,
    ...values: readonly unknown[]
  ) => unknown
  /**
   * 数字元素的规范文本。**整段写在一个模板里**，不要用 `+` 把两段模板拼起来：
   * `native.str` 的返回是表达式节点而不是字符串，`+` 两个节点得到的是
   * `"[object Object]…"` 或（TS 侧）`TS2339: Property 'eq' does not exist on
   * type 'string'` —— 实测两种都出现过。
   */
  const numberText = numeric`CASE WHEN instr(CAST(je.value AS TEXT), '.') = 0 THEN CAST(je.value AS TEXT) ELSE rtrim(rtrim(CAST(je.value AS TEXT), '0'), '.') END`
  return nativeStr`
    (SELECT coalesce(group_concat(code, char(31)), '') FROM (
       SELECT CASE je.type
         WHEN 'text' THEN 's' || length(je.value) || ':' || je.value
         WHEN 'integer' THEN 'n' || length(${numberText}) || ':' || ${numberText}
         WHEN 'real' THEN 'n' || length(${numberText}) || ':' || ${numberText}
         WHEN 'true' THEN 'bt' WHEN 'false' THEN 'bf' WHEN 'null' THEN 'bz'
         WHEN 'array' THEN 'ba' ELSE 'bo' END AS code
       FROM json_each(${json}) AS je) AS d)`
}

/**
 * `longset` 的**集合等值**（`@Serialized Set<Long>`，例如角色的 `dataScopeDeptIds`）。
 *
 * 顺序无关、重复折叠：182 实测 `[112,100]` 与 `[100,112]`、带重复 `112` 的输入都
 * 命中同一行，而少一个元素或换一个值都是 0 行。
 *
 * 两侧都编成「元素转整数 → 去重 → 升序 → 逗号连接」的同一个串（规范串由协议层给，
 * 列这一侧在 SQL 里编）。**必须截断而不是四舍五入**：`jsonb` 里可能存 `112.9`，
 * Java 侧是 `longValue()` 截断，而 PG 的 `::bigint` 是四舍五入 —— 所以写
 * `trunc(...)::bigint`，SQLite 的 `CAST(... AS INTEGER)` 本身就是截断。
 *
 * `IS NOT NULL` 同 {@link jsonArrayPredicate}：`jsonb_array_elements_text(NULL)`
 * 返回零行，`string_agg` 于是是 NULL 而不是空串。
 */
function longSetPredicate(
  table: TableLike,
  property: string,
  canonical: string,
  dialect: Dialect,
): Predicate {
  const column = table[property]
  const isNotNull = (column as unknown as { isNotNull(): Predicate }).isNotNull()
  const left = dialect === 'postgres'
    ? nativeStr`
      (SELECT coalesce(string_agg(v::text, ',' ORDER BY v), '') FROM (
         SELECT DISTINCT trunc((element)::numeric)::bigint AS v
         FROM jsonb_array_elements_text(${column}) AS element) AS d)`
    : dialect === 'sqlite'
      ? nativeStr`
      (SELECT coalesce(group_concat(v, ','), '') FROM (
         SELECT DISTINCT CAST(value AS INTEGER) AS v FROM json_each(${column})
         ORDER BY v) AS d)`
      : throwUnsupportedDialect(dialect, 'longset')
  return dsl.and(isNotNull, left.eq(canonical)) as Predicate
}

/**
 * 把一批判据渲染成**一个**谓词（AND 连接）；空数组回 `undefined`（不挂 WHERE）。
 *
 * 为什么回 `undefined` 而不是 `dsl.and()`：`where(undefined)` 被上游忽略，
 * 而 `and()` 在没有子句时的行为没有文档 —— 返回 `undefined` 让「没有条件」在
 * 类型上就是「没有谓词」，调用方不必赌一个空表达式的语义。
 *
 * `context` 透传给 {@link renderFilter}，只在 `jsonArray` / `longset` 上必需。
 */
export function renderFilters(
  table: TableLike,
  filters: readonly FieldFilter[],
  context?: RenderContext,
): RenderedPredicate | undefined {
  if (filters.length === 0) {
    return undefined
  }
  // `renderFilter` 的返回是上游的表达式节点；`dsl.and` 收 `Nullish<Predicate>`。
  // 这里逐个断言而不是把 `renderFilter` 的返回类型写成 `Predicate`：`eq` / `ilike`
  // 在上游分别是 `CmpPred` 与 `Predicate | undefined`，两者的公共超类是
  // `AbstractPred`，不是 `Predicate` 的别名（`Predicate = Expression<boolean>`）。
  const predicates = filters.map((filter) => renderFilter(table, filter, context) as Predicate)
  return dsl.and(...predicates)
}
