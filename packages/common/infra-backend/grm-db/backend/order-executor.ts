/**
 * 上游 `NULLS FIRST/LAST` 渲染缺陷的**归一化包装**（`executorCreator`）。
 *
 * ## 缺陷（上游，0.0.13 与 0.0.14 都有）
 *
 * `@ts-grm/sql` 在渲染 `ORDER BY` 时把方向与 NULL 位置**分开两次 add**：
 *
 * ```js
 * current.add(order.desc ? " desc" : " asc");
 * if (order.nullsType !== "UNSPECIFIED") current.add(`nulls ${order.nullsType.toLowerCase()}`);
 * //                                          ^ 少了前导空格
 * ```
 *
 * （`dist/index.mjs`：`visitAtomQuery` 的 `order by` 段与 `visitNativeExpr` 各一处，
 * 0.0.13 是 913 / 1113 行，0.0.14 是 999 / 1299 行；`dist/index.cjs` 同病。）
 *
 * 前一条 `add()` 的文本以 `desc` / `asc` 结尾，后一条以 `nulls` 开头，两者之间
 * 没有分隔符 —— 拼出来的子句是
 *
 * ```sql
 * order by t."remark" ascnulls last      -- 应为: asc nulls last
 * ```
 *
 * 两个方言都拒绝它，报错**完全指不到这里**：
 *
 * ```
 * PostgreSQL  error: syntax error at or near "descnulls"   (42601, scanner_yyerror)
 * SQLite      error: near "ascnulls": syntax error          (SQLITE_ERROR)
 * ```
 *
 * ## 为什么在 `executorCreator` 上修，而不是改我们自己的四个出口
 *
 * 四个出口里有两条（`read.ts` 的 `findMany` / `findRange`、`query.ts` 的
 * `createQuery`）把排序交给 ts-grm 自己拼 SQL —— 那两处我们**看不到** SQL，
 * 也就没法在调用点绕开。唯一能同时覆盖四个出口的位置是「语句出库的最后一道」：
 * `newSqlClient(..., { executorCreator })`。
 *
 * 选它而不是给 `node_modules` 打补丁：`bun install` / `--frozen-lockfile` 之后
 * `node_modules` 就是发布版，补丁会静默消失（本轮实测：有人手改过
 * `dist/index.mjs` 里那两处，测试一度全绿，而同一包的 `dist/index.cjs` 仍是原样
 * —— 症状是「本地绿、CI 红」）。也不选 `patchedDependencies`：那要把上游整包
 * 复制进仓库，而缺陷本身只有一处两字符。
 *
 * ## 判据写得比缺陷本身更窄
 *
 * 只认 `ascnulls` / `descnulls` **后面紧跟 ` first` / ` last`** 的形状：
 *
 * ```ts
 * /\b(asc|desc)nulls\s+(first|last)\b/gi
 * ```
 *
 * 多要求一个 ` first` / ` last` 是为了不误伤标识符。SQL 里合法的
 * `desc` 后接 `nulls`（中间没空格）只可能出自这条缺陷；但一个**列名叫**
 * `descnulls` 是合法的带引号标识符，少了这段尾巴就会被我们改坏。
 * 加上尾巴之后，要被误伤就得存在一张列名字面量 `"descnulls first"` —— 不值一提。
 *
 * 参数是另路绑定的（`Value` 走 `values` 映射，不进 SQL 文本），所以不存在
 * 「用户输入里带 `descnulls last` 被改写」这条路径。`sqlLogger.parameter` 默认
 * `'PLACEHOLDER'`（本仓也没改过它），所以也不存在 INLINE 把参数烧进 SQL 文本的情形。
 *
 * ## 什么时候可以删掉
 *
 * 上游在两条 `add()` 之间补上空格（或改成一次 `add`）之后，本文件与两个驱动里的
 * `executorCreator: repairNullsKeywordOf` 一行即可删除，调用方一行不改。
 * 判据：`backend/order.ts` 的那四个出口的用例仍在（它们钉的是**语义**，
 * 与谁修缺陷无关）。
 */

/**
 * 把 `ascnulls` / `descnulls` 补成 `asc nulls` / `desc nulls`。
 *
 * 导出是为了单测能直接喂字符串，而不必造一个 Executor。
 */
export function repairNullsKeyword(sql: string): string {
  return sql.replace(/\b(asc|desc)nulls\s+(first|last)\b/gi, (_match, direction: string, place: string) => (
    `${direction} nulls ${place}`
  ))
}

/** `Executor` 的**结构**形状（不从上游 import 具体类：本层只用到这三个方法）。 */
interface ExecutorLike {
  execute(sql: string): Promise<void>
  executeStatement(sql: string, args: readonly unknown[], purpose: unknown): Promise<unknown>
  executeStatements(sql: string, binds: readonly (readonly unknown[])[], purpose: unknown): Promise<unknown>
}

/**
 * `executorCreator` 的实现：包一层，三条入口全部过 {@link repairNullsKeyword}。
 *
 * 三条都要包，因为语句走哪一条取决于调用方：
 *
 * | 入口 | 谁在用 |
 * | --- | --- |
 * | `execute` | 建表 / 删表（`createSchema()` / `Schema`） |
 * | `executeStatement` | 单条查询（`findMany` / `fetchList` / `fetchCount`…） |
 * | `executeStatements` | 批量（关联装载、批量写） |
 *
 * 只包 `executeStatement` 会漏掉 `createSchema()` 生成的 DDL —— 那里的
 * `order by` 出现在索引/视图定义里，虽然本仓当前不用，但漏一条就够不成「一道闸」。
 */
export function repairNullsKeywordOf(raw: unknown): unknown {
  const target = raw as ExecutorLike
  const wrapper: ExecutorLike = {
    execute: (sql) => target.execute(repairNullsKeyword(sql)),
    executeStatement: (sql, args, purpose) => target.executeStatement(repairNullsKeyword(sql), args, purpose),
    executeStatements: (sql, binds, purpose) => target.executeStatements(repairNullsKeyword(sql), binds, purpose),
  }
  return wrapper
}
