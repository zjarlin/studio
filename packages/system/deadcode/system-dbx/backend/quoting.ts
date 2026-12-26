/**
 * 方言相关的**字符串拼法**：事务开头的语句、超时、探边界的读数。
 *
 * ## 为什么单独一个文件
 *
 * `./statement.ts` 是纯词法（与方言无关），`./execute.ts` 是执行与事务边界（与方言
 * 有关但不管拼法）。方言的**每一处字符串差异**都在这里，于是「加一个方言要改哪些行」
 * 有唯一答案。把 `if (dialect === 'postgres')` 散进执行器，第一次漏一处就是
 * 「同一个工作台在 SQLite 上能查、在 PG 上语法错」。
 *
 * 「有哪些表 / 一张表有哪些列」**不在这里**：那是 `./catalog.ts` 的事。放在这里会让
 * 两条内省 SQL 与「事务怎么开」共用一个文件，而它们的修改理由完全不同
 * （前者跟着方言的系统表变，后者跟着事务语义变）。
 *
 * ## 只读靠回滚，不靠 `pragma query_only`
 *
 * 见 {@link transactionPlanOf} 的注释 —— 那是一条踩过的坑，写在这里以免有人「优化」回去。
 */
import type { Dialect } from '@zjarlin/tgm-ext/contract'

/**
 * 临时子查询的别名。
 *
 * 必须**不可能与用户列名冲突**：`select * from (…) zj_wb_rows` 的外层不选列，
 * 所以只有「用户语句里把 `zj_wb_rows` 当表名用」这一种撞法，而别名对子查询内部不可见。
 */
export const ROW_ALIAS = 'zj_wb_rows'

/**
 * 一个事务的执行计划：**开头的语句** + 结束时提交还是回滚。
 *
 * ## 只读为什么是「回滚」而不是 `pragma query_only`
 *
 * 直觉方案是「进事务 → `pragma query_only = 1` → 跑 → 回滚」。实测**它会漏**：
 *
 * ```
 * begin; pragma query_only = 1; commit;   →  pragma query_only 仍是 1
 * begin; pragma query_only = 1; rollback;  →  pragma query_only 仍是 1
 * ```
 *
 * 这个 pragma **不是事务性的**，会话级粘住。而本工作台与整个应用共用同一份 `GRM_DB`
 * 连接（sql.js 是单句柄内存库），一旦粘住，登录、登记、任何写都会报
 * `attempt to write a readonly database`，直到重启进程才好。整段已删除。
 *
 * 现在用的是**无条件回滚**：`begin` → 跑 → `rollback`。SQLite 的 DDL 与 DML 都在事务里
 * 可回滚（实测 `create table` / `drop table` / `alter table` 全部回滚干净），所以
 * 「跑完就回滚」比 pragma 更硬：它不是「禁止写」，而是「写了也不算」。
 *
 * ## PostgreSQL 上的额外一层
 *
 * `SET TRANSACTION READ ONLY` 实测能挡（`create table` → `25006`、`create temp table`
 * → `25006`），但它**必须**在事务的第一条语句位置上（`select 1` 之后再 `SET TRANSACTION`
 * 会报错），所以语句顺序不能换。它只是额外一层：主保证仍是回滚。
 */
export interface TransactionPlan {
  /** 开事务的语句，按顺序发。 */
  readonly begin: readonly string[]
  /** 正常结束时是否提交。`false` = 抛哨兵让驱动回滚（见 `./execute.ts`）。 */
  readonly commit: boolean
}

/**
 * 逐方言的事务计划。
 *
 * `write` 为真时不装只读那一层 —— 装了之后 `insert` 会报
 * `25006 cannot execute INSERT in a read-only transaction`，那看起来像「权限不够」，
 * 实际是我们自己装的闸。能不能写由**权限点**在进事务之前决定。
 */
export function transactionPlanOf(
  dialect: Dialect,
  options: { readonly write: boolean; readonly timeoutMillis: number },
): TransactionPlan {
  const timeout = Math.max(1, Math.trunc(options.timeoutMillis))
  // **不要自己发 `begin`**：两个驱动的 `transaction()` 已经在里面开事务了
  // （`driver/sqljs.ts` 的 `database.exec('begin')`、`driver/postgres.ts` 的
  // `session.query('BEGIN')`）。再发一条在 SQLite 上是
  // `cannot start a transaction within a transaction`（实测），在 PG 上是
  // 一条 warning 并把事务状态搞乱。这里只放**事务内**的语句。
  switch (dialect) {
    case 'sqlite':
      // SQLite 设超时要换连接配置，不在语句里；事务语义由驱动自己保证。
      return { begin: [], commit: options.write }
    case 'postgres':
      if (options.write) {
        // 写路径也装超时：一条 `update` 锁住大表同样该被取消。
        return { begin: [setLocalStatementTimeout(timeout)], commit: true }
      }
      return {
        begin: ['set transaction read only', setLocalStatementTimeout(timeout)],
        commit: false,
      }
    default:
      // 不回落任一分支：mysql / oracle 的事务与只读语义都没有在这里实现过，
      // 猜一个会把「只读工作台」变成能写真库的入口。
      throw new Error(`SQL 工作台：方言 ${JSON.stringify(dialect)} 没有事务计划`)
  }
}

/**
 * `SET LOCAL statement_timeout = '…'`。
 *
 * 用 `SET LOCAL` 而不是改池参数：池参数是**连接级**的（`driver/postgres.ts` 的
 * `statement_timeout: 10_000`），改它会波及同一个池上的所有业务查询。`SET LOCAL`
 * 只到事务结束。
 *
 * 毫秒数由调用方给而不是常量：这个工作台的超时是它自己的策略，与业务查询的超时
 * 不是同一个决定。
 */
function setLocalStatementTimeout(timeoutMillis: number): string {
  return `set local statement_timeout = '${Math.max(1, Math.trunc(timeoutMillis))}ms'`
}

/**
 * 探边界的读数：要 `limit` 行就得读 `limit + 1` 行。
 *
 * 只读 `limit` 行的话，「正好有 limit 行」与「还有更多」不可区分，于是要么永远标
 * 「已截断」要么永远不标 —— 两种都会误导。
 */
export function probeLimitOf(limit: number): number {
  return Math.max(1, Math.trunc(limit)) + 1
}
