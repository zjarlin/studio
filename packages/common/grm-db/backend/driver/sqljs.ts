import { newSqlClient, SqliteDriver } from '@ts-grm/sql'
import type { DbConnectOptions, DbConnection, DbDriver, DbOpenContext } from '../contract.ts'
import { databaseStrategyOf } from '../naming.ts'

/**
 * `sql.js` 的最小面：本包**不 import `sql.js`**。
 *
 * 两个理由，都不是风格问题：
 *
 * 1. `sql.js` 的 wasm 定位方式随宿主而异（Vite 用 `?url`、CDN、内联 base64）。
 *    包一旦自己 `import`，就把「wasm 从哪来」写死成某一种，另一个宿主拿到 404。
 *    `backend-ts/src/browser-runtime.ts` 已经因为同一件事把工厂做成参数。
 * 2. 类型面只需要 4 个成员；拉 `@types/sql.js` 进依赖等于让所有消费方跟着升版本。
 */
export interface SqlJsDatabase {
  exec(sql: string): unknown
  prepare(sql: string): SqlJsStatement
  export(): Uint8Array
  close(): void
  /**
   * 上一条语句改动的行数。
   *
   * **不能省**：`prepare/step` 对 `insert` / `update` / `delete` 不产出任何行，
   * 拿 `rows.length` 当 `rowCount` 会恒得 0 —— 实测症状是「PG 上 `rowCount: 1`、
   * sql.js 上 `rowCount: 0`」，而业务侧用它判断「命中没有」，于是同一个
   * 写端点只在浏览器形态看起来「什么都没改」。
   */
  getRowsModified?(): number
}

export interface SqlJsStatement {
  bind(params: readonly unknown[]): boolean
  step(): boolean
  get(): unknown[]
  free(): boolean
}

/**
 * better-sqlite3 兼容壳。
 *
 * `@ts-grm/sql` 的 `SqliteDriver` 只认 better-sqlite3 的
 * `prepare().raw().all()` 与 `exec()` 两个成员（见其 `SqliteExecutor` 的实现），
 * 而那套 API 在浏览器里装不了（`better-sqlite3` 是原生模块，`node-gyp` 编译）。
 *
 * 这个壳把同样四个调用映射到 `sql.js`。已在真实 `sql.js` 上实测：
 * `createQuery(...).fetchList()` 返回 `[{id:1,name:'a'},{id:2,name:'b'}]`。
 *
 * **`raw()` 不能省**：ts-grm 读行是按下标取值（`DataRow = ReadonlyArray<any>`），
 * 少了它拿到的是对象，列序会被静默打乱。
 */
class BetterSqliteCompatStatement {
  constructor(
    private readonly database: SqlJsDatabase,
    private readonly sql: string,
  ) {}

  /** 让 `all()` 返回数组行而不是对象行，与 better-sqlite3 的 `.raw()` 对齐。 */
  raw(): this {
    return this
  }

  all(params: readonly unknown[] = []): unknown[][] {
    const statement = this.database.prepare(this.sql)
    try {
      if (params.length > 0) {
        statement.bind(params.map(sqlValueOf))
      }
      const rows: unknown[][] = []
      while (statement.step()) {
        rows.push(statement.get())
      }
      return rows
    } finally {
      statement.free()
    }
  }
}

/**
 * 绑定值归一。
 *
 * `sql.js` 只接受 number / string / Uint8Array / null。`Date` 直接绑会抛
 * `Wrong API use : tried to bind a value of an unknown type`。ts-grm 的
 * `SqliteExecutor` 自己也做同一件事（`toISOString().replace('T',' ').slice(0,19)`），
 * 但那是它那条路径；事务里我们自己的 `query()` 走的是这里。
 *
 * 布尔按 SQLite 的老规矩转 0 / 1：`sql.js` 对 `true` 同样会抛。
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

/**
 * sql.js 方言。
 *
 * 与 PostgreSQL 驱动的**唯一差别**是连接资源怎么来：这里没有池，只有一份内存库，
 * 所以事务用 `BEGIN` / `COMMIT` 两条 `exec` 就够（`sql.js` 是单连接、同步执行，
 * 不存在「另一个连接插进来」）。语义上仍是真事务：`ROLLBACK` 会回滚到 `BEGIN`。
 *
 * ## 为什么不走 `SqlClient.execute()`
 *
 * `@ts-grm/sql` 的事务管理器用 `AsyncLocalStorage` 藏会话，业务拿不到原始会话；
 * 而写入（`write.ts`）需要 `RETURNING` / `changes()` 这种 ORM 没暴露的东西。
 * 所以事务由驱动开、客户端从会话派生：语义一致，句柄可见。
 */
export const sqljsDriver: DbDriver = {
  name: 'sqljs',
  connect(options: DbConnectOptions): DbConnection {
    const database = requireDatabase()
    const driver = new SqliteDriver(compatDatabaseOf(database) as never)
    const strategy = databaseStrategyOf(driver, options.naming)

    return {
      placeholder: 'positional',
      strategy,

      sql: (ctx: DbOpenContext) =>
        newSqlClient(driver, {
          entityManager: ctx.entityManager,
          filterManager: ctx.filterManager,
          strategy: strategy.namingStrategy,
        }),

      async query(text, params) {
        return await runQuery(database, text, params)
      },

      async transaction(fn, ctx) {
        database.exec('begin')
        try {
          const sql = newSqlClient(driver, {
            entityManager: ctx.entityManager,
            filterManager: ctx.filterManager,
            strategy: strategy.namingStrategy,
          })
          const value = await fn({
            sql,
            async query(text, params) {
              return await runQuery(database, text, params)
            },
          })
          database.exec('commit')
          return value
        } catch (error) {
          try {
            database.exec('rollback')
          } catch {
            // 回滚失败不覆盖原始错误。
          }
          throw error
        }
      },

      async close() {
        // 内存库由调用方持有（浏览器形态要把字节导出存进 IndexedDB），这里不 close。
      },
    }
  },
}

/**
 * 连接期把 sql.js 的 `Database` 挂到模块作用域。
 *
 * 为什么用模块级变量而不是参数：{@link DbDriver} 的 `connect()` 签名是同步的，
 * 而 `initSqlJs()` 是异步的。宿主必须先 `await` 建库，再把库交给 `connect()`。
 * 传参形态会迫使 `DbDriver.connect` 变异步，而 postgres 那边没有理由跟着变。
 */
let activeDatabase: SqlJsDatabase | undefined

/** 宿主在 `connect()` 之前调用：告诉驱动用哪一份内存库。 */
export function useSqlJsDatabase(database: SqlJsDatabase): void {
  activeDatabase = database
}

function requireDatabase(): SqlJsDatabase {
  if (activeDatabase === undefined) {
    throw new Error('grm-db: sql.js 方言未就绪，宿主必须先 useSqlJsDatabase(db) 再 connect()')
  }
  return activeDatabase
}

/**
 * 兼容壳按「库」缓存一份，避免每次建客户端都新建一个对象。
 *
 * 不用 `WeakMap`：`sql.js` 的 `Database` 是普通对象，WeakMap 一样能工作，
 * 但这里只需要一个当前库 —— 浏览器形态一个页面一份内存库。
 */
let compatFor: { readonly database: SqlJsDatabase; readonly compat: unknown } | undefined

function compatDatabaseOf(database: SqlJsDatabase): unknown {
  if (compatFor?.database === database) {
    return compatFor.compat
  }
  const compat = {
    prepare: (sql: string) => new BetterSqliteCompatStatement(database, sql),
    exec: (sql: string) => {
      database.exec(sql)
    },
  }
  compatFor = { database, compat }
  return compat
}

/**
 * 直接执行一条语句并读回行。
 *
 * `sql.js` 的 `exec()` 不能带参数绑定，所以必须走 `prepare` / `bind` / `step`。
 * 返回形状与 PostgreSQL 驱动对齐（`{ rows, rowCount }`），业务侧不必分方言。
 */
async function runQuery(
  database: SqlJsDatabase,
  text: string,
  params: readonly unknown[] | undefined,
): Promise<{ rows: never[]; rowCount: number }> {
  const statement = database.prepare(text)
  try {
    if (params !== undefined && params.length > 0) {
      statement.bind(params.map(sqlValueOf))
    }
    const rows: Record<string, unknown>[] = []
    // `getAsObject` 不在最小面里；用 `get()` + 列名反推会把列序弄错。
    // 需要对象行的调用点统一走 `select ... as "name"` 且按数组读，
    // 但业务侧要的是对象 —— 所以这里用 `sql.js` 的非标准成员 `getColumnNames`。
    const columns = columnNamesOf(statement)
    while (statement.step()) {
      const values = statement.get()
      const row: Record<string, unknown> = {}
      for (const [index, column] of columns.entries()) {
        row[column] = values[index]
      }
      rows.push(row)
    }
    // 有行 ⇒ 是 SELECT / `RETURNING`，`rowCount` 就是行数；
    // 没行 ⇒ 是纯写语句，只有 `getRowsModified()` 知道命中几行。
    // 两者都取不到时回 0（`sql.js` 的 `getRowsModified` 是可选成员，
    // 但实测 1.16 有这个成员；缺失时报 0 而不是瞎猜行数）。
    const modified = database.getRowsModified?.()
    const rowCount = rows.length > 0 ? rows.length : (modified ?? 0)
    return { rows: rows as never[], rowCount }
  } finally {
    statement.free()
  }
}

/**
 * 列名。
 *
 * `sql.js` 的 `Statement` 有 `getColumnNames()`，但它不在
 * {@link SqlJsStatement} 的最小面里 —— 那个面是按「ts-grm 需要的四个成员」定的。
 * 这里做一次能力探测：没有就返回空数组，让调用方拿到 `{}` 行（可诊断：所有键都缺失，
 * 不会静默给出错误的值）。
 */
function columnNamesOf(statement: SqlJsStatement): string[] {
  const maybe = statement as unknown as { getColumnNames?: () => string[] }
  return typeof maybe.getColumnNames === 'function' ? maybe.getColumnNames() : []
}

export { sqlValueOf }
