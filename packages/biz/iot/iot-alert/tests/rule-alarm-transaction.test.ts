/**
 * 告警创建的事务边界。
 *
 * 审计发现的两种缺陷都要在这里被钉住：
 *
 * 1. 活动告警检查曾在事务外、告警插入另开事务 → 两个不同 eventId 并发执行
 *    同时读到「无活动告警」，各插一行，留下两条 ACTIVE。这里用一个模拟 PostgreSQL
 *    读已提交语义的假 DB：事务级 advisory lock 做成按锁键排队的互斥，检查走事务
 *    会话（看得到别的事务已提交的行），因此只有修好「锁在检查前、检查在事务内」
 *    才能只落一条告警。
 * 2. outbox 曾在事务提交后才写 → append 失败留下已提交的告警。这里用一个真实的
 *    SQLite 事务（BEGIN/COMMIT/ROLLBACK），让 outbox 抛错，断言告警与生命周期
 *    都没有提交，也没有广播或通知。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { subscribeAlarmEvents } from '../backend/socket-event-bus.ts'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import type { RuleDsl } from '../shared/index.ts'
import { ruleTestSqlClient } from './support/rule-sql-client.ts'

type Row = Record<string, unknown>
type Session = { readonly sql: ReturnType<typeof ruleTestSqlClient> }

const dsl: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'status_alarm',
  name: '设备离线告警',
  scope: { rootFact: 'device' },
  when: {
    type: 'CONDITION',
    source: 'device',
    predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'OFFLINE' },
  },
  then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
  triggerModes: ['MANUAL'],
  testSamples: [],
}

const DEVICE_ID = '2001'
const NODE_ID = '3001'
// 19 位租户号：任何 Number() 中转都会把它舍成 9023372036854776000。
const TENANT_ID = '9023372036854775807'

function alarmRowCount(raw: Database): number {
  const row = raw.query('SELECT COUNT(*) AS n FROM iot_fault_alarm').get() as { readonly n?: unknown } | null
  return Number(row?.n ?? 0)
}

function lifecycleCount(raw: Database): number {
  const row = raw.query('SELECT COUNT(*) AS n FROM iot_alarm_lifecycle_event').get() as { readonly n?: unknown } | null
  return Number(row?.n ?? 0)
}

/**
 * 真实 SQLite 事务夹具：`session.sql.rawSql` 与池上查询都落在同一个库上，
 * ROLLBACK 会真的撤掉已经写入的告警行与生命周期行。
 */
function sqliteHarness(options: {
  readonly outboxThrows?: boolean
  readonly eventId?: string
} = {}) {
  const raw = new Database(':memory:')
  raw.exec(`
    CREATE TABLE iot_device (
      id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
      tenant_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_node (
      id INTEGER PRIMARY KEY, source_type TEXT, source_id INTEGER,
      archived INTEGER NOT NULL DEFAULT 0, tenant_id INTEGER
    );
    CREATE TABLE iot_aggregate_latest (
      device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
      PRIMARY KEY(device_node_id, identifier)
    );
    CREATE TABLE base_node_relation (
      from_node_id INTEGER NOT NULL, to_node_id INTEGER NOT NULL, relation TEXT NOT NULL
    );
    CREATE TABLE iot_product (
      id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE iot_fault_alarm (
      id INTEGER PRIMARY KEY, create_time INTEGER, update_time INTEGER, tenant_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0, alarm_content TEXT, alarm_level TEXT,
      alarm_status TEXT, alarm_time INTEGER, alarm_type TEXT, metric_code TEXT,
      metric_name TEXT, metric_value TEXT, process_status TEXT, rule_code TEXT,
      rule_name TEXT, threshold_value TEXT, trigger_source TEXT, device_id INTEGER,
      firing_since INTEGER, dedup_key TEXT
    );
    CREATE TABLE iot_alarm_lifecycle_event (
      tenant_id INTEGER, alarm_id INTEGER, event_type TEXT, from_state TEXT,
      to_state TEXT, note TEXT, occurred_at INTEGER
    );
    INSERT INTO iot_device(id, name, device_key, status, device_status, tenant_id, deleted)
      VALUES (${DEVICE_ID}, '1号泵', 'PUMP-001', 1, 'OFFLINE', ${TENANT_ID}, 0);
    INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
      VALUES (${NODE_ID}, 'iot_device', ${DEVICE_ID}, 0, ${TENANT_ID});
  `)

  const transactionQueries: Array<{ readonly sql: string; readonly params: readonly unknown[] }> = []
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const statement = raw.prepare(sql)
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...(params as never[]))
      return { rows: [] as Row[], rowCount: result.changes }
    }
    const rows = statement.all(...(params as never[])) as Row[]
    return { rows, rowCount: rows.length }
  }
  const db = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async <T>(work: (session: Session) => Promise<T>): Promise<T> => {
        raw.exec('BEGIN')
        try {
          const value = await work({
            sql: ruleTestSqlClient('positional', (sql, params) => {
              transactionQueries.push({ sql, params })
              return execute(sql, params)
            }),
          })
          raw.exec('COMMIT')
          return value
        } catch (error) {
          raw.exec('ROLLBACK')
          throw error
        }
      },
    }),
    client: () => ruleTestSqlClient('positional', execute),
  }

  const outboxEvents: Row[] = []
  const outbox = {
    appendInSession: async (_session: unknown, event: Row): Promise<string> => {
      if (options.outboxThrows === true) throw new Error('outbox unavailable')
      outboxEvents.push(event)
      return options.eventId ?? '901'
    },
  }
  const notifications: Row[] = []
  const executions: Row[] = []
  const notification = {
    dispatch: async (event: Row): Promise<void> => {
      notifications.push(event)
    },
  }
  const store = {
    version: async () => ({
      id: 'v1',
      ruleCode: dsl.ruleCode,
      name: dsl.name,
      dsl,
      tenantId: TENANT_ID,
    }),
    updateEpisode: async () => ({ id: '77' }),
    saveExecution: async (input: Row) => {
      executions.push(input)
      return input
    },
  }
  const service = new RuleEngineService(
    db as never,
    {} as never,
    store as never,
    outbox as never,
    notification as never,
  )
  return { service, raw, transactionQueries, outboxEvents, notifications, executions }
}

describe('告警创建与 outbox 的事务边界', () => {
  test('outbox 抛错时告警与生命周期都不提交，也不广播、不派发通知', async () => {
    const h = sqliteHarness({ outboxThrows: true })
    const emitted: Row[] = []
    const stop = subscribeAlarmEvents((event) => emitted.push(event as unknown as Row))
    try {
      await expect(h.service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL', tenantId: TENANT_ID }))
        .rejects.toThrow('outbox unavailable')
      expect(alarmRowCount(h.raw)).toBe(0)
      expect(lifecycleCount(h.raw)).toBe(0)
      expect(emitted).toHaveLength(0)
      expect(h.notifications).toHaveLength(0)
    } finally {
      stop()
      h.raw.close()
    }
  })

  test('outbox 与告警同事务提交后只广播一次，实时帧带 outbox 游标', async () => {
    const h = sqliteHarness({ eventId: '777' })
    const emitted: Row[] = []
    const stop = subscribeAlarmEvents((event) => emitted.push(event as unknown as Row))
    try {
      const result = await h.service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL', tenantId: TENANT_ID })
      expect(result.alarmsCreated).toBe(1)
      expect(alarmRowCount(h.raw)).toBe(1)
      expect(lifecycleCount(h.raw)).toBe(1)

      const alarm = h.raw.query('SELECT alarm_status, rule_code, device_id FROM iot_fault_alarm').get() as Row | null
      expect(alarm).toEqual({ alarm_status: 'ACTIVE', rule_code: 'status_alarm', device_id: 2001 })
      const lifecycle = h.raw.query('SELECT event_type, to_state FROM iot_alarm_lifecycle_event').get() as Row | null
      expect(lifecycle).toEqual({ event_type: 'STATE_CHANGE', to_state: 'ACTIVE' })

      expect(h.outboxEvents).toHaveLength(1)
      expect(h.outboxEvents[0]?.type).toBe('iot.fault-alarm.created')
      expect(emitted).toHaveLength(1)
      const payload = emitted[0]?.payload as Row | undefined
      expect(String(payload?.eventId)).toBe('777')
      expect(payload?.alarmId).toBe((h.outboxEvents[0]?.payload as Row | undefined)?.alarmId)
      expect(h.notifications).toHaveLength(1)
      expect(h.executions).toHaveLength(1)
      expect(h.executions[0]?.episodeId).toBe('77')
      expect(h.executions[0]?.evaluatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

      // SQLite 不应发送 PostgreSQL 的 advisory lock 语句。
      expect(h.transactionQueries.some((query) => query.sql.includes('pg_advisory_xact_lock'))).toBe(false)
    } finally {
      stop()
      h.raw.close()
    }
  })
})

/**
 * 模拟 PostgreSQL 的假库：
 *
 * - `pg_advisory_xact_lock` 按锁键排队，事务提交后才放行下一个事务（事务级锁）；
 * - `COUNT` 读「已提交 + 本事务已写」的行（读已提交，语句级可见）；
 * - 事务提交把本事务写入合并进全局；回滚直接丢弃。
 *
 * 这样两个并发 `run()` 的先后完全由锁决定，能证伪「检查在事务外」的实现。
 */
function pgHarness() {
  interface AlarmRow extends Row {
    readonly tenantId: string | null
    readonly rule_code: string
    readonly device_id: string
    readonly alarm_status: string
  }
  interface Tx {
    readonly alarms: AlarmRow[]
    readonly lifecycle: Row[]
    readonly held: Array<() => void>
  }

  const alarms: AlarmRow[] = []
  const lifecycle: Row[] = []
  const acquiredKeys: string[] = []
  const poolWrites: string[] = []
  const tails = new Map<string, Promise<unknown>>()

  async function acquire(key: string): Promise<() => void> {
    const previous = tails.get(key) ?? Promise.resolve()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    tails.set(key, previous.then(() => gate))
    await previous
    return release
  }

  function visibleAlarms(tx?: Tx): AlarmRow[] {
    return tx === undefined ? alarms : [...alarms, ...tx.alarms]
  }

  async function interpret(
    sql: string,
    params: readonly unknown[],
    tx: Tx | undefined,
  ): Promise<{ rows: Row[]; rowCount: number }> {
    if (sql.includes('pg_advisory_xact_lock')) {
      const key = String(params[0])
      acquiredKeys.push(key)
      // 事务外的锁没有意义；出现即视为缺陷。
      if (tx === undefined) throw new Error('advisory lock outside transaction')
      const release = await acquire(key)
      tx.held.push(release)
      return { rows: [], rowCount: 0 }
    }
    if (sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm')) {
      if (!tx?.held.length) throw new Error('active alarm read without transaction lock')
      const [ruleCode, deviceId] = params
      const tenant = params.length > 2 ? String(params[2]) : null
      const rows = visibleAlarms(tx).filter((row) =>
        row.rule_code === ruleCode
        && row.device_id === String(deviceId)
        && row.tenantId === tenant
        && (row.alarm_status === 'ACTIVE' || row.alarm_status === 'ACKNOWLEDGED'))
      return { rows: [{ n: rows.length }], rowCount: 1 }
    }
    if (sql.includes('INSERT INTO iot_fault_alarm')) {
      const row: AlarmRow = {
        id: String(params[0]),
        tenantId: params[1] === null || params[1] === undefined ? null : String(params[1]),
        rule_code: String(params[7]),
        device_id: String(params[10]),
        alarm_status: 'ACTIVE',
      }
      if (tx === undefined) poolWrites.push('iot_fault_alarm')
      else tx.alarms.push(row)
      return { rows: [], rowCount: 1 }
    }
    if (sql.includes('INSERT INTO iot_alarm_lifecycle_event')) {
      const row = { tenant_id: params[0], alarm_id: String(params[1]), event_type: 'STATE_CHANGE' }
      if (tx === undefined) poolWrites.push('iot_alarm_lifecycle_event')
      else tx.lifecycle.push(row)
      return { rows: [], rowCount: 1 }
    }
    if (sql.includes('FROM iot_device d')) {
      return {
        rows: [{
          device_id: DEVICE_ID,
          name: '1号泵',
          device_key: 'PUMP-001',
          status: 0,
          tenant_id: TENANT_ID,
          node_id: NODE_ID,
        }],
        rowCount: 1,
      }
    }
    return { rows: [], rowCount: 0 }
  }

  const db = {
    connection: () => ({
      dialect: 'postgres' as const,
      placeholder: 'numbered' as const,
      transaction: async <T>(work: (session: Session) => Promise<T>): Promise<T> => {
        const tx: Tx = { alarms: [], lifecycle: [], held: [] }
        try {
          const value = await work({ sql: ruleTestSqlClient('numbered', (sql, params) => interpret(sql, params, tx)) })
          // 先提交再放锁：下一个等待者读到的一定是本事务已提交的行。
          alarms.push(...tx.alarms)
          lifecycle.push(...tx.lifecycle)
          for (const release of tx.held) release()
          return value
        } catch (error) {
          for (const release of tx.held) release()
          throw error
        }
      },
    }),
    client: () => ruleTestSqlClient('numbered', (sql, params) => interpret(sql, params, undefined)),
  }

  const outboxEvents: Row[] = []
  const notifications: Row[] = []
  const executions: Row[] = []
  const outbox = {
    appendInSession: async (_session: unknown, event: Row): Promise<string> => {
      outboxEvents.push(event)
      return String(700 + outboxEvents.length)
    },
  }
  const notification = {
    dispatch: async (event: Row): Promise<void> => {
      notifications.push(event)
    },
  }
  const store = {
    version: async () => ({ id: 'v1', ruleCode: dsl.ruleCode, name: dsl.name, dsl, tenantId: TENANT_ID }),
    updateEpisode: async () => ({ id: '77' }),
    saveExecution: async (input: Row) => {
      executions.push(input)
      return input
    },
  }
  const service = new RuleEngineService(
    db as never,
    {} as never,
    store as never,
    outbox as never,
    notification as never,
  )
  return { service, alarms, lifecycle, acquiredKeys, poolWrites, outboxEvents, notifications, executions }
}

describe('PostgreSQL 并发创建同规则同设备的告警', () => {
  test('两个并发执行（不同上游 eventId）只留一条 ACTIVE，且锁键保留 19 位租户原文', async () => {
    const h = pgHarness()
    const emitted: Row[] = []
    const stop = subscribeAlarmEvents((event) => emitted.push(event as unknown as Row))
    try {
      const [first, second] = await Promise.all([
        h.service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL', tenantId: TENANT_ID }),
        h.service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL', tenantId: TENANT_ID }),
      ])
      expect(first.alarmsCreated + second.alarmsCreated).toBe(1)
      expect(h.alarms).toHaveLength(1)
      expect(h.lifecycle).toHaveLength(1)
      expect(h.outboxEvents).toHaveLength(1)
      expect(emitted).toHaveLength(1)
      expect(h.notifications).toHaveLength(1)
      // 两条并发执行都必须正确关联 episode，而不是只有先提交的那条有引用。
      expect(h.executions).toHaveLength(2)
      expect(h.executions.every((execution) => execution.episodeId === '77')).toBe(true)
      // 池上直接写告警/生命周期说明事务边界又破了。
      expect(h.poolWrites).toEqual([])

      // 两个事务都要先取锁，且键完全一致：不同键会各自为政、留下两条告警。
      expect(h.acquiredKeys).toHaveLength(2)
      const firstKey = JSON.parse(h.acquiredKeys[0] as string) as unknown[]
      const secondKey = JSON.parse(h.acquiredKeys[1] as string) as unknown[]
      expect(firstKey).toEqual(['iot.alarm', TENANT_ID, 'status_alarm', DEVICE_ID])
      expect(secondKey).toEqual(firstKey)
      // 19 位租户号必须原样进锁键，不能被 Number() 舍成 ...776000。
      expect((firstKey[1] as string).endsWith('807')).toBe(true)
    } finally {
      stop()
    }
  })
})
