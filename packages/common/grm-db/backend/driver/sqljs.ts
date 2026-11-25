import { newSqlClient, SqliteDriver } from '@ts-grm/sql'
import type { DbConnectOptions, DbConnection, DbDriver, DbOpenContext } from '../contract.ts'
import { databaseStrategyOf } from '../naming.ts'
import { escapeLikePredicates } from '../like.ts'

/**
 * `sql.js` 的最小面：本包**不 import `sql.js`**。
 *
 * 两个理由，都不是风格问题：
 *
 * 1. `sql.js` 的 wasm 定位方式随宿主而异（Vite 用 `?url`、CDN、内联 base64）。
 *    包一旦自己 `import`，就把「wasm 从哪来」写死成某一种，另一个宿主拿到 404。
 *    `backend-ts/src/database/runtime.ts` 已经因为同一件事把工厂做成参数。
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
    const database = databaseOf(options)
    const driver = new SqliteDriver(compatDatabaseOf(database) as never)
    // `like` / `ilike` 的转义符统一：sql.js（SQLite）默认**不认**反斜杠，
    // 而 PostgreSQL 默认就认。不补这一句的话同一个 `?code=\%` 在两种方言上给出
    // 不同结果（实测见 `like.ts` 文件头）。补在他家的 renderer 上而不是调用点：
    // 每个 `$icontains` 都要自动获益。
    escapeLikePredicates(driver.nodeRender)
    const strategy = databaseStrategyOf(driver, options.naming)

    return {
      placeholder: 'positional',
      dialect: 'sqlite',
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
 * 内存库从**连接参数**来，不是模块级全局。
 *
 * ## 为什么不能是模块级变量（这是本轮实测出的缺陷，不是风格取舍）
 *
 * 之前这里有一个 `useSqlJsDatabase(db)` + 模块级 `activeDatabase`：宿主先 `await`
 * 建库、再调它、最后 `connect()`。它只在一个进程只有一个应用时成立。而本仓的常态是
 * **同一进程里多个应用**：契约测试每条用例起一个应用（各自一份内存库）、
 * `createApp()` 会被重复调用、浏览器形态重建应用也走同一路径。
 *
 * 全局变量的后果是「后建的应用把先建的库顶掉」：所有 `DbConnection` 都指向最后
 * 设置的那一份内存库。症状是「甲用例的写入出现在乙用例的表里」，而两边的断言各自
 * 都「有时对」，比直接报错难查得多。`DbConnectOptions.sqlJsDatabase` 把库绑到**连接**
 * 上，多个应用互不相干。
 *
 * 为什么不用「`connect()` 传第二个参数」：{@link DbDriver} 的签名只有一位，
 * 加参数要改两份实现与所有自定义驱动；而库句柄与「用哪个方言、连哪个库」同属
 * 一次连接的配置，本来就是 `DbConnectOptions` 里该有的东西。
 */
function databaseOf(options: DbConnectOptions): SqlJsDatabase {
  const given = options.sqlJsDatabase
  if (given === undefined) {
    throw new Error(
      'grm-db: sql.js 方言缺内存库句柄。连接参数请给 sqlJsDatabase（已建好的 sql.js Database）。'
      + '驱动不自己造空库：那会让「迁移跑的库」与「业务读写的库」变成两份，'
      + '症状是业务表 no such table。',
    )
  }
  // 只校验本驱动真正会调的四个成员。不做 `instanceof Database`：`sql.js` 的
  // `Database` 构造器在宿主侧由 wasm 决定（Vite 的 `?url`、CDN、内联各一份），
  // 用构造器判身份会把「同一个库的另一份包装」误判成非法。
  const candidate = given as Partial<SqlJsDatabase>
  for (const member of ['exec', 'prepare', 'export'] as const) {
    if (typeof candidate[member] !== 'function') {
      throw new Error(
        `grm-db: sqlJsDatabase 不是 sql.js 的 Database（缺成员 ${member}）`,
      )
    }
  }
  return given as SqlJsDatabase
}

/**
 * 兼容壳按「库」缓存一份，避免每次建客户端都新建一个对象。
 *
 * 用 `WeakMap` 而不是「记住最后一对」：同一个进程里可能同时有多份内存库
 * （见 {@link databaseOf}），只记最后一对会让甲应用的连接拿到乙应用的兼容壳 ——
 * 而那两层壳指向的是不同的库，读写会静默落到错的那份上。
 */
const compatCache = new WeakMap<object, unknown>()

function compatDatabaseOf(database: SqlJsDatabase): unknown {
  const cached = compatCache.get(database as unknown as object)
  if (cached !== undefined) {
    return cached
  }
  const compat = {
    prepare: (sql: string) => new BetterSqliteCompatStatement(database, sql),
    exec: (sql: string) => {
      database.exec(sql)
    },
  }
  compatCache.set(database as unknown as object, compat)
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
