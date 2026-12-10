/**
 * 独立进程规则运行时工厂：两条总线真的进入派发器，通知渠道不产生假回执，
 * 退订后事件不再触发规则。
 *
 * 这里不连真实收集器：派发器与引擎用真实 `RuleEventDispatcher`，但总线订阅与
 * 规则版本查询换成探针，聚焦工厂自身的接线与生命周期。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import {
  createRuleRuntime,
  type CreateRuleRuntimeOptions,
} from '../backend/service/rule-runtime-factory.ts'
import type { RuleObservedEvent, RuleTelemetryEvent } from '../backend/service/rule-event-dispatcher.ts'

function memoryBus<T>() {
  const listeners = new Set<(event: T) => void>()
  return {
    subscribe(listener: (event: T) => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit(event: T): void {
      for (const listener of [...listeners]) listener(event)
    },
    get size(): number {
      return listeners.size
    },
  }
}

/**
 * 测试库：列名与真实 SQLite 迁移一致，只保留本链路读写的表。
 *
 * 不可用「一律返回空行」的假 Db 代替：规则版本、设备、告警幂等与通知策略都靠
 * SQL 真实筛选，假空行会让派发器静默执行 0 条规则，测试变成假绿。
 */
function createDb(seed: (db: Database) => void = () => undefined) {
  const sqlite = new Database(':memory:')
  sqlite.exec(`
    CREATE TABLE iot_rule_definition (
      id INTEGER PRIMARY KEY, rule_code TEXT NOT NULL, name TEXT NOT NULL, description TEXT,
      status TEXT NOT NULL, draft_version INTEGER NOT NULL DEFAULT 1, draft_dsl TEXT NOT NULL,
      validation TEXT, published_version INTEGER, tenant_id INTEGER, creator INTEGER, updater INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_rule_version (
      id INTEGER PRIMARY KEY, rule_id INTEGER NOT NULL, version INTEGER NOT NULL,
      rule_code TEXT NOT NULL, name TEXT NOT NULL, dsl TEXT NOT NULL, compiled TEXT NOT NULL,
      published_by INTEGER, published_at TIMESTAMP NOT NULL, tenant_id INTEGER,
      UNIQUE(rule_id, version)
    );
    CREATE TABLE iot_rule_execution (
      id INTEGER PRIMARY KEY, rule_version_id INTEGER NOT NULL, episode_id INTEGER,
      trigger_mode TEXT NOT NULL, matched INTEGER NOT NULL, evaluated_at TIMESTAMP NOT NULL,
      duration_millis INTEGER NOT NULL, root_object_id TEXT NOT NULL, root_object_name TEXT NOT NULL,
      facts TEXT NOT NULL, evidence TEXT NOT NULL, action_results TEXT NOT NULL, tenant_id INTEGER
    );
    CREATE TABLE iot_rule_episode (
      id INTEGER PRIMARY KEY, rule_version_id INTEGER NOT NULL, scope_object_id TEXT NOT NULL,
      scope_object_name TEXT NOT NULL, state TEXT NOT NULL, started_at TIMESTAMP NOT NULL,
      last_evaluated_at TIMESTAMP NOT NULL, ended_at TIMESTAMP, end_reason TEXT,
      match_ratio REAL, matched_count INTEGER, total_count INTEGER, tenant_id INTEGER,
      UNIQUE(rule_version_id, scope_object_id)
    );
    CREATE UNIQUE INDEX uk_iot_rule_episode_active
      ON iot_rule_episode(rule_version_id, scope_object_id) WHERE state='ACTIVE';
    CREATE TABLE iot_rule_telemetry_dispatch (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_node_id INTEGER NOT NULL,
      device_id INTEGER,
      tenant_id INTEGER,
      identifiers TEXT NOT NULL,
      samples TEXT,
      at_millis INTEGER NOT NULL,
      claim_token TEXT,
      lease_until INTEGER,
      dispatched_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    );
    CREATE TABLE iot_rule_telemetry_dispatch_consume (
      dispatch_id INTEGER NOT NULL,
      rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER,
      device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT,
      lease_until INTEGER,
      consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (dispatch_id, rule_version_id)
    );
    CREATE TABLE iot_rule_event_consume (
      observed_event_id INTEGER NOT NULL, rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER, device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT, lease_until INTEGER, consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (observed_event_id, rule_version_id)
    );
    CREATE TABLE iot_device (
      id INTEGER PRIMARY KEY, name TEXT, namespace TEXT, node_type TEXT NOT NULL,
      create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, updater INTEGER, creator INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1, active_time TIMESTAMP,
      address TEXT, device_key TEXT, device_status TEXT, image TEXT, industry_type TEXT,
      install_date DATE, keepalive_time INTEGER, latitude NUMERIC, longitude NUMERIC,
      offline_time TIMESTAMP, online_time TIMESTAMP, rated_current REAL, rule_plan_id INTEGER,
      serial_number TEXT, topology_limit_current REAL, video_url TEXT, config TEXT,
      display_config TEXT, area_id INTEGER, project_id INTEGER, product_id INTEGER, tenant_id INTEGER
    );
    CREATE TABLE iot_product (
      id INTEGER PRIMARY KEY, name TEXT, deleted INTEGER NOT NULL DEFAULT 0, product_key TEXT,
      category_id INTEGER
    );
    CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE iot_node (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_type TEXT, source_id INTEGER,
      tenant_id INTEGER, archived INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE base_node_relation (
      id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, graph_id INTEGER,
      graph_version INTEGER NOT NULL DEFAULT 1, from_node_id INTEGER NOT NULL, to_node_id INTEGER NOT NULL,
      relation TEXT NOT NULL, slot TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_model_document (
      id INTEGER PRIMARY KEY, model_key TEXT NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL,
      document TEXT NOT NULL, digest TEXT NOT NULL, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_component_instance (
      id INTEGER PRIMARY KEY, component_key TEXT NOT NULL, instance_key TEXT NOT NULL, title TEXT NOT NULL
    );
    CREATE TABLE iot_interaction_instance (
      id INTEGER PRIMARY KEY, identifier TEXT NOT NULL, kind TEXT NOT NULL
    );
    CREATE TABLE iot_observed_event (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device_node_id INTEGER NOT NULL, tenant_id INTEGER,
      configuration_revision TEXT NOT NULL, interaction_key TEXT NOT NULL, source TEXT NOT NULL,
      source_time TIMESTAMP, received_at TIMESTAMP NOT NULL, data TEXT, rule_dispatched_at TIMESTAMP
    );
    CREATE TABLE iot_aggregate_latest (
      property_id INTEGER PRIMARY KEY, device_node_id INTEGER NOT NULL, sampled_at TIMESTAMP NOT NULL,
      identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT NOT NULL,
      source_time TIMESTAMP, error TEXT
    );
    CREATE TABLE iot_fault_alarm (
      id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, updater INTEGER,
      creator INTEGER, tenant_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0, alarm_content TEXT,
      alarm_level TEXT, alarm_status TEXT, alarm_time TIMESTAMP, alarm_type TEXT, fault_type TEXT,
      metric_code TEXT, metric_name TEXT, metric_value TEXT, process_description TEXT,
      process_status TEXT, process_time TIMESTAMP, recover_time TIMESTAMP, remark TEXT,
      rule_code TEXT, rule_name TEXT, threshold_value TEXT, trigger_source TEXT, device_id INTEGER,
      processor_id INTEGER, firing_since TIMESTAMP, dedup_key TEXT, last_notified_at TIMESTAMP
    );
    CREATE TABLE iot_alarm_lifecycle_event (
      id INTEGER PRIMARY KEY, tenant_id INTEGER, alarm_id INTEGER, event_type TEXT,
      from_state TEXT, to_state TEXT, note TEXT, occurred_at TIMESTAMP, actor_id INTEGER
    );
    CREATE TABLE iot_alarm_event_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, event_type TEXT NOT NULL,
      payload TEXT NOT NULL, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_policy (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, name TEXT NOT NULL, description TEXT,
      status INTEGER NOT NULL DEFAULT 1, match_conditions TEXT NOT NULL DEFAULT '{}',
      effective_window TEXT, repeat_interval_seconds INTEGER, escalation_policy_id INTEGER,
      created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_policy_channel (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, policy_id INTEGER NOT NULL,
      level INTEGER NOT NULL, channel INTEGER NOT NULL, template_code TEXT, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_group (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, name TEXT NOT NULL, description TEXT,
      status INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_group_member (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, group_id INTEGER NOT NULL,
      member_type TEXT NOT NULL, member_id INTEGER NOT NULL, channel INTEGER, contact_override TEXT,
      created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_delivery (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, event_id TEXT NOT NULL,
      policy_id INTEGER, channel INTEGER NOT NULL, recipient TEXT, message TEXT,
      repeat_interval_seconds INTEGER, state TEXT NOT NULL DEFAULT 'PENDING',
      attempts INTEGER NOT NULL DEFAULT 0, sent_at TIMESTAMP, error TEXT, external_id TEXT,
      created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_silence (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, matcher TEXT NOT NULL DEFAULT '{}',
      starts_at TIMESTAMP NOT NULL, ends_at TIMESTAMP NOT NULL, reason TEXT NOT NULL,
      status INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_notify_inhibit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, source_matcher TEXT NOT NULL DEFAULT '{}',
      target_matcher TEXT NOT NULL DEFAULT '{}', equal_labels TEXT NOT NULL DEFAULT '[]',
      status INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE system_notify_template (code TEXT, content TEXT);
    CREATE TABLE system_user_message (
      id TEXT PRIMARY KEY, create_time INTEGER, update_time INTEGER, creator INTEGER,
      updater INTEGER, tenant_id INTEGER, user_id INTEGER, type TEXT, source_id INTEGER,
      urgent_status TEXT, title TEXT, content TEXT, params TEXT, read_status INTEGER, read_time INTEGER
    );
  `)
  seed(sqlite)
  const grm = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async (work: (session: never) => Promise<unknown>) => await work(grm as never),
    }),
    dialect: () => 'sqlite' as const,
    query: async (sql: string, params: readonly unknown[] = []) => {
      const statement = sqlite.prepare(sql)
      if (/\bRETURNING\b/i.test(sql)) {
        const rows = statement.all(...(params as never[])) as Array<Record<string, unknown>>
        return { rows, rowCount: rows.length }
      }
      if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
        const result = statement.run(...(params as never[]))
        return { rows: [], rowCount: result.changes }
      }
      return { rows: statement.all(...(params as never[])) as Array<Record<string, unknown>>, rowCount: 0 }
    },
    transaction: async (work: (session: never) => Promise<unknown>) => await work(grm as never),
  }
  return { sqlite, db: grm }
}

function runtime(
  seed?: (db: Database) => void,
  options: Partial<CreateRuleRuntimeOptions> = {},
) {
  const telemetry = memoryBus<RuleTelemetryEvent>()
  const observed = memoryBus<RuleObservedEvent>()
  const warnings: string[] = []
  const { db, sqlite } = createDb(seed)
  const created = createRuleRuntime({
    db: db as never,
    subscribeTelemetry: telemetry.subscribe,
    subscribeObserved: observed.subscribe,
    logger: {
      warn: (message, fields) => warnings.push(`${message}:${JSON.stringify(fields ?? {})}`),
    },
    ...options,
  })
  return { created, telemetry, observed, sqlite, warnings }
}

/** 等异步派发落地；上限避免断言失败时挂死。 */
async function flushUntil(predicate: () => boolean, timeoutMillis = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMillis
  while (!predicate() && Date.now() < deadline) {
    await Bun.sleep(5)
  }
}

function alarmCount(db: Database): number {
  const row = db.query('SELECT COUNT(*) AS n FROM iot_fault_alarm').get() as { readonly n?: unknown } | null
  return Number(row?.n ?? 0)
}

const telemetryEvent: RuleTelemetryEvent = {
  nodeId: '3001',
  deviceId: '2001',
  tenantId: null,
  identifiers: ['temperature'],
  atMillis: 1,
}

const observedEvent: RuleObservedEvent = {
  eventId: '9007199254740993',
  nodeId: '3001',
  deviceId: '2001',
  tenantId: '2080523674778288136',
  key: 'alarm',
  source: 'opcua',
  sourceTimeMillis: null,
  receivedAtMillis: 1,
  data: { Severity: 500 },
}

describe('独立进程规则运行时工厂', () => {
  test('两条总线都接到派发器，退订后都不再触发', async () => {
    const { created, telemetry, observed } = runtime()
    try {
      expect(telemetry.size).toBe(1)
      expect(observed.size).toBe(1)
      telemetry.emit(telemetryEvent)
      observed.emit(observedEvent)
      // 派发器是包级对象；这里只证明两条订阅确实建立，不依赖规则库返回。
      await Bun.sleep(0)
    } finally {
      created.dispose()
    }
    expect(telemetry.size).toBe(0)
    expect(observed.size).toBe(0)
  })

  test('dispose 幂等', () => {
    const { created, telemetry, observed } = runtime()
    created.dispose()
    created.dispose()
    expect(telemetry.size).toBe(0)
    expect(observed.size).toBe(0)
  })

  test('独立进程的未装配渠道落 FAILED 回执，不假报成功', async () => {
    const { created, sqlite } = runtime()
    try {
      const plan = {
        eventId: '1001',
        policyId: '1',
        level: 10,
        recipient: '1001',
        message: '温度过高',
        repeatIntervalSeconds: null,
      }
      const summary = await created.notification.dispatchPlans([
        { ...plan, channel: 4, eventId: 'ws' },
        { ...plan, channel: 1, eventId: 'sms' },
        { ...plan, channel: 2, eventId: 'mail' },
      ], null)
      expect(summary).toEqual({ planned: 3, sent: 0, failed: 3, suppressedReason: null })
      const rows = sqlite.query('SELECT event_id, channel, state, error, external_id FROM iot_notify_delivery ORDER BY channel').all() as Array<Record<string, unknown>>
      expect(rows.map((row) => [row.channel, row.state, row.external_id])).toEqual([
        [1, 'FAILED', null],
        [2, 'FAILED', null],
        [4, 'FAILED', null],
      ])
      expect(String(rows[0]?.error)).toContain('渠道 1')
      expect(String(rows[1]?.error)).toContain('渠道 2')
      expect(String(rows[2]?.error)).toContain('WebSocket')
    } finally {
      created.dispose()
      sqlite.close()
    }
  })

  test('站内信渠道复用既有实现，收件人非法时如实落 FAILED', async () => {
    const { created, sqlite } = runtime()
    try {
      const summary = await created.notification.dispatchPlans([{
        eventId: '1001',
        policyId: '1',
        level: 10,
        channel: 3,
        recipient: 'not-a-user',
        message: '温度过高',
        repeatIntervalSeconds: null,
      }], null)
      expect(summary).toEqual({ planned: 1, sent: 0, failed: 1, suppressedReason: null })
      const row = sqlite.query('SELECT state, error FROM iot_notify_delivery').get() as Record<string, unknown>
      expect(row.state).toBe('FAILED')
      // 发送器把 `system_user_message` 写入失败或收件人非法都包成失败；
      // 这里不依赖表结构，只证明渠道 3 仍走默认实现而不是被独立发送器吞掉。
      expect(String(row.error)).toContain('站内信收件人不是有效用户编号')
    } finally {
      created.dispose()
      sqlite.close()
    }
  })

  test('独立进程内，已提交事件经工厂派发后真的写入告警与执行记录', async () => {
    const ruleDsl = {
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
          right: 300,
        },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['EVENT'],
      testSamples: [],
    }
    const { created, observed, sqlite, warnings } = runtime((db) => {
      db.exec(`
        INSERT INTO iot_device(id, name, node_type, create_time, deleted, status, device_key)
          VALUES (2001, '1号泵', 'DEVICE', 1, 0, 1, 'PUMP-001');
        INSERT INTO iot_node(id, kind, source_type, source_id, archived, created_at)
          VALUES (3001, 'DEVICE', 'iot_device', 2001, 0, 1);
        INSERT INTO iot_node(id, kind, source_type, source_id, archived, created_at)
          VALUES (7001, 'MODEL', NULL, NULL, 0, 1);
        INSERT INTO iot_model_document(id, model_key, version, title, document, digest, created_at)
          VALUES (7001, 'pump', 1, '水泵', '${'{"events":{"alarm":{"title":"报警","data":{"type":"object","properties":{"Severity":{"type":"integer"}}}}}}'}', 'digest', 1);
        INSERT INTO base_node_relation(id, create_time, from_node_id, to_node_id, relation)
          VALUES (8001, 1, 3001, 7001, 'MODEL');
        INSERT INTO iot_observed_event(id, device_node_id, configuration_revision,
          interaction_key, source, source_time, received_at, data, rule_dispatched_at)
          VALUES (9007199254740993, 3001, '5', 'alarm', 'opcua', NULL, 1,
            '{"Severity":500}', NULL);
        INSERT INTO iot_rule_definition(id, rule_code, name, status, draft_dsl,
          published_version, deleted, create_time, update_time)
          VALUES (5001, 'event_alarm', '事件告警', 'PUBLISHED',
            '${JSON.stringify(ruleDsl)}', 1, 0, 1, 1);
        INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled,
          published_at)
          VALUES (6001, 5001, 1, 'event_alarm', '事件告警', '${JSON.stringify(ruleDsl)}', '{}', 1);
      `)
    })
    try {
      observed.emit({
        eventId: '9007199254740993',
        nodeId: '3001',
        deviceId: '2001',
        tenantId: null,
        key: 'alarm',
        source: 'opcua',
        sourceTimeMillis: null,
        receivedAtMillis: 1,
        data: { Severity: 500 },
      })
      await flushUntil(() => {
        const row = sqlite.query(
          'SELECT rule_dispatched_at FROM iot_observed_event WHERE CAST(id AS TEXT) = ?',
        ).get('9007199254740993') as { readonly rule_dispatched_at?: unknown } | null
        return alarmCount(sqlite) > 0 && row?.rule_dispatched_at !== null && row?.rule_dispatched_at !== undefined
      })
      expect(alarmCount(sqlite)).toBe(1)
      const alarm = sqlite.query('SELECT * FROM iot_fault_alarm').get() as Record<string, unknown>
      expect(alarm.metric_value).toBe('500')
      expect(alarm.threshold_value).toBe('300')
      const executions = sqlite.query('SELECT * FROM iot_rule_execution').all() as Array<Record<string, unknown>>
      expect(executions).toHaveLength(1)
      expect(executions[0]?.trigger_mode).toBe('EVENT')
      expect(executions[0]?.matched).toBe(1)
      // 告警 outbox 同时写入一行；它是浏览器断线补发的游标。
      const outbox = sqlite.query('SELECT * FROM iot_alarm_event_outbox').all() as Array<Record<string, unknown>>
      expect(outbox).toHaveLength(1)
      expect(outbox[0]?.event_type).toBe('iot.fault-alarm.created')
      // 同一事件行必须由实时派发写回完成标记，补扫才不会在下一轮重复执行它。
      const observedState = sqlite.query(
        'SELECT rule_dispatched_at FROM iot_observed_event WHERE CAST(id AS TEXT) = ?',
      ).get('9007199254740993') as { readonly rule_dispatched_at?: unknown } | null
      expect(observedState).not.toBeNull()
      expect(observedState?.rule_dispatched_at).not.toBeNull()
      expect(observedState?.rule_dispatched_at).not.toBeUndefined()

      // 目录编译、规则执行或通知派发若被日志器吞掉，这里必须失败而不是只看告警数。
      expect(warnings).toEqual([])
    } finally {
      created.dispose()
      sqlite.close()
    }
  })

  test('退订后已提交事件不再触发规则', async () => {
    const ruleDsl = {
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
          right: 300,
        },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['EVENT'],
      testSamples: [],
    }
    const { created, observed, sqlite } = runtime((db) => {
      db.exec(`
        INSERT INTO iot_device(id, name, node_type, create_time, deleted, status, device_key)
          VALUES (2001, '1号泵', 'DEVICE', 1, 0, 1, 'PUMP-001');
        INSERT INTO iot_node(id, kind, source_type, source_id, archived, created_at)
          VALUES (3001, 'DEVICE', 'iot_device', 2001, 0, 1);
        INSERT INTO iot_node(id, kind, source_type, source_id, archived, created_at)
          VALUES (7001, 'MODEL', NULL, NULL, 0, 1);
        INSERT INTO iot_model_document(id, model_key, version, title, document, digest, created_at)
          VALUES (7001, 'pump', 1, '水泵', '${'{"events":{"alarm":{"title":"报警","data":{"type":"object","properties":{"Severity":{"type":"integer"}}}}}}'}', 'digest', 1);
        INSERT INTO base_node_relation(id, create_time, from_node_id, to_node_id, relation)
          VALUES (8001, 1, 3001, 7001, 'MODEL');
        INSERT INTO iot_rule_definition(id, rule_code, name, status, draft_dsl,
          published_version, deleted, create_time, update_time)
          VALUES (5001, 'event_alarm', '事件告警', 'PUBLISHED',
            '${JSON.stringify(ruleDsl)}', 1, 0, 1, 1);
        INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled,
          published_at)
          VALUES (6001, 5001, 1, 'event_alarm', '事件告警', '${JSON.stringify(ruleDsl)}', '{}', 1);
      `)
    })
    try {
      created.dispose()
      observed.emit({
        eventId: '9007199254740993',
        nodeId: '3001',
        deviceId: '2001',
        tenantId: null,
        key: 'alarm',
        source: 'opcua',
        sourceTimeMillis: null,
        receivedAtMillis: 1,
        data: { Severity: 500 },
      })
      await Bun.sleep(20)
      expect(alarmCount(sqlite)).toBe(0)
    } finally {
      sqlite.close()
    }
  })

  test('dispose 等已开始的规则派发写完再返回，期间不再接收新事件', async () => {
    // 关停顺序是「退订 -> 等写库 -> 关连接」。若只退订就直接返回，调用方关库时
    // 还在跑的规则执行会写失败，且没有补扫。这里把派发入口换成带闸门的探针，
    // 证明 dispose() 会等这条在途派发落定，并且退订后不再接收新事件。
    const state = { entered: 0, completed: 0 }
    const gate = { release: undefined as undefined | (() => void) }
    const { created, observed, sqlite } = runtime()
    const original = created.dispatcher.dispatchObserved.bind(created.dispatcher)
    created.dispatcher.dispatchObserved = async (event, onError) => {
      state.entered += 1
      await new Promise<void>((resolve) => { gate.release = resolve })
      const result = await original(event, onError)
      state.completed += 1
      return result
    }
    try {
      const first: RuleObservedEvent = {
        eventId: '9007199254740993',
        nodeId: '3001',
        deviceId: '2001',
        tenantId: null,
        key: 'alarm',
        source: 'opcua',
        sourceTimeMillis: null,
        receivedAtMillis: 1,
        data: { Severity: 500 },
      }
      observed.emit(first)
      await flushUntil(() => state.entered > 0)
      expect(state.entered).toBe(1)

      const disposal = created.dispose()
      let settled = false
      void disposal.then(() => { settled = true })
      await Bun.sleep(10)
      // 两条总线都已退订，但在途派发尚未落定，dispose 不能提前返回。
      expect(observed.size).toBe(0)
      expect(settled).toBe(false)
      expect(state.completed).toBe(0)

      // 退订之后到达的事件不再进入派发链。
      observed.emit({ ...first, eventId: '9007199254740994', receivedAtMillis: 2 })
      await Bun.sleep(0)
      expect(state.entered).toBe(1)

      gate.release?.()
      await disposal
      expect(settled).toBe(true)
      expect(state.completed).toBe(1)
    } finally {
      gate.release?.()
      await created.dispose()
      sqlite.close()
    }
  })

  test('第二条订阅失败时第一条同步回滚，工厂抛出', () => {
    const { db } = createDb()
    const telemetry = memoryBus<RuleTelemetryEvent>()
    expect(() => createRuleRuntime({
      db: db as never,
      subscribeTelemetry: telemetry.subscribe,
      subscribeObserved: () => {
        throw new Error('事件总线未就绪')
      },
    })).toThrow('事件总线未就绪')
    expect(telemetry.size).toBe(0)
  })
})
