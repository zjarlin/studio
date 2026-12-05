import { spi } from '@ts-grm/sql'
import type { SqlClient } from '@ts-grm/core'

/** 原生 SQL 执行后端；它是 ts-grm 内部事务执行器的最小结构。 */
export interface RawSqlExecutor {
  executeStatement(
    text: string,
    args: readonly spi.Value[],
    purpose: { readonly kind: 'QUERY' },
  ): Promise<ReadonlyArray<ReadonlyArray<unknown>>>
}

/** SqlClient 运行时实现中由 @ts-grm/sql 提供的内部执行面。 */
interface RawSqlClientImplementation extends SqlClient {
  readonly executor: RawSqlExecutor
}

/**
 * 给上游 SqlClient 增加原生 SQL 入口。
 *
 * 上游的 `execute` 是事务回调，不接收 SQL 文本。这里通过它建立事务，再使用
 * 同一个客户端的内部 executor 执行参数化语句。这样原生 SQL 与 ORM 查询共享
 * 同一个连接和事务，不需要让业务代码直接依赖 PostgreSQL 或 sql.js。
 */
export function installRawSql(client: SqlClient, rawExecutor?: RawSqlExecutor): SqlClient {
  const target = client as RawSqlClientImplementation & {
    rawSql?: RawSqlClient['rawSql']
  }
  if (target.rawSql !== undefined) return client

  Object.defineProperty(target, 'rawSql', {
    configurable: true,
    enumerable: false,
    value: async <T = readonly unknown[]>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<T[]> => {
      const args = params.map((value) => new spi.Value(value))
      if (rawExecutor !== undefined) {
        const rows = await rawExecutor.executeStatement(text, args, { kind: 'QUERY' })
        return rows as T[]
      }
      return await client.execute(async () => {
        const rows = await target.executor.executeStatement(text, args, { kind: 'QUERY' })
        return rows as T[]
      })
    },
  })
  return client
}

/** 原生 SQL 的类型扩展。默认行类型与 ts-grm 的 row-mode=array 保持一致。 */
export interface RawSqlClient {
  rawSql<T = readonly unknown[]>(text: string, params?: readonly unknown[]): Promise<T[]>
}

declare module '@ts-grm/core' {
  interface SqlClient extends RawSqlClient {}
}

