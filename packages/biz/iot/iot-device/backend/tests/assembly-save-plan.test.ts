/**
 * 装配保存的**计划编译**与请求体默认值。
 *
 * 这两组判据此前都只在 JVM 上成立，TS 各偏了一个方向：
 *
 * | 位置 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | 保存时有本体模型 / 组件 | 先 `reader.plan()` → `DevicePlans.compile()` | 不编译，结构性错误能落库 |
 * | 保存时既无模型也无组件 | 允许草稿（带点位/动作/事件也行） | 允许（这一条本来就对） |
 * | `EventBinding.intervalMillis` 缺省 | `1000` | `0`，随后被计划编译判成非法 |
 * | `ConnectionConfiguration` 三个缺省 | `5000 / 5000 / true` | `0 / 0 / false` |
 *
 * JVM 证据来自容器内 `application.jar` 的 `iot-assembly-jvm` 与 `device-runtime-jvm`：
 * `AssemblyWriter.save()` 在写图之后按 `models.isNotEmpty()` 调 `reader.plan()`，
 * `EventBinding` 的合成默认构造器把 `intervalMillis` 写成 `1000L`，
 * `ConnectionConfiguration` 把它那两个周期写成 `5000L`、`enabled` 写成 `iconst_1`。
 *
 * ## 为什么分两组
 *
 * 第一组直接打**真 sql.js** 与 `AssemblyWriteService.save()`，证明事务里真的抛错并回滚；
 * 第二组只打 HTTP 反序列化函数，证明缺键真的落成 JVM 默认值。前者不能证明后者
 * （缺键在抵达 service 前已经被补成 0），后者也不能证明前者（编译可能根本没接线）。
 */
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { connectionOf, eventOf, receiveIndexedBody } from '../controller/assembly-controller.ts'
import { planAssemblyCopy } from '../../frontend/views/iot/assembly/components/assemblyCopy.mjs'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { AssemblyWriteService } from '../service/assembly-write-service.ts'
import { conditionMatches, isFiniteDecimalValue } from '../runtime/condition-events.ts'
import { rawJsonNumber } from '../../shared/json-token.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../assembly-entities.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/**
 * 只建保存路径真会碰到的表；列与最终迁移一致，避免「用例里对、真应用 500」。
 *
 * `iot_assembly_state.revision` 用 TEXT：sql.js 的 INTEGER 会把 19 位雪花号舍成
 * double，本组只需要一个小 revision，但列类型仍按迁移（`bigint` 由端口做 cast）。
 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id INTEGER,
    tenant_id INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP
  )`,
  `CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP,
    update_time TIMESTAMP,
    graph_id INTEGER,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id INTEGER NOT NULL,
    to_node_id INTEGER NOT NULL,
    relation TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_model_document (
    id INTEGER PRIMARY KEY,
    model_key TEXT NOT NULL,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    document TEXT NOT NULL,
    digest TEXT NOT NULL,
    created_at TIMESTAMP
  )`,
  `CREATE TABLE iot_component_catalog (
    id INTEGER PRIMARY KEY,
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration TEXT NOT NULL,
    created_at TIMESTAMP,
    updated_at TIMESTAMP
  )`,
  `CREATE TABLE iot_component_instance (
    id INTEGER PRIMARY KEY,
    component_key TEXT NOT NULL,
    instance_key TEXT NOT NULL,
    title TEXT NOT NULL,
    catalog_id INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    protocol_configuration TEXT
  )`,
  `CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY,
    revision TEXT NOT NULL DEFAULT '0',
    enabled INTEGER NOT NULL DEFAULT 0,
    protocol_configuration TEXT,
    connection_id INTEGER,
    private_model TEXT,
    updated_at TIMESTAMP
  )`,
  // 保存路径会读已启用运行期驱动的声明快照；空表就是「没有源码驱动」。
  // 列与 `V20270123_100000__iot_driver_source.sql` 一致，避免夹具与真迁移漂移。
  `CREATE TABLE iot_driver_source (
    id TEXT PRIMARY KEY,
    protocol TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    descriptor TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE iot_connection (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    protocol_code TEXT NOT NULL,
    connection_string TEXT NOT NULL,
    timeout_millis INTEGER NOT NULL DEFAULT 5000,
    interval_millis INTEGER NOT NULL DEFAULT 5000,
    enabled INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE iot_interaction_instance (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    identifier TEXT NOT NULL
  )`,
  `CREATE TABLE iot_interaction_binding (
    id INTEGER PRIMARY KEY,
    read_address TEXT,
    write_address TEXT,
    scale REAL,
    offset_value REAL,
    quadratic REAL,
    configuration TEXT
  )`,
  `CREATE TABLE iot_aggregate_latest (
    property_id INTEGER PRIMARY KEY,
    device_node_id INTEGER,
    sampled_at INTEGER,
    identifier TEXT,
    value TEXT,
    raw_value TEXT,
    quality TEXT
  )`,
]

const OWNER = '2080523674778290001'
const PRODUCT = '2080523674778290009'
const PRODUCT_NODE = '2080523674778290010'
const MODEL = '2080523674778290002'
const CONN = '2080523674778290003'
const DEVICE = '2080523674778290004'
const PROPERTY = '2080523674778290005'
const PROPERTY_BINDING = '2080523674778290006'
const EVENT = '2080523674778290007'
const EVENT_BINDING = '2080523674778290008'
const CATALOG = '2080523674778290011'
const COMPONENT = '2080523674778290012'
const MODEL_V2 = '2080523674778290013'

const MODEL_DOC = JSON.stringify({
  '@context': 'https://www.w3.org/2022/wot/td/v1.1',
  '@type': 'tm:ThingModel',
  title: '电表',
  properties: { power: { type: 'number' } },
  events: { alarm: { data: { type: 'object', properties: { code: { type: 'string' } } } } },
})

const MODEL_V2_DOC = JSON.stringify({
  '@context': 'https://www.w3.org/2022/wot/td/v1.1',
  '@type': 'tm:ThingModel',
  title: '电表',
  properties: { power: { type: 'number' }, voltage: { type: 'number' } },
  events: { alarm: { data: { type: 'object', properties: { code: { type: 'string' } } } } },
})

interface Fixture {
  readonly raw: MemoryDatabase
  readonly db: Db
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  // 测试侧要 sql.js 形状的 `run` / `exec`；驱动只认 better-sqlite3 的原生句柄。
  // `MemoryDatabase` 同时提供两者，交给驱动的仍是 `.native`。
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-save-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑串里的第一条，建表必须逐条发。
  for (const statement of SCHEMA) await db.connection().query(statement)
  return { raw, db, dispose: async () => { await fiber.dispose() } }
}

let edgeSequence = 1

function insert(fixture: Fixture, table: string, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(',')
  fixture.raw.run(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column] as never),
  )
}

function edge(fixture: Fixture, from: string, to: string, relation: string, sort = 0): void {
  insert(fixture, 'base_node_relation', {
    id: `91${String(edgeSequence++).padStart(17, '0')}`,
    graph_version: 1,
    from_node_id: from,
    to_node_id: to,
    relation,
    slot: '',
    sort,
  })
}

/**
 * 一台**结构完整**的设备：模型、一条启用连接、一条可读点位、一条订阅事件。
 *
 * 每个计划编译用例只把其中一项改坏，于是「抛的是这一句」能精确定位到那条判据。
 */
function seed(fixture: Fixture): void {
  insert(fixture, 'iot_device', { id: DEVICE, deleted: 0 })
  insert(fixture, 'iot_product', { id: PRODUCT, deleted: 0 })
  insert(fixture, 'iot_node', {
    id: OWNER, kind: 'DEVICE', source_type: 'iot_device', source_id: DEVICE,
    tenant_id: 7, archived: 0,
  })
  insert(fixture, 'iot_node', { id: MODEL, kind: 'MODEL', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', {
    id: PRODUCT_NODE, kind: 'PRODUCT', source_type: 'iot_product', source_id: PRODUCT,
    tenant_id: 7, archived: 0,
  })
  insert(fixture, 'iot_node', { id: CONN, kind: 'CONNECTION', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_model_document', {
    id: MODEL, model_key: 'meter', version: 1, title: '电表',
    document: MODEL_DOC, digest: 'save-plan',
  })
  insert(fixture, 'iot_assembly_state', {
    owner_id: OWNER, revision: '3', enabled: 0,
  })

  // 交互实例与绑定都只是图身份；保存计划读的是本次提交的 configuration，
  // 这两行在这里是「上一次保存留下的」等价物。
  insert(fixture, 'iot_node', { id: PROPERTY, kind: 'PROPERTY', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: PROPERTY_BINDING, kind: 'BINDING', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: EVENT, kind: 'EVENT', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: EVENT_BINDING, kind: 'BINDING', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_interaction_instance', { id: PROPERTY, identifier: 'power', kind: 'PROPERTY' })
  insert(fixture, 'iot_interaction_instance', { id: EVENT, identifier: 'alarm', kind: 'EVENT' })
  insert(fixture, 'iot_interaction_binding', {
    id: PROPERTY_BINDING, read_address: '40001', write_address: null,
    scale: 1, offset_value: 0, quadratic: 0,
    configuration: JSON.stringify({ pointType: 'NUMERIC' }),
  })
  insert(fixture, 'iot_interaction_binding', {
    id: EVENT_BINDING, read_address: null, write_address: null,
    scale: 1, offset_value: 0, quadratic: 0,
    configuration: JSON.stringify({ intervalMillis: 1000, subscription: { address: 'ns=2;s=Alarm', fields: ['code'] } }),
  })
  insert(fixture, 'iot_connection', {
    id: CONN, name: 'A 柜', driver_id: 'plc4x:modbus-tcp', protocol_code: 'modbus-tcp',
    connection_string: 'tcp://127.0.0.1:502', timeout_millis: 5000, interval_millis: 5000, enabled: 1,
  })

  edge(fixture, OWNER, MODEL, 'MODEL')
  edge(fixture, OWNER, CONN, 'USES_CONNECTION')
  edge(fixture, OWNER, PROPERTY, 'PROPERTY')
  edge(fixture, OWNER, EVENT, 'EVENT')
  edge(fixture, PROPERTY_BINDING, PROPERTY, 'INTERACTION')
  edge(fixture, PROPERTY_BINDING, CONN, 'CONNECTION')
  edge(fixture, EVENT_BINDING, EVENT, 'INTERACTION')
  edge(fixture, EVENT_BINDING, CONN, 'CONNECTION')
}

/**
 * 组件库已发布 v2，但设备上的组件实例仍挂着保存时的 v1。
 *
 * 这是「模型库发布新版本」的正常状态：发布不改已保存实例的 MODEL 边。
 * 下一次保存装配时，写侧必须按组件目录回填 v2，并让计划编译与落库使用同一批实例。
 */
function seedComponentVersionDrift(fixture: Fixture): void {
  insert(fixture, 'iot_node', { id: MODEL_V2, kind: 'MODEL', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_model_document', {
    id: MODEL_V2, model_key: 'meter', version: 2, title: '电表',
    document: MODEL_V2_DOC, digest: 'save-plan-v2',
  })
  insert(fixture, 'iot_node', {
    id: CATALOG, kind: 'COMPONENT_DEFINITION', tenant_id: 7, archived: 0,
  })
  const protocol = JSON.stringify({
    driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp', properties: [],
  })
  insert(fixture, 'iot_component_catalog', {
    id: CATALOG,
    component_key: 'modbus-tcp-meter',
    title: '电表组件',
    protocol_configuration: protocol,
  })
  insert(fixture, 'iot_node', { id: COMPONENT, kind: 'COMPONENT', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_component_instance', {
    id: COMPONENT,
    component_key: 'modbus-tcp-meter',
    instance_key: 'instance1',
    title: '电表组件',
    catalog_id: CATALOG,
    archived: 0,
    protocol_configuration: protocol,
  })
  // 实例边仍指 v1；目录边指 v2。保存时必须以后者为准。
  edge(fixture, COMPONENT, MODEL, 'MODEL')
  edge(fixture, CATALOG, MODEL_V2, 'MODEL')
  edge(fixture, OWNER, COMPONENT, 'COMPONENT')
  edge(fixture, COMPONENT, CONN, 'COMPONENT_CONNECTION')
}

async function messageOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work()
  } catch (error) {
    return (error as { message?: string }).message ?? ''
  }
  throw new Error('期望抛错，但调用成功了')
}

async function withFixture(work: (fixture: Fixture) => Promise<void>): Promise<void> {
  const fixture = await openDatabase()
  try {
    seed(fixture)
    await work(fixture)
  } finally {
    await fixture.dispose()
  }
}

/** 覆盖本体模型的事件定义，用来组合不同 `data` schema 的保存场景。 */
function setModelDocument(fixture: Fixture, events: Record<string, unknown>): void {
  const base = JSON.parse(MODEL_DOC) as Record<string, unknown>
  fixture.raw.run('UPDATE iot_model_document SET document = ? WHERE id = ?', [
    JSON.stringify({ ...base, events }),
    MODEL,
  ])
}

/** 读侧回读的一份**可直接保存**的配置：去掉库里带出的节点号，保留业务值。 */
async function roundTripConfiguration(fixture: Fixture): Promise<Awaited<ReturnType<AssemblyViewService['view']>>['configuration']> {
  const views = new AssemblyViewService(fixture.db)
  const view = await views.view('device', DEVICE, 7)
  const configuration = view.configuration
  return {
    ...configuration,
    // `properties[].id` / `connections[].id` 是图节点号，保存路径按 `draft:`
    // 前缀区分新建；这里统一去掉，避免把上一次保存的节点号当成「已有连接」。
    properties: configuration.properties.map((property, index) => ({
      ...property,
      connectionId: `conn-${index + 1}`,
    })),
    connections: configuration.connections.map((connection, index) => ({
      ...connection,
      id: `conn-${index + 1}`,
    })),
    // 事件的 `connectionId` 也指向图节点号；保存路径按本地 `conn-N` 重建连接。
    events: configuration.events.map((event) => ({ ...event, connectionId: 'conn-1' })),
  }
}

async function saveRoundTrip(
  fixture: Fixture,
  over: Record<string, unknown> = {},
): Promise<Awaited<ReturnType<AssemblyWriteService['save']>>> {
  const views = new AssemblyViewService(fixture.db)
  const configuration = await roundTripConfiguration(fixture)
  const write = new AssemblyWriteService(fixture.db, views)
  const view = await views.view('device', DEVICE, 7)
  return write.save('device', DEVICE, {
    ...configuration,
    expectedRevision: view.revision,
    enabled: false,
    ...over,
  } as never, '7')
}

describe('保存：有模型或组件时编译完整计划（真 sql.js）', () => {
  test('结构完整 → 保存成功，事件周期按 1000 读回', async () => {
    await withFixture(async (fixture) => {
      const saved = await saveRoundTrip(fixture)
      expect(saved.revision).toBe('4')
      const event = saved.configuration.events[0]!
      expect(event.intervalMillis).toBe(1000)
      expect(event.subscription).toEqual({ address: 'ns=2;s=Alarm', fields: ['code'] })
    })
  })

  test('组件库已发布 v2、实例仍挂 v1 → 重存按 v2 编译并升级实例边', async () => {
    await withFixture(async (fixture) => {
      seedComponentVersionDrift(fixture)
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      expect(configuration.components[0]?.modelId).toBe(MODEL)

      const saved = await saveRoundTrip(fixture, {
        components: configuration.components.map((component) => ({
          ...component,
          connectionId: 'conn-1',
        })),
        properties: [{
          id: 'draft:voltage',
          key: 'modbus-tcp-meter.instance1.voltage',
          connectionId: 'conn-1',
          readAddress: '40002',
          scale: 1,
          offset: 0,
          quadratic: 0,
          pointType: 'NUMERIC',
          historyPrecision: 0,
        }],
      })

      expect(saved.revision).toBe('4')
      expect(saved.configuration.components[0]?.modelId).toBe(MODEL_V2)
      expect(saved.configuration.properties.map((property) => property.key)).toContain(
        'modbus-tcp-meter.instance1.voltage',
      )
      expect((await views.view('device', DEVICE, 7)).revision).toBe('4')
    })
  })

  test('首次新建点位前端拿不到 id → 保存期按 key 回填真实交互实例 id', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      // 复刻 Modbus 映射表首次落点的请求体：点位有完整 key / 地址，但没有 id
      // （读侧 view.interactions 里还没有这条交互实例，前端 interactionIdOf 查不到，
      //  id: undefined 又被 JSON 序列化丢掉）。保存前必须按 key 回填真实 id，
      //  否则 compileAssemblyPlan 的「属性实例标识不能为空」会回滚整次保存。
      const noId = configuration.properties.map(({ id: _id, ...rest }) => rest)
      expect(noId.length).toBeGreaterThan(0)
      expect(noId.every((point) => (point as { readonly id?: unknown }).id === undefined)).toBe(true)

      const write = new AssemblyWriteService(fixture.db, views)
      const view = await views.view('device', DEVICE, 7)
      const saved = await write.save('device', DEVICE, {
        ...configuration,
        expectedRevision: view.revision,
        enabled: false,
        properties: noId,
      } as never, '7')

      expect(saved.revision).toBe('4')
      for (const point of saved.configuration.properties) {
        expect(String(point.id ?? '').trim().length).toBeGreaterThan(0)
        expect(String(point.id)).not.toMatch(/^draft:/)
      }
    })
  })


  test('纯原生事件设备可以启用：无点位时仍保存事件订阅与类型筛选', async () => {
    await withFixture(async (fixture) => {
      const configuration = await roundTripConfiguration(fixture)
      const saved = await saveRoundTrip(fixture, {
        enabled: true,
        productId: PRODUCT,
        connections: [{
          id: 'events',
          name: '事件服务器',
          driverId: 'opcua',
          protocolCode: 'opcua',
          connectionString: 'opc.tcp://127.0.0.1:4840',
          timeoutMillis: 5000,
          intervalMillis: 5000,
          enabled: true,
        }],
        properties: [],
        events: [{
          ...configuration.events[0]!,
          connectionId: 'events',
          subscription: {
            address: 'ns=2;s=Events',
            fields: ['code'],
            eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
          },
        }],
      })
      expect(saved.revision).toBe('4')
      expect(saved.configuration.properties).toEqual([])
      expect(saved.configuration.events[0]?.subscription).toEqual({
        address: 'ns=2;s=Events',
        fields: ['code'],
        eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
      })
    })
  })

  test('订阅与条件同时给 → 事务内编译失败，revision 不推进', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        events: [{
          ...configuration.events[0]!,
          condition: { propertyKey: 'power', operator: 'GREATER', value: 1 },
        }],
      }))
      expect(message).toBe('事件必须选择原生订阅或触发条件')
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  describe('原生事件的连接能力（保存期按驱动目录判）', () => {
    /**
     * 前端新建原生事件时按 `operations.includes('EVENTS')` 过滤连接，但 HTTP
     * 直调保存仍可以写入一条挂到 plc4x 连接上的绑定。worker 只会在启动后告警
     * 并永久跳过，页面却显示保存成功 —— 这条判据必须停在保存动作上。
     *
     * 判据只在装配启用时生效：停用草稿整段跳过现场连接检查，与 JVM 的
     * `963..1001` 同条件；否则「先把草稿存下来、再改连接」会被堵死。
     */
    test('启用装配的 plc4x 连接上放原生事件 → 保存期 400，revision 不推进', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const configuration = await roundTripConfiguration(fixture)
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [{ ...configuration.events[0]!, connectionId: 'conn-1' }],
        }))
        // 夹具连接是 `plc4x:modbus-tcp`，目录声明只有 READ/WRITE/OBSERVE。
        expect(message).toBe('连接协议不支持原生事件：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('启用装配的事件挂到停用连接 → 保存期拒绝，revision 不推进', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const configuration = await roundTripConfiguration(fixture)
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          connections: [
            configuration.connections[0]!,
            {
              id: 'conn-2',
              name: '事件柜',
              driverId: 'opcua',
              protocolCode: 'opcua',
              connectionString: 'opc.tcp://127.0.0.1:4840',
              timeoutMillis: 5000,
              intervalMillis: 5000,
              enabled: false,
            },
          ],
          events: [{ ...configuration.events[0]!, connectionId: 'conn-2' }],
        }))
        // worker 只遍历启用连接，停用连接上的事件订阅不会启动；停在保存动作上。
        expect(message).toBe('事件连接未启用：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('停用草稿不判事件协议能力（与 JVM 的启用条件一致）', async () => {
      await withFixture(async (fixture) => {
        const configuration = await roundTripConfiguration(fixture)
        const saved = await saveRoundTrip(fixture, {
          enabled: false,
          events: [{ ...configuration.events[0]!, connectionId: 'conn-1' }],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.subscription).toEqual({
          address: 'ns=2;s=Alarm',
          fields: ['code'],
        })
      })
    })

    test('MQTT 连接上的原生事件 → 仍可保存；主题按原值读回', async () => {
      await withFixture(async (fixture) => {
        const configuration = await roundTripConfiguration(fixture)
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          connections: [{
            ...configuration.connections[0]!,
            name: 'Broker',
            driverId: 'mqtt',
            protocolCode: 'mqtt',
            connectionString: 'mqtt:tcp://127.0.0.1:1883',
          }],
          events: [{
            ...configuration.events[0]!,
            connectionId: 'conn-1',
            subscription: { address: 'plant/+/alarm', fields: ['code'] },
          }],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.subscription).toEqual({
          address: 'plant/+/alarm',
          fields: ['code'],
        })
      })
    })

    test('OPC UA 连接上的原生事件 → 仍可保存；NodeId 原值保留', async () => {
      await withFixture(async (fixture) => {
        const configuration = await roundTripConfiguration(fixture)
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          connections: [{
            ...configuration.connections[0]!,
            name: 'Server',
            driverId: 'opcua',
            protocolCode: 'opcua',
            connectionString: 'opc.tcp://127.0.0.1:4840',
          }],
          // 保存期的 OPC UA 地址准备会校验属性读写地址；改用 OPC UA 连接时
          // 点位地址也必须是 NodeId，否则先被既有连接校验拒绝。
          properties: [{
            ...configuration.properties[0]!,
            readAddress: 'ns=2;s=Power',
          }],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.subscription).toEqual({
          address: 'ns=2;s=Alarm',
          fields: ['code'],
        })
      })
    })

    test('条件事件不受能力判据影响：启用的 plc4x 连接上仍可保存', async () => {
      await withFixture(async (fixture) => {
        // 条件事件只读属性，不建协议事件订阅，驱动不需要声明 EVENTS。
        // 这里同时把事件 data 收成标量，让本用例只钉能力判据；schema 判据见下一组。
        setModelDocument(fixture, { alarm: { data: { type: 'number' } } })
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [{
            key: 'alarm',
            connectionId: 'conn-1',
            condition: { propertyKey: 'power', operator: 'GREATER', value: 100 },
            intervalMillis: 1000,
          } as never],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.condition).toMatchObject({
          propertyKey: 'power',
          operator: 'GREATER',
        })
      })
    })
  })

  describe('条件事件的数据 schema（保存期按物模型 data 判）', () => {
    /** 条件事件落库的是单个工程值；物模型把 data 声明成对象/数组时运行期会弃掉它。 */
    const condition = {
      key: 'alarm',
      connectionId: 'conn-1',
      condition: { propertyKey: 'power', operator: 'GREATER', value: 100 },
      intervalMillis: 1000,
    }

    test('对象 schema → 启用装配保存期 400，revision 不推进', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [condition as never],
        }))
        // 默认夹具的 alarm 是 { type: 'object', properties: { code } }。
        expect(message).toBe('条件事件的数据 schema 不能是对象或数组：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('停用草稿不判条件事件 schema（启用时再拦）', async () => {
      await withFixture(async (fixture) => {
        const saved = await saveRoundTrip(fixture, {
          enabled: false,
          events: [condition as never],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.condition).toMatchObject({
          propertyKey: 'power',
          operator: 'GREATER',
        })
      })
    })

    test('标量 schema → 可保存', async () => {
      await withFixture(async (fixture) => {
        setModelDocument(fixture, { alarm: { data: { type: 'number', minimum: 0 } } })
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [condition as never],
        })
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.condition).toMatchObject({ propertyKey: 'power' })
      })
    })

    test('数组 schema → 同样拒绝', async () => {
      await withFixture(async (fixture) => {
        setModelDocument(fixture, { alarm: { data: { type: 'array', items: { type: 'number' } } } })
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [condition as never],
        }))
        expect(message).toBe('条件事件的数据 schema 不能是对象或数组：alarm')
      })
    })

    test('type 数组仍含标量类型 → 保存期放行，由运行期逐值校验', async () => {
      await withFixture(async (fixture) => {
        setModelDocument(fixture, { alarm: { data: { type: ['object', 'number'] } } })
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [condition as never],
        })
        expect(saved.revision).toBe('4')
      })
    })

    test('没有 data schema → 放行（沿用运行期「缺 schema 不拦」）', async () => {
      await withFixture(async (fixture) => {
        setModelDocument(fixture, { alarm: { title: 'alarm' } })
        const saved = await saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          events: [condition as never],
        })
        expect(saved.revision).toBe('4')
      })
    })
  })

  describe('私有能力装配没有本体模型时，启用期检查仍然生效', () => {
    /**
     * Kotlin 的 `reader.plan()` 以「有本体模型或至少一个组件」为条件；只有私有
     * 能力的装配因此不编译计划。worker 却仍按 `configuration` 建订阅，所以两项
     * 事件检查必须放在 `enabled` 判据上，而不是计划编译里。
     */
    const privateModel = (events: Record<string, unknown>) => JSON.stringify({
      properties: { power: { type: 'number' } },
      events,
    })

    test('plc4x 上的原生订阅 → 保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const configuration = await roundTripConfiguration(fixture)
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          modelId: null,
          components: [],
          privateModel: privateModel({ alarm: { data: { type: 'number' } } }),
          properties: [{ ...configuration.properties[0]!, connectionId: 'conn-1' }],
          events: [{
            key: 'alarm',
            connectionId: 'conn-1',
            subscription: { address: 'ns=2;s=Alarm', fields: [] },
            intervalMillis: 1000,
          } as never],
        }))
        expect(message).toBe('连接协议不支持原生事件：alarm')
      })
    })

    test('对象 schema 的条件事件 → 保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const configuration = await roundTripConfiguration(fixture)
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          modelId: null,
          components: [],
          privateModel: privateModel({
            alarm: { data: { type: 'object', properties: { code: { type: 'string' } } } },
          }),
          properties: [{ ...configuration.properties[0]!, connectionId: 'conn-1' }],
          events: [{
            key: 'alarm',
            connectionId: 'conn-1',
            condition: { propertyKey: 'power', operator: 'GREATER', value: 100 },
            intervalMillis: 1000,
          } as never],
        }))
        expect(message).toBe('条件事件的数据 schema 不能是对象或数组：alarm')
      })
    })

    /** 私有能力装配共用一份合法点位与标量事件 schema，各用例只改坏一项。 */
    async function savePrivateEvents(
      fixture: Fixture,
      events: readonly unknown[],
    ): Promise<Awaited<ReturnType<AssemblyWriteService['save']>>> {
      const configuration = await roundTripConfiguration(fixture)
      return saveRoundTrip(fixture, {
        enabled: true,
        productId: PRODUCT,
        modelId: null,
        components: [],
        privateModel: privateModel({ alarm: { data: { type: 'number' } } }),
        properties: [{ ...configuration.properties[0]!, connectionId: 'conn-1' }],
        events,
      })
    }

    test('既无原生订阅也无触发条件 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => savePrivateEvents(fixture, [{
          key: 'alarm',
          intervalMillis: 1000,
        }]))
        expect(message).toBe('事件必须选择原生订阅或触发条件')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('未知比较操作符 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => savePrivateEvents(fixture, [{
          key: 'alarm',
          condition: { propertyKey: 'power', operator: '>', value: 100 },
          intervalMillis: 1000,
        }]))
        expect(message).toBe('事件比较操作符不合法：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('大小比较阈值为非数值 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => savePrivateEvents(fixture, [{
          key: 'alarm',
          condition: { propertyKey: 'power', operator: 'GREATER', value: 'not-a-number' },
          intervalMillis: 1000,
        }]))
        expect(message).toBe('大小比较条件仅适用于有限数值：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('事件观察周期越界 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => savePrivateEvents(fixture, [{
          key: 'alarm',
          condition: { propertyKey: 'power', operator: 'GREATER', value: 100 },
          intervalMillis: 99,
        }]))
        expect(message).toBe('事件观察周期不合法')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('原生订阅事件缺少连接 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const message = await messageOf(() => savePrivateEvents(fixture, [{
          key: 'alarm',
          connectionId: 'missing',
          subscription: { address: 'ns=2;s=Alarm', fields: [] },
          intervalMillis: 1000,
        }]))
        // 保存路径的连接映射先于事件校验命中了同一个缺陷，保留这条真实文案。
        expect(message).toBe('事件 alarm引用的连接不在当前装配中')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('条件点位所在的连接停用 → 启用装配保存期拒绝', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const configuration = await roundTripConfiguration(fixture)
        // 条件点位需要模型里有同名属性；这里补一个 `temperature`，让失败落在
        // 「连接停用」而不是「属性不存在」。
        const document = JSON.parse(MODEL_DOC) as Record<string, unknown>
        fixture.raw.run('UPDATE iot_model_document SET document = ? WHERE id = ?', [
          JSON.stringify({
            ...document,
            properties: { power: { type: 'number' }, temperature: { type: 'number' } },
          }),
          MODEL,
        ])
        const message = await messageOf(() => saveRoundTrip(fixture, {
          enabled: true,
          productId: PRODUCT,
          connections: [
            { ...configuration.connections[0]!, enabled: false },
            {
              id: 'conn-2',
              name: '读数柜',
              driverId: 'plc4x:modbus-tcp',
              protocolCode: 'modbus-tcp',
              connectionString: 'tcp://127.0.0.1:502',
              timeoutMillis: 5000,
              intervalMillis: 5000,
              enabled: true,
            },
          ],
          // 条件事件引用的点位留在停用连接上；另放一个启用连接上的可读点位，
          // 确保失败来自事件判据而不是采集前置条件。
          properties: [
            { ...configuration.properties[0]!, connectionId: 'conn-1' },
            {
              ...configuration.properties[0]!,
              id: 'draft:temperature',
              key: 'temperature',
              readAddress: '40002',
              connectionId: 'conn-2',
            },
          ],
          events: [{
            key: 'alarm',
            condition: { propertyKey: 'power', operator: 'GREATER', value: 100 },
            intervalMillis: 1000,
          }],
        }))
        expect(message).toBe('条件引用的属性连接未启用：alarm')
        expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
      })
    })

    test('GREATER 与 19 位十进制阈值 → 私有能力装配仍可保存', async () => {
      await withFixture(async (fixture) => {
        const saved = await savePrivateEvents(fixture, [{
          key: 'alarm',
          condition: {
            propertyKey: 'power',
            operator: 'GREATER',
            value: '900719925474099312345',
          },
          intervalMillis: 1000,
        }])
        expect(saved.revision).toBe('4')
        expect(saved.configuration.events[0]?.condition).toMatchObject({
          operator: 'GREATER',
          value: '900719925474099312345',
        })
      })
    })
  })


  test('事件观察周期越界 → 事务内编译失败，revision 不推进', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        events: [{ ...configuration.events[0]!, intervalMillis: 99 }],
      }))
      expect(message).toBe('事件观察周期不合法')
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  test('点位引用了不存在的连接 → 事务内编译失败，revision 不推进', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        properties: [{ ...configuration.properties[0]!, connectionId: 'draft:missing' }],
      }))
      // 这条判据由「连接映射」先命中（保存路径重建连接时），文案与 JVM 的
      // 「属性连接不存在」不同；保留现文案，用例只钉「确实拒绝了且未推进 revision」。
      expect(message).toMatch(/连接/)
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  test('启用采集但连接驱动未安装 → 事务内拒绝，revision 不推进', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const configuration = await roundTripConfiguration(fixture)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        enabled: true,
        // `enabled=true` 的判据顺序与 JVM 一致：先要求产品，再校验连接。
        productId: PRODUCT,
        connections: [{ ...configuration.connections[0]!, driverId: 'plc4x:ab-eth', protocolCode: 'ab-eth' }],
      }))
      // Kotlin 在 `reader.plan()` 之后逐条校验启用连接；这里同样报在保存期。
      expect(message).toBe('驱动未安装或协议不匹配：A 柜')
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  test('19 位裸数字阈值：保存落库与读回都不丢原文', async () => {
    await withFixture(async (fixture) => {
      const saved = await saveRoundTrip(fixture, {
        enabled: true,
        productId: PRODUCT,
        modelId: null,
        components: [],
        privateModel: JSON.stringify({
          properties: { power: { type: 'number' } },
          events: { alarm: { data: { type: 'number' } } },
        }),
        // 条件读取需要一条可读点位；请求体走 `eventOf` 之前先经过原文索引，
        // 这里手工构造一个保真标记，等价于从 HTTP 请求体解析出来的值。
        events: [{
          key: 'alarm',
          intervalMillis: 1000,
          condition: {
            propertyKey: 'power',
            operator: 'GREATER',
            value: rawJsonNumber('9007199254740993'),
          },
        }],
      })
      expect(saved.revision).toBe('4')
      // 库里的列是 JSON 文本；读回后标记被保真解析重建，序列化写出的原文仍是
      // 那个 19 位数字，不能是字符串，也不能是 `…992`。
      expect(JSON.stringify({ value: saved.configuration.events[0]?.condition?.value }))
        .toBe('{"value":9007199254740993}')
      const stored = fixture.raw.exec(
        `SELECT configuration FROM iot_interaction_binding WHERE id = ${EVENT_BINDING}`,
      )?.[0]?.values?.[0]?.[0]
      expect(String(stored)).toContain('"value":9007199254740993')
    })
  })

  test('停用草稿整段跳过协议码与地址检查（与 JVM 字节码同一条件）', async () => {
    await withFixture(async (fixture) => {
      const configuration = await roundTripConfiguration(fixture)
      // 同一个 `driverId` 但协议码不匹配，且地址是非法 Modbus 地址：
      // 装配停用时 JVM 在 `963..1001` 的条件里整段跳过，草稿仍可保存。
      const saved = await saveRoundTrip(fixture, {
        enabled: false,
        connections: [{ ...configuration.connections[0]!, protocolCode: 's7' }],
        properties: [{ ...configuration.properties[0]!, readAddress: 'holding-register:abc' }],
      })
      expect(saved.revision).toBe('4')
      expect(saved.configuration.enabled).toBe(false)
    })
  })

  describe('从别的设备拷贝落库（真 sql.js）', () => {
    /**
     * 这条用例是「拷贝 → 保存」的唯一端到端证据。
     *
     * 拷贝会把来源的交互节点 id 全部剥掉（它们是另一台设备的图节点），而保存期的
     * `compileAssemblyPlan()` 要求每条点位都有非空且互不重复的「属性实例标识」。
     * 修前拷贝不给新 id，于是应用看起来成功、点保存却以
     * 「属性实例标识不能为空或重复」整体回滚 —— 只有把两份代码真正接起来才看得见。
     */
    /**
     * 同型号两台设备：本设备已经套过产品模板（模型在、点位空），来源是另一个现场的
     * 同型号表。这是「从别的设备拷贝」的**主路径** —— 用户要抄的就是这批无前缀点位。
     *
     * 修前拷贝把「本设备已有模型」判成「已有本体」，来源的无前缀点位整段丢掉，
     * 摘要还写「拷贝成功」。这条用例把「拷贝结果真的能存进库」钉住。
     */
    test('同型号两台设备：无前缀点位随模型一起落库', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const before = await views.view('device', DEVICE, 7)
        const protocol = { driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }
        const { configuration: copied, summary } = planAssemblyCopy(
          {
            expectedRevision: '9',
            modelId: MODEL,
            productId: PRODUCT,
            components: [],
            connections: [{
              id: 'source-conn',
              name: 'B 柜',
              driverId: 'plc4x:modbus-tcp',
              protocolCode: 'modbus-tcp',
              connectionString: 'tcp://10.0.0.77:502',
              timeoutMillis: 5000,
              intervalMillis: 5000,
              enabled: true,
            }],
            properties: [{
              id: 'source-point', key: 'power', connectionId: 'source-conn',
              readAddress: '40003', scale: 1, offset: 0, quadratic: 0,
            }],
            actions: [],
            events: [],
            enabled: false,
            protocol,
            connectionId: 'source-conn',
            privateModel: null,
          } as never,
          // 本设备：同一版模型已选、连接也在，只是点位还空着。
          {
            ...before.configuration,
            modelId: MODEL,
            protocol: protocol as never,
            components: [],
            properties: [],
            actions: [],
            events: [],
            expectedRevision: before.revision,
          } as never,
          { coreIdentifiers: { properties: ['power'], actions: [], events: [] } },
        )
        // 判据不是「点了应用没报错」，而是「摘要说拷了 1 条、草稿里真的有」。
        expect(summary.core).toBe('merged')
        expect(summary.properties).toBe(1)
        expect(copied.properties.map((point) => point.key)).toEqual(['power'])

        const saved = await saveRoundTrip(fixture, {
          ...copied,
          expectedRevision: before.revision,
        })
        expect(saved.revision).toBe('4')
        const power = saved.configuration.properties.find((point) => point.key === 'power')
        expect(power?.readAddress).toBe('40003')
        expect(String(power?.id ?? '')).not.toMatch(/^draft:/)
      })
    })

    test('拷贝出来的点位带草稿标识，能直接通过保存链落库', async () => {
      await withFixture(async (fixture) => {
        const views = new AssemblyViewService(fixture.db)
        const before = await views.view('device', DEVICE, 7)
        const { configuration: copied } = planAssemblyCopy(
          {
            // 来源是一台「同型号、另一现场」的设备：连接端点不同、点位地址不同。
            expectedRevision: '9',
            modelId: MODEL,
            productId: PRODUCT,
            components: [],
            connections: [{
              id: 'source-conn',
              name: 'B 柜',
              driverId: 'plc4x:modbus-tcp',
              protocolCode: 'modbus-tcp',
              connectionString: 'tcp://10.0.0.77:502',
              timeoutMillis: 5000,
              intervalMillis: 5000,
              enabled: true,
            }],
            properties: [
              { id: 'source-point', key: 'power', connectionId: 'source-conn', readAddress: '40003', scale: 1, offset: 0, quadratic: 0 },
            ],
            actions: [],
            events: [],
            enabled: false,
            // 来源是一台**真能保存过**的设备：`connectionId` 非空就必然带协议
            // （保存期 `请先为本体选择协议` 挡掉其余形状）。夹具照着真实读侧的形状写，
            // 否则端到端用例会先撞上一个现场根本不会出现的状态。
            protocol: { driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp', properties: [] },
            connectionId: 'source-conn',
            privateModel: null,
          } as never,
          // 本设备是空白草稿：连本体模型都还没有。拷贝应当把模型与点位一起带过来。
          {
            ...before.configuration,
            modelId: null,
            connectionId: null,
            connections: [],
            properties: [],
            actions: [],
            events: [],
            expectedRevision: before.revision,
          } as never,
        )
        // 落地的只是草稿：保存仍然用本设备的 revision 做乐观锁。
        expect(copied.expectedRevision).toBe(before.revision)
        expect(copied.properties[0]?.key).toBe('power')
        expect(String(copied.properties[0]?.id ?? '')).toMatch(/^draft:copy:point:/)

        const saved = await saveRoundTrip(fixture, {
          ...copied,
          // 本夹具里来源协议与真实驱动目录一致，直接使用拷贝结果。
          expectedRevision: before.revision,
        })
        expect(saved.revision).toBe('4')
        const power = saved.configuration.properties.find((point) => point.key === 'power')
        expect(power?.readAddress).toBe('40003')
        // 回读拿到的是**新节点号**，不是草稿标识：说明写侧按 `draft:` 判了新建。
        expect(String(power?.id ?? '')).not.toMatch(/^draft:/)
      })
    })
  })

  test('无模型、无组件，点位/动作/事件全空 → 拒绝（JVM 最后一条守卫）', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        modelId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [],
      }))
      // Kotlin 字节码 `1671..1746`：`!enabled && properties.empty && actions.empty && events.empty`
      // 抛「请先配置物模型」；这条排在 enabled 可读点位检查之后。
      expect(message).toBe('请先配置物模型')
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  test('无模型、无组件、只有一条私有属性 → 允许保存（私有能力也算物模型）', async () => {
    await withFixture(async (fixture) => {
      // 修复前的分叉：`compileAssemblyPlan()` 把私有能力算进「配置了物模型」，
      // 保存侧的最后一条守卫却只数三类绑定 —— 于是一个只有私有属性的产品模板
      // 在计划编译放行后仍被「请先配置物模型」拒绝，且没有任何绑定可以补。
      const saved = await saveRoundTrip(fixture, {
        modelId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [],
        privateModel: JSON.stringify({ properties: { flow: { type: 'number' } } }),
      })
      expect(saved.revision).toBe('4')
      expect(JSON.parse(saved.configuration.privateModel ?? 'null')).toEqual({
        properties: { flow: { type: 'number' } },
      })
    })
  })

  test('私有片段是空对象 → 仍按「请先配置物模型」拒绝', async () => {
    await withFixture(async (fixture) => {
      const views = new AssemblyViewService(fixture.db)
      const message = await messageOf(() => saveRoundTrip(fixture, {
        modelId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [],
        privateModel: '{}',
      }))
      expect(message).toBe('请先配置物模型')
      expect((await views.view('device', DEVICE, 7)).revision).toBe('3')
    })
  })

  test('无模型、无组件、只带一条事件草稿 → 允许保存（Kotlin 的草稿分支）', async () => {
    await withFixture(async (fixture) => {
      const saved = await saveRoundTrip(fixture, {
        modelId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        // 草稿事件不要求连接与能力项；JVM 在这一支跳过 `reader.plan()`。
        events: [{
          key: 'draft.alarm',
          intervalMillis: 1000,
          condition: { propertyKey: 'power', operator: 'GREATER', value: 1 },
        }],
      })
      expect(saved.revision).toBe('4')
      expect(saved.configuration.events).toHaveLength(1)
      // 草稿不满足计划编译，但保存本身必须成功；`enabled` 仍为 false。
      expect(saved.configuration.enabled).toBe(false)
    })
  })

  test('无触发方式的事件仍可作为停用草稿保存（启用时才拦）', async () => {
    await withFixture(async (fixture) => {
      const saved = await saveRoundTrip(fixture, {
        modelId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [{ key: 'draft.orphan', intervalMillis: 1000 }],
      })
      expect(saved.revision).toBe('4')
      expect(saved.configuration.enabled).toBe(false)
      expect(saved.configuration.events[0]?.key).toBe('draft.orphan')
    })
  })
})

describe('请求体默认值：逐条对齐 JVM 的合成默认构造器', () => {
  const parse = (text: string) => receiveIndexedBody(text, 'application/json')

  test('事件缺 intervalMillis → 1000；显式 0 原样保留', () => {
    const { body, origin } = parse(JSON.stringify({
      events: [
        { key: 'a', subscription: { address: 'ns=2;s=A' } },
        { key: 'b', subscription: { address: 'ns=2;s=B' }, intervalMillis: 0 },
      ],
    }))
    const events = body.events as readonly unknown[]
    expect(eventOf(events[0], origin).intervalMillis).toBe(1000)
    expect(eventOf(events[1], origin).intervalMillis).toBe(0)
  })

  test('事件显式 99 / 86400001 原样保留（范围由计划编译判，不在反序列化阶段）', () => {
    const { body, origin } = parse(JSON.stringify({
      events: [
        { key: 'a', subscription: { address: 'x' }, intervalMillis: 99 },
        { key: 'b', subscription: { address: 'y' }, intervalMillis: 86_400_001 },
      ],
    }))
    const events = body.events as readonly unknown[]
    expect(eventOf(events[0], origin).intervalMillis).toBe(99)
    expect(eventOf(events[1], origin).intervalMillis).toBe(86_400_001)
  })

  test('事件类型缺省不凭空出键，显式列表按请求形状保留', () => {
    const { body, origin } = parse(JSON.stringify({
      events: [
        { key: 'legacy', subscription: { address: 'ns=2;s=Events' } },
        {
          key: 'typed',
          subscription: {
            address: 'ns=2;s=Events',
            eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
          },
        },
      ],
    }))
    const events = body.events as readonly unknown[]
    expect(eventOf(events[0], origin).subscription).toEqual({ address: 'ns=2;s=Events', fields: [] })
    expect(eventOf(events[1], origin).subscription).toEqual({
      address: 'ns=2;s=Events',
      fields: [],
      eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
    })
  })

  test('条件阈值是 19 位裸数字 → 保留原文，不退回舍入值', () => {
    // `JSON.parse('9007199254740993')` 会给出 `…992`；请求体的原文索引是唯一
    // 还能拿到真实阈值的入口。事件条件必须把原文带进后续保存与运行期比较，
    // 否则 `GREATER 9007199254740993` 会在 `…992` 与 `…993` 之间答错。
    const { body, origin } = parse(
      '{"events":[{"key":"e","intervalMillis":1000,"condition":{"propertyKey":"p","operator":"GREATER","value":9007199254740993}}]}',
    )
    const event = eventOf((body.events as readonly unknown[])[0], origin)
    const value = event.condition?.value
    // 标记在序列化时写回数字字面量，接口类型仍是数字而不是字符串。
    expect(JSON.stringify({ value })).toBe('{"value":9007199254740993}')
    expect(isFiniteDecimalValue(value)).toBe(true)
    // 边界语义按真实阈值判定：`…992` 不满足、`…993` 也不满足、`…994` 满足。
    const condition = { propertyKey: 'p', operator: 'GREATER', value }
    expect(conditionMatches(condition, 9_007_199_254_740_992)).toBe(false)
    expect(conditionMatches(condition, 9_007_199_254_740_993)).toBe(false)
    expect(conditionMatches(condition, 9_007_199_254_740_994)).toBe(true)
  })

  test('连接缺三个字段 → 5000 / 5000 / true；显式值覆盖默认', () => {
    const { body, origin } = parse(JSON.stringify({
      connections: [
        { name: 'A', driverId: 'plc4x:modbus-tcp', protocolCode: 'MODBUS_TCP', connectionString: 'tcp://a' },
        {
          name: 'B', driverId: 'plc4x:modbus-tcp', protocolCode: 'MODBUS_TCP',
          connectionString: 'tcp://b', timeoutMillis: 1000, intervalMillis: 2000, enabled: false,
        },
      ],
    }))
    const connections = body.connections as readonly unknown[]
    expect(connectionOf(connections[0], origin)).toMatchObject({
      timeoutMillis: 5000, intervalMillis: 5000, enabled: true,
    })
    expect(connectionOf(connections[1], origin)).toMatchObject({
      timeoutMillis: 1000, intervalMillis: 2000, enabled: false,
    })
  })
})
