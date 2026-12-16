/**
 * 采集 → 规则命中 → 告警入库 + WebSocket 弹窗 的真实链路回归。
 *
 * 用 bun:sqlite 建出执行期真正读取的表形状，把 `iot_aggregate_latest` 当成
 * 采集落库后的当前值，走 `RuleEventDispatcher.dispatch()`（宿主遥测总线的
 * 同一入口）→ `RuleEngineService.run()` → 两个动作：
 * - `CREATE_ALARM` 真写 `iot_fault_alarm`；
 * - `SHOW_POPUP` 经真实 `AlarmSocketHub` 发出 `app-event` 帧，再用前端真实的
 *   `parseAlarmFrame()` 解析。
 *
 * 不是 mock 掉动作分支的单测：帧由 Hub 的 frame() 生成，告警行由 SQLite 真实
 * 写入；轮询采集（读 latest）与推送采集（samples 覆盖）两条入口都覆盖。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import { AlarmSocketHub } from '../backend/service/alarm-socket-hub.ts'
import { NotifySocketPort } from '../backend/service/notify-socket-port.ts'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import {
  RuleEventDispatcher,
  type RuleTelemetrySampleValue,
} from '../backend/service/rule-event-dispatcher.ts'
import { parseAlarmFrame } from '../frontend/views/iot/alert/alarm/alarmSocket.mjs'
import type { RuleDsl } from '../shared/index.ts'

type Row = Record<string, unknown>

const ALARM_DDL = `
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

/** 采集落库后的真实表形状：设备 / 图节点 / 物模型 / 当前值快照。 */
function createDatabase(latestValue: string): Database {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE iot_device (
      id INTEGER PRIMARY KEY, name TEXT, device_key TEXT, status INTEGER,
      device_status TEXT, product_id INTEGER, tenant_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0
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
      id INTEGER PRIMARY KEY, name TEXT, product_key TEXT,
      category_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE iot_aggregate_latest (
      device_node_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT,
      PRIMARY KEY(device_node_id, identifier)
    );
    CREATE TABLE iot_observed_event (
      device_node_id INTEGER NOT NULL, interaction_key TEXT NOT NULL
    );
    CREATE TABLE iot_assembly_state (owner_id INTEGER PRIMARY KEY, private_model TEXT);
    ${ALARM_DDL}

    INSERT INTO iot_product(id, name, product_key, category_id, deleted)
      VALUES (10, '反应池', 'reactor', NULL, 0);
    INSERT INTO iot_device(id, name, device_key, status, device_status, product_id, tenant_id, deleted)
      VALUES (1, '1号反应池', 'POOL-001', 1, 'ONLINE', 10, NULL, 0);
    INSERT INTO iot_node(id, source_type, source_id, archived, tenant_id)
      VALUES (100, 'iot_device', 1, 0, NULL);
    INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
      VALUES (100, 10, 'PRODUCT');
    INSERT INTO base_node_relation(from_node_id, to_node_id, relation)
      VALUES (100, 20, 'MODEL');
    INSERT INTO iot_model_document(id, document)
      VALUES (20, '{"properties":{"temperature":{"title":"温度","type":"number"}}}');
    INSERT INTO iot_aggregate_latest(device_node_id, identifier, value)
      VALUES (100, 'temperature', '${latestValue.replaceAll("'", "''")}');
  `)
  return db
}

/** 让 `db.client().rawSql()` 返回带列元数据的数组行，与 tgm-ext 契约一致。 */
function rawSqlOf(db: Database) {
  return async (sql: string, params: readonly unknown[] = []): Promise<readonly (readonly unknown[])[]> => {
    const statement = db.query(sql)
    const rows = statement.values(...(params as never[])) as unknown[][]
    recordRawSqlMeta(rows, { rowCount: rows.length, columns: statement.columnNames })
    return rows
  }
}

/** 真实 AlarmSocketHub 的最小连接桩：记录服务端发出的每一帧。 */
class RecordingSocket {
  readyState = 1
  readonly frames: string[] = []
  send(data: string): void {
    this.frames.push(data)
  }
  close(): void {
    this.readyState = 3
  }
}

const dsl: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'pool_temp_high',
  name: '反应池温度过高',
  scope: { rootFact: 'device' },
  when: {
    type: 'CONDITION',
    source: 'device',
    predicate: {
      type: 'CONDITION',
      left: 'device.telemetry.temperature',
      operator: 'GT',
      right: 80,
    },
  },
  then: [
    {
      id: 'websocket_popup',
      action: 'SHOW_POPUP',
      params: { level: 5, messageTemplate: '${rootObjectName}温度 ${device.telemetry.temperature}' },
    },
    {
      id: 'create_alarm',
      action: 'CREATE_ALARM',
      params: { level: 5, messageTemplate: '${rootObjectName}温度 ${device.telemetry.temperature}，超过 80' },
    },
  ],
  triggerModes: ['EVENT'],
  testSamples: [],
}

interface ScenarioOptions {
  /** 采集轮询写入 `iot_aggregate_latest` 的当前值。 */
  latest: string
  /** 推送采集随事件带来的本批样本；有值时覆盖 latest 进入本次求值。 */
  samples?: readonly RuleTelemetrySampleValue[]
  /** 覆盖默认 DSL，用于验证 TypeScript 文案回调。 */
  dsl?: RuleDsl
}

async function runScenario(options: ScenarioOptions) {
  const db = createDatabase(options.latest)
  const rawSql = rawSqlOf(db)
  const activeDsl = options.dsl ?? dsl
  const version = {
    id: 'v1',
    ruleId: 'r1',
    version: 1,
    ruleCode: activeDsl.ruleCode,
    name: activeDsl.name,
    publishedAt: new Date().toISOString(),
    dsl: activeDsl,
    tenantId: null,
  }
  const executions: unknown[] = []
  const store = {
    activeVersions: async () => [version],
    version: async () => ({ ...version, dsl: activeDsl }),
    updateEpisode: async () => ({ id: 'ep1' }),
    saveExecution: async (input: unknown) => {
      executions.push(input)
      return input
    },
  }
  const runtimeDb = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async <T>(work: (session: {
        query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }>
        sql: { rawSql: typeof rawSql }
      }) => Promise<T>): Promise<T> => {
        db.exec('BEGIN')
        try {
          const result = await work({
            query: async (sql, params = []) => {
              const statement = db.query(sql)
              const rows = statement.all(...(params as never[])) as Row[]
              return { rows, rowCount: rows.length }
            },
            sql: { rawSql },
          })
          db.exec('COMMIT')
          return result
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      },
    }),
    client: () => ({ rawSql }),
    query: async (sql: string, params: readonly unknown[] = []) => {
      const statement = db.query(sql)
      const rows = statement.all(...(params as never[])) as Row[]
      return { rows, rowCount: rows.length }
    },
  }

  const hub = new AlarmSocketHub({
    verifyAccess: async () => ({ principal: { userId: 7, tenantId: null } }),
  })
  const socket = new RecordingSocket()
  hub.add(socket, null, '7')
  hub.handleMessage(socket, JSON.stringify({
    type: 'iot.fault-alarm.subscribe',
    content: JSON.stringify({ subscribed: true }),
  }))
  const sockets = new NotifySocketPort()
  sockets.setHub(hub)

  const engine = new RuleEngineService(
    runtimeDb as never,
    {} as never,
    store as never,
    { appendInSession: async () => '501' } as never,
    { dispatch: async () => undefined } as never,
    undefined,
    sockets,
  )
  const dispatcher = new RuleEventDispatcher(store as never, engine)

  try {
    const dispatchResult = await dispatcher.dispatch({
      nodeId: '100',
      deviceId: '1',
      tenantId: null,
      identifiers: ['temperature'],
      ...(options.samples === undefined ? {} : { samples: options.samples }),
      atMillis: Date.now(),
    })
    const alarm = db.query(
      'SELECT alarm_level, alarm_status, rule_code, device_id, alarm_content FROM iot_fault_alarm',
    ).get() as Row | null
    const alarmEvents = socket.frames
      .map((frame) => JSON.parse(frame) as { type: string; content: string })
      .filter((frame) => frame.type === 'app-event')
      .map((frame) => JSON.parse(frame.content) as { topic: string; type: string; payload: Row })
      .filter((event) => event.type === 'iot.fault-alarm.created')
    const rawFrame = socket.frames.find((frame) => frame.includes('iot.fault-alarm.created'))
    return {
      dispatchResult,
      alarm,
      alarmEvents,
      parsed: rawFrame === undefined ? null : parseAlarmFrame(rawFrame),
      executions,
    }
  } finally {
    db.close()
  }
}

describe('采集数据 → 规则命中 → 告警入库 + WebSocket 弹窗', () => {
  test('轮询 latest 中的 95 度真实触发告警，并推送前端可解析的 app-event 帧', async () => {
    const result = await runScenario({ latest: '95' })
    expect(result.dispatchResult).toEqual({ scanned: 1, executed: 1, failed: 0 })

    expect(result.alarm).toEqual({
      alarm_level: '5',
      alarm_status: 'ACTIVE',
      rule_code: 'pool_temp_high',
      device_id: 1,
      alarm_content: '1号反应池温度 95，超过 80',
    })

    expect(result.alarmEvents).toHaveLength(1)
    const event = result.alarmEvents[0]!
    expect(event.topic).toBe('iot.fault-alarm')
    expect(event.type).toBe('iot.fault-alarm.created')
    expect(event.payload).toMatchObject({
      notifyDelivery: true,
      popup: true,
      alarmLevel: 5,
      alarmContent: '1号反应池温度 95',
      content: '1号反应池温度 95',
      title: '规则通知',
    })
    expect(event.payload.eventId).toContain('rule-popup:pool_temp_high:')

    // 前端真实解析器拿到同一帧：来电弹窗分支要求 kind=alarm + notifyDelivery。
    expect(result.parsed).toMatchObject({
      kind: 'alarm',
      type: 'iot.fault-alarm.created',
      payload: {
        notifyDelivery: true,
        title: '规则通知',
        alarmContent: '1号反应池温度 95',
      },
    })
    expect(result.executions).toHaveLength(1)
  })

  test('推送采集 samples 覆盖过期 latest：latest=60、样本=95 时仍然告警并弹窗', async () => {
    const result = await runScenario({
      latest: '60',
      samples: [{ identifier: 'temperature', value: 95, quality: 'GOOD' }],
    })
    expect(result.dispatchResult).toEqual({ scanned: 1, executed: 1, failed: 0 })
    expect(result.alarm).toMatchObject({
      alarm_level: '5',
      alarm_status: 'ACTIVE',
      alarm_content: '1号反应池温度 95，超过 80',
    })
    expect(result.alarmEvents).toHaveLength(1)
    expect(result.parsed).toMatchObject({
      kind: 'alarm',
      payload: { notifyDelivery: true, alarmContent: '1号反应池温度 95' },
    })
  })

  test('TS 回调模式：告警正文与弹窗正文都由服务端真实执行脚本生成', async () => {
    const scriptDsl: RuleDsl = {
      ...dsl,
      then: [
        {
          id: 'websocket_popup',
          action: 'SHOW_POPUP',
          params: {
            level: 5,
            messageMode: 'SCRIPT',
            messageScript: 'export default (datas: RuleMessageDatas): string => `脚本:${datas.rootObjectName}温度 ${datas.facts["device.telemetry.temperature"]}`',
          },
        },
        {
          id: 'create_alarm',
          action: 'CREATE_ALARM',
          params: {
            level: 5,
            messageMode: 'SCRIPT',
            messageScript: 'export default (datas: RuleMessageDatas): string => `脚本告警:${datas.rootObjectName}温度 ${datas.facts["device.telemetry.temperature"]}`',
          },
        },
      ],
    }
    const result = await runScenario({ latest: '95', dsl: scriptDsl })
    expect(result.alarm).toMatchObject({
      alarm_level: '5',
      alarm_status: 'ACTIVE',
      alarm_content: '脚本告警:1号反应池温度 95',
    })
    expect(result.alarmEvents).toHaveLength(1)
    expect(result.alarmEvents[0]?.payload).toMatchObject({
      notifyDelivery: true,
      alarmContent: '脚本:1号反应池温度 95',
    })
    expect(result.parsed).toMatchObject({
      kind: 'alarm',
      payload: { alarmContent: '脚本:1号反应池温度 95' },
    })
  })

  test('低于阈值时两种动作都不产生副作用', async () => {
    const result = await runScenario({ latest: '60' })
    expect(result.alarm).toBeNull()
    expect(result.alarmEvents).toHaveLength(0)
    expect(result.parsed).toBeNull()
  })
})
