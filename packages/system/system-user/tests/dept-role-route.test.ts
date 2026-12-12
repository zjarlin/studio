import { describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext, type PlatformErrorKind } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import { type HttpPlugin } from '@zjarlin/platform-http/backend'
import { isRawRouteResponse } from '@zjarlin/platform-http/backend'
import { writeWorkbook } from '@zjarlin/system-api/backend'
import {
  deptHttpPlugin,
  roleHttpPlugin,
  type DeptReadService,
  type DeptTreeWriteService,
  type DeptWriteService,
  type RoleExcelService,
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
  readonly simpleList: { conditions: unknown; tenant: string | null }[]
  readonly page: { pageNo: number; pageSize: number; conditions: unknown; tenant: string | null }[]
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
    async findSimpleList(conditions: unknown, tenant: string | null) {
      calls.simpleList.push({ conditions, tenant })
      return []
    },
    async findPage(pageNo: number, pageSize: number, conditions: unknown, tenant: string | null) {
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
    async changeParent(_context: HttpContext, body: unknown) {
      calls.changeParent.push(body)
      return true
    },
    async move(_context: HttpContext, body: unknown) {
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
    async create(_context: HttpContext, body: unknown) {
      calls.create.push(body)
      return { id: '1' }
    },
    async upsert(_context: HttpContext, body: unknown) {
      calls.upsert.push(body)
      return { id: '1' }
    },
    async update(_context: HttpContext, body: unknown) {
      calls.update.push(body)
      return 1
    },
    async delete(_context: HttpContext, id: string) {
      calls.remove.push(id)
      return true
    },
    async deleteList(_context: HttpContext, ids: readonly string[]) {
      calls.deleteList.push([...ids])
      return true
    },
  } as unknown as DeptWriteService
  return { read, write, crud, calls }
}

function admin(): HttpContext {
  return {
    principal: principal({ userId: 1, tenantId: '2002', roles: ['super_admin'] }),
    visitTenantId: '2002',
    accessToken: 'token',
  }
}

function anonymous(): HttpContext {
  return { principal: null, visitTenantId: null }
}

/** 打一次路由。`contentType: null` 表示不带该头。 */
async function call<C extends HttpContext>(
  app: HttpPlugin<C>,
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
    for (const alias of ['/simple-list', '/list', '/list-all', '/list-simple',
      '/list-all-simple', '/list-by-condition']) {
      expect(await call(app, `/system/dept${alias}`)).toEqual([])
    }
    expect(calls.simpleList.length).toBe(6)
    expect(calls.simpleList[0]?.tenant).toBe('2002')
  })

  test('八个条件参数各取第一个值，`name[]` 也参与', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
    await call(app, '/system/dept/page')
    expect(calls.page[0]).toEqual({
      pageNo: 1, pageSize: 10, conditions: {}, tenant: '2002',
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
    const app = deptHttpPlugin(read, write)
    expectRejected(
      await rejected(() => call(app, '/system/dept/page', { query: 'pageNo=2&pageNo=1' })),
      'validation', '请求参数 pageNo 格式错误',
    )
    // 条件参数取第一个：`?status=0&status=1` 按 0 过滤，不报错。
    expect(await call(app, '/system/dept/list', { query: 'status=0&status=1' })).toEqual([])
  })

  test('get / tree / breadcrumb 的参数各有自己的文案', async () => {
    const { read, write, calls } = recordingDept()
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write, crud)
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
    const app = deptHttpPlugin(read, write, crud)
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
    const app = deptHttpPlugin(read, write, crud)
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
    const app = deptHttpPlugin(read, write, crud)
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
    const app = deptHttpPlugin(read, write)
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
    const app = deptHttpPlugin(read, write, crud)
    // 路径存在、方法不对 → 适配器按声明表判 405 空体
    expect(await call(app, '/system/dept/create')).toBe(NOT_HANDLED)
    // 路径根本不存在 → 404 信封
    expect(await call(app, '/system/dept/no-such')).toBe(NOT_HANDLED)
  })
})

// --------------------------------------------------------------------------

interface RoleCalls {
  readonly simpleList: unknown[]
  readonly page: { pageNo: number; pageSize: number; query: unknown; tenant: string | null }[]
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
    async findPage(pageNo: number, pageSize: number, query: unknown, tenant: string | null) {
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
    async create(_context: HttpContext, body: unknown) {
      calls.create.push(body)
      return {}
    },
    async upsert(_context: HttpContext, body: unknown) {
      calls.upsert.push(body)
      return {}
    },
    async update(_context: HttpContext, body: unknown) {
      calls.update.push(body)
      return 1
    },
    async delete(_context: HttpContext, id: string) {
      calls.remove.push(id)
      return true
    },
    async deleteList(_context: HttpContext, ids: readonly string[]) {
      calls.deleteList.push([...ids])
      return true
    },
  } as unknown as RoleWriteService
  return { read, write, calls }
}

/** Excel 服务的记录式替身：只证明路由把参数原样交给了服务。 */
interface ExcelCalls {
  readonly export: { conditions: unknown; tenant: string | null }[]
  importTemplate: number
  readonly import: { size: number; updateSupport: boolean; tenant: string | null }[]
}

function recordingExcel() {
  const calls: ExcelCalls = { export: [], importTemplate: 0, import: [] }
  // 一份**真的**空 xls（模板的最小形态）：容器魔数必须是 OLE2，否则
  // `excelFileResponse` 的 `content-type` 判据会按 `.xlsx` 走另一条分支。
  const templateBytes = writeWorkbook('Role导入模板.xls', [{
    name: 'data',
    titles: ['*编码', '*状态（0: 关闭, 1: 开启）'],
    rows: [],
  }])
  const service = {
    async importTemplate() {
      calls.importTemplate += 1
      return { fileName: 'Role导入模板.xls', bytes: templateBytes }
    },
    async export(conditions: unknown, tenant: string | null) {
      calls.export.push({ conditions, tenant })
      return { fileName: 'role.xls', bytes: templateBytes }
    },
    async import(bytes: Uint8Array, updateSupport: boolean, context: HttpContext) {
      calls.import.push({
        size: bytes.length,
        updateSupport,
        tenant: context.visitTenantId ?? null,
      })
      return 0
    },
  } as unknown as RoleExcelService
  return { service, calls, templateBytes }
}

/**
 * 打一次**二进制**请求体（`rawBody` 是字符串通道，装不下 `.xls` 的字节）。
 *
 * `path` **不能**带查询串：适配器按 `(method, path)` 反查「这条是不是字节端点」
 * （`wantsRawBodyRoute`），带 `?` 的 path 匹配不上，于是它去读文本通道、
 * `rawBytes` 变 `undefined`，症状是「合法 multipart 被判成 malformed」。
 */
async function callBytes<C extends HttpContext>(
  app: HttpPlugin<C>,
  path: string,
  init: {
    readonly method: string
    readonly bytes: Uint8Array
    readonly contentType: string
    readonly query?: string
    readonly context?: C
  },
): Promise<unknown> {
  const url = `http://route.test${path}${init.query === undefined ? '' : `?${init.query}`}`
  const headers = new Headers({ 'content-type': init.contentType })
  const request = new Request(url, {
    method: init.method,
    headers,
    body: init.bytes as unknown as ConstructorParameters<typeof Request>[1] extends
      { body?: infer B } | undefined ? B : never,
  })
  return app.handle({
    request,
    path,
    query: new URL(url).searchParams,
    context: init.context ?? (admin() as C),
  })
}

/**
 * 手搓一份 `multipart/form-data`（不引测试库）。
 *
 * `file` part 必须带 `filename` —— 平台层的 `parseMultipartBody` 用
 * 「有没有 `filename`」区分文件与普通字段（`CrudExcelController` 的同一判据）。
 */
function multipartBodyOf(
  parts: readonly (
    | { readonly name: string; readonly value: string }
    | { readonly name: string; readonly fileName: string; readonly bytes: Uint8Array }
  )[],
): { readonly bytes: Uint8Array; readonly contentType: string } {
  const boundary = '----zjarlinTestBoundary'
  const chunks: Uint8Array[] = []
  const encoder = new TextEncoder()
  for (const part of parts) {
    chunks.push(encoder.encode(`--${boundary}\r\n`))
    if ('fileName' in part) {
      chunks.push(encoder.encode(
        `content-disposition: form-data; name="${part.name}"; filename="${part.fileName}"\r\n`
          + 'content-type: application/vnd.ms-excel\r\n\r\n',
      ))
      chunks.push(part.bytes)
    } else {
      chunks.push(encoder.encode(`content-disposition: form-data; name="${part.name}"\r\n\r\n`))
      chunks.push(encoder.encode(part.value))
    }
    chunks.push(encoder.encode('\r\n'))
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`))
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return { bytes, contentType: `multipart/form-data; boundary=${boundary}` }
}

describe('角色路由：路由表与 Excel 三端点', () => {
  test('读侧十一条 + 写侧五条 + Excel 三条（全部真实现）', () => {
    const { read, write } = recordingRole()
    const app = roleHttpPlugin(read, write)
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
      // Excel：182 上匿名是 401，所以必须在表里；三条都已是真实现。
      'GET /system/role/export-excel',
      'GET /system/role/get-import-template',
      'POST /system/role/import',
    ].sort())
  })

  test('没装配 Excel 服务时三条路由仍在表里，调用即抛（不是 404）', async () => {
    const { read, write } = recordingRole()
    const app = roleHttpPlugin(read, write)
    // 与 `deptHttpPlugin(crud?)` 同一手法：缺省时端点**仍要在表里**，
    // 否则匿名探测会靠 404/401 的差别把「哪些端点还没装配」读出来。
    for (const path of ['/system/role/export-excel', '/system/role/get-import-template']) {
      const error = await rejected(() => call(app, path))
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('未装配')
    }
    // `POST /import` 上「装配缺失」排在**上传判据之后**（那六步在平台层，
    // 与有没有 Excel 服务无关）—— 所以先给一份合法 multipart 才看得到它。
    const upload = multipartBodyOf([{ name: 'file', fileName: 't.xls', bytes: new Uint8Array(8) }])
    const error = await rejected(() => callBytes(app, '/system/role/import', {
      method: 'POST', bytes: upload.bytes, contentType: upload.contentType,
    }))
    expect((error as Error).message).toContain('未装配')
    // 而没有 multipart 时先撞的是那一步（不是 404、也不是「未装配」）。
    expectRejected(
      await rejected(() => call(app, '/system/role/import', { method: 'POST', rawBody: 'x', contentType: 'text/plain' })),
      'validation', BODY_SHAPE,
    )
  })

  test('装配后不再是 NOT_HANDLED：导出/模板回 Response，导入回数字', async () => {
    const { read, write } = recordingRole()
    const { service, calls: excelCalls } = recordingExcel()
    const app = roleHttpPlugin(read, write, service)
    // 两条 GET 走 `rawResponse`（正文是文件本身，不套信封）。`HttpPlugin.handle()`
    // 把这类响应包成 `{ __rawResponse, response }`（适配器层再拆包），
    // 所以这里按 `isRawRouteResponse` 取值，而不是期待一个裸 `Response`。
    const exported = await call(app, '/system/role/export-excel', { query: 'code=super' })
    expect(isRawRouteResponse(exported)).toBe(true)
    const exportedResponse = (exported as { response: Response }).response
    expect(exportedResponse.headers.get('content-type')).toBe('application/vnd.ms-excel')
    expect(exportedResponse.headers.get('content-disposition'))
      .toBe("attachment; filename*=UTF-8''role.xls")
    expect([...new Uint8Array(await exportedResponse.arrayBuffer()).slice(0, 8)])
      .toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    const template = await call(app, '/system/role/get-import-template')
    expect(isRawRouteResponse(template)).toBe(true)
    // 中文文件名走 RFC 5987 的百分号转义。
    expect((template as { response: Response }).response.headers.get('content-disposition'))
      .toBe("attachment; filename*=UTF-8''Role%E5%AF%BC%E5%85%A5%E6%A8%A1%E6%9D%BF.xls")
    // 导出条件是**全量透传**（不是六/七个别名那五个）：`pageNo` 这类无关键也照传。
    expect(excelCalls.export[0]?.conditions).toEqual({ code: ['super'] })
    expect(excelCalls.export[0]?.tenant).toBe('2002')
    expect(excelCalls.importTemplate).toBe(1)
  })

  test('导入走 `rawBody` 通道：multipart 解析 + 信封里的数字', async () => {
    const { read, write } = recordingRole()
    const excel = recordingExcel()
    const app = roleHttpPlugin(read, write, excel.service)
    const template = excel.templateBytes
    const upload = multipartBodyOf([
      { name: 'file', fileName: 'Role导入模板.xls', bytes: template },
    ])
    const result = await callBytes(app, '/system/role/import', {
      method: 'POST',
      bytes: upload.bytes,
      contentType: upload.contentType,
    })
    // `import` 的返回是**裸数字**（`affectedRows: Int`），由适配器包成信封 ——
    // 这里拿到的是 handler 的返回值，所以就是那个数字。
    expect(result).toBe(0)
    expect(excel.calls.import[0]?.updateSupport).toBe(false)
  })

  test('导入的 `updateSupport` 两条通道：query 宽容、form 严格', async () => {
    const { read, write } = recordingRole()
    const excel = recordingExcel()
    const app = roleHttpPlugin(read, write, excel.service)
    const uploadOf = (value: string) => multipartBodyOf([
      { name: 'updateSupport', value },
      { name: 'file', fileName: 't.xls', bytes: excel.templateBytes },
    ])

    // query 通道：`Boolean?` 委托 = 只认 `true`，其余一律 false（**不报 400**）。
    for (const value of ['abc', '1', 'yes', 'false', '']) {
      const upload = multipartBodyOf([{ name: 'file', fileName: 't.xls', bytes: excel.templateBytes }])
      await callBytes(app, '/system/role/import', {
        method: 'POST',
        bytes: upload.bytes,
        contentType: upload.contentType,
        query: `updateSupport=${encodeURIComponent(value)}`,
      })
      // 最后一次循环后 `calls.import` 里那条的 updateSupport 必须是 false。
      expect(excel.calls.import.at(-1)?.updateSupport).toBe(false)
    }

    // form 通道：严格三分支，`abc` 是 400 —— 且**先于**正文解析（见 route.ts 6 步表）。
    const badForm = uploadOf('abc')
    expectRejected(
      await rejected(() => callBytes(app, '/system/role/import', {
        method: 'POST',
        bytes: badForm.bytes,
        contentType: badForm.contentType,
      })),
      'validation',
      '请求参数 updateSupport 必须是 true 或 false',
    )

    // form 覆盖 query：`?updateSupport=abc` + form `true` → true。
    const override = uploadOf('true')
    await callBytes(app, '/system/role/import', {
      method: 'POST',
      bytes: override.bytes,
      contentType: override.contentType,
      query: 'updateSupport=abc',
    })
    expect(excel.calls.import.at(-1)?.updateSupport).toBe(true)
  })

  test('非 multipart / 缺 file part / 垃圾字节都是 400（且次序照抄 JVM）', async () => {
    const { read, write } = recordingRole()
    const excel = recordingExcel()
    const app = roleHttpPlugin(read, write, excel.service)

    // ① 非 multipart：`receiveMultipart()` 之前那层的 body-shape 文案。
    expectRejected(
      await rejected(() => call(app, '/system/role/import', {
        method: 'POST', rawBody: 'x', contentType: 'text/plain',
      })),
      'validation', BODY_SHAPE,
    )
    // ② 重复键先于 Content-Type 判据。
    expectRejected(
      await rejected(() => call(app, '/system/role/import', {
        method: 'POST',
        rawBody: 'x',
        contentType: 'text/plain',
        query: 'updateSupport=true&updateSupport=false',
      })),
      'validation', '请求参数 updateSupport 格式错误',
    )
    // ③ 真 multipart 但没有 `file` part。
    const noFile = multipartBodyOf([{ name: 'updateSupport', value: 'true' }])
    expectRejected(
      await rejected(() => callBytes(app, '/system/role/import', {
        method: 'POST',
        bytes: noFile.bytes,
        contentType: noFile.contentType,
      })),
      'validation', 'Excel 文件不能为空',
    )
    // 一个 import 都没落到底（三个判据都在平台层就拦住了）。
    expect(excel.calls.import).toEqual([])
  })

  test('匿名打 Excel 三条都是 401，且不碰 Excel 服务', async () => {
    const { read, write } = recordingRole()
    const excel = recordingExcel()
    const app = roleHttpPlugin(read, write, excel.service)
    for (const [method, path] of [
      ['GET', '/system/role/export-excel'],
      ['GET', '/system/role/get-import-template'],
      ['POST', '/system/role/import'],
    ] as const) {
      expectRejected(
        await rejected(() => call(app, path, {
          method, context: anonymous(), rawBody: 'x', contentType: 'text/plain',
        })),
        'authentication', '未登录或令牌已失效',
      )
    }
    expect(excel.calls.export).toEqual([])
    expect(excel.calls.importTemplate).toBe(0)
    expect(excel.calls.import).toEqual([])
  })
})

describe('角色路由：page 的解析次序是契约', () => {
  test('createTime → name → code → status → pageNo → pageSize', async () => {
    const { read, write, calls } = recordingRole()
    const app = roleHttpPlugin(read, write)
    await call(app, '/system/role/page')
    expect(calls.page[0]).toEqual({
      pageNo: 1, pageSize: 10, tenant: '2002',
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
    const app = roleHttpPlugin(read, write)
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
    const app = roleHttpPlugin(read, write)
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
    const app = roleHttpPlugin(read, write)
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
    const app = roleHttpPlugin(read, write)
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
    const app = roleHttpPlugin(read, write)
    // role 契约没有 TREE 能力 → 路径不存在 → 404
    expect(await call(app, '/system/role/tree')).toBe(NOT_HANDLED)
    // 路径存在、方法不对 → 适配器判 405 空体
    expect(await call(app, '/system/role/create')).toBe(NOT_HANDLED)
  })
})
