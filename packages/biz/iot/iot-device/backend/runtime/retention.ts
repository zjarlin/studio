import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 聚合遥测、告警 outbox 与已派发事件的保留期清理，对应 Kotlin `AggregateRetentionService`
 * 与把它挂到生命周期上的 `AggregateRetentionStarter`。
 *
 * ## 两种方言的差别不是「性能优化」，是「能不能做到」
 *
 * PostgreSQL 按月分区（`PARTITION BY RANGE (sampled_at)`，见
 * `V20260915_180000__iot_aggregate_foundation.sql`），整月过期时直接 `DROP TABLE`
 * 那个分区：删除成本与行数无关，也不留一堆死行给 `VACUUM`。**边界月份保留整月** ——
 * 宁可多留一个月，也不误删仍被查询命中的行（`month >= cutoffMonth` 就跳过）。
 *
 * SQLite 没有分区，按 `rowid` 范围分批删（每批 1000），每批独立执行。
 * 分批不是洁癖：一次删几十万行会把采集写入堵在同一个写锁外面，而采集是每秒一轮。
 *
 * ## 为什么 `prune()` 抛错而不吞
 *
 * 调用方（{@link startRetention}）是无限循环。这里吞掉异常的后果是「保留期悄悄
 * 不生效」，而清理失败的原因通常是**权限或表结构**，恰恰是最该被日志喊出来的。
 * 所以这里直接抛，由循环记一条 error 再等下一轮 —— 与 Kotlin `Starter` 的分工一致。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'

/**
 * 清理只用到 `dialect()` + `query()`；收窄避免把整个连接面递给 worker 侧。
 *
 * 两项都来自 `tgm-ext` 的 `Db` 本体（不再经 `ts-grm-ext` 的垫片）：`dialect` 在
 * `Db` 上是**方法**而不是属性（惰性建池，见 `tgm-ext/backend/index.ts` 的注释），
 * 所以下面的判据都写成 `db.dialect()`。
 */
export interface RetentionDb extends Pick<Db, 'dialect' | 'query' | 'client'> {}

/** Kotlin `IotRuntimeConfigSpi` 的两个缺省值。 */
export const DEFAULT_RETENTION_DAYS = 180
export const DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS = 6 * 60 * 60 * 1000

/** 单批删除的行数；与 Kotlin 的两个 `LIMIT 1000` 逐字对齐。 */
const PRUNE_BATCH = 1_000

/**
 * 一条按方言执行的语句。
 *
 * 占位符统一写成 `?`，PG 上转 `$n`：`rawSql` 不改写占位符，
 * 不做替换（`operation-execution-service` 里那句「platform-db 的 QueryRunner 在 PG 下
 * 不替换 `?`」是同一件事的实测结论）。写死 `?` 在 SQLite 上看着能跑，到 PG 上就是
 * `syntax error at or near "?"` —— 而保留期清理只在真实部署里跑，用例若也只用
 * sqlite 就永远看不见。
 */
async function run(
  db: RetentionDb,
  statement: string,
  params: readonly unknown[] = [],
): Promise<{ readonly rows: readonly Record<string, unknown>[]; readonly affected: number }> {
  let text = statement
  if (db.dialect() !== 'sqlite') {
    let index = 0
    text = statement.replace(/\?/g, () => `$${++index}`)
  }
  const result = namedResultOf<Record<string, unknown>>(await db.client().rawSql(text, params))
  return { rows: result.rows, affected: result.rowCount }
}

/** PG 分区名的严格格式：`iot_aggregate_telemetry_{YYYYMM}`。 */
const PARTITION_MONTH = /^iot_aggregate_telemetry_(\d{6})$/

export interface RetentionOptions {
  /** 保留天数；Kotlin 的约束是 1..3650。 */
  readonly retentionDays?: number
  /** 清理间隔（毫秒）。 */
  readonly sweepIntervalMillis?: number
  /** 「现在」的注入点：用例需要确定的截止时间，生产走 `Date.now()`。 */
  readonly now?: () => number
  /**
   * 一轮清理的日志出口；缺省不打（用例不关心）。
   *
   * 级别由这里给而不是让调用方从文案里 `.includes('失败')` 反推：那种判据
   * 一旦改文案就静默失效，而失效的表现是「失败被记成 info」，运维按 error 筛
   * 的时候什么都看不到。
   */
  readonly log?: (level: 'info' | 'error', message: string, detail: Record<string, unknown>) => void
}

/**
 * 一轮清理。返回被删掉的**记录数 + 分区数**（与 Kotlin 同一个计数口径：
 * 丢弃一个分区记 1，不是记它里面多少行）。
 */
export async function pruneAggregates(
  db: RetentionDb,
  retentionDays: number,
  now: number = Date.now(),
): Promise<number> {
  // Kotlin `require(retentionDays in 1..3650)`：0 或负数会让截止时间落在未来，
  // 于是「清理」变成「删掉全部数据」。这个边界必须在这儿挡住。
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3_650) {
    throw new Error(`保留天数须在 1 到 3650 之间：${retentionDays}`)
  }
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000
  const dialect = db.dialect()
  const aggregates = dialect === 'sqlite' ? await pruneSqlite(db, cutoff) : await prunePostgres(db, cutoff)
  const cutoffParam = dialect === 'sqlite' ? cutoff : new Date(cutoff).toISOString()
  const events = await pruneObservedEvents(db, cutoffParam)
  return aggregates + events
}

/**
 * 已派发事件按同一保留期分批删除。
 *
 * `rule_dispatched_at IS NULL` 的行不能删：补扫还没看到它们，删掉等于丢规则事件。
 * 每批先删事件、再删 `iot_rule_event_consume` 账本。这个顺序在第二步失败时只会留下
 * 可清理的孤儿账本；反过来先删账本再失败，会让仍存在的事件被重新执行。
 */
async function pruneObservedEvents(db: RetentionDb, cutoff: string | number): Promise<number> {
  const removed = await deleteBatches(db, {
    select: 'SELECT id FROM iot_observed_event '
      + 'WHERE rule_dispatched_at IS NOT NULL AND received_at < ? ORDER BY id LIMIT 1000',
    selectParams: [cutoff],
    delete: 'DELETE FROM iot_observed_event WHERE id IN (:batch)',
    params: [],
    afterDelete: async (ids) => {
      const placeholders = ids.map(() => '?').join(',')
      await run(
        db,
        `DELETE FROM iot_rule_event_consume WHERE observed_event_id IN (${placeholders})`,
        ids,
      )
    },
  })
  // 正常批次已同步删账本；这里兜住「事件已删、账本删除失败」后下一轮留下的孤儿。
  await deleteBatches(db, {
    select: 'SELECT c.observed_event_id FROM iot_rule_event_consume c '
      + 'LEFT JOIN iot_observed_event e ON e.id = c.observed_event_id '
      + "WHERE c.state = 'COMPLETED' AND c.consumed_at < ? AND e.id IS NULL "
      + 'ORDER BY c.consumed_at LIMIT 1000',
    selectParams: [cutoff],
    delete: 'DELETE FROM iot_rule_event_consume WHERE observed_event_id IN (:batch)',
    params: [],
  })
  return removed
}

/**
 * PG：先丢过期分区，再按 id 游标分批清 outbox。
 *
 * 分区名从 `pg_catalog` 读出来之后**仍然加引号**：它是库里的标识符，不是用户输入，
 * 但一个名叫 `foo"; DROP …` 的分区是可能的（手工建过就会），而拼 SQL 的代价是零。
 */
async function prunePostgres(db: RetentionDb, cutoff: number): Promise<number> {
  const cutoffIso = new Date(cutoff).toISOString()
  const cutoffMonth = monthKeyOf(cutoff)
  const partitions = await run(db,
    `SELECT c.relname AS name FROM pg_inherits i
       JOIN pg_class c ON c.oid = i.inhrelid
      WHERE i.inhparent = 'iot_aggregate_telemetry'::regclass
      ORDER BY c.relname`,
  )
  let dropped = 0
  for (const row of partitions.rows) {
    const matched = PARTITION_MONTH.exec(String(row.name))
    const month = matched?.[1]
    if (month === undefined) continue
    // `month >= cutoffMonth` 保留：边界月份整月留着。
    if (month >= cutoffMonth) continue
    await run(db, `DROP TABLE IF EXISTS "${String(row.name).replace(/"/g, '""')}"`)
    dropped += 1
  }
  const removed = await deleteBatches(db, {
    // outbox 无分区，只按时间删。截止条件必须同时出现在 SELECT 上：批次按 id
    // 取前 1000 条，若这些尚未过期，DELETE 会删 0 行并让后面的过期行永远轮不到。
    select: `SELECT id FROM iot_alarm_event_outbox WHERE created_at < ? ORDER BY id LIMIT ${PRUNE_BATCH}`,
    selectParams: [cutoffIso],
    // `created_at < ?` 放在 `:batch` **之前**：绑定顺序是
    // 「先填位置参数、再展开 id 列表」。反过来写就是「用时间字符串去比 id」——
    // 两方言都不报错，只是删 0 行。
    delete: 'DELETE FROM iot_alarm_event_outbox WHERE created_at < ? AND id IN (:batch)',
    params: [cutoffIso],
  })
  return dropped + removed
}

/** SQLite：两张表都按 rowid 分批删。 */
async function pruneSqlite(db: RetentionDb, cutoff: number): Promise<number> {
  // 截止时间条件只出现在 SELECT 上：DELETE 拿到的是上一句已经过滤好的
  // rowid/id 集合，再带一次条件不会更安全，只会让绑定顺序多一个出错点。
  const history = await deleteBatches(db, {
    select: `SELECT rowid FROM iot_aggregate_telemetry WHERE sampled_at < ? LIMIT ${PRUNE_BATCH}`,
    selectParams: [cutoff],
    delete: 'DELETE FROM iot_aggregate_telemetry WHERE rowid IN (:batch)',
    params: [],
  })
  const outbox = await deleteBatches(db, {
    select: `SELECT id FROM iot_alarm_event_outbox WHERE created_at < ? LIMIT ${PRUNE_BATCH}`,
    selectParams: [cutoff],
    delete: 'DELETE FROM iot_alarm_event_outbox WHERE id IN (:batch)',
    params: [],
  })
  return history + outbox
}

/**
 * 「选一批 id → 删这批」循环到选不出为止。
 *
 * 为什么分两条语句而不是一条 `DELETE ... WHERE rowid IN (SELECT ... LIMIT 1000)`：
 * SQLite 的 `LIMIT` 在 `IN` 子查询里**不保证**按截止时间挑，而 PG 上那条
 * `DELETE ... IN (SELECT ... ORDER BY id LIMIT 1000)` 的 `LIMIT` 与 `ORDER BY`
 * 也只在子查询内部生效。分两步后「这一批到底删了哪 1000 条」是可读的，也不用
 * 依赖方言对 `LIMIT`-in-`IN` 的支持程度。
 */
async function deleteBatches(
  db: RetentionDb,
  plan: {
    readonly select: string
    readonly delete: string
    /** 绑定给 `delete` 语句的参数（`:batch` 之前的位置参数）。 */
    readonly params: readonly unknown[]
    /** 绑定给 `select` 语句的参数；缺省与 `params` 相同。 */
    readonly selectParams?: readonly unknown[]
    /** 删除成功后、下一批开始前执行；例如同步清理引用这批 id 的账本。 */
    readonly afterDelete?: (ids: readonly unknown[]) => Promise<void>
  },
): Promise<number> {
  const selectParams = plan.selectParams ?? plan.params
  let removed = 0
  while (true) {
    const batch = await run(db, plan.select, selectParams)
    if (batch.rows.length === 0) break
    const ids = batch.rows.map((row) => Object.values(row)[0])
    const placeholders = ids.map(() => '?').join(',')
    const affected = await run(db, plan.delete.replace(':batch', placeholders), [...plan.params, ...ids])
    if (affected.affected > 0 && plan.afterDelete !== undefined) await plan.afterDelete(ids)
    removed += affected.affected
    // 选到了行但一行也没删掉：再循环就是死循环（并发写入把行改成不匹配，
    // 或 `params` 与 `select` 的条件不一致）。停下并让调用方从计数上看出异常。
    if (affected.affected === 0) break
  }
  return removed
}

/** `YYYYMM`（UTC）：与 Kotlin `YearMonth` + `PARTITION_MONTH` 同一口径。 */
function monthKeyOf(millis: number): string {
  const date = new Date(millis)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + 1
  return `${year}${month < 10 ? '0' : ''}${month}`
}

/** 一轮清理的结果，供循环拼日志（与 Kotlin 那句「丢弃分区 N 个、清理 M 条」对应）。 */
export interface RetentionRun {
  readonly removed: number
  readonly at: number
}

/**
 * 把清理挂成一个可停止的循环，对应 Kotlin `AggregateRetentionStarter`。
 *
 * 与 Kotlin 的两处差异都是**取消语义**，不是行为差异：
 *
 * 1. Kotlin 靠协程作用域随应用停止而取消；这里靠 `dispose()` 置位 + 唤醒等待，
 *    所以「停止」不需要等满一个 6 小时窗口；
 * 2. Kotlin 每轮 `delay` 之后立刻再跑；这里先跑一轮再等 —— 与 Kotlin 的
 *    `while (isActive) { prune(); delay() }` 同序（首轮立即执行，运维重启后
 *    不必等 6 小时才第一次清理）。这条差别很实际：留成「先等再跑」会让
 *    「刚部署完想看清理日志」变成一件要等半天的事。
 */
export interface RetentionHandle {
  /** 已完成的轮数（用例用它判断「跑过没有」）。 */
  readonly runs: () => number
  /** 停止循环并等待在途的一轮收尾；幂等。 */
  dispose(): Promise<void>
}

export function startRetention(db: RetentionDb, options: RetentionOptions = {}): RetentionHandle {
  const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS
  const interval = options.sweepIntervalMillis ?? DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS
  const nowOf = options.now ?? Date.now
  const log = options.log
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3_650) {
    throw new Error(`保留天数须在 1 到 3650 之间：${retentionDays}`)
  }
  if (!Number.isFinite(interval) || interval <= 0) {
    throw new Error(`清理间隔必须是正数：${interval}`)
  }

  let stopped = false
  let runs = 0
  /** 唤醒点：`dispose()` 用它打断长等待，而不是干等一个 6 小时。 */
  let wake: (() => void) | undefined
  const wait = (millis: number): Promise<void> => new Promise((resolve) => {
    const timer = setTimeout(() => {
      wake = undefined
      resolve()
    }, millis)
    wake = () => {
      clearTimeout(timer)
      wake = undefined
      resolve()
    }
  })

  let disposal: Promise<void> | undefined
  const loop = (async () => {
    while (!stopped) {
      try {
        const removed = await pruneAggregates(db, retentionDays, nowOf())
        runs += 1
        log?.('info', '运行期数据保留期清理完成', { removed, retentionDays })
      } catch (error) {
        // 与 Kotlin `Starter` 的分工一致：这里记一条，下一轮重试。
        // 不 `break`：权限问题修好之后循环应当自己恢复。
        log?.('error', '运行期数据保留期清理失败', {
          error: error instanceof Error ? error.message : String(error),
        })
      }
      if (stopped) break
      await wait(interval)
    }
  })()

  return {
    runs: () => runs,
    dispose() {
      disposal ??= (async () => {
        stopped = true
        wake?.()
        await loop
      })()
      return disposal
    },
  }
}
