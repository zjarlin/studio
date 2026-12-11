import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * `file_preview_history` 的读写（纯函数集合，不持有连接）。
 *
 * ## 为什么手写 SQL 而不是 ts-grm 模型
 *
 * 这个表的读写全落在「一条显式语句」上：`ON CONFLICT … DO UPDATE` 幂等写入、
 * `octet_length(content)` 聚合、`window function` 按最近打开裁掉超额。ts-grm 的
 * 模型端口只能表达成「查回来再在内存里算」，而「单用户历史不超 256 MiB」这条
 * 需要原子性（并发两次保存不能都通过检查）。与 `memory` 包同一口径：纯函数集合
 * `(ctx, session, …)`，事务边界由 service 持有。
 *
 * ## 时间的两套表示
 *
 * PG 列是 `TIMESTAMPTZ`，SQLite 是 ISO-8601 TIMEXT。读出来统一转毫秒 ——
 * 前端只认 `openedAt: number`。写侧显式传时间（不依赖 `DEFAULT now()`），
 * 这样两边「刚保存的那一条」判据完全一样。
 */
import type { Db, Dialect, DbSession, PlaceholderStyle } from '@zjarlin/tgm-ext/backend'
import {
  HISTORY_RETENTION_DAYS,
  MAX_HISTORY_ENTRIES,
  MAX_HISTORY_FILE_BYTES,
  MAX_HISTORY_TOTAL_BYTES,
  type PreviewHistoryEntry,
} from '../../shared/models.ts'

export interface HistoryContext {
  readonly db: Pick<Db, 'connection'>
  /** 当前毫秒时间（可注入，用例用它固定 30 天边界）。 */
  now(): number
}

export type HistorySession = Pick<DbSession, 'sql'>

const TABLE = 'file_preview_history'

/**
 * 占位符：PG 用 `$N`，SQLite 用 `?N`。
 *
 * SQLite **不用**裸 `?`：同一个值要在两处复用（`tenant_id` 出现在读与删里）时，
 * 裸 `?` 按出现次数编号，一个值只绑一次就会错位（`memory` 包的 `MemoryBindings`
 * 有同一条注释与实测记录）。`?NNN` 由 sql.js 按键号绑定，支持跳号与复用。
 */
class Bindings {
  private readonly values: unknown[] = []

  constructor(private readonly style: PlaceholderStyle) {}

  add(value: unknown): string {
    this.values.push(value)
    return this.style === 'numbered' ? `$${this.values.length}` : `?${this.values.length}`
  }

  get list(): readonly unknown[] {
    return [...this.values]
  }
}

/**
 * SQLite 没有 `octet_length`，`length(blob)` 返回字节数；PG 用 `octet_length`。
 *
 * 未交付的方言显式拒绝：`Dialect` 是上游 `Dialect`（含 mysql / oracle），
 * 「不是 sqlite 就按 PG 拼」在 MySQL 上会拼出 `octet_length`（不存在，运行期才炸）。
 */
function byteLengthOf(dialect: Dialect, column: string): string {
  switch (dialect) {
    case 'sqlite':
      return `length(${column})`
    case 'postgres':
      return `octet_length(${column})`
    default:
      throw new Error(`文件预览：方言 ${JSON.stringify(dialect)} 没有字节长度表达式`)
  }
}

function dialectOf(ctx: HistoryContext): Dialect {
  return ctx.db.connection().dialect
}

/** 毫秒 → 存储值。 */
function timeOf(dialect: Dialect, millis: number): string | Date {
  switch (dialect) {
    case 'sqlite':
      return new Date(millis).toISOString()
    case 'postgres':
      return new Date(millis)
    default:
      throw new Error(`文件预览：方言 ${JSON.stringify(dialect)} 没有时间列写入值`)
  }
}

/** `ON CONFLICT` 子句：两种方言的 `excluded` 大小写不同。 */
function onConflictOf(dialect: Dialect): string {
  switch (dialect) {
    case 'sqlite':
      return 'ON CONFLICT(tenant_id, user_id, id) DO UPDATE SET opened_at = excluded.opened_at'
    case 'postgres':
      return 'ON CONFLICT (tenant_id, user_id, id) DO UPDATE SET opened_at = EXCLUDED.opened_at'
    default:
      throw new Error(`文件预览：方言 ${JSON.stringify(dialect)} 没有 upsert 子句`)
  }
}

/** 存储值 → 毫秒。PG 给 `Date`（或字符串），SQLite 给 ISO 文本。 */
function millisOf(value: unknown): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function bytesOf(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  // pg 在没有正确类型解析时会给 Buffer（Node 的 Uint8Array 子类），已在上面命中；
  // 这里兜住「驱动给了 base64 字符串」的异常形态，宁可报错也不要写空文件。
  throw new Error('预览历史正文不是字节数组')
}

export interface HistoryInput {
  readonly tenantId: string
  readonly userId: string
  readonly name: string
  readonly mime: string
  readonly content: Uint8Array
}

/** 30 天前的毫秒时间戳（清理判据的唯一来源）。 */
export function retentionCutoff(now: number): number {
  return now - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000
}

/** 删掉超过 30 天的行（旧插件 `History::prune`）。 */
export async function pruneExpired(ctx: HistoryContext, session: HistorySession): Promise<void> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  const cutoff = timeOf(dialectOf(ctx), retentionCutoff(ctx.now()))
  namedResultOf(await session.sql.rawSql(
    `DELETE FROM ${TABLE} WHERE opened_at <= ${bindings.add(cutoff)}`,
    bindings.list,
  ))
}

/**
 * 保存一条并维持上限。
 *
 * 旧插件的语义逐条保留：
 * 1. **幂等**：主键是 `sha256(name + \0 + content)`，重复保存只更新 `opened_at`；
 * 2. **先清理再写入**：过期的行不给「超额裁剪」添乱；
 * 3. **裁剪两条件**：条数 > 100 或总量 > 256 MiB，按最近打开保留。
 *
 * 并发：旧插件用 `pg_advisory_xact_lock(hash(tenant:user))` 串行化同一用户的保存。
 * 这里不需要 —— `file_preview_history` 的写只在 save 一处，调用方（service）为每次
 * 请求开一个事务；PG 的默认隔离级别下「先 DELETE 再 INSERT」在同事务内可见，
 * 而「两个并发保存都算出超额」的最坏结果是多留一条，下一次保存就会被裁掉。
 * 明确写下来是因为**这不是等价实现**：旧插件对并发有强保证，这里只有最终收敛。
 */
export async function saveHistory(
  ctx: HistoryContext,
  session: HistorySession,
  input: HistoryInput,
  id: string,
): Promise<void> {
  if (input.content.byteLength > MAX_HISTORY_FILE_BYTES) {
    throw new Error('历史文件超过 4 MiB 上限')
  }
  const dialect = dialectOf(ctx)
  const bindings = new Bindings(ctx.db.connection().placeholder)
  const tenant = bindings.add(input.tenantId)
  const user = bindings.add(input.userId)
  await pruneExpired(ctx, session)
  const now = timeOf(dialect, ctx.now())
  const onConflict = onConflictOf(dialect)
  namedResultOf(await session.sql.rawSql(
    `INSERT INTO ${TABLE} (tenant_id, user_id, id, name, mime, content, opened_at)
     VALUES (${tenant}, ${user}, ${bindings.add(id)}, ${bindings.add(input.name)}, ${bindings.add(input.mime)}, ${bindings.add(input.content)}, ${bindings.add(now)})
     ${onConflict}`,
    bindings.list,
  ))
  await trimOverflow(ctx, session, input.tenantId, input.userId)
}

/**
 * 按「最近打开保留 100 条 / 256 MiB」裁掉超额。
 *
 * 两种方言的窗口函数写法不同，但判据完全相同；SQLite 的 `window function` 与
 * `RETURNING` 都不可用（老版本 sql.js），所以用「先查、再按 id 删」两步。
 */
async function trimOverflow(
  ctx: HistoryContext,
  session: HistorySession,
  tenantId: string,
  userId: string,
): Promise<void> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  const rows = namedResultOf<{ id: string; size: unknown }>(await session.sql.rawSql(
    `SELECT id, ${byteLengthOf(dialectOf(ctx), 'content')} AS size FROM ${TABLE}
     WHERE tenant_id = ${bindings.add(tenantId)} AND user_id = ${bindings.add(userId)}
     ORDER BY opened_at DESC, id ASC`,
    bindings.list,
  ))
  let total = 0
  const drop: string[] = []
  rows.rows.forEach((row, position) => {
    total += Number(row.size ?? 0)
    if (position >= MAX_HISTORY_ENTRIES || total > MAX_HISTORY_TOTAL_BYTES) {
      drop.push(String(row.id))
    }
  })
  if (drop.length === 0) return
  const removal = new Bindings(ctx.db.connection().placeholder)
  const tenant = removal.add(tenantId)
  const user = removal.add(userId)
  const placeholders = drop.map((id) => removal.add(id)).join(', ')
  namedResultOf(await session.sql.rawSql(
    `DELETE FROM ${TABLE} WHERE tenant_id = ${tenant} AND user_id = ${user} AND id IN (${placeholders})`,
    removal.list,
  ))
}

/** 某一用户的最近 100 条（不含正文）。 */
export async function listHistory(
  ctx: HistoryContext,
  session: HistorySession,
  tenantId: string,
  userId: string,
): Promise<PreviewHistoryEntry[]> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  const result = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    `SELECT id, name, mime, ${byteLengthOf(dialectOf(ctx), 'content')} AS size, opened_at FROM ${TABLE}
     WHERE tenant_id = ${bindings.add(tenantId)} AND user_id = ${bindings.add(userId)}
     ORDER BY opened_at DESC, id ASC LIMIT ${MAX_HISTORY_ENTRIES}`,
    bindings.list,
  ))
  return result.rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    mime: String(row.mime),
    size: Number(row.size ?? 0),
    openedAt: millisOf(row.opened_at),
  }))
}

/** 取一条正文；不存在 / 已过期 / 不属于该用户时返回 `null`。 */
export async function readHistory(
  ctx: HistoryContext,
  session: HistorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<{ name: string; mime: string; content: Uint8Array } | null> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  const cutoff = timeOf(dialectOf(ctx), retentionCutoff(ctx.now()))
  const result = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    `SELECT name, mime, content FROM ${TABLE}
     WHERE tenant_id = ${bindings.add(tenantId)} AND user_id = ${bindings.add(userId)}
       AND id = ${bindings.add(id)} AND opened_at > ${bindings.add(cutoff)}`,
    bindings.list,
  ))
  const row = result.rows[0]
  if (row === undefined) return null
  return { name: String(row.name), mime: String(row.mime), content: bytesOf(row.content) }
}

/** 删一条（不属于该用户时静默无操作）。 */
export async function removeHistory(
  ctx: HistoryContext,
  session: HistorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  namedResultOf(await session.sql.rawSql(
    `DELETE FROM ${TABLE} WHERE tenant_id = ${bindings.add(tenantId)} AND user_id = ${bindings.add(userId)} AND id = ${bindings.add(id)}`,
    bindings.list,
  ))
}

/** 清空该用户全部历史。 */
export async function clearHistory(
  ctx: HistoryContext,
  session: HistorySession,
  tenantId: string,
  userId: string,
): Promise<void> {
  const bindings = new Bindings(ctx.db.connection().placeholder)
  namedResultOf(await session.sql.rawSql(
    `DELETE FROM ${TABLE} WHERE tenant_id = ${bindings.add(tenantId)} AND user_id = ${bindings.add(userId)}`,
    bindings.list,
  ))
}
