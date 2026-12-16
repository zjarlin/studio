/**
 * 遥测批次的持久派发头与版本级消费账本。
 *
 * 这里用真实 `bun:sqlite` 跑生产 `RuleStore` 与 `RuleEventDispatcher`，只把规则
 * 执行器换成受控替身。重点覆盖补扫真正依赖的状态机：失败后保留待办、下一轮
 * 清理过期占位后重试、两个派发者竞争同一头、旧租约不能收口，以及失败批次的
 * 热重试集合有界。
 */
import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import {
  RuleEventDispatcher,
  type RuleTelemetryEvent,
} from '../backend/service/rule-event-dispatcher.ts'
import { RuleEventReplayScanner } from '../backend/service/rule-event-replay.ts'
import { RuleStore } from '../backend/service/rule-store.ts'
import { fakeSqlClient } from './support/fake-db.ts'
import type { RuleDsl } from '../shared/index.ts'

type Row = Record<string, unknown>

const VERSION_ID = '6001'
const DISPATCH_ID = '1'

const DSL: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'telemetry_alarm',
  name: '遥测告警',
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
  then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
  triggerModes: ['EVENT'],
  testSamples: [],
}

const EVENT: RuleTelemetryEvent = {
  dispatchId: DISPATCH_ID,
  nodeId: '3001',
  deviceId: '2001',
  tenantId: null,
  identifiers: ['temperature'],
  samples: [{ identifier: 'temperature', value: 92, quality: 'OK' }],
  atMillis: 1,
}

interface Harness {
  readonly raw: Database
  readonly db: unknown
  readonly store: RuleStore
  readonly dispose: () => void
}

function harness(): Harness {
  const raw = new Database(':memory:')
  raw.exec(`
    CREATE TABLE iot_rule_definition (
      id INTEGER PRIMARY KEY,
      rule_code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL,
      draft_version INTEGER NOT NULL DEFAULT 1,
      draft_dsl TEXT NOT NULL,
      validation TEXT,
      published_version INTEGER,
      tenant_id INTEGER,
      creator INTEGER,
      updater INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0,
      create_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      update_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    );
    CREATE TABLE iot_rule_version (
      id INTEGER PRIMARY KEY,
      rule_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      rule_code TEXT NOT NULL,
      name TEXT NOT NULL,
      dsl TEXT NOT NULL,
      compiled TEXT NOT NULL,
      published_by INTEGER,
      published_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      tenant_id INTEGER
    );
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
    CREATE TABLE iot_rule_event_consume (
      observed_event_id INTEGER NOT NULL,
      rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER,
      device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT,
      lease_until INTEGER,
      consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (observed_event_id, rule_version_id)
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
    INSERT INTO iot_rule_definition(
      id, rule_code, name, status, draft_dsl, published_version, tenant_id, deleted
    ) VALUES (5001, 'telemetry_alarm', '遥测告警', 'PUBLISHED', '${JSON.stringify(DSL)}', 1, NULL, 0);
    INSERT INTO iot_rule_version(
      id, rule_id, version, rule_code, name, dsl, compiled, tenant_id
    ) VALUES (${VERSION_ID}, 5001, 1, 'telemetry_alarm', '遥测告警', '${JSON.stringify(DSL)}', '{}', NULL);
    INSERT INTO iot_rule_telemetry_dispatch(
      id, device_node_id, device_id, tenant_id, identifiers, samples, at_millis
    ) VALUES (
      ${DISPATCH_ID}, 3001, 2001, NULL, '["temperature"]',
      '[{"identifier":"temperature","value":92,"quality":"OK","sourceTimeMillis":1,"error":null}]', 1
    );
  `)
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const statement = raw.prepare(sql)
    if (/\bRETURNING\b/i.test(sql)) {
      const rows = statement.all(...(params as never[])) as Row[]
      return { rows, rowCount: rows.length }
    }
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...(params as never[]))
      return { rows: [] as Row[], rowCount: result.changes }
    }
    return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
  }
  const db = {
    dialect: () => 'sqlite' as const,
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    query: execute,
    client: () => fakeSqlClient(execute, 'positional'),
    // 这些用例只走遥测通道；事件发现端口保持真实调用形状并返回空批次。
    queries: () => ({ range: async () => [] as Row[] }),
  }
  return {
    raw,
    db,
    store: new RuleStore(db as never),
    dispose: () => raw.close(),
  }
}

function dispatchRow(raw: Database): Row | null {
  return raw.query(
    `SELECT dispatched_at, claim_token, lease_until FROM iot_rule_telemetry_dispatch WHERE id = ?`,
  ).get(Number(DISPATCH_ID)) as Row | null
}

function consumeRow(raw: Database, versionId: string): Row | null {
  return raw.query(
    `SELECT state, claim_token, lease_until, consumed_at `
    + `FROM iot_rule_telemetry_dispatch_consume WHERE dispatch_id = ? AND rule_version_id = ?`,
  ).get(Number(DISPATCH_ID), Number(versionId)) as Row | null
}

describe('事件消费账本的撤回版本清理（真实 SQLite）', () => {
  test('只删除已过期且已不在活动版本集合中的 CLAIMED', async () => {
    const h = harness()
    try {
      h.raw.exec(`
        INSERT INTO iot_rule_event_consume(
          observed_event_id, rule_version_id, state, claim_token, lease_until
        ) VALUES
          (7001, 6001, 'CLAIMED', 'expired-inactive', 1),
          (7001, 6002, 'CLAIMED', 'expired-active', 1),
          (7001, 6003, 'CLAIMED', 'live-inactive', 9999999999999),
          (7001, 6004, 'COMPLETED', NULL, NULL)
      `)
      const cleared = await h.store.clearExpiredInactiveEventVersions({
        observedEventId: '7001',
        activeVersionIds: ['6002'],
      })
      expect(cleared).toBe(1)
      const rows = h.raw.query(
        `SELECT rule_version_id, state FROM iot_rule_event_consume
         WHERE observed_event_id = 7001 ORDER BY rule_version_id`,
      ).all() as Row[]
      expect(rows.map((row) => [String(row.rule_version_id), row.state])).toEqual([
        ['6002', 'CLAIMED'],
        ['6003', 'CLAIMED'],
        ['6004', 'COMPLETED'],
      ])
    } finally {
      h.dispose()
    }
  })
})

describe('遥测派发头与版本账本（真实 SQLite）', () => {
  test('失败批次保留待办，下一轮仅重试失败版本并在成功后收口', async () => {
    const h = harness()
    const runs: string[] = []
    let healthy = false
    const dispatcher = new RuleEventDispatcher(h.store, {
      run: async (input: { versionId: string }) => {
        runs.push(input.versionId)
        if (!healthy) throw new Error('规则执行失败')
      },
    } as never)
    try {
      const first = await dispatcher.dispatch(EVENT)
      expect(first).toEqual({ scanned: 1, executed: 0, failed: 1 })
      expect(runs).toEqual([VERSION_ID])
      expect(dispatchRow(h.raw)).toMatchObject({
        dispatched_at: null,
        claim_token: null,
      })
      expect(consumeRow(h.raw, VERSION_ID)).toMatchObject({
        state: 'CLAIMED',
        claim_token: null,
      })

      healthy = true
      const second = await dispatcher.dispatch(EVENT)
      expect(second).toEqual({ scanned: 1, executed: 1, failed: 0 })
      expect(runs).toEqual([VERSION_ID, VERSION_ID])
      expect(dispatchRow(h.raw)?.dispatched_at).not.toBeNull()
      expect(consumeRow(h.raw, VERSION_ID)).toMatchObject({
        state: 'COMPLETED',
        claim_token: null,
      })

      const third = await dispatcher.dispatch(EVENT)
      expect(third).toEqual({ scanned: 0, executed: 0, failed: 0 })
      expect(runs).toEqual([VERSION_ID, VERSION_ID])
    } finally {
      h.dispose()
    }
  })

  test('同批次仍有 CLAIMED 时不能收口；只由当前头租约清理过期占位', async () => {
    const h = harness()
    try {
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
        leaseMillis: 60_000,
      })).toBe('claimed')
      h.raw.run(
        `INSERT INTO iot_rule_telemetry_dispatch_consume(
           dispatch_id, rule_version_id, state, claim_token, lease_until, consumed_at
         ) VALUES (?, ?, 'COMPLETED', NULL, NULL, 1)`,
        [Number(DISPATCH_ID), Number(VERSION_ID)],
      )
      h.raw.run(
        `INSERT INTO iot_rule_telemetry_dispatch_consume(
           dispatch_id, rule_version_id, state, claim_token, lease_until, consumed_at
         ) VALUES (?, ?, 'CLAIMED', NULL, 0, NULL)`,
        [Number(DISPATCH_ID), 6002],
      )

      // 即使预期版本已完成，只要同批次还留着失败版本的过期 CLAIMED，旧快照
      // 就不能把整批写完成；否则失败版本会被下一轮永久越过。
      expect(await h.store.completeTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
        expectedVersionIds: [VERSION_ID],
      })).toBe(false)

      await h.store.resetPendingTelemetryVersions({
        dispatchId: DISPATCH_ID,
        claimToken: 'wrong-owner',
      })
      expect(consumeRow(h.raw, '6002')).not.toBeNull()

      await h.store.resetPendingTelemetryVersions({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
      })
      expect(consumeRow(h.raw, '6002')).toBeNull()
      expect(consumeRow(h.raw, VERSION_ID)).toMatchObject({ state: 'COMPLETED' })

      expect(await h.store.completeTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
        expectedVersionIds: [VERSION_ID],
      })).toBe(true)
    } finally {
      h.dispose()
    }
  })

  test('派发头换租约后，旧持有者不能用旧 token 收口', async () => {
    const h = harness()
    try {
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'first',
        leaseMillis: 60_000,
      })).toBe('claimed')
      expect(await h.store.releaseTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'first',
      })).toBe(true)
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'second',
        leaseMillis: 60_000,
      })).toBe('claimed')
      h.raw.run(
        `INSERT INTO iot_rule_telemetry_dispatch_consume(
           dispatch_id, rule_version_id, state, claim_token, lease_until, consumed_at
         ) VALUES (?, ?, 'COMPLETED', NULL, NULL, 1)`,
        [Number(DISPATCH_ID), Number(VERSION_ID)],
      )

      expect(await h.store.completeTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'first',
        expectedVersionIds: [VERSION_ID],
      })).toBe(false)
      expect(await h.store.completeTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'second',
        expectedVersionIds: [VERSION_ID],
      })).toBe(true)
    } finally {
      h.dispose()
    }
  })

  test('父派发头换 token 后，旧快照不能继续 claim 子版本', async () => {
    const h = harness()
    try {
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'first',
        leaseMillis: 60_000,
      })).toBe('claimed')
      expect(await h.store.releaseTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'first',
      })).toBe(true)
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'second',
        leaseMillis: 60_000,
      })).toBe('claimed')

      expect(await h.store.claimTelemetryVersion({
        dispatchId: DISPATCH_ID,
        ruleVersionId: VERSION_ID,
        headClaimToken: 'first',
        claimToken: 'stale-version',
        leaseMillis: 60_000,
        tenantId: null,
        deviceNodeId: '3001',
      })).toBe('busy')
      expect(consumeRow(h.raw, VERSION_ID)).toBeNull()

      expect(await h.store.claimTelemetryVersion({
        dispatchId: DISPATCH_ID,
        ruleVersionId: VERSION_ID,
        headClaimToken: 'second',
        claimToken: 'current-version',
        leaseMillis: 60_000,
        tenantId: null,
        deviceNodeId: '3001',
      })).toBe('claimed')
      expect(consumeRow(h.raw, VERSION_ID)).toMatchObject({
        state: 'CLAIMED',
        claim_token: 'current-version',
      })
    } finally {
      h.dispose()
    }
  })

  test('派发头与版本续租必须匹配 token，并延长原租约', async () => {
    const h = harness()
    try {
      expect(await h.store.claimTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
        leaseMillis: 60_000,
      })).toBe('claimed')
      const beforeHead = Number(dispatchRow(h.raw)?.lease_until)
      expect(await h.store.renewTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'wrong',
        leaseMillis: 120_000,
      })).toBe(false)
      expect(await h.store.renewTelemetryDispatch({
        dispatchId: DISPATCH_ID,
        claimToken: 'owner',
        leaseMillis: 120_000,
      })).toBe(true)
      expect(Number(dispatchRow(h.raw)?.lease_until)).toBeGreaterThan(beforeHead)

      expect(await h.store.claimTelemetryVersion({
        dispatchId: DISPATCH_ID,
        ruleVersionId: VERSION_ID,
        headClaimToken: 'owner',
        claimToken: 'version-owner',
        leaseMillis: 60_000,
        tenantId: null,
        deviceNodeId: '3001',
      })).toBe('claimed')
      const beforeVersion = Number(consumeRow(h.raw, VERSION_ID)?.lease_until)
      expect(await h.store.renewTelemetryVersion({
        dispatchId: DISPATCH_ID,
        ruleVersionId: VERSION_ID,
        claimToken: 'wrong',
        leaseMillis: 120_000,
      })).toBe(false)
      expect(await h.store.renewTelemetryVersion({
        dispatchId: DISPATCH_ID,
        ruleVersionId: VERSION_ID,
        claimToken: 'version-owner',
        leaseMillis: 120_000,
      })).toBe(true)
      expect(Number(consumeRow(h.raw, VERSION_ID)?.lease_until)).toBeGreaterThan(beforeVersion)
    } finally {
      h.dispose()
    }
  })

  test('长执行期间派发头和版本租约都会被周期续租', async () => {
    const h = harness()
    const renewals: string[] = []
    const store = new Proxy(h.store, {
      get(target, property, receiver) {
        if (property === 'renewTelemetryDispatch') {
          return async (input: Parameters<RuleStore['renewTelemetryDispatch']>[0]) => {
            renewals.push('head')
            return await target.renewTelemetryDispatch(input)
          }
        }
        if (property === 'renewTelemetryVersion') {
          return async (input: Parameters<RuleStore['renewTelemetryVersion']>[0]) => {
            renewals.push('version')
            return await target.renewTelemetryVersion(input)
          }
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    }) as RuleStore
    const dispatcher = new RuleEventDispatcher(store, {
      run: async () => { await Bun.sleep(90) },
    } as never, { leaseMillis: 60, renewalIntervalMillis: 10 })
    try {
      expect(await dispatcher.dispatch(EVENT)).toEqual({ scanned: 1, executed: 1, failed: 0 })
      expect(renewals.filter((kind) => kind === 'head').length).toBeGreaterThan(0)
      expect(renewals.filter((kind) => kind === 'version').length).toBeGreaterThan(0)
    } finally {
      h.dispose()
    }
  })

  test('两个派发者竞争同一头时只有一个执行，失败结果由补扫下一轮恢复', async () => {
    const h = harness()
    const runs: string[] = []
    let healthy = false
    let releaseRun!: () => void
    const runGate = new Promise<void>((resolve) => { releaseRun = resolve })
    const dispatcher = new RuleEventDispatcher(h.store, {
      run: async (input: { versionId: string }) => {
        runs.push(input.versionId)
        await runGate
        if (!healthy) throw new Error('规则执行失败')
      },
    } as never)
    try {
      const first = dispatcher.dispatch(EVENT)
      const second = dispatcher.dispatch(EVENT)
      releaseRun()
      const results = await Promise.all([first, second])

      expect(results).toEqual([
        { scanned: 1, executed: 0, failed: 1 },
        { scanned: 0, executed: 0, failed: 0, deferred: 1 },
      ])
      expect(runs).toEqual([VERSION_ID])
      expect(dispatchRow(h.raw)?.dispatched_at).toBeNull()

      healthy = true
      await dispatcher.dispatch(EVENT)
      expect(runs).toEqual([VERSION_ID, VERSION_ID])
      expect(dispatchRow(h.raw)?.dispatched_at).not.toBeNull()
    } finally {
      releaseRun()
      h.dispose()
    }
  })

  test('补扫首轮失败返回遥测失败数，第二轮恢复后不再扫描同一头', async () => {
    const h = harness()
    const runs: string[] = []
    let healthy = false
    const dispatcher = new RuleEventDispatcher(h.store, {
      run: async (input: { versionId: string }) => {
        runs.push(input.versionId)
        if (!healthy) throw new Error('规则执行失败')
      },
    } as never)
    const scanner = new RuleEventReplayScanner(h.db as never, dispatcher)
    try {
      const first = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
      expect(first).toMatchObject({
        replayed: 0,
        replayedTelemetry: 1,
        telemetryFailed: 1,
      })
      expect(dispatchRow(h.raw)?.dispatched_at).toBeNull()

      healthy = true
      const second = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
      expect(second).toMatchObject({
        replayed: 0,
        replayedTelemetry: 1,
      })
      expect(second).not.toHaveProperty('telemetryFailed')
      expect(dispatchRow(h.raw)?.dispatched_at).not.toBeNull()
      expect(runs).toEqual([VERSION_ID, VERSION_ID])

      const third = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
      expect(third).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
    } finally {
      h.dispose()
    }
  })

  test('持续失败的遥测热重试集合受每通道上限约束，淘汰后仍由数据库发现', async () => {
    const h = harness()
    try {
      for (let id = 2; id <= 6; id += 1) {
        h.raw.run(
          `INSERT INTO iot_rule_telemetry_dispatch(
             id, device_node_id, device_id, tenant_id, identifiers, samples, at_millis
           ) VALUES (?, 3001, 2001, NULL, '["temperature"]', '[]', 1)`,
          [id],
        )
      }
      const calls: string[] = []
      const dispatcher = {
        dispatch: async (event: RuleTelemetryEvent) => {
          calls.push(event.dispatchId ?? '')
          return { scanned: 1, executed: 0, failed: 1 }
        },
      }
      const scanner = new RuleEventReplayScanner(h.db as never, dispatcher as never)
      const pending = (scanner as unknown as { pendingTelemetryIds: Set<string> }).pendingTelemetryIds
      const options = { lookbackMillis: 60_000, batchSize: 2, retryCacheSize: 2 }

      for (let round = 0; round < 8; round += 1) {
        await scanner.tick(options)
        expect(pending.size).toBeLessThanOrEqual(2)
      }

      expect(new Set(calls)).toEqual(new Set(['1', '2', '3', '4', '5', '6']))
      expect(h.raw.query(
        'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch WHERE dispatched_at IS NULL',
      ).get()).toEqual({ n: 6 })
    } finally {
      h.dispose()
    }
  })

  test('遥测失败项超过批次且未被淘汰时仍环形轮转，后半段不会饥饿', async () => {
    const h = harness()
    try {
      for (let id = 2; id <= 6; id += 1) {
        h.raw.run(
          `INSERT INTO iot_rule_telemetry_dispatch(
             id, device_node_id, device_id, tenant_id, identifiers, samples, at_millis
           ) VALUES (?, 3001, 2001, NULL, '["temperature"]', '[]', 1)`,
          [id],
        )
      }
      const calls: string[] = []
      const dispatcher = {
        dispatch: async (event: RuleTelemetryEvent) => {
          calls.push(event.dispatchId ?? '')
          return { scanned: 1, executed: 0, failed: 1 }
        },
      }
      const scanner = new RuleEventReplayScanner(h.db as never, dispatcher as never)
      const options = { lookbackMillis: 60_000, batchSize: 2, retryCacheSize: 6 }

      for (let round = 0; round < 5; round += 1) await scanner.tick(options)

      const counts = new Map<string, number>()
      for (const id of calls) counts.set(id, (counts.get(id) ?? 0) + 1)
      expect([...counts.keys()].sort()).toEqual(['1', '2', '3', '4', '5', '6'])
      for (const id of ['1', '2', '3', '4', '5', '6']) {
        expect(counts.get(id) ?? 0).toBeGreaterThanOrEqual(2)
      }
    } finally {
      h.dispose()
    }
  })

  test('SQLite 环形游标跨过一位数后继续推进，不跳过两位编号的派发头', async () => {
    const h = harness()
    try {
      // 只保留 8..13 这六个两位编号，避开夹具自带的 1。文本比较下 `'10' < '9'`，
      // 旧 SQL 会在读取 9 后把游标推到 9，随后 `CAST(id AS TEXT) > '9'` 再也
      // 看不到 10..13，并回绕反复扫描小号。
      h.raw.run('DELETE FROM iot_rule_telemetry_dispatch')
      for (let id = 8; id <= 13; id += 1) {
        h.raw.run(
          `INSERT INTO iot_rule_telemetry_dispatch(
             id, device_node_id, device_id, tenant_id, identifiers, samples, at_millis
           ) VALUES (?, 3001, 2001, NULL, '["temperature"]', '[]', 1)`,
          [id],
        )
      }
      const calls: string[] = []
      const dispatcher = {
        dispatch: async (event: RuleTelemetryEvent) => {
          calls.push(event.dispatchId ?? '')
          return { scanned: 1, executed: 0, failed: 1 }
        },
      }
      const scanner = new RuleEventReplayScanner(h.db as never, dispatcher as never)
      const options = { lookbackMillis: 60_000, batchSize: 2, retryCacheSize: 32 }

      for (let round = 0; round < 8; round += 1) await scanner.tick(options)

      expect(new Set(calls)).toEqual(new Set(['8', '9', '10', '11', '12', '13']))
      expect(h.raw.query(
        'SELECT COUNT(*) AS n FROM iot_rule_telemetry_dispatch WHERE dispatched_at IS NULL',
      ).get()).toEqual({ n: 6 })
    } finally {
      h.dispose()
    }
  })
})
