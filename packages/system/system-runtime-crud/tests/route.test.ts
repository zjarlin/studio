import { describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http/shared'
import { NOT_HANDLED } from '@zjarlin/platform-http/backend'
import { runtimeCrudRouteApp } from '../backend/route.ts'
import type { RuntimeCrudApi } from '../backend/database-runtime.ts'

/**
 * `/runtime-crud/**` 六个端点的协议判据。
 *
 * 这六条曾经写在 `@zjarlin/system-api` 的 `legacy-app.ts` 里：一张手写的
 * `BUILTIN_ROUTES` 声明表 + `builtinRequest` 里的 `if (path === … && method === …)`。
 * 搬进本包（`defineRouteApp` → `new Elysia()`）时最容易走样的是三处，也是这一份守的东西：
 *
 * 1. **动态段必须自己解码**。Elysia 的 `params.code` 对非法百分号给 `undefined`
 *    （实测），而旧协议回的是 `400 资源编码非法`；直接读 `params` 会让那条 400
 *    静默变成「资源不存在」。
 * 2. **`delete` 的 `id` 在路由边界判空**（`缺少主键` 是 400，不是「资源不存在」）。
 * 3. **`page` 的查询串重复键取最后一个**（与 `legacySingleParameter` 的「重复键 400」
 *    是两条不同的通道，不能统一）。
 *
 * 数据行为（SQL、权限、租户）由 `database-runtime.test.ts` 用真 sql.js 证明；
 * 这里只测协议，所以 facade 是记录实现。
 */
const SIGNED_IN: HttpContext = {
  principal: principal({ userId: 7, userType: 1, tenantId: 2002, permissions: [], roles: ['operator'] }),
  visitTenantId: 2002,
  accessToken: 'access-token',
}

function facade() {
  const calls: { operation: string; args: readonly unknown[] }[] = []
  const api: RuntimeCrudApi = {
    async resources() {
      calls.push({ operation: 'resources', args: [] })
      return []
    },
    async metadata(code) {
      calls.push({ operation: 'metadata', args: [code] })
      return { code }
    },
    async page(code, _context, query) {
      calls.push({ operation: 'page', args: [code, query] })
      return { list: [], total: 0 }
    },
    async create(code, _context, input) {
      calls.push({ operation: 'create', args: [code, input] })
      return null
    },
    async update(code, _context, input) {
      calls.push({ operation: 'update', args: [code, input] })
      return true
    },
    async delete(code, _context, id) {
      calls.push({ operation: 'delete', args: [code, id] })
      return true
    },
  }
  return { api, calls }
}

/**
 * 调一条路由。
 *
 * `target` 是「路径 + 可选查询串」；交给处理器的 `path` **必须剥掉查询串** ——
 * 真实适配器就是这么传的（`routePath()` 只取 `pathname`）。不剥的话
 * 从 URL 原文取动态段的处理器会把 `?id=1` 当成段的一部分，而那种错法
 * 只在带查询串的端点上出现，正好是最容易漏测的那一半。
 */
async function call(
  app: ReturnType<typeof runtimeCrudRouteApp>,
  target: string,
  init: { method?: string; raw?: string } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  const request = new Request(`http://localhost/admin-api${target}`, {
    method: init.method ?? 'GET',
    ...(init.raw === undefined ? {} : { body: init.raw, headers: { 'content-type': 'application/json' } }),
  })
  const url = new URL(request.url)
  return app.handle({
    request,
    path: url.pathname.replace(/^\/admin-api/, ''),
    query: url.searchParams,
    context: SIGNED_IN,
  })
}

/**
 * 取出平台错误的 `{kind, message}` **普通对象**。
 *
 * 不直接返回那个 `Error`：`Error` 的 `message` 是不可枚举属性，`{...error}`
 * 展开后拿不到它 —— 断言会变成「期望有 message、实际没有」，看起来像实现错了。
 */
async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isPlatformError(error)) return { kind: error.kind, message: error.message }
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}

describe('runtime CRUD 路由', () => {
  test('路由表就是六条，动态段用 `:code`', () => {
    const { api } = facade()
    expect(runtimeCrudRouteApp(api).routes).toEqual([
      { method: 'GET', path: '/runtime-crud/resources' },
      { method: 'GET', path: '/runtime-crud/:code/metadata' },
      { method: 'GET', path: '/runtime-crud/:code/page' },
      { method: 'POST', path: '/runtime-crud/:code/create' },
      { method: 'PUT', path: '/runtime-crud/:code/update' },
      { method: 'DELETE', path: '/runtime-crud/:code/delete' },
    ])
  })

  test('六个操作各自把 code 与参数交给同一 facade', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudRouteApp(api)

    await call(app, '/runtime-crud/resources')
    await call(app, '/runtime-crud/orders/metadata')
    await call(app, '/runtime-crud/orders/page?pageNo=2&orderBy=name')
    await call(app, '/runtime-crud/orders/create', { method: 'POST', raw: '{"name":"甲"}' })
    await call(app, '/runtime-crud/orders/update', { method: 'PUT', raw: '{"id":"1","name":"乙"}' })
    await call(app, '/runtime-crud/orders/delete?id=1', { method: 'DELETE' })

    expect(calls).toEqual([
      { operation: 'resources', args: [] },
      { operation: 'metadata', args: ['orders'] },
      { operation: 'page', args: ['orders', { pageNo: '2', orderBy: 'name' }] },
      { operation: 'create', args: ['orders', { name: '甲' }] },
      { operation: 'update', args: ['orders', { id: '1', name: '乙' }] },
      { operation: 'delete', args: ['orders', '1'] },
    ])
  })

  /**
   * 实测（bun 1.4.2 + elysia）：`params.code` 对这两种路径都是 `undefined`，
   * 而旧协议对它们回的是 `400 资源编码非法`。所以处理器必须从 URL 原文取段。
   */
  test('非法百分号是 400 资源编码非法，不是「资源不存在」也不是 500', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudRouteApp(api)
    for (const path of ['/runtime-crud/%E0%A4%A/metadata', '/runtime-crud/%zz/metadata']) {
      const error = await rejectionOf(call(app, path))
      expect({ path, ...error }).toMatchObject({ path, kind: 'validation', message: '资源编码非法' })
    }
    expect(calls).toEqual([])
  })

  test('编码的斜杠是数据不是分隔符：`a%2Fb` 是一个资源编码', async () => {
    const { api, calls } = facade()
    await call(runtimeCrudRouteApp(api), '/runtime-crud/a%2Fb/metadata')
    expect(calls).toEqual([{ operation: 'metadata', args: ['a/b'] }])
  })

  test('delete 缺 id 在路由边界拒绝「缺少主键」', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudRouteApp(api)
    for (const path of ['/runtime-crud/orders/delete', '/runtime-crud/orders/delete?id=']) {
      const error = await rejectionOf(call(app, path, { method: 'DELETE' }))
      expect({ path, ...error }).toMatchObject({ path, kind: 'validation', message: '缺少主键' })
    }
    expect(calls).toEqual([])
  })

  test('page 的重复键取最后一个（与 legacySingleParameter 的 400 是两条通道）', async () => {
    const { api, calls } = facade()
    await call(runtimeCrudRouteApp(api), '/runtime-crud/orders/page?pageNo=2&pageNo=1')
    expect(calls).toEqual([{ operation: 'page', args: ['orders', { pageNo: '1' }] }])
  })

  test('请求体判据是 receiveObjectBody：空体与非对象各一句', async () => {
    const { api } = facade()
    const app = runtimeCrudRouteApp(api)
    expect((await rejectionOf(call(app, '/runtime-crud/orders/create', { method: 'POST' }))).message)
      .toBe('JSON 格式非法')
    expect((await rejectionOf(call(app, '/runtime-crud/orders/create', {
      method: 'POST', raw: 'null',
    }))).message).toBe('请求必须是 JSON 对象')
  })

  test('未注册的子路径交回 NOT_HANDLED', async () => {
    const { api } = facade()
    const app = runtimeCrudRouteApp(api)
    for (const path of ['/runtime-crud/orders/unknown', '/runtime-crud']) {
      expect({ path, result: await call(app, path) }).toEqual({ path, result: NOT_HANDLED })
    }
  })
})
