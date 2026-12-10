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
    recover_time INTEGER,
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

function harness(
  value: string,
  activeAlarmId?: string,
  dslOverride?: RuleDsl,
  history: readonly string[] = [],
  fixture: {
    readonly devices?: readonly Row[]
    readonly products?: readonly Row[]
    /** 根设备查询按 SQL 里的 keyset 游标返回下一页，用于验证完整产品扫描。 */
    readonly pagedScan?: boolean
  } = {},
): {
  service: RuleEngineService
  captured: Array<{
    readonly facts: Row
    readonly matched: boolean
    readonly rootObjectId: string
    readonly rootObjectName: string
  }>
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
  const captured: Array<{
    readonly facts: Row
    readonly matched: boolean
    readonly rootObjectId: string
    readonly rootObjectName: string
  }> = []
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
        const limit = /LIMIT (\d+)/.exec(sql)?.[1]
        const rows = history.slice(0, limit === undefined ? history.length : Number(limit))
        return {
          rows: rows.map((sample) => ({ node_id: '3001', identifier: 'temperature', value: sample })),
          rowCount: rows.length,
        }
      }
      if (sql.includes('FROM iot_aggregate_latest l')) {
        if (sql.includes('WHERE')) {
          return { rows: [{ node_id: '3001', identifier: 'temperature', value }], rowCount: 1 }
        }
        return { rows: [], rowCount: 0 }
      }
      if (sql.includes('JOIN iot_product')) {
        // 产品关系查询的绑定参数只有本页图节点；按节点收窄，页数增加时不会
        // 把全部产品边重复返回给每一页。
        const wanted = new Set(params.map((value) => String(value)))
        const rows = (fixture.products ?? []).filter((row) => wanted.has(String(row.node_id)))
        return { rows, rowCount: rows.length }
      }
      if (sql.includes('FROM iot_device d')) {
        let rows = fixture.devices === undefined
          ? [{ device_id: '2001', name: '1号泵', status: 1, product_id: '1001', node_id: '3001' }]
          : [...fixture.devices]
        if (fixture.pagedScan === true) {
          const cursor = /d\.id > (?:CAST\(\$(\d+) AS INTEGER\)|\$(\d+)::bigint)/.exec(sql)
          const cursorIndex = cursor?.[1] ?? cursor?.[2]
          const after = cursorIndex === undefined ? '' : String(params[Number(cursorIndex) - 1] ?? '')
          const pageSize = Number(params.at(-1) ?? rows.length)
          rows = rows
            .filter((row) => after === '' || BigInt(String(row.device_id)) > BigInt(after))
            .slice(0, pageSize)
        }
        return { rows, rowCount: rows.length }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const activeDsl = dslOverride ?? dsl
  const store = {
    version: async () => ({ id: 'v1', ruleCode: activeDsl.ruleCode, name: activeDsl.name, dsl: activeDsl }),
    updateEpisode: async (_input: unknown) => null,
    saveExecution: async (input: {
      readonly facts: Row
      readonly matched: boolean
      readonly rootObjectId: string
      readonly rootObjectName: string
    }) => {
      captured.push({
        facts: input.facts,
        matched: input.matched,
        rootObjectId: input.rootObjectId,
        rootObjectName: input.rootObjectName,
      })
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
    expect(deviceSql).toContain('d.device_status AS status')
    expect(deviceSql).toContain('n.tenant_id IS NULL')
    expect(deviceSql).toContain('n.archived = FALSE')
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

  /**
   * 基线区间是运行期推导，不是编译器写死的常量。三条用例各钉住一种 kind 的
   * 区间端点；绑定参数顺序都是「作用节点 → 起点 → 终点」，与当前窗口一致。
   */
  const baselineDsl = (kind: 'PREVIOUS_PERIOD' | 'SAME_PERIOD_LAST_YEAR' | 'FIXED_PERIOD'): RuleDsl => ({
    ...dsl,
    when: {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'P1D' },
      predicate: { type: 'CONDITION', left: 'device.telemetry.temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_ABS', operator: 'GT', value: 0.2 },
      baseline: kind === 'FIXED_PERIOD'
        ? { kind, offset: 'P7D', aggregate: 'AVG' }
        : { kind, aggregate: 'AVG' },
    },
    triggerModes: ['MANUAL'],
  })

  test('基线与当前窗口分开查询，PREVIOUS_PERIOD 前移一个窗口长度', async () => {
    const h = harness('60', undefined, baselineDsl('PREVIOUS_PERIOD'), [])
    await h.service.run({
      versionId: 'v1',
      from: '2026-01-08T00:00:00Z',
      to: '2026-01-09T00:00:00Z',
      mode: 'MANUAL',
    })
    const indexes = h.seen
      .map((sql, index) => ({ sql, index }))
      .filter((entry) => entry.sql.includes('FROM iot_aggregate_telemetry l'))
    expect(indexes).toHaveLength(2)
    const baseline = indexes[1]
    expect(baseline?.sql).toContain('ORDER BY l.device_node_id, l.sampled_at ASC, l.id ASC')
    expect(h.seenParams[baseline?.index ?? -1]).toEqual([
      '3001',
      '2026-01-07T00:00:00.000Z',
      '2026-01-08T00:00:00.000Z',
    ])
  })

  test('历史采样查询带数据库侧 LIMIT，落在编译预算内且不低于 1000', async () => {
    // 一天窗口 → 编译预算 = 86400 秒，封顶 10000；两条历史查询都必须带同一上限。
    const h = harness('60', undefined, baselineDsl('PREVIOUS_PERIOD'), [])
    await h.service.simulate({
      dsl: baselineDsl('PREVIOUS_PERIOD'),
      from: '2026-01-08T00:00:00Z',
      to: '2026-01-09T00:00:00Z',
    })
    const history = h.seen
      .map((sql, index) => ({ sql, index }))
      .filter((entry) => entry.sql.includes('FROM iot_aggregate_telemetry l'))
    expect(history).toHaveLength(2)
    // 上限内联成安全整数，不能出现在绑定参数里：PG 的 `LIMIT $n` 会让参数
    // 推断成 unknown，sql.js 绑定整数也会退化成 double。
    for (const entry of history) expect(entry.sql).toContain('LIMIT 10000')
    expect(h.seenParams[history[0]!.index]).toHaveLength(3)
    expect(h.seenParams[history[1]!.index]).toHaveLength(3)
  })

  test('SAME_PERIOD_LAST_YEAR 两端各回退 365 天', async () => {
    const h = harness('60', undefined, baselineDsl('SAME_PERIOD_LAST_YEAR'), [])
    await h.service.run({
      versionId: 'v1',
      from: '2026-01-08T00:00:00Z',
      to: '2026-01-09T00:00:00Z',
      mode: 'MANUAL',
    })
    const indexes = h.seen
      .map((sql, index) => ({ sql, index }))
      .filter((entry) => entry.sql.includes('FROM iot_aggregate_telemetry l'))
    expect(h.seenParams[indexes[1]?.index ?? -1]).toEqual([
      '3001',
      '2025-01-08T00:00:00.000Z',
      '2025-01-09T00:00:00.000Z',
    ])
  })

  test('FIXED_PERIOD 按 offset 整体前移，当前值模式没有基线区间', async () => {
    const replay = harness('60', undefined, baselineDsl('FIXED_PERIOD'), [])
    await replay.service.run({
      versionId: 'v1',
      from: '2026-01-08T00:00:00Z',
      to: '2026-01-09T00:00:00Z',
      mode: 'MANUAL',
    })
    const indexes = replay.seen
      .map((sql, index) => ({ sql, index }))
      .filter((entry) => entry.sql.includes('FROM iot_aggregate_telemetry l'))
    expect(replay.seenParams[indexes[1]?.index ?? -1]).toEqual([
      '3001',
      '2026-01-01T00:00:00.000Z',
      '2026-01-02T00:00:00.000Z',
    ])

    // 当前值模式读 latest，不应再发基线历史查询；求值器会按“基线窗口缺少数据”拒绝触发。
    const current = harness('60', undefined, baselineDsl('FIXED_PERIOD'))
    await current.service.run({ versionId: 'v1', from: '', to: '', mode: 'MANUAL' })
    expect(current.seen.some((sql) => sql.includes('FROM iot_aggregate_telemetry l'))).toBe(false)
    expect(current.captured[0]?.matched).toBe(false)
    expect(current.captured[0]?.facts.baselineAvailable).toBe(false)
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

  test('产品根对象按产品分组求值，并以规则级 NULL 设备创建告警', async () => {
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
        having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['MANUAL'],
      testSamples: [],
    }
    const h = harness('60', undefined, productDsl, [], {
      devices: [
        { device_id: '2001', name: 'A-在线', status: 1, product_id: '1001', node_id: '3001' },
        { device_id: '2002', name: 'B-离线', status: 0, product_id: '1002', node_id: '3002' },
      ],
      products: [
        {
          node_id: '3001', product_node_id: '9001', product_id: '1001',
          product_name: '产品A', product_key: 'PRODUCT-A', category_name: '水泵',
        },
        {
          node_id: '3002', product_node_id: '9002', product_id: '1002',
          product_name: '产品B', product_key: 'PRODUCT-B', category_name: '水泵',
        },
      ],
    })
    const simulated = await h.service.simulate({
      dsl: productDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })
    expect(simulated.evaluatedObjects).toBe(2)
    expect(simulated.matchedObjects).toBe(1)
    expect(simulated.matchedNames).toEqual(['产品A'])

    const result = await h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
    })
    expect(result.alarmsCreated).toBe(1)
    expect(h.captured.map((item) => item.rootObjectId)).toEqual(['product:1001', 'product:1002'])
    expect(h.captured[0]?.rootObjectName).toBe('产品A')
    expect(h.captured[0]?.matched).toBe(true)
    expect(h.captured[0]?.facts['product.key']).toBe('PRODUCT-A')
    expect(h.captured[0]?.facts.memberCount).toBe(1)
    expect(h.captured[1]?.matched).toBe(false)
    const count = h.transactionQueries.find((item) => item.sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm'))
    expect(count?.sql).toContain('device_id IS NULL')
    const payload = h.outboxEvents[0]?.payload as Record<string, unknown> | undefined
    expect(payload?.deviceId).toBeNull()
  })

  test('产品规则超过 10000 个成员时按 keyset 扫描完整成员，不静默截断', async () => {
    const memberCount = 10_005
    const productDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_full_scan',
      name: '大产品完整扫描',
      scope: { rootFact: 'product' },
      when: {
        type: 'AGGREGATE',
        source: 'product',
        window: { type: 'TUMBLING', duration: 'PT5M' },
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
        having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.9 },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['MANUAL'],
      testSamples: [],
    }
    const devices = Array.from({ length: memberCount }, (_, index) => ({
      device_id: String(2_000_000_000_000n + BigInt(index)),
      name: `成员-${index}`,
      status: 1,
      product_id: '1001',
      node_id: String(3_000_000_000_000n + BigInt(index)),
    }))
    const products = devices.map((row) => ({
      node_id: row.node_id,
      product_node_id: '9001',
      product_id: '1001',
      product_name: '大产品',
      product_key: 'PRODUCT-LARGE',
      category_name: '水泵',
    }))
    const history = Array.from({ length: 600 }, () => '60')
    const h = harness('60', undefined, productDsl, history, {
      devices,
      products,
      pagedScan: true,
    })
    const simulated = await h.service.simulate({
      dsl: productDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      limit: 10_000,
    })

    expect(simulated.evaluatedObjects).toBe(1)
    expect(simulated.matchedObjects).toBe(1)
    expect(simulated.matchedNames).toEqual(['大产品'])
    expect(simulated.evidence[0]?.facts.totalCount).toBe(memberCount)
    expect(simulated.evidence[0]?.facts.matchedCount).toBe(memberCount)
    expect(h.seen.filter((sql) => sql.includes('FROM iot_aggregate_telemetry l'))).toHaveLength(2)
    expect(simulated.estimatedTelemetryPoints).toBe(1_000)
    const rootQueries = h.seen.filter((sql) => sql.includes('FROM iot_device d'))
    // 1000 × 10 + 5：第一页没有游标，后续页都必须带 `d.id >` keyset 条件。
    expect(rootQueries).toHaveLength(11)
    expect(rootQueries[1]).toContain('d.id > $')
    expect(rootQueries[1]).toContain('::bigint')

    // UI「立即执行」仍传 limit=50；产品生产执行必须忽略这个显示/模拟兜底，
    // 继续扫描完整成员，而不是把聚合分母缩成 50。
    const run = await h.service.run({
      versionId: 'v1',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      mode: 'MANUAL',
      limit: 50,
    })
    expect(run.alarmsCreated).toBe(1)
    expect(h.captured).toHaveLength(1)
    expect(h.captured[0]?.facts.totalCount).toBe(memberCount)
    expect(h.seen.filter((sql) => sql.includes('FROM iot_device d'))).toHaveLength(22)
  })

  test('产品根对象的单条件规则逐成员设备求值，可比较 product.* 事实', async () => {
    const conditionDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_condition',
      name: '产品成员条件',
      scope: { rootFact: 'product' },
      when: {
        type: 'CONDITION',
        source: 'product',
        predicate: { type: 'CONDITION', left: 'product.name', operator: 'EQ', right: '产品A' },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['MANUAL'],
      testSamples: [],
    }
    const h = harness('60', undefined, conditionDsl, [], {
      devices: [
        { device_id: '2001', name: 'A-成员', status: 1, product_id: '1001', node_id: '3001' },
        { device_id: '2002', name: 'B-成员', status: 1, product_id: '1002', node_id: '3002' },
      ],
      products: [
        {
          node_id: '3001', product_node_id: '9001', product_id: '1001',
          product_name: '产品A', product_key: 'PRODUCT-A', category_name: '水泵',
        },
        {
          node_id: '3002', product_node_id: '9002', product_id: '1002',
          product_name: '产品B', product_key: 'PRODUCT-B', category_name: '水泵',
        },
      ],
    })
    const simulated = await h.service.simulate({
      dsl: conditionDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })
    expect(simulated.evaluatedObjects).toBe(2)
    expect(simulated.matchedObjects).toBe(1)
    expect(simulated.matchedNames).toEqual(['A-成员'])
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

  test('未传 limit 时模拟默认扫描 1000 个对象', async () => {
    const h = harness('60', undefined, replayDsl)
    await h.service.simulate({
      dsl: replayDsl,
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })
    const index = h.seen.findIndex((sql) => sql.includes('FROM iot_device d'))
    expect(index).toBeGreaterThan(-1)
    // 冻结 Kotlin `RuleSimulationInput.limit` 默认 1000；旧 TS 的 50 会让
    // 模拟只看到前 50 台，页面却显示“完整回放”。
    expect(h.seenParams[index]?.at(-1)).toBe(1000)
  })

  test('未传 limit 时手动执行默认扫描 10000 个对象', async () => {
    const h = harness('60', undefined, replayDsl)
    await h.service.run({
      versionId: 'v1',
      from: '',
      to: '',
      mode: 'MANUAL',
    })
    const index = h.seen.findIndex((sql) => sql.includes('FROM iot_device d'))
    expect(index).toBeGreaterThan(-1)
    expect(h.seenParams[index]?.at(-1)).toBe(10000)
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
        device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL,
        identifier TEXT NOT NULL,
        value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      ${ALARM_SQLITE_DDL}
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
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
      updateEpisode: async (_input: unknown) => null,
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
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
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
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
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
      updateEpisode: async (_input: unknown) => null,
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

  test('差值规则按 FIXED_PERIOD 读取基线窗口并参与求值', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_component_instance (id INTEGER PRIMARY KEY, component_key TEXT, instance_key TEXT);
      CREATE TABLE iot_product (id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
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
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation) VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"integer"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value) VALUES (100, 'reading', '130');
      ${ALARM_SQLITE_DDL}
    `)
    const insert = raw.prepare(
      `INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, `
      + `configuration_revision, identifier, value, quality) VALUES (?, 1, 100, 'r1', 'reading', ?, 'OK')`,
    )
    // 当前窗口 [2026-01-08, 2026-01-09)：三条 130；基线窗口 [2026-01-01, 2026-01-02)：三条 100。
    insert.run(Date.parse('2026-01-08T00:00:00Z'), '130')
    insert.run(Date.parse('2026-01-08T12:00:00Z'), '130')
    insert.run(Date.parse('2026-01-08T23:59:59Z'), '130')
    insert.run(Date.parse('2026-01-01T00:00:00Z'), '100')
    insert.run(Date.parse('2026-01-01T12:00:00Z'), '100')
    insert.run(Date.parse('2026-01-01T23:59:59Z'), '100')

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
    const delta: RuleDsl = {
      ...dsl,
      when: {
        type: 'AGGREGATE',
        source: 'device',
        window: { type: 'TUMBLING', duration: 'P1D' },
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: 120 },
        having: { metric: 'DELTA_ABS', operator: 'GT', value: 0.2 },
        baseline: { kind: 'FIXED_PERIOD', offset: 'P7D', aggregate: 'AVG' },
      },
      triggerModes: ['MANUAL'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: delta.ruleCode, name: delta.name, dsl: delta }),
      updateEpisode: async (_input: unknown) => null,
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
        from: '2026-01-08T00:00:00Z',
        to: '2026-01-09T00:00:00Z',
        mode: 'MANUAL',
      })
      // 当前窗口三条 130 全部命中（比例 1）；基线窗口三条 100 全部不命中（比例 0）。
      // DELTA_ABS = 1 - 0 = 1 > 0.2，规则命中且写出 baseline facts。
      expect(result.alarmsCreated).toBe(1)
      expect(captured[0]?.matched).toBe(true)
      expect(captured[0]?.facts.baselineAvailable).toBe(true)
      expect(captured[0]?.facts.baselineRatio).toBe(0)
      expect(captured[0]?.facts.baselineKind).toBe('FIXED_PERIOD')
      // 当前窗口只应读到三条 130，基线窗口三条 100 不进当前 facts。
      expect(captured[0]?.facts['device.telemetry.reading']).toBe(130)
    } finally {
      raw.close()
    }
  })
})

describe('多设备集合聚合', () => {
  test('三台设备命中两台时 MATCH_RATIO 按整批作用对象求值，只写一条集合告警', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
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
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0),
               (2, '2号泵', 'PUMP-002', 1, 'ONLINE', 10, NULL, 0),
               (3, '3号泵', 'PUMP-003', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL),
               (200, 'iot_device', 2, 0, NULL),
               (300, 'iot_device', 3, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL'), (200, 10, 'MODEL'), (300, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"integer"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '130'), (200, 'reading', '140'), (300, 'reading', '60');
      ${ALARM_SQLITE_DDL}
    `)
    const insert = raw.prepare(
      `INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, `
      + `configuration_revision, identifier, value, quality) VALUES (?, 1, ?, 'r1', 'reading', ?, 'OK')`,
    )
    insert.run(Date.parse('2026-01-01T00:00:00Z'), 100, '130')
    insert.run(Date.parse('2026-01-01T00:00:00Z'), 200, '140')
    insert.run(Date.parse('2026-01-01T00:00:00Z'), 300, '60')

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
    const aggregateRule: RuleDsl = {
      ...dsl,
      ruleCode: 'plant_ratio',
      name: '全厂温度比例',
      when: {
        type: 'AGGREGATE',
        source: 'device',
        window: { type: 'TUMBLING', duration: 'PT5M' },
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: 120 },
        having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
      },
      triggerModes: ['MANUAL'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: aggregateRule.ruleCode, name: aggregateRule.name, dsl: aggregateRule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
        captured.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '801' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({
        versionId: 'v1',
        from: '2026-01-01T00:00:00Z',
        to: '2026-01-01T00:05:00Z',
        mode: 'MANUAL',
      })
      // 2/3 命中，集合级只产生一条执行记录与一条告警，而不是三台各一条。
      expect(captured).toHaveLength(1)
      expect(captured[0]?.matched).toBe(true)
      expect(captured[0]?.facts.matchedCount).toBe(2)
      expect(captured[0]?.facts.totalCount).toBe(3)
      expect(captured[0]?.facts.matchRatio).toBeCloseTo(2 / 3, 10)
      expect(result.alarmsCreated).toBe(1)
    } finally {
      raw.close()
    }
  })

  test('CONTINUOUS 窗口收集整段采样，样本完整才计入命中', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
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
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"integer"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '130');
      ${ALARM_SQLITE_DDL}
    `)
    const insert = raw.prepare(
      `INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, `
      + `configuration_revision, identifier, value, quality) VALUES (?, 1, 100, 'r1', 'reading', ?, 'OK')`,
    )
    // 5 分钟窗口内每 30 秒一条，共 11 条（含两端）；最后一条锚在 00:05。
    for (let step = 0; step <= 10; step += 1) {
      insert.run(Date.parse('2026-01-01T00:00:00Z') + step * 30_000, '130')
    }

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
    const continuousRule: RuleDsl = {
      ...dsl,
      ruleCode: 'continuous_ratio',
      name: '连续越限比例',
      when: {
        type: 'AGGREGATE',
        source: 'device',
        window: { type: 'CONTINUOUS', duration: 'PT5M' },
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: 120 },
        having: { metric: 'MATCH_RATIO', operator: 'GE', value: 1 },
      },
      triggerModes: ['MANUAL'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: continuousRule.ruleCode, name: continuousRule.name, dsl: continuousRule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
        captured.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '802' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({
        versionId: 'v1',
        from: '2026-01-01T00:00:00Z',
        to: '2026-01-01T00:06:00Z',
        mode: 'MANUAL',
      })
      expect(captured).toHaveLength(1)
      expect(captured[0]?.facts.matchedCount).toBe(1)
      expect(result.alarmsCreated).toBe(1)
    } finally {
      raw.close()
    }
  })
})

describe('EVENT 节点收窄与作用对象互斥', () => {
  test('事件节点不在规则作用对象内时不产生执行记录', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"number"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '95');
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
    const scoped: RuleDsl = {
      ...dsl,
      scope: { rootFact: 'device', targets: { productIds: [], deviceIds: ['9999'] } },
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.telemetry.reading', operator: 'GT', right: 90 },
      },
      triggerModes: ['EVENT'],
    }
    const saved: unknown[] = []
    const store = {
      version: async () => ({ id: 'v1', ruleCode: scoped.ruleCode, name: scoped.name, dsl: scoped }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: unknown) => {
        saved.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '603' } as never, { dispatch: async () => undefined } as never)
    try {
      const own = await service.run({
        versionId: 'v1', from: '', to: '', mode: 'EVENT', nodeIds: ['100'],
      })
      expect(own.executions).toEqual([])
      expect(saved).toEqual([])

      const miss = await service.run({
        versionId: 'v1', from: '', to: '', mode: 'EVENT', nodeIds: ['200'],
      })
      expect(miss.executions).toEqual([])
      expect(saved).toEqual([])
    } finally {
      raw.close()
    }
  })
})

describe('设备状态事实取连接状态而非启用状态', () => {
  test('status=1 但 device_status=OFFLINE 时规则看到 OFFLINE，NULL 与空串归 UNKNOWN', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '启用但掉线', 'PUMP-001', 1, 'OFFLINE', 10, NULL, 0),
               (2, '未知连接状态', 'PUMP-002', 0, NULL, 10, NULL, 0),
               (3, '空连接状态', 'PUMP-003', 1, '', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL), (101, 'iot_device', 2, 0, NULL),
               (102, 'iot_device', 3, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL'), (101, 10, 'MODEL'), (102, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"number"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '95'), (101, 'reading', '95'), (102, 'reading', '95');
      ${ALARM_SQLITE_DDL}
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
    const saved: Array<{ readonly facts: Row }> = []
    const statusRule: RuleDsl = {
      ...dsl,
      ruleCode: 'status_probe',
      name: '连接状态',
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'IS_NOT_NULL' },
      },
      triggerModes: ['SCHEDULE'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: statusRule.ruleCode, name: statusRule.name, dsl: statusRule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly facts: Row }) => {
        saved.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '604' } as never, { dispatch: async () => undefined } as never)
    try {
      await service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE', limit: 10 })
      const byName = new Map(saved.map((item) => [String(item.facts['device.name']), item.facts]))
      expect(byName.get('启用但掉线')?.['device.status']).toBe('OFFLINE')
      expect(byName.get('未知连接状态')?.['device.status']).toBe('UNKNOWN')
      expect(byName.get('空连接状态')?.['device.status']).toBe('UNKNOWN')
    } finally {
      raw.close()
    }
  })
})

describe('产品关系事实', () => {
  test('device.product.name / category 从 PRODUCT 边与产品分类表取值', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL), (200, 'iot_product', 10, 0, NULL),
               (300, 'iot_product_category', 50, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL'), (100, 200, 'PRODUCT'), (200, 300, 'CLASSIFIES');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"number"}}}');
      INSERT INTO iot_product(id, name, category_id) VALUES (10, '立式离心泵', 50);
      INSERT INTO iot_product_category(id, name) VALUES (50, '水泵');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '95');
      ${ALARM_SQLITE_DDL}
    `)
    const executeSql = (sql: string, params: readonly unknown[] = []) => {
      const statement = raw.prepare(sql)
      if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql) && !/\bRETURNING\b/i.test(sql)) {
        const result = statement.run(...(params as never[]))
        return { rows: [] as Row[], rowCount: result.changes }
      }
      const result = statement.all(...(params as never[])) as Row[]
      return { rows: result, rowCount: result.length }
    }
    const db = {
      connection: () => ({
        dialect: 'sqlite' as const,
        placeholder: 'positional' as const,
        transaction: async (work: (session: { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }) => Promise<void>) =>
          await work({
            query: async (sql: string, params: readonly unknown[] = []) => executeSql(sql, params),
          }),
      }),
      query: async (sql: string, params: readonly unknown[] = []) => executeSql(sql, params),
    }
    const saved: Array<{ readonly facts: Row }> = []
    const productRule: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.product.name', operator: 'EQ', right: '立式离心泵' },
      },
      triggerModes: ['SCHEDULE'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: productRule.ruleCode, name: productRule.name, dsl: productRule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly facts: Row }) => {
        saved.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '605' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE' })
      expect(result.alarmsCreated).toBe(1)
      expect(saved[0]?.facts['device.product.name']).toBe('立式离心泵')
      expect(saved[0]?.facts['device.product.category']).toBe('水泵')

      const aggregateRule: RuleDsl = {
        dslVersion: '1.0',
        ruleCode: 'product_real_sqlite',
        name: '产品聚合',
        scope: { rootFact: 'product' },
        when: {
          type: 'AGGREGATE',
          source: 'product',
          window: { type: 'TUMBLING', duration: 'PT5M' },
          predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
          having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
        },
        then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
        triggerModes: ['SCHEDULE'],
        testSamples: [],
      }
      const aggregateSaved: Array<{
        readonly facts: Row
        readonly rootObjectId: string
        readonly rootObjectName: string
      }> = []
      const aggregateStore = {
        version: async () => ({
          id: 'v2', ruleCode: aggregateRule.ruleCode, name: aggregateRule.name, dsl: aggregateRule,
        }),
        updateEpisode: async (_input: unknown) => null,
        saveExecution: async (input: {
          readonly facts: Row
          readonly rootObjectId: string
          readonly rootObjectName: string
        }) => {
          aggregateSaved.push(input)
          return input
        },
      }
      const aggregateService = new RuleEngineService(
        db as never,
        {} as never,
        aggregateStore as never,
        { appendInSession: async () => '606' } as never,
        { dispatch: async () => undefined } as never,
      )
      const aggregateResult = await aggregateService.run({
        versionId: 'v2', from: '', to: '', mode: 'SCHEDULE',
      })
      expect(aggregateResult.alarmsCreated).toBe(1)
      expect(aggregateSaved[0]?.rootObjectId).toBe('product:10')
      expect(aggregateSaved[0]?.rootObjectName).toBe('立式离心泵')
      const productAlarms = raw.query(
        `SELECT device_id FROM iot_fault_alarm
         WHERE rule_code = 'product_real_sqlite'`,
      ).all() as Row[]
      expect(productAlarms).toHaveLength(1)
      expect(productAlarms[0]?.device_id).toBeNull()

      raw.exec(`
        INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
          VALUES (2, '2号泵', 'PUMP-002', 1, 'ONLINE', 11, NULL, 0),
                 (3, '3号泵', 'PUMP-003', 1, 'OFFLINE', 10, NULL, 0);
        INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
          VALUES (101, 'iot_device', 2, 0, NULL),
                 (102, 'iot_device', 3, 0, NULL),
                 (201, 'iot_product', 11, 0, NULL);
        INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
          VALUES (101, 201, 'PRODUCT'), (102, 200, 'PRODUCT');
        INSERT INTO iot_product(id, name, product_key, category_id) VALUES (11, '卧式泵', 'PRODUCT-B', 50);
      `)

      const multiRule: RuleDsl = {
        ...aggregateRule,
        ruleCode: 'product_multi',
        name: '多产品聚合',
      }
      const multiSaved: Array<{ readonly rootObjectId: string; readonly matched: boolean }> = []
      const multiStore = {
        version: async () => ({ id: 'v3', ruleCode: multiRule.ruleCode, name: multiRule.name, dsl: multiRule }),
        updateEpisode: async (_input: unknown) => null,
        saveExecution: async (input: { readonly rootObjectId: string; readonly matched: boolean }) => {
          multiSaved.push(input)
          return input
        },
      }
      const multiService = new RuleEngineService(
        db as never,
        {} as never,
        multiStore as never,
        { appendInSession: async () => '607' } as never,
        { dispatch: async () => undefined } as never,
      )
      const multiFirst = await multiService.run({ versionId: 'v3', from: '', to: '', mode: 'SCHEDULE' })
      expect(multiFirst.alarmsCreated).toBe(2)
      expect(multiSaved.map((item) => item.rootObjectId).sort()).toEqual([
        'product:10', 'product:11',
      ])
      const scopedAlarms = raw.query(
        `SELECT dedup_key, alarm_status FROM iot_fault_alarm
         WHERE rule_code = 'product_multi' ORDER BY id`,
      ).all() as Array<{ readonly dedup_key: string; readonly alarm_status: string }>
      expect(scopedAlarms).toHaveLength(2)
      expect(scopedAlarms.map((row) => JSON.parse(row.dedup_key).scopeObjectId)).toEqual([
        'product:10', 'product:11',
      ])

      const product10Key = scopedAlarms[0]?.dedup_key
      if (product10Key === undefined) throw new Error('产品 10 缺少 dedup_key')
      const recoverable = raw.query(
        `SELECT id FROM iot_fault_alarm WHERE rule_code = 'product_multi'
         AND device_id IS NULL AND dedup_key = ? AND deleted = 0
         AND tenant_id IS NULL AND alarm_status = 'ACTIVE'`,
      ).get(product10Key) as Row | null
      expect(recoverable).not.toBeNull()
      raw.run("UPDATE iot_device SET device_status = 'OFFLINE' WHERE id = 1")
      const multiRecovered = await multiService.run({ versionId: 'v3', from: '', to: '', mode: 'SCHEDULE' })
      expect(multiRecovered.alarmsRecovered).toBe(1)
      const afterRecovery = raw.query(
        `SELECT dedup_key, alarm_status FROM iot_fault_alarm
         WHERE rule_code = 'product_multi' ORDER BY id`,
      ).all() as Array<{ readonly dedup_key: string; readonly alarm_status: string }>
      expect(afterRecovery.map((row) => [
        JSON.parse(row.dedup_key).scopeObjectId,
        row.alarm_status,
      ])).toEqual([
        ['product:10', 'RECOVERED'],
        ['product:11', 'ACTIVE'],
      ])

      const eventScopedRule: RuleDsl = {
        ...aggregateRule,
        ruleCode: 'product_event_scope',
        name: '事件产品聚合',
        triggerModes: ['EVENT'],
        when: {
          ...aggregateRule.when,
          having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.75 },
        },
      }
      const eventSaved: Array<{ readonly matched: boolean }> = []
      const eventStore = {
        version: async () => ({
          id: 'v4', ruleCode: eventScopedRule.ruleCode, name: eventScopedRule.name, dsl: eventScopedRule,
        }),
        updateEpisode: async (_input: unknown) => null,
        saveExecution: async (input: { readonly matched: boolean }) => {
          eventSaved.push(input)
          return input
        },
      }
      const eventService = new RuleEngineService(
        db as never,
        {} as never,
        eventStore as never,
        { appendInSession: async () => '608' } as never,
        { dispatch: async () => undefined } as never,
      )
      const eventScoped = await eventService.run({
        versionId: 'v4',
        from: '',
        to: '',
        mode: 'EVENT',
        nodeIds: ['100'],
      })
      expect(eventScoped.alarmsCreated).toBe(0)
      expect(eventSaved).toHaveLength(1)
      expect(eventSaved[0]?.matched).toBe(false)

      const archivedRule: RuleDsl = { ...aggregateRule, ruleCode: 'product_archived' }
      const archivedSaved: Array<{ readonly matched: boolean }> = []
      const archivedStore = {
        version: async () => ({
          id: 'v5', ruleCode: archivedRule.ruleCode, name: archivedRule.name, dsl: archivedRule,
        }),
        updateEpisode: async (_input: unknown) => null,
        saveExecution: async (input: { readonly matched: boolean }) => {
          archivedSaved.push(input)
          return input
        },
      }
      const archivedService = new RuleEngineService(
        db as never,
        {} as never,
        archivedStore as never,
        { appendInSession: async () => '609' } as never,
        { dispatch: async () => undefined } as never,
      )
      raw.run('UPDATE iot_node SET archived = 1 WHERE id IN (200, 201)')
      raw.run('UPDATE iot_product SET deleted = 1 WHERE id IN (10, 11)')
      const archived = await archivedService.run({ versionId: 'v5', from: '', to: '', mode: 'SCHEDULE' })
      expect(archived.alarmsCreated).toBe(0)
      expect(archivedSaved).toEqual([])
    } finally {
      raw.close()
    }
  })
})

describe('设备可见集以图节点为准', () => {
  // SQLite 的 tenant_id 列是 INTEGER，19 位编号在写入时会被舍入；这里使用
  // 仍在 2^53 安全整数内的 15 位租户号，保持与生产表结构一致。19 位原文的
  // 回归由上面的 PostgreSQL 方言夹具与规则数值比较用例承担。
  const TENANT = '915076001300482'

  test('节点已归属租户但设备行租户为空时仍然可见，全局槽位扫不到它', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '1号泵', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 0, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"number"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '95');
      ${ALARM_SQLITE_DDL}
    `)
    raw.run('UPDATE iot_node SET tenant_id = ? WHERE id = 100', [TENANT])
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
    // 用静态事实而不是遥测字段：空租户的目录里看不到只属于大租户的物模型，
    // 会先在编译期被拒绝，测不到可见集本身。
    const rule: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
      },
      triggerModes: ['SCHEDULE'],
    }
    let executedTenant: string | null | undefined
    const store = {
      version: async () => ({ id: 'v1', ruleCode: rule.ruleCode, name: rule.name, dsl: rule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly tenantId?: string | null }) => {
        executedTenant = input.tenantId
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '601' } as never, { dispatch: async () => undefined } as never)
    try {
      const own = await service.run({
        versionId: 'v1', from: '', to: '', mode: 'SCHEDULE', tenantId: TENANT,
      })
      expect(own.executions).toHaveLength(1)
      expect(executedTenant).toBe(TENANT)
      const alarmTenant = raw.query('SELECT tenant_id FROM iot_fault_alarm').get() as Row | null
      expect(String(alarmTenant?.tenant_id)).toBe(TENANT)

      // 空租户能看到 NULL 共享节点，但设备节点只属于 TENANT，因此能编译却扫不到
      // 任何设备；这正是「设备行租户为空、节点已归属」时不能反向退回空槽位的守卫。
      const shared = await service.run({
        versionId: 'v1', from: '', to: '', mode: 'SCHEDULE', tenantId: null,
      })
      expect(shared.executions).toEqual([])
      expect(shared.alarmsCreated).toBe(0)
    } finally {
      raw.close()
    }
  })

  test('节点已归档时即使设备未删除也不参与执行', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
        VALUES (1, '已归档设备', 'PUMP-001', 1, 'ONLINE', 10, NULL, 0);
      INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
        VALUES (100, 'iot_device', 1, 1, NULL);
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
        VALUES (100, 10, 'MODEL');
      INSERT INTO iot_model_document(id, document)
        VALUES (10, '{"properties":{"reading":{"title":"读数","type":"number"}}}');
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
        VALUES (100, 'reading', '95');
      ${ALARM_SQLITE_DDL}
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
    const archivedRule: RuleDsl = {
      ...dsl,
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
      },
      triggerModes: ['SCHEDULE'],
    }
    const store = {
      version: async () => ({ id: 'v1', ruleCode: archivedRule.ruleCode, name: archivedRule.name, dsl: archivedRule }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: unknown) => input,
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '602' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({ versionId: 'v1', from: '', to: '', mode: 'SCHEDULE' })
      expect(result.executions).toEqual([])
      expect(result.alarmsCreated).toBe(0)
      expect(raw.query('SELECT COUNT(*) AS n FROM iot_fault_alarm').get()).toEqual({ n: 0 })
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

describe('真实 SQLite 产品大集合', () => {
  test('10005 个产品成员通过 keyset SQL 完整进入聚合分母', async () => {
    const memberCount = 10_005
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER, device_status TEXT,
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
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY, name TEXT, product_key TEXT, category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
        PRIMARY KEY(device_node_id, identifier)
      );
      ${ALARM_SQLITE_DDL}
    `)
    const insertDevice = raw.prepare(
      `INSERT INTO iot_device(id,name,device_key,status,device_status,product_id,tenant_id,deleted)
       VALUES (?,?,?,?,?,?,?,0)`,
    )
    const insertNode = raw.prepare(
      `INSERT INTO iot_node(id,source_type,source_id,archived,tenant_id)
       VALUES (?,'iot_device',?,0,NULL)`,
    )
    const insertEdge = raw.prepare(
      `INSERT INTO base_node_relation(from_node_id,to_node_id,relation) VALUES (?,?,'PRODUCT')`,
    )
    raw.transaction(() => {
      raw.run(`INSERT INTO iot_product(id,name,product_key,deleted) VALUES (10,'大产品','PRODUCT-LARGE',0)`)
      raw.run(`INSERT INTO iot_node(id,source_type,source_id,archived,tenant_id) VALUES (9001,'iot_product',10,0,NULL)`)
      for (let index = 1; index <= memberCount; index += 1) {
        insertDevice.run(index, `成员-${index}`, `DEVICE-${index}`, 1, 'ONLINE', 10, null)
        insertNode.run(100_000 + index, index)
        insertEdge.run(100_000 + index, 9001)
      }
    })()
    expect(raw.query('SELECT COUNT(*) AS n FROM iot_device').get()).toEqual({ n: memberCount })
    expect(raw.query('SELECT COUNT(*) AS n FROM base_node_relation').get()).toEqual({ n: memberCount })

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
    const productDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_sqlite_large',
      name: '真实 SQLite 大产品',
      scope: { rootFact: 'product' },
      when: {
        type: 'AGGREGATE',
        source: 'product',
        window: { type: 'TUMBLING', duration: 'PT5M' },
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
        having: { metric: 'TOTAL_COUNT', operator: 'EQ', value: memberCount },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['MANUAL'],
      testSamples: [],
    }
    const captured: Array<{ readonly facts: Row; readonly matched: boolean }> = []
    const store = {
      version: async () => ({ id: 'v1', ruleCode: productDsl.ruleCode, name: productDsl.name, dsl: productDsl }),
      updateEpisode: async (_input: unknown) => null,
      saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
        captured.push(input)
        return input
      },
    }
    const service = new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '502' } as never, { dispatch: async () => undefined } as never)
    try {
      const result = await service.run({
        versionId: 'v1',
        from: '',
        to: '',
        mode: 'MANUAL',
        limit: 50,
      })
      expect(captured).toHaveLength(1)
      expect(captured[0]?.matched).toBe(true)
      expect(captured[0]?.facts.totalCount).toBe(memberCount)
      expect(result.alarmsCreated).toBe(1)
      expect(raw.query('SELECT COUNT(*) AS n FROM iot_fault_alarm').get()).toEqual({ n: 1 })
    } finally {
      raw.close()
    }
  }, 30_000)
})
