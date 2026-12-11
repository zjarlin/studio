import type { DbConnectOptions, DbConnection, Dialect } from './contract.ts'
import { betterSqliteDriver } from './driver/better-sqlite3.ts'
import { postgresDriver } from './driver/postgres.ts'
import { grmDriverOf } from './drivers.ts'
import { resolve } from 'node:path'

/**
 * Node / Bun 形态的**开连接**实现：宿主只给摊平后的连接事实，本文件负责
 * `DbConnectOptions` 的拼装与驱动选择。
 *
 * ## 为什么它单独一个子路径（`./node-connection`）
 *
 * 根入口 `.` / `./backend` 是**浏览器安全**的（内置驱动是 `sql.js`，`pg` 与
 * `better-sqlite3` 都在子路径）。本文件静态 import 了 `node:path`、`pg` 与
 * `better-sqlite3` —— 放进根入口会让浏览器图在模块求值期被 Node 原生模块打穿。
 *
 * 所以它是**只给确实要有文件 / 真网络连接的宿主**用的出口（服务端进程、独立
 * worker、CLI）。浏览器形态继续用内置 `sqljs`，不经过这里。
 *
 * ## 这里为什么不再出现 `DB_*`
 *
 * `DB_HOST` / `DB_PORT` / `DATABASE_URL` 优先于拆字段、`SQLITE_LOCATION` 解析
 * 基准 —— 这些都是**宿主的配置约定**，不是库的能力。调用方把已经摊平、已经
 * 校验过、摊平后的值传进来（见 `@zjarlin/config-center/backend/connection`
 * 的 `businessConnectOptions`），本文件只做「参数 → 驱动」这一步。
 */

/** 一份摊平后的连接事实。字段语义与 `DbConnectOptions` 的同名项一致。 */
export interface NodeDatabaseConnectInput {
  readonly dialect: Dialect
  /** PostgreSQL：连接串；给了就优先于 `host` / `port`。 */
  readonly url?: string | undefined
  readonly host?: string | undefined
  readonly port?: number | undefined
  readonly database?: string | undefined
  readonly user?: string | undefined
  readonly password?: string | undefined
  /** SQLite：库文件位置。 */
  readonly location?: string | undefined
  /** PostgreSQL 连接超时（毫秒）。缺省沿用驱动的池默认值。 */
  readonly connectionTimeoutMillis?: number | undefined
  /** PostgreSQL 池上限。 */
  readonly max?: number | undefined
  /** PostgreSQL 语句超时（毫秒）。 */
  readonly statementTimeoutMillis?: number | undefined
}

/**
 * 摊平的连接事实 → `tgm-ext` 的 `DbConnectOptions`。
 *
 * SQLite 由 `better-sqlite3` 直接打开 `location`，不再把文件读成字节再交给
 * sql.js。文件不存在时驱动自己建空库；读失败不会被当成空库覆盖原文件。
 *
 * ## 为什么是 `switch` 而不是 `if (postgres) { ... } else { sqlite }`
 *
 * `Dialect` 就是上游 `Dialect`（5 个值）。`else` 会把 `mysql` / `oracle` 静默当成
 * SQLite：症状是「配了 mysql，连上了一个空 SQLite 文件，表全不存在」。`switch` +
 * 显式 `default` 让未交付的方言在装配期就报错。
 */
export async function nodeConnectOptions(
  input: NodeDatabaseConnectInput,
): Promise<DbConnectOptions> {
  switch (input.dialect) {
    case 'postgres':
      // `exactOptionalPropertyTypes` 下不能把「显式 undefined」递给可选字段：宿主那里
      // 是 `env.get(...)`（可能是 undefined），这里按「有值才展开」收口。
      return {
        ...(input.url === undefined
          ? {
            ...(input.host === undefined ? {} : { host: input.host }),
            ...(input.port === undefined ? {} : { port: input.port }),
          }
          : { url: input.url }),
        ...(input.database === undefined ? {} : { database: input.database }),
        ...(input.user === undefined ? {} : { user: input.user }),
        ...(input.password === undefined ? {} : { password: input.password }),
        ...(input.connectionTimeoutMillis === undefined
          ? {}
          : { connectionTimeoutMillis: input.connectionTimeoutMillis }),
        ...(input.max === undefined ? {} : { max: input.max }),
        ...(input.statementTimeoutMillis === undefined
          ? {}
          : { statementTimeoutMillis: input.statementTimeoutMillis }),
      }
    case 'sqlite':
      if (input.location === undefined) {
        throw new Error('tgm-ext: sqlite 方言必须给 location（库文件位置）。')
      }
      // better-sqlite3 直接打开文件，不再把字节读进 sql.js 内存库再导出。
      // 父目录由驱动在 `connect()` 里创建；这里只把路径摊平。
      return { location: resolve(input.location) }
    default:
      throw new Error(
        `tgm-ext: 不支持数据库方言 ${JSON.stringify(input.dialect)}：本发行版只交付 `
        + 'postgres / sqlite，其它方言的驱动没有被编进产物。',
      )
  }
}

/**
 * 打开业务连接；SQLite 文件已由迁移通道完成初始化。
 *
 * 方言 → 驱动只有 `grmDriverOf()` 一处映射；第三支在它里面就抛了，不会静默
 * 落到某个驱动上。
 */
export async function openNodeConnection(
  input: NodeDatabaseConnectInput,
): Promise<DbConnection> {
  const options = await nodeConnectOptions(input)
  return (grmDriverOf(input.dialect) === 'postgres' ? postgresDriver : betterSqliteDriver).connect(options)
}
