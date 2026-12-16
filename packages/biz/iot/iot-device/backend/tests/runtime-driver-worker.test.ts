/**
 * 运行期源码驱动的 **worker 接线**验收。
 *
 * 这里证明四件容易被单元测试漏掉的事：
 *
 * 1. `startWorker(options.runtimeDrivers)` 真的把启动快照交给了它创建的
 *    `PlcRuntime`，而不是只在自己的 options 里存了一份；
 * 2. 同协议换版、停用/删除会更新运行时注册表并关掉持有旧驱动的连接；
 * 3. 一条坏源码只影响自己，不能清空上一份可用驱动；
 * 4. loader 一次刷新失败保留上一份注册表，恢复后能换成新版本。
 *
 * 为什么用试读端口而不是直接看 `PlcRuntime`：`startWorker` 返回的
 * `WorkerHandle` 只暴露 `preview` / `operations` / `probe`，没有调试用的运行时
 * 对象。试读会走 `PlcRuntime.tagOf()`，而测试驱动的 `convertAddress()` 在
 * `'probe'` 地址上抛版本标记 —— 于是断言能停在“哪个驱动版本被注册了”，
 * 不需要建 socket。其它正常地址仍返回合法换算结果，供直接同步 API 的用例使用。
 *
 * 直接同步 API 的几条用例另起 `PlcRuntime`：它们要断言 `added` / `replaced` /
 * `removed` / `failed` 的结果与注册表状态。`startWorker` 的 loader 用例则验证
 * 定时刷新失败时上一份注册表仍然可读，恢复后能换成新版本。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { Db } from '@zjarlin/tgm-ext/backend'
import type {
  AssemblyView,
  ConnectionConfiguration,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import type { RuntimeDriverSource } from '../../shared/runtime-driver.ts'
import { PlcRuntime } from '../runtime/plc-runtime.ts'
import { startWorker, type WorkerHandle } from '../runtime/worker.ts'

const PROTOCOL = 'runtime-probe'
const OTHER_PROTOCOL = 'runtime-probe-other'

/**
 * `startWorker` 的采集循环会读这些表；即使没有活动装配，它也会查一次期望集合。
 *
 * 保留与 `worker-leader.test.ts` 同形的完整最小 schema：本文件不写遥测，
 * 但夹具不能比真实查询少表，否则会掩盖启动路径上的 SQL 错误。
 */
const SCHEMA = `
CREATE TABLE iot_node (
  id INTEGER PRIMARY KEY,
  source_id INTEGER,
  tenant_id INTEGER,
  kind TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_assembly_state (
  owner_id INTEGER PRIMARY KEY,
  revision TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE iot_operation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_node_id INTEGER NOT NULL,
  tenant_id INTEGER,
  request_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  kind TEXT NOT NULL,
  interaction_key TEXT NOT NULL,
  state TEXT NOT NULL,
  input TEXT,
  result TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT 0,
  completed_at TIMESTAMP
);
CREATE TABLE iot_connection_collection_state (
  connection_id TEXT NOT NULL,
  device_node_id TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  next_poll_at TIMESTAMP,
  failures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (connection_id, device_node_id, configuration_revision)
);
CREATE TABLE iot_aggregate_latest (
  property_id TEXT PRIMARY KEY,
  device_node_id TEXT NOT NULL,
  sampled_at TIMESTAMP NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT,
  raw_value TEXT,
  quality TEXT NOT NULL,
  source_time TIMESTAMP,
  error TEXT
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
CREATE TABLE iot_aggregate_telemetry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sampled_at TIMESTAMP NOT NULL,
  property_id TEXT NOT NULL,
  device_node_id TEXT NOT NULL,
  configuration_revision TEXT NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT,
  raw_value TEXT,
  quality TEXT NOT NULL,
  source_time TIMESTAMP,
  error TEXT,
  tenant_id INTEGER
);
`

async function openDb(): Promise<{ readonly db: Db; readonly dispose: () => Promise<void> }> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw } as never,
  })
  const db = root.grmDb as Db
  await db.ready()
  for (const statement of SCHEMA.split(';').map((item) => item.trim()).filter((item) => item.length > 0)) {
    await db.connection().query(statement)
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

const QUIET = {
  info: () => {},
  warn: () => {},
  error: () => {},
} as const

const CONNECTION: ConnectionConfiguration = {
  id: 'runtime-probe-connection',
  name: 'runtime probe',
  driverId: `plc4x:${PROTOCOL}`,
  protocolCode: PROTOCOL,
  connectionString: `${PROTOCOL}://127.0.0.1:19090`,
  timeoutMillis: 1_000,
  intervalMillis: 1_000,
  enabled: true,
}

const POINT: PropertyConfiguration = {
  id: 'runtime-probe-point',
  key: 'probe',
  connectionId: 'runtime-probe-connection',
  readAddress: 'probe',
  scale: 1,
  offset: 0,
  quadratic: 0,
}

/** 试读只需要装配里的连接与点位；其它字段给一个完整且无副作用的空视图。 */
const VIEW: AssemblyView = {
  owner: { kind: 'DEVICE', id: 'runtime-probe-device' },
  nodeId: '9001',
  revision: '1',
  configuration: {
    expectedRevision: '1',
    modelId: null,
    productId: null,
    components: [],
    connections: [CONNECTION],
    properties: [POINT],
    actions: [],
    events: [],
    enabled: true,
    protocol: null,
    connectionId: null,
    privateModel: null,
  },
  models: [],
  interactions: [],
}

/**
 * 生成一段最小源码驱动。
 *
 * `convertAddress('probe')` 故意抛出版本标记：试读在 `tagOf()` 就会停在这里，
 * 因而能证明正在使用的是哪个注册版本，又不会走到 `ensure()` / `read()` 的网络层。
 * 其它地址返回合法的 `plc.point()`，供直接同步 API 的用例检查“可读”的换算结果。
 */
function sourceOf(version: number, protocol = PROTOCOL): RuntimeDriverSource {
  return {
    protocol,
    name: `${protocol} v${version}`,
    version,
    hash: `hash-v${version}`,
    source: `
export default function createDriver(plc) {
  return {
    protocol: '${protocol}',
    transportKind: 'tcp',
    defaultPort: 19090,
    defaultDataFormat: 'ABCD',
    capabilities: {
      read: true,
      write: false,
      bitRead: false,
      bitWrite: false,
      maxBytesPerRequest: 16,
    },
    connectionHandshake: false,
    supportsAuth: false,
    parseAddress(raw, defaults) {
      const parsed = Number.parseInt(raw, 10)
      return plc.address({
        raw,
        offset: Number.isSafeInteger(parsed) ? parsed : 0,
        zeroBased: true,
      }, defaults)
    },
    convertAddress(raw) {
      if (raw === 'probe') throw new Error('runtime-driver-v${version}')
      return plc.point({
        address: 'v${version}:' + raw,
        dataType: 'uint16',
        length: 1,
      })
    },
    createSession(context) {
      return plc.session({
        async connect() {
          throw new Error('测试驱动不应建链')
        },
        async read() {
          throw new Error('测试驱动不应读取')
        },
        async write() {
          throw new Error('测试驱动不应写入')
        },
        close() {},
      })
    },
  }
}
`,
  }
}

const badSourceOf = (version: number): RuntimeDriverSource => ({
  protocol: PROTOCOL,
  name: `${PROTOCOL} bad v${version}`,
  version,
  hash: `bad-v${version}`,
  source: 'export default function ( {',
})

/** 注册表里的驱动版本标记；调用换算而不是只看 `protocols()`，证明驱动本体可读。 */
function addressOf(runtime: PlcRuntime, protocol = PROTOCOL): string {
  const driver = runtime.driverOf(protocol)
  expect(driver).toBeDefined()
  const converted = driver?.convertAddress?.('x', 'read')
  expect(converted).toBeDefined()
  return converted?.address ?? ''
}

async function previewError(worker: WorkerHandle): Promise<string> {
  const [sample] = await worker.preview.read(VIEW, [POINT])
  return sample?.error ?? ''
}

async function waitFor<T>(
  read: () => T | Promise<T>,
  accept: (value: T) => boolean,
  timeoutMillis = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMillis
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await read()
    if (accept(last)) return last
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`等待条件超时，最后值：${String(last)}`)
}

describe('startWorker 接收运行期驱动快照', () => {
  test('启动快照进入同一个 PLC 运行时，试读能命中源码驱动', async () => {
    const fixture = await openDb()
    const worker = await startWorker(fixture.db, {
      logger: QUIET,
      pushIngestionEnabled: false,
      retentionSweepIntervalMillis: null,
      runtimeDrivers: [sourceOf(1)],
    })
    try {
      expect(worker.role).toBe('leader')
      // `tagOf()` 会先走源码驱动的 convertAddress；标记出现即证明
      // `startWorker → PlcRuntime.open({ runtimeDrivers })` 这条接线没有断。
      expect(await previewError(worker)).toContain('runtime-driver-v1')
    } finally {
      await worker.dispose()
      await fixture.dispose()
    }
  })
})

describe('PlcRuntime 的运行期注册表同步', () => {
  test('同协议换版：版本与哈希变化时替换，新版本的换算结果可读', async () => {
    const runtime = await PlcRuntime.open()
    try {
      const added = await runtime.syncRuntimeDrivers([sourceOf(1)])
      expect(added).toEqual({ added: [PROTOCOL], replaced: [], removed: [], failed: [] })
      expect(addressOf(runtime)).toBe('v1:x')

      // 已登记的旧连接持有旧驱动对象：换版必须主动关掉它，否则采集会继续按
      // 旧实现工作，直到设备下次掉线才换过来。`ensure()` 只装配、不建链。
      const session = await runtime.ensure(CONNECTION)
      expect(session.state).toBe('idle')

      const replaced = await runtime.syncRuntimeDrivers([sourceOf(2)])
      expect(replaced).toEqual({ added: [], replaced: [PROTOCOL], removed: [], failed: [] })
      expect(addressOf(runtime)).toBe('v2:x')
      expect(session.state).toBe('closed')
    } finally {
      await runtime.dispose()
    }
  })

  test('停用或删除：下一次同步撤掉注册，旧驱动不再可读', async () => {
    const runtime = await PlcRuntime.open()
    try {
      await runtime.syncRuntimeDrivers([sourceOf(1), sourceOf(1, OTHER_PROTOCOL)])
      expect(runtime.driverOf(PROTOCOL)).toBeDefined()
      expect(runtime.driverOf(OTHER_PROTOCOL)).toBeDefined()
      const session = await runtime.ensure(CONNECTION)

      const removed = await runtime.syncRuntimeDrivers([])
      expect(removed.added).toEqual([])
      expect(removed.replaced).toEqual([])
      expect(removed.failed).toEqual([])
      // 撤注册的顺序是运行时按协议名排的；判据是两条都在，不把 locale 排序
      // 的细节钉进用例。
      expect(removed.removed).toHaveLength(2)
      expect(removed.removed).toContain(PROTOCOL)
      expect(removed.removed).toContain(OTHER_PROTOCOL)
      expect(runtime.driverOf(PROTOCOL)).toBeUndefined()
      expect(runtime.driverOf(OTHER_PROTOCOL)).toBeUndefined()
      expect(session.state).toBe('closed')
    } finally {
      await runtime.dispose()
    }
  })

  test('一条坏源码只记失败，同批其它驱动与旧版本都保留', async () => {
    const runtime = await PlcRuntime.open()
    try {
      await runtime.syncRuntimeDrivers([sourceOf(1), sourceOf(1, OTHER_PROTOCOL)])
      expect(addressOf(runtime)).toBe('v1:x')
      expect(addressOf(runtime, OTHER_PROTOCOL)).toBe('v1:x')

      const result = await runtime.syncRuntimeDrivers([
        sourceOf(1),
        sourceOf(1, OTHER_PROTOCOL),
        badSourceOf(2),
      ])
      expect(result.failed).toHaveLength(1)
      expect(result.failed[0]?.protocol).toBe(PROTOCOL)
      expect(result.failed[0]?.error).toContain('编译失败')
      // 坏条目没有替换掉旧驱动；同批另一条可用驱动也仍在。
      expect(addressOf(runtime)).toBe('v1:x')
      expect(addressOf(runtime, OTHER_PROTOCOL)).toBe('v1:x')
    } finally {
      await runtime.dispose()
    }
  })
})

describe('startWorker 的 loader 刷新', () => {
  test('loader 失败保留上一份注册表，恢复后换成新版本', async () => {
    const fixture = await openDb()
    let mode: 'fail' | 'v2' = 'fail'
    let calls = 0
    const worker = await startWorker(fixture.db, {
      logger: QUIET,
      pushIngestionEnabled: false,
      retentionSweepIntervalMillis: null,
      runtimeDrivers: [sourceOf(1)],
      runtimeDriverRefreshMillis: 20,
      runtimeDriverLoader: async () => {
        calls += 1
        if (mode === 'fail') throw new Error('数据库暂时不可用')
        return [sourceOf(2)]
      },
    })
    try {
      await waitFor(() => calls, (value) => value > 0)
      // loader 抛错走的是“保留现有注册表”分支；启动快照的 v1 仍然可读。
      expect(await previewError(worker)).toContain('runtime-driver-v1')

      mode = 'v2'
      const refreshed = await waitFor(
        () => previewError(worker),
        (value) => value.includes('runtime-driver-v2'),
      )
      expect(refreshed).toContain('runtime-driver-v2')
    } finally {
      await worker.dispose()
      await fixture.dispose()
    }
  })
})
