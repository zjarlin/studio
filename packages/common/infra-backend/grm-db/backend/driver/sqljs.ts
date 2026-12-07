import { newSqlClient, SqliteDriver } from '@ts-grm/sql'
import type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbOpenContext,
  DbQueryResult,
  LockHold,
  SqliteFileReader,
  SqliteFileWriter,
  SqlJsDatabase,
  SqlJsModule,
  SqlJsStatement,
} from '../contract.ts'
import { databaseStrategyOf, type NamingOverrides } from '../naming.ts'
import { escapeLikePredicates } from '../like.ts'
import { repairNullsKeywordOf } from '../order-executor.ts'
import { installRawSql, type RawSqlExecutor, type RawSqlHooks } from '../sql-client-extension.ts'
import { createSerializedSqliteDriver, runSqlJsExclusive } from './sqljs-serial.ts'

/**
 * sql.js 驱动需要的三个类型从**本入口**再导出。
 *
 * 它们原来声明在这个文件里（那时驱动自带一份最小面接口）。搬进 `contract.ts` 之后
 * 消费方仍从 `@zjarlin/grm-db/sqljs` 取 —— 例如宿主的真库夹具要拿
 * `SqlJsDatabase` 把 `initSqlJs()` 的 `Database` 塞进连接参数。少了这几行，
 * 「按子路径取类型」的调用点会得到 TS2459（declares locally, but is not exported），
 * 而错误落点在宿主，看着像宿主写错了 import。
 */
export type { SqlJsDatabase, SqlJsModule, SqlJsStatement } from '../contract.ts'

/**
 * 建库：已建好的句柄 > 给定字节 > 建库工厂（空库）。
 *
 * 三类输入都从**连接参数**来，不是模块级全局。之前这里有一个
 * `useSqlJsDatabase(db)` + 模块级 `activeDatabase`，只在一个进程只有一个应用时成立；
 * 本仓的常态是同一进程多个应用（契约测试每条用例一份内存库），全局变量的症状是
 * 「甲用例的写入出现在乙用例的表里」，两边的断言各自都「有时对」。
 *
 * `owned` 表示句柄是本函数建的（`close()` 该释放它）。调用方交进来的句柄不算 ——
 * 浏览器形态要 `export()` 存 IndexedDB，宿主也可能把它同时交给别的消费者，
 * 在这里关掉会让另一个消费者突然拿到一张空库。
 *
 * 文件系统**不在这里**：本驱动是同步的（`Db.connection()` 不能变 async），
 * 读文件由宿主的 `readSqliteDatabaseBytes()` 先做，字节经 `databaseBytes` 传进来。
 */
function databaseOf(options: DbConnectOptions): { database: SqlJsDatabase; owned: boolean } {
  // `location` 必须与两个文件端口成对：只有位置而没有读写端口，等于「写进去了、
  // 重启就没了」——那是最难发现的一类数据丢失，所以在装配期就拒。
  if (options.location !== undefined && (options.persistWriter === undefined || options.fileReader === undefined)) {
    throw new Error(
      'grm-db: sql.js 给了 location 却没有注入 persistWriter / fileReader。'
      + '静默不落盘会让「写进去了、重启就没了」变成隐蔽的数据丢失。'
      + 'Node / Bun 形态请传 @zjarlin/grm-db/sqlite-file-writer 的两个端口；'
      + '浏览器形态不要传 location。',
    )
  }
  const given = options.sqlJsDatabase
  if (given !== undefined) {
    return { database: asSqlJsDatabase(given), owned: false }
  }
  const module = options.sqlJs
  if (module === undefined) {
    throw new Error(
      'grm-db: sql.js 方言缺建库能力。连接参数请给 sqlJsDatabase（已建好的 Database）'
      + '、databaseBytes + sqlJs（宿主先读文件），或只给 sqlJs（空库）。'
      + '本包不 import sql.js：wasm 的定位方式随宿主而异（Vite 的 ?url / CDN / 内联），'
      + '写死任何一种都会让另一个宿主拿到 404。',
    )
  }
  if (options.databaseBytes !== undefined) {
    return { database: new module.Database(options.databaseBytes), owned: true }
  }
  return { database: new module.Database(), owned: true }
}

/**
 * 宿主的**异步**入口：把文件读成字节，交给同步驱动。
 *
 * 单独一个函数而不是让驱动自己读文件：驱动在 `Db.connection()` 里是同步调的，
 * 一旦建库变成 await，`db.client()` / `db.dialect()` 这一串同步端口全部要跟着改。
 * 文件不存在返回 `undefined`（= 首次启动、空库起）；读失败**不**吞掉 —— 把
 * `EACCES` 当成空库会让下一次落盘把原有数据整份覆盖。
 */
export async function readSqliteDatabaseBytes(options: {
  readonly location: string
  readonly fileReader: SqliteFileReader
}): Promise<Uint8Array | undefined> {
  return await options.fileReader.read(options.location)
}

function asSqlJsDatabase(value: unknown): SqlJsDatabase {
  const candidate = value as Partial<SqlJsDatabase>
  for (const member of ['exec', 'prepare', 'export'] as const) {
    if (typeof candidate[member] !== 'function') {
      throw new Error(`grm-db: sqlJsDatabase 不是 sql.js 的 Database（缺成员 ${member}）`)
    }
  }
  return value as SqlJsDatabase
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
 * sql.js 的 `handleError()` 在 **1.16 与 1.17 上不是同一个东西**，这里把缺的那半边补上。
 *
 * 实测两版 `sql-wasm.js`（逐字对比 + 真跑）：
 *
 * | 版本 | `handleError(code)` 的实现 | 抛出的错 |
 * | --- | --- | --- |
 * | 1.17 | `p = Ec(db); f = Error(msg); f.code = F[p]; f.errcode = p` | `{ code: "SQLITE_CONSTRAINT_TRIGGER", errcode: 1811 }` |
 * | 1.16 | `f = ia(db); throw Error(f)` | `{ message }` —— **没有任何码** |
 *
 * 后果不是「少一个诊断字段」，而是**判据**：`RAISE(ABORT, …)` 的守卫触发器
 * 在 1.16 上与普通唯一冲突（也都是主码 19）长得一模一样，上层
 * `isDbRejectionOf()` 只能看到一句英文/中文文案，于是同一件事在 PG 上 400、
 * 在 sqlite 上 500 —— 正是 `grm-db/backend/errors.ts` 里
 * 「库里的守卫拒绝一次写，三个实现给了三个答案」要收口的那一格。
 *
 * 而**版本不该决定契约**：`sql.js` 装在谁的机器上、`bun.lock` 解析到哪个
 * 小版本，不该让端点回不同的状态码。所以这里在驱动边界补齐，向上游要两个
 * 东西：主结果码（`handleError` 的入参，1.16 也有）与文案。
 *
 * ## 为什么能可靠区分「触发器拒绝」与「真约束」
 *
 * SQLite 内核产生的约束错误文案是**固定句式**（`UNIQUE constraint failed: …`、
 * `NOT NULL constraint failed: …`、`CHECK constraint failed: …`、
 * `FOREIGN KEY constraint failed`）—— 主码 19 + 这个句式 ⇒ 真约束。
 * `RAISE()` 抛的是**作者写的原文**，不经过内核那套句式 ⇒ 触发器。
 * 唯一的不确定情形是作者把 `RAISE` 的文案写成含 `constraint failed` 的句子；
 * 本仓的守卫文案（`Published rule versions are immutable` 一类）都不是，
 * 判错时的症状也只是「这条回到 409/500」，不会把数据写坏。
 *
 * ## 为什么给句柄挂 `handleError` 而不是在 catch 里猜
 *
 * 主码只出现在 `handleError(code)` 的入参里 —— 1.16 既不导出
 * `_sqlite3_extended_errcode`，也不把码写进错误对象，事后无法反查
 * （实测：`Object.keys(err)` 为空，`sql-wasm.js` 里连 `extended_errcode`
 * 这个标识符都不存在）。所以只能在顺手的地方截一次。
 *
 * 挂载是**幂等**的，且 1.17 上原样放行（错上已有 `code` 就不动）——
 * 以后升级版本不需要回来删这段，它自己退化成空操作。同一份库句柄被
 * `withNaming()` 复用时会命中 `WeakSet`，不会叠第二层壳。
 */
const SQLITE_ERROR = 1
const SQLITE_CONSTRAINT = 19
/** `SQLITE_CONSTRAINT_TRIGGER` 的扩展结果码（1811 = 19 | (7 << 8)）。 */
const SQLITE_CONSTRAINT_TRIGGER_ERRCODE = 1811
/** SQLite 内核产生的约束文案句式；不匹配它的 19 号错来自 `RAISE()`。 */
const KERNEL_CONSTRAINT_MESSAGE = /constraint failed/i

const codePatchedDatabases = new WeakSet<object>()

function ensureSqliteErrorCodes(database: SqlJsDatabase): void {
  const key = database as unknown as object
  if (codePatchedDatabases.has(key)) return
  const target = database as unknown as {
    handleError?: (this: unknown, code: number) => unknown
  }
  const original = target.handleError
  if (typeof original !== 'function') return
  target.handleError = function (this: unknown, code: number) {
    try {
      return original.call(this, code)
    } catch (error) {
      throw sqliteErrorWithCode(error, code)
    }
  }
  codePatchedDatabases.add(key)
}

/**
 * 给「只有文案」的 sql.js 错误补上与 1.17 同形的 `code`（必要时补 `errcode`）。
 *
 * 已带 `code` 的原样返回：上游比我们更权威，绝不覆盖。
 * 补不出的情形（主码既不是 1 也不是 19）也原样返回 —— 宁可少一个字段，
 * 也不编一个不存在的码。
 */
function sqliteErrorWithCode(error: unknown, primaryCode: number): unknown {
  if (typeof error !== 'object' || error === null) return error
  const candidate = error as { code?: unknown; errcode?: unknown; message?: unknown }
  if (candidate.code !== undefined || typeof candidate.errcode === 'number') return error
  const message = String(candidate.message ?? '')
  if (primaryCode === SQLITE_CONSTRAINT) {
    if (KERNEL_CONSTRAINT_MESSAGE.test(message)) {
      Object.assign(candidate, { code: 'SQLITE_CONSTRAINT' })
      return error
    }
    // 不设 `errcode` 以外的东西：`code` 是判据用的名字，`errcode` 只有这条路
    // 能给出确切值（SQLITE_CONSTRAINT_TRIGGER 恒为 1811）。
    Object.assign(candidate, { code: 'SQLITE_CONSTRAINT_TRIGGER', errcode: SQLITE_CONSTRAINT_TRIGGER_ERRCODE })
    return error
  }
  if (primaryCode === SQLITE_ERROR) {
    Object.assign(candidate, { code: 'SQLITE_ERROR' })
    return error
  }
  return error
}

/**
 * 每个内存库一份「已被占用的锁键」。
 *
 * 见 `connectionOn()` 里 `tryLock` 的注释：按**库句柄**分而不是按连接对象分，
 * 因为 `withNaming()` 会再造一个连接共享同一份库。`WeakMap` 让用例里那些
 * 用完即弃的内存库不留下任何引用。
 */
const sqlJsLocks = new WeakMap<SqlJsDatabase, Set<string>>()

/**
 * sql.js 方言：**连接 + ts-grm 客户端 + 文件落盘**的唯一实现。
 *
 * 与 PostgreSQL 驱动的差别只有「连接资源怎么来」：这里没有池，只有一份内存库，
 * 所以事务用 `BEGIN` / `COMMIT` 两条 `exec` 就够（`sql.js` 是单连接、同步执行，
 * 不存在「另一个连接插进来」）。语义上仍是真事务：`ROLLBACK` 会回滚到 `BEGIN`。
 *
 * ## 为什么不走 `SqlClient.execute()`
 *
 * `@ts-grm/sql` 的事务管理器用 `AsyncLocalStorage` 藏会话，业务拿不到原始会话；
 * 而写入（`write.ts`）需要 `RETURNING` / `changes()` 这种 ORM 没暴露的东西。
 * 所以事务由驱动开、客户端从会话派生：语义一致，句柄可见。
 *
 * ## 落盘
 *
 * 给了 `location` + `persistWriter` 时，每条**非只读**语句之后与 `close()` 时
 * 把内存库导出并原子写回。只读语句（`select` / `pragma` / `explain`）不落盘：
 * 迁移期每条 `PRAGMA` 都导出一次 4 MB 库，实测把 90 条迁移从 3 秒拖到 40 秒以上。
 * 写入串行化到一条 Promise 链上，且链自身始终回到 fulfilled —— 某次磁盘写入失败后
 * 后续每次 persist 都复用同一个 rejected Promise 的话，进程重启前再也不能恢复落盘。
 */
export const sqljsDriver: DbDriver = {
  name: 'sqljs',
  connect(options: DbConnectOptions): DbConnection {
    const { database, owned } = databaseOf(options)

    // 外键约束必须显式打开：SQLite 的默认是**关闭**的，此时 `insert into child(pid)`
    // 指向不存在的父行不会报错，写失败的分类（`classifyDbWriteFailure` → `reference`
    // → HTTP 409）就永远走不到，而坏行静静进库。实测（sql.js 1.17）：
    //
    // ```
    // PRAGMA foreign_keys 默认值      → 0
    // 默认状态下插一条孤儿行           → 无异常
    // PRAGMA foreign_keys = ON 之后    → { code: "SQLITE_CONSTRAINT_FOREIGNKEY" }
    // ```
    database.exec('PRAGMA foreign_keys = ON')

    const driver = createSerializedSqliteDriver(database, compatDatabaseOf(database))
    // `like` / `ilike` 的转义符统一：sql.js（SQLite）默认**不认**反斜杠，
    // 而 PostgreSQL 默认就认。不补这一句的话同一个 `?code=\%` 在两种方言上给出
    // 不同结果（实测见 `like.ts` 文件头）。补在他家的 renderer 上而不是调用点：
    // 每个 `$icontains` 都要自动获益。
    escapeLikePredicates(driver.nodeRender)
    const strategy = databaseStrategyOf(driver, options.naming)
    const persist = persistOf(database, options)
    return connectionOn({
      database,
      tsGrmDriver: driver,
      strategy,
      ...(persist === undefined ? {} : { persist }),
      ownsDatabase: owned,
    })
  },
}

/**
 * 在**同一份内存库**上组一份连接对象。
 *
 * 抽成函数是为了 `withNaming()`：`Db` 接管宿主的连接时要在同一份库上换一份标识符
 * 策略（见 `contract.ts` 的 `withNaming`）。复制一遍这五十行会让「换策略之后漏了
 * 事务里的 `sql` 或漏了落盘」这类缺陷只在某一条路径上出现，而症状是
 * 「同一个端点有时对有时错」。
 *
 * `ownsDatabase`：本对象是否有权 `close()` 那份库。视图（`withNaming` 的产物）
 * 一律没有 —— 库归最初建它的那个连接。
 */
function connectionOn(input: {
  readonly database: SqlJsDatabase
  readonly tsGrmDriver: SqliteDriver
  readonly strategy: DbConnection['strategy']
  readonly persist?: () => Promise<void>
  readonly ownsDatabase: boolean
}): DbConnection {
  const { database, tsGrmDriver, strategy, persist, ownsDatabase } = input
  // 见 `ensureSqliteErrorCodes()`：1.16 的 `handleError` 不挂码，判据会分叉。
  // 放在这里而不是 `connect()` 里：`withNaming()` 也会走这条路，两条入口都要补，
  // 而函数本身按库句柄幂等（`WeakSet`），叠不到第二层。
  ensureSqliteErrorCodes(database)

  const sqlOf = (
    ctx: DbOpenContext,
    rawExecutor?: RawSqlExecutor,
    hooks: RawSqlHooks = {},
  ) => installRawSql(newSqlClient(tsGrmDriver, {
    entityManager: ctx.entityManager,
    filterManager: ctx.filterManager,
    strategy: strategy.namingStrategy,
    // 与 PG 驱动同一条：上游的 `nulls first/last` 少了前导空格（见 `order-executor.ts`）。
    executorCreator: repairNullsKeywordOf as never,
  }), rawExecutor, hooks)

  return {
    driver: 'sqljs',
    placeholder: 'positional',
    dialect: 'sqlite',
    strategy,

    // 池上客户端：一条非只读语句执行完立即落盘（与 `query()` 同一条判据）。
    // 事务会话不装这个钩子，否则未提交状态会被写进文件，回滚后磁盘反而留下脏数据；
    // 那边由 `COMMIT` 之后统一落盘。
    sql: (ctx: DbOpenContext) => sqlOf(ctx, undefined, {
      afterStatement: async (text) => {
        await commitIfNeeded(persist, text)
      },
      // 落盘与语句必须在同一个串行临界区：否则下一条事务可以在 COMMIT 与
      // `database.export()` 之间开始，导出会撞 `SQLite is busy or locked`。
      exclusive: async (operation) => await runSqlJsExclusive(database, operation),
    }),

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      return await runSqlJsExclusive(database, async () => {
        const result = await runQuery<R>(database, text, params)
        await commitIfNeeded(persist, text)
        return result
      })
    },

    // 两个重载（见 contract）：这里用 `any` 桥接会话形状 —— 否则实现签名
    // 对两个重载都不成立（`(DbSession)=>T` 与 `(OrmSession)=>T` 互为逆变的参数）。
    // 会话对象的形状由 `ctx` 决定，`fn` 只会拿到与调用方重载匹配的那一个。
    async transaction<T>(fn: (session: any) => Promise<T>, ctx?: DbOpenContext): Promise<T> {
      return await runSqlJsExclusive(database, async () => {
        database.exec('begin')
        try {
          const query = async <R extends object = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[],
          ): Promise<DbQueryResult<R>> => {
            // 事务内的写不在这里落盘：`commit` 之后统一写一次。
            return await runQuery<R>(database, text, params)
          }
          const session = ctx === undefined
            ? { query }
            : {
                // 事务里的 `rawSql` 直接落在这条内存库上，不能再走 `client.execute()`
                // 开第二层事务；落盘由 `COMMIT` 之后统一做，回滚时不能碰文件。
                sql: sqlOf(ctx, {
                  executeStatement: async (text, args) => {
                    const statement = new BetterSqliteCompatStatement(database, text)
                    return statement.raw().all(args.map((arg) => sqlValueOf(arg.value)))
                  },
                }),
                query,
              }
          const value = await fn(session)
          database.exec('commit')
          await commitIfNeeded(persist, 'commit')
          return value
        } catch (error) {
          try {
            database.exec('rollback')
          } catch {
            // 回滚失败不覆盖原始错误。
          }
          throw error
        }
      })
    },

    sqlJsDatabase: () => database,
    ...(persist === undefined ? {} : { persist }),

    /**
     * 单文件嵌入式库的互斥：进程内的键集合，语义与 Kotlin `InProcessDatabaseLock`
     * 逐条一致（**不等待**，已占用就 `false`）。
     *
     * 两个细节：
     *
     * 1. 键集合按**库句柄**分（`WeakMap`），不是按连接对象。`withNaming()` 会再造
     *    一个连接对象共享同一份库 —— 各持一份集合时，同一进程里两个视图能同时
     *    拿到同一把键，而它们写的是同一份数据。按库句柄分才与「这个库只有一个写者」
     *    这件事对齐。
     * 2. 用 `WeakMap` 而不是模块级 `Map`：用例里每个 case 都新建一份内存库，
     *    强引用会让它们全部泄漏到进程结束；而键是库实例，库被回收时集合自然消失。
     *
     * 为什么这里能做、PG 那边必须走真 advisory lock：sql.js 是单文件嵌入式库，
     * 本进程就是它唯一的写者。多实例部署不会用这个方言 —— 那时候用 PostgreSQL。
     */
    async tryLock<T>(key: string, block: () => Promise<T>): Promise<T | null> {
      let held = sqlJsLocks.get(database)
      if (held === undefined) {
        held = new Set<string>()
        sqlJsLocks.set(database, held)
      }
      if (held.has(key)) return null
      held.add(key)
      try {
        return await block()
      } finally {
        held.delete(key)
      }
    },

    /**
     * 单文件嵌入式库的长期占位：进程内键集合里的一个键。
     *
     * `alive()` 恒 `true`：进程内的键只会在本进程退出时消失，而那时没有谁来问。
     * 多实例部署不会用这个方言（见 `tryLock` 的注释），所以「另一个进程也来抢」这件事
     * 在这里不存在，退化成一个普通集合是**正确**的，不是省事。
     */
    async holdLock(key: string): Promise<LockHold | null> {
      let held = sqlJsLocks.get(database)
      if (held === undefined) {
        held = new Set<string>()
        sqlJsLocks.set(database, held)
      }
      if (held.has(key)) return null
      held.add(key)
      const keys = held
      return {
        alive: async () => keys.has(key),
        release: async () => {
          keys.delete(key)
        },
      }
    },

    /**
     * 同一份内存库上的另一个标识符策略视图。
     *
     * `close()` 是空操作：库归最初建它的那个连接。否则 `Db` 卸载时关掉视图，
     * 宿主手里那份库就没了（浏览器形态还要 `export()` 存 IndexedDB）。
     */
    withNaming(overrides: NamingOverrides): DbConnection {
      // 新驱动实例是必须的：`databaseStrategyOf` 要问驱动的 `quoteIdentifier`，
      // 而命名策略是在**建客户端时**快照的，沿用旧驱动会拿到旧策略。
      const renamedDriver = createSerializedSqliteDriver(database, compatDatabaseOf(database))
      escapeLikePredicates(renamedDriver.nodeRender)
      return connectionOn({
        database,
        tsGrmDriver: renamedDriver,
        strategy: databaseStrategyOf(renamedDriver, overrides),
        ...(persist === undefined ? {} : { persist }),
        ownsDatabase: false,
      })
    },

    async close() {
      await persist?.()
      if (ownsDatabase) database.close?.()
    },
  }
}

function persistOf(
  database: SqlJsDatabase,
  options: DbConnectOptions,
): (() => Promise<void>) | undefined {
  const writer: SqliteFileWriter | undefined = options.persistWriter
  const location: string | undefined = options.location
  if (writer === undefined || location === undefined) return undefined
  let tail: Promise<void> = Promise.resolve()
  return async () => {
    const write = tail.then(() => writer.write(location, database.export()))
    tail = write.catch(() => undefined)
    await write
  }
}

async function commitIfNeeded(
  persist: (() => Promise<void>) | undefined,
  text: string,
): Promise<void> {
  if (persist === undefined) return
  if (isReadOnlyStatement(text)) return
  await persist()
}

function isReadOnlyStatement(sql: string): boolean {
  const normalized = sql.trimStart().toLowerCase()
  return normalized.startsWith('select')
    || normalized.startsWith('pragma')
    || normalized.startsWith('explain')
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
async function runQuery<R extends object = Record<string, unknown>>(
  database: SqlJsDatabase,
  text: string,
  params: readonly unknown[] | undefined,
): Promise<DbQueryResult<R>> {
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
    // `columns` 与前两行同一个来源：`columnNamesOf` 是从**语句**问来的，不依赖有没有行，
    // 所以零行结果（`select id from t where 0`）也带表头。
    return { rows: rows as R[], rowCount, columns }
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
