import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import {
  AreaService,
  areaRouteModule,
  type AreaApi,
  type AreaDbConnection,
  type AreaNode,
} from '../backend/index.ts'
import { NOT_HANDLED, type LegacyRouteRequest } from '@zjarlin/system-api/shared'
import { Area } from '@zjarlin/entity-model/backend'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'

/**
 * 真 sql.js 连接上的夹具。
 *
 * 为什么要真库而不是「记录式假连接」：上一版记录 SQL 文本再断言它等于自己，
 * 那种测试在**换成 ORM 之后整段失效**（不再有手写 SQL 可断言），而它本来也拦不住
 * 真正的缺陷（列名写错、`parentId` 映射错、`select` 带上了不存在的列）。
 * 现在断言的是**行为**：树形状、编号字符串化、`0` 号节点的根语义、环校验不写库。
 *
 * `system_area` 的建表语句逐字对齐 `V20260926_110001__system_area_baseline.sql`：
 * 只有 `id / create_time / update_time / updater / creator / name / type / parent_id`。
 * 夹具**不**补 `create_time` 等列以外的东西 —— 正是「只选四列」这条要证明的事。
 */
const SCHEMA = `
CREATE TABLE system_area (
  id INTEGER PRIMARY KEY,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  name TEXT,
  type INTEGER NOT NULL,
  parent_id INTEGER
);
`

async function openDb(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  await db.setEntities([Area])
  // 故意返回**真实** `DbConnection`（而不是 `AreaDbConnection`）：夹具要 `close()`
  // 与 `setEntities()`，而 service 只要那三项。这同时是一条编译期证据 ——
  // `AreaService` 的入参是 `Pick<DbConnection, ...>`，真连接必须能传进去。
  return db
}

const CATALOG: readonly (readonly [number, number | null, string, number?])[] = [
  [0, null, '全球', 0],
  [1, 0, '中国'],
  [11, 1, '北京市'],
  [2, 0, '蒙古'],
]

async function seeded(): Promise<DbConnection> {
  const db = await openDb()
  for (const [id, parentId, name, type] of CATALOG) {
    const conn = db as unknown as { query(text: string, params?: readonly unknown[]): Promise<unknown> }
    await conn.query(
      'INSERT INTO system_area (id, create_time, name, type, parent_id) VALUES (?, ?, ?, ?, ?)',
      [id, '2026-11-24 10:00:00', name, type ?? 1, parentId],
    )
  }
  return db
}

describe('AreaService 读取', () => {
  test('树只映射真实存在的四列，不依赖 create_time', async () => {
    const db = await seeded()
    try {
      const tree = await new AreaService(db).tree()
      // `id = 0` 是真实节点时它就是根，国家只挂在它下面（不再按 Kotlin 的
      // 「parentId == 0 = 无父级」把每个国家额外提到顶层重新列一遍）。
      expect(tree.map((item) => item.id)).toEqual(['0'])
      expect(tree[0]?.children.map((item) => item.id)).toEqual(['1', '2'])
    } finally {
      await db.close()
    }
  })

  test('get-by-ip 把 ip 当编号查名，查不到返回 null', async () => {
    const db = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.nameByIp('11')).toBe('北京市')
      expect(await area.nameByIp('1101')).toBeNull()
    } finally {
      await db.close()
    }
  })

  test('面包屑返回 Kotlin 同形的三个字段', async () => {
    const db = await seeded()
    try {
      const breadcrumb = await new AreaService(db).breadcrumb('11')
      expect(breadcrumb.nodeId).toBe('11')
      expect(breadcrumb.nodes.map((item) => item.id)).toEqual(['0', '1', '11'])
      expect(breadcrumb.breadcrumbText).toBe('全球 / 中国 / 北京市')
    } finally {
      await db.close()
    }
  })

  test('id 与 parentId 一律是十进制字符串', async () => {
    const db = await seeded()
    try {
      const node: AreaNode | undefined = (await new AreaService(db).tree())[0]
      expect(node?.id).toBe('0')
      expect(typeof node?.id).toBe('string')
      const child = node?.children[0]
      expect(typeof child?.id).toBe('string')
      expect(typeof child?.parentId).toBe('string')
    } finally {
      await db.close()
    }
  })

  test('keyword 命中时保留祖先链', async () => {
    const db = await seeded()
    try {
      const tree = await new AreaService(db).tree('北京')
      expect(tree.map((item) => item.id)).toEqual(['0'])
      expect(tree[0]?.children[0]?.children.map((item) => item.id)).toEqual(['11'])
    } finally {
      await db.close()
    }
  })
})

describe('AreaService 写入', () => {
  test('change-parent 写父级，parentId 0 写成 NULL', async () => {
    const db = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.changeParent({ nodeId: '11', parentId: '0' })).toBe(true)
      const row = await db.manager().getRepository('Area').findOne({
        select: ['parentId'],
        where: { id: 11 },
      })
      // 「0 = 无父级」的既有语义：写进去的是 NULL，不是 0。
      expect(row?.parentId ?? null).toBeNull()
    } finally {
      await db.close()
    }
  })

  test('change-parent 拒绝成环，且不写库', async () => {
    const db = await seeded()
    try {
      const area = new AreaService(db)
      await expect(area.changeParent({ nodeId: '0', parentId: '11' }))
        .rejects.toThrow('不能设置自己的子节点为父节点')
      const row = await db.manager().getRepository('Area').findOne({
        select: ['parentId'],
        where: { id: 0 },
      })
      expect(row?.parentId ?? null).toBeNull()
    } finally {
      await db.close()
    }
  })

  test('change-parent 拒绝把不存在的节点设成父级', async () => {
    const db = await seeded()
    try {
      await expect(new AreaService(db).changeParent({ nodeId: '11', parentId: '999' }))
        .rejects.toThrow('树节点不存在: 999')
    } finally {
      await db.close()
    }
  })

  test('move inner 复用 changeParent，真写库', async () => {
    const db = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.move({ sourceId: '11', targetId: '2', dropType: 'inner' })).toBe(true)
      const row = await db.manager().getRepository('Area').findOne({
        select: ['parentId'],
        where: { id: 11 },
      })
      expect(row?.parentId).toBe(2)
    } finally {
      await db.close()
    }
  })

  test('move 的四条校验文案与 Kotlin 逐字一致', async () => {
    const db = await seeded()
    try {
      const area = new AreaService(db)
      await expect(area.move({ sourceId: '11', targetId: '1', dropType: 'sideways' }))
        .rejects.toThrow('请求参数 dropType 只能是 before、after 或 inner')
      await expect(area.move({ sourceId: '999', targetId: '1', dropType: 'inner' }))
        .rejects.toThrow('树节点不存在: 999')
      await expect(area.move({ sourceId: '11', targetId: '999', dropType: 'inner' }))
        .rejects.toThrow('树节点不存在: 999')
      await expect(area.move({ sourceId: '11', targetId: '2', dropType: 'before' }))
        .rejects.toThrow('拖拽排序仅支持同级节点')
    } finally {
      await db.close()
    }
  })

  test('move 的 before/after 同级校验通过后返回 true，不改任何行', async () => {
    const db = await seeded()
    try {
      // `1` 与 `2` 同级（父都是 `0`）；表里没有排序列，Kotlin 也只校验后 respond(true)。
      expect(await new AreaService(db).move({ sourceId: '1', targetId: '2', dropType: 'before' })).toBe(true)
      const row = await db.manager().getRepository('Area').findOne({
        select: ['parentId'], where: { id: 1 },
      })
      expect(row?.parentId).toBe(0)
    } finally {
      await db.close()
    }
  })
})

/**
 * 路由层用自己的 **stub `AreaApi`**，不接真 service。
 *
 * 两层测的不是一件事：service 侧证明的是「树形状与写库行为」，
 * 这里证明的是「路径/方法/参数名/文案」到 `AreaApi` 的映射 —— 包括
 * `get-by-ip` 缺参数时**不**抛错（Kotlin 的 `queryParameters[ip]` 给 `null`，
 * 于是 `data: null`）、`change-parent` 的两种编号形状都要接住。
 *
 * 接真 service 的话，`nodeId=999` 这类用例会因为「真校验先抛」而测不到路由分支 ——
 * 那正是这次迁移里发现的一个混淆点：把两层合成一层，等于两边都只测到一半。
 */
function stubArea(overrides: Partial<AreaApi> = {}): AreaApi {
  const base: AreaApi = {
    async tree(keyword) {
      return [{ id: '0', name: String(keyword ?? ''), type: 0, parentId: null, leafFlag: true, children: [] }]
    },
    async nameByIp(ip) {
      return ip === '11' ? '北京市' : null
    },
    async breadcrumb(nodeId) {
      return { nodeId, nodes: [], breadcrumbText: '' }
    },
    async changeParent(command) {
      return command.parentId === null
    },
    async move() {
      return true
    },
  }
  return { ...base, ...overrides }
}

describe('area 路由', () => {
  function call(path: string, method = 'GET', init: { query?: string; body?: unknown } = {}): LegacyRouteRequest {
    const url = `http://example.test/admin-api${path}${init.query === undefined ? '' : `?${init.query}`}`
    const request = new Request(url, {
      method,
      ...(init.body === undefined
        ? {}
        : { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } }),
    })
    return { request, context: { principal: null }, path, query: new URL(request.url).searchParams }
  }

  test('未登记的路径返回 NOT_HANDLED，交给下一个模块', async () => {
    const route = areaRouteModule(stubArea())
    expect(await route.handle(call('/system/area/page'))).toBe(NOT_HANDLED)
    expect(await route.handle(call('/system/area/tree', 'POST'))).toBe(NOT_HANDLED)
  })

  test('tree 透传 keyword，get-by-ip 缺失时是空串而不是 500', async () => {
    const route = areaRouteModule(stubArea())
    const tree = await route.handle(call('/system/area/tree', 'GET', { query: 'keyword=%E4%B8%9C%E5%9F%8E' }))
    expect((tree as AreaNode[])[0]?.name).toBe('东城')
    expect(await route.handle(call('/system/area/get-by-ip'))).toBeNull()
    expect(await route.handle(call('/system/area/get-by-ip', 'GET', { query: 'ip=11' }))).toBe('北京市')
  })

  test('change-parent 接受数字与字符串两种编号形状', async () => {
    const route = areaRouteModule(stubArea())
    expect(await route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: 11, parentId: 0 },
    }))).toBe(false)
    expect(await route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: '11', parentId: null },
    }))).toBe(true)
  })

  test('change-parent 缺字段报「不能为空」，对象值不静默字符串化', async () => {
    const route = areaRouteModule(stubArea())
    await expect(route.handle(call('/system/area/change-parent', 'PUT', { body: { parentId: 0 } })))
      .rejects.toThrow('请求参数 nodeId 不能为空')
    await expect(route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: { $gt: 0 }, parentId: 0 },
    }))).rejects.toThrow('请求参数 nodeId 不能为空')
  })

  test('move 缺 dropType 时是参数错误，不是内部错误', async () => {
    const route = areaRouteModule(stubArea())
    await expect(route.handle(call('/system/area/move', 'PUT', { body: { sourceId: 1, targetId: 2 } })))
      .rejects.toThrow('请求参数 dropType 不能为空')
  })

  test('非 JSON 请求体返回「JSON 格式非法」', async () => {
    const route = areaRouteModule(stubArea())
    const request = new Request('http://example.test/admin-api/system/area/move', {
      method: 'PUT',
      body: 'not-json',
      headers: { 'content-type': 'application/json' },
    })
    await expect(route.handle({
      request,
      context: { principal: null },
      path: '/system/area/move',
      query: new URL(request.url).searchParams,
    })).rejects.toThrow('JSON 格式非法')
  })

  test('错误都是平台 validation（400），不会被包成 500', async () => {
    const route = areaRouteModule(stubArea())
    try {
      await route.handle(call('/system/area/move', 'PUT', { body: { sourceId: 1 } }))
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) expect(error.status).toBe(400)
      return
    }
    throw new Error('预期抛错但没有')
  })

  test('真实 service：get-by-ip 缺参数是 400（Kotlin 是 NullBody），这一层由 service 决定', async () => {
    const db = await seeded()
    try {
      const route = areaRouteModule(new AreaService(db))
      // 走 stub 时 `get-by-ip` 无参数回 null；走真 service 时 `areaIdOf('')` 直接 400。
      // 两者都是「当前实现的真相」—— 前者是路由层契约，后者是 Kotlin
      // `CommonResultResponseTest` 钉住的「请求参数 ip 不能为空」。
      await expect(route.handle(call('/system/area/get-by-ip'))).rejects.toThrow('请求参数 ip 不能为空')
    } finally {
      await db.close()
    }
  })

  test('真实 service：change-parent 指向不存在的节点是 400，不静默返回 false', async () => {
    const db = await seeded()
    try {
      const route = areaRouteModule(new AreaService(db))
      await expect(route.handle(call('/system/area/change-parent', 'PUT', {
        body: { nodeId: 999, parentId: 0 },
      }))).rejects.toThrow('树节点不存在: 999')
    } finally {
      await db.close()
    }
  })
})
