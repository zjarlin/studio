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
    readonly kind: 'gte' | 'lte'
    readonly property: string
    readonly value: unknown
  }
  | {
    readonly kind: 'oneOf'
    readonly property: string
    readonly values: readonly unknown[]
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
    return `${column} ${filter.kind === 'gte' ? '>=' : '<='} ${slot(filter.value)}`
  })
  return { sql: clauses.join(' and '), params }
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
