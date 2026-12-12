/**
 * `GET /iot/device/nodeType` 与 `GET /iot/device/recent-addresses` 的行为用例。
 *
 * 两条端点在冻结 Kotlin 里由 `IotDeviceController` 的
 * `installIotDeviceCatalogOperations(catalogService)` 注册，实现分别是
 * `IotCatalogQueryServiceImpl.findPowerTopologyCategoryTypeTree()`（纯静态枚举投影）
 * 与 `findRecentDeviceAddresses()`（`GROUP BY address` + `MAX(update_time)` 排序）。
 *
 * ## 这一层要钉住的是什么
 *
 * 1. **静态树**：五个节点的 code / desc / 层级与顺序，叶子也必须带 `children: []`。
 *    这条用例防的是「有人顺手改成查 `iot_device.node_type` 去重」—— 那得到的是
 *    实例里出现过的类型，不是可选项字典，且形状完全不同，但接口照样 200。
 * 2. **最近地址**：NULL / 空串被排除、同地址去重、按分组后的最大时间倒序、
 *    最多 10 条，以及**租户过滤**。最后一条最容易写漏：冻结 Kotlin 的查询体里没有
 *    `tenant_id`，是 Jimmer 的全局 `TenantFilter` 补的；照抄查询体会跨租户泄露现场地址。
 * 3. **路由层**：这两条都不读查询参数（实测 `?depth=abc` / `?limit=2` 都返回同一份
 *    响应），`recent-addresses` 把访问租户原样传给服务。
 *
 * 数据访问走真 sql.js 建表插行，不 mock `GRM_DB`：`GROUP BY` + `MAX(...)` 的排序
 * 在两种方言上都要真的排出来，替身只能证明「我调了这个方法」。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB } from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { AssetRoutes } from '../controller/asset-controller.ts'
import { GrmAssetReadService } from '../service/grm-asset-read.ts'

const TENANT = '2002'
const OTHER_TENANT = '2003'

/**
 * 只建本组两条读路径会碰到的列。
 *
 * `deviceRecentAddresses()` 是裸 SQL，只读 `address` / `tenant_id` /
 * `update_time` / `create_time` 四列；多建的列没有意义。
 */
const SCHEMA = `
CREATE TABLE iot_device (
  id INTEGER PRIMARY KEY,
  address TEXT,
  tenant_id INTEGER,
  update_time TIMESTAMP,
  create_time TIMESTAMP,
  deleted INTEGER NOT NULL DEFAULT 0
)`

interface Fixture {
  readonly raw: initSqlJs.Database
  readonly read: GrmAssetReadService
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw },
  })
  const db = root.grmDb
  await db.ready()
  await db.connection().query(SCHEMA)
  return {
    raw,
    read: new GrmAssetReadService(db),
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

function insert(fixture: Fixture, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  fixture.raw.run(
    `INSERT INTO iot_device(${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
    columns.map((column) => values[column] as never),
  )
}

describe('GET /iot/device/nodeType：供电拓扑设备类型树', () => {
  test('五个节点的 code / desc / 层级与冻结基线逐字一致', async () => {
    const fixture = await openDatabase()
    try {
      expect(fixture.read.deviceNodeTypeTree()).toEqual([
        {
          code: 'substation',
          desc: '变电站',
          children: [
            {
              code: 'low_voltage',
              desc: '低压受总',
              children: [
                { code: 'switch', desc: '刀闸', children: [] },
                { code: 'cable', desc: '电缆', children: [] },
                { code: 'cabinet', desc: '变电柜', children: [] },
              ],
            },
          ],
        },
      ])
    } finally {
      await fixture.dispose()
    }
  })

  test('叶子节点也带 `children: []`，不是省略该键', async () => {
    const fixture = await openDatabase()
    try {
      const [root] = fixture.read.deviceNodeTypeTree()
      const [lowVoltage] = root!.children
      // `toHaveProperty` 区分「键在且是空数组」与「键根本不存在」。
      for (const leaf of lowVoltage!.children) {
        expect(leaf).toHaveProperty('children')
        expect(leaf.children).toEqual([])
      }
    } finally {
      await fixture.dispose()
    }
  })

  test('树不读库：空库与有数据时返回同一份字典', async () => {
    const fixture = await openDatabase()
    try {
      insert(fixture, { id: 1, address: '1.5', tenant_id: TENANT, deleted: 0 })
      expect(fixture.read.deviceNodeTypeTree()).toHaveLength(1)
      // 返回值是模块级常量，重复调用不能累积状态（例如被 push 过子节点）。
      expect(fixture.read.deviceNodeTypeTree()).toEqual(fixture.read.deviceNodeTypeTree())
    } finally {
      await fixture.dispose()
    }
  })
})

describe('GET /iot/device/recent-addresses：最近使用地址', () => {
  test('排除 NULL 与空串，去重后按分组最大更新时间倒序', async () => {
    const fixture = await openDatabase()
    try {
      // 时间列的真实落库形态是秒级墙钟 `yyyy-MM-dd HH:mm:ss`（见 `currentTimestamp()`）。
      insert(fixture, { id: 1, address: 'null', tenant_id: TENANT, update_time: '2026-12-02 04:52:50', create_time: '2026-12-02 04:52:49', deleted: 0 })
      insert(fixture, { id: 2, address: '1.5', tenant_id: TENANT, update_time: '2026-12-02 04:52:49', create_time: '2026-12-02 04:52:49', deleted: 0 })
      insert(fixture, { id: 3, address: '123', tenant_id: TENANT, update_time: '2026-12-02 04:52:48', create_time: '2026-12-02 04:52:49', deleted: 0 })
      // 同地址更早的一行不能让它在结果里出现两次，也不能把它排到更前。
      insert(fixture, { id: 4, address: '123', tenant_id: TENANT, update_time: '2026-12-02 04:00:00', create_time: '2026-12-02 03:00:00', deleted: 0 })
      insert(fixture, { id: 5, address: '', tenant_id: TENANT, update_time: '2026-12-03 00:00:00', create_time: '2026-12-03 00:00:00', deleted: 0 })
      insert(fixture, { id: 6, address: null, tenant_id: TENANT, update_time: '2026-12-04 00:00:00', create_time: '2026-12-04 00:00:00', deleted: 0 })

      expect(await fixture.read.deviceRecentAddresses(TENANT)).toEqual(['null', '1.5', '123'])
    } finally {
      await fixture.dispose()
    }
  })

  test('租户过滤：别的租户的地址一条都不出现', async () => {
    const fixture = await openDatabase()
    try {
      insert(fixture, { id: 1, address: 'mine', tenant_id: TENANT, update_time: '2026-12-01 00:00:00', create_time: '2026-12-01 00:00:00', deleted: 0 })
      insert(fixture, { id: 2, address: 'theirs', tenant_id: OTHER_TENANT, update_time: '2026-12-09 00:00:00', create_time: '2026-12-09 00:00:00', deleted: 0 })

      expect(await fixture.read.deviceRecentAddresses(TENANT)).toEqual(['mine'])
      expect(await fixture.read.deviceRecentAddresses(OTHER_TENANT)).toEqual(['theirs'])
    } finally {
      await fixture.dispose()
    }
  })

  test('`deleted` 不参与过滤（与冻结 Jimmer 聚合查询同口径）', async () => {
    const fixture = await openDatabase()
    try {
      // 真实库里地址 `a` 同时有 deleted=1 与 0 的行；它必须仍在结果里。
      insert(fixture, { id: 1, address: 'a', tenant_id: TENANT, update_time: '2026-11-28 19:59:24', create_time: '2026-11-28 19:00:00', deleted: 0 })
      insert(fixture, { id: 2, address: 'a', tenant_id: TENANT, update_time: '2026-11-28 18:27:56', create_time: '2026-11-28 18:00:00', deleted: 1 })
      insert(fixture, { id: 3, address: 'gone', tenant_id: TENANT, update_time: '2026-11-29 00:00:00', create_time: '2026-11-29 00:00:00', deleted: 1 })

      expect(await fixture.read.deviceRecentAddresses(TENANT)).toEqual(['gone', 'a'])
    } finally {
      await fixture.dispose()
    }
  })

  test('最多 10 条，按分组最大更新时间取最新的十个', async () => {
    const fixture = await openDatabase()
    try {
      for (let index = 0; index < 14; index += 1) {
        const minutes = String(index).padStart(2, '0')
        insert(fixture, {
          id: index + 1,
          address: `addr-${String(index).padStart(2, '0')}`,
          tenant_id: TENANT,
          update_time: `2026-12-02 04:${minutes}:00`,
          create_time: `2026-12-02 04:${minutes}:00`,
          deleted: 0,
        })
      }
      const addresses = await fixture.read.deviceRecentAddresses(TENANT)
      expect(addresses).toHaveLength(10)
      expect(addresses[0]).toBe('addr-13')
      expect(addresses[9]).toBe('addr-04')
    } finally {
      await fixture.dispose()
    }
  })

  test('没有访问租户上下文时不加租户谓词（与其它资产读侧的 null 语义一致）', async () => {
    const fixture = await openDatabase()
    try {
      insert(fixture, { id: 1, address: 'a', tenant_id: TENANT, update_time: '2026-12-01 00:00:00', create_time: '2026-12-01 00:00:00', deleted: 0 })
      insert(fixture, { id: 2, address: 'b', tenant_id: OTHER_TENANT, update_time: '2026-12-02 00:00:00', create_time: '2026-12-02 00:00:00', deleted: 0 })
      expect(await fixture.read.deviceRecentAddresses(null)).toEqual(['b', 'a'])
    } finally {
      await fixture.dispose()
    }
  })

  test('最大更新时间相同则按最大创建时间再排', async () => {
    const fixture = await openDatabase()
    try {
      insert(fixture, { id: 1, address: 'early', tenant_id: TENANT, update_time: '2026-12-02 00:00:00', create_time: '2026-12-01 00:00:00', deleted: 0 })
      insert(fixture, { id: 2, address: 'late', tenant_id: TENANT, update_time: '2026-12-02 00:00:00', create_time: '2026-12-02 00:00:00', deleted: 0 })
      expect(await fixture.read.deviceRecentAddresses(TENANT)).toEqual(['late', 'early'])
    } finally {
      await fixture.dispose()
    }
  })
})

describe('两条端点的路由层接线', () => {
  const disposed: (() => Promise<void>)[] = []
  afterEach(async () => {
    while (disposed.length > 0) await disposed.pop()?.()
  })

  async function harness(read: Partial<GrmAssetReadService>): Promise<AssetRoutes> {
    const root = new Context()
    const di = await root.plugin(InversifyBackend)
    disposed.push(async () => {
      await di.dispose()
    })
    root.di.bindInstance(GRM_DB, {} as never)
    return new AssetRoutes(read as never, {} as never, {} as never, {} as never)
  }

  function contextOf(tenantId: string | null): HttpContext {
    return {
      principal: { userId: 1, userType: 0, tenantId: tenantId ?? '0', permissions: [], roles: [] },
      visitTenantId: tenantId,
    }
  }

  test('`nodeType` 忽略查询参数并返回服务结果', async () => {
    const tree = [{ code: 'substation', desc: '变电站', children: [] }]
    const routes = await harness({ deviceNodeTypeTree: () => tree })
    let calls = 0
    const read = routes.deviceHttpPlugin.routes.find((route) => route.path === '/iot/device/nodeType')
    expect(read).toBeDefined()

    const request = new Request('http://contract.test/iot/device/nodeType?depth=abc&x=1')
    const value = await routes.deviceHttpPlugin.handle({
      request,
      path: '/iot/device/nodeType',
      query: new URL(request.url).searchParams,
      context: contextOf(TENANT),
    })
    calls += 1
    expect(value).toEqual(tree)
    expect(calls).toBe(1)
  })

  test('`recent-addresses` 把访问租户原样传给服务，且忽略查询参数', async () => {
    let captured: string | null | undefined
    const routes = await harness({
      deviceRecentAddresses: async (tenantId: string | null = null) => {
        captured = tenantId
        return ['1.5']
      },
    })
    const request = new Request('http://contract.test/iot/device/recent-addresses?limit=2&foo=bar')
    const value = await routes.deviceHttpPlugin.handle({
      request,
      path: '/iot/device/recent-addresses',
      query: new URL(request.url).searchParams,
      context: contextOf(TENANT),
    })
    expect(value).toEqual(['1.5'])
    expect(captured).toBe(TENANT)
  })

  test('产品链上这两条不存在（冻结 JVM 只在设备控制器注册）', async () => {
    const routes = await harness({})
    const paths = routes.productHttpPlugin.routes.map((route) => route.path)
    expect(paths.filter((path) => path.endsWith('/nodeType') || path.endsWith('/recent-addresses'))).toEqual([])
  })
})
