/**
 * Thing 单值端点的同步语义与单点试读。
 *
 * 这两条缺陷的失效方式都不是「抛错」，而是响应形状看起来正常、内容却错：
 *
 * | 缺陷 | 修前 | 修后（= JVM） |
 * | --- | --- | --- |
 * | `PUT /thing/properties/:key` 用队列语义 | 首次请求必然 409 PENDING | 等 worker 回写终态再判定 |
 * | `GET /thing/properties/:key` 读整台设备 | 顺带轮询全部点位 | 只读目标点 `setOf(key)` |
 *
 * 所以这里断言的是「等到了什么」与「读了哪些地址」，而不是只看返回 200。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { installServiceResolver } from '@zjarlin/cordis-ext/backend'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import type { DeviceClient, DeviceConnectionLike, DeviceReading, DeviceSession } from '@zjarlin/device-client-ts/shared/contract'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import type { AssemblyView, PropertyConfiguration } from '../../shared/assembly.ts'
import {
  OPERATION_EXECUTOR,
  OperationExecutionService,
  executionBudgetOf,
  type OperationDbConnection,
  type OperationExecutor,
} from '../service/operation-execution-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { RuntimeTelemetryStore, type OperationDb } from '../runtime/telemetry-store.ts'
import { OperationWorker } from '../runtime/operation-worker.ts'
import { equivalent } from '../runtime/operation-worker.ts'
import type { ClientRuntime } from '@zjarlin/device-client-ts/backend'
import { rawJsonNumber } from '../../shared/json-token.ts'

const DEVICE_ID = '2080523674778289001'
const NODE_ID = '2080523674778289002'
const OPERATION_ID = '2080523674778289003'

test('WAIT 回执比较不会被保真数字标记的 null 原型击穿', () => {
  const exact = rawJsonNumber('9007199254740993')
  expect(equivalent(exact, 9007199254740993n)).toBe(true)
  expect(equivalent(exact, '9007199254740993')).toBe(true)
  expect(equivalent(exact, 9007199254740992n)).toBe(false)
})

/** 一条最小装配：两个可读点、一个可写点、一条 fake 连接。 */
function viewOf(revision = '3'): AssemblyView {
  const point = (key: string, readAddress: string, writeAddress?: string): PropertyConfiguration => ({
    id: `${key}-id`,
    key,
    connectionId: 'c1',
    readAddress,
    ...(writeAddress === undefined ? {} : { writeAddress }),
    scale: 1,
    offset: 0,
    quadratic: 0,
  })
  return {
    owner: { kind: 'DEVICE', id: DEVICE_ID },
    nodeId: NODE_ID,
    revision,
    configuration: {
      expectedRevision: revision,
      modelId: null,
      productId: null,
      components: [],
      connections: [{
        id: 'c1',
        name: '柜 A',
        driverId: 'fake',
        protocolCode: 'fake',
        connectionString: 'fake://a',
        timeoutMillis: 1_000,
        intervalMillis: 1_000,
        enabled: true,
      }],
      properties: [point('flow', 'flow-address'), point('level', 'level-address', 'level-write')],
      actions: [],
      events: [],
      enabled: true,
      protocol: null,
      connectionId: 'c1',
      privateModel: JSON.stringify({
        properties: {
          flow: { type: 'number', readable: true },
          level: { type: 'number', readable: true, writable: true },
        },
      }),
    },
    models: [],
    interactions: [
      { id: 'flow-id', key: 'flow', kind: 'PROPERTY' },
      { id: 'level-id', key: 'level', kind: 'PROPERTY' },
    ],
  }
}

/** 只提供 `view()` 的视图替身。 */
const views = { view: async () => viewOf() }

/** 记录读/写地址的 fake 协议会话。 */
class RecordingSession implements DeviceSession {
  connected = false
  readonly reads: string[][] = []
  readonly writes: string[] = []

  async connect(): Promise<void> {
    this.connected = true
  }

  async subscribe(_addresses: readonly string[]): Promise<void> {}

  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    this.reads.push([...addresses])
    return addresses.map((address) => ({
      value: address === 'flow-address' ? 12.5 : 3,
      rawValue: address,
      quality: 'OK',
    }))
  }

  async write(address: string, _value: unknown): Promise<void> {
    this.writes.push(address)
  }

  isConnected(): boolean {
    return this.connected
  }

  async close(): Promise<void> {
    this.connected = false
  }
}

class RecordingClient implements DeviceClient {
  readonly driverIds = ['fake']
  readonly sessions: RecordingSession[] = []

  createSession(_connection: DeviceConnectionLike, _timeoutMs: number): DeviceSession {
    const session = new RecordingSession()
    this.sessions.push(session)
    return session
  }
}

/**
 * 内存版 `iot_operation`：只实现本组用到的回读、认领与终态三条 SQL。
 * 真实方言与事务行为由 `history-compression-store.test.ts` 覆盖。
 */
function memoryOperations(
  initial: Readonly<Record<string, unknown>> = {},
  /** 模拟 `INSERT … ON CONFLICT DO NOTHING`：true = 本次调用真的插入了新行。 */
  created = false,
): {
  readonly db: OperationDbConnection & OperationDb
  readonly rows: Map<string, Record<string, unknown>>
} {
  const rows = new Map<string, Record<string, unknown>>()
  rows.set(OPERATION_ID, {
    id: OPERATION_ID,
    request_key: 'request-1',
    matches: true,
    kind: 'WRITE',
    configuration_revision: '3',
    interaction_key: 'level',
    state: 'PENDING',
    input: JSON.stringify({ key: 'level', value: 42, requestKey: 'request-1' }),
    result: null,
    created_at: '2026-01-01T00:00:00Z',
    completed_at: null,
    ...initial,
  })
  const query = async <T extends object>(sql: string, params: readonly unknown[] = []) => {
      // 按 id 领取的读回：占位符顺序是 id、state、令牌；只有 UPDATE 已把它改成
      // RUNNING 且令牌一致才读得到。这与真实实现「先更新、再读回」的顺序一致。
      if (sql.includes('FROM iot_operation') && sql.includes('o.state = ?') && sql.includes('o.execution_token = ?')) {
        const row = rows.get(String(params[0]))
        if (row === undefined || row.state !== params[1] || row.execution_token !== params[2]) {
          return { rows: [] as T[], rowCount: 0 }
        }
        // claimOperation 的 SELECT 用别名投影，与真实 SQL 的列名保持一致。
        return {
          rows: [{
            id: String(row.id),
            node_id: NODE_ID,
            device_id: DEVICE_ID,
            tenant_id: '7',
            kind: String(row.kind),
            interaction_key: String(row.interaction_key),
            revision: String(row.configuration_revision),
            input: row.input,
            execution_token: String(row.execution_token),
          } as T],
          rowCount: 1,
        }
      }
      if (sql.includes('FROM iot_operation') && sql.includes('WHERE CAST(id AS TEXT) =')) {
        const row = rows.get(String(params[0]))
        return { rows: row === undefined ? [] as T[] : [row as T], rowCount: row === undefined ? 0 : 1 }
      }
      if (sql.includes('FROM iot_operation') && sql.includes('request_key = ?')) {
        const row = rows.get(OPERATION_ID)
        return {
          rows: row === undefined ? [] as T[] : [row as T],
          rowCount: row === undefined ? 0 : 1,
        }
      }
      if (sql.startsWith('UPDATE iot_operation SET state = ?, result =')) {
        // SQLite 的 `RuntimeTelemetryStore.completeOperation()` 参数序是
        // state、result、completed_at、id、RUNNING、执行令牌。
        const idIndex = 3
        const row = rows.get(String(params[idIndex]))
        if (row?.execution_token !== params[idIndex + 2]) {
          return { rows: [] as T[], rowCount: 0 }
        }
        if (row === undefined || (row.state !== 'RUNNING' && row.state !== 'PENDING')) {
          return { rows: [] as T[], rowCount: 0 }
        }
        row.state = String(params[0])
        row.result = params[1]
        row.completed_at = '2026-01-01T00:00:01Z'
        return { rows: [] as T[], rowCount: 1 }
      }
      if (sql.startsWith('UPDATE iot_operation SET state = ?, execution_token = ?')) {
        // 按 id 领取：带 `device_node_id` 守卫时多两个参数（令牌在 state 后）。
        // 守卫必须真的生效，否则「别的设备 id 领不到」那条断言会在替身上假绿。
        const row = rows.get(String(params[2]))
        const wantsNode = sql.includes('CAST(device_node_id AS TEXT) = ?')
        const nodeMatches = !wantsNode || String(params[4]) === NODE_ID
        if (row === undefined || row.state !== 'PENDING' || !nodeMatches) {
          return { rows: [] as T[], rowCount: 0 }
        }
        row.state = String(params[0])
        row.execution_token = String(params[1])
        return { rows: [] as T[], rowCount: 1 }
      }
      if (sql.includes('FROM iot_assembly_state')) {
        return {
          rows: [{ tenant_id: '7', revision: '3', enabled: 1 }] as T[],
          rowCount: 1,
        }
      }
      if (sql.startsWith('INSERT INTO iot_operation')) {
        const row = rows.get(OPERATION_ID)
        if (created && row !== undefined) {
          // SQLite 参数序：node、tenant、请求键、摘要、revision、kind、交互键、
          // state、input、result、completed_at。把新插入的终态原样回读到替身行。
          row.state = String(params[7])
          row.input = params[8]
          row.result = params[9] ?? null
          row.completed_at = params[10] ?? null
        }
        return { rows: [] as T[], rowCount: created ? 1 : 0 }
      }
      return { rows: [] as T[], rowCount: 0 }
  }
  // 现行 `Db.transaction()` 交给服务的会话是 `{ sql: { rawSql } }`；旧夹具只实现了
  // `query()`，`OperationExecutionService.claim()` 调 `session.sql.rawSql` 时就会
  // 在领取第一步抛 TypeError。两条通道指向同一份内存 SQL 判定。
  const session = {
    sql: { rawSql: rawSqlOf(query) },
    query,
  }
  const db = {
    dialect: () => 'sqlite' as const,
    client: () => ({ rawSql: rawSqlOf(query) }),
    query: async <T extends object>(sql: string, params: readonly unknown[] = []) => session.query<T>(sql, params),
    transaction: async <T>(work: (current: typeof session) => Promise<T>) => work(session),
  }
  return { db: db as unknown as OperationDbConnection & OperationDb, rows }
}

/**
 * 把记账替身的对象行转成驱动口径：**数组行** + 列名 / 受影响行数元数据。
 *
 * 生产裸 SQL 端口（`session.sql.rawSql` / `db.client().rawSql`）返回的是数组行，
 * `namedResultOf()` 依赖同一数组上的元数据转回对象。旧夹具直接回
 * `{rows,rowCount}`，在新端口上会在 `rows.map` 处炸掉。
 */
function rawSqlOf(
  query: <T extends object>(sql: string, params?: readonly unknown[]) => Promise<{ readonly rows: T[]; readonly rowCount: number }>,
): (sql: string, params?: readonly unknown[]) => Promise<readonly unknown[][]> {
  return async (sql, params = []) => {
    const result = await query<Record<string, unknown>>(sql, params)
    const columns = result.rows.length === 0 ? [] : Object.keys(result.rows[0]!)
    const rows = result.rows.map((row) => columns.map((column) => row[column]))
    recordRawSqlMeta(rows, { rowCount: result.rowCount, columns })
    return rows
  }
}


/** 真 SQLite 上的指令表：验证执行服务写入的 SQL 与方言占位符确实可执行。 */
function sqliteOperationDb(): { readonly db: OperationDbConnection; readonly raw: Database } {
  const raw = new Database(':memory:')
  raw.run('CREATE TABLE iot_node (id INTEGER PRIMARY KEY, source_id INTEGER, tenant_id INTEGER, archived INTEGER NOT NULL DEFAULT 0)')
  raw.run(`CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY,
    revision TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
  )`)
  raw.run(`CREATE TABLE iot_operation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    tenant_id INTEGER,
    request_key TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    configuration_revision TEXT,
    kind TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    state TEXT NOT NULL,
    input TEXT,
    result TEXT,
    execution_token TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP,
    UNIQUE(device_node_id, request_key)
  )`)
  raw.run('INSERT INTO iot_node(id, source_id, tenant_id) VALUES (1, 11, 7)')
  raw.run("INSERT INTO iot_assembly_state(owner_id, revision, enabled) VALUES (1, '3', 1)")
  const query = async <T extends object>(sql: string, params: readonly unknown[] = []) => {
    const statement = raw.query(sql)
    if (/^\s*select/i.test(sql)) {
      const rows = statement.all(...(params as never[])) as T[]
      return { rows, rowCount: rows.length }
    }
    const result = statement.run(...(params as never[]))
    return { rows: [] as T[], rowCount: result.changes }
  }
  const rawSql = rawSqlOf(query)
  const session = { query, sql: { rawSql } }
  const db = {
    dialect: () => 'sqlite' as const,
    query,
    client: () => ({ rawSql }),
    transaction: async <T>(work: (current: typeof session) => Promise<T>) => {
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
  }
  return { db: db as unknown as OperationDbConnection, raw }
}

const devicePreviewResolver = (read: (points: readonly PropertyConfiguration[]) => void): (() => void) =>
  installServiceResolver({
    getAll: <T>(token: unknown) => token === Symbol.for('zjarlin.iot.device-preview')
      ? [{
        read: async (_view: AssemblyView, points: readonly PropertyConfiguration[]) => {
          read(points)
          return points.map((point) => ({
            propertyId: point.id ?? point.key,
            key: point.key,
            value: 1,
            rawValue: 1,
            quality: 'OK',
          }))
        },
        } as T] : [],
  })


describe('Thing 单值读取只读目标点', () => {
  test('preview(component=null, key) 传给设备侧的点位只有目标键', async () => {
    let seen: readonly PropertyConfiguration[] = []
    const restore = devicePreviewResolver((points) => { seen = points })
    try {
      const samples = await new TelemetryQueryService(null as never, views as never)
        .preview('device', DEVICE_ID, '7', null, 'level')
      expect(samples.map((sample) => sample.key)).toEqual(['level'])
      expect(seen.map((point) => point.key)).toEqual(['level'])
      expect(seen[0]?.readAddress).toBe('level-address')
    } finally {
      restore()
    }
  })

  test('目标点不在可读集合里：不回退成整台设备，也不调用设备端口', async () => {
    const seen: string[][] = []
    const restore = devicePreviewResolver((points) => { seen.push(points.map((point) => point.key)) })
    try {
      const samples = await new TelemetryQueryService(null as never, views as never)
        .preview('device', DEVICE_ID, '7', null, 'missing')
      expect(samples).toEqual([])
      expect(seen).toEqual([])
    } finally {
      restore()
    }
  })

  test('空白 key 视为目标不存在，不回退成整机试读', async () => {
    const seen: string[][] = []
    const restore = devicePreviewResolver((points) => { seen.push(points.map((point) => point.key)) })
    try {
      const samples = await new TelemetryQueryService(null as never, views as never)
        .preview('device', DEVICE_ID, '7', null, '  ')
      expect(samples).toEqual([])
      expect(seen).toEqual([])
    } finally {
      restore()
    }
  })

  test('不传 key 时仍读全部可读点（/assembly/read 的旧语义）', async () => {
    const seen: string[][] = []
    const restore = devicePreviewResolver((points) => { seen.push(points.map((point) => point.key)) })
    try {
      const samples = await new TelemetryQueryService(null as never, views as never)
        .preview('device', DEVICE_ID, '7', null)
      expect(samples.map((sample) => sample.key)).toEqual(['flow', 'level'])
      expect(seen).toEqual([['flow', 'level']])
    } finally {
      restore()
    }
  })
})

/** 带一条长动作的视图：两个 WAIT 步骤各声明 60s，合计 120s。 */
function longActionView(): AssemblyView {
  const view = viewOf()
  return {
    ...view,
    configuration: {
      ...view.configuration,
      properties: [
        ...view.configuration.properties,
        {
          id: 'ready-id',
          key: 'ready',
          connectionId: 'c1',
          readAddress: 'ready-address',
          scale: 1,
          offset: 0,
          quadratic: 0,
        },
      ],
      actions: [{
        key: 'run',
        connectionId: 'c1',
        argumentKeys: [],
        steps: [
          { kind: 'WAIT', propertyKey: 'ready', value: 1, timeoutMillis: 60_000, delayMillis: 0 },
          { kind: 'WAIT', propertyKey: 'ready', value: 1, timeoutMillis: 60_000, delayMillis: 0 },
        ],
      }],
    },
    interactions: [...view.interactions, { id: 'ready-id', key: 'ready', kind: 'PROPERTY' }],
  }
}

describe('执行预算按装配声明计算', () => {
  test('长动作的预算覆盖它声明的 WAIT 超时，不会被固定 15s 提前截断', () => {
    const budget = executionBudgetOf(longActionView(), 'INVOKE', 'run')
    // 两条 WAIT 各 60s，再加 2s 余量 —— 必须显著大于原来的 15s。
    expect(budget).toBeGreaterThan(120_000)
  })

  test('单点写的预算覆盖连接超时与回执上限，短动作仍至少等默认下限', () => {
    expect(executionBudgetOf(viewOf(), 'WRITE', 'level')).toBe(15_000)
    const view = viewOf()
    const connection = { ...view.configuration.connections[0]!, timeoutMillis: 60_000 }
    const longConnection = {
      ...view,
      configuration: { ...view.configuration, connections: [connection] },
    }
    expect(executionBudgetOf(longConnection, 'WRITE', 'level')).toBe(62_000)
  })
})

describe('OperationExecutionService.executeAndWait', () => {
  test('立即执行端口把 PENDING 推进终态，返回值就是终态', async () => {
    const { db } = memoryOperations()
    const worker = new OperationWorker(
      views as never,
      new RuntimeTelemetryStore(db),
      runtimeOf(new DeviceClientRuntime([new RecordingClient()])),
    )
    const restore = installServiceResolver({
      getAll: <T>(token: unknown) => token === OPERATION_EXECUTOR
        ? [{
          executePending: (id: string, nodeId: string) => worker.executePending(id, nodeId),
        } satisfies OperationExecutor as T]
        : [],
    })
    try {
      const record = await new OperationExecutionService(db as never, views as never)
        .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
          expectedRevision: '3',
          key: 'level',
          value: 42,
          requestKey: 'request-1',
        }, 2_000)
      expect(record.state).toBe('SUCCEEDED')
      expect(record.completedAt).not.toBeNull()
    } finally {
      restore()
    }
  })

  test('端口缺席时超时返回最后一次读到的 PENDING，不伪造成功', async () => {
    const { db } = memoryOperations()
    const record = await new OperationExecutionService(db as never, views as never)
      .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
        expectedRevision: '3',
        key: 'level',
        value: 42,
        requestKey: 'request-1',
      }, 60)
    expect(record.state).toBe('PENDING')
    expect(record.completedAt).toBeNull()
  })

  test('端口拒绝不变成 500：退化为轮询，读到的仍是真实终态', async () => {
    const { db, rows } = memoryOperations()
    const restore = installServiceResolver({
      getAll: <T>(token: unknown) => token === OPERATION_EXECUTOR
        ? [{
          executePending: async (_id: string, _nodeId: string) => {
            // 领单 SQL 短暂失败：记录仍是 PENDING，随后由另一条链推进终态。
            setTimeout(() => {
              const row = rows.get(OPERATION_ID)
              if (row !== undefined) {
                row.state = 'SUCCEEDED'
                row.result = JSON.stringify({ state: 'SUCCEEDED' })
                row.completed_at = '2026-01-01T00:00:01Z'
              }
            }, 30)
            throw new Error('probe: 领单失败')
          },
        } satisfies OperationExecutor as T]
        : [],
    })
    try {
      const record = await new OperationExecutionService(db as never, views as never)
        .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
          expectedRevision: '3',
          key: 'level',
          value: 42,
          requestKey: 'request-1',
        }, 2_000)
      expect(record.state).toBe('SUCCEEDED')
    } finally {
      restore()
    }
  })

  test('端口只领属于目标设备的记录：别的设备 id 拿不到这条', async () => {
    const { db } = memoryOperations()
    const worker = new OperationWorker(
      views as never,
      new RuntimeTelemetryStore(db),
      runtimeOf(new DeviceClientRuntime([new RecordingClient()])),
    )
    // 归属不匹配：像「没抢到」一样返回 false，记录仍留在 PENDING。
    expect(await worker.executePending(OPERATION_ID, '2080523674778289999')).toBe(false)
    // 归属匹配才真正领取并执行到终态。
    expect(await worker.executePending(OPERATION_ID, NODE_ID)).toBe(true)
  })

  test('REJECTED 是终态，不进入等待', async () => {
    const { db, rows } = memoryOperations({}, true)
    const record = await new OperationExecutionService(db as never, views as never)
      .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
        expectedRevision: '3',
        key: 'missing',
        value: 42,
        requestKey: 'request-1',
      }, 60)
    expect(record.state).toBe('REJECTED')
    expect(rows.get(OPERATION_ID)?.state).toBe('REJECTED')
    // 拒绝状态在 INSERT 时就已落库；worker 的 PENDING 条件领不到它。
    expect(await new RuntimeTelemetryStore(db).claimOperation(OPERATION_ID)).toBeNull()
  })

  test('真 SQLite：拒绝记录与 INSERT 同事务落成 REJECTED，队列里不出现 PENDING', async () => {
    const { db, raw } = sqliteOperationDb()
    const service = new OperationExecutionService(db as never, {
      view: async () => ({
        nodeId: '1',
        revision: '3',
        configuration: {
          enabled: true,
          connections: [],
          properties: [{ key: 'other', writeAddress: 'holding:1' }],
          actions: [],
          events: [],
        },
      }),
    } as never)

    const record = await service.execute('device', DEVICE_ID, '7', 'WRITE', {
      expectedRevision: '3',
      key: 'missing',
      value: 42,
      requestKey: 'rejected-in-one-insert',
    })

    expect(record.state).toBe('REJECTED')
    const row = raw.query('SELECT state, result, completed_at FROM iot_operation').get() as {
      state: string
      result: string
      completed_at: number | null
    }
    expect(row.state).toBe('REJECTED')
    expect(row.result).toBe('"属性 missing 不存在或不可写"')
    expect(row.completed_at).not.toBeNull()
    expect((raw.query("SELECT COUNT(*) AS n FROM iot_operation WHERE state = 'PENDING'").get() as { n: number }).n).toBe(0)
  })

  test('真 SQLite：合法指令仍以 PENDING 入队', async () => {
    const { db, raw } = sqliteOperationDb()
    const service = new OperationExecutionService(db as never, {
      view: async () => ({
        nodeId: '1',
        revision: '3',
        configuration: {
          enabled: true,
          connections: [],
          properties: [{ key: 'level', writeAddress: 'holding:1' }],
          actions: [],
          events: [],
        },
      }),
    } as never)

    const record = await service.execute('device', DEVICE_ID, '7', 'WRITE', {
      expectedRevision: '3',
      key: 'level',
      value: 42,
      requestKey: 'pending-in-one-insert',
    })

    expect(record.state).toBe('PENDING')
    const row = raw.query('SELECT state, result, completed_at FROM iot_operation').get() as {
      state: string
      result: string | null
      completed_at: number | null
    }
    expect(row).toEqual({ state: 'PENDING', result: null, completed_at: null })
  })

  test('真 SQLite：视图 revision 已过期时在同一事务内直接拒绝，不产生 PENDING', async () => {
    const { db, raw } = sqliteOperationDb()
    raw.run("UPDATE iot_assembly_state SET revision = '4' WHERE owner_id = 1")
    const service = new OperationExecutionService(db as never, {
      view: async () => ({
        nodeId: '1',
        revision: '3',
        configuration: {
          enabled: true,
          connections: [],
          properties: [{ key: 'level', writeAddress: 'holding:1' }],
          actions: [],
          events: [],
        },
      }),
    } as never)

    const record = await service.execute('device', DEVICE_ID, '7', 'WRITE', {
      expectedRevision: '3',
      key: 'level',
      value: 42,
      requestKey: 'stale-view',
    })

    expect(record.state).toBe('REJECTED')
    expect((raw.query("SELECT COUNT(*) AS n FROM iot_operation WHERE state = 'PENDING'").get() as { n: number }).n).toBe(0)
  })

  test('Thing 当前视图入口只读取一次装配，expectedRevision 与等待预算共用同一视图', async () => {
    const { db } = sqliteOperationDb()
    let reads = 0
    const service = new OperationExecutionService(db as never, {
      view: async () => {
        reads += 1
        return {
          nodeId: '1',
          revision: '3',
          configuration: {
            enabled: true,
            connections: [],
            properties: [{ key: 'level', writeAddress: 'holding:1' }],
            actions: [],
            events: [],
          },
        }
      },
    } as never)

    const record = await service.executeCurrentAndWait('device', DEVICE_ID, '7', 'WRITE', {
      requestKey: 'current-view',
      key: 'level',
      value: 42,
    }, 0)

    expect(reads).toBe(1)
    expect(record.state).toBe('PENDING')
  })

  test('历史遗留 PENDING 遇到已停用装配时，worker 在协议写入前拒绝', async () => {
    const { db, raw } = sqliteOperationDb()
    raw.run('UPDATE iot_assembly_state SET enabled = 0 WHERE owner_id = 1')
    raw.run(`INSERT INTO iot_operation(device_node_id,tenant_id,request_key,request_digest,configuration_revision,
      kind,interaction_key,state,input) VALUES
      (1,7,'disabled-pending','digest','3','WRITE','level','PENDING','{"key":"level","value":42}')`)
    const client = new RecordingClient()
    const worker = new OperationWorker(
      { view: async () => ({ ...viewOf(), nodeId: '1', configuration: { ...viewOf().configuration, enabled: false } }) } as never,
      new RuntimeTelemetryStore(db as OperationDb),
      runtimeOf(new DeviceClientRuntime([client])),
    )

    expect(await worker.tick()).toBe(1)
    const row = raw.query('SELECT state, result FROM iot_operation').get() as { state: string; result: string }
    expect(row.state).toBe('FAILED')
    expect(row.result).toContain('设备未启用')
    expect(client.sessions).toHaveLength(0)
  })
})

describe('OperationWorker 终态回写失败', () => {
  test('领取后失败终态写不回去：抛出明确错误，不在 RUNNING 上静默悬挂', async () => {
    const operation = {
      id: OPERATION_ID,
      nodeId: NODE_ID,
      deviceId: DEVICE_ID,
      tenantId: '7',
      kind: 'WRITE',
      key: 'level',
      revision: '3',
      input: { key: 'level', value: 42, requestKey: 'request-1' },
      executionToken: 'token-1',
    }
    let completed = false
    const store = {
      claimOperation: async () => operation,
      completeOperation: async () => {
        completed = true
        throw new Error('probe: 终态写回失败')
      },
    }
    const worker = new OperationWorker(
      // 让执行阶段自己失败，进入 catch 的终态回写分支。
      { view: async () => { throw new Error('probe: 装配读取失败') } } as never,
      store as never,
      runtimeOf(new DeviceClientRuntime([])),
    )

    await expect(worker.executePending(OPERATION_ID, NODE_ID)).rejects.toThrow(
      /执行失败，且失败终态回写失败：probe: 装配读取失败；回写错误：probe: 终态写回失败/,
    )
    expect(completed).toBe(true)
  })

  test('设备写入已成功但成功终态写不回去：不补写 FAILED，也不掩盖已执行事实', async () => {
    const { db, rows } = memoryOperations()
    const calls: { state: string; token: string }[] = []
    const realStore = new RuntimeTelemetryStore(db)
    const store = {
      claimOperation: (id: string, nodeId: string) => realStore.claimOperation(id, nodeId),
      completeOperation: async (
        id: string,
        state: string,
        _result: unknown,
        executionToken: string,
      ) => {
        calls.push({ state, token: executionToken })
        // 第一次终态回写注入故障；修复前会被 catch 再次写成 FAILED。
        if (state === 'SUCCEEDED') throw new Error('probe: 成功终态写回失败')
        return realStore.completeOperation(id, state, { state }, executionToken)
      },
    }
    const session = new RecordingSession()
    const client = {
      driverIds: ['fake'],
      createSession: () => session,
    }
    const worker = new OperationWorker(
      views as never,
      store as never,
      runtimeOf(new DeviceClientRuntime([client as never])),
    )

    await expect(worker.executePending(OPERATION_ID, NODE_ID)).rejects.toThrow(
      /已执行，终态回写失败：执行结果 SUCCEEDED；回写错误：probe: 成功终态写回失败/,
    )
    expect(session.writes).toEqual(['level-write'])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.state).toBe('SUCCEEDED')
    // 记录仍在 RUNNING，等待选主换届收口为 INTERRUPTED；没有被误标成 FAILED。
    expect(rows.get(OPERATION_ID)?.state).toBe('RUNNING')
  })
})

describe('OperationExecutionService 执行异常', () => {
  test('端口已领单后抛错：不再等到 RUNNING 超时，错误信息原样可见', async () => {
    const { db, rows } = memoryOperations()
    const restore = installServiceResolver({
      getAll: <T>(token: unknown) => token === OPERATION_EXECUTOR
        ? [{
          executePending: async (id: string) => {
            // 模拟「已领取、记录变 RUNNING，但终态回写失败」。
            const row = rows.get(id)
            if (row !== undefined) row.state = 'RUNNING'
            throw new Error('probe: 终态回写失败')
          },
        } satisfies OperationExecutor as T]
        : [],
    })
    try {
      // executeAndWait 自己先 claim 一条 PENDING；端口把它置 RUNNING 后拒绝。
      await expect(new OperationExecutionService(db as never, views as never)
        .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
          expectedRevision: '3',
          key: 'level',
          value: 42,
          requestKey: 'request-1',
        }, 2_000)).rejects.toThrow(/设备写入执行异常：probe: 终态回写失败/)
    } finally {
      restore()
    }
  })

  test('端口在记录仍 PENDING 时拒绝：继续轮询，不把拒绝误报成执行异常', async () => {
    const { db, rows } = memoryOperations()
    const restore = installServiceResolver({
      getAll: <T>(token: unknown) => token === OPERATION_EXECUTOR
        ? [{
          executePending: async () => {
            setTimeout(() => {
              const row = rows.get(OPERATION_ID)
              if (row !== undefined) {
                row.state = 'FAILED'
                row.result = JSON.stringify({ state: 'FAILED', error: '协议失败' })
                row.completed_at = '2026-01-01T00:00:01Z'
              }
            }, 20)
            throw new Error('probe: 领单 SQL 短暂失败')
          },
        } satisfies OperationExecutor as T]
        : [],
    })
    try {
      const record = await new OperationExecutionService(db as never, views as never)
        .executeAndWait('device', DEVICE_ID, '7', 'WRITE', {
          expectedRevision: '3',
          key: 'level',
          value: 42,
          requestKey: 'request-1',
        }, 2_000)
      // 记录仍是 PENDING 时拒绝只表示没抢到；真实终态由另一条链写回。
      expect(record.state).toBe('FAILED')
    } finally {
      restore()
    }
  })
})

/** 只有 `devices` 被 `OperationWorker` 读到；这里把会话表包成统一运行时。 */
function runtimeOf(devices: DeviceClientRuntime): ClientRuntime {
  return { devices } as unknown as ClientRuntime
}
