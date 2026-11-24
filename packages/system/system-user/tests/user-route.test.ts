import { describe, expect, test } from 'bun:test'
import {
  isPlatformError,
  type HttpContext,
  type PlatformErrorKind,
} from '@zjarlin/platform-http/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import type { RouteApp } from '@zjarlin/platform-http/backend'
import { UserController } from '../backend/controller/user-controller.ts'
import { UserReadService } from '../backend/service/user-read.ts'
import { UserWriteService } from '../backend/service/user-write.ts'

/**
 * `/system/user` 的 REST 契约（端点集合 + 参数解析次序 + 请求体通道 + 鉴权兜底）。
 *
 * 这一层**不碰库**：两个服务都用记录桩替换，断言的是「路由把哪个参数以什么形状
 * 交给服务」。落库语义在 `user-write.test.ts` / `user-read.test.ts`，协议层
 * （405/404/401 次序、信封）在宿主 `backend-ts/tests/contracts/user.test.ts`。
 *
 * ## 三件必须钉住的事
 *
 * 1. **只有两个 SIMPLE_LIST 别名**：`simple-list` / `list-all-simple` 存在，
 *    `list` / `list-all` / `list-simple` 是 `NOT_HANDLED`（→ 404），
 *    `GET list-by-condition` 也是 `NOT_HANDLED`（POST 那条存在 → 405）。
 *    照抄部门那六条会让匿名探测从 404 变 401。
 * 2. **`page` 的解析次序**：`createTime → username → mobile → status → deptId →
 *    roleId → pageNo → pageSize`，所以 `?status=abc&pageSize=abc` 报 `status`。
 * 3. **两条请求体通道**：写侧（`create` / `upsert` / `update` / `update-password` /
 *    `update-status`）走严格的 `receiveJsonBody`（`text/plain` → 400），
 *    `list-by-condition` 走宽容的 `receiveTextBody`（`text/plain` → 200）。
 *    这两条在 JVM 上是 `call.receive<T>()` 与 `receiveOptionalCrudEntity` 的差别。
 */
function admin(): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: 2002, permissions: [], roles: [] },
    visitTenantId: 2002,
  }
}

interface Calls {
  readonly simpleList: (number | null)[]
  readonly page: { pageNo: number; pageSize: number; query: unknown; tenant: number | null }[]
  readonly one: { id: string; tenant: number | null }[]
  readonly listByCondition: { body: unknown; tenant: number | null }[]
  readonly create: unknown[]
  readonly upsert: unknown[]
  readonly update: unknown[]
  readonly updatePassword: unknown[]
  readonly updateStatus: unknown[]
  readonly remove: string[]
  readonly deleteList: (readonly string[])[]
}

function recording() {
  const calls: Calls = {
    simpleList: [], page: [], one: [], listByCondition: [],
    create: [], upsert: [], update: [], updatePassword: [], updateStatus: [],
    remove: [], deleteList: [],
  }
  const read = {
    async findSimpleList(tenant: number | null) {
      calls.simpleList.push(tenant)
      return []
    },
    async findPage(pageNo: number, pageSize: number, query: unknown, tenant: number | null) {
      calls.page.push({ pageNo, pageSize, query, tenant })
      return { list: [], total: '0' }
    },
    async findOne(id: string, tenant: number | null) {
      calls.one.push({ id, tenant })
      return null
    },
    async findListByCondition(body: unknown, tenant: number | null) {
      calls.listByCondition.push({ body, tenant })
      return []
    },
  }
  const write = {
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
    async updatePassword(_context: HttpContext, body: unknown) {
      calls.updatePassword.push(body)
      return true
    },
    async updateStatus(_context: HttpContext, body: unknown) {
      calls.updateStatus.push(body)
      return true
    },
    async delete(_context: HttpContext, id: string) {
      calls.remove.push(id)
      return true
    },
    async deleteList(_context: HttpContext, ids: readonly string[]) {
      calls.deleteList.push(ids)
      return true
    },
  }
  const app = new UserController(
    read as unknown as UserReadService,
    write as unknown as UserWriteService,
  ).routeApp
  return { calls, app }
}

async function call<C extends HttpContext>(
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

/** `app.routes` 反查出来的端点表（`METHOD path`，排序后比）。 */
function routesOf(app: RouteApp<HttpContext>): string[] {
  return [...app.routes].map((route) => `${route.method} ${route.path}`).sort()
}

async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

describe('/system/user 的端点表', () => {
  test('14 个 CRUD 端点 + 3 个 Excel 预留，**只有两个** SIMPLE_LIST 别名', () => {
    const { app } = recording()
    expect(routesOf(app)).toEqual([
      'DELETE /system/user/delete',
      'DELETE /system/user/delete-list',
      'GET /system/user/export-excel',
      'GET /system/user/get',
      'GET /system/user/get-import-template',
      'GET /system/user/list-all-simple',
      'GET /system/user/page',
      'GET /system/user/simple-list',
      'POST /system/user/create',
      'POST /system/user/import',
      'POST /system/user/list-by-condition',
      'POST /system/user/upsert',
      'PUT /system/user/update',
      'PUT /system/user/update-password',
      'PUT /system/user/update-status',
    ])
  })

  test('`list` / `list-all` / `list-simple` 与 `GET list-by-condition` 都不存在（NOT_HANDLED）', async () => {
    const { app } = recording()
    for (const alias of ['/list', '/list-all', '/list-simple']) {
      expect(await call(app, `/system/user${alias}`)).toBe(NOT_HANDLED)
    }
    expect(await call(app, '/system/user/list-by-condition')).toBe(NOT_HANDLED)
  })

  test('Excel 三条是预留（NOT_HANDLED → 404），不是空实现', async () => {
    const { app } = recording()
    expect(await call(app, '/system/user/export-excel')).toBe(NOT_HANDLED)
    expect(await call(app, '/system/user/get-import-template')).toBe(NOT_HANDLED)
    expect(await call(app, '/system/user/import', { method: 'POST' })).toBe(NOT_HANDLED)
  })
})

describe('/system/user 的参数解析', () => {
  test('两个 simple-list 别名都回精简列表，并**忽略**全部 query', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/simple-list', { query: 'status=0&pageNo=99&status=abc' })
    await call(app, '/system/user/list-all-simple')
    expect(calls.simpleList).toEqual([2002, 2002])
  })

  test('page 的六个条件 + 两个分页参数按序交给服务', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/page', {
      query: 'createTime=2024-01-01 00:00:00&createTime=2024-12-31 23:59:59&username=dz&mobile=139&status=1&deptId=101&roleId=1&pageNo=2&pageSize=5',
    })
    expect(calls.page).toEqual([{
      pageNo: 2,
      pageSize: 5,
      query: {
        createTimeRange: ['2024-01-01 00:00:00', '2024-12-31 23:59:59'],
        username: 'dz',
        mobile: '139',
        status: 1,
        deptId: '101',
        roleId: '1',
      },
      tenant: 2002,
    }])
  })

  test('pageNo / pageSize 缺省是 1 / 10', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/page')
    expect(calls.page[0]).toMatchObject({ pageNo: 1, pageSize: 10 })
  })

  test('`pageNo=abc&pageSize=abc` 报 pageNo；`status=abc&pageSize=abc` 报 status（次序是契约）', async () => {
    const { app } = recording()
    await expectValidation(
      call(app, '/system/user/page', { query: 'pageNo=abc&pageSize=abc' }),
      '请求参数 pageNo 格式错误',
    )
    await expectValidation(
      call(app, '/system/user/page', { query: 'status=abc&pageSize=abc' }),
      '请求参数 status 格式错误',
    )
    await expectValidation(
      call(app, '/system/user/page', { query: 'mobile=a&mobile=b&status=abc' }),
      '请求参数 mobile 格式错误',
    )
  })

  test('`deptId` 是 int64：2147483648 合法（不按 int32 判）', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/page', { query: 'deptId=2147483648' })
    expect(calls.page[0]).toMatchObject({ query: { deptId: '2147483648' } })
  })

  test('`get?id=` 走 legacyIdentifier：缺键 400 / 空串 400', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/get', { query: 'id=2125187632598831104' })
    expect(calls.one).toEqual([{ id: '2125187632598831104', tenant: 2002 }])
    await expectValidation(call(app, '/system/user/get'), '请求参数 id 不能为空')
    await expectValidation(call(app, '/system/user/get', { query: 'id=' }), '请求参数 id 格式错误')
  })

  test('`delete?id=` 与 `delete-list?ids=`：逗号不是分隔符', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/delete', { method: 'DELETE', query: 'id=7' })
    expect(calls.remove).toEqual(['7'])
    await call(app, '/system/user/delete-list', { method: 'DELETE', query: 'ids=7&ids=8' })
    expect(calls.deleteList).toEqual([['7', '8']])
    await expectValidation(
      call(app, '/system/user/delete-list', { method: 'DELETE', query: 'ids=1,2' }),
      '请求参数 ids 格式错误',
    )
  })
})

describe('/system/user 的两条请求体通道', () => {
  test('写侧五条走严格通道：`text/plain` 是 400（与 list-by-condition 相反）', async () => {
    const { app } = recording()
    const message = '请求体缺失、格式错误或 Content-Type 不受支持'
    for (const [method, path] of [
      ['POST', '/system/user/create'],
      ['POST', '/system/user/upsert'],
      ['PUT', '/system/user/update'],
      ['PUT', '/system/user/update-password'],
      ['PUT', '/system/user/update-status'],
    ] as readonly (readonly [string, string])[]) {
      await expectValidation(
        call(app, path, { method, rawBody: '{"username":"zw1"}', contentType: 'text/plain' }),
        message,
      )
    }
  })

  test('`list-by-condition` 走宽容通道：`text/plain` 也 200，空体是「无条件」', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/list-by-condition', {
      method: 'POST', rawBody: '{"username":"dz"}', contentType: 'text/plain',
    })
    await call(app, '/system/user/list-by-condition', { method: 'POST', rawBody: '' })
    await call(app, '/system/user/list-by-condition', { method: 'POST', rawBody: 'null' })
    expect(calls.listByCondition).toEqual([
      { body: { username: 'dz' }, tenant: 2002 },
      { body: {}, tenant: 2002 },
      { body: {}, tenant: 2002 },
    ])
  })

  test('写侧把解析后的对象交给服务', async () => {
    const { calls, app } = recording()
    await call(app, '/system/user/create', {
      method: 'POST',
      body: { username: 'zw1', password: 'abcd1234', status: 1, userType: 1 },
    })
    await call(app, '/system/user/update-password', {
      method: 'PUT', body: { id: 7, password: 'abcd1234' },
    })
    await call(app, '/system/user/update-status', { method: 'PUT', body: { id: 7, status: 0 } })
    expect(calls.create).toEqual([{ username: 'zw1', password: 'abcd1234', status: 1, userType: 1 }])
    expect(calls.updatePassword).toEqual([{ id: 7, password: 'abcd1234' }])
    expect(calls.updateStatus).toEqual([{ id: 7, status: 0 }])
  })

  test('无令牌时先 401，不解析请求体（否则文案泄露端点存在）', async () => {
    const { app } = recording()
    let thrown: unknown = null
    try {
      await call(app, '/system/user/create', {
        method: 'POST',
        rawBody: '{bad json',
        context: { visitTenantId: 2002 } as HttpContext,
      })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(true)
    expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('authentication')
  })
})
