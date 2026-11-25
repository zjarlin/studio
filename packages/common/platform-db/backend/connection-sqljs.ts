import type {
  DbConnectOptions,
  DbConnection,
  DbQueryResult,
  DbSession,
  SqlJsDatabase,
  SqlJsStatement,
} from './contract.ts'

/**
 * `sql.js` 方言的连接实现。
 *
 * ## 这个文件**只能**依赖 `contract.ts`
 *
 * 它是**运行时中立**的 sql.js 方言实现：契约测试（Node/Bun + 内存库）与单机 SQLite
 * 交付都直接 import 它，将来换宿主也不该跟着改。任何 `node:*` 静态 import 都会
 * 把「有没有文件系统」焊进模块求值期，调用点还可能被构建器降级成 `undefined` ——
 * 缺陷只在真正写盘时才炸，且堆栈指向这里。所以文件系统读写走注入端口
 * （`persistWriter` / `fileReader`），本文件一行 `node:` 都没有。
 *
 * ## 为什么不用 ORM
 *
 * 2026-12-05 起本包不再用 TypeORM（见 `contract.ts` 文件头）。代价是这五个原语
 * 要自己写，收益是浏览器图里不再出现一颗 ORM。原来的 TypeORM 路径还额外强制
 * 一条平台约束：传字节给它，它会 `new sqlite.Database(bytes)` **复制**一份新库
 * （`typeorm/driver/sqljs/SqljsDriver.js:214-224`），于是「迁移跑在一份库上、
 * 业务读写在另一份上」，症状是迁移建了 129 张表、第一条业务查询却是
 * `no such table`。直接持有句柄就没有这层复制可踩。
 */
export async function connectSqlJs(name: string, options: DbConnectOptions): Promise<DbConnection> {
  const { database, owned } = await databaseOf(options)

  // 外键约束必须显式打开：SQLite 的默认是**关闭**的，此时 `insert into child(pid)`
  // 指向不存在的父行不会报错，写失败的分类（`classifyDbWriteFailure` → `reference`
  // → HTTP 409）就永远走不到，而坏行静静进库。
  //
  // 实测（sql.js 1.17，`okm252`）：
  //
  // ```
  // PRAGMA foreign_keys 默认值      → 0
  // 默认状态下插一条孤儿行           → 无异常
  // PRAGMA foreign_keys = ON 之后    → { code: "SQLITE_CONSTRAINT_FOREIGNKEY",
  //                                     message: "FOREIGN KEY constraint failed" }
  // ```
  //
  // 迁移到本连接之前这件事由 TypeORM 的 `SqljsQueryRunner.afterMigration()` 做
  // （它跑完迁移就 `PRAGMA foreign_keys = ON`）。ORM 撤掉之后没人做了，所以在这里补。
  database.exec('PRAGMA foreign_keys = ON')

  // 落盘按提交顺序串行，但队列自身必须始终回到 fulfilled：某次磁盘写入失败后，
  // 后续每次 persist 都复用同一个 rejected Promise 的话，进程重启前再也不能恢复落盘。
  let persistTail: Promise<void> = Promise.resolve()
  const persistWriter = options.persistWriter
  const location = options.location
  const persist = persistWriter === undefined || location === undefined
    ? undefined
    : async (): Promise<void> => {
        const write = persistTail.then(() => persistWriter.write(location, database.export()))
        persistTail = write.catch(() => undefined)
        await write
      }

  const commitIfNeeded = async (text: string): Promise<void> => {
    if (persist === undefined) return
    // 只读语句不落盘：迁移期每条 `PRAGMA` / `SELECT` 都导出一次 4 MB 库，
    // 实测把 90 条迁移从 3 秒拖到 40 秒以上。
    if (isReadOnlyStatement(text)) return
    await persist()
  }

  return {
    driver: name,
    dialect: 'sqlite',
    query: async <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<R>> => {
      const result = runQuery<R>(database, text, params)
      await commitIfNeeded(text)
      return result
    },
    transaction: async <T>(fn: (session: DbSession) => Promise<T>): Promise<T> => {
      // `sql.js` 是单连接、同步执行，`begin` / `commit` 两条 `exec` 就够：
      // 不存在「另一个连接插进来」。语义上仍是真事务 —— `rollback` 回到 `begin`。
      database.exec('begin')
      try {
        const value = await fn({
          query: async <R extends object = Record<string, unknown>>(
            text: string,
            params: readonly unknown[] = [],
          ): Promise<DbQueryResult<R>> => runQuery<R>(database, text, params),
        })
        database.exec('commit')
        await commitIfNeeded('commit')
        return value
      } catch (error) {
        try {
          database.exec('rollback')
        } catch {
          // 回滚失败不覆盖原始错误：调用方要看到的是业务异常。
        }
        throw error
      }
    },
    sqlJsDatabase: () => database,
    ...(persist === undefined ? {} : { persist }),
    async close(): Promise<void> {
      await persist?.()
      // 只关**自己建的**句柄。调用方交进来的（`sqlJsDatabase`）归调用方：
      // 浏览器形态要 `export()` 存 IndexedDB，宿主也可能把它交给 `grm-db` 复用 ——
      // 在这里关掉会让另一个消费者突然拿到一张空库。
      if (owned) database.close?.()
    },
  }
}

/**
 * 建库：已建好的句柄 > 给定字节 > `location` 指向的文件 > 空库。
 *
 * `owned` 表示句柄是本函数建的（因此 `close()` 该关它）。调用方交进来的句柄
 * 不算 —— 见 `close()` 的说明。
 */
async function databaseOf(
  options: DbConnectOptions,
): Promise<{ database: SqlJsDatabase; owned: boolean }> {
  const shared = options.sqlJsDatabase
  if (shared !== undefined) {
    return { database: asSqlJsDatabase(shared), owned: false }
  }
  const module = options.sqlJs
  if (module === undefined) {
    throw new Error(
      'platform-db: sql.js 方言缺建库能力。连接参数请给 sqlJs（宿主的 initSqlJs() 结果）'
      + '或 sqlJsDatabase（已建好的 sql.js Database）。'
      + '本包不 import sql.js：wasm 的定位方式随宿主而异（Vite 的 ?url / CDN / 内联），'
      + '写死任何一种都会让另一个宿主拿到 404。',
    )
  }

  if (options.database instanceof Uint8Array) {
    return { database: new module.Database(options.database), owned: true }
  }
  const location = options.location
  if (location === undefined) {
    return { database: new module.Database(), owned: true }
  }
  const reader = options.fileReader
  if (reader === undefined) {
    throw new Error(
      'platform-db: sql.js 给了 location 却没有注入 fileReader：Node / Bun 形态请传'
      + ' SqliteFileReader（见 sqlite-file-writer.ts），浏览器形态不要传 location。',
    )
  }
  const bytes = await reader.read(location)
  // 文件不存在 = 首次启动，空库起。这里必须区分「没有文件」与「读失败」：
  // 后者（例如权限）当成空库会让下一次落盘把原有数据覆盖掉。
  return { database: new module.Database(bytes), owned: true }
}

function asSqlJsDatabase(value: unknown): SqlJsDatabase {
  const candidate = value as Partial<SqlJsDatabase>
  for (const member of ['exec', 'prepare', 'export'] as const) {
    if (typeof candidate[member] !== 'function') {
      throw new Error(`platform-db: sqlJsDatabase 不是 sql.js 的 Database（缺成员 ${member}）`)
    }
  }
  return value as SqlJsDatabase
}

/**
 * 一条语句 + 读回行。
 *
 * `sql.js` 的 `exec()` 不能带参数绑定，所以必须走 `prepare` / `bind` / `step`。
 */
function runQuery<R extends object>(
  database: SqlJsDatabase,
  text: string,
  params: readonly unknown[],
): DbQueryResult<R> {
  const statement = database.prepare(text)
  try {
    if (params.length > 0) {
      statement.bind(params.map(sqlValueOf))
    }
    const rows = rowsOf(statement) as R[]
    // 有行 ⇒ 是 SELECT / `RETURNING`，行数就是命中数；
    // 没行 ⇒ 纯写语句，只有 `getRowsModified()` 知道改了几行。
    // 两者都取不到时回 0，不瞎猜（`getRowsModified` 是可选成员）。
    const affected = rows.length > 0 ? rows.length : (database.getRowsModified?.() ?? 0)
    return { rows, affected }
  } finally {
    statement.free()
  }
}

function rowsOf(statement: SqlJsStatement): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  const asObject = statement.getAsObject
  if (typeof asObject === 'function') {
    while (statement.step()) {
      rows.push(asObject.call(statement))
    }
    return rows
  }
  // 兜底：没有 `getAsObject` 时按列名把手下标值拼成对象。`getColumnNames` 也不在
  // 最小面里，两者都缺就返回 `{}` 行 —— 所有键缺失是可诊断的，不会静默给错值。
  const columnNames = statement.getColumnNames
  const columns = typeof columnNames === 'function' ? columnNames.call(statement) : []
  while (statement.step()) {
    const values = statement.get()
    const row: Record<string, unknown> = {}
    for (const [index, column] of columns.entries()) {
      row[column] = values[index]
    }
    rows.push(row)
  }
  return rows
}

/**
 * 绑定值归一。
 *
 * `sql.js` 只接受 number / string / Uint8Array / null。`Date` 直接绑会抛
 * `Wrong API use : tried to bind a value of an unknown type`，布尔同样会抛
 * （按 SQLite 的老规矩转 0 / 1）。
 */
function sqlValueOf(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString().replace('T', ' ').slice(0, 19)
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0
  }
  if (value === undefined) {
    return null
  }
  return value
}

function isReadOnlyStatement(sql: string): boolean {
  const normalized = sql.trimStart().toLowerCase()
  return normalized.startsWith('select')
    || normalized.startsWith('pragma')
    || normalized.startsWith('explain')
}
