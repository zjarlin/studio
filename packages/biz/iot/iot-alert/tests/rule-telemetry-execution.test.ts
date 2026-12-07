/**
 * 规则执行链路回归：catalog 里的物模型属性必须在 run 时能取到真实遥测值。
 *
 * 以前 loadContexts 只查 iot_device 的本体字段，规则即使用了目录里的字段也永远
 * 求值为 false；这里用 fake DB 走完 catalog → compiler → run，断言遥测进入 facts。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { subscribeAlarmEvents } from '../backend/socket-event-bus.ts'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import type { RuleDsl } from '../shared/index.ts'

type Row = Record<string, unknown>

const dsl: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'temp_high',
  name: '温度过高',
  scope: { rootFact: 'device' },
  when: {
    type: 'CONDITION',
    source: 'device',
    predicate: { type: 'CONDITION', left: 'device.telemetry.temperature', operator: 'GT', right: 80 },
  },
  then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
  triggerModes: ['SCHEDULE'],
  testSamples: [],
}

/**
 * 告警写侧的真 SQLite 表形状（只取 `createAlarm()` 会触碰的列）。
 *
 * 断言要落在真实 INSERT/UPDATE 上，而不是只看绑定参数，因此不用空桩；两处
 * 真 SQLite 夹具共用同一份 DDL，避免一边补了列、另一边还按旧形状通过。
 */
const ALARM_SQLITE_DDL = `
  CREATE TABLE iot_fault_alarm (
    id INTEGER PRIMARY KEY,
    create_time INTEGER,
    update_time INTEGER,
    tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0,
    alarm_content TEXT,
    alarm_level TEXT,
    alarm_status TEXT,
    alarm_time INTEGER,
    alarm_type TEXT,
    metric_code TEXT,
    metric_name TEXT,
    metric_value TEXT,
    process_status TEXT,
    rule_code TEXT,
    rule_name TEXT,
    threshold_value TEXT,
    trigger_source TEXT,
    device_id INTEGER,
    firing_since INTEGER,
    dedup_key TEXT
  );
  CREATE TABLE iot_alarm_lifecycle_event (
    tenant_id INTEGER,
    alarm_id INTEGER,
    event_type TEXT,
    from_state TEXT,
    to_state TEXT,
    note TEXT,
    occurred_at INTEGER
  );
  CREATE TABLE platform_alarm_event_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT,
    payload TEXT,
    created_at INTEGER
  );
`

function harness(value: string, activeAlarmId?: string, dslOverride?: RuleDsl, history: readonly string[] = []): {
  service: RuleEngineService
  captured: Array<{ readonly facts: Row; readonly matched: boolean }>
  seen: string[]
  seenParams: ReadonlyArray<readonly unknown[]>
  transactionQueries: Array<{ readonly sql: string; readonly params: readonly unknown[] }>
  outboxEvents: Row[]
  emittedEvents: Row[]
  stop: () => void
} {
  const seen: string[] = []
  const seenParams: unknown[][] = []
  const transactionQueries: Array<{ sql: string; params: readonly unknown[] }> = []
  const outboxEvents: Row[] = []
  const emittedEvents: Row[] = []
  const stop = subscribeAlarmEvents((event) => emittedEvents.push(event as unknown as Row))
  const captured: Array<{ readonly facts: Row; readonly matched: boolean }> = []
  const document = JSON.stringify({
    properties: { temperature: { title: '温度', type: 'number' } },
    events: { alarm: { title: '报警', data: { Severity: { type: 'integer' } } } },
  })
  const db = {
    connection: () => ({
      dialect: 'postgres' as const,
      placeholder: 'numbered' as const,
      transaction: async (work: (session: { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }) => Promise<void>) =>
        await work({
          query: async (sql: string, params: readonly unknown[] = []) => {
            transactionQueries.push({ sql, params })
            // 活动告警检查现在必须走事务会话；池上再出现这条 COUNT 就是缺陷。
            if (sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm')) {
              return { rows: [{ n: 0 }], rowCount: 1 }
            }
            return { rows: [], rowCount: 1 }
          },
        }),
    }),
    query: async (sql: string, params: readonly unknown[] = []) => {
      seen.push(sql)
      seenParams.push([...params])
      if (sql.includes('FROM iot_fault_alarm')) {
        return {
          rows: activeAlarmId === undefined ? [] : [{ id: activeAlarmId, alarm_status: 'ACTIVE' }],
          rowCount: activeAlarmId === undefined ? 0 : 1,
        }
      }
      if (sql.includes('JOIN iot_model_document') && sql.includes('COMPONENT')) return { rows: [], rowCount: 0 }
      if (sql.includes('JOIN iot_model_document')) {
        return { rows: [{ node_id: '1001', document }], rowCount: 1 }
      }
      // 历史窗口按时间倒序返回；同一 identifier 可能有多条，由服务保留首条。
      if (sql.includes('FROM iot_aggregate_telemetry l')) {
        return {
          rows: history.map((sample) => ({ node_id: '3001', identifier: 'temperature', value: sample })),
          rowCount: history.length,
        }
      }
      if (sql.includes('FROM iot_aggregate_latest l')) {
        if (sql.includes('WHERE')) {
          return { rows: [{ node_id: '3001', identifier: 'temperature', value }], rowCount: 1 }
        }
        return { rows: [], rowCount: 0 }
      }
      if (sql.includes('JOIN iot_product')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM iot_device d')) {
        return {
          rows: [{ device_id: '2001', name: '1号泵', status: 1, product_id: '1001', node_id: '3001' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const activeDsl = dslOverride ?? dsl
  const store = {
    version: async () => ({ id: 'v1', ruleCode: activeDsl.ruleCode, name: activeDsl.name, dsl: activeDsl }),
    saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
      captured.push({ facts: input.facts, matched: input.matched })
      return input
    },
  }
  const outbox = {
    appendInSession: async (_session: unknown, event: Row) => {
      outboxEvents.push(event)
      return '502'
    },
  }
  const notification = { dispatch: async () => undefined }
  const service = new RuleEngineService(db as never, {} as never, store as never, outbox as never, notification as never)
  return { service, captured, seen, seenParams, transactionQueries, outboxEvents, emittedEvents, stop }
}

describe('规则执行：动态物模型字段取真实遥测值', () => {
  test('未给时间窗时 run 读 iot_aggregate_latest 当前值，未越阈值不建告警', async () => {
    const { service, captured, seen } = harness('60')
    const result = await service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE' })

    for (const sql of seen) expect(sql).not.toContain('?')
    expect(result.alarmsCreated).toBe(0)
    expect(captured).toHaveLength(1)
    expect(captured[0]?.matched).toBe(false)
    expect(captured[0]?.facts['device.telemetry.temperature']).toBe(60)
    expect(captured[0]?.facts['device.name']).toBe('1号泵')

    const deviceSql = seen.find((sql) => sql.includes('FROM iot_device d'))
    expect(deviceSql).toContain('CAST(d.id AS TEXT)')
    expect(deviceSql).not.toContain('CAST(device_id AS TEXT)')
    // 目录侧也会读 iot_aggregate_latest；用执行路径独有的节点列别名收窄选择器。
    const latestSql = seen.find((sql) => sql.includes('l.device_node_id') && !sql.includes('JOIN iot_node'))
    expect(latestSql).toContain('IN ($')
  })

  test('遥测越阈值时命中；PostgreSQL 先取事务级锁，再在事务内用 $1/$2 做幂等检查', async () => {
    const h = harness('95')
    const result = await h.service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE' })
    expect(h.captured[0]?.matched).toBe(true)
    expect(result.executions).toHaveLength(1)

    // 幂等检查与告警插入必须在同一事务会话里；池上再出现这条 COUNT 就是缺陷回归。
    expect(h.seen.some((sql) => sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm'))).toBe(false)
    const lockIndex = h.transactionQueries.findIndex((query) => query.sql.includes('pg_advisory_xact_lock'))
    const countIndex = h.transactionQueries.findIndex((query) => query.sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm'))
    expect(lockIndex).toBeGreaterThan(-1)
    expect(countIndex).toBeGreaterThan(lockIndex)
    const lockSql = h.transactionQueries[lockIndex]?.sql ?? ''
    expect(lockSql).toContain('hashtextextended($1,0)')
    const lockKey = h.transactionQueries[lockIndex]?.params[0]
    expect(typeof lockKey).toBe('string')
    expect(JSON.parse(String(lockKey))).toEqual(['iot.alarm', null, 'temp_high', '2001'])
    const countSql = h.transactionQueries[countIndex]?.sql ?? ''
    expect(countSql).toContain('rule_code = $1')
    expect(countSql).toContain('device_id = $2')
    expect([...(h.transactionQueries[countIndex]?.params ?? [])]).toEqual(['temp_high', '2001'])
  })
})

describe('时间窗回放读历史采样', () => {
  // 回放走 `/simulate` 同一条 MANUAL 入口，触发模式必须显式勾选。
  const replayDsl: RuleDsl = { ...dsl, triggerModes: ['MANUAL'] }

  test('给定 from/to 时读 iot_aggregate_telemetry，而不是当前 latest', async () => {
    // 历史倒序：窗口内该点位最后一条是 95，当前 latest 则是 60。
    const h = harness('60', undefined, replayDsl, ['95', '91'])
    const result = await h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
    })

    expect(result.alarmsCreated).toBe(1)
    expect(h.captured[0]?.matched).toBe(true)
    expect(h.captured[0]?.facts['device.telemetry.temperature']).toBe(95)

    const historical = h.seen.find((sql) => sql.includes('FROM iot_aggregate_telemetry l'))
    expect(historical).toBeDefined()
    expect(historical).toContain('l.sampled_at >= $')
    expect(historical).toContain('l.sampled_at < $')
    expect(historical).toContain('ORDER BY l.device_node_id, l.sampled_at DESC, l.id DESC')
    // 时间窗模式不得再回落到 current 表，否则「历史回放」会读到今天的值。
    expect(h.seen.some((sql) => sql.includes('FROM iot_aggregate_latest l')
      && !sql.includes('JOIN iot_node'))).toBe(false)
  })

  test('窗口带起止参数，半开区间不会跨窗取到窗外采样', async () => {
    const h = harness('60', undefined, replayDsl, [])
    await h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
    })

    const index = h.seen.findIndex((sql) => sql.includes('FROM iot_aggregate_telemetry l'))
    expect(index).toBeGreaterThan(-1)
    // 参数顺序：作用节点 → from → to；三个值都是绑定参数，不是拼串。
    const params = h.seenParams[index] ?? []
    expect(params).toHaveLength(3)
    expect(params[0]).toBe('3001')
    expect(params[1]).toBe('2026-01-01T00:00:00.000Z')
    expect(params[2]).toBe('2026-01-02T00:00:00.000Z')
  })

  test('历史采样里的 19 位整数仍然是十进制原文', async () => {
    const highPrecision: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: {
          type: 'CONDITION',
          left: 'device.telemetry.temperature',
          operator: 'GT',
          right: '9007199254740992',
        },
      },
      triggerModes: ['MANUAL'],
    }
    const h = harness('60', undefined, highPrecision, ['9007199254740993'])
    const result = await h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
    })

    expect(result.alarmsCreated).toBe(1)
    expect(h.captured[0]?.facts['device.telemetry.temperature']).toBe('9007199254740993')
  })

  test('只给一端或空区间直接拒绝，不静默回落到当前值', async () => {
    const { service } = harness('60', undefined, replayDsl)
    await expect(service.run({ versionId: 'v1', from: '2026-01-01T00:00:00Z', to: '', mode: 'MANUAL' }))
      .rejects.toThrow('模拟时间范围必须同时提供起止时间')
    await expect(service.run({ versionId: 'v1', from: '', to: '2026-01-02T00:00:00Z', mode: 'MANUAL' }))
      .rejects.toThrow('模拟时间范围必须同时提供起止时间')
    await expect(service.run({
      versionId: 'v1',
      from: '2026-01-02T00:00:00Z',
      to: '2026-01-01T00:00:00Z',
      mode: 'MANUAL',
    })).rejects.toThrow('模拟时间范围必须大于零')
    await expect(service.run({ versionId: 'v1', from: 'not-a-date', to: '2026-01-02T00:00:00Z', mode: 'MANUAL' }))
      .rejects.toThrow('模拟时间范围不是合法的 ISO 时间')
  })
})

describe('模拟查询契约', () => {
  const replayDsl: RuleDsl = { ...dsl, triggerModes: ['MANUAL'] }

  test('产品事实来源直接拒绝，不能用设备查询冒充产品聚合', async () => {
    const productDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_aggregate',
      name: '产品聚合',
      scope: { rootFact: 'product' },
      when: {
        type: 'AGGREGATE',
        source: 'product',
        window: { type: 'TUMBLING', duration: 'PT5M' },
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
        having: { metric: 'TOTAL_COUNT', operator: 'GT', value: 1 },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['MANUAL'],
      testSamples: [],
    }
    const h = harness('60', undefined, productDsl)
    const expected = '当前运行时尚未接入该事实来源，不能使用设备查询代替'
    await expect(h.service.simulate({
      dsl: productDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })).rejects.toThrow(expected)
    await expect(h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
    })).rejects.toThrow(expected)
  })

  test('模拟对象数只接受 1 到 10000 的整数，不再静默夹取', async () => {
    const h = harness('60', undefined, replayDsl)
    for (const limit of [0, 10_001, 1.5, Number.NaN]) {
      await expect(h.service.simulate({
        dsl: replayDsl,
        from: '2026-01-01T00:00:00Z',
        to: '2026-01-02T00:00:00Z',
        limit,
      })).rejects.toThrow('模拟对象数必须在 1 到 10000 之间')
    }
    await expect(h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
      limit: 0,
    })).rejects.toThrow('模拟对象数必须在 1 到 10000 之间')
  })

  test('上限按调用方传入值执行，不再夹到 200', async () => {
    const h = harness('60', undefined, replayDsl)
    await h.service.simulate({
      dsl: replayDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      limit: 1000,
    })
    const index = h.seen.findIndex((sql) => sql.includes('FROM iot_device d'))
    expect(index).toBeGreaterThan(-1)
    expect(h.seenParams[index]?.at(-1)).toBe(1000)
    expect(h.seen[index]).toContain('LIMIT $2')
  })

  test('simulate 返回窗口内实际读取的采样行数', async () => {
    const h = harness('60', undefined, replayDsl, ['95', '91', '80'])
    const result = await h.service.simulate({
      dsl: replayDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })
    expect(result.estimatedTelemetryPoints).toBe(3)
  })

  test('当前值模式不把 latest 快照算成历史采样', async () => {
    const h = harness('60', undefined, replayDsl)
    const result = await h.service.simulate({ dsl: replayDsl, from: '', to: '' })
    expect(result.estimatedTelemetryPoints).toBe(0)
  })
})

describe('告警写侧的数值原文', () => {
  test('命中条件后 metric_value / threshold_value 使用精确十进制，不经 Number() 舍入', async () => {
    // 事件载荷在 `iot-device` 里按十进制原文保留；19 位值超出双精度范围。
    const highPrecision: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: {
          type: 'CONDITION',
          left: 'device.event.alarm.Severity',
          operator: 'GT',
          right: '9007199254740992',
        },
      },
      triggerModes: ['EVENT'],
    }
    const h = harness('60', undefined, highPrecision)
    const result = await h.service.run({
      versionId: 'v1',
      from: '',
      to: '',
      mode: 'EVENT',
      facts: { 'device.event.alarm.Severity': '9007199254740993' },
    })
    expect(result.alarmsCreated).toBe(1)
    const insert = h.transactionQueries.find((query) => query.sql.includes('INSERT INTO iot_fault_alarm'))
    expect(insert).toBeDefined()
    // 列顺序：..., metric_name, metric_value, process_status, ... threshold_value, ...
    // 2026-12-02 的 TS 直译把两个值放在 result.facts 上读取，但 evaluator 只回顶层，
    // 结果两列恒为空串。这里直接锁绑定参数，防止再次退化成空值或双精度。
    expect(insert?.params).toContain('9007199254740993')
    expect(insert?.params).toContain('9007199254740992')
  })
})

describe('遥测最新值的数字化原文', () => {
  test('普通小数保持 number 形状，不因 JVM 的 20.0 写法改成字符串', async () => {
    const { service, captured } = harness('20.0')
    await service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE' })

    expect(captured[0]?.facts['device.telemetry.temperature']).toBe(20)
    expect(typeof captured[0]?.facts['device.telemetry.temperature']).toBe('number')
  })

  test('SQLite TEXT 里的 19 位整数进入 facts 与告警写入时仍是原文', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY,
        name TEXT,
        device_key TEXT,
        status INTEGER,
        product_id INTEGER,
        tenant_id INTEGER,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY,
        source_type TEXT,
        source_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0,
        tenant_id INTEGER
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL,
        to_node_id INTEGER NOT NULL,
        relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY,
        component_key TEXT,
        instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL,
        identifier TEXT NOT NULL,
        value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      ${ALARM_SQLITE_DDL}
      INSERT INTO iot_device(id, name, device_key, status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"integer"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '9007199254740993');
    `)
    const db = {
      connection: () => ({
        dialect: 'sqlite' as const,
        placeholder: 'positional' as const,
        transaction: async (work: (session: { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }) => Promise<void>) =>
          await work({
            query: async (sql: string, params: readonly unknown[] = []) => {
              const result = raw.query(sql).all(...(params as never[])) as Row[]
              return { rows: result, rowCount: result.length }
            },
          }),
      }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const result = raw.query(sql).all(...(params as never[])) as Row[]
        return { rows: result, rowCount: result.length }
      },
    }
    const captured: Array<{ readonly facts: Row; readonly matched: boolean }> = []
    const highPrecision: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: '9007199254740992' },
      },
      triggerModes: ['MANUAL'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: highPrecision.ruleCode, name: highPrecision.name, dsl: highPrecision }),
      saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
        captured.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '501' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL' })

      const alarm = raw.query('SELECT metric_value, threshold_value FROM iot_fault_alarm').get() as Row | null
      expect(result.alarmsCreated).toBe(1)
      expect(captured[0]?.matched).toBe(true)
      expect(captured[0]?.facts['device.telemetry.reading']).toBe('9007199254740993')
      expect(captured[0]?.facts.actualValue).toBe('9007199254740993')
      expect(captured[0]?.facts.expectedValue).toBe('9007199254740992')
      expect(alarm).toEqual({ metric_value: '9007199254740993', threshold_value: '9007199254740992' })
    } finally {
      raw.close()
    }
  })
})

describe('时间窗在真实 SQLite 上的过滤与取值', () => {
  test('只读 [from, to) 内最后一条采样，窗外与当前值都不参与', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER,
        product_id INTEGER, tenant_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY, source_type TEXT, source_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0, tenant_id INTEGER
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL, to_node_id INTEGER NOT NULL, relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY, component_key TEXT, instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      CREATE TABLE iot_aggregate_telemetry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sampled_at INTEGER NOT NULL, property_id INTEGER NOT NULL,
        device_node_id INTEGER NOT NULL, tenant_id INTEGER,
        configuration_revision TEXT NOT NULL, identifier TEXT NOT NULL,
        value TEXT, raw_value TEXT, quality TEXT NOT NULL,
        source_time INTEGER, error TEXT, provenance TEXT
      );
      INSERT INTO iot_device(id, name, device_key, status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"integer"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '60');
      ${ALARM_SQLITE_DDL}
    `)
    const insert = raw.prepare(
      `INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, `
      + `configuration_revision, identifier, value, quality) VALUES (?, 1, 100, 'r1', 'reading', ?, 'OK')`,
    )
    // 窗口 [T0, T1)：T0 后的两个采样，窗外两个都更晚。
    insert.run(Date.parse('2026-01-01T00:00:30Z'), '70')
    insert.run(Date.parse('2026-01-01T01:00:00Z'), '95')
    insert.run(Date.parse('2026-01-02T00:00:00Z'), '99')
    insert.run(Date.parse('2026-01-03T00:00:00Z'), '120')

    const db = {
      connection: () => ({
        dialect: 'sqlite' as const,
        placeholder: 'positional' as const,
        transaction: async (work: (session: { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }) => Promise<void>) =>
          await work({
            query: async (sql: string, params: readonly unknown[] = []) => {
              const result = raw.query(sql).all(...(params as never[])) as Row[]
              return { rows: result, rowCount: result.length }
            },
          }),
      }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const result = raw.query(sql).all(...(params as never[])) as Row[]
        return { rows: result, rowCount: result.length }
      },
    }
    const captured: Array<{ readonly facts: Row; readonly matched: boolean }> = []
    const replay: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: 90 },
      },
      triggerModes: ['MANUAL'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: replay.ruleCode, name: replay.name, dsl: replay }),
      saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
        captured.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '701' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({
        versionId: 'v1',
        from: '2026-01-01T00:00:00Z',
        to: '2026-01-02T00:00:00Z',
        mode: 'MANUAL',
      })
      // 窗口内最后一条是 95，应命中；窗外 99/120 与 latest 60 都不能参与。
      expect(result.alarmsCreated).toBe(1)
      expect(captured[0]?.matched).toBe(true)
      expect(captured[0]?.facts['device.telemetry.reading']).toBe(95)
    } finally {
      raw.close()
    }
  })
})

describe('事件事实覆盖（一次性）', () => {
  const eventDsl: RuleDsl = {
    dslVersion: '1.0',
    ruleCode: 'event_rule',
    name: '报警事件规则',
    scope: { rootFact: 'device' },
    when: {
      type: 'CONDITION',
      source: 'device',
      predicate: { type: 'CONDITION', left: 'device.event.alarm.Severity', operator: 'GT', right: 300 },
    },
    then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
    triggerModes: ['EVENT'],
    testSamples: [],
  }

  test('本次 run 的事件事实覆盖 latest；下一次普通 EVENT 不继承', async () => {
    const h = harness('60', undefined, eventDsl)
    const facts = { 'device.event.alarm': true, 'device.event.alarm.Severity': 500 }
    const input = { versionId: 'v1', from: '', to: '', mode: 'EVENT', nodeIds: ['3001'] } as const

    const first = await h.service.run({ ...input, facts })
    // 事件载荷 Severity=500 > 300，规则命中；设备 latest 里的 temperature=60 与条件无关。
    expect(first.executions[0]?.matched).toBe(true)
    expect(h.captured[0]?.facts).toMatchObject({
      'device.event.alarm': true,
      'device.event.alarm.Severity': 500,
      'device.telemetry.temperature': 60,
    })

    const second = await h.service.run(input)
    // 第二次没有事件覆盖：事件事实不应从任何 latest 表继承，条件求值为 null。
    expect(second.executions[0]?.matched).toBe(false)
    expect(h.captured[1]?.facts).not.toHaveProperty('device.event.alarm')
    expect(h.captured[1]?.facts).not.toHaveProperty('device.event.alarm.Severity')
    expect(h.captured[1]?.facts['device.telemetry.temperature']).toBe(60)
  })

  test('事件事实不写回 latest，也不改变遥测事实', async () => {
    const h = harness('60', undefined, eventDsl)
    await h.service.run({
      versionId: 'v1', from: '', to: '', mode: 'EVENT', nodeIds: ['3001'],
      facts: { 'device.event.alarm.Severity': 500 },
    })
    // 没有任何 INSERT 指向 iot_aggregate_latest；事件事实只是执行期覆盖。
    expect(h.transactionQueries.some((q) => q.sql.includes('iot_aggregate_latest'))).toBe(false)
  })
})

describe('规则回落自动恢复', () => {
  const input = { versionId: 'v1', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z', mode: 'SCHEDULE' } as const

  test('条件不再满足时把活动告警置 RECOVERED，并写轨迹与补发事件', async () => {
    const alarmId = '179619090328969023'
    const h = harness('60', alarmId)
    const result = await h.service.run(input)

    expect(result.alarmsCreated).toBe(0)
    expect(result.alarmsRecovered).toBe(1)
    const update = h.transactionQueries.find((q) => q.sql.includes('UPDATE iot_fault_alarm'))
    expect(update?.sql).toContain("alarm_status='RECOVERED'")
    expect(update?.sql).toContain('recover_time=')
    expect(update?.params).toEqual([alarmId])
    const lifecycle = h.transactionQueries.find((q) => q.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))
    expect(lifecycle?.sql).toContain("'AUTO_RECOVER'")
    expect(lifecycle?.sql).not.toContain('actor_id')
    expect(lifecycle?.params).toContain(alarmId)
    expect(h.outboxEvents).toHaveLength(1)
    expect(h.outboxEvents[0]?.type).toBe('iot.fault-alarm.recovered')
    expect((h.outboxEvents[0]?.payload as Row | undefined)?.ruleCode).toBe('temp_high')
  })

  test('没有活动告警时不产生恢复写入', async () => {
    const h = harness('60')
    const result = await h.service.run(input)
    expect(result.alarmsRecovered).toBe(0)
    expect(h.transactionQueries.some((q) => q.sql.includes('UPDATE iot_fault_alarm'))).toBe(false)
    expect(h.outboxEvents).toHaveLength(0)
  })
})

describe('告警事件稳定游标', () => {
  test('规则自动恢复：实时帧带 outbox 数字 eventId，刷新后回放帧可用同一游标去重', async () => {
    const input = { versionId: 'v1', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z', mode: 'SCHEDULE' } as const
    const alarmId = '179619090328969023'
    const h = harness('60', alarmId)
    try {
      await h.service.run(input)
      expect(h.emittedEvents).toHaveLength(1)
      const emitted = h.emittedEvents[0]
      expect(emitted?.type).toBe('iot.fault-alarm.recovered')
      expect(String((emitted?.payload as Row | undefined)?.eventId)).toBe('502')
    } finally {
      h.stop()
    }
  })
})
