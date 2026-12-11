/**
 * 排序的**方言归一**：`NULL` 到底排在哪一端。
 *
 * ## 为什么要单独一个文件
 *
 * 本仓有四个先生成 `ORDER BY` 的出口：
 *
 * | 出口 | 走什么 | 谁在用 |
 * | --- | --- | --- |
 * | `select.ts` | 手拼 SQL | 按描述符的边表读 |
 * | `page.ts` | 手拼 SQL | 运行期 CRUD / 契约 CRUD 的分页 |
 * | `read.ts` | ts-grm `find*` 的 `orders` | 有模型的静态读 |
 * | `query.ts` | ts-grm `ExpressionOrder` | `queries()` 的通用读 |
 *
 * 四条各写一遍「NULL 排哪」的话，**判据就有四份**，而它们是同一件事。这里只放
 * 一条：{@link nullsPlacementOf}。
 *
 * ## 判据是 PostgreSQL 的默认行为
 *
 * PostgreSQL 把 `NULL` 当作**最大**：
 *
 * | 方向 | PG（= JVM 基准） | SQLite 默认 |
 * | --- | --- | --- |
 * | `asc` | NULL 在最后 | NULL 在**最前** |
 * | `desc` | NULL 在最前 | NULL 在**最后** |
 *
 * SQLite 把 `NULL` 当作最小 —— 于是**同一份登记、同一份数据、同一个 `?orderBy=`
 * 请求**，服务端（PG）与单机包（SQLite，`scripts/package-mac-dmg.sh` 固定
 * `DB_DIALECT=sqlite`）给出不同的第一页内容。
 *
 * 这不是「理论差异」：运行期 CRUD 的 `orderBy` 是**调用方给的任意可读列**
 * （`database-runtime.ts` 的 `page()` 只校验「登记里有这一列、且 `read` 不为假」），
 * 而登记里的业务列绝大多数可空（`description` / `remark` / `handler_name` …）。
 * 单元用例（内存 sql.js）与真库探针（只跑 PG）各占一半，谁都没问过
 * 「换一个方言排出来一样吗」。
 *
 * 所以这里**显式**给出与 PG 相同的 NULL 位置：在 PG 上是**同义改写**（默认本来就是
 * 它），在 SQLite 上把默认掰回同一个语义。
 *
 * ## 为什么不是「让 PG 学 SQLite」
 *
 * 对拍基准是 JVM，JVM 跑在 PG 上；改 PG 一侧等于让全量对拍先红一次再重新定基线。
 * 而且「NULL 最大」是 SQL 标准里 PG / Oracle / DB2 的共同选择，SQLite 才是少数派。
 *
 * ## 方言支持
 *
 * `NULLS FIRST/LAST` 是 SQLite **3.30+**（2019）的语法。本仓钉的 `sql.js` 1.17
 * 内嵌 3.54（`bun -e "…sqlite_version()…"` 实测），单机包与单元用例同一份驱动。
 */

/** 一条排序的方向。与四个端口各自的 `direction` 字段同一份词表。 */
export type OrderDirection = 'asc' | 'desc'

/**
 * `NULL` 该排在哪一端：**照 PostgreSQL**。
 *
 * `desc` → NULL 在前；`asc` → NULL 在后。返回的是 ts-grm 的 `OrderNullsType`
 * 里那两个真值（`'UNSPECIFIED'` 是「不说」，这里恒不说）。
 */
export function nullsPlacementOf(direction: OrderDirection): 'FIRST' | 'LAST' {
  return direction === 'desc' ? 'FIRST' : 'LAST'
}

/**
 * 渲染一段 SQL 排序子句：`<列引用> asc nulls last`。
 *
 * `column` 是**已加好引号、且已带表名限定**的列引用（`"t"."create_time"` 那种）：
 * 引号策略与表名限定都由调用方的描述符决定，这里不碰 —— 它只回答「方向和 NULL 位置」。
 *
 * 方向词一律小写：与 `page.ts` / `select.ts` 既有的 SQL 拼法逐字一致（改大小写会让
 * 「同一条语句在两侧只差一个字母」这种排查变成一次 git blame）。
 */
export function renderOrderClause(column: string, direction: OrderDirection): string {
  const place = nullsPlacementOf(direction).toLowerCase()
  return `${column} ${direction === 'desc' ? 'desc' : 'asc'} nulls ${place}`
}
