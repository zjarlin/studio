/**
 * `/iot/alarm-lifecycle/detail` 的 PG 方言回归。
 *
 * 曾经的 500：生命周期事件查询直接用了 `idEqualsParam()`，产出 `?::bigint`
 * 却没经过 `d.sql()` 改写，PG 驱动收到带 `?` 的 SQL 直接报错。SQLite 单测
 * 用 `?` 占位符所以一直绿，必须在这里显式按 numbered 方言断言。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { AlarmRepository } from '../backend/service/alarm-repository.ts'
import { fakeSqlClient } from './support/fake-db.ts'
import { subscribeAlarmEvents } from '../backend/socket-event-bus.ts'

const ALARM_ID = '2122953578135658496'

type Call = { readonly sql: string; readonly params: readonly unknown[] }

function fakePostgresDb(): { store: AlarmRepository; calls: Call[] } {
  const calls: Call[] = []
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    calls.push({ sql, params })
    if (sql.includes('FROM iot_alarm_lifecycle_event')) {
      return {
        rows: [{
          id: '91',
          event_type: 'STATE_CHANGE',
          from_state: null,
          to_state: 'ACTIVE',
          actor_id: null,
          note: null,
          occurred_at: new Date('2026-11-30T05:00:00.000Z'),
        }],
        rowCount: 1,
      }
    }
    if (sql.includes('FROM iot_notify_delivery')) {
      return {
        rows: [{
          id: '77',
          event_id: ALARM_ID,
          channel: 4,
          recipient: '1001',
          state: 'SENT',
          attempts: 1,
          sent_at: new Date('2026-11-30T05:01:00.000Z'),
          error: null,
          created_at: new Date('2026-11-30T05:00:01.000Z'),
        }],
        rowCount: 1,
      }
    }
    return {
      rows: [{
        id: ALARM_ID,
        alarm_status: 'ACTIVE',
        firing_since: new Date('2026-11-30T05:00:00.000Z'),
        clear_since: null,
        ack_by: null,
        ack_at: null,
        last_notified_at: null,
        recover_time: null,
      }],
      rowCount: 1,
    }
  }
  const client = fakeSqlClient(execute, 'numbered')
  const db = {
    connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
    query: execute,
    client: () => client,
    sql: client,
    transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
  }
  return { store: new AlarmRepository(db as never), calls }
}

describe('告警生命周期 detail：PG 方言', () => {
  test('三条查询都生成 $n 占位符，不再把裸 ? 交给 PG', async () => {
    const { store, calls } = fakePostgresDb()
    const detail = await store.detail(ALARM_ID)

    expect(calls).toHaveLength(3)
    for (const call of calls) {
      expect(call.sql).not.toContain('?')
    }

    const alarmSql = calls[0]!.sql
    expect(alarmSql).toContain('id = $1::bigint')
    expect(calls[0]!.params).toEqual([ALARM_ID])

    const eventSql = calls[1]!.sql
    expect(eventSql).toContain('alarm_id = $1::bigint')
    expect(eventSql).toContain('CAST(id AS TEXT) AS id')
    expect(calls[1]!.params).toEqual([ALARM_ID])

    const deliverySql = calls[2]!.sql
    expect(deliverySql).toContain('CAST(id AS TEXT) AS id')
    expect(calls[2]!.params).toEqual([ALARM_ID])

    expect(detail.alarmId).toBe(ALARM_ID)
    expect(detail.alarmStatus).toBe('ACTIVE')
    expect(detail.events[0]?.id).toBe('91')
    expect(detail.deliveries[0]?.id).toBe('77')
  })
})

describe('告警详情：PostgreSQL 无时区时间列', () => {
  /**
   * `recover_time` 在 PG 是 `timestamp without time zone`。`pg` 驱动会按 Node
   * 进程本地时区把它解析成 `Date`，而冻结 Kotlin（JVM UTC + JDBC）按 UTC
   * 墙钟解释。若直接读 `Date`，`TZ=Asia/Shanghai` 部署下恢复时间会早 8 小时。
   *
   * 断言两件事：SQL 用 `to_char` 投影 UTC 文本（不把 `Date` 交给 JS），
   * 以及同一份库值在三种进程时区下输出完全一致。
   */
  function recoverTimeDb(value: string): {
    store: AlarmRepository
    calls: Call[]
  } {
    const calls: Call[] = []
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      calls.push({ sql, params })
      if (sql.includes('FROM iot_alarm_lifecycle_event')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM iot_notify_delivery')) return { rows: [], rowCount: 0 }
      return {
        rows: [{
          id: ALARM_ID,
          alarm_status: 'RECOVERED',
          firing_since: new Date('2026-11-30T05:00:00.000Z'),
          clear_since: null,
          ack_by: null,
          ack_at: null,
          last_notified_at: null,
          recover_time: value,
        }],
        rowCount: 1,
      }
    }
    const client = fakeSqlClient(execute, 'numbered')
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: execute,
      client: () => client,
      sql: client,
      transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
    }
    return { store: new AlarmRepository(db as never), calls }
  }

  test('recover_time 用 to_char 投影，输出保留微秒的 Instant 形状', async () => {
    const { store, calls } = recoverTimeDb('2026-11-30 00:00:01.234567')
    const detail = await store.detail(ALARM_ID)
    expect(calls[0]!.sql).toContain("to_char(recover_time, 'YYYY-MM-DD HH24:MI:SS.US') AS recover_time")
    expect(calls[0]!.sql).not.toMatch(/SELECT[^;]*,\s*recover_time\s*,/)
    expect(detail.recoverTime).toBe('2026-11-30T00:00:01.234567Z')
    // 生命周期列是 TIMESTAMPTZ，仍按绝对时刻输出。
    expect(detail.firingSince).toBe('2026-11-30T05:00:00.000Z')
  })

  test('输出与进程时区无关', async () => {
    const previous = process.env.TZ
    try {
      for (const zone of ['UTC', 'Asia/Shanghai', 'America/New_York']) {
        process.env.TZ = zone
        const { store } = recoverTimeDb('2026-11-30 00:00:01.234567')
        expect((await store.detail(ALARM_ID)).recoverTime).toBe('2026-11-30T00:00:01.234567Z')
      }
    } finally {
      if (previous === undefined) delete process.env.TZ
      else process.env.TZ = previous
    }
  })

  test('忘记 to_char 投影、直接把 Date 交给出口会明确失败', async () => {
    // `pg` 把无时区 timestamp 解析成 Date 时已带上进程时区偏移，无法还原墙钟。
    // 这里模拟「有人把 recover_time 改回裸列」的回归，要求响亮失败而不是静默偏 8 小时。
    const calls: Call[] = []
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      calls.push({ sql, params })
      if (sql.includes('FROM iot_alarm_lifecycle_event')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM iot_notify_delivery')) return { rows: [], rowCount: 0 }
      return {
        rows: [{
          id: ALARM_ID,
          alarm_status: 'RECOVERED',
          firing_since: null,
          clear_since: null,
          ack_by: null,
          ack_at: null,
          last_notified_at: null,
          recover_time: new Date('2026-11-30T00:10:01.234Z'),
        }],
        rowCount: 1,
      }
    }
    const client = fakeSqlClient(execute, 'numbered')
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: execute,
      client: () => client,
      sql: client,
      transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
    }
    const store = new AlarmRepository(db as never)
    await expect(store.detail(ALARM_ID)).rejects.toThrow('timestampText')
  })

  test('整毫秒给 3 位、整秒不带小数', async () => {
    for (const [value, expected] of [
      ['2026-11-30 00:00:01.234', '2026-11-30T00:00:01.234Z'],
      ['2026-11-30 00:00:01.000000', '2026-11-30T00:00:01Z'],
      ['2026-11-30 00:00:01.200000', '2026-11-30T00:00:01.200Z'],
    ] as const) {
      const { store } = recoverTimeDb(value)
      expect((await store.detail(ALARM_ID)).recoverTime).toBe(expected)
    }
  })
})

describe('告警生命周期三态流转', () => {
  function fakeLifecycleDb(currentState: string | null): { store: AlarmRepository; calls: Call[] } {
    const calls: Call[] = []
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      calls.push({ sql, params })
      if (sql.includes('FROM iot_fault_alarm')) {
        return { rows: [{ alarm_status: currentState }], rowCount: 1 }
      }
      return { rows: [], rowCount: 1 }
    }
    const client = fakeSqlClient(execute, 'numbered')
    const db = {
      connection: () => ({
        dialect: 'postgres' as const,
        placeholder: 'numbered' as const,
        transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
      }),
      query: execute,
      client: () => client,
      sql: client,
    }
    return { store: new AlarmRepository(db as never), calls }
  }

  test('recover 记录 from_state，唯一状态列 alarm_status 写 RECOVERED', async () => {
    const { store, calls } = fakeLifecycleDb('ACTIVE')
    expect(await store.recover(ALARM_ID, '1001')).toBe(true)

    const update = calls.find((call) => call.sql.includes('UPDATE iot_fault_alarm'))!
    expect(update.sql).toContain('alarm_status=$1')
    expect(update.sql).toContain('recover_time=')
    expect(update.sql).toContain('AND alarm_status = $3')
    expect(update.params).toEqual(['RECOVERED', ALARM_ID, 'ACTIVE'])

    const event = calls.find((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))!
    expect(event.sql).toContain('from_state')
    expect(event.params).toEqual([ALARM_ID, 'MANUAL_RECOVER', 'ACTIVE', 'RECOVERED', '1001', null])
  })

  test('acknowledge 写 ACKNOWLEDGED 且带上 ack_by/ack_at', async () => {
    const { store, calls } = fakeLifecycleDb('ACTIVE')
    expect(await store.acknowledge(ALARM_ID, '1001')).toBe(true)

    const update = calls.find((call) => call.sql.includes('UPDATE iot_fault_alarm'))!
    expect(update.sql).toContain('alarm_status=$1')
    expect(update.sql).toContain('ack_at=')
    expect(update.sql).toContain('AND alarm_status = $4')
    expect(update.params).toEqual(['ACKNOWLEDGED', '1001', ALARM_ID, 'ACTIVE'])

    const event = calls.find((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))!
    expect(event.params).toEqual([ALARM_ID, 'ACK', 'ACTIVE', 'ACKNOWLEDGED', '1001', null])
  })

  test('已恢复告警不能被确认回退为 ACKNOWLEDGED', async () => {
    const { store, calls } = fakeLifecycleDb('RECOVERED')
    expect(await store.acknowledge(ALARM_ID, '1001')).toBe(false)
    expect(calls.some((call) => call.sql.includes('UPDATE iot_fault_alarm'))).toBe(false)
    expect(calls.some((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))).toBe(false)
  })

  test('ACKNOWLEDGED 可以继续恢复到 RECOVERED，轨迹从真实旧态出发', async () => {
    const { store, calls } = fakeLifecycleDb('ACKNOWLEDGED')
    expect(await store.recover(ALARM_ID, '1001')).toBe(true)

    const read = calls.find((call) => call.sql.includes('SELECT alarm_status'))!
    expect(read.sql).toContain('FOR UPDATE')
    const event = calls.find((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))!
    expect(event.params).toEqual([ALARM_ID, 'MANUAL_RECOVER', 'ACKNOWLEDGED', 'RECOVERED', '1001', null])
  })

  test('已是 RECOVERED 时重复恢复不再产生事件', async () => {
    const { store, calls } = fakeLifecycleDb('RECOVERED')
    expect(await store.recover(ALARM_ID, '1001')).toBe(false)
    expect(calls.some((call) => call.sql.includes('UPDATE iot_fault_alarm'))).toBe(false)
    expect(calls.some((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))).toBe(false)
  })

  test('确认/恢复实时事件携带当前租户，不被 Hub 当成全局广播', async () => {
    const events: Array<{ readonly tenantId?: string | null }> = []
    const stop = subscribeAlarmEvents((event) => events.push(event))
    try {
      const acknowledged = fakeLifecycleDb('ACTIVE').store
      expect(await acknowledged.acknowledge(ALARM_ID, '1001', '2002')).toBe(true)
      expect(events.at(-1)?.tenantId).toBe('2002')

      const recovered = fakeLifecycleDb('ACKNOWLEDGED').store
      expect(await recovered.recover(ALARM_ID, '1001', '2003')).toBe(true)
      expect(events.at(-1)?.tenantId).toBe('2003')
    } finally {
      stop()
    }
  })

  test('旧 process 入口按精确租户更新并广播租户事件', async () => {
    const { store, calls } = fakeLifecycleDb('ACTIVE')
    const events: Array<{ readonly tenantId?: string | null }> = []
    const stop = subscribeAlarmEvents((event) => events.push(event))
    try {
      expect(await store.process('1', '处理完成', '1001', '2002')).toBe(true)
      const update = calls.find((call) => call.sql.includes('UPDATE iot_fault_alarm'))!
      expect(update.sql).toContain('tenant_id')
      // 绑定按 b.add() 登记顺序编号：WHERE 的 id/租户先于 SET 的描述/操作人。
      expect(update.params).toEqual(['1', '2002', '处理完成', '1001'])
      expect(events.at(-1)?.tenantId).toBe('2002')
    } finally {
      stop()
    }
  })
})

describe('告警生命周期 detail：租户隔离', () => {
  /**
   * 旧 JVM `AlarmLifecycleQueries.detail` 的判据（`4c2d826a` 版源码）：
   * 访问租户存在时追加 `AND (tenant_id IS NULL OR tenant_id=?)`。
   * TS 迁移曾漏掉这一条，导致按告警 id 可读别的租户的详情与轨迹。
   *
   * 用 `bun:sqlite` 跑真实 SQL，而不是断言 SQL 片段：占位符改写、CAST
   * 与 NULL 的三值语义都要一起证明。
   */
  function memoryDb(): Database {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE iot_fault_alarm (
        id INTEGER PRIMARY KEY, tenant_id BIGINT, alarm_status TEXT,
        firing_since TIMESTAMP, clear_since TIMESTAMP, ack_by INTEGER, ack_at TIMESTAMP,
        last_notified_at TIMESTAMP, recover_time TIMESTAMP, update_time TIMESTAMP
      );
      CREATE TABLE iot_alarm_lifecycle_event (
        id INTEGER PRIMARY KEY, tenant_id BIGINT, alarm_id INTEGER, event_type TEXT,
        from_state TEXT, to_state TEXT, actor_id INTEGER, note TEXT, occurred_at TIMESTAMP
      );
      CREATE TABLE iot_notify_delivery (
        id INTEGER PRIMARY KEY, tenant_id INTEGER, event_id TEXT, channel INTEGER,
        recipient TEXT, state TEXT, attempts INTEGER, sent_at TIMESTAMP, error TEXT,
        created_at TIMESTAMP
      );
    `)
    return db
  }

  function repository(db: Database): AlarmRepository {
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      const statement = db.prepare(sql)
      // 写语句没有返回行，`all()` 给空数组；rowCount 必须按 changes() 取，
      // 否则「本租户确认成功」这条断言永远看到 0，而真实库已经改了行。
      const rows = sql.trimStart().toUpperCase().startsWith('SELECT')
        ? statement.all(...(params as never[]))
        : []
      if (!sql.trimStart().toUpperCase().startsWith('SELECT')) statement.run(...(params as never[]))
      const changed = db.query('SELECT changes() AS n').get() as { n: number }
      return { rows: rows as Record<string, unknown>[], rowCount: changed.n }
    }
    const client = fakeSqlClient(execute, 'positional')
    const grm = {
      connection: () => ({
        dialect: 'sqlite' as const,
        placeholder: 'positional' as const,
        transaction: async <T>(fn: (session: { sql: typeof client }) => Promise<T>): Promise<T> => await fn({ sql: client }),
      }),
      query: execute,
      client: () => client,
      sql: client,
    }
    return new AlarmRepository(grm as never)
  }

  /** 同一告警 id 下，三种租户归属各一行；轨迹与回执只挂在别的租户那行。 */
  function seededDb(): Database {
    const db = memoryDb()
    db.exec(`
      INSERT INTO iot_fault_alarm (id, tenant_id, alarm_status) VALUES
        (1, 2002, 'ACTIVE'), (2, 3000, 'ACTIVE'), (3, NULL, 'ACTIVE');
      INSERT INTO iot_alarm_lifecycle_event (id, tenant_id, alarm_id, event_type, from_state, to_state, occurred_at)
        VALUES (11, 2002, 1, 'STATE_CHANGE', NULL, 'ACTIVE', '2026-11-30 05:00:00'),
               (22, 3000, 2, 'STATE_CHANGE', NULL, 'ACTIVE', '2026-11-30 05:00:00'),
               (33, NULL, 3, 'STATE_CHANGE', NULL, 'ACTIVE', '2026-11-30 05:00:00');
      INSERT INTO iot_notify_delivery (id, tenant_id, event_id, channel, state, attempts)
        VALUES (111, 2002, '1', 4, 'SENT', 1),
               (222, 3000, '2', 4, 'SENT', 1);
    `)
    return db
  }

  test('本租户的告警可见，轨迹与回执一并返回', async () => {
    const detail = await repository(seededDb()).detail('1', '2002')
    expect(detail.alarmId).toBe('1')
    expect(detail.alarmStatus).toBe('ACTIVE')
    expect(detail.events.map((event) => event.id)).toEqual(['11'])
    expect(detail.deliveries.map((receipt) => receipt.id)).toEqual(['111'])
  })

  test('别的租户的告警必须当成不存在：不返回状态，也不泄漏轨迹与回执', async () => {
    const detail = await repository(seededDb()).detail('2', '2002')
    expect(detail).toEqual({ alarmId: '2', events: [], deliveries: [] })
  })

  test('tenant_id 为 NULL 的历史告警对任何访问租户可见（与 JVM 一致）', async () => {
    const detail = await repository(seededDb()).detail('3', '2002')
    expect(detail.alarmStatus).toBe('ACTIVE')
    expect(detail.events.map((event) => event.id)).toEqual(['33'])
  })

  test('访问租户为空时不加租户条件（单租户部署）', async () => {
    const detail = await repository(seededDb()).detail('2', null)
    expect(detail.alarmStatus).toBe('ACTIVE')
    expect(detail.events.map((event) => event.id)).toEqual(['22'])
  })

  test('确认别的租户的告警返回 false，且不改状态、不写轨迹', async () => {
    const db = seededDb()
    const store = repository(db)
    expect(await store.acknowledge('2', '1001', '2002')).toBe(false)
    const row = db.query('SELECT alarm_status FROM iot_fault_alarm WHERE id = 2').get() as { alarm_status: string }
    expect(row.alarm_status).toBe('ACTIVE')
    expect((db.query('SELECT COUNT(*) AS n FROM iot_alarm_lifecycle_event WHERE alarm_id = 2').get() as { n: number }).n)
      .toBe(1)
  })

  test('恢复别的租户的告警返回 false，且不改状态、不写轨迹', async () => {
    const db = seededDb()
    const store = repository(db)
    expect(await store.recover('2', '1001', '2002')).toBe(false)
    const row = db.query('SELECT alarm_status FROM iot_fault_alarm WHERE id = 2').get() as { alarm_status: string }
    expect(row.alarm_status).toBe('ACTIVE')
    expect((db.query('SELECT COUNT(*) AS n FROM iot_alarm_lifecycle_event WHERE alarm_id = 2').get() as { n: number }).n)
      .toBe(1)
  })

  test('本租户仍可确认与恢复，NULL 租户历史行也可操作（与 detail 同一口径）', async () => {
    const db = seededDb()
    const store = repository(db)
    expect(await store.acknowledge('1', '1001', '2002')).toBe(true)
    expect(await store.acknowledge('3', '1001', '2002')).toBe(true)
    const tenantOne = db.query('SELECT alarm_status FROM iot_fault_alarm WHERE id = 1').get() as { alarm_status: string }
    const nullTenant = db.query('SELECT alarm_status FROM iot_fault_alarm WHERE id = 3').get() as { alarm_status: string }
    expect(tenantOne.alarm_status).toBe('ACKNOWLEDGED')
    expect(nullTenant.alarm_status).toBe('ACKNOWLEDGED')
  })

  test('写侧访问租户为空时不加租户条件（单租户部署）', async () => {
    const db = seededDb()
    const store = repository(db)
    expect(await store.recover('2', '1001', null)).toBe(true)
    const row = db.query('SELECT alarm_status FROM iot_fault_alarm WHERE id = 2').get() as { alarm_status: string }
    expect(row.alarm_status).toBe('RECOVERED')
  })

  test('19 位租户号按十进制字符串比较，不经过 Number', async () => {
    const db = memoryDb()
    db.exec(`
      INSERT INTO iot_fault_alarm (id, tenant_id, alarm_status)
        VALUES (9, 9007199254740993, 'ACTIVE'), (10, 9007199254740992, 'ACTIVE');
    `)
    const detail = await repository(db).detail('9', '9007199254740993')
    expect(detail.alarmStatus).toBe('ACTIVE')
    const other = await repository(db).detail('10', '9007199254740993')
    expect(other.alarmStatus).toBeUndefined()
  })
})

describe('告警记录分页', () => {
  /**
   * `/iot/fault-alarm/page` **不再**是本包的手写实现（2026-12-03 交回
   * `system-contract-crud` 的契约内核），所以这里不再有「手写 SQL 里有没有
   * `a.alarm_status`」这条断言 —— 那个字段由契约 `MODEL:iotFaultAlarm` 的
   * `properties` 决定，投影清单在 `contract-rows.ts` 的 `IOT_FAULT_ALARM` 里。
   *
   * 交回的理由是手写版三处与 JVM 不符（`pageSize` 上限 100、`deleted = 0`、
   * 无租户条件），逐条实测记在 `alarm-controller.ts` 的文件头。
   * 契约侧的分页与投影判据由 `system-contract-crud/tests` 覆盖；
   * 本条用例保留在这里是为了让「本包不管分页」这件事有一个显式的落点。
   */
  test('分页已交回契约内核，本包不再持有该实现', () => {
    expect(typeof (AlarmRepository.prototype as unknown as Record<string, unknown>).page).toBe('undefined')
  })
})
