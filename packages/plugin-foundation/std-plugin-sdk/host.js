export async function openDatabase(url, runtime) {
  const { postgresDriver, bunSqliteDriver } = runtime
  const sqlite = url.startsWith('sqlite:') && url.length > 7
  if (!sqlite && !/^postgres(ql)?:\/\//.test(url)) throw Error('请配置 sqlite:<路径> 或 PostgreSQL URL')
  const options = sqlite ? { location: url.slice(7) } : { url }
  const db = sqlite ? bunSqliteDriver.connect(options) : postgresDriver.connect(options)
  const adapter = session => ({
    async query(sql, values = []) {
      const result = await session.query(sql, values)
      return result.rows
    },
  })
  const connection = {
    ...adapter(db),
    dialect: db.dialect,
    transaction: fn => db.transaction(session => fn(adapter(session))),
    close: () => db.close(),
  }
  try {
    await db.query('SELECT 1')
    return connection
  } catch (error) {
    await connection.close()
    throw error
  }
}

/** 直接打开只读 SQLite 资源库；只依赖标准 SQL，读取时按需懒加载。 */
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
