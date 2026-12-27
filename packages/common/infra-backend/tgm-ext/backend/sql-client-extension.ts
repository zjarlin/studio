import { spi } from '@ts-grm/sql'
import type { SqlClient } from '@ts-grm/core'
import type { PlaceholderStyle } from './contract.ts'
import { bindSqlPlaceholders } from './sql-placeholders.ts'

/**
 * `SqlClient.rawSql` 的运行时安装器。
 *
 * 为什么不能写成 `SqlClient.prototype.rawSql = ...`：
 *
 * - `@ts-grm/core` 导出的 `SqlClient` 是**接口**，`@ts-grm/sql` 也没有导出
 *   `newSqlClient()` 使用的运行时类。接口在编译后被擦除，`SqlClient.prototype`
 *   在运行期是 `undefined`；
 * - ts-grm 的客户端实例上确实有 `executor`，但它是一个 getter，必须处在上游
 *   打开的 transaction context 里。池上直接读 `client.executor` 会得到
 *   `Cannot get the default executor because there is no openning connection`。
 *
 * 因此这里按实例安装方法：池上调用先走 `client.execute()` 建立/加入事务，
 * 事务会话由驱动提供已经绑定在 `BEGIN` 之后的 `rawExecutor`，避免再开一层事务。
 */

/** 原生 SQL 执行后端；它是 ts-grm 内部事务执行器的最小结构。 */
export interface RawSqlExecutor {
  executeStatement(
    text: string,
    args: readonly spi.Value[],
    purpose: { readonly kind: 'QUERY' },
  ): Promise<ReadonlyArray<ReadonlyArray<unknown>>>
}

/** 一条原生语句执行完的回调；写语句是否需要落盘由驱动判断。 */
export interface RawSqlHooks {
  afterStatement?(text: string): Promise<void>
  /**
   * 把「执行 + afterStatement」一起放进驱动自己的串行区间。
   *
   * sql.js 只有一份内存库。若只在语句执行上排队、把写后落盘留在队列外，
   * 下一个事务可以在 `COMMIT` 与 `export()` 之间开始，导出会报
   * `Unable to export: SQLite is busy or locked`。落盘必须与语句在同一临界区。
   */
  exclusive?<T>(operation: () => Promise<T>): Promise<T>
}

/**
 * 上游 `Executor` 面（0.0.15 是 `executeQuery`，0.0.14 是 `executeStatement`）。
 * 本层只用查询这一条，两个版本的名字都写成可选：运行期用「有就调」的方式取，
 * 不为版本写死判断。
 */
interface UpstreamQueryExecutor {
  executeQuery?(
    text: string,
    args: readonly spi.Value[],
    purpose: { readonly kind: 'QUERY' },
  ): Promise<ReadonlyArray<ReadonlyArray<unknown>>>
  executeStatement?(
    text: string,
    args: readonly spi.Value[],
    purpose: { readonly kind: 'QUERY' },
  ): Promise<ReadonlyArray<ReadonlyArray<unknown>>>
}

/** SqlClient 运行时实现中由 `@ts-grm/sql` 提供的内部执行面。 */
interface RawSqlClientImplementation extends SqlClient {
  readonly executor: UpstreamQueryExecutor
  readonly rawSql?: RawSqlClient['rawSql']
}

/**
 * 给一个 ts-grm 客户端安装 `rawSql`。
 *
 * 上游 `execute()` 只接收事务回调，不接收 SQL 文本；这里在它建立的事务里
 * 使用同一个客户端的 `executor` 执行参数化语句，所以原生 SQL 与 ORM 查询
 * 共用连接和事务。
 *
 * `rawExecutor` 由驱动在事务会话上提供：那个会话已经由驱动 `BEGIN`，再走
 * `client.execute()` 会尝试嵌套开事务（sql.js 直接报
 * `transaction within a transaction`）。
 *
 * `hooks.afterStatement` 只在池上客户端安装，用于 sql.js 的写后落盘；事务里
 * 不能执行它，否则未提交状态会先写进文件，回滚后磁盘反而留下脏数据。
 */
export function installRawSql(
  client: SqlClient,
  rawExecutor?: RawSqlExecutor,
  hooks: RawSqlHooks = {},
  placeholder?: PlaceholderStyle,
): GrmSqlClient {
  const target = client as RawSqlClientImplementation
  if (target.rawSql !== undefined) return target as GrmSqlClient

  Object.defineProperty(target, 'rawSql', {
    configurable: true,
    enumerable: false,
    value: async <T = readonly unknown[]>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<T[]> => {
      // 裸 SQL 的占位符在这里归一，调用方不需要读 `connection.placeholder`。
      // 已经按当前方言写好的 `$n` / `?` 也原样通过，因此既有 SQL 不用改。
      const bound = placeholder === undefined
        ? { text, params }
        : bindSqlPlaceholders(text, params, placeholder)
      const args = bound.params.map((value) => new spi.Value(value))
      const execute = async (): Promise<T[]> => {
        const rows = rawExecutor === undefined
          ? await client.execute(async () => {
              const executor = target.executor
              const run = executor.executeQuery ?? executor.executeStatement
              if (run === undefined) {
                throw new Error(
                  'tgm-ext: 这个 @ts-grm/sql 版本的 Executor 既没有 executeQuery 也没有 executeStatement，'
                  + 'rawSql 无法执行；请确认 @ts-grm/sql 版本（0.0.14 或 0.0.15 都该有其中一条）。',
                )
              }
              return await run.call(executor, bound.text, args, { kind: 'QUERY' })
            })
          : await rawExecutor.executeStatement(bound.text, args, { kind: 'QUERY' })
        await hooks.afterStatement?.(bound.text)
        return rows as T[]
      }
      return hooks.exclusive === undefined
        ? await execute()
        : await hooks.exclusive(execute)
    },
  })
  return target as GrmSqlClient
}

/**
 * 原生 SQL 的类型扩展。
 *
 * 行形状与 ts-grm 的 row-mode=array 保持一致。上游执行器返回
 * `DataRow = ReadonlyArray<unknown>`，不是对象行；不要用
 * `Record<string, unknown>` 当默认值，否则调用方会按列名取值而拿到 `undefined`。
 */
export interface RawSqlClient {
  rawSql<T = readonly unknown[]>(text: string, params?: readonly unknown[]): Promise<T[]>
}

/**
 * 一次 `rawSql` 的行数与列名。
 *
 * 挂在行数组上而不是改返回类型：既有调用方把结果当数组比（`toEqual([[1]])`），
 * 多一个包装对象会让那些断言全部漂掉。列名给「按名字组装对象行」和 SQL 工作台
 * 的空结果表头用；`rowCount` 给不带 `RETURNING` 的写语句（数组长度那时是 0）。
 */
export interface RawSqlMeta {
  readonly rowCount: number
  readonly columns: readonly string[]
}

const rawSqlMeta = new WeakMap<object, RawSqlMeta>()

/** 驱动在交出数组行之前记下列名与受影响行数。同一数组引用才能取回。 */
export function recordRawSqlMeta(rows: object, meta: RawSqlMeta): void {
  rawSqlMeta.set(rows, meta)
}

/** 取不到记录时按「有几行算几行、没有列名」退回，不抛。 */
export function rawSqlMetaOf(rows: object): RawSqlMeta {
  return rawSqlMeta.get(rows) ?? { rowCount: Array.isArray(rows) ? rows.length : 0, columns: [] }
}

/**
 * 数组行 → 对象行。
 *
 * 只给还按列名取值的调用点用，**不是**第二条执行通道：语句必须已经走 `rawSql`。
 * 重名列与 `pg` 的对象行一样，后一个覆盖前一个。
 */
export function namedResultOf<R extends object = Record<string, unknown>>(
  rows: readonly (readonly unknown[])[],
): { rows: R[]; rowCount: number; columns: readonly string[] } {
  const meta = rawSqlMetaOf(rows)
  const objects: R[] = rows.map((row) => {
    const object: Record<string, unknown> = {}
    for (const [index, column] of meta.columns.entries()) {
      object[column] = row[index]
    }
    return object as R
  })
  return { rows: objects, rowCount: meta.rowCount, columns: meta.columns }
}

/** `tgm-ext` 对上游客户端的完整类型。 */
export type GrmSqlClient = SqlClient & RawSqlClient
