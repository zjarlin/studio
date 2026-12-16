import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import {
  DEFAULT_RETENTION_DAYS,
  pruneAggregates,
  startRetention,
  type RetentionDb,
} from '../runtime/retention.ts'
import { rawSqlOf } from './support/sqlite-raw-db.ts'

/**
 * 保留期清理的用例，跑在**真 SQLite** 上（`bun:sqlite`，内存库）。
 *
 * 为什么不用「记账的假连接」：这段代码最容易出的两个错都**不会报任何异常** ——
 *
 * 1. 参数绑定顺序写反（用截止时间字符串去比 `id`）：方言都接受，只是删 0 行；
 * 2. `DELETE` 的 `LIMIT`-in-`IN` 只删到一批就停：计数看起来正常，数据还在。
 *
 * 两者都只有「跑完之后数行数」才看得见。而「翻出来的 SQL 是不是那几句」这种断言
 * 在 SQLite 上全绿、到 PG 上仍然是 `syntax error at or near "?"`。
 */
function memoryDb(): { db: RetentionDb; raw: Database } {
  const raw = new Database(':memory:')
  raw.run(`CREATE TABLE iot_aggregate_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sampled_at TIMESTAMP NOT NULL,
    identifier TEXT NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_alarm_event_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_observed_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TIMESTAMP NOT NULL,
    rule_dispatched_at TIMESTAMP
  )`)
  raw.run(`CREATE TABLE iot_rule_event_consume (
    observed_event_id INTEGER NOT NULL,
    rule_version_id INTEGER NOT NULL,
    state TEXT NOT NULL,
    consumed_at TIMESTAMP,
    updated_at TIMESTAMP NOT NULL,
    PRIMARY KEY(observed_event_id, rule_version_id)
  )`)
  // `RetentionDb` 的 `dialect` 是**方法**（`tgm-ext` 的 `Db.dialect()`，惰性建池）；
  // `query()` 回的是 `DbQueryResult`（只有 `rowCount`，没有 `ts-grm-ext` 垫片的
  // `affected` 别名）。两者都是本次迁移的口径，替身照抄。
  const db: RetentionDb = {
    dialect: () => 'sqlite',
    // 生产走 `db.client().rawSql()`；替身也按驱动口径给数组行 + 列元数据，
    // 否则 `namedResultOf()` 会拿到没有列名的对象行，删 0 行却看不出异常。
    client: () => ({ rawSql: rawSqlOf(raw) }) as never,
    query: async <R extends object>(text: string, params: readonly unknown[] = []) => {
      const statement = raw.query(text)
      // SQLite 的 `run()` 对 SELECT 也给 `changes = 0`，所以按语句种类分流。
      if (/^\s*(select|pragma)/i.test(text)) {
        const rows = statement.all(...(params as never[])) as R[]
        return { rows, rowCount: rows.length }
      }
      const result = statement.run(...(params as never[]))
      return { rows: [] as R[], rowCount: result.changes }
    },
  }
  return { db, raw }
}

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 10, 26, 12)

/** 插一行历史；`daysAgo` 决定它该不该被删。 */
function history(raw: Database, daysAgo: number, identifier = 'temp'): void {
  raw.run('INSERT INTO iot_aggregate_telemetry(sampled_at, identifier) VALUES (?, ?)',
    [NOW - daysAgo * DAY, identifier])
}

function outbox(raw: Database, daysAgo: number): void {
  raw.run('INSERT INTO iot_alarm_event_outbox(event_type, payload, created_at) VALUES (?, ?, ?)',
    ['ALARM', '{}', NOW - daysAgo * DAY])
}

/** 插一条已观测事件；未派发行永远不进入保留期删除。 */
function observed(raw: Database, daysAgo: number, dispatched = true, versions = 1): number {
  const result = raw.run(
    'INSERT INTO iot_observed_event(received_at, rule_dispatched_at) VALUES (?, ?)',
    [NOW - daysAgo * DAY, dispatched ? NOW - daysAgo * DAY : null],
  )
  const id = Number(result.lastInsertRowid)
  for (let version = 1; version <= versions; version += 1) {
    raw.run(
      `INSERT INTO iot_rule_event_consume(
         observed_event_id, rule_version_id, state, consumed_at, updated_at
       ) VALUES (?, ?, 'COMPLETED', ?, ?)`,
      [id, version, NOW - daysAgo * DAY, NOW - daysAgo * DAY],
    )
  }
  return id
}

const observedCount = (raw: Database): number =>
  (raw.query('SELECT COUNT(*) AS n FROM iot_observed_event').get() as { n: number }).n
const consumeCount = (raw: Database): number =>
  (raw.query('SELECT COUNT(*) AS n FROM iot_rule_event_consume').get() as { n: number }).n

const historyCount = (raw: Database): number =>
  (raw.query('SELECT COUNT(*) AS n FROM iot_aggregate_telemetry').get() as { n: number }).n

const outboxCount = (raw: Database): number =>
  (raw.query('SELECT COUNT(*) AS n FROM iot_alarm_event_outbox').get() as { n: number }).n

describe('聚合留存清理（SQLite）', () => {
  test('只删超过保留期的行，边界上的当天保留', async () => {
    const { db, raw } = memoryDb()
    history(raw, 179) // 保留
    history(raw, 180) // 正好等于截止时间：`<` 所以保留
    history(raw, 181) // 删
    history(raw, 400) // 删
    expect(historyCount(raw)).toBe(4)

    expect(await pruneAggregates(db, 180, NOW)).toBe(2)
    expect(historyCount(raw)).toBe(2)
  })

  test('告警 outbox 走同一套截止时间', async () => {
    const { db, raw } = memoryDb()
    outbox(raw, 179)
    outbox(raw, 200)
    expect(await pruneAggregates(db, 180, NOW)).toBe(1)
    expect(outboxCount(raw)).toBe(1)
  })

  test('超过一批（1000 行）时会一直删到底，不是只删第一批', async () => {
    // 这一条钉的是 `deleteBatches` 的循环：`while` 写成 `if` 的后果是
    // 「第一次跑删 1000 行，看起来在工作」，而每天新增比 1000 多时永远追不上。
    const { db, raw } = memoryDb()
    const insert = raw.transaction(() => {
      for (let index = 0; index < 2_500; index += 1) history(raw, 200, `p${index}`)
    })
    insert()
    expect(await pruneAggregates(db, 180, NOW)).toBe(2_500)
    expect(historyCount(raw)).toBe(0)
  })

  test('事件只删已派发的旧行，未派发旧行与截止边界都保留', async () => {
    const { db, raw } = memoryDb()
    observed(raw, 179, true, 2) // 保留
    observed(raw, 180, true) // `received_at < cutoff`：保留
    const oldDispatched = observed(raw, 181, true, 2) // 事件与两条账本都删
    observed(raw, 181, false, 0) // 没派发：留给补扫，也没有消费账本
    const oldUndispatched = Number((raw.query(
      'SELECT id FROM iot_observed_event WHERE rule_dispatched_at IS NULL',
    ).get() as { id: number }).id)
    expect(await pruneAggregates(db, 180, NOW)).toBe(1)
    expect(observedCount(raw)).toBe(3)
    expect(consumeCount(raw)).toBe(3)
    expect(raw.query('SELECT id FROM iot_observed_event WHERE id = ?').get(oldDispatched)).toBeNull()
    expect(raw.query('SELECT id FROM iot_observed_event WHERE id = ?').get(oldUndispatched)).not.toBeNull()
  })

  test('事件跨多批删到底，并同步清理所有规则版本的账本', async () => {
    const { db, raw } = memoryDb()
    raw.transaction(() => {
      for (let index = 0; index < 1_200; index += 1) observed(raw, 200, true, 1)
    })()
    expect(observedCount(raw)).toBe(1_200)
    expect(await pruneAggregates(db, 180, NOW)).toBe(1_200)
    expect(observedCount(raw)).toBe(0)
    expect(consumeCount(raw)).toBe(0)
  })

  test('上一轮删账本失败留下的孤儿会在下一轮清掉', async () => {
    const { db, raw } = memoryDb()
    raw.run(
      `INSERT INTO iot_rule_event_consume(
         observed_event_id, rule_version_id, state, consumed_at, updated_at
       ) VALUES (99991, 1, 'COMPLETED', ?, ?)`,
      [NOW - 200 * DAY, NOW - 200 * DAY],
    )
    expect(consumeCount(raw)).toBe(1)
    expect(await pruneAggregates(db, 180, NOW)).toBe(0)
    expect(consumeCount(raw)).toBe(0)
  })

  test('清理是幂等的：再跑一轮删 0 行', async () => {
    const { db, raw } = memoryDb()
    history(raw, 200)
    expect(await pruneAggregates(db, 180, NOW)).toBe(1)
    expect(await pruneAggregates(db, 180, NOW)).toBe(0)
  })

  test('保留天数越界直接抛：0 天会让截止时间落在现在，等于删光', async () => {
    // Kotlin `require(retentionDays in 1..3650)`。这个边界放过去的后果
    // 不是「少清理」，是「一次清空所有历史」。
    const { db } = memoryDb()
    await expect(pruneAggregates(db, 0, NOW)).rejects.toThrow('保留天数须在 1 到 3650 之间')
    await expect(pruneAggregates(db, 3_651, NOW)).rejects.toThrow('保留天数须在 1 到 3650 之间')
    await expect(pruneAggregates(db, 1.5, NOW)).rejects.toThrow('保留天数须在 1 到 3650 之间')
  })
})

describe('保留期循环（Kotlin `AggregateRetentionStarter` 的等价物）', () => {
  test('首轮立即执行，不用等一个清理间隔', async () => {
    // 「先等再跑」会让刚部署完想看清理结果的人等 6 小时，而 Kotlin 是
    // `while (isActive) { prune(); delay() }`。
    const { db, raw } = memoryDb()
    history(raw, 200)
    const handle = startRetention(db, { retentionDays: 180, sweepIntervalMillis: 60_000, now: () => NOW })
    const deadline = Date.now() + 2_000
    while (handle.runs() === 0 && Date.now() < deadline) await Bun.sleep(10)
    await handle.dispose()
    expect(handle.runs()).toBe(1)
    expect(historyCount(raw)).toBe(0)
  })

  test('dispose 不干等一个清理间隔', async () => {
    // 间隔设成 1 小时：如果 dispose 只是置位而没唤醒等待，这条会挂满 1 小时
    // （用例超时）。Kotlin 靠协程作用域取消，这里靠显式唤醒。
    const { db } = memoryDb()
    const handle = startRetention(db, { sweepIntervalMillis: 60 * 60 * 1000, now: () => NOW })
    const started = Date.now()
    await handle.dispose()
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  test('单轮失败不终止循环，下一轮照常跑并恢复', async () => {
    // 清理失败的原因通常是权限或表结构；它修好之后循环应当自己恢复。
    // 断言两件事而不是一件：失败**记成 error**（运维按级别筛得到），
    // 且下一轮真的成功（`runs` 只在成功那轮 +1）。
    const { db } = memoryDb()
    const logs: { level: string; message: string }[] = []
    let calls = 0
    const flaky: RetentionDb = {
      dialect: () => 'sqlite',
      client: () => ({
        rawSql: async (text: string, params?: readonly unknown[]) => {
          calls += 1
          if (calls === 1) throw new Error('database is locked')
          return await db.client().rawSql(text, params)
        },
      }) as never,
      query: async (text, params) => {
        return await db.query(text, params)
      },
    }
    const handle = startRetention(flaky, {
      sweepIntervalMillis: 20,
      now: () => NOW,
      log: (level, message) => logs.push({ level, message }),
    })
    const deadline = Date.now() + 3_000
    while (handle.runs() === 0 && Date.now() < deadline) await Bun.sleep(10)
    await handle.dispose()
    expect(logs).toContainEqual({ level: 'error', message: '运行期数据保留期清理失败' })
    expect(logs).toContainEqual({ level: 'info', message: '运行期数据保留期清理完成' })
    expect(handle.runs()).toBeGreaterThanOrEqual(1)
  })

  test('缺省保留天数是 180 天（Kotlin `IotRuntimeConfigSpi` 的默认值）', () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(180)
  })
})

describe('PG 分支的语句形状', () => {
  /**
   * PG 分支没法在这里连真库（用例只跑 SQLite），但它有两处**只在 PG 上错**的写法：
   * `?` 占位符与 `DELETE ... AND id IN (…)` 的绑定顺序。用记账的假连接把
   * 「翻译成 `$n`」与「先时间后 id」这两点钉住 —— 剩下那半（分区名正则、
   * `month >= cutoffMonth` 保留边界月）是纯函数，也在下面验。
   */
  function recording(): { db: RetentionDb; statements: { text: string; params: readonly unknown[] }[] } {
    const statements: { text: string; params: readonly unknown[] }[] = []
    let outboxSelects = 0
    let observedSelects = 0
    const respond = async <T = readonly unknown[]>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<T[]> => {
      statements.push({ text, params })
      // 第一次问分区列表时给两个：一个过期月、一个边界月。
      if (text.includes('pg_inherits')) {
        const rows: unknown[][] = [['iot_aggregate_telemetry_202401'], ['iot_aggregate_telemetry_202611']]
        recordRawSqlMeta(rows, { rowCount: rows.length, columns: ['name'] })
        return rows as T[]
      }
      if (text.startsWith('SELECT id FROM iot_observed_event')) {
        const rows: unknown[][] = observedSelects++ === 0 ? [['9007199254740993']] : []
        recordRawSqlMeta(rows, { rowCount: rows.length, columns: ['id'] })
        return rows as T[]
      }
      if (text.startsWith('SELECT c.observed_event_id FROM iot_rule_event_consume')) {
        const rows: unknown[][] = []
        recordRawSqlMeta(rows, { rowCount: 0, columns: ['observed_event_id'] })
        return rows as T[]
      }
      if (text.startsWith('SELECT id FROM iot_alarm_event_outbox')) {
        const rows: unknown[][] = outboxSelects++ === 0 ? [[1]] : []
        recordRawSqlMeta(rows, { rowCount: rows.length, columns: ['id'] })
        return rows as T[]
      }
      const rows: unknown[][] = []
      recordRawSqlMeta(rows, { rowCount: /^\s*(SELECT|WITH)/i.test(text) ? 0 : 1, columns: [] })
      return rows as T[]
    }
    return {
      statements,
      db: {
        dialect: () => 'postgres',
        // 生产清理只走 `client().rawSql()`；`query` 仍保留以满足收窄后的端口类型。
        client: () => ({ rawSql: respond }) as never,
        query: (async () => ({ rows: [], rowCount: 0 })) as never,
      },
    }
  }

  test('占位符翻成 $n，且删除语句里截止时间在 id 列表之前', async () => {
    const { db, statements } = recording()
    await pruneAggregates(db, 30, NOW)

    const drop = statements.find((item) => item.text.startsWith('DROP TABLE'))
    // 边界月（202611 ≥ cutoff 月）不丢，只丢 202401。
    expect(drop?.text).toBe('DROP TABLE IF EXISTS "iot_aggregate_telemetry_202401"')

    const selectStatements = statements.filter((item) => item.text.startsWith('SELECT id FROM iot_alarm_event_outbox'))
    expect(selectStatements.length).toBeGreaterThan(0)
    for (const statement of selectStatements) {
      // 截止条件必须下推到选择批次的 SQL；否则前 1000 条未过期行会让
      // DELETE 删 0 行并提前停止，后面的过期行永远轮不到。
      expect(statement.text).toMatch(/^SELECT id FROM iot_alarm_event_outbox WHERE created_at < \$1 ORDER BY id LIMIT 1000$/)
      expect(statement.params).toEqual([new Date(NOW - 30 * DAY).toISOString()])
    }

    const deleteStatements = statements.filter((item) => item.text.startsWith('DELETE'))
    expect(deleteStatements.length).toBeGreaterThan(0)
    for (const statement of deleteStatements) {
      // `?` 全部翻成 `$n`：PG 不认 `?`。
      expect(statement.text).not.toContain('?')
    }
    for (const statement of deleteStatements.filter((item) => item.text.includes('iot_alarm_event_outbox'))) {
      // 第一个绑定值是截止时间（ISO），第二个才是 id。
      expect(statement.text).toMatch(/created_at < \$1 AND id IN \(\$2\)/)
      expect(statement.params[0]).toBe(new Date(NOW - 30 * DAY).toISOString())
      expect(statement.params[1]).toBe(1)
    }

    const eventSelect = statements.find((item) => item.text.startsWith('SELECT id FROM iot_observed_event'))
    expect(eventSelect?.text).toContain('rule_dispatched_at IS NOT NULL')
    expect(eventSelect?.text).toMatch(/received_at < \$1 ORDER BY id LIMIT 1000$/)
    const eventDelete = statements.find((item) => item.text.startsWith('DELETE FROM iot_observed_event'))
    expect(eventDelete?.text).toBe('DELETE FROM iot_observed_event WHERE id IN ($1)')
    expect(eventDelete?.params).toEqual(['9007199254740993'])
    const ledgerDelete = statements.find(
      (item) => item.text.startsWith('DELETE FROM iot_rule_event_consume') && item.params.length === 1,
    )
    expect(ledgerDelete?.text).toBe('DELETE FROM iot_rule_event_consume WHERE observed_event_id IN ($1)')
    expect(ledgerDelete?.params).toEqual(['9007199254740993'])
  })
})
