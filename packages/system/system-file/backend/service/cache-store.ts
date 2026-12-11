import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { GRM_DB, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { placeholderOf } from '@zjarlin/tgm-ext/contract'
import type { DbConnection, Dialect } from '@zjarlin/tgm-ext/backend'

/**
 * `platform_cache_entry` 上的字符串 K/V 缓存（带过期）。
 *
 * 对应 Kotlin 的 `KeyValueCacheStore`（`platform-cache`）与它的 PostgreSQL /
 * SQLite 两个实现（`impl-cache-ktor`）。本模块只搬了上传进度真正用到的那三个方法
 * （`set` / `get` / `delete`）：`exists` 在 TS 侧等价于 `get !== null`，
 * `increment` / `expire` 目前没有消费者 —— **没有消费者的方法不搬**，
 * 搬过来就是没有用例的代码，下一次改动没人知道它算不算契约。
 *
 * ## 为什么现在才搬
 *
 * `system-file` 的进度快照原先存在进程内 `Map` 里（`InMemoryFileUploadProgressService`），
 * 台账记的理由是「单进程部署下那张表只多带来『重启后旧进度还在』」。这条理由在
 * **横向扩容**面前不成立：轮询请求可能落到另一台，于是「上传在 A、进度在 B」
 * 会永远看到 `WAITING`。台账把这一条列为「扩容前必须还」的债，本轮还掉。
 *
 * ## 表结构
 *
 * | 列 | PostgreSQL | SQLite |
 * | --- | --- | --- |
 * | `namespace` / `cache_key` / `cache_value` | `TEXT` | `TEXT` |
 * | `expires_at` | `TIMESTAMPTZ` | `INTEGER`（unix 秒） |
 * | 主键 | `(namespace, cache_key)` | 同 |
 *
 * DDL 来自迁移链，本文件不建表：PG 是
 * `impl-cache-ktor/.../V20260730_162500__platform_pg_runtime.sql`，SQLite 是
 * `…/migration-sqlite/V20260926_100100__platform_cache.sql`。两者都在
 * `backend-ts/generated/migrations.bundle.ts` 里（各 1 条）。
 *
 * ## 过期时间为什么用**库的时钟**而不是 JS 的时间戳
 *
 * Kotlin 的两个实现都是 `CURRENT_TIMESTAMP + INTERVAL` / `unixepoch() + ?`，读侧
 * 也拿库的时钟比。换成 JS 的 `Date.now()` 会引入「应用与数据库时钟不同步」这一类
 * 只在多机部署时现形的偏差，而进度本来就是多机共享的 —— 保持库时钟是唯一自洽的选择。
 * 代价是两种方言的时间函数不同（`CURRENT_TIMESTAMP + INTERVAL` vs `unixepoch()`），
 * 所以这一处按 `connection.dialect` 分支，与 `file-storage.ts` 的
 * `substring` / `substr` 是同一处置。
 */
export abstract class CacheStore {
  /**
   * 写入一条；`expiresInSeconds <= 0` 表示**不过期**（`expires_at` 写 NULL）。
   *
   * Kotlin `KeyValueCacheStore.set(namespace, key, value, expiresInSeconds)` 同形。
   */
  abstract set(namespace: string, key: string, value: string, expiresInSeconds: number): Promise<void>

  /** 读一条；不存在**或已过期**回 `null`（过期判定在 SQL 里，不在 JS 里）。 */
  abstract get(namespace: string, key: string): Promise<string | null>

  /** 删一条；不存在不算失败（`DELETE` 影响 0 行）。 */
  abstract delete(namespace: string, key: string): Promise<void>
}

/** 缓存只需要连接原语，不收整个 `Db`（与 `FileDbConnection` 同一条收窄口径）。 */
export type CacheDbConnection = Pick<Db, 'connection' | 'client'>

const TABLE = 'platform_cache_entry'

/**
 * 真正的实现：`platform_cache_entry`。
 *
 * ## 两种方言只差三处
 *
 * | 差异 | PostgreSQL | SQLite |
 * | --- | --- | --- |
 * | 占位符 | `$1` | `?` |
 * | 「现在 + N 秒」 | `CURRENT_TIMESTAMP + ($n * INTERVAL '1 second')` | `unixepoch() + ?` |
 * | 「现在」 | `CURRENT_TIMESTAMP` | `unixepoch()` |
 *
 * ## 为什么绑定参数是 5 个而不是 4 个
 *
 * `CASE WHEN ? > 0 THEN … + ? …` 里 TTL 出现两次。PG 侧其实可以复用 `$4`
 * （`$n` 是按字面编号，不按出现次数），但两侧绑同一份数组更不容易在某一边少绑一个 ——
 * 少绑的症状是 `bind message supplies 4 parameters, but prepared statement requires 5`
 * 或 sql.js 的 `Wrong API use`，都指向驱动内部而不是调用点。所以统一 5 个。
 */
@Single(CacheStore)
export class PlatformCacheStore extends CacheStore {
  constructor(@inject(GRM_DB) private readonly db: CacheDbConnection) {
    super()
  }

  async set(namespace: string, key: string, value: string, expiresInSeconds: number): Promise<void> {
    const connection = this.connection()
    const text = upsertSqlOf(connection.dialect)
    namedResultOf(await this.db.client().rawSql(text(connection), [namespace, key, value, expiresInSeconds, expiresInSeconds]))
  }

  async get(namespace: string, key: string): Promise<string | null> {
    const connection = this.connection()
    const text = selectSqlOf(connection.dialect)
    const result = namedResultOf<{ cache_value: unknown }>(await this.db.client().rawSql(text(connection), [namespace, key]))
    const value = result.rows[0]?.cache_value
    // `pg` 对 `text` 列回 string；sql.js 也是。防御性地接其它形状：
    // 拿到 `null` 与「行不存在」是同一件事（都已过期 / 都没有）。
    return value === null || value === undefined ? null : String(value)
  }

  async delete(namespace: string, key: string): Promise<void> {
    const connection = this.connection()
    namedResultOf(await this.db.client().rawSql(
      `DELETE FROM ${TABLE} WHERE namespace = ${this.placeholder(connection, 1)}`
      + ` AND cache_key = ${this.placeholder(connection, 2)}`,
      [namespace, key],
    ))
  }

  private connection(): DbConnection {
    return this.db.connection()
  }

  private placeholder(connection: DbConnection, index: number): string {
    return placeholderOf(connection.placeholder, index)
  }
}

/** 写入口（`upsert`）：PG 与 SQLite 只在「现在 + N 秒」这一处不同。 */
/**
 * 两种方言的 upsert / select 语句。
 *
 * 未交付的方言显式拒绝：`Dialect` 是上游 `Dialect`（含 mysql / oracle），
 * 它们的 upsert 语法（`ON DUPLICATE KEY` / `MERGE`）与这里的两句都不同，
 * 按 SQLite 那支发出去只会得到一句语法错。
 */
function upsertSqlOf(dialect: Dialect): (connection: DbConnection) => string {
  switch (dialect) {
    case 'postgres':
      return UPSERT_POSTGRES
    case 'sqlite':
      return UPSERT_SQLITE
    default:
      throw new Error(`文件缓存：方言 ${JSON.stringify(dialect)} 没有 upsert 语句`)
  }
}

function selectSqlOf(dialect: Dialect): (connection: DbConnection) => string {
  switch (dialect) {
    case 'postgres':
      return SELECT_POSTGRES
    case 'sqlite':
      return SELECT_SQLITE
    default:
      throw new Error(`文件缓存：方言 ${JSON.stringify(dialect)} 没有 select 语句`)
  }
}

function UPSERT_POSTGRES(connection: DbConnection): string {
  const [ns, key, value, ttl1, ttl2] = slots(connection, 5)
  return `INSERT INTO ${TABLE} (namespace, cache_key, cache_value, expires_at)`
    + ` VALUES (${ns}, ${key}, ${value}, CASE WHEN ${ttl1} > 0`
    + ` THEN CURRENT_TIMESTAMP + (${ttl2} * INTERVAL '1 second') ELSE NULL END)`
    + ' ON CONFLICT (namespace, cache_key) DO UPDATE'
    + ' SET cache_value = EXCLUDED.cache_value, expires_at = EXCLUDED.expires_at'
}

function UPSERT_SQLITE(connection: DbConnection): string {
  const [ns, key, value, ttl1, ttl2] = slots(connection, 5)
  return `INSERT INTO ${TABLE} (namespace, cache_key, cache_value, expires_at)`
    + ` VALUES (${ns}, ${key}, ${value}, CASE WHEN ${ttl1} > 0 THEN unixepoch() + ${ttl2} ELSE NULL END)`
    + ' ON CONFLICT (namespace, cache_key) DO UPDATE'
    + ' SET cache_value = EXCLUDED.cache_value, expires_at = EXCLUDED.expires_at'
}

/** 读入口：过期判定在 SQL 里（`expires_at IS NULL` = 永不过期）。 */
function SELECT_POSTGRES(connection: DbConnection): string {
  const [ns, key] = slots(connection, 2)
  return `SELECT cache_value FROM ${TABLE} WHERE namespace = ${ns} AND cache_key = ${key}`
    + ' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)'
}

function SELECT_SQLITE(connection: DbConnection): string {
  const [ns, key] = slots(connection, 2)
  return `SELECT cache_value FROM ${TABLE} WHERE namespace = ${ns} AND cache_key = ${key}`
    + ' AND (expires_at IS NULL OR expires_at > unixepoch())'
}

/** `count` 个占位符（按连接的风格）。 */
function slots(connection: DbConnection, count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => placeholderOf(connection.placeholder, index + 1))
}

/**
 * 进程内实现：**测试替身**，不是生产实现。
 *
 * 与 `RecordingFileService` 同一个定位：让 `route.test.ts` 能在没有数据库的情况下
 * 验协议（文案、SSE 帧序），而生产路径由 `PlatformCacheStore` 走真表。
 * 它与 SQL 实现在**过期判定**上必须同形，否则「用替身绿的用例」在真库上会不一样 ——
 * 所以 `expiresAt` 的判据（`<= now` 即过期、`ttl <= 0` 永不过期）在这里复刻一遍，
 * 并由宿主契约用例在真表上对拍。
 */
export class InMemoryCacheStore extends CacheStore {
  private readonly entries = new Map<string, { readonly value: string; readonly expiresAt: number }>()

  override async set(namespace: string, key: string, value: string, expiresInSeconds: number): Promise<void> {
    this.entries.set(this.compositeOf(namespace, key), {
      value,
      // 与 SQL 一致：`<= 0` 是「不过期」，用 `Infinity` 表示。
      expiresAt: expiresInSeconds > 0 ? Date.now() + expiresInSeconds * 1000 : Number.POSITIVE_INFINITY,
    })
  }

  override async get(namespace: string, key: string): Promise<string | null> {
    const composite = this.compositeOf(namespace, key)
    const entry = this.entries.get(composite)
    if (entry === undefined) return null
    if (entry.expiresAt <= Date.now()) {
      // 过期就顺手清掉：留着的唯一效果是让下一次 `get` 多判一次时间。
      this.entries.delete(composite)
      return null
    }
    return entry.value
  }

  override async delete(namespace: string, key: string): Promise<void> {
    this.entries.delete(this.compositeOf(namespace, key))
  }

  /** 键是 `namespace + '\u0000' + key`：两段都不含 NUL，拼起来不会撞。 */
  private compositeOf(namespace: string, key: string): string {
    return `${namespace}\u0000${key}`
  }
}
