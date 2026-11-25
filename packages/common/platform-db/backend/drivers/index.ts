import type { DbConnectOptions, DbConnection, DbDriver } from '../contract.ts'
import { connectPostgres, type PgPoolFactory, type PgPoolLike } from '../connection-postgres.ts'
import { connectSqlJs } from '../connection-sqljs.ts'

/**
 * 交付方言只有两个：PostgreSQL 与 sql.js。
 *
 * 另两个 SQLite 绑定被实测否掉，写在这里是为了挡住「顺手加一个」：
 * - `sqlite3` 需要 node-gyp 编译原生模块，容器里没有工具链，且 Bun 下要 rebuild；
 * - `better-sqlite3` 在 Bun 1.3.14 直接 panic（不是抛错，是进程崩）。
 *
 * 驱动名（`name`）是**注册表键**，方言名（`dialect`）只用于诊断与占位符转换。
 * 两者刻意分开：同一方言将来可以有多份驱动实现（例如带重试策略的 postgres），
 * 同名会互相顶替，不同名才能叠在同名栈里各自生效。
 *
 * ## 为什么 `pg` 是动态 import
 *
 * 本文件的入口同时导出 postgres 与 sql.js 两个驱动，而只交付 SQLite 的宿主
 * （单机包、契约测试）也 import 它。写成静态 import 就等于让「用 sql.js 的人」
 * 在模块求值期先加载 `pg` 的 Node 内置依赖，实测（okm252，`bun build --target=browser`）：
 *
 * ```
 * error: Browser build cannot require() Node.js builtin: "util/types"
 *     at pg/lib/utils.js
 * error: Browser build cannot require() Node.js builtin: "dns"
 * error: Browser build cannot require() Node.js builtin: "tls"
 * ```
 *
 * 动态 `import()` 只有在真用到 postgres 时才求值，浏览器形态永远走不到那一支。
 * 代价是 `postgresDriver.connect()` 变成真正的异步（原来是 async 但内部同步建池），
 * 这对调用方没有影响 —— `DbDriver.connect` 的签名本来就是 `Promise`。
 */

/** `pg` 的 `Pool` 构造签名只用到这几个字段；本包不 import 它的类型。 */
interface PgPoolCtor {
  new (config: Record<string, unknown>): PgPoolLike
}

/** 缓存一次：同一个进程里多次建连接不该反复 `import('pg')`。 */
let pgPoolCtor: Promise<PgPoolCtor> | undefined

/**
 * 按**变量**说明符动态加载。
 *
 * 写成字面量 `import('pg')` 会让 TS 去解析 `pg` 的类型：本包不装 `@types/pg`
 * （`pg` 是可选驱动依赖，只装 sql.js 的宿主不该被迫多一份类型包），于是消费方
 * 对本包源码跑 tsc 时会得到 TS7016。变量说明符让这一步完全不进类型检查 ——
 * 真正的契约是 {@link PgPoolLike}，由 `connection-postgres.ts` 逐条声明，
 * 加载结果在下面按 {@link PgPoolCtor} 断言。
 */
function importModule(specifier: string): Promise<unknown> {
  return import(specifier)
}

function loadPgPool(): Promise<PgPoolCtor> {
  pgPoolCtor ??= importModule('pg').then((module) => {
    const ctor = (module as { Pool?: PgPoolCtor }).Pool
    if (ctor === undefined) {
      throw new Error('platform-db: 装不上 pg 驱动 —— `import("pg")` 没有导出 Pool')
    }
    return ctor
  })
  return pgPoolCtor
}

const poolOf: PgPoolFactory = async (options) => {
  const Pool = await loadPgPool()
  return new Pool(poolConfiguration(options))
}

function poolConfiguration(options: DbConnectOptions): Record<string, unknown> {
  const common = {
    max: 5,
    connectionTimeoutMillis: options.connectTimeoutMillis,
    statement_timeout: 30_000,
  }
  if (options.url !== undefined && options.url.length > 0) {
    return { connectionString: options.url, ...common }
  }
  return {
    host: options.host,
    port: options.port,
    // `database` 在契约上是 `string | Uint8Array`（后者是 sql.js 的恢复格式）。
    // 拿到字节说明装配错了方言 —— 当场抛，不 `String(bytes)` 拼一串乱码库名去连。
    database: postgresDatabaseNameOf(options.database),
    user: options.user,
    password: options.password,
    ...common,
  }
}

function postgresDatabaseNameOf(database: string | Uint8Array): string {
  if (typeof database === 'string') return database
  throw new Error(
    'platform-db: postgres 方言的 database 必须是库名字符串，不接受字节（那是 sql.js 的恢复格式）',
  )
}

function driverOf(
  name: string,
  dialect: string,
  connect: (options: DbConnectOptions) => Promise<DbConnection>,
): DbDriver {
  return { name, dialect, connect }
}

export const postgresDriver: DbDriver = driverOf('postgres', 'postgres', (options) =>
  connectPostgres('postgres', options, poolOf))

/**
 * sql.js 方言驱动。
 *
 * 本文件会被浏览器代码静态 import，所以这里**不能**出现 `node:fs`：文件读写
 * 实现在 `sqlite-file-writer.ts`，由装配处通过连接参数显式注入。
 * 浏览器不传 `location`，因此也不需要它。
 */
export const sqljsDriver: DbDriver = driverOf('sqljs', 'sqlite', (options) =>
  connectSqlJs('sqljs', options))

/** 内置驱动清单。宿主想加方言就在这里加，不要在 `Db` 里写 `if (dialect === ...)`。 */
export const BUILTIN_DRIVERS: readonly DbDriver[] = [sqljsDriver, postgresDriver]

export function builtinDriver(name: string): DbDriver | undefined {
  return BUILTIN_DRIVERS.find((driver) => driver.name === name)
}
