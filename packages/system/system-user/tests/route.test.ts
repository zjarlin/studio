import { describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import { type HttpPlugin } from '@zjarlin/platform-http/backend'
import {
  menuIdOf,
  menuHttpPlugin,
  requireCatalogInstaller,
  type MenuCatalog,
  type MenuCatalogApi,
  type MenuReadService,
} from '../backend/index.ts'
import { button, catalogOf, declaration, directory } from './support/declarations.ts'

/**
 * REST 半边的契约：鉴权先于解析、三条端点各自命中、载荷形状错误一律同一句 400。
 *
 * 这里的 `MenuCatalogApi` 是**记录实现**（不碰库）：要证明的是「协议怎么翻成语义」，
 * 而「语义怎么落库」在 `service.test.ts` 用真 sql.js 证明。两者分开后，
 * 这一份才能在改 SQL 时不跟着变，也才能精确断言「鉴权失败时根本没碰业务」。
 */

interface Recorded {
  readonly synchronize: MenuCatalog[]
  readonly hasDefaults: number[]
  readonly reset: number[]
}

function recordingApi(result: { readonly synchronize?: number; readonly hasDefaults?: boolean; readonly reset?: boolean } = {}) {
  const calls: Recorded = { synchronize: [], hasDefaults: [], reset: [] }
  const api: MenuCatalogApi = {
    async synchronize(catalog) {
      calls.synchronize.push(catalog)
      return result.synchronize ?? 0
    },
    async hasDefaults(menuId) {
      calls.hasDefaults.push(menuId)
      return result.hasDefaults ?? false
    },
    async reset(menuId) {
      calls.reset.push(menuId)
      return result.reset ?? false
    },
  }
  return { api, calls }
}

/** 造一个只带 principal 的上下文；`authorization` 与令牌内容无关，只读角色。 */
function contextOf(roles: readonly string[]): HttpContext {
  return { principal: principal({ userId: 1, roles }), visitTenantId: null, accessToken: 'token' }
}

const ADMIN = contextOf(['super_admin'])
const VIEWER = contextOf(['viewer'])

/**
 * 打一次 Elysia 路由。
 *
 * `body` 是「想提交的 JSON 值」，`rawBody` 是「想提交的原始字节」——
 * 两者都变成真实请求体。这一层**不做**任何解析：判据由处理器按所属路径
 * （`receiveJsonBody` / `receiveTextBody`）决定，与生产一致。
 *
 * `contentType` 可以显式覆盖，用来测「体是好的但头不对」那类边界；
 * 传 `null` 表示不带该头。
 */
async function call(
  module: HttpPlugin<HttpContext>,
  input: {
    readonly method: string
    readonly path: string
    readonly context?: HttpContext
    readonly query?: string
    readonly body?: unknown
    readonly rawBody?: string
    readonly contentType?: string | null
  },
): Promise<unknown> {
  const url = `http://route.test${input.path}${input.query === undefined ? '' : `?${input.query}`}`
  const headers = new Headers()
  const contentType = input.contentType === undefined ? 'application/json' : input.contentType
  if (contentType !== null) headers.set('content-type', contentType)
  const init: RequestInit = { method: input.method, headers }
  if (input.rawBody !== undefined) {
    init.body = input.rawBody
  } else if (input.body !== undefined) {
    init.body = JSON.stringify(input.body)
  }
  const request = new Request(url, init)
  return module.handle({
    request,
    context: input.context ?? ADMIN,
    path: input.path,
    query: new URL(url).searchParams,
  })
}

/** 断言一次调用抛平台错误并带指定 `kind` / 文案。 */
function expectRejected(error: unknown, kind: string, message: string): void {
  expect(isPlatformError(error)).toBe(true)
  expect((error as { readonly kind: string }).kind).toBe(kind)
  expect((error as Error).message).toBe(message)
}

async function rejected(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run()
  } catch (error) {
    return error
  }
  throw new Error('期望抛错，但调用成功了')
}

/**
 * 读侧的记录实现。
 *
 * 与 `recordingApi` 同一手法：要证明的是「五个读端点各自把 query 解析成什么、
 * 少了参数报哪句文案」，而不是「SQL 取回了哪几行」——
 * 后者在 `menu-read.test.ts` 用真 sql.js 证明。
 */
interface RecordedReads {
  readonly list: { name: string | null }[]
  simpleList: number
  readonly tree: (string | null)[]
  readonly breadcrumb: string[]
}

function recordingRead() {
  const calls: RecordedReads = { list: [], simpleList: 0, tree: [], breadcrumb: [] }
  const read = {
    async findList(query: { name: string | null }) {
      calls.list.push(query)
      return []
    },
    async findSimpleList() {
      calls.simpleList += 1
      return []
    },
    async findTree(keyword: string | null) {
      calls.tree.push(keyword)
      return []
    },
    async findBreadcrumb(nodeId: string) {
      calls.breadcrumb.push(nodeId)
      return { nodeId, nodes: [], breadcrumbText: '' }
    },
  } as unknown as MenuReadService
  return { read, calls }
}

describe('菜单目录 REST 端点', () => {
  test('POST /metadata/sync 把载荷交给目录并用返回条数作答', async () => {
    const { api, calls } = recordingApi({ synchronize: 4 })
    const module = menuHttpPlugin(recordingRead().read, api)
    const payload = catalogOf([declaration()])

    expect(await call(module, {
      method: 'POST', path: '/system/menu/metadata/sync', body: payload,
    })).toBe(4)
    expect(calls.synchronize).toEqual([payload])
  })

  test('GET /metadata/exists 与 PUT /metadata/reset 走 query 里的 id', async () => {
    const { api, calls } = recordingApi({ hasDefaults: true, reset: true })
    const module = menuHttpPlugin(recordingRead().read, api)

    expect(await call(module, {
      method: 'GET', path: '/system/menu/metadata/exists', query: 'id=17',
    })).toBe(true)
    expect(await call(module, {
      method: 'PUT', path: '/system/menu/metadata/reset', query: 'id=17',
    })).toBe(true)
    expect(calls.hasDefaults).toEqual([17])
    expect(calls.reset).toEqual([17])
  })

  test('十二条端点全部真实注册：没有一条落回 NOT_HANDLED', async () => {
    const { api } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    // 写侧与树写侧**不传**：那十条路由仍然存在（`app.routes` 反查得到），只是
    // 调用即抛。这条用例证明的是「路由表」，不是「服务实现」——
    // 「调用即抛」的文案由 `menu-write.test.ts` / `menu-tree-write.test.ts` 覆盖。
    const registered = new Set(module.routes.map((route) => `${route.method} ${route.path}`))
    for (const [method, path] of [
      ['GET', '/system/menu/list'],
      ['GET', '/system/menu/simple-list'],
      ['GET', '/system/menu/list-all-simple'],
      ['GET', '/system/menu/tree'],
      ['GET', '/system/menu/breadcrumb'],
      ['GET', '/system/menu/page'],
      ['GET', '/system/menu/get'],
      ['POST', '/system/menu/list-by-condition'],
      ['POST', '/system/menu/create'],
      ['POST', '/system/menu/upsert'],
      ['PUT', '/system/menu/update'],
      ['DELETE', '/system/menu/delete'],
      ['DELETE', '/system/menu/delete-list'],
      ['PUT', '/system/menu/change-parent'],
      ['PUT', '/system/menu/move'],
      ['POST', '/system/menu/metadata/sync'],
      ['GET', '/system/menu/metadata/exists'],
      ['PUT', '/system/menu/metadata/reset'],
    ] as const) {
      expect(registered.has(`${method} ${path}`)).toBe(true)
    }
    // 方法不对的组合**不能**被宽松匹配吃掉：`GET metadata/sync` 必须落回
    // `NOT_HANDLED`（适配器据此回 405），否则前端把 GET 打成 POST 时会拿到空结果。
    expect(await call(module, { method: 'GET', path: '/system/menu/metadata/sync' })).toBe(NOT_HANDLED)
    expect(await call(module, { method: 'POST', path: '/system/menu/metadata/exists' })).toBe(NOT_HANDLED)
  })

  test('写侧未装配时调用即抛，而不是静默回空', async () => {
    const { api } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    // 缺省写侧服务是**显式**的：抛一句带服务名的错，说明「装配漏了」。
    // 静默回空会让「菜单新建按钮点了没反应」变成一次纯前端排查。
    expect((await rejected(() => call(module, {
      method: 'POST', path: '/system/menu/create', context: ADMIN, rawBody: '{"name":"x"}',
    })) as Error).message).toBe('菜单通用 CRUD 写侧未装配：请在 menuHttpPlugin 传入 MenuWriteService')
    expect((await rejected(() => call(module, {
      method: 'PUT', path: '/system/menu/move', context: ADMIN, rawBody: '{}',
    })) as Error).message).toBe('菜单树写侧未装配：请在 menuHttpPlugin 传入 MenuTreeWriteService')
  })

  test('读侧五个端点各自命中，且把 query 原样交给服务', async () => {
    const { api } = recordingApi()
    const { read, calls } = recordingRead()
    const module = menuHttpPlugin(read, api)

    // `list` 的唯一条件是可选的：缺键是 `null`，不是 `''`。菜单已无 `status`
    // 列（迁移 `20261124.120000` 删除），多传的 `?status=1` 被静默忽略。
    expect(await call(module, { method: 'GET', path: '/system/menu/list' })).toEqual([])
    expect(await call(module, {
      method: 'GET', path: '/system/menu/list', query: 'name=%E5%8F%B0%E8%B4%A6&status=1',
    })).toEqual([])
    expect(calls.list).toEqual([{ name: null }, { name: '台账' }])

    // `simple-list` 与 `list-all-simple` 是同一份实现的两个路径名，调用两次服务。
    expect(await call(module, { method: 'GET', path: '/system/menu/simple-list' })).toEqual([])
    expect(await call(module, { method: 'GET', path: '/system/menu/list-all-simple' })).toEqual([])
    expect(calls.simpleList).toBe(2)

    // `tree` 的 `keyword` 是委托参数：缺键是 `null`。
    await call(module, { method: 'GET', path: '/system/menu/tree' })
    await call(module, { method: 'GET', path: '/system/menu/tree', query: 'keyword=%E5%8F%B0' })
    expect(calls.tree).toEqual([null, '台'])

    // `breadcrumb` 的 `nodeId` 走 bigint 校验并归一成十进制字符串。
    await call(module, { method: 'GET', path: '/system/menu/breadcrumb', query: 'nodeId=116' })
    expect(calls.breadcrumb).toEqual(['116'])
  })

  test('非平台管理员三个端点全拒，且不解析请求体、不碰业务', async () => {
    const { api, calls } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)

    expectRejected(
      await rejected(() => call(module, {
        method: 'POST',
        path: '/system/menu/metadata/sync',
        context: VIEWER,
        // 故意给一个坏请求体：鉴权必须先失败，否则错误文案会泄漏「端点存在且能解析」。
        rawBody: '{oops',
      })),
      'authorization',
      '只有平台管理员可以安装菜单声明',
    )
    expectRejected(
      await rejected(() => call(module, {
        method: 'GET', path: '/system/menu/metadata/exists', context: VIEWER, query: 'id=17',
      })),
      'authorization',
      '只有平台管理员可以安装菜单声明',
    )
    expectRejected(
      await rejected(() => call(module, {
        method: 'PUT', path: '/system/menu/metadata/reset', context: VIEWER, query: 'id=17',
      })),
      'authorization',
      '只有平台管理员可以安装菜单声明',
    )
    expect(calls.synchronize).toEqual([])
    expect(calls.hasDefaults).toEqual([])
    expect(calls.reset).toEqual([])
  })

  test('匿名访问报未登录（401），不是无权限', async () => {
    const { api } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    // 文案是**旧协议**的 `未登录或令牌已失效`，不再取决于「哪一层先拦到」：
    // `defineHttpPlugin` 给每条非匿名路由都织了鉴权切面（`platform-http` 的
    // `route-auth.ts`），它在进处理器之前就抛。以前这里断言的是 `requireCatalogInstaller`
    // 的平台文案 `未登录` —— 那意味着匿名请求一路走到了处理器里，靠业务代码兜底。
    //
    // `requireCatalogInstaller` 自己的文案仍然有用例（下面「判据是角色而不是权限码」
    // 那一组直接调它），只是它不再是匿名请求的第一道门。
    expectRejected(
      await rejected(() => call(module, {
        method: 'POST', path: '/system/menu/metadata/sync', context: {}, body: catalogOf([declaration()]),
      })),
      'authentication',
      '未登录或令牌已失效',
    )
  })
})

describe('载荷形状', () => {
  test('非 JSON、非对象、数组体都是同一句 400', async () => {
    const { api } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    const sync = (input: {
      readonly rawBody?: string
      readonly body?: unknown
      readonly contentType?: string | null
    }) => rejected(() => call(module, {
      method: 'POST', path: '/system/menu/metadata/sync', ...input,
    }))

    // `SystemMenuController.kt` 这里是 `call.receive<MenuCatalog>()`，走
    // `ContentTransformationException` → `respondRequestBodyError()`，所以**三种
    // 形状给同一句**，没有 `JSON 格式非法` / `请求必须是 JSON 对象` 这两条
    // （那两句属于 `receiveText()` + 手写 `readTree` 的另一条路径）。
    const shape = '请求体缺失、格式错误或 Content-Type 不受支持'
    expectRejected(await sync({ rawBody: '{oops' }), 'validation', shape)
    expectRejected(await sync({ body: [1, 2, 3] }), 'validation', shape)
    expectRejected(await sync({ rawBody: 'null' }), 'validation', shape)
    expectRejected(await sync({ rawBody: '   ' }), 'validation', shape)
    expectRejected(await sync({ body: {} }), 'validation', shape)
    // 体是好的、头不对：`receive<T>()` 先看头。
    expectRejected(
      await sync({ rawBody: '{"schemaVersion":1}', contentType: 'text/plain' }),
      'validation',
      shape,
    )
    expectRejected(
      await sync({ rawBody: '{"schemaVersion":1}', contentType: null }),
      'validation',
      shape,
    )
  })

  test('形状不合法的载荷报 Kotlin 的请求体文案，而不是 TypeError → 500', async () => {
    const { api, calls } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    const sync = (body: unknown) => rejected(() => call(module, {
      method: 'POST', path: '/system/menu/metadata/sync', body,
    }))
    const message = '请求体缺失、格式错误或 Content-Type 不受支持'

    // `menus` 是对象而不是数组：直接 `as MenuCatalog` 会一路走到
    // `.map(...)` 上炸成 TypeError（500），它本该是 400。
    expectRejected(await sync({ schemaVersion: 1, application: 'host', packages: [], menus: {} }), 'validation', message)
    expectRejected(await sync({ schemaVersion: 1, application: 'host', menus: [] }), 'validation', message)
    expectRejected(await sync({ schemaVersion: '1', application: 'host', packages: [], menus: [] }), 'validation', message)
    // 应用标识不是标量：`{\"application\": 42}` 反而是**合法**的（Jackson 会把标量强转成
    // 字符串 `\"42\"`，且 `[A-Za-z0-9@/_.-]+` 能匹配），所以这里用对象去撞形状检查。
    expectRejected(await sync({ schemaVersion: 1, application: { id: 1 }, packages: [], menus: [] }), 'validation', message)
    // 声明里缺字段：不能让它变成 `undefined` 再被写进 defaults JSON。
    expectRejected(await sync({
      schemaVersion: 1, application: 'host', packages: ['@example/items'], menus: [{ metaId: 'x' }],
    }), 'validation', message)
    expectRejected(await sync({
      schemaVersion: 1,
      application: 'host',
      packages: ['@example/items'],
      menus: [{ ...declaration(), sort: 1.5 }],
    }), 'validation', message)
    expectRejected(await sync({
      schemaVersion: 1,
      application: 'host',
      packages: ['@example/items'],
      menus: [{ ...declaration(), visible: 'true' }],
    }), 'validation', message)
    expect(calls.synchronize).toEqual([])
  })

  test('标量字段按 Jackson 的强制转换语义收下', async () => {
    const { api, calls } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    // JVM 的 `platformObjectMapper()` 没关 `ALLOW_COERCION_OF_SCALARS`：
    // `{"name": 1}` 在 Kotlin 上读成 `"1"`。只收字符串会让同一份载荷
    // 出现「JVM 收、TS 拒」的分叉，而那类分叉只会在切后端那天暴露。
    await call(module, {
      method: 'POST',
      path: '/system/menu/metadata/sync',
      body: {
        schemaVersion: 1,
        application: 'host',
        packages: ['@example/items'],
        menus: [{ ...declaration(), name: 1, icon: true }],
      },
    })
    expect(calls.synchronize[0]?.menus[0]?.name).toBe('1')
    expect(calls.synchronize[0]?.menus[0]?.icon).toBe('true')
  })

  test('parentMetaId 允许 null 与缺省，两者都归一成 null', async () => {
    const { api, calls } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    const payload = {
      schemaVersion: 1,
      application: 'host',
      packages: ['@example/items'],
      menus: [
        directory('directory:/a', '甲', '/a', null),
        declaration({ metaId: '@example/items:a', component: 'a/index', path: 'a', parentMetaId: 'directory:/a' }),
        // 缺省 `parentMetaId` 的声明：Jackson 会当成 null。
        (() => {
          const { parentMetaId: _omitted, ...rest } = declaration({
            metaId: '@example/items:z', component: 'z/index', path: '/z',
          })
          return rest
        })(),
      ],
    }
    await call(module, { method: 'POST', path: '/system/menu/metadata/sync', body: payload })
    const menus = calls.synchronize[0]?.menus ?? []
    expect(menus[0]?.parentMetaId).toBeNull()
    expect(menus[1]?.parentMetaId).toBe('directory:/a')
    expect(menus[2]?.parentMetaId).toBeNull()
  })

  test('目录按钮的完整形状能一路穿过去（不被形状校验吃掉）', async () => {
    const { api, calls } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    const page = declaration()
    const add = button(`${page.metaId}#btn-add`, '新增', page.metaId, 'items:add')
    await call(module, {
      method: 'POST', path: '/system/menu/metadata/sync', body: catalogOf([page, add]),
    })
    expect(calls.synchronize[0]?.menus).toEqual([page, add])
  })
})

describe('id 参数', () => {
  test('缺省与非整数分开报，与 Kotlin 的两条文案一致', async () => {
    const { api } = recordingApi()
    const module = menuHttpPlugin(recordingRead().read, api)
    const exists = (query: string) => rejected(() => call(module, {
      method: 'GET', path: '/system/menu/metadata/exists', query,
    }))

    expectRejected(await exists(''), 'validation', '请求参数 id 不能为空')
    expectRejected(await exists('id='), 'validation', '请求参数 id 不能为空')
    expectRejected(await exists('id=%20'), 'validation', '请求参数 id 不能为空')
    expectRejected(await exists('id=abc'), 'validation', '请求参数 id 格式错误')
    expectRejected(await exists('id=1.5'), 'validation', '请求参数 id 格式错误')
    expectRejected(await exists('id=1e3'), 'validation', '请求参数 id 格式错误')
    // 超出安全整数：本实现的已知边界，只能报格式错误（见 parameters.ts 的注释）。
    expectRejected(await exists('id=9223372036854775807'), 'validation', '请求参数 id 格式错误')
  })

  test('BIGINT 主键在安全整数内正常解析（真库里有 9000000000021）', async () => {
    expect(menuIdOf('9000000000021')).toBe(9_000_000_000_021)
    expect(menuIdOf('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER)
    // 负号段是「源码声明出来、还没被人手改过」的菜单，必须能按 id 查。
    expect(menuIdOf('-197273741314416')).toBe(-197_273_741_314_416)
    expect(menuIdOf(' +17 ')).toBe(17)
  })
})

describe('准入判定', () => {
  test('平台管理员通过，其余角色与匿名分别报 403 / 401', () => {
    expect(requireCatalogInstaller(ADMIN).userId).toBe(1)
    expectRejected(
      (() => {
        try {
          requireCatalogInstaller(VIEWER)
        } catch (error) {
          return error
        }
        return undefined
      })(),
      'authorization',
      '只有平台管理员可以安装菜单声明',
    )
    expectRejected(
      (() => {
        try {
          requireCatalogInstaller({})
        } catch (error) {
          return error
        }
        return undefined
      })(),
      'authentication',
      '未登录',
    )
  })

  test('判据是角色而不是权限码：拥有全部权限码但没有超管角色仍被拒', () => {
    // 权限码来自库里算出的菜单集合，而这次同步要写的正是那个集合 ——
    // 用它做门槛会形成「没有菜单就装不了菜单」的死锁。
    const withEveryPermission = {
      principal: principal({
        userId: 2,
        roles: ['ops'],
        permissions: ['*:*:*', '*:*', 'PUT:/system/menu/metadata/sync'],
      }),
      visitTenantId: null,
      accessToken: 'token',
    }
    expect(() => requireCatalogInstaller(withEveryPermission)).toThrow('只有平台管理员可以安装菜单声明')
  })
})
