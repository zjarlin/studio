import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import type { OrmSession } from '@zjarlin/tgm-ext/backend'
import { namedResultOf, recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import type { AssemblyView, PropertySample } from '../../shared/assembly.ts'
import type { ComputedPointDefinition, ComputedPointState } from '../../shared/computed-point.ts'
import { ComputedPointRepository, type ComputedDb } from '../service/computed-point-repository.ts'
import { RuntimeTelemetryStore, type OperationDb } from '../runtime/telemetry-store.ts'

/**
 * 计算点位的存储面：定义表/状态表的读写 + `appendDerived()` 的同事务落库。
 *
 * 为什么必须跑真 SQLite 而不是打桩：这里有两类「打桩测不到」的缺陷 ——
 *
 * 1. `GENERATED ALWAYS AS IDENTITY` / `RETURNING id` 的取值路径；
 * 2. `appendDerived()` 的守卫与三张表（history / latest / state）是否真的在同一个
 *    事务里，以及**没有**碰连接健康表（碰了就等于给一条断线的连接洗白）。
 *
 * 全部语句在 SQLite 上与 PG 同形（`?` 占位、布尔用 0/1、时间是毫秒整数）。
 */
function memoryDb(): { db: OperationDb & ComputedDb; raw: Database } {
  const raw = new Database(':memory:')
  raw.run(`CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY, source_id INTEGER, tenant_id INTEGER,
    kind TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY, revision TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
  )`)
  raw.run(`CREATE TABLE iot_aggregate_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT, sampled_at TIMESTAMP NOT NULL, property_id TEXT NOT NULL,
    device_node_id TEXT NOT NULL, configuration_revision TEXT NOT NULL, identifier TEXT NOT NULL,
    value TEXT, raw_value TEXT, quality TEXT, source_time TIMESTAMP, error TEXT, tenant_id INTEGER
  )`)
  raw.run(`CREATE TABLE iot_aggregate_latest (
    property_id TEXT PRIMARY KEY, device_node_id TEXT NOT NULL, sampled_at TIMESTAMP NOT NULL,
    identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT, source_time TIMESTAMP, error TEXT
  )`)
  // 与迁移 V20270146_100000 逐列对齐（SQLite 方言）。
  raw.run(`CREATE TABLE iot_computed_point (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, device_node_id INTEGER NOT NULL,
    point_key TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, expression TEXT NOT NULL,
    inputs TEXT NOT NULL, unit TEXT, precision INTEGER, window_seconds INTEGER,
    rate_window_seconds INTEGER, stale_millis INTEGER, history_precision REAL,
    enabled INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    UNIQUE (device_node_id, point_key)
  )`)
  raw.run(`CREATE TABLE iot_computed_state (
    point_id INTEGER PRIMARY KEY, accumulator REAL, last_source_millis INTEGER,
    window_start_millis INTEGER, window_baseline TEXT, window_emitted_millis INTEGER,
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
  )`)
  raw.run(`INSERT INTO iot_node(id, source_id, tenant_id, kind, archived) VALUES (1, 11, 7, 'DEVICE', 0)`)
  raw.run(`INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (1, '3', 1)`)

  // `rawSql` 的真实契约是「**数组行** + 挂在数组上的列名/行数元信息」
  // （`recordRawSqlMeta`），不是 `{rows, rowCount}` 包装对象。垫片必须逐字实现它，
  // 否则被测代码里的 `namedResultOf()` 会退化成「按空列名组装对象」，
  // 症状是每一列都读成 undefined —— 看起来像业务逻辑错。
  const exec = (text: string, params: readonly unknown[] = []): readonly (readonly unknown[])[] => {
    const statement = raw.query(text)
    const reading = /^\s*select/i.test(text) || /\breturning\b/i.test(text)
    if (reading) {
      const rows = statement.values(...(params as never[])) as unknown[][]
      recordRawSqlMeta(rows, { rowCount: rows.length, columns: statement.columnNames })
      return rows
    }
    const result = statement.run(...(params as never[]))
    const rows: unknown[][] = []
    recordRawSqlMeta(rows, { rowCount: result.changes, columns: [] })
    return rows
  }

  const db = {
    dialect: () => 'sqlite' as const,
    query: async <R extends object>(text: string, params: readonly unknown[] = []) =>
      namedResultOf<R>(exec(text, params)),
    client: () => ({ rawSql: async (text: string, params: readonly unknown[] = []) => exec(text, params) }),
    transaction: async <R>(work: (session: OrmSession) => Promise<R>): Promise<R> => {
      const session = {
        query: async <T extends object>(text: string, params: readonly unknown[] = []) => namedResultOf<T>(exec(text, params)),
        sql: { rawSql: async (text: string, params: readonly unknown[] = []) => exec(text, params) },
      } as unknown as OrmSession
      raw.run('BEGIN')
      try {
        const result = await work(session)
        raw.run('COMMIT')
        return result
      } catch (error) {
        raw.run('ROLLBACK')
        throw error
      }
    },
  } as unknown as OperationDb & ComputedDb
  return { db, raw }
}

function definition(overrides: Partial<ComputedPointDefinition> = {}): ComputedPointDefinition {
  return {
    id: '',
    nodeId: '1',
    deviceId: '11',
    key: 'flowTotal',
    title: '累计流量',
    kind: 'INTEGRAL',
    expression: { op: 'POINT', key: 'flow' },
    inputs: ['flow'],
    unit: 'm³',
    precision: 2,
    windowSeconds: null,
    rateWindowSeconds: 3600,
    staleMillis: null,
    historyPrecision: null,
    enabled: true,
    revision: '0',
    ...overrides,
  }
}

const view = (revision = '3'): AssemblyView => ({
  nodeId: '1',
  revision,
  owner: { kind: 'DEVICE', id: '11' },
  configuration: { enabled: true, connections: [], properties: [], actions: [], events: [] },
} as unknown as AssemblyView)

const count = (raw: Database, table: string): number =>
  (raw.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

const state = (pointId: string): ComputedPointState => ({
  pointId,
  accumulator: 1.5,
  lastSourceMillis: 1_700_000_000_000,
  windowStartMillis: null,
  windowBaseline: null,
  windowEmittedMillis: null,
})

describe('ComputedPointRepository', () => {
  test('新建返回自增主键，定义读回后表达式与输入是结构化 JSON', async () => {
    const { db } = memoryDb()
    const repository = new ComputedPointRepository(db)
    const id = await repository.insert(definition(), '7')
    expect(id).not.toBe('')
    const definitions = await repository.definitions('1')
    expect(definitions).toHaveLength(1)
    expect(definitions[0]?.expression).toEqual({ op: 'POINT', key: 'flow' })
    expect(definitions[0]?.inputs).toEqual(['flow'])
    expect(definitions[0]?.rateWindowSeconds).toBe(3600)
    expect(definitions[0]?.enabled).toBe(true)
  })

  test('同一设备内点位键唯一（数据库约束兜底）', async () => {
    const { db } = memoryDb()
    const repository = new ComputedPointRepository(db)
    await repository.insert(definition(), '7')
    await expect(repository.insert(definition(), '7')).rejects.toThrow()
  })

  test('覆盖保存会自增 revision 并刷新 updated_at', async () => {
    const { db } = memoryDb()
    const repository = new ComputedPointRepository(db)
    const id = await repository.insert(definition(), '7')
    const saved = await repository.detail('1', id)
    expect(saved?.definition.revision).toBe('0')
    await repository.update({ ...definition(), id, title: '累计流量（新表）', revision: '1' }, '1')
    const updated = await repository.detail('1', id)
    expect(updated?.definition.title).toBe('累计流量（新表）')
    expect(updated?.definition.revision).toBe('1')
    expect(updated?.updatedAtMillis).toBeGreaterThan(0)
  })

  test('分页按关键字过滤，total 与行数同源', async () => {
    const { db } = memoryDb()
    const repository = new ComputedPointRepository(db)
    await repository.insert(definition({ key: 'flowTotal' }), '7')
    await repository.insert(definition({ key: 'pumpEfficiency', title: '泵效率' }), '7')
    expect((await repository.page({ nodeId: '1' })).total).toBe(2)
    const filtered = await repository.page({ nodeId: '1', keyword: '泵' })
    expect(filtered.total).toBe(1)
    expect(filtered.list[0]?.key).toBe('pumpEfficiency')
  })

  test('删除会一并清掉状态与最新值行，历史样本保留', async () => {
    const { db, raw } = memoryDb()
    const repository = new ComputedPointRepository(db)
    const id = await repository.insert(definition(), '7')
    raw.run(`INSERT INTO iot_computed_state(point_id, accumulator) VALUES (?, ?)`, [id, 2])
    raw.run(`INSERT INTO iot_aggregate_latest(property_id, device_node_id, sampled_at, identifier, value, quality)
      VALUES (?, 1, 1, 'flowTotal', '2', 'OK')`, [id])
    raw.run(`INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, configuration_revision,
      identifier, value, quality) VALUES (1, ?, 1, '3', 'flowTotal', '2', 'OK')`, [id])

    expect(await repository.remove('1', id)).toBe(true)
    expect(count(raw, 'iot_computed_point')).toBe(0)
    expect(count(raw, 'iot_computed_state')).toBe(0)
    expect(count(raw, 'iot_aggregate_latest')).toBe(0)
    expect(count(raw, 'iot_aggregate_telemetry')).toBe(1)
    expect(await repository.remove('1', id)).toBe(false)
  })

  test('按输入键批量读最新值，jsonb/文本两种存法都能读回数值', async () => {
    const { db, raw } = memoryDb()
    const repository = new ComputedPointRepository(db)
    raw.run(`INSERT INTO iot_aggregate_latest(property_id, device_node_id, sampled_at, identifier, value, quality, source_time)
      VALUES ('b1', 1, 1, 'flow', '36.5', 'OK', 1700000000000)`)
    raw.run(`INSERT INTO iot_aggregate_latest(property_id, device_node_id, sampled_at, identifier, value, quality, source_time)
      VALUES ('b2', 1, 1, 'power', '7', 'BAD', 1700000000000)`)
    const latest = await repository.latestOf('1', ['flow', 'power', 'missing'])
    expect(latest.get('flow')?.value).toBe(36.5)
    expect(latest.get('power')?.quality).toBe('BAD')
    expect(latest.has('missing')).toBe(false)
  })

  test('状态按 id 批量读回窗口基线', async () => {
    const { db, raw } = memoryDb()
    const repository = new ComputedPointRepository(db)
    const id = await repository.insert(definition({ key: 'unitEnergy', kind: 'WINDOW' }), '7')
    raw.run(`INSERT INTO iot_computed_state(point_id, window_start_millis, window_baseline)
      VALUES (?, 1700002800000, '{"energy":1000,"flow":500}')`, [id])
    const states = await repository.statesOf([id])
    expect(states.get(id)?.windowBaseline).toEqual({ energy: 1000, flow: 500 })
  })
})

describe('RuntimeTelemetryStore.appendDerived', () => {
  test('样本与状态同事务落库，latest 的 identifier 就是计算点键', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const samples: PropertySample[] = [{
      propertyId: '900',
      key: 'flowTotal',
      value: 12.5,
      rawValue: null,
      quality: 'OK',
      sourceTimeMillis: 1_700_000_000_000,
    }]
    const accepted = await store.appendDerived(view(), samples, [state('900')], new Map([['flowTotal', null]]), 1_700_000_000_000)
    expect(accepted).toBe(true)
    const latest = raw.query('SELECT identifier, quality, value FROM iot_aggregate_latest').all() as {
      identifier: string
      quality: string
      value: string
    }[]
    expect(latest[0]?.identifier).toBe('flowTotal')
    expect(latest[0]?.value).toBe('12.5')
    const telemetry = raw.query('SELECT COUNT(*) AS n FROM iot_aggregate_telemetry').get() as { n: number }
    expect(telemetry.n).toBe(1)
    const saved = raw.query('SELECT accumulator FROM iot_computed_state WHERE point_id = 900').get() as { accumulator: number }
    expect(saved.accumulator).toBe(1.5)
  })

  test('装配改版后拒绝写入（旧任务的计算结果不能进新版本）', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    const accepted = await store.appendDerived(view('2'), [{
      propertyId: '900', key: 'flowTotal', value: 1, rawValue: null, quality: 'OK',
    }], [state('900')], new Map(), 1_700_000_000_000)
    expect(accepted).toBe(false)
    expect(count(raw, 'iot_aggregate_latest')).toBe(0)
    expect(count(raw, 'iot_computed_state')).toBe(0)
  })

  test('空批次直接返回成功，不写任何行', async () => {
    const { db, raw } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    expect(await store.appendDerived(view(), [], [], new Map())).toBe(true)
    expect(count(raw, 'iot_aggregate_telemetry')).toBe(0)
  })

  test('不触碰连接健康表（计算点没有连接，不能影响设备的采集状态判定）', async () => {
    const { db } = memoryDb()
    const store = new RuntimeTelemetryStore(db)
    // 本用例的内存库**没有** iot_connection_collection_state 表：
    // 一旦 appendDerived 误写连接状态，这里会直接抛「no such table」。
    const accepted = await store.appendDerived(view(), [{
      propertyId: '900', key: 'flowTotal', value: 3, rawValue: null, quality: 'OK',
    }], [], new Map(), 1_700_000_000_000)
    expect(accepted).toBe(true)
  })
})
