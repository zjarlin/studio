import { openTypeOrmConnection } from "../typeorm-connection.ts"
import type { DbConnectOptions, DbDriver } from "../contract.ts"

/**
 * 交付方言只有两个：PostgreSQL 与 sql.js。
 *
 * 另两个 SQLite 绑定被实测否掉，写在这里是为了挡住「顺手加一个」：
 * - `sqlite3` 需要 node-gyp 编译原生模块，容器里没有工具链，且 Bun 下要 rebuild；
 * - `better-sqlite3` 在 Bun 1.3.14 直接 panic（不是抛错，是进程崩）。
 *
 * 驱动名（`name`）是**注册表键**，方言名（`dialect`）只用于诊断与 SQL 分支判断。
 * 两者刻意分开：同一方言将来可以有多份驱动实现（例如带重试策略的 postgres），
 * 同名会互相顶替，不同名才能叠在同名栈里各自生效。
 */

function connectWith(name: string, dialect: string) {
  return (options: DbConnectOptions) => openTypeOrmConnection({ name, dialect, connect: options })
}

export const postgresDriver: DbDriver = {
  name: "postgres",
  dialect: "postgres",
  connect: connectWith("postgres", "postgres"),
}

/**
 * sql.js 方言驱动。
 *
 * 本文件会被浏览器代码静态 import（`backend-ts/src/browser-runtime.ts` 用它在页面里建库），
 * 所以这里**不能**出现 `node:fs`：文件落盘实现在 `sqlite-file-writer.ts`，由装配处
 * 通过 `Db.useSqliteFileWriter()` 显式注入。浏览器不传 `location`，因此也不需要它。
 */
export const sqljsDriver: DbDriver = {
  name: "sqljs",
  dialect: "sqljs",
  connect: connectWith("sqljs", "sqljs"),
}

/** 内置驱动清单。宿主想加方言就在这里加，不要在 `Db` 里写 `if (dialect === ...)`。 */
export const BUILTIN_DRIVERS: readonly DbDriver[] = [sqljsDriver, postgresDriver]

export function builtinDriver(name: string): DbDriver | undefined {
  return BUILTIN_DRIVERS.find((driver) => driver.name === name)
}
