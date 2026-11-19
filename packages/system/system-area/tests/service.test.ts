import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import {
  AreaService,
  areaRouteModule,
  type AreaDbConnection,
  type AreaDbSession,
  type AreaDbQueryResult,
  type AreaNode,
} from '../backend/index.ts'
import { NOT_HANDLED, type LegacyRouteRequest } from '@zjarlin/system-api/shared'

/**
 * 记录连接的夹具：只回答被测 SQL，不去证明 SQL 真能跑（那是 182 真库的事）。
 *
 * 这里覆盖的是**分支**：方言占位符、`UPDATE` 的参数形状、`NOT_HANDLED` 的返回、
 * 以及 Kotlin 那四条错误文案。真库上的列存在性与类型由 182 端到端覆盖。
 */
class RecordingDb implements AreaDbConnection {
  readonly queries: Array<{ readonly text: string; readonly params: readonly unknown[] }> = []
  /** 每次 `system_area` 全量读取返回的行。 */
  rows: readonly Record<string, unknown>[] = []
  readonly dialect: string

  constructor(dialect = 'sqljs') {
    this.dialect = dialect
  }

  async query<R extends object = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<AreaDbQueryResult<R>> {
    this.queries.push({ text, params })
    return { rows: this.rows as unknown as R[], affected: this.rows.length }
  }

  async transaction<T>(fn: (session: AreaDbSession) => Promise<T>): Promise<T> {
    return fn({
      query: async <R extends object = Record<string, unknown>>(
        text: string,
        params: readonly unknown[] = [],
      ): Promise<AreaDbQueryResult<R>> => {
        this.queries.push({ text, params })
        return { rows: [], affected: 1 }
      },
    })
  }
}

function row(id: number, parentId: number | null, name: string, type = 1): Record<string, unknown> {
  return { id, parent_id: parentId, name, type }
}

describe('AreaService 读取', () => {
  test('树只选真实存在的列，不查 create_time / update_time', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国')]
    const tree = await new AreaService(db).tree()

    expect(tree.map((item) => item.id)).toEqual(['0'])
    expect(db.queries[0]?.text).toBe('SELECT id, name, type, parent_id FROM system_area ORDER BY id ASC')
    expect(db.queries[0]?.text).not.toContain('create_time')
  })

  test('get-by-ip 把 ip 当编号查名，查不到返回 null', async () => {
    const db = new RecordingDb()
    db.rows = [{ name: '北京市' }]
    const area = new AreaService(db)

    expect(await area.nameByIp('11')).toBe('北京市')
    expect(db.queries[0]?.text).toBe('SELECT name FROM system_area WHERE id = ? LIMIT 1')
    expect(db.queries[0]?.params).toEqual([11])

    db.rows = []
    expect(await area.nameByIp('1101')).toBeNull()
  })

  test('PostgreSQL 方言用 $1..$n 占位符', async () => {
    const db = new RecordingDb('postgres')
    db.rows = [{ name: '中国' }]
    await new AreaService(db).nameByIp('1')
    expect(db.queries[0]?.text).toBe('SELECT name FROM system_area WHERE id = $1 LIMIT 1')
  })

  test('面包屑返回 Kotlin 同形的三个字段', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(11, 1, '北京市')]
    const breadcrumb = await new AreaService(db).breadcrumb('11')

    expect(breadcrumb.nodeId).toBe('11')
    expect(breadcrumb.nodes.map((item) => item.id)).toEqual(['0', '1', '11'])
    expect(breadcrumb.breadcrumbText).toBe('全球 / 中国 / 北京市')
  })

  test('id 与 parentId 一律是十进制字符串', async () => {
    const db = new RecordingDb()
    db.rows = [row(1101, 11, '东城区')]
    const node: AreaNode | undefined = (await new AreaService(db).tree())[0]
    expect(node?.id).toBe('1101')
    expect(node?.parentId).toBe('11')
    expect(typeof node?.id).toBe('string')
  })
})

describe('AreaService 写入', () => {
  test('change-parent 写父级，parentId 0 写成 NULL', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(11, 1, '北京市')]
    const area = new AreaService(db)

    expect(await area.changeParent({ nodeId: '11', parentId: '0' })).toBe(true)
    const update = db.queries.find((item) => item.text.startsWith('UPDATE'))
    expect(update?.text).toBe('UPDATE system_area SET parent_id = ? WHERE id = ?')
    expect(update?.params).toEqual([null, 11])
  })

  test('change-parent 拒绝成环，且不写库', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(11, 1, '北京市')]
    const area = new AreaService(db)

    await expect(area.changeParent({ nodeId: '0', parentId: '11' }))
      .rejects.toThrow('不能设置自己的子节点为父节点')
    expect(db.queries.some((item) => item.text.startsWith('UPDATE'))).toBe(false)
  })

  test('move 的四条校验文案与 Kotlin 逐字一致', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(2, 0, '蒙古'), row(11, 1, '北京市')]
    const area = new AreaService(db)

    await expect(area.move({ sourceId: '1', targetId: '2', dropType: 'over' }))
      .rejects.toThrow('请求参数 dropType 只能是 before、after 或 inner')
    await expect(area.move({ sourceId: '99', targetId: '2', dropType: 'inner' }))
      .rejects.toThrow('树节点不存在: 99')
    await expect(area.move({ sourceId: '1', targetId: '98', dropType: 'inner' }))
      .rejects.toThrow('树节点不存在: 98')
    await expect(area.move({ sourceId: '11', targetId: '2', dropType: 'before' }))
      .rejects.toThrow('拖拽排序仅支持同级节点')
  })

  test('move inner 复用 change-parent 的事务与环校验', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(11, 1, '北京市')]
    const area = new AreaService(db)

    expect(await area.move({ sourceId: '11', targetId: '0', dropType: 'inner' })).toBe(true)
    const update = db.queries.find((item) => item.text.startsWith('UPDATE'))
    expect(update?.params).toEqual([null, 11])
  })

  test('move before/after 在同级时接受但不动库（表里没有排序列）', async () => {
    const db = new RecordingDb()
    db.rows = [row(0, null, '全球', 0), row(1, 0, '中国'), row(2, 0, '蒙古')]
    const area = new AreaService(db)

    expect(await area.move({ sourceId: '1', targetId: '2', dropType: 'after' })).toBe(true)
    expect(db.queries.some((item) => item.text.startsWith('UPDATE'))).toBe(false)
  })
})

describe('areaRouteModule', () => {
  const route = areaRouteModule({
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
  })

  const call = (
    path: string,
    method = 'GET',
    options: { query?: string; body?: unknown } = {},
  ): LegacyRouteRequest => {
    const url = `http://example.test/admin-api${path}${options.query === undefined ? '' : `?${options.query}`}`
    const init: RequestInit = { method }
    if (options.body !== undefined) {
      init.body = JSON.stringify(options.body)
      init.headers = { 'content-type': 'application/json' }
    }
    const request = new Request(url, init)
    return { request, context: { principal: null }, path, query: new URL(request.url).searchParams }
  }

  test('未登记的路径返回 NOT_HANDLED，交给下一个模块', async () => {
    expect(await route.handle(call('/system/area/page'))).toBe(NOT_HANDLED)
    expect(await route.handle(call('/system/area/tree', 'POST'))).toBe(NOT_HANDLED)
  })

  test('tree 透传 keyword，get-by-ip 缺失时是空串而不是 500', async () => {
    const tree = await route.handle(call('/system/area/tree', 'GET', { query: 'keyword=%E4%B8%9C%E5%9F%8E' }))
    expect((tree as AreaNode[])[0]?.name).toBe('东城')
    expect(await route.handle(call('/system/area/get-by-ip'))).toBeNull()
    expect(await route.handle(call('/system/area/get-by-ip', 'GET', { query: 'ip=11' }))).toBe('北京市')
  })

  test('change-parent 接受数字与字符串两种编号形状', async () => {
    expect(await route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: 11, parentId: 0 },
    }))).toBe(false)
    expect(await route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: '11', parentId: null },
    }))).toBe(true)
  })

  test('change-parent 缺字段报「不能为空」，对象值不静默字符串化', async () => {
    await expect(route.handle(call('/system/area/change-parent', 'PUT', { body: { parentId: 0 } })))
      .rejects.toThrow('请求参数 nodeId 不能为空')
    await expect(route.handle(call('/system/area/change-parent', 'PUT', {
      body: { nodeId: { $gt: 0 }, parentId: 0 },
    }))).rejects.toThrow('请求参数 nodeId 不能为空')
  })

  test('move 缺 dropType 时是参数错误，不是内部错误', async () => {
    await expect(route.handle(call('/system/area/move', 'PUT', { body: { sourceId: 1, targetId: 2 } })))
      .rejects.toThrow('请求参数 dropType 不能为空')
  })

  test('非 JSON 请求体返回「JSON 格式非法」', async () => {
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
    try {
      await route.handle(call('/system/area/move', 'PUT', { body: { sourceId: 1 } }))
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) expect(error.status).toBe(400)
      return
    }
    throw new Error('预期抛错但没有')
  })
})
