import { describe, expect, test } from 'bun:test'
import {
  isPlatformError,
  principal,
  type CallContext,
  type PlatformErrorKind,
} from '@zjarlin/platform-http/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import type { RouteApp } from '@zjarlin/platform-http/backend'
import {
  deptRouteApp,
  roleRouteApp,
  type DeptReadService,
  type DeptTreeWriteService,
  type DeptWriteService,
  type RoleReadService,
  type RoleWriteService,
} from '../backend/index.ts'

/**
 * `/system/dept` 与 `/system/role` 的 REST 契约。
 *
 * 这两个模块在本轮从「手写声明表 + `if (method && path)`」搬到了 `new Elysia()`。
 * 这一份要证明的是**搬家没有改协议**：端点集合、参数解析次序、两条请求体判据、
 * 鉴权兜底，逐条与搬家前一致。
 *
 * 与 `route.test.ts`（`/system/menu`）分开：菜单的端点集合是手写的，
 * 而这两个是 `CrudController` 派生的，两者的「哪些路径存在」规则不同
 * （菜单没有 `list-all` / `list-simple`，`GET list-by-condition` 是 405）。
 */

interface DeptCalls {
  readonly simpleList: { conditions: unknown; tenant: number | null }[]
  readonly page: { pageNo: number; pageSize: number; conditions: unknown; tenant: number | null }[]
  readonly one: string[]
  readonly tree: (string | null)[]
  readonly breadcrumb: string[]
  readonly listByCondition: unknown[]
  readonly changeParent: unknown[]
  readonly move: unknown[]
  readonly create: unknown[]
  readonly upsert: unknown[]
  readonly update: unknown[]
  readonly remove: string[]
  readonly deleteList: (readonly string[])[]
}

function recordingDept() {
  const calls: DeptCalls = {
    simpleList: [], page: [], one: [], tree: [], breadcrumb: [],
    listByCondition: [], changeParent: [], move: [],
    create: [], upsert: [], update: [], remove: [], deleteList: [],
  }
  const read = {
    async findSimpleList(conditions: unknown, tenant: number | null) {
      calls.simpleList.push({ conditions, tenant })
      return []
    },
    async findPage(pageNo: number, pageSize: number, conditions: unknown, tenant: number | null) {
      calls.page.push({ pageNo, pageSize, conditions, tenant })
      return { list: [], total: '0' }
    },
    async findOne(id: string) {
      calls.one.push(id)
      return null
    },
    async findTree(keyword: string | null) {
      calls.tree.push(keyword)
      return []
    },
    async findBreadcrumb(nodeId: string) {
      calls.breadcrumb.push(nodeId)
      return { nodeId, nodes: [], breadcrumbText: '' }
    },
    async findListByCondition(body: unknown) {
      calls.listByCondition.push(body)
      return []
    },
  } as unknown as DeptReadService
  const write = {
    async changeParent(_context: CallContext, body: unknown) {
      calls.changeParent.push(body)
      return true
    },
    async move(_context: CallContext, body: unknown) {
      calls.move.push(body)
      return true
    },
  } as unknown as DeptTreeWriteService
  /**
   * 通用 CRUD 写侧的服务替身。
   *
   * 只验证「路由层把请求体/查询串按旧协议的通道解析完、原样交给服务」——
   * 语义（契约校验、级联、`data` 的算法）在 `dept-write.test.ts` 的真库里测，
   * 协议（401/405/404、信封）在宿主 `backend-ts/tests/contracts/dept.test.ts` 里测。
   * 写成记录器而不是真库，是为了让「哪一段次序出问题」一眼可见。
   */
  const crud = {
    async create(_context: CallContext, body: unknown) {
      calls.create.push(body)
      return { id: '1' }
    },
    async upsert(_context: CallContext, body: unknown) {
      calls.upsert.push(body)
      return { id: '1' }
    },
    async update(_context: CallContext, body: unknown) {
      calls.update.push(body)
      return 1
    },
    async delete(_context: CallContext, id: string) {
      calls.remove.push(id)
      return true
    },
    async deleteList(_context: CallContext, ids: readonly string[]) {
      calls.deleteList.push([...ids])
      return true
    },
  } as unknown as DeptWriteService
  return { read, write, crud, calls }
}

function admin(): CallContext {
  return {
    principal: principal({ userId: 1, tenantId: 2002, roles: ['super_admin'] }),
    visitTenantId: 2002,
    accessToken: 'token',
  }
}

function anonymous(): CallContext {
  return { principal: null, visitTenantId: null }
}

/** 打一次路由。`contentType: null` 表示不带该头。 */
async function call<C extends CallContext>(
  app: RouteApp<C>,
  path: string,
  init: {
    readonly method?: string
    readonly context?: C
    readonly query?: string
    readonly body?: unknown
    readonly rawBody?: string
    readonly contentType?: string | null
  } = {},
): Promise<unknown> {
  const url = `http://route.test${path}${init.query === undefined ? '' : `?${init.query}`}`
  const headers = new Headers()
  const contentType = init.contentType === undefined ? 'application/json' : init.contentType
  if (contentType !== null) headers.set('content-type', contentType)
  const requestInit: RequestInit = { method: init.method ?? 'GET', headers }
  if (init.rawBody !== undefined) {
    requestInit.body = init.rawBody
  } else if (init.body !== undefined) {
    requestInit.body = JSON.stringify(init.body)
  }
  const request = new Request(url, requestInit)
  return app.handle({
    request,
    path,
    query: new URL(url).searchParams,
    context: init.context ?? (admin() as C),
  })
}

async function rejected(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run()
  } catch (error) {
    return error
  }
  throw new Error('期望抛错，但调用成功了')
}

function expectRejected(error: unknown, kind: PlatformErrorKind, message: string): void {
  expect(isPlatformError(error)).toBe(true)
  if (isPlatformError(error)) {
    expect(error.kind).toBe(kind)
    expect(error.message).toBe(message)
  }
}

const BODY_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'

describe('部门路由：路由表', () => {
  test('读侧十一条 + 写侧两条，与 Kotlin 的端点表逐条一致', () => {
    const { read, write } = recordingDept()
    const app = deptRouteApp(read, write)
    const specs = app.routes.map((route) => `${route.method} ${route.path}`).sort()
    expect(specs).toEqual([
      // 六个 `SIMPLE_LIST` 别名（含 GET 版 `list-by-condition`）
      'GET /system/dept/list',
      'GET /system/dept/list-all',
      'GET /system/dept/list-all-simple',
      'GET /system/dept/list-by-condition',
      'GET /system/dept/list-simple',
      'GET /system/dept/simple-list',
      'GET /system/dept/breadcrumb',
      'GET /system/dept/get',
      'GET /system/dept/page',
      'GET /system/dept/tree',
      'PUT /system/dept/change-parent',
      'PUT /system/dept/move',
      // 通用 CRUD 写侧：五个端点都已实现（`DeptWriteService`）
      'DELETE /system/dept/delete',
      'DELETE /system/dept/delete-list',
      'POST /system/dept/create',
      'POST /system/dept/list-by-condition',
      'POST /system/dept/upsert',
      'PUT /system/dept/update',
    ].sort())
  })

  test('dept 契约没有 Excel 能力，那两个路径是**真 404** 不在表里', () => {
    const { read, write } = recordingDept()
    const app = deptRouteApp(read, write)
    const paths = app.routes.map((route) => route.path)
    expect(paths).not.toContain('/system/dept/export-excel')
    expect(paths).not.toContain('/system/dept/get-import-template')
    // 补进路由表就是凭空造端点，而且造出来的是一条匿名可见的端点 ——
    // `system-foundation` 上一轮就在这个方向上错过一次（12 处矩阵错位）。
  })
})

describe('部门路由：别名与参数', () => {
  test('六个别名全部命中，条件与租户原样交给服务', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    for (const alias of ['/simple-list', '/list', '/list-all', '/list-simple',
      '/list-all-simple', '/list-by-condition']) {
      expect(await call(app, `/system/dept${alias}`)).toEqual([])
    }
    expect(calls.simpleList.length).toBe(6)
    expect(calls.simpleList[0]?.tenant).toBe(2002)
  })

  test('八个条件参数各取第一个值，`name[]` 也参与', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    await call(app, '/system/dept/list', {
      query: 'name=%E9%83%A8%E9%97%A8&name=x&status=0&leafFlag=false&name[]=y&foo=bar',
    })
    const conditions = calls.simpleList[0]?.conditions as Record<string, readonly string[]>
    // 重复键取第一个（Kotlin `entries().associate{…}` + `values().firstOrNull()`）
    expect(conditions.name).toEqual(['部门'])
    expect(conditions['name[]']).toEqual(['y'])
    expect(conditions.status).toEqual(['0'])
    expect(conditions.leafFlag).toEqual(['false'])
    // 未知参数静默忽略
    expect(conditions.foo).toBeUndefined()
  })

  test('page 的三个委托参数先解析，再解析条件（次序是契约）', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    await call(app, '/system/dept/page')
    expect(calls.page[0]).toEqual({
      pageNo: 1, pageSize: 10, conditions: {}, tenant: 2002,
    })

    // `?pageNo=abc&status=abc` 报 pageNo（委托参数先于条件）
    expectRejected(
      await rejected(() => call(app, '/system/dept/page', { query: 'pageNo=abc&status=abc' })),
      'validation', '请求参数 pageNo 格式错误',
    )
    // `?status=abc&pageSize=abc` 报 pageSize（两个委托参数都在条件之前）
    expectRejected(
      await rejected(() => call(app, '/system/dept/page', { query: 'status=abc&pageSize=abc' })),
      'validation', '请求参数 pageSize 格式错误',
    )
  })

  test('重复的分页参数是 400（委托参数语义），重复的条件参数不报错', async () => {
    const { read, write } = recordingDept()
    const app = deptRouteApp(read, write)
    expectRejected(
      await rejected(() => call(app, '/system/dept/page', { query: 'pageNo=2&pageNo=1' })),
      'validation', '请求参数 pageNo 格式错误',
    )
    // 条件参数取第一个：`?status=0&status=1` 按 0 过滤，不报错。
    expect(await call(app, '/system/dept/list', { query: 'status=0&status=1' })).toEqual([])
  })

  test('get / tree / breadcrumb 的参数各有自己的文案', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    expectRejected(
      await rejected(() => call(app, '/system/dept/get')),
      'validation', '请求参数 id 不能为空',
    )
    await call(app, '/system/dept/get', { query: 'id=17' })
    expect(calls.one).toEqual(['17'])

    // `keyword` 是「剪枝」不是过滤：缺键是 null
    await call(app, '/system/dept/tree')
    await call(app, '/system/dept/tree', { query: 'keyword=%E9%83%A8' })
    expect(calls.tree).toEqual([null, '部'])

    expectRejected(
      await rejected(() => call(app, '/system/dept/breadcrumb')),
      'validation', '请求参数 nodeId 不能为空',
    )
    await call(app, '/system/dept/breadcrumb', { query: 'nodeId=17' })
    expect(calls.breadcrumb).toEqual(['17'])
  })
})

describe('部门路由：两条请求体判据', () => {
  test('POST list-by-condition 走 receiveText()：不看 Content-Type，空体是「无条件」', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    await call(app, '/system/dept/list-by-condition', {
      method: 'POST', contentType: 'text/plain', rawBody: '{"a":1}',
    })
    expect(calls.listByCondition[0]).toEqual({ a: 1 })
    await call(app, '/system/dept/list-by-condition', { method: 'POST', rawBody: '' })
    expect(calls.listByCondition[1]).toEqual({})
    await call(app, '/system/dept/list-by-condition', { method: 'POST', rawBody: 'null' })
    expect(calls.listByCondition[2]).toEqual({})
    // 但坏 JSON 与「解析出来不是对象」仍是 400，文案是那条路径自己的。
    expectRejected(
      await rejected(() => call(app, '/system/dept/list-by-condition', {
        method: 'POST', rawBody: '{oops',
      })),
      'validation', 'JSON 格式非法',
    )
    expectRejected(
      await rejected(() => call(app, '/system/dept/list-by-condition', {
        method: 'POST', rawBody: '[1,2]',
      })),
      'validation', '请求必须是 JSON 对象',
    )
  })

  test('change-parent / move 走 receive<T>()：只认 application/json，null 也拒', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    await call(app, '/system/dept/change-parent', {
      method: 'PUT', body: { nodeId: 5, parentId: 0 },
    })
    expect(calls.changeParent[0]).toEqual({ nodeId: 5, parentId: 0 })

    for (const rawBody of ['', '   ', 'null', '[]', '123', '"s"', 'true', '{oops']) {
      expectRejected(
        await rejected(() => call(app, '/system/dept/move', { method: 'PUT', rawBody })),
        'validation', BODY_SHAPE,
      )
    }
    // 体是好的、头不对：`receive<T>()` 先看头。
    expectRejected(
      await rejected(() => call(app, '/system/dept/move', {
        method: 'PUT', contentType: 'text/plain', rawBody: '{"sourceId":1}',
      })),
      'validation', BODY_SHAPE,
    )
    expectRejected(
      await rejected(() => call(app, '/system/dept/move', {
        method: 'PUT', contentType: null, rawBody: '{"sourceId":1}',
      })),
      'validation', BODY_SHAPE,
    )
  })

  test('鉴权在解析请求体之前：匿名 + 坏 JSON 是 401，不是 400', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptRouteApp(read, write)
    for (const [method, path] of [
      ['POST', '/system/dept/list-by-condition'],
      ['PUT', '/system/dept/change-parent'],
      ['PUT', '/system/dept/move'],
    ] as const) {
      expectRejected(
        await rejected(() => call(app, path, {
          method, context: anonymous(), rawBody: '{oops',
        })),
        'authentication', '未登录或令牌已失效',
      )
    }
    // 鉴权先失败，三个写侧服务一个都没被调用。
    expect(calls.listByCondition).toEqual([])
    expect(calls.changeParent).toEqual([])
    expect(calls.move).toEqual([])
  })
})

describe('部门路由：通用 CRUD 写侧的装配', () => {
  test('create / upsert / update 走 receiveText() 通道（不看 Content-Type）', async () => {
    const { read, write, crud, calls } = recordingDept()
    const app = deptRouteApp(read, write, crud)
    await call(app, '/system/dept/create', {
      method: 'POST',
      body: { leafFlag: true, status: 1 },
    })
    expect(calls.create[0]).toEqual({ leafFlag: true, status: 1 })
    // `text/plain` + 合法 JSON 是 200 —— 换成 `receiveJsonBody` 会 400。
    await call(app, '/system/dept/upsert', {
      method: 'POST',
      rawBody: '{"id":105}',
      contentType: 'text/plain',
    })
    expect(calls.upsert[0]).toEqual({ id: 105 })
    // 完全不带 `Content-Type` 也一样能进。
    await call(app, '/system/dept/update', {
      method: 'PUT',
      rawBody: '{"id":105}',
      contentType: null,
    })
    expect(calls.update[0]).toEqual({ id: 105 })
  })

  test('空体 / 坏 JSON / 字面量 null / 非对象都是同一句 400，且一个服务都没调用', async () => {
    const { read, write, crud, calls } = recordingDept()
    const app = deptRouteApp(read, write, crud)
    for (const rawBody of ['', '   ', '{', '{"id":', 'null', '[]', '123', '"str"', 'true']) {
      const error = await rejected(() => call(app, '/system/dept/create', {
        method: 'POST',
        rawBody,
      }))
      expectRejected(error, 'validation', BODY_SHAPE)
    }
    expect(calls.create).toEqual([])
  })

  test('delete / delete-list 读 query 不读请求体；逗号不是分隔符', async () => {
    const { read, write, crud, calls } = recordingDept()
    const app = deptRouteApp(read, write, crud)
    await call(app, '/system/dept/delete', { method: 'DELETE', query: 'id=105' })
    expect(calls.remove).toEqual(['105'])
    await call(app, '/system/dept/delete-list', { method: 'DELETE', query: 'ids=104&ids=105' })
    expect(calls.deleteList[0]).toEqual(['104', '105'])
    // `?ids=104,105` 是 400 `请求参数 ids 格式错误`（Kotlin 的 `List<Long>` 不吃逗号）。
    const comma = await rejected(() => call(app, '/system/dept/delete-list', {
      method: 'DELETE',
      query: 'ids=104,105',
    }))
    expectRejected(comma, 'validation', '请求参数 ids 格式错误')
    // `?id=abc` 同理。
    const badId = await rejected(() => call(app, '/system/dept/delete', {
      method: 'DELETE',
      query: 'id=abc',
    }))
    expectRejected(badId, 'validation', '请求参数 id 格式错误')
    expect(calls.deleteList).toHaveLength(1)
  })

  test('匿名 401 在读请求体之前：坏 JSON 也先报未登录', async () => {
    const { read, write, crud, calls } = recordingDept()
    const app = deptRouteApp(read, write, crud)
    for (const [method, path] of [
      ['POST', '/system/dept/create'],
      ['POST', '/system/dept/upsert'],
      ['PUT', '/system/dept/update'],
      ['DELETE', '/system/dept/delete'],
      ['DELETE', '/system/dept/delete-list'],
    ] as const) {
      const error = await rejected(() => call(app, path, {
        method,
        rawBody: '{"broken',
        context: anonymous(),
      }))
      expectRejected(error, 'authentication', '未登录或令牌已失效')
    }
    expect(calls.create).toEqual([])
    expect(calls.remove).toEqual([])
  })

  test('没装配写侧服务时路由仍在表里，调用即抛（不是 404）', async () => {
    const { read, write } = recordingDept()
    const app = deptRouteApp(read, write)
    // 路由表里有这五条 —— 匿名探测必须拿到 401，不能靠 404/401 的差别把
    // 「哪些端点还没迁」读出来。
    const specs = app.routes.map((route) => `${route.method} ${route.path}`)
    expect(specs).toContain('POST /system/dept/create')
    const error = await rejected(() => call(app, '/system/dept/create', {
      method: 'POST',
      body: { leafFlag: true, status: 1 },
    }))
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('未装配')
  })

  test('方法不对与路径不存在都交回 NOT_HANDLED（适配器再分 405 / 404）', async () => {
    const { read, write, crud } = recordingDept()
    const app = deptRouteApp(read, write, crud)
    // 路径存在、方法不对 → 适配器按声明表判 405 空体
    expect(await call(app, '/system/dept/create')).toBe(NOT_HANDLED)
    // 路径根本不存在 → 404 信封
    expect(await call(app, '/system/dept/no-such')).toBe(NOT_HANDLED)
  })
})

// --------------------------------------------------------------------------

interface RoleCalls {
  readonly simpleList: unknown[]
  readonly page: { pageNo: number; pageSize: number; query: unknown; tenant: number | null }[]
  readonly one: string[]
  readonly listByCondition: unknown[]
  readonly create: unknown[]
  readonly upsert: unknown[]
  readonly update: unknown[]
  readonly remove: string[]
  readonly deleteList: string[][]
}

function recordingRole() {
  const calls: RoleCalls = {
    simpleList: [], page: [], one: [], listByCondition: [],
    create: [], upsert: [], update: [], remove: [], deleteList: [],
  }
  const read = {
    async findSimpleList(conditions: unknown) {
      calls.simpleList.push(conditions)
      return []
    },
    async findPage(pageNo: number, pageSize: number, query: unknown, tenant: number | null) {
      calls.page.push({ pageNo, pageSize, query, tenant })
      return { list: [], total: '0' }
    },
    async findOne(id: string) {
      calls.one.push(id)
      return null
    },
    async findListByCondition(body: unknown) {
      calls.listByCondition.push(body)
      return []
    },
  } as unknown as RoleReadService
  const write = {
    async create(_context: CallContext, body: unknown) {
      calls.create.push(body)
      return {}
    },
    async upsert(_context: CallContext, body: unknown) {
      calls.upsert.push(body)
      return {}
    },
    async update(_context: CallContext, body: unknown) {
      calls.update.push(body)
      return 1
    },
    async delete(_context: CallContext, id: string) {
      calls.remove.push(id)
      return true
    },
    async deleteList(_context: CallContext, ids: readonly string[]) {
      calls.deleteList.push([...ids])
      return true
    },
  } as unknown as RoleWriteService
  return { read, write, calls }
}

describe('角色路由：路由表与 Excel 预留', () => {
  test('读侧十一条 + 写侧五条 + Excel 三条（已注册未实现）', () => {
    const { read, write } = recordingRole()
    const app = roleRouteApp(read, write)
    const specs = app.routes.map((route) => `${route.method} ${route.path}`).sort()
    expect(specs).toEqual([
      'GET /system/role/list',
      'GET /system/role/list-all',
      'GET /system/role/list-all-simple',
      'GET /system/role/list-by-condition',
      'GET /system/role/list-simple',
      'GET /system/role/simple-list',
      'GET /system/role/get',
      'GET /system/role/page',
      'POST /system/role/list-by-condition',
      'POST /system/role/create',
      'POST /system/role/upsert',
      'PUT /system/role/update',
      'DELETE /system/role/delete',
      'DELETE /system/role/delete-list',
      // Excel：182 上匿名是 401，所以必须在表里；实现尚未迁移。
      'GET /system/role/export-excel',
      'GET /system/role/get-import-template',
      'POST /system/role/import',
    ].sort())
  })

  test('Excel 三条回 NOT_HANDLED，但匿名探测会先拿到 401', async () => {
    const { read, write } = recordingRole()
    const app = roleRouteApp(read, write)
    for (const [method, path] of [
      ['GET', '/system/role/export-excel'],
      ['GET', '/system/role/get-import-template'],
      ['POST', '/system/role/import'],
    ] as const) {
      expect(await call(app, path, { method })).toBe(NOT_HANDLED)
    }
  })
})

describe('角色路由：page 的解析次序是契约', () => {
  test('createTime → name → code → status → pageNo → pageSize', async () => {
    const { read, write, calls } = recordingRole()
    const app = roleRouteApp(read, write)
    await call(app, '/system/role/page')
    expect(calls.page[0]).toEqual({
      pageNo: 1, pageSize: 10, tenant: 2002,
      query: { name: null, code: null, status: null, createTimeStart: null, createTimeEnd: null },
    })

    const failure = async (query: string) => rejected(() => call(app, '/system/role/page', { query }))
    // `?createTime=bad&pageNo=abc` 报 createTime（不是 pageNo）—— 这条只能靠
    // 「求值顺序」保住，把它内联进 `findPage(pageNo, pageSize, query)` 会静默反过来。
    expectRejected(await failure('createTime=bad&pageNo=abc'), 'validation',
      '请求参数 createTime 格式错误')
    expectRejected(await failure('name=x&name=y&status=abc'), 'validation',
      '请求参数 name 格式错误')
    expectRejected(await failure('status=abc&pageNo=abc'), 'validation',
      '请求参数 status 格式错误')
    expectRejected(await failure('pageNo=abc&pageSize=abc'), 'validation',
      '请求参数 pageNo 格式错误')
    expectRejected(await failure('pageSize=abc'), 'validation',
      '请求参数 pageSize 格式错误')
  })

  test('空串在 `page` 上是 400，在六个别名上是「等于没给」', async () => {
    const { read, write } = recordingRole()
    const app = roleRouteApp(read, write)
    for (const name of ['status', 'pageNo', 'pageSize']) {
      expectRejected(
        await rejected(() => call(app, '/system/role/page', { query: `${name}=` })),
        'validation', `请求参数 ${name} 格式错误`,
      )
    }
    // 别名上 `?status=` 就是「不过滤」
    expect(await call(app, '/system/role/list', { query: 'status=' })).toEqual([])
    // 重复键在别名上是「取第一个」，不报错
    expect(await call(app, '/system/role/list', { query: 'status=0&status=1' })).toEqual([])
  })
})

describe('角色路由：写侧', () => {
  test('create / upsert / update 走 receive<SystemRole>()', async () => {
    const { read, write, calls } = recordingRole()
    const app = roleRouteApp(read, write)
    await call(app, '/system/role/create', { method: 'POST', body: { code: 'a', name: 'b' } })
    await call(app, '/system/role/upsert', { method: 'POST', body: { code: 'a' } })
    await call(app, '/system/role/update', { method: 'PUT', body: { id: 3 } })
    expect(calls.create[0]).toEqual({ code: 'a', name: 'b' })
    expect(calls.upsert[0]).toEqual({ code: 'a' })
    expect(calls.update[0]).toEqual({ id: 3 })

    // 判据是严格的 `receive<T>()`：坏 JSON / 字面量 null / 头不对都是同一句
    for (const [rawBody, contentType] of [
      ['{oops', 'application/json'],
      ['null', 'application/json'],
      ['{"code":"a"}', 'text/plain'],
      ['{"code":"a"}', null],
    ] as [string, string | null][]) {
      expectRejected(
        await rejected(() => call(app, '/system/role/create', {
          method: 'POST', rawBody, contentType,
        })),
        'validation', BODY_SHAPE,
      )
    }
  })

  test('delete / delete-list 读 query，不读请求体', async () => {
    const { read, write, calls } = recordingRole()
    const app = roleRouteApp(read, write)
    await call(app, '/system/role/delete', { method: 'DELETE', query: 'id=3' })
    expect(calls.remove).toEqual(['3'])
    // `ids` 是重复键形态（逗号不是分隔符）
    await call(app, '/system/role/delete-list', { method: 'DELETE', query: 'ids=1&ids=2' })
    expect(calls.deleteList[0]).toEqual(['1', '2'])
    expectRejected(
      await rejected(() => call(app, '/system/role/delete', { method: 'DELETE' })),
      'validation', '请求参数 id 不能为空',
    )
  })

  test('鉴权兜底：匿名打写侧一律 401，且不碰服务', async () => {
    const { read, write, calls } = recordingRole()
    const app = roleRouteApp(read, write)
    for (const [method, path] of [
      ['GET', '/system/role/list'],
      ['POST', '/system/role/create'],
      ['PUT', '/system/role/update'],
      ['DELETE', '/system/role/delete'],
      ['DELETE', '/system/role/delete-list'],
    ] as const) {
      expectRejected(
        await rejected(() => call(app, path, {
          method, context: anonymous(), body: {}, rawBody: '{oops',
        })),
        'authentication', '未登录或令牌已失效',
      )
    }
    expect(calls.create).toEqual([])
    expect(calls.update).toEqual([])
    expect(calls.remove).toEqual([])
    expect(calls.deleteList).toEqual([])
  })

  test('方法不对与路径不存在都交回 NOT_HANDLED', async () => {
    const { read, write } = recordingRole()
    const app = roleRouteApp(read, write)
    // role 契约没有 TREE 能力 → 路径不存在 → 404
    expect(await call(app, '/system/role/tree')).toBe(NOT_HANDLED)
    // 路径存在、方法不对 → 适配器判 405 空体
    expect(await call(app, '/system/role/create')).toBe(NOT_HANDLED)
  })
})
