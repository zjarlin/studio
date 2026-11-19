import type { DbConnection } from '@zjarlin/platform-db/backend'

/**
 * 把宿主 SQL 使用的轻量 `?` 占位符转换为当前驱动要求的格式。
 * PostgreSQL / node-pg 使用 `$1..$n`；sql.js 继续使用 `?`。
 */
export function sqlForDialect(
  db: Pick<DbConnection, 'dialect'>,
  sql: string,
): string {
  if (db.dialect !== 'postgres') {
    return sql
  }
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}
