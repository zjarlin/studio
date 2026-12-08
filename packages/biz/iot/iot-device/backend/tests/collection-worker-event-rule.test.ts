import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import type { DeviceClientRuntime, DeviceEvent, DeviceEventSubscription } from '@zjarlin/device-client-ts/backend'
import type { DeviceEventSubscriptionHandle } from '@zjarlin/device-client-ts/shared/contract'
import type { AssemblyView, EventBinding } from '../../shared/assembly.ts'
import { createRuleRuntime, type RuleRuntime } from '../../../iot-alert/backend/service/rule-runtime-factory.ts'
import { CollectionWorker } from '../runtime/collection-worker.ts'
import { RuntimeTelemetryStore } from '../runtime/telemetry-store.ts'
import type { AssemblyViewService } from '../service/assembly-view-service.ts'
import type { PlcRuntime } from '../runtime/plc-runtime.ts'
import {
  clearObservedEventListeners,
  clearTelemetrySampleListeners,
  subscribeObservedEventCommitted,
  subscribeTelemetrySampleEvents,
} from '../runtime/telemetry-event-bus.ts'

/**
 * 协议原生事件到规则告警的端到端接线。
 *
 * 这条链路跨两个功能包，两边的单测各自都可能是绿的：worker 证明回调交给了
 * store，store 证明事件写进了表并发上总线，规则包证明总线事件能派发。真正
 * 容易断的是中间三次交接——worker 使用了错误的 revision、store 提交后没有
 * 发总线、规则包订阅了另一条总线。这里用真实 SQLite、真实 store、真实 worker
 * 与真实规则运行时跑一遍，只在协议客户端和装配视图处放替身。
 */

function sqliteDb(): { raw: Database; db: never } {
  const raw = new Database(':memory:')
  raw.exec(`
    CREATE TABLE iot_device (
      id INTEGER PRIMARY KEY, name TEXT, node_type TEXT NOT NULL, create_time TIMESTAMP NOT NULL,
      update_time TIMESTAMP, updater INTEGER, creator INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
      status INTEGER NOT NULL DEFAULT 1, active_time TIMESTAMP, address TEXT, device_key TEXT,
      device_status TEXT, image TEXT, industry_type TEXT, install_date DATE, keepalive_time INTEGER,
      latitude NUMERIC, longitude NUMERIC, offline_time TIMESTAMP, online_time TIMESTAMP,
      rated_current REAL, rule_plan_id INTEGER, serial_number TEXT, topology_limit_current REAL,
      video_url TEXT, config TEXT, display_config TEXT, area_id INTEGER, project_id INTEGER,
      product_id INTEGER, tenant_id INTEGER
    );
    CREATE TABLE iot_product (
      id INTEGER PRIMARY KEY, name TEXT, deleted INTEGER NOT NULL DEFAULT 0, product_key TEXT,
      category_id INTEGER
    );
    CREATE TABLE iot_product_category (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE iot_node (
      id INTEGER PRIMARY KEY, source_type TEXT, source_id INTEGER, tenant_id INTEGER,
      kind TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE base_node_relation (
      id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, graph_id INTEGER,
      graph_version INTEGER NOT NULL DEFAULT 1, from_node_id INTEGER NOT NULL, to_node_id INTEGER NOT NULL,
      relation TEXT NOT NULL, slot TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_assembly_state (
      owner_id INTEGER PRIMARY KEY, revision TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
      private_model TEXT
    );
    CREATE TABLE iot_model_document (
      id INTEGER PRIMARY KEY, model_key TEXT NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL,
      document TEXT NOT NULL, digest TEXT NOT NULL, created_at TIMESTAMP NOT NULL
    );
    CREATE TABLE iot_component_instance (
      id INTEGER PRIMARY KEY, component_key TEXT NOT NULL, instance_key TEXT NOT NULL, title TEXT NOT NULL
    );
    CREATE TABLE iot_interaction_instance (id INTEGER PRIMARY KEY, identifier TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE TABLE iot_observed_event (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device_node_id INTEGER NOT NULL, tenant_id INTEGER,
      configuration_revision TEXT NOT NULL, interaction_key TEXT NOT NULL, source TEXT NOT NULL,
      source_time TIMESTAMP, received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000), data TEXT
    );
    CREATE TABLE iot_aggregate_latest (
      property_id INTEGER PRIMARY KEY, device_node_id INTEGER NOT NULL, sampled_at TIMESTAMP NOT NULL,
      identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT NOT NULL, source_time TIMESTAMP,
      error TEXT
    );
    CREATE TABLE iot_aggregate_telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT, sampled_at TIMESTAMP NOT NULL, property_id TEXT NOT NULL,
      device_node_id TEXT NOT NULL, tenant_id INTEGER, configuration_revision TEXT NOT NULL,
      identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT NOT NULL,
      source_time TIMESTAMP, error TEXT, provenance TEXT
    );
    CREATE TABLE iot_connection_collection_state (
      device_node_id TEXT NOT NULL, connection_id TEXT NOT NULL, configuration_revision TEXT NOT NULL,
      last_attempt_at TIMESTAMP, last_success_at TIMESTAMP, next_poll_at TIMESTAMP,
      failures INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, error TEXT,
      PRIMARY KEY (device_node_id, connection_id)
    );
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
    CREATE TABLE iot_rule_event_consume (
      observed_event_id INTEGER NOT NULL, rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER, device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT, lease_until INTEGER, consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (observed_event_id, rule_version_id)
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
  const db = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async (work: (session: unknown) => Promise<unknown>) => await work(db),
    }),
    dialect: () => 'sqlite' as const,
    query: async (sql: string, params: readonly unknown[] = []) => {
      const statement = raw.prepare(sql)
      if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
        const result = statement.run(...(params as never[]))
        return {
          rows: /RETURNING/i.test(sql) ? [{ id: result.lastInsertRowid }] : [],
          rowCount: result.changes,
        }
      }
      return { rows: statement.all(...(params as never[])) as Array<Record<string, unknown>>, rowCount: 0 }
    },
    transaction: async (work: (session: unknown) => Promise<unknown>) => await work(db),
  }
  return { raw, db: db as never }
}

const CONNECTION = {
  id: 'c-opcua',
  name: 'opcua-main',
  protocolCode: 'opcua',
  driverId: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840',
  timeoutMillis: 1_000,
  intervalMillis: 1_000,
  enabled: true,
} as const

const EVENT: EventBinding = {
  key: 'alarm',
  connectionId: 'c-opcua',
  subscription: { address: 'ns=2;s=Events', fields: ['Severity'] },
  intervalMillis: 1_000,
}

const VIEW = {
  owner: { kind: 'DEVICE', id: '2001' },
  nodeId: '3001',
  revision: '5',
  configuration: {
    expectedRevision: '5',
    enabled: true,
    modelId: null,
    productId: null,
    components: [],
    connectionId: null,
    connections: [CONNECTION],
    properties: [],
    actions: [],
    events: [EVENT],
  },
  models: [],
  interactions: [],
} as unknown as AssemblyView

function seed(raw: Database): void {
  const ruleDsl = {
    dslVersion: '1.0',
    ruleCode: 'event_alarm',
    name: '事件告警',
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
  const privateModel = JSON.stringify({
    events: {
      alarm: {
        title: '报警',
        data: {
          type: 'object',
          properties: { Severity: { type: 'integer' } },
        },
      },
    },
  })
  raw.exec(`
    INSERT INTO iot_device(id, name, node_type, create_time, deleted, status, device_key, tenant_id)
      VALUES (2001, '1号泵', 'DEVICE', 1, 0, 1, 'PUMP-001', 7);
    INSERT INTO iot_node(id, source_type, source_id, tenant_id, kind, archived, created_at)
      VALUES (3001, 'iot_device', 2001, 7, 'DEVICE', 0, 1);
    INSERT INTO iot_assembly_state(owner_id, revision, enabled, private_model)
      VALUES (3001, '5', 1, '${privateModel}');
    INSERT INTO iot_rule_definition(id, rule_code, name, status, draft_dsl, published_version, tenant_id, deleted, create_time, update_time)
      VALUES (5001, 'event_alarm', '事件告警', 'PUBLISHED', '${JSON.stringify(ruleDsl)}', 1, 7, 0, 1, 1);
    INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled, tenant_id, published_at)
      VALUES (6001, 5001, 1, 'event_alarm', '事件告警', '${JSON.stringify(ruleDsl)}', '{}', 7, 1);
  `)
}

function count(raw: Database, sql: string): string {
  const row = raw.query(sql).get() as { readonly n?: string | number | bigint } | null
  return String(row?.n ?? 0)
}

describe('采集事件到规则告警', () => {
  test('协议事件经 revision 守卫落库后触发规则并写告警', async () => {
    const { raw, db } = sqliteDb()
    seed(raw)
    clearObservedEventListeners()
    clearTelemetrySampleListeners()
    let runtime: RuleRuntime | undefined
    let worker: CollectionWorker | undefined
    const warnings: Array<{ readonly message: string; readonly fields: unknown }> = []
    let cancelCalls = 0
    try {
      const store = new RuntimeTelemetryStore(db)
      runtime = createRuleRuntime({
        db: db as never,
        subscribeTelemetry: subscribeTelemetrySampleEvents,
        subscribeObserved: subscribeObservedEventCommitted,
        scheduleIntervalMillis: null,
        logger: {
          warn: (message, fields) => {
            warnings.push({ message, fields })
          },
        },
      })
      const views = {
        view: async () => VIEW,
      } as unknown as AssemblyViewService
      const plc = { close: async () => undefined } as unknown as PlcRuntime
      let listener: ((event: DeviceEvent) => void | Promise<void>) | undefined
      const devices = {
        supports: () => true,
        supportsEvents: () => true,
        isConnected: () => true,
        readMany: async () => [],
        subscribeEvents: async (
          _connection: typeof CONNECTION,
          _subscription: DeviceEventSubscription,
          onEvent: (event: DeviceEvent) => void | Promise<void>,
        ): Promise<DeviceEventSubscriptionHandle> => {
          listener = onEvent
          return {
            cancel: async () => {
              cancelCalls += 1
            },
            closed: new Promise<void>(() => undefined),
          }
        },
        close: async () => undefined,
      } as unknown as DeviceClientRuntime
      worker = new CollectionWorker(views, store, plc, devices, { tickIntervalMs: 0 })
      await worker.tick()
      const subscribeDeadline = Date.now() + 1_000
      while (listener === undefined && Date.now() < subscribeDeadline) {
        await Bun.sleep(5)
      }
      expect(listener).toBeDefined()
      await listener?.({ data: { Severity: 500 }, sourceTimeMillis: 1_900_000_000_000 })
      const deadline = Date.now() + 1_000
      while (count(raw, 'SELECT CAST(COUNT(*) AS TEXT) AS n FROM iot_fault_alarm') === '0' && Date.now() < deadline) {
        await Bun.sleep(5)
      }
      expect(count(raw, 'SELECT CAST(COUNT(*) AS TEXT) AS n FROM iot_observed_event')).toBe('1')
      expect(count(raw, 'SELECT CAST(COUNT(*) AS TEXT) AS n FROM iot_fault_alarm')).toBe('1')
      expect(count(raw, "SELECT CAST(COUNT(*) AS TEXT) AS n FROM iot_fault_alarm WHERE trigger_source = 'RULE_ENGINE'")).toBe('1')
      expect(count(raw, 'SELECT CAST(COUNT(*) AS TEXT) AS n FROM iot_rule_execution')).toBe('1')
      expect(warnings).toEqual([])
      await worker.dispose()
      expect(cancelCalls).toBe(1)
    } finally {
      await worker?.dispose()
      await runtime?.dispose()
      raw.close()
    }
  })
})
