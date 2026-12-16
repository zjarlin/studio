/**
 * 已提交事件 → 规则复判 → 告警 / 执行记录 / outbox 的 PostgreSQL 守卫。
 *
 * 其余规则用例跑 sql.js 或 `:memory:` SQLite，能证明业务形状，却盖不到 PG 方言：
 * `jsonb::text`、`::bigint` 租户谓词、`now()` 时间写入、`RETURNING` 自增游标都在
 * 只在 PG 分支执行。这里用真实 `RuleStore` / `RuleEngineService` /
 * `RuleEventDispatcher`，只把通知派发换成记录桩，避免把测试绑到通知策略表。
 *
 * 门控使用独立的 `TS_RULE_PG_URL`：夹具会 `DROP TABLE`，不能指向共享库。
 * 未设置时整组跳过，本地 `bun test` 仍可运行其余用例。
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Db, type Db as DbConnection } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { AlarmEventOutbox } from '../backend/service/alarm-event-outbox.ts'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import { AlarmRepository } from '../backend/service/alarm-repository.ts'
import { RuleEventDispatcher, type RuleObservedEvent } from '../backend/service/rule-event-dispatcher.ts'
import { RuleRepository } from '../backend/service/rule-repository.ts'
import { RuleStore } from '../backend/service/rule-store.ts'
import { AlarmReportService } from '../backend/service/alarm-report-service.ts'
import type { RuleDsl } from '../shared/index.ts'

const baseUrl = process.env.TS_RULE_PG_URL
const url = baseUrl === undefined ? undefined : withSchema(baseUrl, 'rule_event_case')

const SCHEMA = [
  `DROP SCHEMA IF EXISTS rule_event_case CASCADE`,
  `CREATE SCHEMA rule_event_case`,
  `CREATE TABLE iot_observed_event (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, device_node_id BIGINT NOT NULL,
    tenant_id BIGINT, configuration_revision TEXT NOT NULL, interaction_key TEXT NOT NULL,
    source TEXT NOT NULL, source_time TIMESTAMPTZ, received_at TIMESTAMPTZ NOT NULL,
    data JSONB, rule_dispatched_at TIMESTAMPTZ
  )`,
  `CREATE TABLE iot_rule_definition (
    id BIGINT PRIMARY KEY, rule_code TEXT NOT NULL, name TEXT NOT NULL, description TEXT,
    status TEXT NOT NULL, draft_version INTEGER NOT NULL DEFAULT 1, draft_dsl JSONB NOT NULL,
    validation JSONB, published_version INTEGER, tenant_id BIGINT, creator BIGINT, updater BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0, create_time TIMESTAMPTZ NOT NULL,
    update_time TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE iot_rule_version (
    id BIGINT PRIMARY KEY, rule_id BIGINT NOT NULL, version INTEGER NOT NULL,
    rule_code TEXT NOT NULL, name TEXT NOT NULL, dsl JSONB NOT NULL, compiled JSONB NOT NULL,
    published_by BIGINT, published_at TIMESTAMPTZ NOT NULL, tenant_id BIGINT,
    UNIQUE(rule_id, version)
  )`,
  `CREATE TABLE iot_rule_episode (
    id BIGINT PRIMARY KEY, rule_version_id BIGINT NOT NULL, scope_object_id TEXT NOT NULL,
    scope_object_name TEXT NOT NULL, state TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL,
    last_evaluated_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ, end_reason TEXT,
    match_ratio DOUBLE PRECISION, matched_count BIGINT, total_count BIGINT, tenant_id BIGINT,
    UNIQUE(rule_version_id, scope_object_id)
  )`,
  `CREATE UNIQUE INDEX uk_iot_rule_episode_active
    ON iot_rule_episode(rule_version_id, scope_object_id) WHERE state='ACTIVE'`,
  `CREATE TABLE iot_rule_execution (
    id BIGINT PRIMARY KEY, rule_version_id BIGINT NOT NULL, episode_id BIGINT,
    trigger_mode TEXT NOT NULL, matched INTEGER NOT NULL, evaluated_at TIMESTAMPTZ NOT NULL,
    duration_millis INTEGER NOT NULL, root_object_id TEXT NOT NULL,
    root_object_name TEXT NOT NULL, facts JSONB NOT NULL, evidence JSONB NOT NULL,
    action_results JSONB NOT NULL, tenant_id BIGINT
  )`,
  `CREATE TABLE iot_rule_event_consume (
    observed_event_id BIGINT NOT NULL, rule_version_id BIGINT NOT NULL,
    tenant_id BIGINT, device_node_id BIGINT, state TEXT NOT NULL
      CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT, lease_until TIMESTAMPTZ, consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (observed_event_id, rule_version_id)
  )`,
  // 规则目录里的 `device.status` 读 `device_status`（连接/业务状态），`status` 是
  // 启用状态整数，两者是独立列。夹具缺 `device_status` 时 loadContexts() 会以
  // `column d.device_status does not exist` 失败，整组用例看起来像派发失败。
  `CREATE TABLE iot_device (
    id BIGINT PRIMARY KEY, name TEXT, deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1, device_status TEXT, device_key TEXT,
    product_id BIGINT, tenant_id BIGINT
  )`,
  // 规则装载会 LEFT JOIN 产品与产品分类取 `device.product.name` / `category`。
  // 缺这两张表时整条执行以 `relation ... does not exist` 失败，用例看起来像派发问题。
  `CREATE TABLE iot_product (
    id BIGINT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0,
    name TEXT, product_key TEXT, category_id BIGINT
  )`,
  `CREATE TABLE iot_product_category (id BIGINT PRIMARY KEY, name TEXT)`,
  `CREATE TABLE iot_node (
    id BIGINT PRIMARY KEY, kind TEXT NOT NULL, source_type TEXT, source_id BIGINT,
    tenant_id BIGINT, archived BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE base_node_relation (
    id BIGINT PRIMARY KEY, create_time TIMESTAMPTZ, update_time TIMESTAMPTZ, graph_id BIGINT,
    graph_version INTEGER NOT NULL DEFAULT 1, from_node_id BIGINT NOT NULL,
    to_node_id BIGINT NOT NULL, relation TEXT NOT NULL, slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_model_document (
    id BIGINT PRIMARY KEY, model_key TEXT NOT NULL, version INTEGER NOT NULL,
    title TEXT NOT NULL, document JSONB NOT NULL, digest TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE iot_component_instance (
    id BIGINT PRIMARY KEY, component_key TEXT NOT NULL, instance_key TEXT NOT NULL, title TEXT NOT NULL
  )`,
  `CREATE TABLE iot_interaction_instance (
    id BIGINT PRIMARY KEY, identifier TEXT NOT NULL, kind TEXT NOT NULL
  )`,
  `CREATE TABLE iot_aggregate_latest (
    property_id BIGINT PRIMARY KEY, device_node_id BIGINT NOT NULL, sampled_at TIMESTAMPTZ NOT NULL,
    identifier TEXT NOT NULL, value JSONB, raw_value JSONB, quality TEXT NOT NULL,
    source_time TIMESTAMPTZ, error TEXT
  )`,
  `CREATE TABLE iot_fault_alarm (
    id BIGINT PRIMARY KEY, create_time TIMESTAMPTZ NOT NULL, update_time TIMESTAMPTZ,
    updater BIGINT, creator BIGINT, tenant_id BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
    alarm_content TEXT, alarm_level TEXT, alarm_status TEXT, alarm_time TIMESTAMPTZ,
    alarm_type TEXT, fault_type TEXT, metric_code TEXT, metric_name TEXT, metric_value TEXT,
    process_description TEXT, process_status TEXT, process_time TIMESTAMPTZ,
    recover_time TIMESTAMPTZ, remark TEXT, rule_code TEXT, rule_name TEXT,
    threshold_value TEXT, trigger_source TEXT, device_id BIGINT, processor_id BIGINT,
    firing_since TIMESTAMPTZ, dedup_key TEXT, last_notified_at TIMESTAMPTZ,
    ack_by BIGINT, ack_at TIMESTAMPTZ
  )`,
  `CREATE TABLE iot_alarm_lifecycle_event (
    id BIGSERIAL PRIMARY KEY, tenant_id BIGINT, alarm_id BIGINT, event_type TEXT,
    from_state TEXT, to_state TEXT, note TEXT, occurred_at TIMESTAMPTZ, actor_id BIGINT
  )`,
  `CREATE TABLE iot_alarm_event_outbox (
    id BIGSERIAL PRIMARY KEY, tenant_id BIGINT, event_type TEXT NOT NULL,
    payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL
  )`,
]

const TENANT = '9023372036854775807'
const OTHER_TENANT = '9023372036854775808'
const DEVICE = '820000000000000001'
const OTHER_DEVICE = '820000000000000002'
const NODE = '830000000000000001'
const OTHER_NODE = '830000000000000002'
const MODEL = '840000000000000001'
const RULE = '850000000000000001'
const VERSION = '860000000000000001'
const PRODUCT_RULE = '850000000000000002'
const PRODUCT_VERSION = '860000000000000002'
const PRODUCT_NODE = '830000000000000003'
const PRODUCT_ID = '890000000000000003'
const PRODUCT_CATEGORY = '890000000000000004'

const dsl: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'event_alarm',
  name: '事件告警',
  scope: { rootFact: 'device' },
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
  then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
  triggerModes: ['EVENT'],
  testSamples: [],
}

/** 让连接池里的每条会话都落在隔离 schema，避免 `SET` 只命中其中一条连接。 */
function withSchema(value: string, schema: string): string {
  const parsed = new URL(value)
  const options = parsed.searchParams.get('options') ?? ''
  const setting = `-c search_path=${schema}`
  parsed.searchParams.set('options', options === '' ? setting : `${options} ${setting}`)
  return parsed.toString()
}

interface Fixture {
  readonly db: DbConnection
  readonly dispatcher: RuleEventDispatcher
  readonly engine: RuleEngineService
  readonly notifications: Array<Record<string, unknown>>
  dispose(): Promise<void>
}

const fixtures: Fixture[] = []

async function open(): Promise<Fixture> {
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, { driver: 'postgres', options: { url: url! } })
  const db = root.grmDb as DbConnection
  db.useDriver(postgresDriver)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  const stores = new RuleStore(db)
  const notifications: Array<Record<string, unknown>> = []
  const outbox = new AlarmEventOutbox(db)
  const notification = {
    async dispatch(event: Record<string, unknown>): Promise<void> {
      notifications.push(event)
    },
  }
  const engine = new RuleEngineService(
    db,
    new RuleRepository(db),
    stores,
    outbox,
    notification as never,
  )
  const dispatcher = new RuleEventDispatcher(stores, engine)
  const fixture: Fixture = {
    db,
    dispatcher,
    engine,
    notifications,
    dispose: async () => { await fiber.dispose() },
  }
  fixtures.push(fixture)
  return fixture
}

async function seed(fixture: Fixture): Promise<void> {
  const c = fixture.db.connection()
  await c.query(
    `INSERT INTO iot_device(id, name, deleted, status, device_key, tenant_id)
     VALUES ($1, '1号泵', 0, 1, 'PUMP-001', $2)`, [DEVICE, TENANT],
  )
  await c.query(
    `INSERT INTO iot_device(id, name, deleted, status, device_key, tenant_id)
     VALUES ($1, '2号泵', 0, 1, 'PUMP-002', $2)`, [OTHER_DEVICE, OTHER_TENANT],
  )
  await c.query(
    `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived, created_at)
     VALUES ($1, 'DEVICE', 'iot_device', $2, $3, false, now())`, [NODE, DEVICE, TENANT],
  )
  await c.query(
    `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived, created_at)
     VALUES ($1, 'DEVICE', 'iot_device', $2, $3, false, now())`, [OTHER_NODE, OTHER_DEVICE, OTHER_TENANT],
  )
  await c.query(
    `INSERT INTO iot_node(id, kind, tenant_id, archived, created_at)
     VALUES ($1, 'MODEL', $2, false, now())`, [MODEL, TENANT],
  )
  await c.query(
    `INSERT INTO iot_model_document(id, model_key, version, title, document, digest, created_at)
     VALUES ($1, 'pump', 1, '水泵', $2::jsonb, 'digest', now())`,
    [MODEL, JSON.stringify({ events: { alarm: { title: '报警', data: { type: 'object', properties: { Severity: { type: 'integer' } } } } } })],
  )
  await c.query(
    `INSERT INTO base_node_relation(id, create_time, graph_version, from_node_id, to_node_id, relation, slot, sort)
     VALUES ($1, now(), 1, $2, $3, 'MODEL', '', 0)`, ['870000000000000001', NODE, MODEL],
  )
  await c.query(
    `INSERT INTO base_node_relation(id, create_time, graph_version, from_node_id, to_node_id, relation, slot, sort)
     VALUES ($1, now(), 1, $2, $3, 'MODEL', '', 0)`, ['870000000000000002', OTHER_NODE, MODEL],
  )
  await c.query(
    `INSERT INTO iot_rule_definition(id, rule_code, name, description, status, draft_version,
       draft_dsl, validation, published_version, tenant_id, deleted, create_time, update_time)
     VALUES ($1, 'event_alarm', '事件告警', NULL, 'PUBLISHED', 1, $2::jsonb, NULL, 1, $3, 0, now(), now())`,
    [RULE, JSON.stringify(dsl), TENANT],
  )
  await c.query(
    `INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled, published_at, tenant_id)
     VALUES ($1, $2, 1, 'event_alarm', '事件告警', $3::jsonb, '{}'::jsonb, now(), $4)`,
    [VERSION, RULE, JSON.stringify(dsl), TENANT],
  )
}

function event(overrides: Partial<RuleObservedEvent> = {}): RuleObservedEvent {
  return {
    eventId: '880000000000000001',
    nodeId: NODE,
    deviceId: DEVICE,
    tenantId: TENANT,
    key: 'alarm',
    source: 'opcua',
    sourceTimeMillis: null,
    receivedAtMillis: 1,
    data: { Severity: '9007199254740993' },
    ...overrides,
  }
}

afterAll(async () => {
  for (const fixture of fixtures) await fixture.dispose()
})

const pg = url === undefined ? describe.skip : describe

pg('已提交事件 → 规则告警（真实 PostgreSQL）', () => {
  test('告警 records 的 total 与 list 共用快照，不被 count 后的提交撕裂', async () => {
    const f = await open()
    const from = Date.parse('2026-12-11T00:00:00Z')
    const to = Date.parse('2026-12-11T03:00:00Z')
    const firstId = '900000000000000199'
    const injectedId = '900000000000000200'
    await f.db.query(
      `INSERT INTO iot_fault_alarm(id,create_time,tenant_id,deleted,alarm_time,metric_code)
       VALUES ($1,now(),$2,0,$3,'level')`,
      [firstId, TENANT, new Date(from + 60_000).toISOString()],
    )
    let injected = false
    const db = new Proxy(f.db, {
      get(target, property, receiver) {
        if (property === 'connection') {
          return () => {
            const connection = target.connection()
            return {
              ...connection,
              transaction: async (fn: (session: never) => Promise<unknown>) => connection.transaction(async (session) => {
                const wrapped = {
                  ...session,
                  query: async (sql: string, params?: readonly unknown[]) => {
                    const result = await session.query(sql, params)
                    if (!injected && /SELECT COUNT\(\*\) AS total FROM iot_fault_alarm/.test(sql)) {
                      injected = true
                      await target.query(
                        `INSERT INTO iot_fault_alarm(id,create_time,tenant_id,deleted,alarm_time,metric_code)
                         VALUES ($1,now(),$2,0,$3,'level')`,
                        [injectedId, TENANT, new Date(from + 120_000).toISOString()],
                      )
                    }
                    return result
                  },
                }
                return fn(wrapped as never)
              }),
            }
          }
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const service = new AlarmReportService(db as never, {} as never)
    const page = await service.records({
      fromMillis: from,
      toMillis: to,
      pageNo: 1,
      pageSize: 10,
      tenantId: TENANT,
    })
    expect(injected).toBe(true)
    expect(page.total).toBe('1')
    expect(page.list).toHaveLength(1)
    expect(page.list.some((alarm) => alarm.id === injectedId)).toBe(false)
  })

  test('规则 page 的 total 与 list 共用快照，不被 count 后的提交撕裂', async () => {
    const f = await open()
    await seed(f)
    const injectedId = '900000000000000099'
    let injected = false
    const db = new Proxy(f.db, {
      get(target, property, receiver) {
        if (property === 'connection') {
          return () => {
            const connection = target.connection()
            return {
              ...connection,
              transaction: async (fn: (session: never) => Promise<unknown>) => connection.transaction(async (session) => {
            const wrapped = {
              ...session,
              query: async (sql: string, params?: readonly unknown[]) => {
                const result = await session.query(sql, params)
                if (!injected && /SELECT COUNT\(\*\) AS n FROM iot_rule_definition/.test(sql)) {
                  injected = true
                  await target.query(
                    `INSERT INTO iot_rule_definition(
                       id, rule_code, name, status, draft_version, draft_dsl, tenant_id, deleted,
                       create_time, update_time
                     ) VALUES ($1,'snapshot_race','快照并发','DRAFT',1,'{}'::jsonb,$2,0,now(),now())`,
                    [injectedId, TENANT],
                  )
                }
                return result
              },
            }
            return fn(wrapped as never)
              }),
            }
          }
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    try {
      const page = await new RuleRepository(db as never).page({ pageNo: 1, pageSize: 10, tenantId: TENANT })
      expect(injected).toBe(true)
      expect(page.total).toBe(1)
      expect(page.list).toHaveLength(1)
      expect(page.list.some((rule) => rule.id === injectedId)).toBe(false)
    } finally {
      await f.db.query('DELETE FROM iot_rule_definition WHERE id = $1::bigint', [injectedId])
    }
  })

  test('事件触发匹配规则，告警 / 执行记录 / outbox 均按租户落库', async () => {
    const f = await open()
    await seed(f)

    const result = await f.dispatcher.dispatchObserved(event())
    expect(result.executed).toBe(1)
    expect(result.failed).toBe(0)

    const alarm = await f.db.query<Record<string, unknown>>(
      'SELECT id::text AS id, tenant_id::text AS tenant_id, device_id::text AS device_id, '
      + 'alarm_status, metric_value, threshold_value, rule_code FROM iot_fault_alarm',
    )
    expect(alarm.rows).toHaveLength(1)
    expect(alarm.rows[0]).toMatchObject({
      tenant_id: TENANT,
      device_id: DEVICE,
      alarm_status: 'ACTIVE',
      metric_value: '9007199254740993',
      threshold_value: '9007199254740992',
      rule_code: 'event_alarm',
    })

    const episode = await f.db.query<Record<string, unknown>>(
      'SELECT id::text AS id, state, scope_object_id, tenant_id::text AS tenant_id, '
      + 'match_ratio, matched_count, total_count, started_at::text AS started_at, '
      + 'last_evaluated_at::text AS last_evaluated_at, ended_at::text AS ended_at FROM iot_rule_episode',
    )
    expect(episode.rows).toHaveLength(1)
    expect(episode.rows[0]).toMatchObject({
      state: 'ACTIVE',
      scope_object_id: DEVICE,
      tenant_id: TENANT,
      ended_at: null,
    })

    const execution = await f.db.query<Record<string, unknown>>(
      'SELECT trigger_mode, matched, episode_id::text AS episode_id, tenant_id::text AS tenant_id, '
      + 'evaluated_at::text AS evaluated_at, facts::text AS facts FROM iot_rule_execution',
    )
    expect(execution.rows).toHaveLength(1)
    expect(execution.rows[0]?.trigger_mode).toBe('EVENT')
    expect(execution.rows[0]?.matched).toBe(1)
    expect(execution.rows[0]?.tenant_id).toBe(TENANT)
    // 执行记录必须引用真实 episode，而不是恒为 NULL；同一轮求值两处时间一致。
    expect(execution.rows[0]?.episode_id).toBe(episode.rows[0]?.id)
    expect(String(execution.rows[0]?.evaluated_at)).toBe(String(episode.rows[0]?.last_evaluated_at))
    expect(String(execution.rows[0]?.facts)).toContain('9007199254740993')

    const outbox = await f.db.query<Record<string, unknown>>(
      'SELECT event_type, tenant_id::text AS tenant_id, payload::text AS payload FROM iot_alarm_event_outbox',
    )
    expect(outbox.rows).toHaveLength(1)
    expect(outbox.rows[0]?.event_type).toBe('iot.fault-alarm.created')
    expect(outbox.rows[0]?.tenant_id).toBe(TENANT)
    expect(f.notifications).toHaveLength(1)
  })

  test('同一 eventId 重复投递只执行一次，不同事件继续执行', async () => {
    const f = await open()
    await seed(f)

    const first = await f.dispatcher.dispatchObserved(event())
    const duplicate = await f.dispatcher.dispatchObserved(event())
    const next = await f.dispatcher.dispatchObserved(event({ eventId: '880000000000000002' }))

    expect(first.executed).toBe(1)
    // 版本成功后写入持久账本：同一 eventId 重放只扫描、不再执行。
    expect(duplicate).toEqual({ scanned: first.scanned, executed: 0, failed: 0 })
    const ledger = await f.db.query<Record<string, unknown>>(
      'SELECT observed_event_id::text AS observed_event_id, rule_version_id::text AS rule_version_id, state '
      + 'FROM iot_rule_event_consume ORDER BY observed_event_id',
    )
    expect(ledger.rows.map((row) => [row.observed_event_id, row.rule_version_id, row.state])).toEqual([
      ['880000000000000001', VERSION, 'COMPLETED'],
      ['880000000000000002', VERSION, 'COMPLETED'],
    ])
    expect(next.executed).toBe(1)
    const count = await f.db.query<Record<string, unknown>>('SELECT COUNT(*) AS n FROM iot_fault_alarm')
    expect(String(count.rows[0]?.n)).toBe('1')
  })

  test('撤回版本留下的过期 CLAIMED 会被清理，事件随后可收口', async () => {
    const f = await open()
    await seed(f)
    const c = f.db.connection()
    await c.query(
      "UPDATE iot_rule_definition SET status='DISABLED', published_version=NULL WHERE id=$1",
      [RULE],
    )
    const observed = await c.query<{ readonly id: string }>(
      `INSERT INTO iot_observed_event(
         device_node_id, tenant_id, configuration_revision, interaction_key,
         source, source_time, received_at, data, rule_dispatched_at
       ) VALUES ($1, $2, 'rev-1', 'stale-claim', 'opcua', NULL, now(), '{}'::jsonb, NULL)
       RETURNING id::text AS id`,
      [NODE, TENANT],
    )
    const eventId = observed.rows[0]?.id
    if (eventId === undefined) throw new Error('事件夹具未返回编号')
    await c.query(
      `INSERT INTO iot_rule_event_consume(
         observed_event_id, rule_version_id, tenant_id, device_node_id,
         state, claim_token, lease_until, consumed_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'CLAIMED', 'stale-token', now() - interval '1 second', NULL, now())`,
      [eventId, VERSION, TENANT, NODE],
    )

    const result = await f.dispatcher.dispatchObserved(event({ eventId }))
    expect(result).toEqual({ scanned: 0, executed: 0, failed: 0 })

    const ledger = await c.query<Record<string, unknown>>(
      'SELECT COUNT(*) AS n FROM iot_rule_event_consume WHERE observed_event_id=$1::bigint',
      [eventId],
    )
    expect(String(ledger.rows[0]?.n)).toBe('0')
    const dispatched = await c.query<Record<string, unknown>>(
      'SELECT rule_dispatched_at IS NOT NULL AS dispatched FROM iot_observed_event WHERE id=$1::bigint',
      [eventId],
    )
    expect(dispatched.rows[0]?.dispatched).toBe(true)
  })

  test('不同 eventId 并发触发同规则同设备，只落一条 ACTIVE', async () => {
    const f = await open()
    await seed(f)

    // 两个不同上游事件同时派发。修好之前，活动告警检查在事务外、插入另开事务，
    // 两条执行都会读到「无活动告警」，最终留下两条 ACTIVE。这里同时守住
    // 「并发保存不因主键冲突失败」：旧实现用毫秒 × 100000 + 随机数，同一毫秒
    // 内存在可测的撞号概率；诊断回调只在失败时把底层异常带进测试消息。
    const diagnostics: unknown[] = []
    const [left, right] = await Promise.all([
      f.dispatcher.dispatchObserved(event({ eventId: '880000000000000011' }), (e) => diagnostics.push(e)),
      f.dispatcher.dispatchObserved(event({ eventId: '880000000000000012' }), (e) => diagnostics.push(e)),
    ])
    if (left.failed !== 0 || right.failed !== 0) {
      throw new Error(`并发派发不应有失败：${diagnostics.map((e) => e instanceof Error ? `${e.name}: ${e.message}` : String(e)).join(' | ')}`)
    }
    expect(left.executed).toBe(1)
    expect(right.executed).toBe(1)

    const alarms = await f.db.query<Record<string, unknown>>(
      'SELECT alarm_status, COUNT(*) OVER () AS n FROM iot_fault_alarm',
    )
    expect(alarms.rows).toHaveLength(1)
    expect(alarms.rows[0]?.alarm_status).toBe('ACTIVE')
    const lifecycle = await f.db.query<Record<string, unknown>>(
      'SELECT COUNT(*) AS n FROM iot_alarm_lifecycle_event WHERE event_type = \'STATE_CHANGE\'',
    )
    expect(String(lifecycle.rows[0]?.n)).toBe('1')
    // 失败方不应写 outbox：只有真正建出告警的那一次有可补发事件。
    const outbox = await f.db.query<Record<string, unknown>>('SELECT COUNT(*) AS n FROM iot_alarm_event_outbox')
    expect(String(outbox.rows[0]?.n)).toBe('1')
  })

  test('并发确认与恢复不会让 RECOVERED 回退，轨迹只含合法转换', async () => {
    const f = await open()
    const alarmId = '890000000000000001'
    await f.db.connection().query(
      `INSERT INTO iot_fault_alarm(
         id, create_time, tenant_id, deleted, alarm_status, rule_code, device_id
       ) VALUES ($1, now(), $2, 0, 'ACTIVE', 'event_alarm', $3)`,
      [alarmId, TENANT, DEVICE],
    )
    const repository = new AlarmRepository(f.db)
    const [ack, recover] = await Promise.all([
      repository.acknowledge(alarmId, '1', TENANT),
      repository.recover(alarmId, '1', TENANT),
    ])
    expect(recover).toBe(true)
    const state = await f.db.query<Record<string, unknown>>(
      'SELECT alarm_status FROM iot_fault_alarm WHERE id=$1::bigint',
      [alarmId],
    )
    expect(state.rows[0]?.alarm_status).toBe('RECOVERED')
    const events = await f.db.query<Record<string, unknown>>(
      `SELECT from_state, to_state FROM iot_alarm_lifecycle_event
       WHERE alarm_id=$1::bigint ORDER BY id`,
      [alarmId],
    )
    expect(events.rows.every((event) => {
      const transition = `${String(event.from_state)}->${String(event.to_state)}`
      return transition === 'ACTIVE->ACKNOWLEDGED'
        || transition === 'ACTIVE->RECOVERED'
        || transition === 'ACKNOWLEDGED->RECOVERED'
    })).toBe(true)
    if (ack === false) expect(events.rows).toHaveLength(1)
  })

  test('重复提醒候选在 PostgreSQL 上保留 19 位 keyset 与规则名称', async () => {
    const f = await open()
    await seed(f)
    await f.db.connection().query(
      `INSERT INTO iot_fault_alarm(
         id, create_time, tenant_id, deleted, alarm_status, alarm_content,
         alarm_level, rule_code, rule_name, device_id, last_notified_at,
         metric_name, metric_value
       ) VALUES ($1, now(), $2, 0, 'ACTIVE', '泵温度过高', '3', 'event_alarm', '事件告警', $3, now(), 'temperature', '88.5')`,
      ['9223372036854775807', TENANT, DEVICE],
    )
    await f.db.connection().query(
      `INSERT INTO iot_fault_alarm(
         id, create_time, tenant_id, deleted, alarm_status, alarm_content,
         alarm_level, rule_code, rule_name, device_id, last_notified_at,
         metric_name, metric_value
       ) VALUES ($1, now(), $2, 0, NULL, '历史泵温度过高', '3', 'event_alarm', '事件告警', $3, now(), 'temperature', '89.5')`,
      ['9223372036854775806', TENANT, DEVICE],
    )
    const repository = new AlarmRepository(f.db)
    const events = await repository.repeatNotificationEvents(
      TENANT,
      2,
      '9223372036854775805',
    )
    expect(events.map((event) => event.eventId)).toEqual([
      '9223372036854775806',
      '9223372036854775807',
    ])
    const active = events.find((event) => event.eventId === '9223372036854775807')!
    const historical = events.find((event) => event.eventId === '9223372036854775806')!
    expect(active.tenantId).toBe(TENANT)
    expect(active.labels).toEqual({ ruleCode: 'event_alarm', deviceId: DEVICE })
    expect(active.variables).toMatchObject({
      alarmContent: '泵温度过高',
      deviceName: '1号泵',
      ruleCode: 'event_alarm',
      ruleName: '事件告警',
      deviceId: DEVICE,
      metricName: 'temperature',
      metricValue: '88.5',
    })
    expect(historical.variables).toMatchObject({
      alarmContent: '历史泵温度过高',
      ruleName: '事件告警',
      metricValue: '89.5',
    })
  })

  test('产品根对象在真实 PG 上分组创建 NULL 设备告警并可恢复', async () => {
    const f = await open()
    await seed(f)
    const c = f.db.connection()
    await c.query(
      'INSERT INTO iot_product_category(id, name) VALUES ($1, $2)',
      [PRODUCT_CATEGORY, '水泵'],
    )
    await c.query(
      `INSERT INTO iot_product(id, name, product_key, category_id, deleted)
       VALUES ($1, $2, $3, $4, 0)`,
      [PRODUCT_ID, '立式离心泵', 'PRODUCT-PUMP', PRODUCT_CATEGORY],
    )
    await c.query(
      `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived, created_at)
       VALUES ($1, 'PRODUCT', 'iot_product', $2, $3, false, now())`,
      [PRODUCT_NODE, PRODUCT_ID, TENANT],
    )
    await c.query(
      `INSERT INTO base_node_relation(
         id, create_time, graph_version, from_node_id, to_node_id, relation, slot, sort
       ) VALUES ($1, now(), 1, $2, $3, 'PRODUCT', '', 0)`,
      ['870000000000000003', NODE, PRODUCT_NODE],
    )

    const productDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_event',
      name: '产品聚合告警',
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
    await c.query(
      `INSERT INTO iot_rule_definition(
         id, rule_code, name, description, status, draft_version,
         draft_dsl, validation, published_version, tenant_id, deleted, create_time, update_time
       ) VALUES ($1, 'product_event', '产品聚合告警', NULL, 'PUBLISHED', 1, $2::jsonb, NULL, 1, $3, 0, now(), now())`,
      [PRODUCT_RULE, JSON.stringify(productDsl), TENANT],
    )
    await c.query(
      `INSERT INTO iot_rule_version(
         id, rule_id, version, rule_code, name, dsl, compiled, published_at, tenant_id
       ) VALUES ($1, $2, 1, 'product_event', '产品聚合告警', $3::jsonb, '{}'::jsonb, now(), $4)`,
      [PRODUCT_VERSION, PRODUCT_RULE, JSON.stringify(productDsl), TENANT],
    )

    await c.query("UPDATE iot_device SET device_status='ONLINE' WHERE id=$1", [DEVICE])
    const first = await f.engine.run({
      versionId: PRODUCT_VERSION,
      from: '',
      to: '',
      mode: 'MANUAL',
      tenantId: TENANT,
    })
    expect(first.alarmsCreated).toBe(1)
    const second = await f.engine.run({
      versionId: PRODUCT_VERSION,
      from: '',
      to: '',
      mode: 'MANUAL',
      tenantId: TENANT,
    })
    expect(second.alarmsCreated).toBe(0)

    const active = await c.query<Record<string, unknown>>(
      `SELECT id::text AS id, device_id::text AS device_id, alarm_status
       FROM iot_fault_alarm WHERE rule_code='product_event'`,
    )
    expect(active.rows).toHaveLength(1)
    expect(active.rows[0]?.device_id).toBeNull()
    expect(active.rows[0]?.alarm_status).toBe('ACTIVE')

    await c.query("UPDATE iot_device SET device_status='OFFLINE' WHERE id=$1", [DEVICE])
    const recovered = await f.engine.run({
      versionId: PRODUCT_VERSION,
      from: '',
      to: '',
      mode: 'MANUAL',
      tenantId: TENANT,
    })
    expect(recovered.alarmsRecovered).toBe(1)
    const finalState = await c.query<Record<string, unknown>>(
      `SELECT alarm_status FROM iot_fault_alarm WHERE id=$1::bigint`,
      [active.rows[0]?.id],
    )
    expect(finalState.rows[0]?.alarm_status).toBe('RECOVERED')
  })

  test('超过 100000 个产品成员在 PostgreSQL 上按页累计，不落入保护上限', async () => {
    const f = await open()
    const c = f.db.connection()
    const memberCount = 100_005
    const deviceBase = 820_100_000_000_000_000n
    const nodeBase = 830_100_000_000_000_000n
    const relationBase = 870_100_000_000_000_000n
    const productId = '890000000000000101'
    const productNode = '930000000000000101'
    const ruleId = '850000000000000101'
    const versionId = '860000000000000101'

    await c.query(
      `INSERT INTO iot_product(id, name, product_key, deleted)
       VALUES ($1::bigint, '十万级产品', 'PRODUCT-100K', 0)`,
      [productId],
    )
    await c.query(
      `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived, created_at)
       VALUES ($1::bigint, 'PRODUCT', 'iot_product', $2::bigint, NULL, false, now())`,
      [productNode, productId],
    )
    await c.query(
      `INSERT INTO iot_device(
         id, name, deleted, status, device_key, tenant_id, device_status, product_id
       )
       SELECT $1::bigint + g, '成员-' || g, 0, 1, 'DEV-' || g, NULL, 'ONLINE', $2::bigint
       FROM generate_series(1, $3::integer) AS g`,
      [deviceBase.toString(), productId, memberCount],
    )
    await c.query(
      `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived, created_at)
       SELECT $1::bigint + g, 'DEVICE', 'iot_device', $2::bigint + g, NULL, false, now()
       FROM generate_series(1, $3::integer) AS g`,
      [nodeBase.toString(), deviceBase.toString(), memberCount],
    )
    await c.query(
      `INSERT INTO base_node_relation(
         id, create_time, graph_version, from_node_id, to_node_id, relation, slot, sort
       )
       SELECT $1::bigint + g, now(), 1, $2::bigint + g, $3::bigint, 'PRODUCT', '', 0
       FROM generate_series(1, $4::integer) AS g`,
      [relationBase.toString(), nodeBase.toString(), productNode, memberCount],
    )

    const productDsl: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'product_pg_100k',
      name: '十万级产品聚合',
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
    await c.query(
      `INSERT INTO iot_rule_definition(
         id, rule_code, name, description, status, draft_version,
         draft_dsl, validation, published_version, tenant_id, deleted, create_time, update_time
       ) VALUES ($1::bigint, 'product_pg_100k', '十万级产品聚合', NULL, 'PUBLISHED', 1,
         $2::jsonb, NULL, 1, NULL, 0, now(), now())`,
      [ruleId, JSON.stringify(productDsl)],
    )
    await c.query(
      `INSERT INTO iot_rule_version(
         id, rule_id, version, rule_code, name, dsl, compiled, published_at, tenant_id
       ) VALUES ($1::bigint, $2::bigint, 1, 'product_pg_100k', '十万级产品聚合',
         $3::jsonb, '{}'::jsonb, now(), NULL)`,
      [versionId, ruleId, JSON.stringify(productDsl)],
    )

    const result = await f.engine.run({
      versionId,
      from: '',
      to: '',
      mode: 'MANUAL',
      // 人工执行的小 limit 不能截断产品聚合分母；生产入口强制完整成员扫描。
      limit: 50,
    })
    expect(result.alarmsCreated).toBe(1)
    const execution = await c.query<{ readonly facts: Record<string, unknown> }>(
      `SELECT facts FROM iot_rule_execution WHERE rule_version_id=$1::bigint`,
      [versionId],
    )
    expect(execution.rows).toHaveLength(1)
    expect(execution.rows[0]?.facts.totalCount).toBe(memberCount)
    expect(execution.rows[0]?.facts.matchedCount).toBe(memberCount)
  }, 60_000)

  test('事件节点或租户不匹配时不产生告警与执行记录', async () => {
    const f = await open()
    await seed(f)

    // 规则版本按租户可见时，dispatcher 的 executed 表示「版本尝试数」；
    // 真正命中是由 loadContexts 的节点/租户谓词决定，必须用落库结果断言。
    const otherNode = await f.dispatcher.dispatchObserved(event({ nodeId: OTHER_NODE, deviceId: OTHER_DEVICE }))
    const otherTenant = await f.dispatcher.dispatchObserved(event({
      eventId: '880000000000000003',
      tenantId: OTHER_TENANT,
    }))
    expect(otherNode.failed).toBe(0)
    expect(otherTenant.executed).toBe(0)
    const alarmCount = await f.db.query<Record<string, unknown>>('SELECT COUNT(*) AS n FROM iot_fault_alarm')
    const executionCount = await f.db.query<Record<string, unknown>>('SELECT COUNT(*) AS n FROM iot_rule_execution')
    const outboxCount = await f.db.query<Record<string, unknown>>('SELECT COUNT(*) AS n FROM iot_alarm_event_outbox')
    expect(String(alarmCount.rows[0]?.n)).toBe('0')
    expect(String(executionCount.rows[0]?.n)).toBe('0')
    expect(String(outboxCount.rows[0]?.n)).toBe('0')
  })
})
