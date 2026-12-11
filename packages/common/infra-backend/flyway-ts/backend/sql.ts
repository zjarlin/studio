/**
 * 把宿主 SQL 使用的轻量 `?` 占位符转换为当前驱动要求的格式。
 * PostgreSQL / node-pg 使用 `$1..$n`；sql.js 继续使用 `?`。
 *
 * 参数只要「有 dialect 这一位」：迁移引擎不该为了换占位符把整个连接契约拖进来，
 * 驱动表也不在本包（只有 `@zjarlin/tgm-ext` 的 `Db` 一份）。
 */
export function sqlForDialect(
  db: { readonly dialect: string },
  sql: string,
): string {
  if (db.dialect !== 'postgres') {
    return sql
  }
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}
