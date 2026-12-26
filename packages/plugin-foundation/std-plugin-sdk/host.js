export async function openDatabase(url, runtime) {
  const { postgresDriver, bunSqliteDriver, bindSqlPlaceholders } = runtime
  const sqlite = url.startsWith('sqlite:') && url.length > 7
  if (!sqlite && !/^postgres(ql)?:\/\//.test(url)) throw Error('请配置 sqlite:<路径> 或 PostgreSQL URL')
  const connection = sqlite ? bunSqliteDriver.connect({ location: url.slice(7) }) : postgresDriver.connect({ url })
  const adapter = session => ({
    async query(sql, values = []) {
      const { text, params } = bindSqlPlaceholders(sql, values, connection.placeholder)
      return (await session.query(text, params)).rows
    },
  })
  try {
    await connection.ping()
    return {
      ...adapter(connection), dialect: sqlite ? 'sqlite' : 'postgres',
      transaction: fn => connection.transaction(session => fn(adapter(session))),
      close: () => connection.close(),
    }
  } catch (error) {
    await connection.close()
    throw error
  }
}

/** 没有 tgm-ext 运行包时直接打开 SQLite 资源库；只依赖标准 SQL，读取时按需懒加载。 */
export async function openSqlite(path) {
  const { Database } = await import('bun:sqlite')
  const sqlite = new Database(path, { readonly: true })
  const query = async (sql, values = []) => sqlite.query(sql).all(...values)
  return {
    dialect: 'sqlite', query,
    transaction: fn => sqlite.transaction(() => fn({ query }))(),
    close: async () => { sqlite.close() },
  }
}
