/**
 * `BindingWriteService.delete` 的**幂等性**与 `findById` 的 `deleted = 0`。
 *
 * ## 这一组守的是同一个根因的两副面孔
 *
 * 两条缺陷都出在「预查没带逻辑删除条件」上，而它们在响应上的症状完全不同 ——
 * 一条是**幂等性**丢了，另一条是**写到读不出来的数据上**：
 *
 * | 请求 | 修前 | JVM 实测（`:48098`） |
 * | --- | --- | --- |
 * | `DELETE ?id=存在` | `{"data":null}` | `{"data":true}` |
 * | `DELETE ?id=不存在` | `{"data":null}` | `{"data":false}` |
 * | `DELETE ?id=已删过` | `{"data":null}` | `{"data":false}` |
 * | `PUT /update` 命中**已删行** | 200 `{"data":null}`，库里**被改** | 404（行当不存在） |
 *
 * 第四行是最贵的一种：改成功了，但所有读路径都看不到它。Jimmer 的
 * `@LogicalDeleted` 给每一条实体读自动补「未删除」谓词，手写 `UPDATE` 不会。
 *
 * ## 为什么 `delete` 不回 404
 *
 * 删一个已经不在的东西是**幂等**操作：第二次回 `false` 而不是 `404`。这条与
 * `update` 的处置相反（那边行不在就是 `404 绑定不存在`）—— 不是不一致，
 * 是 Kotlin 两处本来就这么写。
 *
 * ## 为什么这组不碰 PG
 *
 * `deleted` 是普通 INTEGER 列，两种方言语义相同；`configuration` 的 jsonb 形态
 * 分叉由 `binding-write-update.test.ts` 单独守。这里只需要一个能跑
 * `UPDATE … WHERE deleted = 0` 的真引擎，sql.js 足够，且不需要 PG 环境。
 */
import initSqlJs from 'sql.js'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import { BindingWriteService } from '../service/binding-write-service.ts'
import { IngestionRoutes } from '../controller/ingestion-controller.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../entities.ts'
import { IOT_DEVICE_ENTITIES } from '../../../iot-device/backend/entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/** 两张绑定表，列形状照 PG 最终态。 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_driver_binding (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL, capability_key TEXT, capability_version TEXT,
    configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_binding (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL, connection_binding_id INTEGER,
    capability_key TEXT, capability_version TEXT, configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, name TEXT, deleted INTEGER NOT NULL,
    description TEXT, identifier TEXT NOT NULL, type TEXT NOT NULL, access_mode TEXT,
    data_type TEXT, unit TEXT, event_spec TEXT, service_spec TEXT, property_spec TEXT, protocol_spec TEXT
  )`,
]

const TENANT = 2002

interface Fixture {
  readonly raw: initSqlJs.Database
  readonly db: Db
  readonly service: BindingWriteService
  dispose(): Promise<void>
}

let fixture: Fixture | undefined

function insert(table: string, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(',')
  fixture!.raw.run(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column] as never),
  )
}

/** 读回一整行（`deleted` / `status` / `capability_version` 这些判据都在这一条里看）。 */
function rowOf(table: string, id: string): Record<string, unknown> | undefined {
  const result = fixture!.raw.exec(`SELECT * FROM ${table} WHERE id = ${id}`)
  if (result.length === 0 || result[0]!.values.length === 0) return undefined
  const columns = result[0]!.columns
  const values = result[0]!.values[0]!
  return Object.fromEntries(columns.map((column, index) => [column, values[index]]))
}

/** 清空两张表 —— 每条用例自己造它需要的行，互不影响。 */
function clear(): void {
  fixture!.raw.run('DELETE FROM iot_driver_binding')
  fixture!.raw.run('DELETE FROM iot_thing_binding')
}

beforeAll(async () => {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-binding-write-delete-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑第一条语句，其余静默丢弃 —— 必须逐条执行。
  for (const statement of SCHEMA) await db.connection().query(statement)
  raw.run(`INSERT INTO iot_thing_model(id, create_time, deleted, identifier, type)
           VALUES (770001, '2026-11-01 00:00:00', 0, 'probe', 'PROPERTY')`)
  fixture = { raw, db, service: new BindingWriteService(db), dispose: async () => { await fiber.dispose() } }
})

beforeEach(() => {
  clear()
})

afterAll(async () => {
  await fixture?.dispose()
})

describe('delete 的返回值：true / false / false（幂等三连）', () => {
  test('driver-binding：第一次 true，第二次与不存在都是 false', async () => {
    insert('iot_driver_binding', {
      id: 880001, create_time: '2026-11-30 00:00:00', tenant_id: TENANT, deleted: 0,
      status: 1, owner_node_id: 5, capability_key: 'k', configuration: '{}',
    })
    const service = fixture!.service
    // 修前这三条都是 `undefined`（`Promise<void>`），信封层把它序列化成 `null` ——
    // 于是「删掉了」与「本来就没有」在回包上完全同形。
    expect(await service.delete('connection', '880001', TENANT)).toBe(true)
    expect(await service.delete('connection', '880001', TENANT)).toBe(false)
    expect(await service.delete('connection', '899999', TENANT)).toBe(false)
    // 逻辑删：行还在，`deleted = 1`。
    expect(rowOf('iot_driver_binding', '880001')?.deleted).toBe(1)
  })

  test('thing-binding：同上', async () => {
    insert('iot_thing_binding', {
      id: 880002, create_time: '2026-11-30 00:00:00', tenant_id: TENANT, deleted: 0,
      status: 1, owner_node_id: 6, thing_model_id: 770001, configuration: '{}',
    })
    const service = fixture!.service
    expect(await service.delete('thing', '880002', TENANT)).toBe(true)
    expect(await service.delete('thing', '880002', TENANT)).toBe(false)
    expect(rowOf('iot_thing_binding', '880002')?.deleted).toBe(1)
  })

  /**
   * 并发双击：两次 `findById` 都读到活行，第一个删成功、第二个 `UPDATE` 命中 0 行。
   *
   * ## 为什么这一格必须用假连接
   *
   * 顺序重放**造不出**这个状态：`findById` 带了 `deleted = 0` 之后，第二次删除
   * 在预查就早退，走不到 `UPDATE`。于是 `removed > 0` 与 `row !== null` 在顺序
   * 重放下给出同一个答案 —— 变异掉 `removed > 0`（改成恒回 `true`）时，
   * 上面三条用例**全绿**（已实测）。
   *
   * 但并发下两者分叉：两个请求的预查都发生在任一方提交之前，于是都看到
   * `deleted = 0`。`UPDATE … WHERE id = ? AND deleted = 0` 是**唯一**能区分
   * 「我删到了」与「别人先删了」的地方，它回来 0 行。
   *
   * JVM 侧同一场景也回 `false`（Jimmer 的删除按受影响行数判）。
   */
  test('并发：预查读到活行但 UPDATE 命中 0 行 ⇒ false（不是 true）', async () => {
    const captured: { fields?: Record<string, unknown> } = {}
    const db = {
      transaction: async <T>(fn: (session: unknown) => Promise<T>): Promise<T> => fn({}),
      queriesIn: () => ({
        // 预查看到的是**别人还没删之前**的那一行。
        list: async () => [{
          id: '880021', tenantId: TENANT, status: 1, ownerNodeId: '11',
          capabilityKey: null, capabilityVersion: null, configuration: '{}',
        }],
      }),
      updatesIn: () => ({
        where: (condition: unknown) => {
          // 断言条件里两道谓词都在：只按 id 删会让「已删过的行」被再删一次
          // （仍是 deleted = 1，看不出差别），而 `removed` 会恒回 1。
          expect(condition).toEqual({ id: '880021', deleted: 0 })
          return {
            set: async (fields: Record<string, unknown>) => {
              captured.fields = fields
              return 0
            },
          }
        },
      }),
    }
    const service = new BindingWriteService(db as never)
    expect(await service.delete('connection', '880021', TENANT)).toBe(false)
    // SET 仍然发出去过（那一行在 SQL 眼里是被判过的），只是命中 0 行。
    expect(captured.fields?.deleted).toBe(1)
  })

  test('别的租户的行：403，且一行没删', async () => {
    insert('iot_driver_binding', {
      id: 880003, create_time: '2026-11-30 00:00:00', tenant_id: 3000, deleted: 0,
      status: 1, owner_node_id: 7, configuration: '{}',
    })
    // 修前这里也是 403 —— 但那条路径走的是「`findById` 命中」之后的分支，
    // 与本组其它三条不同，所以单独钉一格，防止 `visible()` 被顺手改掉。
    await expect(fixture!.service.delete('connection', '880003', TENANT))
      .rejects.toThrow('绑定不属于当前租户')
    expect(rowOf('iot_driver_binding', '880003')?.deleted).toBe(0)
  })
})

describe('findById 带 deleted = 0：update 不能写到已删行上', () => {
  /**
   * 行不在（含已删）⇒ `0`，**不是** 404。
   *
   * 真库实测（`:48098`，body 带齐五种字段）：
   *
   * | 库里的那一行 | JVM |
   * | --- | --- |
   * | 活行 | `200 {"data":1}` |
   * | 不存在 | `200 {"data":0}` |
   * | 已逻辑删除 | `200 {"data":0}` |
   *
   * Kotlin 走 `PersistentCrudOperations.update()`：没命中是**正常结果**，回 0。
   * 修前这里抛 404 —— 照着 REST 直觉写的，而它与前端判「这一行还在不在」的方式
   * 对不上（刚被别人删掉、我又点了保存那一格）。
   */
  test('update 命中已删行 ⇒ 回 0，且库里那一列不变', async () => {
    insert('iot_driver_binding', {
      id: 880011, create_time: '2026-11-30 00:00:00', tenant_id: TENANT, deleted: 0,
      status: 1, owner_node_id: 8, capability_key: 'ck',
      capability_version: '1.0.0', configuration: '{"a":1}',
    })
    const service = fixture!.service
    await service.delete('connection', '880011', TENANT)

    // 修前：200 且把 `capability_version` 改成 `ZZZ9` —— 写进去了，
    // 但所有读路径（`page` / `get` / 又一次 `delete`）都看不到那一行。
    expect(await service.update('connection', { id: '880011', capabilityVersion: 'ZZZ9' }, TENANT)).toBe(0)
    const row = rowOf('iot_driver_binding', '880011')!
    // 两条判据缺一不可：受影响行数对（0）**且**库没变。只断言第一条的话，
    // 「先写了再回 0」这种实现也能过 —— 而它比不写更难查。
    expect(row.capability_version).toBe('1.0.0')
    expect(row.deleted).toBe(1)
  })

  test('update 不存在的 id ⇒ 回 0（不是 404）', async () => {
    expect(await fixture!.service.update('connection', { id: '899999', ownerNodeId: '9' }, TENANT)).toBe(0)
    expect(await fixture!.service.update('thing', { id: '899999', ownerNodeId: '9', thingModelId: '770001' }, TENANT)).toBe(0)
  })

  test('thing-binding：已删行同上', async () => {
    insert('iot_thing_binding', {
      id: 880012, create_time: '2026-11-30 00:00:00', tenant_id: TENANT, deleted: 0,
      status: 1, owner_node_id: 9, thing_model_id: 770001,
      capability_version: '1.0.0', configuration: '{}',
    })
    const service = fixture!.service
    await service.delete('thing', '880012', TENANT)
    expect(await service.update('thing', { id: '880012', capabilityVersion: 'ZZZ9' }, TENANT)).toBe(0)
    expect(rowOf('iot_thing_binding', '880012')?.capability_version).toBe('1.0.0')
  })

  test('未删行照常能改并回 1（`deleted = 0` 不是把 update 拦死）', async () => {
    insert('iot_driver_binding', {
      id: 880013, create_time: '2026-11-30 00:00:00', tenant_id: TENANT, deleted: 0,
      status: 1, owner_node_id: 10, capability_key: 'ck',
      capability_version: '1.0.0', configuration: '{"a":1}',
    })
    expect(await fixture!.service.update('connection', { id: '880013', capabilityVersion: '1.1.0' }, TENANT)).toBe(1)
    // 反面对照：加条件之后**活行**必须仍然改得动。只钉「已删行改不动」的话，
    // 把整条 update 写成恒失败（比如条件写成 `deleted = 1`）也能让用例全绿。
    expect(rowOf('iot_driver_binding', '880013')?.capability_version).toBe('1.1.0')
  })

  test('别的租户的行 ⇒ 403（鉴权层，与「行不在」是两回事）', async () => {
    insert('iot_driver_binding', {
      id: 880014, create_time: '2026-11-30 00:00:00', tenant_id: 3000, deleted: 0,
      status: 1, owner_node_id: 12, capability_key: 'ck', configuration: '{}',
    })
    // 实测：用 `tenant-id: 3000` 改 2002 的行得到 `403 您无权访问该租户的数据`。
    // 这一档**不能**退化成「回 0」—— 它表示「你不该碰」，而不是「它不在」。
    await expect(fixture!.service.update('connection', { id: '880014', capabilityVersion: 'x' }, TENANT))
      .rejects.toThrow('绑定不属于当前租户')
    expect(rowOf('iot_driver_binding', '880014')?.capability_version).toBeNull()
  })
})

/**
 * `DELETE /iot/{driver,thing}-binding/delete` 的 `?id=` 判据 —— 两档文案 + 一个正常值。
 *
 * ## 为什么这一组不走 `BindingWriteService`，而走 `routeApp.handle`
 *
 * 三档里有**两档**在服务之前就失败了（参数解析），服务根本不被调用。只测服务等于
 * 测不到它们；而这三档正是修前合在一起的那一格：
 *
 * | 请求 | 修前 TS | JVM（`:48098` 实测） |
 * | --- | --- | --- |
 * | 不带 `id` | 400 `缺少 id` | 400 `请求参数 id 不能为空` |
 * | `?id=`（空串） | 400 `缺少 id` | 400 `请求参数 id 格式错误` |
 * | `?id=abc` / `1.0` / 越 int64 | 400 `缺少 id` | 400 `请求参数 id 格式错误` |
 * | `?id=1&id=2`（重复键） | 400 `缺少 id` | 400 `请求参数 id 格式错误` |
 *
 * 合成一句的代价是「原因消失」：前端的两种提示（"你拼错了 URL" 与 "你没选行"）
 * 在服务端变成同一句话。而 `legacyIdentifier` + `legacySingleParameter` 这两个
 * 共享函数**本来**就是干这件事的 —— 全仓其余二十来个 `get?id=` 端点都走它们。
 *
 * ## `%2B16` 那一格守的是「回的是十进制串而非原文」
 *
 * `legacyIdentifier` 收 `+16` 回 `16`（Kotlin 的 `String.toLong()` 同口径）。直接
 * 透传原文会让等值比较查不到那一行 —— 回 `false` 而不是 `true`，不报错。
 */
describe('`?id=` 的三档判据（走 RouteApp，不经服务）', () => {
  /** 记一次「服务被调到了」，用来证明前两档在服务之前就失败。 */
  interface Calls { readonly ids: string[] }

  function routesOf(calls: Calls): IngestionRoutes {
    // 只实现本组会用到的两个成员：`delete` 与 `page`。前者记下拿到的 id，
    // 后者永不被调用（写成抛错 —— 如果哪天 delete 路径开始读分页，会立刻红）。
    const writes = {
      delete: async (_kind: string, id: string) => { calls.ids.push(id); return true },
    }
    const bindings = {
      driverPage: async () => { throw new Error('本组不该走分页读') },
      thingPage: async () => { throw new Error('本组不该走分页读') },
    }
    return new IngestionRoutes(bindings as never, writes as never)
  }

  async function call(routes: IngestionRoutes, query: string): Promise<unknown> {
    const path = '/iot/driver-binding/delete'
    const request = new Request(`http://route.test${path}${query}`, { method: 'DELETE' })
    return routes.driverBindingRouteApp.handle({
      request,
      path,
      query: new URLSearchParams(query.replace(/^\?/, '')),
      context: { principal: { userId: 1, tenantId: TENANT }, visitTenantId: TENANT } as never,
    })
  }

  async function messageOf(routes: IngestionRoutes, query: string): Promise<string> {
    const caught = await call(routes, query).catch((error: unknown) => error)
    if (!isPlatformError(caught)) throw new Error(`期待平台错误，实际是：${String(caught)}`)
    return caught.message
  }

  test('不带 id → 请求参数 id 不能为空（且服务没被调到）', async () => {
    const calls: Calls = { ids: [] }
    expect(await messageOf(routesOf(calls), '')).toBe('请求参数 id 不能为空')
    expect(calls.ids).toEqual([])
  })

  test('空串 → 请求参数 id 格式错误（不是「不能为空」）', async () => {
    const calls: Calls = { ids: [] }
    expect(await messageOf(routesOf(calls), '?id=')).toBe('请求参数 id 格式错误')
    expect(calls.ids).toEqual([])
  })

  test('abc / 1.0 / 越 int64 / 重复键 → 同一句格式错误', async () => {
    for (const query of ['?id=abc', '?id=1.0', '?id=9223372036854775808', '?id=1&id=2']) {
      const calls: Calls = { ids: [] }
      expect(await messageOf(routesOf(calls), query)).toBe('请求参数 id 格式错误')
      expect(calls.ids).toEqual([])
    }
  })

  test('合法 id 送到服务；`+16` 归一成 `16`', async () => {
    for (const [query, expected] of [['?id=880001', '880001'], ['?id=%2B16', '16']] as const) {
      const calls: Calls = { ids: [] }
      expect(await call(routesOf(calls), query)).toBe(true)
      // 第二格是关键：透传原文的话服务拿到 `+16`，等值比较查不到那一行。
      expect(calls.ids).toEqual([expected])
    }
  })

  test('十进制串透传，不经 Number（19 位主键不丢精度）', async () => {
    const calls: Calls = { ids: [] }
    await call(routesOf(calls), '?id=2126533990740086784')
    expect(calls.ids).toEqual(['2126533990740086784'])
  })
})
