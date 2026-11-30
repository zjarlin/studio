import { placeholderOf, type DbDialect, type PlaceholderStyle } from './contract.ts'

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

/** 渲染一条条件需要的能力。与 `SelectDeps` 同形，但不需要 `run()`。 */
export interface TableFilterDeps {
  /** 属性名 → **已加引号**的列名。未知属性必须抛（拼错的症状是「SQL 里出现不存在的列」）。 */
  columnOf(property: string): string
  placeholder(): PlaceholderStyle
  dialect(): DbDialect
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
  const style = deps.placeholder()
  const params: unknown[] = []
  const slot = (value: unknown): string => {
    params.push(value)
    return placeholderOf(style, params.length)
  }
  const clauses = filters.map((filter): string => {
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
      const like = deps.dialect() === 'postgres' ? 'ilike' : 'like'
      return `${column} ${like} ${slot(`%${escapeLikeValue(filter.value)}%`)} escape '\\'`
    }
    const column = deps.columnOf(filter.property)
    if (filter.kind === 'equals') return `${column} = ${slot(filter.value)}`
    if (filter.kind === 'notEquals') return `${column} <> ${slot(filter.value)}`
    return `${column} ${filter.kind === 'gte' ? '>=' : '<='} ${slot(filter.value)}`
  })
  return { sql: clauses.join(' and '), params }
}

/** `cast(col as text)` 恒加，理由与 `contains` 那一支逐字相同（见那里）。 */
function castOf(deps: TableFilterDeps, property: string): string {
  return `cast(${deps.columnOf(property)} as text)`
}

/** `ILIKE` 只有 PostgreSQL 有；SQLite 的 `LIKE` 对 ASCII 本来就不区分大小写。 */
function likeOf(deps: TableFilterDeps): string {
  return deps.dialect() === 'postgres' ? 'ilike' : 'like'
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
  if (deps.dialect() === 'postgres') {
    return `${column} is not null and ${column}::jsonb = ${slot}::jsonb`
  }
  return `${column} is not null and ${jsonSignatureOf(column)} = ${jsonSignatureOf(slot)}`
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
  if (deps.dialect() === 'postgres') {
    return `${column} is not null and ${column}::jsonb = ${slot}::jsonb`
  }
  return `${column} is not null and json(${column}) = json(${slot})`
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
