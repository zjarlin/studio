import { describe, expect, test } from 'bun:test'
import { principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED, ROUTE_CONTEXT, routeSpecsOf } from '@zjarlin/platform-http/backend'
import { runtimeCrudHttpPlugin } from '../backend/route.ts'
import { RuntimeCrudController } from '../backend/controller/runtime-crud-controller.ts'
import type { RuntimeCrud, RuntimeCrudApi } from '../backend/database-runtime.ts'

/**
 * `/runtime-crud/**` 六个端点的协议判据。
 *
 * 这六条曾经写在 `@zjarlin/system-api` 的 `legacy-app.ts` 里：一张手写的
 * `BUILTIN_ROUTES` 声明表 + `builtinRequest` 里的 `if (path === … && method === …)`。
 * 搬进本包（`defineHttpPlugin` → `new Elysia()`）时最容易走样的是三处，也是这一份守的东西：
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
  principal: principal({ userId: 7, userType: 1, tenantId: '2002', permissions: [], roles: ['operator'] }),
  visitTenantId: '2002',
  accessToken: 'access-token',
}

function facade() {
  const calls: { operation: string; args: readonly unknown[] }[] = []
  const api: RuntimeCrudApi = {
    async registrableTables() {
      calls.push({ operation: 'registrableTables', args: [] })
      return { tables: [] }
    },
    async registrationDraft(_context, input) {
      calls.push({ operation: 'registrationDraft', args: [input] })
      return { code: input.table, definition: {}, schema: {}, excluded: [], problems: [] }
    },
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

class RouteRejection extends Error {
  readonly kind: string

  constructor(kind: string, message: string) {
    super(message)
    this.name = 'RouteRejection'
    this.kind = kind
  }
}

function kindOfStatus(status: number): string {
  switch (status) {
    case 400: return 'validation'
    case 401: return 'authentication'
    case 403: return 'authorization'
    case 404: return 'notFound'
    case 409: return 'conflict'
    default: return status >= 500 ? 'internal' : 'unknown'
  }
}

/**
 * 调一条路由。
 *
 * `createRoutePlugin` 返回的是**官方 Elysia 实例**，直接 `app.handle(request)`。
 * 宿主鉴权后把登录态挂在 `Request` 的 `ROUTE_CONTEXT` 符号上，这里照同一条通道挂 ——
 * 处理器不重新解析令牌，也拿不到 `handle()` 的第二个参数。
 *
 * `target` 是「路径 + 可选查询串」。网关注入的 `/admin-api` 前缀在到达 Elysia 前剥掉，
 * 因为本插件注册的是 `/runtime-crud/**`。Elysia 原生 404 映射回平台的 `NOT_HANDLED`；
 * 平台错误响应是带 HTTP 状态码的 JSON，这里归一成可断言的 `{kind,message}`。
 */
async function call(
  app: ReturnType<typeof runtimeCrudHttpPlugin>,
  target: string,
  init: { method?: string; raw?: string } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  const path = target.startsWith('/admin-api') ? target.slice('/admin-api'.length) : target
  const request = new Request(`http://localhost${path}`, {
    method: init.method ?? 'GET',
    ...(init.raw === undefined ? {} : { body: init.raw, headers: { 'content-type': 'application/json' } }),
  })
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = SIGNED_IN

  const response = await app.handle(request)
  if (response.status === 404) return NOT_HANDLED

  const text = await response.text()
  if (response.status >= 400) {
    let payload: unknown
    try {
      payload = text.length === 0 ? undefined : JSON.parse(text)
    } catch {
      payload = undefined
    }
    const body = payload !== null && typeof payload === 'object'
      ? payload as { readonly kind?: unknown; readonly message?: unknown; readonly msg?: unknown }
      : undefined
    const kind = typeof body?.kind === 'string' ? body.kind : kindOfStatus(response.status)
    const message = typeof body?.message === 'string'
      ? body.message
      : typeof body?.msg === 'string'
        ? body.msg
        : text.length > 0 ? text : `HTTP ${response.status}`
    throw new RouteRejection(kind, message)
  }
  return text.length === 0 ? null : JSON.parse(text)
}

/**
 * 取出路由错误的 `{kind, message}` **普通对象**。
 *
 * `RouteRejection` 是 harness 内部形状；这里只把两个字段复制成普通对象，
 * 既保留 `{...error}` 的可枚举语义，也不会把真实异常吞成「期望的 400」。
 */
async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await promise
  } catch (error) {
    if (error instanceof RouteRejection) return { kind: error.kind, message: error.message }
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}

describe('runtime CRUD 路由', () => {
  test('路由表就是八条，动态段用 `:code`', () => {
    const { api } = facade()
    // `summary` / `tags` 是接口文档字段（`RouteMeta` 的 `detail` 槽），六条各一句、
    // 共用**一个**中文栏目 —— 接口库按 `tags` 分栏，六个动作必须是同一栏。
    //
    // 这张表写成整表而不是「长度 + 首条」：多注册一条、少注册一条、或者把静态段
    // 写成动态段（`/resources` → `/:code/metadata` 那类）都要立刻看得见。
    const tag = '运行期 CRUD'
    expect(routeSpecsOf(runtimeCrudHttpPlugin(api))).toEqual([
      { method: 'GET', path: '/runtime-crud/resources', summary: '查询已登记的运行期资源清单', tags: [tag] },
      // 两条登记入口（第三十四轮）。它们**必须**是静态段：`/:code/metadata` 这类动态段
      // 会让 `GET /runtime-crud/tables` 命中「资源编码 = tables」那条，而症状是
      // 「登记入口 404 资源不存在」，看起来像功能没装。
      { method: 'GET', path: '/runtime-crud/tables', summary: '查询可登记为运行期资源的表', tags: [tag] },
      { method: 'GET', path: '/runtime-crud/registration/draft', summary: '按表结构生成资源登记草案', tags: [tag] },
      { method: 'GET', path: '/runtime-crud/:code/metadata', summary: '查询资源描述符（列定义与主键）', tags: [tag] },
      { method: 'GET', path: '/runtime-crud/:code/page', summary: '分页查询资源记录', tags: [tag] },
      { method: 'POST', path: '/runtime-crud/:code/create', summary: '新建资源记录', tags: [tag] },
      { method: 'PUT', path: '/runtime-crud/:code/update', summary: '更新资源记录', tags: [tag] },
      { method: 'DELETE', path: '/runtime-crud/:code/delete', summary: '删除资源记录', tags: [tag] },
    ])
  })

  test('六个操作各自把 code 与参数交给同一 facade', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudHttpPlugin(api)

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
   * 非法百分号 → `400 请求体缺失、格式错误或 Content-Type 不受支持`。
   *
   * ## 文案是换过的，而且换的理由是「旧的那句不存在」
   *
   * 上一版断言 `message: '资源编码非法'`。那句话在 Kotlin 冻结源里**一处都没有**
   * （`grep -rn 资源编码非法` 在 `okm-lib` 归档上零命中），`RuntimeCrudController.kt`
   * 的六条端点只有 `缺少资源编码`（`code` 为 null 时）。而 JVM 对 `/%zz/metadata`
   * 的真实回答是 `400 请求体缺失、格式错误或 Content-Type 不受支持` ——
   * `RoutingResolveContext.parse()` 的 `URLDecodeException` 被包成
   * `BadRequestException`，落到 `StatusPages` 的 `respondRequestBodyError()`。
   *
   * ## 为什么这条用例必须有（即使真实链路走不到这里）
   *
   * 经适配器时，`routePath()` 先解一遍就 400 了，处理器根本进不来。但进程内直接调
   * （用例、桌面壳、全栈装配）没有适配器，漏出去的 `KtorUrlDecodeException` 会被
   * `route-app.ts` 的 `onError` 归一成 500 `服务器内部错误`。同一输入两条通道
   * 给出 400 / 500 两份答案 —— 这条用例钉的就是「两条通道同一份答案」。
   */
  test('非法百分号是 400 请求体缺失（两条通道同一份答案，不是 500）', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudHttpPlugin(api)
    for (const path of ['/runtime-crud/%zz/metadata', '/runtime-crud/%E0%A4%A/metadata']) {
      const error = await rejectionOf(call(app, path))
      expect({ path, ...error }).toMatchObject({
        path,
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
    expect(calls).toEqual([])
  })

  /**
   * 编码的斜杠是**数据**不是分隔符 —— 但解它的是适配器，不是这里。
   *
   * 适配器的 `decodePath()` 逐段解码后再把段内的 `/` 转义回 `%2F`
   * （见 `system-api/backend/legacy-app.ts`），所以处理器拿到的仍是 `a%2Fb`；
   * 由 `new URL(...).pathname` 读到的是**浏览器已经解开**的 `a/b`。
   * 两条路径都验，免得「本包单独调用」与「经适配器」的形状漂移。
   */
  test('段内的 `/` 不造段边界：`a%2Fb` 是一个资源编码', async () => {
    const { api, calls } = facade()
    await call(runtimeCrudHttpPlugin(api), '/runtime-crud/a%2Fb/metadata')
    expect(calls).toEqual([{ operation: 'metadata', args: ['a/b'] }])
  })

  test('delete 缺 id 在路由边界拒绝「缺少主键」', async () => {
    const { api, calls } = facade()
    const app = runtimeCrudHttpPlugin(api)
    for (const path of ['/runtime-crud/orders/delete', '/runtime-crud/orders/delete?id=']) {
      const error = await rejectionOf(call(app, path, { method: 'DELETE' }))
      expect({ path, ...error }).toMatchObject({ path, kind: 'validation', message: '缺少主键' })
    }
    expect(calls).toEqual([])
  })

  test('page 的重复键取最后一个（与 legacySingleParameter 的 400 是两条通道）', async () => {
    const { api, calls } = facade()
    await call(runtimeCrudHttpPlugin(api), '/runtime-crud/orders/page?pageNo=2&pageNo=1')
    expect(calls).toEqual([{ operation: 'page', args: ['orders', { pageNo: '1' }] }])
  })

  /**
   * 空体与非对象各一句 —— 但「空体」那一句**不是** `JSON 格式非法`。
   *
   * 实测（`:48099`，2026-12-02）：无体 / `null` / `[]` / `123` / `"str"` / `true`
   * 全给 `请求必须是 JSON 对象`；只有「有字节但不是 JSON」才给 `JSON 格式非法`
   * （`{oops`、截断、尾随垃圾）。成因在 `receiveObjectBody` 的文件头：
   * 旧宿主是 `receiveText()` + Jackson `readTree`，空文本不是解析失败。
   */
  test('请求体判据是 receiveObjectBody：空体与非对象各一句', async () => {
    const { api } = facade()
    const app = runtimeCrudHttpPlugin(api)
    expect((await rejectionOf(call(app, '/runtime-crud/orders/create', { method: 'POST' }))).message)
      .toBe('请求必须是 JSON 对象')
    expect((await rejectionOf(call(app, '/runtime-crud/orders/create', {
      method: 'POST', raw: 'null',
    }))).message).toBe('请求必须是 JSON 对象')
  })

  test('未注册的子路径交回 NOT_HANDLED', async () => {
    const { api } = facade()
    const app = runtimeCrudHttpPlugin(api)
    for (const path of ['/runtime-crud/orders/unknown', '/runtime-crud']) {
      expect({ path, result: await call(app, path) }).toEqual({ path, result: NOT_HANDLED })
    }
  })
})

/**
 * 文档元数据与「声明只有一处」的守卫。
 *
 * ## 为什么「只有一处」值得写一条用例
 *
 * 这六条路由曾经有**两份**声明：`backend/route.ts` 的 `runtimeCrudHttpPlugin`，以及
 * `backend/controller/runtime-crud-controller.ts` 里另写的一份 `defineHttpPlugin` 链
 * （连 `resourceCodeOf` / `queryRecordOf` 都各有一份私有副本）。
 *
 * 两份一模一样**纯属运气**，而后果在接口文档上直接可见：真正被挂到宿主上的是
 * Controller 那一份，元数据写在 `route.ts` 里等于没写 —— 而两边的包内用例都还是绿的
 * （Controller 那份没有对应的路由表用例）。
 *
 * 现在 Controller 只剩一句 `return runtimeCrudHttpPlugin(this.runtime)`。这条用例守的是
 * 那个决定本身：Controller 交出来的路由表与 `route.ts` 的交出来**逐字节相同**。
 * 谁再在 Controller 里复制一份，标题、标签或端点次序一旦漂移，这条立刻红。
 */
describe('runtime CRUD 的文档元数据', () => {
  test('八条都有中文 summary，且同属一个栏目', () => {
    const { api } = facade()
    const routes = routeSpecsOf(runtimeCrudHttpPlugin(api))
    expect(routes).toHaveLength(8)
    for (const route of routes) {
      expect(typeof route.summary).toBe('string')
      expect(route.summary!.trim().length).toBeGreaterThan(0)
      // 下划线与 `runtime-crud` 字面量都是「回落成了 operationId / 路径」的特征。
      expect(route.summary!).not.toContain('_')
      expect(route.summary!).not.toContain('/runtime-crud')
      expect(route.tags).toEqual(['运行期 CRUD'])
    }
    // 八句两两不同：接口库里八张卡片必须一眼分得清。
    expect(new Set(routes.map((route) => route.summary)).size).toBe(8)
  })

  test('Controller 交出的路由表与 route.ts 逐字相同（声明只有一处）', () => {
    const { api } = facade()
    // 桩传 `{}` 就够：Controller 只在构造期**登记** handler，不调用任何 facade 方法。
    const controller = new RuntimeCrudController(api as unknown as RuntimeCrud)
    expect(routeSpecsOf(controller.routeApp)).toEqual(routeSpecsOf(runtimeCrudHttpPlugin(api)))
  })

  test('文档字段没有挤掉行为开关：八条都不收 rawBody、不回 rawResponse', () => {
    const { api } = facade()
    for (const route of routeSpecsOf(runtimeCrudHttpPlugin(api))) {
      // 八条都是 JSON 信封端点。误写 `rawBody` 会让 `receiveObjectBody` 拿不到 JSON，
      // 误写 `rawResponse` 会让响应不套信封 —— 而路由表用例读的是同一个 `detail`，
      // 这两种错在那边是看不出来的。
      expect({ path: route.path, rawBody: route.rawBody }).toEqual({ path: route.path, rawBody: undefined })
      expect({ path: route.path, rawResponse: route.rawResponse }).toEqual({ path: route.path, rawResponse: undefined })
    }
  })
})
