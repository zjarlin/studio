/**
 * `FieldFilter` 表达不了的两条比较：`<` 与 `>`。
 *
 * ## 为什么需要这一层
 *
 * 判据层（`tgm-ext/backend/filter.ts` 的 {@link FieldFilter}）只有 `gte` / `lte`
 * 两条区间判据 —— 它们各自都是**闭**的。而本域的两条读都是**半开**区间：
 *
 * | 调用点 | 判据 | 写成闭区间会怎样 |
 * | --- | --- | --- |
 * | `/history`、`/history-page` | `sampled_at >= from AND sampled_at < to` | 相邻两个 24 小时窗口会在边界那一条上各出现一次（前端「加载更多」看到重复行） |
 * | `/events` 的游标 | `id > cursor` | 游标那条被反复返回；`after=<最后一条>` 的轮询永远推不动 |
 *
 * 用 `lte(to - 1)` 顶替 `< to` 只在「列是整数毫秒」时成立。`sampled_at` 在
 * PostgreSQL 上是 `timestamptz`，减一毫秒不是「前一条」，而是「同一个边界后退
 * 1ms」—— 那一格仍属于本窗口，翻页依旧重复。所以必须真的发出 `<`。
 *
 * ## 为什么走 `where` 构造器
 *
 * 与 `graph-visibility.ts` 同一条理由：`<` / `>` 不在判据集合里，而给判据层加
 * 两种 `kind` 等于给**全体**调用点扩一套操作符；这里只有两个读点需要它。
 * 列仍然按**属性名**取（`table[property]`），调用点不写字面量列名。
 */
import type { QueryPredicateBuilder } from '@zjarlin/tgm-ext/backend'

/**
 * 比较用得上的两种方法。
 *
 * 结构化收窄、不 import `@ts-grm/core` 的表达式类型：功能包一旦直接依赖上游 DSL
 * 的类型，「怎么拼谓词」就漏到了业务层（与 `system-message` 的 `MessageTableLike` 同）。
 */
interface ComparableColumn {
  lt(value: unknown): unknown
  gt(value: unknown): unknown
}

/** `属性 < value`。 */
export function lessThan(property: string, value: unknown): QueryPredicateBuilder {
  return (table) => (columnOf(table, property).lt(value) as never)
}

/** `属性 > value`。 */
export function greaterThan(property: string, value: unknown): QueryPredicateBuilder {
  return (table) => (columnOf(table, property).gt(value) as never)
}

/**
 * 取列；取不到就点名。
 *
 * 与 `filter.ts` 的 `columnOfProperty()` 同一处置：属性名拼错的症状是 SQL 里出现
 * 不存在的列（报错）或者 sql.js 上静默 0 行，而两种都不会指向调用点。
 */
function columnOf(table: Record<string, unknown>, property: string): ComparableColumn {
  const column = table[property] as ComparableColumn | undefined
  if (column === undefined) {
    throw new Error(
      `iot-assembly: 模型没有属性 "${property}"，无法构造比较谓词。`
      + '属性名写的是模型属性（驼峰），不是列名。',
    )
  }
  return column
}
