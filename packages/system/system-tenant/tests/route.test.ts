import { describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type CallContext } from '@zjarlin/platform-http/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import type { RouteApp } from '@zjarlin/platform-http/backend'
import {
  TenantPackageReadService,
  TenantReadService,
  TenantSiteService,
  tenantPackageRouteApp,
  tenantRouteApp,
} from '../backend/index.ts'

/**
 * 两条 `/system/*` 路由的**协议**契约：鉴权先于解析、六个别名各自命中、
 * 派发参数（`pageNo` / `pageSize` / `id`）的边界文案、以及写侧五条必须是
 * `NOT_HANDLED`（让适配器回 404 而不是空结果）。
 *
 * 这里用**记录实现**而不是真库：要证明的是「协议怎么翻成语义」，
 * 而「语义怎么落库」在 `tenant-read.test.ts` / `tenant-site.test.ts` 用真 sql.js
 * 证明。两份分开后，改 SQL 不会让这一份跟着变，也才能精确断言
 * 「鉴权失败时根本没碰业务」。
 */

interface Recorded {
  readonly simpleList: Record<string, readonly string[]>[]
  readonly page: { pageNo: number; pageSize: number; conditions: Record<string, readonly string[]> }[]
  readonly listByCondition: unknown[]
  readonly findOne: string[]
  readonly resolve: string[]
}

function recordingRead() {
  const calls: Recorded = { simpleList: [], page: [], listByCondition: [], findOne: [], resolve: [] }
  const read = {
    async findSimpleList(conditions: Record<string, readonly string[]> = {}) {
      calls.simpleList.push(conditions)
      return []
    },
    async findPage(pageNo: number, pageSize: number, conditions: Record<string, readonly string[]> = {}) {
      calls.page.push({ pageNo, pageSize, conditions })
      return { list: [], total: '0' }
    },
    async findListByCondition(condition: unknown) {
      calls.listByCondition.push(condition)
      return []
    },
    async findOne(id: string) {
      calls.findOne.push(id)
      return null
    },
    async resolve(website: string) {
      calls.resolve.push(website)
      return null
    },
  }
  return { calls, read }
}

/** 造一个只带 principal 的上下文；`authorization` 与令牌内容无关，只读角色。 */
function contextOf(roles: readonly string[]): CallContext {
  return { principal: principal({ userId: 1, roles }), visitTenantId: null, accessToken: 'token' }
}

const ADMIN = contextOf(['super_admin'])

/** 选一个靶路径：root 是 ENDPOINT 时才打；否则抛。 */
async function call(
  module: RouteApp<CallContext>,
  input: {
    readonly method: string
    readonly path: string
    readonly context?: CallContext
    readonly query?: string
    readonly rawBody?: string
    readonly contentType?: string | null
  },
): Promise<unknown> {
  const url = `http://route.test${input.path}${input.query === undefined ? '' : `?${input.query}`}`
  const headers = new Headers()
  const contentType = input.contentType === undefined ? 'application/json' : input.contentType
  if (contentType !== null) headers.set('content-type', contentType)
  const init: RequestInit = { method: input.method, headers }
  if (input.rawBody !== undefined) init.body = input.rawBody
  const request = new Request(url, init)
  return module.handle({
    request,
    context: input.context ?? ADMIN,
    path: input.path,
    query: new URL(url).searchParams,
  })
}

/** 找模块里某条路径的 `anonymous` 标注（没这条路由就抛）。 */
function anonymousOf(module: RouteApp<CallContext>, method: string, path: string): boolean {
  const route = module.routes.find((route) => route.method === method && route.path === path)
  if (route === undefined) {
    throw new Error(`路由表里没有 ${method} ${path}`)
  }
  return route.anonymous === true
}

/** 断言一次调用抛平台错误并带指定文案。 */
async function expectRejected(
  run: () => Promise<unknown>,
  kind: string,
  message: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await run()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { readonly kind: string }).kind).toBe(kind)
  expect((thrown as Error).message).toBe(message)
}

function tenantModule() {
  const { calls, read } = recordingRead()
  const site = { resolve: read.resolve }
  return {
    calls,
    read,
    module: tenantRouteApp(read as unknown as TenantReadService, site as unknown as TenantSiteService),
  }
}

function packageModule() {
  const { calls, read } = recordingRead()
  return {
    calls,
    module: tenantPackageRouteApp(read as unknown as TenantPackageReadService),
  }
}

describe('路由表：端点集合与匿名标注', () => {
  test('`/system/tenant` 共 15 条：6 别名 + get-by-website + page + get + POST list-by-condition + 5 写侧 reserved', () => {
    const { module } = tenantModule()
    // Excel 三端点在 JVM 上**四个方法全 404**（两个契约的 `excel` 都是 `null`），
    // 所以这里**一条都不能有** —— 不是用 reserved 补，那会让它们变成 405。
    const paths = module.routes.map((route) => `${route.method} ${route.path}`)
    expect(paths).toHaveLength(15)
    expect(paths).not.toContain('GET /system/tenant/export-excel')
    expect(paths).not.toContain('GET /system/tenant/get-import-template')
    expect(paths).not.toContain('POST /system/tenant/import')
    // 六个别名 + page + get 都是 GET。
    for (const alias of ['simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple', 'page', 'get', 'get-by-website']) {
      expect(paths).toContain(`GET /system/tenant/${alias}`)
    }
    expect(paths).toContain('POST /system/tenant/list-by-condition')
    // 写侧五条必须在表里（匿名探测回 401 而不是 404，否则等于泄露「哪些还没迁」）。
    expect(paths).toContain('POST /system/tenant/create')
    expect(paths).toContain('POST /system/tenant/upsert')
    expect(paths).toContain('PUT /system/tenant/update')
    expect(paths).toContain('DELETE /system/tenant/delete')
    expect(paths).toContain('DELETE /system/tenant/delete-list')
  })

  test('`/system/tenant-package` 共 14 条：没有 `get-by-website`', () => {
    const { module } = packageModule()
    const paths = module.routes.map((route) => `${route.method} ${route.path}`)
    expect(paths).toHaveLength(14)
    expect(paths).not.toContain('GET /system/tenant-package/get-by-website')
    expect(paths).not.toContain('GET /system/tenant-package/export-excel')
  })

  test('只有 `get-by-website` 标了 `anonymous`（其余全要令牌）', () => {
    const { module } = tenantModule()
    expect(anonymousOf(module, 'GET', '/system/tenant/get-by-website')).toBe(true)
    for (const alias of ['simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple', 'page', 'get']) {
      expect(anonymousOf(module, 'GET', `/system/tenant/${alias}`)).toBe(false)
    }
    const { module: packages } = packageModule()
    for (const route of packages.routes) {
      expect(route.anonymous === true).toBe(false)
    }
  })
})

describe('鉴权先于解析', () => {
  test('没有主体时六个别名、page、get 都是 401，且**不碰业务**', async () => {
    const { calls, module } = tenantModule()
    const anonymous: CallContext = { principal: null, visitTenantId: null, accessToken: null }
    for (const alias of ['simple-list', 'list', 'list-all', 'list-simple', 'list-all-simple']) {
      await expectRejected(
        () => call(module, { method: 'GET', path: `/system/tenant/${alias}`, context: anonymous }),
        'authentication',
        '未登录或令牌已失效',
      )
    }
    // `?pageNo=abc` 这种非法参数在**没有令牌时**不该被解析 —— 否则未授权调用方
    // 能靠 400/401 的差别探出参数表。
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/page', context: anonymous, query: 'pageNo=abc' }),
      'authentication',
      '未登录或令牌已失效',
    )
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/get', context: anonymous }),
      'authentication',
      '未登录或令牌已失效',
    )
    expect(calls.simpleList).toEqual([])
    expect(calls.page).toEqual([])
    expect(calls.findOne).toEqual([])
  })

  test('`get-by-website` 是匿名的：无主体也进业务', async () => {
    const { calls, module } = tenantModule()
    const anonymous: CallContext = { principal: null, visitTenantId: null, accessToken: null }
    const result = await call(module, {
      method: 'GET',
      path: '/system/tenant/get-by-website',
      context: anonymous,
      query: 'website=probe.example.test',
    })
    expect(result).toBeNull()
    expect(calls.resolve).toEqual(['probe.example.test'])
  })
})

describe('六个别名与 page 的入参解析', () => {
  test('六个别名把 query 解析成「参数 → 单值数组」，重复键取第一个', async () => {
    const { calls, module } = tenantModule()
    await call(module, {
      method: 'GET',
      path: '/system/tenant/list',
      // `?status=1&status=0` 在 Kotlin 上是 `entries().associate{…}`，
      // 后覆盖前、净效果取第一个且不报错。`?pageNo=abc` 在别名上被**完全忽略**。
      query: 'status=1&status=0&name=北玻&pageNo=abc&zzz=1',
    })
    expect(calls.simpleList).toEqual([{ status: ['1'], name: ['北玻'] }])
  })

  test('`page` 的 `pageNo` / `pageSize` 缺省 1 / 10', async () => {
    const { calls, module } = tenantModule()
    expect(await call(module, { method: 'GET', path: '/system/tenant/page' }))
      .toEqual({ list: [], total: '0' })
    expect(calls.page[0]).toEqual({ pageNo: 1, pageSize: 10, conditions: {} })
  })

  test('`pageNo` / `pageSize` 重复键是 400（与别名上的「取第一个」相反）', async () => {
    const { module } = tenantModule()
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/page', query: 'pageNo=1&pageNo=2' }),
      'validation',
      '请求参数 pageNo 格式错误',
    )
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/page', query: 'pageSize=1&pageSize=2' }),
      'validation',
      '请求参数 pageSize 格式错误',
    )
  })

  test('`pageNo` / `pageSize` 空串与越界都是 400', async () => {
    const { module } = tenantModule()
    for (const query of ['pageNo=', 'pageNo=abc', 'pageNo=2147483648']) {
      await expectRejected(
        () => call(module, { method: 'GET', path: '/system/tenant/page', query }),
        'validation',
        '请求参数 pageNo 格式错误',
      )
    }
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/page', query: 'pageSize=2147483648' }),
      'validation',
      '请求参数 pageSize 格式错误',
    )
  })

  test('`page` 先解析两个分页参数、再解析条件（报 `pageNo` 而不是条件里的问题）', async () => {
    const { module } = tenantModule()
    // 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
    // `pageNo` → `pageSize` → `crudQueryConditions`。反过来的话
    // `?pageNo=abc&status=abc` 会报 `status`。
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/page', query: 'pageNo=abc&status=abc' }),
      'validation',
      '请求参数 pageNo 格式错误',
    )
  })

  test('`get?id=` 的三种边界：缺参数 / 空串 / 非数字', async () => {
    const { calls, module } = tenantModule()
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/get' }),
      'validation',
      '请求参数 id 不能为空',
    )
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/get', query: 'id=' }),
      'validation',
      '请求参数 id 格式错误',
    )
    await expectRejected(
      () => call(module, { method: 'GET', path: '/system/tenant/get', query: 'id=abc' }),
      'validation',
      '请求参数 id 格式错误',
    )
    // 19 位主键走字符串，不经 `Number`。
    await call(module, { method: 'GET', path: '/system/tenant/get', query: 'id=2080523674778288146' })
    expect(calls.findOne).toEqual(['2080523674778288146'])
  })

  test('`get-by-website` 的 `website` 重复键取第一个（不 400）', async () => {
    const { calls, module } = tenantModule()
    await call(module, {
      method: 'GET',
      path: '/system/tenant/get-by-website',
      query: 'website=a&website=b',
    })
    // Kotlin 是 `val website: String by call.queryParameters`（委托取第一个）。
    expect(calls.resolve).toEqual(['a'])
  })

  test('`get-by-website` 缺参数时把空串交给 Service（由它报「不能为空」）', async () => {
    const { calls, module } = tenantModule()
    await call(module, { method: 'GET', path: '/system/tenant/get-by-website' })
    expect(calls.resolve).toEqual([''])
  })

  test('`POST list-by-condition` 用宽容判据：空体 / `null` / 坏 Content-Type 都能进', async () => {
    const { calls, module } = tenantModule()
    // Kotlin 走 `receiveOptionalCrudEntity` = `receiveText()` + `readValue`，
    // 不看 Content-Type、空体与字面量 `null` 都当「不带条件」。
    for (const input of [
      {},
      { rawBody: '' },
      { rawBody: 'null' },
      { rawBody: '{"name":"北玻"}', contentType: 'text/plain' },
    ] as const) {
      await call(module, { method: 'POST', path: '/system/tenant/list-by-condition', ...input })
    }
    expect(calls.listByCondition).toEqual([{}, {}, {}, { name: '北玻' }])
  })
})

describe('`/system/tenant-package` 的读侧', () => {
  test('六个别名 / page / get / POST list-by-condition 全部落到同一个 Service', async () => {
    const { calls, module } = packageModule()
    await call(module, { method: 'GET', path: '/system/tenant-package/simple-list', query: 'status=0' })
    expect(calls.simpleList).toEqual([{ status: ['0'] }])
    await call(module, { method: 'GET', path: '/system/tenant-package/page', query: 'pageNo=2&pageSize=5' })
    expect(calls.page).toEqual([{ pageNo: 2, pageSize: 5, conditions: {} }])
    await call(module, { method: 'GET', path: '/system/tenant-package/get', query: 'id=111' })
    expect(calls.findOne).toEqual(['111'])
    await call(module, { method: 'POST', path: '/system/tenant-package/list-by-condition', rawBody: '{"menuIds":[1]}' })
    expect(calls.listByCondition).toEqual([{ menuIds: [1] }])
  })

  test('套餐的条件参数只有三个：`name` / `remark` / `status`（多传的被忽略）', async () => {
    const { calls, module } = packageModule()
    await call(module, {
      method: 'GET',
      path: '/system/tenant-package/list',
      query: 'name=a&remark=b&status=0&menuIds=1&accountCount=5',
    })
    // `menuIds` / `accountCount` 不在 `MODEL:tenantPackage.queryFields` 里，
    // 于是既不参与过滤也不报错（未知键被忽略）。
    expect(calls.simpleList).toEqual([{ name: ['a'], remark: ['b'], status: ['0'] }])
  })
})

describe('写侧五条：`reserved` 让适配器回 404（不是空结果）', () => {
  test('十个写端点（两个模块 × 五条）都回 `NOT_HANDLED`', async () => {
    const { module } = tenantModule()
    const { module: packages } = packageModule()
    const cases: readonly { readonly module: RouteApp<CallContext>; readonly method: string; readonly path: string }[] = [
      { module, method: 'POST', path: '/system/tenant/create' },
      { module, method: 'POST', path: '/system/tenant/upsert' },
      { module, method: 'PUT', path: '/system/tenant/update' },
      { module, method: 'DELETE', path: '/system/tenant/delete' },
      { module, method: 'DELETE', path: '/system/tenant/delete-list' },
      { module: packages, method: 'POST', path: '/system/tenant-package/create' },
      { module: packages, method: 'POST', path: '/system/tenant-package/upsert' },
      { module: packages, method: 'PUT', path: '/system/tenant-package/update' },
      { module: packages, method: 'DELETE', path: '/system/tenant-package/delete' },
      { module: packages, method: 'DELETE', path: '/system/tenant-package/delete-list' },
    ]
    for (const { module: target, method, path } of cases) {
      expect(await call(target, { method, path })).toBe(NOT_HANDLED)
    }
  })
})
