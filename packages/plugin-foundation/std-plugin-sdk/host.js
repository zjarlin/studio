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
