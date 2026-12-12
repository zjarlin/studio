import { afterEach, describe, expect, test } from 'bun:test'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Context } from '@deepseek-ai/cordis'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, platformError, principal } from '@zjarlin/platform-http-contract/shared'
import { ROUTE_CONTEXT } from '@zjarlin/platform-http/backend'
import { ScadaAssetController } from '../backend/index.ts'
import {
  insertAsset,
  insertChange,
  insertHistory,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * `/iot/scada-asset` 的**路由层**判据。
 *
 * 与三份 `*-service.test.ts` 分工明确：那三份直接调 service，绕过了路由，
 * 所以「查询参数怎么解析」「缺键报哪一句」这些**只在路由层存在**的行为
 * 在那三份里一条都验不到。而它们全是用户可见的契约：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `?kind=VARIABLE&pageNo=1&pageSize=10` | 200 |
 * | 不带 `kind` | 400 `请求参数 kind 不能为空` |
 * | `?kind=VARIABLE&pageNo=1`（缺 pageSize） | 400 `请求参数 pageSize 不能为空` |
 * | `?kind=&pageNo=1&pageSize=10`（空串） | 400 `回收站类型或分页参数无效` |
 * | `?kind=VARIABLE&pageNo=abc&pageSize=10` | 400 `请求参数 pageNo 格式错误` |
 * | `?kind=VARIABLE&kind=FLOW&pageNo=1&pageSize=10`（重复键） | 400 `请求参数 kind 格式错误` |
 *
 * 五句话被前端分成三类提示：「选一个类型」「参数丢了」「参数填错了」。
 * 合成一句会让用户不知道该改哪里。
 *
 * 走 `routeApp.handle()` 而不是起 HTTP 服务：适配器（鉴权、错误信封、404/405 判定）
 * 不在本包的职责里，它有自己的用例；这里要的是「处理器收到什么、抛了什么」。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'

/**
 * 包级路由测试仍按旧 `handle({ request, context })` 形态书写。
 * 用 Elysia 的真实 `handle(Request)` 执行，再把官方响应还原成「业务值或平台错误」，
 * 这样用例继续验证处理器行为，同时走当前生产路由实现。
 */
function legacyHandleAdapter(app: ScadaAssetController['routeApp']) {
  return {
    routes: app.routes,
    async handle(input: {
      readonly request: Request
      readonly context?: unknown
    }): Promise<unknown> {
      ;(input.request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = input.context
      const response = await app.handle(input.request)
      const text = await response.text()
      if (!response.ok) {
        let payload: Record<string, unknown> | null = null
        try {
          const parsed: unknown = text === '' ? null : JSON.parse(text)
          if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed as Record<string, unknown>
          }
        } catch {
          // 原生 404 等响应可能是纯文本；下面统一按状态码分类。
        }
        const message = typeof payload?.message === 'string'
          ? payload.message
          : typeof payload?.msg === 'string' ? payload.msg : text
        const kind = typeof payload?.kind === 'string'
          ? payload.kind
          : response.status === 401 ? 'authentication'
            : response.status === 403 ? 'authorization'
              : response.status === 404 ? 'notFound'
                : response.status >= 500 ? 'internal' : 'validation'
        throw platformError(kind as never, message)
      }
      if (text === '') return null
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}

/** 一条夹具连接 + 真正由容器装配出来的 Controller。 */
async function harness(): Promise<{
  readonly db: Db
  readonly controller: ScadaAssetController
}> {
  const database = await openScadaSqlite()
  opened.push(database)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, database.db)
  const controller = root.di.get(ScadaAssetController)
  Object.defineProperty(controller, 'routeApp', { value: legacyHandleAdapter(controller.routeApp) })
  return { db: database.db, controller }
}

/**
 * 发一条路由请求。
 *
 * `path` 必须带 `routeKey`（`/iot/scada-asset/...`）：`HttpPluginRequest.path` 的口径是
 * 「去掉 API 前缀之后的完整路径」，与 `app.routes[i].path` 同形。少写前缀的症状是
 * 每条请求都落进 `NOT_HANDLED`（看起来像「路由没注册」）。
 */
async function get(
  controller: ScadaAssetController,
  search: string,
  permissions: readonly string[] = ['scada:engineering:access'],
): Promise<unknown> {
  const path = `/iot/scada-asset/archived`
  const query = new URLSearchParams(search)
  return controller.routeApp.handle({
    request: new Request(`http://route.test${path}?${search}`),
    path,
    query,
    context: { principal: principal({ userId: 7, tenantId: TENANT, permissions }) } as never,
  })
}

/** 一条请求抛出的平台错误（`kind` + 文案）。 */
async function failureOf(run: Promise<unknown>): Promise<{ kind: string; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind as string, message: caught.message }
}

describe('GET /archived：查询参数的三类提示', () => {
  test('三个参数齐全 → 200，回 `{ list, total }`', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'gone', name: 'gone',
      kind: 'VARIABLE', content: {}, deleted: 1,
    })

    const page = await get(controller, 'kind=VARIABLE&pageNo=1&pageSize=10') as {
      list: readonly unknown[]
      total: number
    }
    expect(page.total).toBe(1)
    expect(page.list).toHaveLength(1)
  })

  test('缺 kind → 400 `请求参数 kind 不能为空`', async () => {
    const { controller } = await harness()
    expect(await failureOf(get(controller, 'pageNo=1&pageSize=10')))
      .toEqual({ kind: 'validation', message: '请求参数 kind 不能为空' })
  })

  test('缺 pageNo / pageSize → 各自的「不能为空」（不是兜默认值）', async () => {
    const { controller } = await harness()
    // 与 CRUD 的 `page` 相反：那条兜 1 / 10，这条是三条非空委托。
    expect(await failureOf(get(controller, 'kind=VARIABLE&pageSize=10')))
      .toEqual({ kind: 'validation', message: '请求参数 pageNo 不能为空' })
    expect(await failureOf(get(controller, 'kind=VARIABLE&pageNo=1')))
      .toEqual({ kind: 'validation', message: '请求参数 pageSize 不能为空' })
  })

  test('`?kind=`（空串）→ 落到白名单：`回收站类型或分页参数无效`', async () => {
    const { controller } = await harness()
    // 空串不是「没填」：Ktor 的 `String` 委托收空串，判它非法的是 `archived()`
    // 里那个八种 kind 的白名单。这两句被前端分成不同提示。
    expect(await failureOf(get(controller, 'kind=&pageNo=1&pageSize=10')))
      .toEqual({ kind: 'validation', message: '回收站类型或分页参数无效' })
  })

  test('pageNo 不是整数 → 400 `请求参数 pageNo 格式错误`', async () => {
    const { controller } = await harness()
    for (const value of ['abc', '', '1.0', ' 1', '2147483648']) {
      expect(await failureOf(get(controller, `kind=VARIABLE&pageNo=${encodeURIComponent(value)}&pageSize=10`)))
        .toEqual({ kind: 'validation', message: '请求参数 pageNo 格式错误' })
    }
  })

  test('重复键 → 400 `请求参数 <name> 格式错误`（不是取第一个）', async () => {
    const { controller } = await harness()
    expect(await failureOf(get(controller, 'kind=VARIABLE&kind=FLOW&pageNo=1&pageSize=10')))
      .toEqual({ kind: 'validation', message: '请求参数 kind 格式错误' })
  })

  test('没有主体 → 401（鉴权在参数解析之前）', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/archived'
    const caught = await controller.routeApp
      .handle({
        request: new Request(`http://route.test${path}?kind=VARIABLE&pageNo=1&pageSize=10`),
        path,
        query: new URLSearchParams('kind=VARIABLE&pageNo=1&pageSize=10'),
        context: {} as never,
      })
      .catch((error: unknown) => error)
    // 匿名时拿到的是 401 而不是「请求参数少了」—— 次序反过来的话，
    // 外部能靠错误码的差别把「这条端点存在吗」探出来。
    expect(isPlatformError(caught)).toBe(true)
    // `authentication`（未登录）而不是 `authorization`（权限不够）：Kotlin 侧
    // 这两个是不同的异常，`PlatformWeb.kt` 给的状态码也不同（401 / 403）。
    expect((caught as { kind?: string }).kind).toBe('authentication')
    // 文案取自平台层 `requirePrincipalOf`，与 Kotlin 侧同一句。
    expect((caught as Error).message).toBe('未登录或令牌已失效')
  })
})

/**
 * 发一条**任意路径**的路由请求（`/changes` 与 `/changes/{changeId}` 用）。
 *
 * 与上面的 {@link get} 分开而不是给它加一个可选参：`get` 的路径写死成
 * `/archived` 是那条用例集的一部分（「同一个端点，只有查询串在变」），加一个
 * 可选路径会让「验的是哪条端点」在调用点读不出来。
 */
async function getOn(
  controller: ScadaAssetController,
  pathAfterKey: string,
  search = '',
  permissions: readonly string[] = ['scada:engineering:access'],
): Promise<unknown> {
  const path = `/iot/scada-asset${pathAfterKey}`
  const query = new URLSearchParams(search)
  const url = search.length > 0 ? `http://route.test${path}?${search}` : `http://route.test${path}`
  return controller.routeApp.handle({
    request: new Request(url),
    path,
    query,
    context: { principal: principal({ userId: 7, tenantId: TENANT, permissions }) } as never,
  })
}

/**
 * `GET /changes` 的查询参数。
 *
 * 与 `/archived` **不是同一套**，这是本节存在的理由：
 *
 * | 参数 | `/archived` | `/changes` |
 * | --- | --- | --- |
 * | `kind` | 必填 + 八种白名单 | **不存在** |
 * | `assetId` | **不存在** | 可选；给了就必须是 int64 |
 * | `pageNo` / `pageSize` | 必填 | 必填 |
 *
 * 一个「照抄隔壁的解析器」的重构会把 `assetId` 变成必填（或把 `kind` 变成可选），
 * 而两者的症状都是「一条本来能用的请求变成 400」。
 */
describe('GET /changes：查询参数', () => {
  test('三个参数齐全 → 200，回 `{ list, total }`', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000901', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:00',
    })
    const page = await getOn(
      controller, '/changes', 'assetId=681511170000000061&pageNo=1&pageSize=10',
    ) as { list: readonly unknown[]; total: number }
    expect(page.total).toBe(1)
    expect(page.list).toHaveLength(1)
  })

  test('不带 assetId 是整个租户（200），不是 400', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000902', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:00',
    })
    // `val assetId: String? by call.request.queryParameters` —— 缺键是合法输入。
    const page = await getOn(controller, '/changes', 'pageNo=1&pageSize=10') as {
      list: readonly unknown[]
      total: number
    }
    expect(page.total).toBe(1)
  })

  test('缺 pageNo / pageSize → 各自的「不能为空」', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/changes', 'pageSize=10')))
      .toEqual({ kind: 'validation', message: '请求参数 pageNo 不能为空' })
    expect(await failureOf(getOn(controller, '/changes', 'pageNo=1')))
      .toEqual({ kind: 'validation', message: '请求参数 pageSize 不能为空' })
  })

  test('pageNo 不是整数 → `请求参数 pageNo 格式错误`；越界 → 「分页参数无效」', async () => {
    const { controller } = await harness()
    for (const value of ['abc', '1.0', ' 1', '2147483648']) {
      expect(await failureOf(getOn(controller, '/changes', `pageNo=${encodeURIComponent(value)}&pageSize=10`)))
        .toEqual({ kind: 'validation', message: '请求参数 pageNo 格式错误' })
    }
    // 形状对但越界：留给 service 的那一句（与 `/archived` 的文案不同）。
    expect(await failureOf(getOn(controller, '/changes', 'pageNo=0&pageSize=10')))
      .toEqual({ kind: 'validation', message: '分页参数无效' })
  })

  test('重复键 → `请求参数 <name> 格式错误`（不是取第一个）', async () => {
    const { controller } = await harness()
    for (const search of [
      'assetId=1&assetId=2&pageNo=1&pageSize=10',
      'pageNo=1&pageNo=2&pageSize=10',
      'pageNo=1&pageSize=10&pageSize=20',
    ]) {
      const caught = await failureOf(getOn(controller, '/changes', search))
      expect(caught.kind).toBe('validation')
      // 键名各不同（三条不是同一句），但形状一致。
      expect(caught.message).toMatch(/^请求参数 \w+ 格式错误$/)
    }
  })

  test('`?assetId=`（空串）→ 落到 int64 判据：「资产标识无效」', async () => {
    const { controller } = await harness()
    // `String?` 委托收空串（它不是「缺键」），判它非法的是 service 的 toLongOrNull。
    expect(await failureOf(getOn(controller, '/changes', 'assetId=&pageNo=1&pageSize=10')))
      .toEqual({ kind: 'validation', message: '资产标识无效' })
  })
})

/**
 * `GET /changes/{changeId}` 的两条入参：`changeId` 在路径上、`assetId` 在查询串上。
 *
 * 路径段是本节的重点：适配器拿到的 `path` 与 `Request.url` 是两份，段号写错
 * （`CHANGE_ID_SEGMENT = 4`）会让 `changeId` 变成空串 → 400 变更标识无效，而
 * 症状看起来像「这条端点要求两个 id」，很容易被误判成业务判定错。
 */
describe('GET /changes/:changeId：路径段与查询串', () => {
  test('两个标识齐全 → 200，回内容快照', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000911', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 2,
      contentSnapshot: { unit: 'mg/L' }, changedAt: '2026-11-20 10:00:00',
    })
    const version = await getOn(
      controller, '/changes/681511170000000911', 'assetId=681511170000000061',
    ) as { changeId: string; content: unknown }
    expect(version.changeId).toBe('681511170000000911')
    expect(version.content).toEqual({ unit: 'mg/L' })
  })

  test('缺 assetId → 400 `请求参数 assetId 不能为空`（这一条是必填）', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/changes/681511170000000911')))
      .toEqual({ kind: 'validation', message: '请求参数 assetId 不能为空' })
  })

  test('路径段里的 changeId 不是数字 → 400 变更标识无效', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/changes/abc', 'assetId=681511170000000061')))
      .toEqual({ kind: 'validation', message: '变更标识无效' })
  })

  test('路径段被百分号编码时按解码后的值判定（`%31` 是 `1`）', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000921', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 2,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    // 19 位号编码后仍是 19 位十进制：段号读错（拿到上一段 `changes`）会报「变更标识无效」。
    const encoded = encodeURIComponent('681511170000000921')
    const version = await getOn(
      controller, `/changes/${encoded}`, 'assetId=681511170000000061',
    ) as { changeId: string }
    expect(version.changeId).toBe('681511170000000921')
  })

  test('解不开的百分号序列保留原文 → 400 变更标识无效（不是 500）', async () => {
    const { controller } = await harness()
    // `%ZZ` 让 `decodeURIComponent` 抛；`segmentOf()` 保留原文之后由 int64 判据兜住。
    expect(await failureOf(getOn(controller, '/changes/%ZZ', 'assetId=681511170000000061')))
      .toEqual({ kind: 'validation', message: '变更标识无效' })
  })
})

/**
 * 图元那三条（`/symbols/archived`、`/symbols/changes`、`/symbols/changes/:changeId`）。
 *
 * 它们与租户那三条共用**同一份** service 实现，差别只有三处：路径、权限（图元菜单
 * 权限）与「不按租户过滤」。这一节存在的理由不是重复业务断言，而是钉住三件**只在
 * 路由层**才成立的事：
 *
 * 1. **`/symbols/archived` 没有 `kind` 参数**：Kotlin 是 `store.archived("SYMBOL", …)`
 *    直接传字面量。一个「把三条查询参数解析器合并成一个」的重构会顺手给它加上
 *    `kind` 必填 —— 症状是「图元回收站每条请求都 400 缺 kind」；
 * 2. **`/symbols/changes/:changeId` 的段号是 5 不是 4**：路径多了一层 `symbols`。
 *    照抄 `CHANGE_ID_SEGMENT`（4）会取到字面量 `'changes'`，症状是「每条请求都回
 *    变更标识无效」，看着像参数没传；
 * 3. **权限文案是「需要图元菜单权限」而不是「需要工程权限」**：图元是跨租户共用的
 *    全局目录，一个租户改它会伤到所有租户 —— 但看它属于「图元菜单」这个功能面。
 */
describe('GET /symbols/archived：图元回收站分页', () => {
  test('两个参数齐全 → 200；缺 pageNo / pageSize → 各自的「不能为空」', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000601', tenantId: '0', code: 'valve', name: 'valve',
      kind: 'SYMBOL', content: {}, deleted: 1,
    })
    // 注意：**没有** `kind`。有它反而是缺陷（Kotlin 那里是字面量）。
    const page = await getOn(controller, '/symbols/archived', 'pageNo=1&pageSize=10') as
      { list: readonly { code: string }[]; total: number }
    expect(page.list.map((asset) => asset.code)).toEqual(['valve'])
    expect(page.total).toBe(1)
    for (const [search, name] of [
      ['pageSize=10', 'pageNo'],
      ['pageNo=1', 'pageSize'],
    ] as const) {
      expect(await failureOf(getOn(controller, '/symbols/archived', search)))
        .toEqual({ kind: 'validation', message: `请求参数 ${name} 不能为空` })
    }
  })

  test('不按租户过滤：别的租户与 `tenant_id=0` 的图元都在（同 `/archived?kind=SYMBOL`）', async () => {
    const { db, controller } = await harness()
    // `insertAsset` 不写 `update_time`（真库里批量删除时它就是同一秒），所以
    // 实际排序是 `id DESC` 兜底 —— 与「同一秒删除」那种真实形状同一条路径。
    for (const [index, tenantId] of ['0', TENANT, '2003'].entries()) {
      await insertAsset(db, {
        id: `68151117000000061${index}`, tenantId, code: `s${index}`, name: `s${index}`,
        kind: 'SYMBOL', content: {}, deleted: 1,
      })
    }
    // 一条位号也标成已归档：它不该出现在图元回收站里。
    await insertAsset(db, {
      id: '681511170000000619', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {}, deleted: 1,
    })
    const page = await getOn(controller, '/symbols/archived', 'pageNo=1&pageSize=10') as
      { list: readonly { code: string }[]; total: number }
    expect(page.list.map((asset) => asset.code)).toEqual(['s2', 's1', 's0'])
    expect(page.total).toBe(3)
  })

  test('权限：只要工程码就能读，普通账号 403「需要图元菜单权限」', async () => {
    const { controller } = await harness()
    await getOn(controller, '/symbols/archived', 'pageNo=1&pageSize=10')
    // 图元那一支走 `authorizeSymbolAccess()`：文案是「菜单权限」不是「查看权限」。
    expect(await failureOf(getOn(controller, '/symbols/archived', 'pageNo=1&pageSize=10', [])))
      .toEqual({ kind: 'authorization', message: '需要图元菜单权限' })
    // 权 - 参数次序同 `/archived`：坏页号也是 403（否则可探测图元回收站）。
    expect(await failureOf(getOn(controller, '/symbols/archived', 'pageNo=0&pageSize=10', [])))
      .toEqual({ kind: 'authorization', message: '需要图元菜单权限' })
    // `scada:symbol:access` 单独也能进（三个等价码之一）。
    await getOn(controller, '/symbols/archived', 'pageNo=1&pageSize=10', ['scada:symbol:access'])
  })
})

describe('GET /symbols/changes：图元变更历史', () => {
  test('不带 assetId 是全部图元（200），`assetId` 可选', async () => {
    const { db, controller } = await harness()
    for (const [index, tenantId] of ['0', '2003'].entries()) {
      await insertChange(db, {
        id: `68151117000000062${index}`, assetId: `68151117000000006${index}`, tenantId,
        code: `s${index}`, name: `s${index}`, kind: 'SYMBOL', revision: index + 1,
        changedAt: `2026-11-20 10:00:0${index}`, contentSnapshot: {},
      })
    }
    // 位号的历史不该出现在图元那一支里。
    await insertChange(db, {
      id: '681511170000000629', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 11:00:00',
    })
    const all = await getOn(controller, '/symbols/changes', 'pageNo=1&pageSize=10') as
      { list: readonly { code: string }[]; total: number }
    // 不按租户过滤：`tenant_id=0` 与 2003 的图元都在（图元是全局目录）。
    expect(all.list.map((change) => change.code)).toEqual(['s1', 's0'])
    expect(all.total).toBe(2)
    const narrowed = await getOn(
      controller, '/symbols/changes', 'assetId=681511170000000060&pageNo=1&pageSize=10',
    ) as { list: readonly { code: string }[]; total: number }
    expect(narrowed.list.map((change) => change.code)).toEqual(['s0'])
    expect(narrowed.total).toBe(1)
    // `assetId` 的形状判据与 `/changes` 同一句。
    expect(await failureOf(getOn(controller, '/symbols/changes', 'assetId=abc&pageNo=1&pageSize=10')))
      .toEqual({ kind: 'validation', message: '资产标识无效' })
    // 分页文案同样与 `/archived` 不同（这条端点没有 kind）。
    expect(await failureOf(getOn(controller, '/symbols/changes', 'pageNo=0&pageSize=10')))
      .toEqual({ kind: 'validation', message: '分页参数无效' })
  })

  test('权限：普通账号 403「需要图元菜单权限」', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/symbols/changes', 'pageNo=1&pageSize=10', [])))
      .toEqual({ kind: 'authorization', message: '需要图元菜单权限' })
  })
})

describe('GET /symbols/changes/:changeId：段号是 5', () => {
  test('取到图元的某一版内容快照', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000631', assetId: '681511170000000060', tenantId: '0',
      code: 'valve', name: 'valve', kind: 'SYMBOL', revision: 3,
      contentSnapshot: { category: '图元', path: 'M0 0' }, changedAt: '2026-11-20 10:00:00',
    })
    const version = await getOn(
      controller, '/symbols/changes/681511170000000631', 'assetId=681511170000000060',
    ) as { changeId: string; kind: string; content: unknown }
    expect(version.changeId).toBe('681511170000000631')
    expect(version.kind).toBe('SYMBOL')
    expect(version.content).toEqual({ category: '图元', path: 'M0 0' })
  })

  test('段号读错会现形：4 取到字面量 `changes` → 400 变更标识无效', async () => {
    const { controller } = await harness()
    // 这条用例守的是常量本身：`SYMBOL_CHANGE_ID_SEGMENT` 写成 4 时，处理器会拿到
    // `'changes'`，而这一条断言会在那种情况下也笑着通过 —— 所以真正的守卫是上面
    // 那条「取到内容快照」。这里显式钉住「非数字回 400」这一半。
    expect(await failureOf(getOn(controller, '/symbols/changes/abc', 'assetId=681511170000000060')))
      .toEqual({ kind: 'validation', message: '变更标识无效' })
    expect(await failureOf(getOn(controller, '/symbols/changes/681511170000000631')))
      .toEqual({ kind: 'validation', message: '请求参数 assetId 不能为空' })
  })

  test('位号的历史不会从图元那一支取出来 → 404（kind 不匹配）', async () => {
    const { db, controller } = await harness()
    await insertChange(db, {
      id: '681511170000000641', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    // 两个 id 都对，但 `kind` 不是 SYMBOL：同一句 404，不区分「没有」与「不是图元」。
    expect(await failureOf(
      getOn(controller, '/symbols/changes/681511170000000641', 'assetId=681511170000000061'),
    )).toEqual({ kind: 'notFound', message: '资产历史版本不存在' })
  })
})

/**
 * `GET /symbols`：全局图元目录。
 *
 * 与下面三条的区别只有一处，但那一处会让用户看到**错误的提示**：
 * 这条的文案是「需要图元**查看**权限」（Kotlin `authorizeSymbolRead()`），
 * 而 `/symbols/archived`、`/symbols/changes`、`/symbols/changes/{changeId}`
 * 用的是写侧那句「需要图元菜单权限」。判据（三个等价码）相同 —— 照抄文案，
 * 不要「统一一下」。
 *
 * 另外它**不要租户上下文**：`/state` 虽然也含这份目录，但它要求租户；而图元库
 * 在「刚登录还没选租户」时就要能打开。
 */
describe('GET /symbols：图元目录读侧', () => {
  test('200，回图元数组（不是信封里的对象）：跨租户、按 name 排序', async () => {
    const { db, controller } = await harness()
    for (const [index, tenantId] of ['0', TENANT].entries()) {
      await insertAsset(db, {
        id: `68151117000000051${index}`, tenantId, code: `s${index}`,
        // 用 ASCII 名字而不是中文：SQLite 的 `ORDER BY` 按**字节**比 UTF-8，
        // 「甲」（E7…）排在「乙」（E4…）**之后**，与 `Intl.Collator` 的直觉相反。
        // 这里要验的是「按 name 而不是按 code 排」，不该同时被字符集坑一次。
        name: index === 0 ? 'beta' : 'alpha', kind: 'SYMBOL', content: {},
      })
    }
    await insertAsset(db, {
      id: '681511170000000519', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    const symbols = await getOn(controller, '/symbols') as readonly { code: string; name: string }[]
    // 返回的是**数组**：前端 `getGlobalSymbols()` 声明的就是 `ScadaResource[]`，
    // 包成 `{ list }` 会让它 `.map()` 到 undefined。
    expect(Array.isArray(symbols)).toBe(true)
    // `name` 升序：alpha（s1）在前 —— 若实现按 `code` 排会得到 ['s0','s1']。
    expect(symbols.map((symbol) => symbol.code)).toEqual(['s1', 's0'])
  })

  test('权限文案是「需要图元查看权限」（不是「菜单权限」）', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/symbols', '', [])))
      .toEqual({ kind: 'authorization', message: '需要图元查看权限' })
    // 三个等价码都能进。
    for (const permissions of [['*:*'], ['scada:engineering:access'], ['scada:symbol:access']]) {
      await getOn(controller, '/symbols', '', permissions)
    }
  })

  test('不要租户上下文：没有租户的会话也能读', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000521', tenantId: '0', code: 'valve', name: '阀门',
      kind: 'SYMBOL', content: {},
    })
    // `tenantId: null` 表示「没有租户」；`/state` 在同样的会话上会 403。
    const path = '/iot/scada-asset/symbols'
    const symbols = await controller.routeApp.handle({
      request: new Request(`http://route.test${path}`),
      path,
      query: new URLSearchParams(),
      context: {
        principal: principal({ userId: 7, tenantId: null, permissions: ['scada:engineering:access'] }),
      } as never,
    }) as readonly { code: string }[]
    expect(symbols.map((symbol) => symbol.code)).toEqual(['valve'])
  })
})

/**
 * 一条带请求体的路由请求（`PUT /symbols` 与两条 `POST`）。
 *
 * 体走真实的 `Request` 流：`defineHttpPlugin().handle()` 会自己
 * `readRawBody(request)` 之后再挂到符号上，所以这里**不必**手工挂 `RAW_BODY`
 * —— 手工挂反而绕过了被测的那一段（「原文怎么来」）。
 *
 * `contentType` 单独给：`receiveJsonBody()` 的第一道判据就是它，
 * 而 `text/plain` + 合法 JSON 在 JVM 上同样是 400。
 */
async function send(
  controller: ScadaAssetController,
  method: 'PUT' | 'POST',
  pathAfterKey: string,
  body: unknown,
  contentType = 'application/json',
  permissions: readonly string[] = ['scada:engineering:access'],
): Promise<unknown> {
  const path = `/iot/scada-asset${pathAfterKey}`
  return controller.routeApp.handle({
    request: new Request(`http://route.test${path}`, {
      method,
      headers: { 'content-type': contentType },
      // 用 `JSON.stringify` 而不是传对象：`Request` 的 body 只接受字符串/字节，
      // 而这里要验的正是「原文怎么被解析」。
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    path,
    query: new URLSearchParams(),
    context: { principal: principal({ userId: 7, tenantId: TENANT, permissions }) } as never,
  })
}

describe('PUT /drawings：请求体判据', () => {
  /** 一份最小合法的画面内容（`views` 的元素）。 */
  const view = { id: 'screen_a', name: '首页', scadaDrawing: { version: 1, width: 800, height: 600, nodes: [] } }

  test('三个字段齐全 → 200，回整份新状态', async () => {
    const { controller } = await harness()
    const state = await send(controller, 'PUT', '/drawings', {
      expectedRevision: '0',
      views: [view],
      layout: { start: 'screen_a' },
    }) as { revision: string; assets: readonly { code: string }[] }
    expect(state.revision).toBe('1')
    expect(state.assets.map((asset) => asset.code)).toEqual(['screen_a'])
  })

  test('`expectedRevision` 缺键 / `null` → 形状错误', async () => {
    const { controller } = await harness()
    for (const body of [
      { views: [view], layout: {} },
      { expectedRevision: null, views: [view], layout: {} },
    ]) {
      expect(await failureOf(send(controller, 'PUT', '/drawings', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('`views` 不是数组 → 形状错误（`[]` 本身合法）', async () => {
    const { controller } = await harness()
    for (const views of [undefined, null, {}, 'x', 3]) {
      expect(await failureOf(send(controller, 'PUT', '/drawings', { expectedRevision: '0', views, layout: {} })))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('`views` 的元素不是对象（`1` / `"x"` / 数组 / `null`）→ 形状错误', async () => {
    const { controller } = await harness()
    for (const element of [1, 'x', [], null, true]) {
      expect(await failureOf(send(controller, 'PUT', '/drawings', {
        expectedRevision: '0', views: [element], layout: {},
      }))).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('`views` 的元素是 `{}` → 通过路由，由服务层报「画面缺少标识」', async () => {
    const { controller } = await harness()
    expect(await failureOf(send(controller, 'PUT', '/drawings', {
      expectedRevision: '0', views: [{}], layout: {},
    }))).toEqual({ kind: 'validation', message: '画面缺少标识' })
  })

  test('`layout` 不是对象（缺键 / `null` / 数组 / 字符串）→ 形状错误（`{}` 合法）', async () => {
    const { controller } = await harness()
    for (const layout of [undefined, null, [], 'x', 3]) {
      expect(await failureOf(send(controller, 'PUT', '/drawings', {
        expectedRevision: '0', views: [], layout,
      }))).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
    // `{}`（空布局）合法。回的是 `revision: "0"` / `initialized: true`：
    // `lockedState()` 会先 `INSERT … ON CONFLICT DO NOTHING` 建出状态行（Kotlin 同一句），
    // 随后「没变化」短路直接回 `previous` —— 所以状态行存在、修订仍是 0。
    // 这两条一起钉住的是「短路发生在 `revision+1` 之前」。
    const state = await send(controller, 'PUT', '/drawings', {
      expectedRevision: '0', views: [], layout: {},
    }) as { revision: string; initialized: boolean }
    expect(state.initialized).toBe(true)
    expect(state.revision).toBe('0')
  })

  test('`views: []` 是合法提交：先存两张再交空集，两张都归档', async () => {
    const { controller } = await harness()
    const view = { id: 'screen_a', name: '首页', scadaDrawing: { version: 1, width: 800, height: 600, nodes: [] } }
    const view2 = { id: 'screen_b', name: '第二页', scadaDrawing: { version: 1, width: 800, height: 600, nodes: [] } }
    await send(controller, 'PUT', '/drawings', { expectedRevision: '0', views: [view, view2], layout: {} })
    const state = await send(controller, 'PUT', '/drawings', {
      expectedRevision: '1', views: [], layout: {},
    }) as { revision: string; assets: readonly unknown[] }
    expect(state.revision).toBe('2')
    expect(state.assets).toEqual([])
  })

  test('Content-Type 不是 JSON → 形状错误（严格 JSON 通道）', async () => {
    const { controller } = await harness()
    expect(await failureOf(send(
      controller, 'PUT', '/drawings',
      { expectedRevision: '0', views: [], layout: {} },
      'text/plain',
    ))).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('JSON 原文坏掉 → 形状错误', async () => {
    const { controller } = await harness()
    expect(await failureOf(send(controller, 'PUT', '/drawings', '{')))
      .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('没有工程权限 → 403「需要工程权限」', async () => {
    const { controller } = await harness()
    // 不 `await`：`send()` 回的就是那条 promise，`failureOf()` 自己会 catch。
    // `await` 在这里会把拒绝提前抛出来，用例变成「未捕获的 403」。
    expect(await failureOf(send(
      controller, 'PUT', '/drawings',
      { expectedRevision: '0', views: [view], layout: {} },
      'application/json',
      [],
    ))).toEqual({ kind: 'authorization', message: '需要工程权限' })
  })

  test('没有租户上下文 → 403「资产需要明确的租户上下文」', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/drawings'
    const rejected = controller.routeApp.handle({
      request: new Request(`http://route.test${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedRevision: '0', views: [], layout: {} }),
      }),
      path,
      query: new URLSearchParams(),
      context: {
        principal: principal({ userId: 7, tenantId: null, permissions: ['scada:engineering:access'] }),
      } as never,
    })
    expect(await failureOf(rejected as Promise<unknown>))
      .toEqual({ kind: 'authorization', message: '资产需要明确的租户上下文' })
  })
})

/**
 * 变量点表的 26 列表头（与 `VARIABLE_TABLE_HEADER` 同一份列序）。
 *
 * 这里**不** import 产品常量：路由用例要验的是「用户粘进来的文本怎么被读」，
 * 从产品代码取表头会让「列序改错了」在两侧一起改、对拍永远绿。
 */
const VARIABLE_HEADER = [
  '标识', '名称', '类型', '来源', '值/表达式', '设备', '点位', '有效秒数',
  '归档', '死区', '归档周期(秒)', '保留天数', '单位', '小数位', '量程下限', '量程上限', '说明',
  '低低限', '低限', '高限', '高高限', '告警等级', '换算系数', '换算偏移', '接口', '取值路径',
]

/** 函数点表的 6 列表头。 */
const FUNCTION_HEADER = ['标识', '名称', '参数', '返回类型', '函数体', '参数类型']

/** 一行变量（26 格，未给的补空串）。 */
function variableTableRow(cells: Partial<Record<number, string>>): string {
  return VARIABLE_HEADER.map((_, index) => cells[index] ?? '').join('\t')
}

/** 表头 + 若干变量行。 */
function variableTableText(...rows: readonly string[]): string {
  return [VARIABLE_HEADER.join('\t'), ...rows].join('\n')
}

/** 一份最小合法的图元内容（与 `asset-service.test.ts` 的夹具同形，不复用）。 */
function symbolBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    expectedRevision: '0',
    code: 'custom_valve',
    name: '阀门',
    kind: 'SYMBOL',
    content: {
      category: '工艺',
      width: 64,
      height: 64,
      parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
      ports: [],
      signals: [],
    },
    ...overrides,
  }
}

describe('PUT /symbols：请求体判据', () => {
  test('六个字段齐全 → 200，回图元数组（新建）', async () => {
    const { controller } = await harness()
    const saved = await send(controller, 'PUT', '/symbols', symbolBody()) as readonly {
      code: string
      revision: string
    }[]
    expect(Array.isArray(saved)).toBe(true)
    expect(saved.map((symbol) => symbol.code)).toEqual(['custom_valve'])
    expect(saved[0]!.revision).toBe('1')
  })

  test('`id` 缺省 = 新建；给了 `id` = 改写（同一个端点两件事）', async () => {
    const { db, controller } = await harness()
    const [created] = await send(controller, 'PUT', '/symbols', symbolBody()) as readonly {
      id: string
      revision: string
    }[]
    const [renamed] = await send(controller, 'PUT', '/symbols', symbolBody({
      id: created!.id,
      expectedRevision: created!.revision,
      name: '新名',
    })) as readonly { name: string; revision: string }[]
    expect(renamed!.name).toBe('新名')
    expect(renamed!.revision).toBe('2')
    const row = await query<{ name: unknown }>(
      db, 'SELECT name FROM iot_scada_asset WHERE id = ?', [created!.id],
    )
    expect(row.rows[0]?.name).toBe('新名')
  })

  test('缺任一必填字段 → 400 形状错误（不兜默认值）', async () => {
    const { controller } = await harness()
    // 五个非空字段各缺一次。兜默认值会让「漏传 kind」看起来像「新建了一个空资产」。
    for (const key of ['expectedRevision', 'code', 'name', 'kind', 'content']) {
      const body = symbolBody()
      delete body[key]
      expect(await failureOf(send(controller, 'PUT', '/symbols', body)))
        .toEqual({
          kind: 'validation',
          message: '请求体缺失、格式错误或 Content-Type 不受支持',
        })
    }
  })

  test('`content` 不是对象（数组 / 字符串 / 数字）→ 同一句形状错误；空对象**放行**到业务校验', async () => {
    const { controller } = await harness()
    for (const content of [[], 'x', 3, true]) {
      expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody({ content }))))
        .toEqual({
          kind: 'validation',
          message: '请求体缺失、格式错误或 Content-Type 不受支持',
        })
    }
    // `{}` 是「合法形状、非法内容」：Jackson 收它，报的是业务那一句。
    // 拦在形状这一层会让 JVM 与 TS 对同一个请求给两种错误。
    expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody({ content: {} }))))
      .toEqual({ kind: 'validation', message: '项目图元的分类、尺寸或部件数量无效' })
  })

  test('`Content-Type: text/plain` → 形状错误（`receive<T>()` 只认 application/json）', async () => {
    const { controller } = await harness()
    expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody(), 'text/plain')))
      .toEqual({
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
  })

  test('坏 JSON / 字面量 null → 同一句形状错误', async () => {
    const { controller } = await harness()
    for (const body of ['{', 'null', '[]']) {
      expect(await failureOf(send(controller, 'PUT', '/symbols', body)))
        .toEqual({
          kind: 'validation',
          message: '请求体缺失、格式错误或 Content-Type 不受支持',
        })
    }
  })

  test('`id` 形态：数字要安全整数；字符串原样交给服务（Kotlin `id: String`）', async () => {
    const { controller } = await harness()
    // 数字：2120395162380152832 过 `JSON.parse` 已经是 …000，指向一个不存在的行。
    for (const id of [2120395162380152832, 1.5]) {
      expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody({ id }))))
        .toEqual({ kind: 'validation', message: '请求参数 id 格式错误' })
    }
    // 布尔 / 对象 / 数组：Jackson 把它们读成 `String` 会抛变换异常 → 形状错误。
    for (const id of [true, {}, []]) {
      expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody({ id }))))
        .toEqual({
          kind: 'validation',
          message: '请求体缺失、格式错误或 Content-Type 不受支持',
        })
    }
    // 字符串：`"abc"` 就是「目录里没有这一行」，不是参数格式问题。
    const stringId = await failureOf(send(controller, 'PUT', '/symbols', symbolBody({ id: 'abc' })))
    expect(stringId.kind).toBe('notFound')
    expect(stringId.message).toBe('资产不存在或不属于当前租户')
    // 字符串形态的 19 位号能过（`bodyIdOf` 原样透出，不经 `number`）。
    const [created] = await send(controller, 'PUT', '/symbols', symbolBody()) as readonly {
      id: string
      revision: string
    }[]
    const ok = await send(controller, 'PUT', '/symbols', symbolBody({
      id: created!.id,
      expectedRevision: created!.revision,
      name: '改过的名字',
    })) as readonly { name: string }[]
    expect(ok[0]!.name).toBe('改过的名字')
    // 但 `"+<id>"` **不**归一：Kotlin 的 `saveResource` 是
    // `state.assets.find { it.id == id }`（字符串比较），所以带正号的是另一行。
    // 只有 `restoreResource` 走 `toLongOrNull()`，那里 `"+id"` 才等价于 `id`。
    expect(await failureOf(send(controller, 'PUT', '/symbols', symbolBody({
      id: `+${created!.id}`,
      expectedRevision: '1',
      name: '改过的名字',
    })))).toEqual({ kind: 'notFound', message: '资产不存在或不属于当前租户' })
  })

  test('没有主体 → 401（鉴权在请求体解析之前）', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/symbols'
    const caught = await controller.routeApp.handle({
      request: new Request(`http://route.test${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: '{',
      }),
      path,
      query: new URLSearchParams(),
      // 空 context：`requirePrincipalOf()` 会给 401，而不是让坏 JSON 变成 400
      // （那会泄露「这个端点存在」）。
      context: {} as never,
    }).catch((error: unknown) => error)
    expect(isPlatformError(caught)).toBe(true)
  })
})

describe('POST /symbols/delete 与 /symbols/restore：请求体判据', () => {
  test('delete：两个字段齐全 → 200，回剩下的图元数组', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000601', tenantId: '0', code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: {}, revision: 2,
    })
    const left = await send(controller, 'POST', '/symbols/delete', {
      id: '681511170000000601',
      expectedRevision: '2',
    }) as readonly unknown[]
    expect(left).toEqual([])
  })

  test('delete：缺 `id` 或 `expectedRevision` → 形状错误', async () => {
    const { controller } = await harness()
    for (const body of [{ expectedRevision: '1' }, { id: '681511170000000601' }, {}]) {
      expect(await failureOf(send(controller, 'POST', '/symbols/delete', body)))
        .toEqual({
          kind: 'validation',
          message: '请求体缺失、格式错误或 Content-Type 不受支持',
        })
    }
  })

  test('restore：两个字段齐全 → 200；缺 `id` → 形状错误（不是「恢复全部」）', async () => {
    const { db, controller } = await harness()
    // 归档内容必须是**合法**图元：恢复会把它再过一遍 `validateSymbolContent()`。
    await insertAsset(db, {
      id: '681511170000000602', tenantId: '0', code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: symbolBody().content as Record<string, unknown>,
      revision: 3, deleted: 1,
    })
    const restored = await send(controller, 'POST', '/symbols/restore', {
      id: '681511170000000602',
      expectedRevision: '3',
    }) as readonly { code: string }[]
    expect(restored.map((symbol) => symbol.code)).toEqual(['custom_valve'])
    expect(await failureOf(send(controller, 'POST', '/symbols/restore', {
      expectedRevision: '3',
    }))).toEqual({
      kind: 'validation',
      message: '请求体缺失、格式错误或 Content-Type 不受支持',
    })
  })

  test('restore：`id` 不是 int64 → 400「资产标识无效」（形状正确之后才判）', async () => {
    const { controller } = await harness()
    // 这里走的是 service 的 int64 判据，不是 `legacyBodyId()` 那句：
    // 请求体形状合法、值不合法时，Kotlin 抛的是 `资产标识无效`。
    for (const id of ['   ', 'abc', '1.0', '9223372036854775808']) {
      expect(await failureOf(send(controller, 'POST', '/symbols/restore', {
        id,
        expectedRevision: '1',
      }))).toEqual({ kind: 'validation', message: '资产标识无效' })
    }
  })

  test('权限：普通账号 403「需要图元菜单权限」（三条端点同一句）', async () => {
    const { controller } = await harness()
    for (const [method, path, body] of [
      ['PUT', '/symbols', symbolBody()],
      ['POST', '/symbols/delete', { id: '681511170000000601', expectedRevision: '1' }],
      ['POST', '/symbols/restore', { id: '681511170000000602', expectedRevision: '1' }],
    ] as const) {
      expect(await failureOf(send(controller, method, path, body, 'application/json', [])))
        .toEqual({ kind: 'authorization', message: '需要图元菜单权限' })
    }
  })
})

describe('GET /flows 与 /flows/:code：段号与形状', () => {
  test('列表：200，回流程数组；`nodeCount` 是顶层 nodes 长度', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000551', tenantId: TENANT, code: 'flow_a', name: 'alpha',
      kind: 'FLOW', content: { version: 1, nodes: [{ id: 'n1' }, { id: 'n2' }], connections: [] },
    })
    await insertAsset(db, {
      id: '681511170000000552', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    const flows = await getOn(controller, '/flows') as readonly { code: string; nodeCount: number }[]
    expect(Array.isArray(flows)).toBe(true)
    expect(flows.map((flow) => [flow.code, flow.nodeCount])).toEqual([['flow_a', 2]])
  })

  test('打开：段号是 4 —— 取到的是 code 本身而不是字面量 `flows`', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000561', tenantId: TENANT, code: 'flow_a', name: 'alpha',
      kind: 'FLOW', content: { version: 1, nodes: [{ id: 'n1' }], connections: [] },
    })
    const asset = await getOn(controller, '/flows/flow_a') as { code: string; content: unknown }
    expect(asset.code).toBe('flow_a')
    // 打开要带整份文档（编辑器要的就是它）。
    expect(asset.content).toBeDefined()
    // 段号取错的症状是「每条请求都回 `流程不存在：flows`」—— 看着像参数没传。
    if (asset.code === 'flows') throw new Error('段号取到了字面量 `flows`')
  })

  test('打开：找不到是 404 `流程不存在：<code>`（不是 400、不是空对象）', async () => {
    const { controller } = await harness()
    expect(await failureOf(getOn(controller, '/flows/missing')))
      .toEqual({ kind: 'notFound', message: '流程不存在：missing' })
  })

  test('打开：code 里的百分号转义先解码再进 service', async () => {
    const { db, controller } = await harness()
    // 标识本身含 `-`；转义成 `%2D` 之后必须仍能命中 —— 不解码会得到「查不到」。
    await insertAsset(db, {
      id: '681511170000000571', tenantId: TENANT, code: 'flow-a', name: 'alpha',
      kind: 'FLOW', content: { version: 1, nodes: [], connections: [] },
    })
    const asset = await getOn(controller, '/flows/flow%2Da') as { code: string }
    expect(asset.code).toBe('flow-a')
  })

  test('权限：普通查看者两条都能读（流程面板不是管理员专属）', async () => {
    const { controller } = await harness()
    expect(await getOn(controller, '/flows', '', [])).toEqual([])
    expect(await failureOf(getOn(controller, '/flows/missing', '', [])))
      .toEqual({ kind: 'notFound', message: '流程不存在：missing' })
  })

  test('没有租户：两条都是 403「资产需要明确的租户上下文」', async () => {
    const { controller } = await harness()
    for (const pathAfterKey of ['/flows', '/flows/flow_a']) {
      const path = `/iot/scada-asset${pathAfterKey}`
      const failure = await controller.routeApp.handle({
        request: new Request(`http://route.test${path}`),
        path,
        query: new URLSearchParams(),
        context: { principal: principal({ userId: 7, tenantId: null, permissions: [] }) } as never,
      }).catch((error: unknown) => error)
      expect(isPlatformError(failure) ? { kind: failure.kind, message: failure.message } : failure)
        .toEqual({ kind: 'authorization', message: '资产需要明确的租户上下文' })
    }
  })
})

describe('GET /variable-table 与 /function-table：点表导出', () => {
  test('变量点表：200，`data` 是 `{ text }`，26 列表头', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000801', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: { type: 'number', unit: 'mg/L' },
    })
    const exported = await getOn(controller, '/variable-table') as { text: string }
    // 包错一层（裸字符串）会让前端 `result.text` 拿到 `undefined` 再被 `?? ''`
    // 静默吞成空表 —— 那个错在页面上看起来是「点表是空的」。
    expect(Object.keys(exported)).toEqual(['text'])
    const lines = exported.text.trimEnd().split('\n')
    expect(lines[0]!.split('\t')).toHaveLength(26)
    expect(lines[1]!.split('\t')[0]).toBe('nh3n')
  })

  test('函数点表：200，六列表头', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000811', tenantId: TENANT, code: 'add', name: 'add',
      kind: 'FUNCTION', content: { body: 'return a + b', params: ['a', 'b'] },
    })
    const exported = await getOn(controller, '/function-table') as { text: string }
    const lines = exported.text.trimEnd().split('\n')
    expect(lines[0]!.split('\t')).toHaveLength(6)
    expect(lines[1]!.split('\t')[0]).toBe('add')
  })

  test('普通查看者两条都能读（不是「需要工程权限」）', async () => {
    const { controller } = await harness()
    for (const path of ['/variable-table', '/function-table']) {
      const exported = await getOn(controller, path, '', []) as { text: string }
      expect(exported.text).toContain('标识')
    }
  })

  test('没有租户：两条都 403「资产需要明确的租户上下文」', async () => {
    const { controller } = await harness()
    for (const pathAfterKey of ['/variable-table', '/function-table']) {
      const path = `/iot/scada-asset${pathAfterKey}`
      const failure = await controller.routeApp.handle({
        request: new Request(`http://route.test${path}`),
        path,
        query: new URLSearchParams(),
        context: { principal: principal({ userId: 7, tenantId: null, permissions: [] }) } as never,
      }).catch((error: unknown) => error)
      expect(isPlatformError(failure) ? { kind: failure.kind, message: failure.message } : failure)
        .toEqual({ kind: 'authorization', message: '资产需要明确的租户上下文' })
    }
  })

})

/**
 * 点表**校验与保存**（`POST` / `PUT` 四条）的**路由层**判据。
 *
 * 与 service 用例分工：那里验「落库后果」，这里只验「请求体怎么被读进来」——
 * 五个形状判据一个都不能挪到 service，因为 service 收到的是已经解析好的
 * `ScadaTableInput`，看不到「缺键」与「`deleteMissing: "yes"`」这两种提交。
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | 缺 `text` / `text` 是 `null` / `text` 是数组 | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `text: ""` | 400 `点表内容为空`（**放行**到业务层，与 JVM 同一句） |
 * | `deleteMissing` 缺键 | 200，按 `false` 处理 |
 * | `deleteMissing: "yes"` / `1.5` | 400 形状错误（Jackson 的 `Boolean` 只认 `"true"`/`"false"`/整数） |
 * | `PUT` 缺 `expectedRevision` | 400 形状错误（乐观锁的对照面不能兜默认值） |
 */
describe('POST / PUT 点表四条：请求体判据', () => {
  test('校验（POST）：`{ text }` 齐全 → 200，回计划', async () => {
    const { controller } = await harness()
    const plan = await send(controller, 'POST', '/variable-table', {
      text: variableTableText(variableTableRow({ 0: 'a1', 1: '氨氮', 2: 'number', 3: '内部', 4: '1' })),
    }) as { rows: readonly { code: string; action: string }[]; canSave: boolean }
    expect(plan.rows.map((row) => [row.code, row.action])).toEqual([['a1', 'CREATE']])
    expect(plan.canSave).toBe(true)
  })

  test('校验（POST）：函数表同一形状，回计划', async () => {
    const { controller } = await harness()
    const plan = await send(controller, 'POST', '/function-table', {
      text: [FUNCTION_HEADER.join('\t'), 'f1\tf1\ta\tnumber\ta\t'].join('\n'),
    }) as { creates: number }
    expect(plan.creates).toBe(1)
  })

  test('`text` 缺键 / `null` / 容器 → 形状错误（不是「点表内容为空」）', async () => {
    const { controller } = await harness()
    for (const body of [{}, { text: null }, { text: [] }, { text: { a: 1 } }, { deleteMissing: true }]) {
      for (const [method, path] of [
        ['POST', '/variable-table'],
        ['PUT', '/variable-table'],
        ['POST', '/function-table'],
        ['PUT', '/function-table'],
      ] as const) {
        expect(await failureOf(send(controller, method, path, { expectedRevision: '0', ...body })))
          .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
      }
    }
  })

  test('`text: ""` 放行到业务层，报「点表内容为空」（与 JVM 同一句）', async () => {
    const { controller } = await harness()
    for (const [method, path] of [
      ['POST', '/variable-table'],
      ['PUT', '/variable-table'],
      ['POST', '/function-table'],
      ['PUT', '/function-table'],
    ] as const) {
      expect(await failureOf(send(controller, method, path, { expectedRevision: '0', text: '' })))
        .toEqual({ kind: 'validation', message: '点表内容为空' })
    }
  })

  test('`deleteMissing` 缺键按 `false`；给了非法值 → 形状错误', async () => {
    const { controller } = await harness()
    const text = variableTableText(variableTableRow({ 0: 'a1', 1: 'x', 2: 'number', 3: '内部', 4: '1' }))
    const plan = await send(controller, 'POST', '/variable-table', { text }) as { deleted: number }
    // 缺键 = 不删缺失项：兜成 `true` 会让一次「只想预览」的调用报出一堆 DELETE。
    expect(plan.deleted).toBe(0)
    for (const deleteMissing of ['yes', 1.5, {}, []]) {
      expect(await failureOf(send(controller, 'POST', '/variable-table', { text, deleteMissing })))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
    // `"true"` / `1` 是**合法**的（Jackson 的 `Boolean` 反序列化收它们，Avue 的开关真的会发 `"true"`）。
    for (const deleteMissing of ['true', 1]) {
      const accepted = await send(controller, 'POST', '/variable-table', { text, deleteMissing }) as {
        rows: readonly unknown[]
      }
      expect(accepted.rows).toHaveLength(1)
    }
  })

  test('`PUT` 缺 `expectedRevision` → 形状错误（乐观锁基准不兜默认值）', async () => {
    const { controller } = await harness()
    const text = variableTableText(variableTableRow({ 0: 'a1', 1: 'x', 2: 'number', 3: '内部', 4: '1' }))
    for (const [path] of [['/variable-table'], ['/function-table']] as const) {
      expect(await failureOf(send(controller, 'PUT', path, { text })))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
    // 数字形态的修订号被读成文本（Jackson 的 `String` 收数字），所以 `1` 与 `"1"` 等价。
    const saved = await send(controller, 'PUT', '/variable-table', {
      expectedRevision: 0, text,
    }) as { revision: string }
    expect(saved.revision).toBe('1')
  })

  test('保存（PUT）：200，回新的 `/state`（前端直接换掉本地目录）', async () => {
    const { controller } = await harness()
    const state = await send(controller, 'PUT', '/variable-table', {
      expectedRevision: '0',
      text: variableTableText(variableTableRow({ 0: 'a1', 1: '氨氮', 2: 'number', 3: '内部', 4: '1' })),
    }) as { revision: string; initialized: boolean; assets: readonly { code: string }[] }
    expect(state.initialized).toBe(true)
    expect(state.revision).toBe('1')
    expect(state.assets.map((asset) => asset.code)).toEqual(['a1'])
  })

  test('普通查看者能校验、不能保存（写侧要工程权限）', async () => {
    const { controller } = await harness()
    const text = variableTableText(variableTableRow({ 0: 'a1', 1: 'x', 2: 'number', 3: '内部', 4: '1' }))
    const plan = await send(controller, 'POST', '/variable-table', { text }, 'application/json', []) as {
      canSave: boolean
    }
    expect(plan.canSave).toBe(true)
    expect(await failureOf(send(controller, 'PUT', '/variable-table', { expectedRevision: '0', text }, 'application/json', [])))
      .toEqual({ kind: 'authorization', message: '需要工程权限' })
  })
})

/**
 * `GET /history` 的**五个必填**查询参数。
 *
 * 这一节的存在理由与 `/changes` 那节相同、结论相反：`/changes` 的 `assetId` 是
 * **可选**、给了才校验；`/history` 的五个全是**必填**，而且三个数字参数的解析器
 * 并不相同 —— 五行的 Kotlin 委托是
 *
 * ```kotlin
 * val assetId: String by call.queryParameters
 * val from: Long by call.queryParameters
 * val to: Long by call.queryParameters
 * val pageNo: Int by call.queryParameters
 * val pageSize: Int by call.queryParameters
 * ```
 *
 * 于是一个「统一用 `requiredIntOf` / `requiredLongOf` 收一遍」的重构会把
 * `?assetId=abc` 的文案从「变量标识无效」（service 说：改 URL 或目录过期）换成
 * 「请求参数 assetId 格式错误」（路由说：URL 拼错）—— 前端按这两句给不同提示。
 */
describe('GET /history：五个必填参数与两种解析器', () => {
  const HISTORY_ASSET = '681511170000000061'
  const VALID = `assetId=${HISTORY_ASSET}&from=1700000000000&to=1700000060000&pageNo=1&pageSize=10`

  test('五个参数齐全 → 200，回 `{ list, total }`', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: HISTORY_ASSET, tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertHistory(db, {
      id: 2001, assetId: HISTORY_ASSET, recordedAt: 1_700_000_030_000, value: '7.5',
    })
    const page = await getOn(controller, '/history', VALID) as {
      list: readonly { id: string; value: unknown }[]
      total: number
    }
    expect(page.total).toBe(1)
    // `value` 的 JSON 原文由服务层解一次：路由层不再碰它。
    expect(page.list[0]!.value).toBe(7.5)
    expect(page.list[0]!.id).toBe('2001')
  })

  test('缺任一必填参数 → 各自那句「不能为空」（不是兜默认值）', async () => {
    const { controller } = await harness()
    const cases: readonly { readonly missing: string; readonly expected: string }[] = [
      { missing: 'assetId', expected: '请求参数 assetId 不能为空' },
      { missing: 'from', expected: '请求参数 from 不能为空' },
      { missing: 'to', expected: '请求参数 to 不能为空' },
      { missing: 'pageNo', expected: '请求参数 pageNo 不能为空' },
      { missing: 'pageSize', expected: '请求参数 pageSize 不能为空' },
    ]
    for (const entry of cases) {
      const search = VALID.split('&')
        .filter((pair) => !pair.startsWith(`${entry.missing}=`))
        .join('&')
      expect(await failureOf(getOn(controller, '/history', search)))
        .toEqual({ kind: 'validation', message: entry.expected })
    }
  })

  test('`?assetId=abc` → 「变量标识无效」，**不是**「请求参数格式错误」', async () => {
    const { controller } = await harness()
    // 这一条是整个 describe 的重点：`assetId` 是 `String` 委托，判它是 service
    // 的业务判定（它还要区分「不像标识」与「不在本租户」），路由层只管缺没缺、重没重。
    expect(await failureOf(getOn(controller, '/history', VALID.replace(`assetId=${HISTORY_ASSET}`, 'assetId=abc'))))
      .toEqual({ kind: 'validation', message: '变量标识无效' })
  })

  test('`from` 走 int64：毫秒时间戳放行，形状错才 400', async () => {
    const { controller } = await harness()
    for (const value of ['abc', '', '1.0', ' 1', '1e12']) {
      expect(await failureOf(getOn(
        controller, '/history', VALID.replace('from=1700000000000', `from=${encodeURIComponent(value)}`),
      ))).toEqual({ kind: 'validation', message: '请求参数 from 格式错误' })
    }
    // 1.7e12 越过 int32：路由放行之后由 service 报「位号不存在」（库在这里是空的）。
    // 按 `Int` 判的实现会在这一句之前就 400，症状是「每一条合法历史请求都失败」。
    expect(await failureOf(getOn(controller, '/history', VALID)))
      .toEqual({ kind: 'validation', message: '变量不存在或不属于当前租户' })
  })

  test('`pageNo` / `pageSize` 走 int32：越界是「格式错误」，形状对但越界留给 service', async () => {
    const { controller } = await harness()
    for (const [name, value] of [
      ['pageNo', 'abc'],
      ['pageNo', '2147483648'],
      ['pageSize', '1.0'],
      ['pageSize', '-2147483649'],
    ] as const) {
      // 用字符类而不是 `\d`：模板串里的 `\d` 会被吃成 `d`，于是 replace 静默不命中。
      const search = VALID.replace(new RegExp(`${name}=[0-9]+`), `${name}=${encodeURIComponent(value)}`)
      expect(await failureOf(getOn(controller, '/history', search)))
        .toEqual({ kind: 'validation', message: `请求参数 ${name} 格式错误` })
    }
    // 形状对（int32 内）但越出业务区间（1..100000 / 1..100）：那句文案与
    // 「跨度超 31 天」共用同一个 400（Kotlin 把五个条件写在同一个 `if` 里）。
    for (const search of [VALID.replace('pageNo=1', 'pageNo=0'), VALID.replace('pageSize=10', 'pageSize=101')]) {
      expect(await failureOf(getOn(controller, '/history', search)))
        .toEqual({ kind: 'validation', message: '历史范围须不超过 31 天，页码与每页 1 至 100 条须有效' })
    }
  })

  test('重复键 → `请求参数 <name> 格式错误`（不是取第一个）', async () => {
    const { controller } = await harness()
    for (const search of [
      `${VALID}&assetId=${HISTORY_ASSET}`,
      `${VALID}&from=1700000000001`,
      `${VALID}&pageSize=20`,
    ]) {
      const caught = await failureOf(getOn(controller, '/history', search))
      expect(caught.kind).toBe('validation')
      expect(caught.message).toMatch(/^请求参数 \w+ 格式错误$/)
    }
  })

  test('匿名 → 401 `未登录或令牌已失效`（鉴权在参数解析之前）', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/history'
    const caught = await controller.routeApp
      .handle({
        request: new Request(`http://route.test${path}?${VALID}`),
        path,
        query: new URLSearchParams(VALID),
        context: {} as never,
      })
      .catch((error: unknown) => error)
    expect(isPlatformError(caught)).toBe(true)
    expect((caught as { kind?: string }).kind).toBe('authentication')
    expect((caught as Error).message).toBe('未登录或令牌已失效')
  })

  test('普通查看者（无工程权限）能读 —— 这条端点只要求租户', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: HISTORY_ASSET, tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    const page = await getOn(controller, '/history', VALID, []) as { total: number }
    expect(page.total).toBe(0)
  })
})

/**
 * 发一条**指定方法**的路由请求（`POST /default-apis` 用）。
 *
 * `getOn()` 只能发 GET（`new Request(url)` 的默认方法），而这条端点是 `POST`。
 * 不把 `getOn()` 改成收一个方法参数：那三节 `GET` 用例里「验的是哪条端点」
 * 全靠调用点的字面路径读出来，多一个参数会让它们全变成「传对了吗」的审查。
 */
async function sendOn(
  controller: ScadaAssetController,
  method: string,
  pathAfterKey: string,
  permissions: readonly string[] = ['scada:engineering:access'],
): Promise<unknown> {
  const path = `/iot/scada-asset${pathAfterKey}`
  return controller.routeApp.handle({
    request: new Request(`http://route.test${path}`, { method }),
    path,
    query: new URLSearchParams(),
    context: { principal: principal({ userId: 7, tenantId: TENANT, permissions }) } as never,
  })
}

/**
 * 接口资产两条端点的**路由层**判据。
 *
 * 与 `api-asset.test.ts` 分工：那边直接调 service（验判定面），这里走
 * `routeApp.handle()`（验「处理器收到什么、抛了什么」）。三条只在路由层存在的
 * 行为，全是用户可见的契约：
 *
 * 1. 两条都 `requirePrincipalOf` —— 匿名拿到 401 而不是业务错误（反过来的话，
 *    外部能靠 401/404 的差别把「这条端点存在吗」探出来）；
 * 2. `/apis/:code` 的 `{code}` **不校验形状**：一个不符合标识规则的 code 就是
 *    「查不到」，一路走到 service 回 404 `接口不存在或无权访问`，**不是**路由层 400。
 *    （与 `/pages/:code` 相反 —— 那条的 `PAGE_CODE_PATTERN` 判 400。）
 * 3. 段号取对了：写错成 3 会拿到字面量 `'apis'`，症状是每条请求都 404。
 */
describe('GET /apis/:code 与 POST /default-apis：路由层', () => {
  test('匿名 → 401 `未登录或令牌已失效`（两条都是）', async () => {
    const { controller } = await harness()
    for (const [method, pathAfterKey] of [
      ['GET', '/apis/scada_page_read'],
      ['POST', '/default-apis'],
    ] as const) {
      const path = `/iot/scada-asset${pathAfterKey}`
      const caught = await controller.routeApp
        .handle({
          request: new Request(`http://route.test${path}`, { method }),
          path,
          query: new URLSearchParams(),
          context: {} as never,
        })
        .catch((error: unknown) => error)
      expect(isPlatformError(caught)).toBe(true)
      expect((caught as { kind?: string }).kind).toBe('authentication')
      expect((caught as Error).message).toBe('未登录或令牌已失效')
    }
  })

  test('标识形状不合法也走 service：回 404 而不是路由层 400', async () => {
    const { controller } = await harness()
    // 五种都不符合 `[A-Za-z_][A-Za-z0-9_]{0,79}`：点、空格、连字符、大写开头的
    // 中文、以及空段。Ktor 那边也不校验形状（`store.apiContent(code)` 直接查）。
    for (const code of ['a.b', 'has%20space', 'has-hyphen', '%E4%B8%AD%E6%96%87', 'x'.repeat(81)]) {
      expect(await failureOf(getOn(controller, `/apis/${code}`)))
        .toEqual({ kind: 'notFound', message: '接口不存在或无权访问' })
    }
  })

  test('段号取对：`/apis/<code>` 里的 code 就是第 4 段（不是字面量 `apis`）', async () => {
    const { db, controller } = await harness()
    await insertAsset(db, {
      id: '681511170000000901', tenantId: TENANT, code: 'page_api_probe', name: '探针',
      kind: 'API', content: { transport: 'host', method: 'GET', url: '/system/user/profile/get' },
    })
    // 走路由拿到的是那条接口的 content —— 段号写错时这里会 404（取到 `'apis'`）。
    expect(await getOn(controller, '/apis/page_api_probe'))
      .toEqual({ transport: 'host', method: 'GET', url: '/system/user/profile/get' })
  })

  test('普通查看者能读、也能初始化（两条都只要租户，不要工程权限）', async () => {
    const { controller } = await harness()
    const state = await sendOn(controller, 'POST', '/default-apis', []) as {
      assets: readonly { kind: string }[]
      revision: string
    }
    expect(state.assets.filter((asset) => asset.kind === 'API')).toHaveLength(9)
    expect(state.revision).toBe('1')
    // 初始化之后再读一条：走的是同一份库，`apiContent` 的 404 判据与
    // `ensureDefaultApis` 的写入在同一个租户上下文里闭合。
    expect(await getOn(controller, '/apis/scada_page_read', '', []))
      .toEqual({
        transport: 'host',
        method: 'GET',
        url: '/iot/scada-asset/pages/{{code}}',
        params: '{{params}}',
      })
  })
})

/**
 * `PUT /resource`（单条资产保存）的**路由层**判据。
 *
 * 判定面（九步、五档配额、设备归属、短路）在 `resource-save.test.ts` 里用真库验；
 * 这里只守四件**只在路由层**成立的事：
 *
 * 1. 匿名拿 401 而不是形状错误 —— 鉴权在 `receiveJsonBody()` 之前。反过来的话，
 *    外部能靠「400 还是 401」把这条端点存在与否探出来；
 * 2. 请求体形状错误是本包唯一那一句（`LEGACY_BODY_SHAPE_ERROR`）：`code` / `name` /
 *    `kind` / `content` / `expectedRevision` 缺一即 400，且 `content` 是数组也算形状错。
 *    形状层不细化到「哪个字段缺了」是刻意的（与 `PUT /symbols` 同一套解析器）；
 * 3. `kind` 的值**不在路由层判**：`SCREEN` 一路走到 service 的兜底句，回的是业务
 *    400 而不是形状 400（R3.46 的 `PUT /resource` 只认八种 kind）；
 * 4. 写侧要工程权限：普通查看者拿到 403 `需要工程权限`，而不是 400/404。
 */
describe('PUT /resource：请求体与权限', () => {
  /** 一份最小合法的变量内容。 */
  const variable = { type: 'number', source: 'INTERNAL', value: 1 }

  test('匿名 → 401 `未登录或令牌已失效`（鉴权先于读体）', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/resource'
    // 体故意给一份**非法**的（缺 code）：如果实现先读体，这里会拿到 400。
    const caught = await controller.routeApp
      .handle({
        request: new Request(`http://route.test${path}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'VARIABLE' }),
        }),
        path,
        query: new URLSearchParams(),
        context: {} as never,
      })
      .catch((error: unknown) => error)
    expect(isPlatformError(caught)).toBe(true)
    expect((caught as { kind?: string }).kind).toBe('authentication')
    expect((caught as Error).message).toBe('未登录或令牌已失效')
  })

  test('五个字段缺任一 → 形状错误那一句', async () => {
    const { controller } = await harness()
    const full = {
      expectedRevision: '0',
      code: 'v_a',
      name: 'v_a',
      kind: 'VARIABLE',
      content: variable,
    }
    for (const missing of ['expectedRevision', 'code', 'name', 'kind', 'content'] as const) {
      const body: Record<string, unknown> = { ...full }
      delete body[missing]
      expect(await failureOf(send(controller, 'PUT', '/resource', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
      // `null` 与缺键同判：Jackson 的非空字段对两者都抛变换异常。
      expect(await failureOf(send(controller, 'PUT', '/resource', { ...full, [missing]: null })))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('`content` 是数组 / 标量 → 形状错误（`{}` 本身合法）', async () => {
    const { controller } = await harness()
    const body = { expectedRevision: '0', code: 'v_a', name: 'v_a', kind: 'VARIABLE' }
    for (const content of [[], [1], 'x', 3, true]) {
      expect(await failureOf(send(controller, 'PUT', '/resource', { ...body, content })))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
    // `{}` 能过形状层，随后在内容校验里报变量自己那一句 —— 形状层不替业务层先拒。
    expect(await failureOf(send(controller, 'PUT', '/resource', { ...body, content: {} })))
      .toEqual({ kind: 'validation', message: '变量类型应为 number、string 或 boolean' })
  })

  test('`Content-Type` 不是 JSON → 形状错误（合法 JSON 也一样）', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(
          controller, 'PUT', '/resource',
          { expectedRevision: '0', code: 'v_a', name: 'v_a', kind: 'VARIABLE', content: variable },
          'text/plain',
        ),
      ),
    ).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('`kind` 的值不在路由层判：`SCREEN` 走到 service 的兜底句', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(controller, 'PUT', '/resource', {
          expectedRevision: '0', code: 'screen_a', name: '首页', kind: 'SCREEN', content: {},
        }),
      ),
    ).toEqual({
      kind: 'validation',
      message: '该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产',
    })
  })

  test('普通查看者 → 403 `需要工程权限`（写侧不是只读端点）', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(
          controller, 'PUT', '/resource',
          { expectedRevision: '0', code: 'v_a', name: 'v_a', kind: 'VARIABLE', content: variable },
          'application/json',
          [],
        ),
      ),
    ).toEqual({ kind: 'authorization', message: '需要工程权限' })
  })
})

/**
 * `POST /restore-resource`（归档资产恢复）的**路由层**判据。
 *
 * 判定面（八步、同标识占用、四条配额、`layout` 补写）在 `restore-resource.test.ts`
 * 里用真库验；这里只守三件**只在路由层**成立的事：
 *
 * 1. 匿名拿 401 而不是形状错误 —— 鉴权在 `receiveJsonBody()` 之前；
 * 2. 请求体形状错误是本包唯一那一句（与 `POST /symbols/restore` **同一个解析器**，
 *    两个字段缺一即 400）；
 * 3. 写侧要工程权限：普通查看者拿到 403，而不是 400/404。
 *
 * 还多一条**形状层**与**语义层**的边界：`id` 不是 int64 时，路由层放行、service
 * 回 400「资产标识无效」—— 与 `/symbols/restore` 同处置（形状判据只管「是不是
 * 字符串」，不管「是不是数字」）。
 */
describe('POST /restore-resource：请求体与权限', () => {
  test('匿名 → 401 `未登录或令牌已失效`（鉴权先于读体）', async () => {
    const { controller } = await harness()
    const path = '/iot/scada-asset/restore-resource'
    // 体故意给一份**非法**的（缺 expectedRevision）：如果实现先读体，会拿到 400。
    const caught = await controller.routeApp
      .handle({
        request: new Request(`http://route.test${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: '1' }),
        }),
        path,
        query: new URLSearchParams(),
        context: {} as never,
      })
      .catch((error: unknown) => error)
    expect(isPlatformError(caught)).toBe(true)
    expect((caught as { kind?: string }).kind).toBe('authentication')
    expect((caught as Error).message).toBe('未登录或令牌已失效')
  })

  test('两个字段缺任一 / 给 `null` → 形状错误那一句', async () => {
    const { controller } = await harness()
    for (const body of [
      { expectedRevision: '0' },
      { id: '9000000001' },
      {},
      { id: null, expectedRevision: '0' },
      { id: '9000000001', expectedRevision: null },
    ]) {
      expect(await failureOf(send(controller, 'POST', '/restore-resource', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('`id` 不是 int64 → 路由层放行，service 回 400 `资产标识无效`', async () => {
    const { controller } = await harness()
    // 形状层只管「是不是字符串」：`abc` 能过 `restoreInputOf()`，随后在
    // `requireInt64Text()` 报 400。这与 `/symbols/restore` 是同一处置。
    expect(
      await failureOf(send(controller, 'POST', '/restore-resource', { id: 'abc', expectedRevision: '0' })),
    ).toEqual({ kind: 'validation', message: '资产标识无效' })
  })

  test('`Content-Type` 不是 JSON → 形状错误（合法 JSON 也一样）', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(controller, 'POST', '/restore-resource', { id: '9000000001', expectedRevision: '0' }, 'text/plain'),
      ),
    ).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('普通查看者 → 403 `需要工程权限`（不是图元那一支的「需要图元菜单权限」）', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(controller, 'POST', '/restore-resource', { id: '9000000001', expectedRevision: '0' }, 'application/json', []),
      ),
    ).toEqual({ kind: 'authorization', message: '需要工程权限' })
  })
})

/**
 * 发布页**写侧**两条端点的路由层判据。
 *
 * 与 `page-publish.test.ts` 分工：那边直接调 service（验七步语义与落库），这里走
 * `routeApp.handle()`（验「处理器收到什么、抛了什么」）。三条只在路由层存在的
 * 行为，全是用户可见的契约：
 *
 * 1. 两条都 `requirePrincipalOf` —— 匿名拿到 401 而不是业务错误；
 * 2. 五个（发布）/ 两个（回滚）字段全必填，缺任一 → 400 同一句形状错误；
 * 3. `/pages/:code/rollback` 的 `{code}` 在第 **4** 段（不是 5）：写成 5 会取到
 *    字面量 `'rollback'`，症状是每条回滚请求都 400「页面标识非法」。
 *
 * 还有一条**只在路由层**能验的分工：形状层不判业务值。`revision: "abc"` 能过
 * `pageRollbackOf()`，随后在 service 的 `positiveRevisionOf()` 报
 * 「发布版本无效」—— 两层回答两个不同的问题（请求封装对不对 / 版本号是不是
 * 一个能回滚的目标），合成一层会让两个提示互相顶替。
 */
describe('POST /pages 与 POST /pages/:code/rollback：路由层', () => {
  /** 一份可发布的资产集（与 `page-publish.test.ts` 的夹具同形，不复用）。 */
  async function seedPublishable(db: Db): Promise<void> {
    await insertAsset(db, {
      id: '9000003001', tenantId: TENANT, code: 'level', name: '液位',
      kind: 'VARIABLE', content: { unit: 'm' },
    })
    await insertAsset(db, {
      id: '9000003002', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN',
      content: {
        id: 'line_a',
        name: 'A 线',
        scadaDrawing: {
          version: 1,
          width: 1024,
          height: 640,
          nodes: [{ id: 'n1', binding: { variableId: '9000003001' } }],
          shapes: [],
        },
      },
    })
  }

  const publishBody = {
    code: 'line_a',
    name: 'A 线',
    screenCode: 'line_a',
    expectedStateRevision: '0',
    expectedRevision: '0',
  }

  test('匿名 → 401 `未登录或令牌已失效`（两条都是）', async () => {
    const { controller } = await harness()
    for (const [method, pathAfterKey] of [
      ['POST', '/pages'],
      ['POST', '/pages/line_a/rollback'],
    ] as const) {
      const path = `/iot/scada-asset${pathAfterKey}`
      const caught = await controller.routeApp
        .handle({
          request: new Request(`http://route.test${path}`, { method }),
          path,
          query: new URLSearchParams(),
          // `context: {}`（没有 principal）而不是省略：`requirePrincipalOf` 的两支
          // 是「没有主体」与「主体过期」，省略 context 走的是前者，与 HTTP 上的匿名
          // 请求同一个形状。
          context: {} as never,
        })
        .catch((error: unknown) => error)
      expect(isPlatformError(caught)).toBe(true)
      expect((caught as { kind?: string }).kind).toBe('authentication')
      expect((caught as Error).message).toBe('未登录或令牌已失效')
    }
  })

  test('发布：五个字段齐全 → 200，回完整快照', async () => {
    const { db, controller } = await harness()
    await seedPublishable(db)
    const release = await send(controller, 'POST', '/pages', publishBody) as {
      revision: string
      assets: readonly { kind: string }[]
    }
    expect(release.revision).toBe('1')
    expect(release.assets.map((asset) => asset.kind)).toEqual(['SCREEN', 'VARIABLE'])
  })

  test('发布：五个字段缺任一 → 400 形状错误', async () => {
    const { controller } = await harness()
    for (const key of Object.keys(publishBody)) {
      const body: Record<string, unknown> = { ...publishBody }
      delete body[key]
      expect(await failureOf(send(controller, 'POST', '/pages', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('发布：`null` 与容器值同属形状错误', async () => {
    const { controller } = await harness()
    for (const body of [
      { ...publishBody, code: null },
      { ...publishBody, name: [] },
      { ...publishBody, screenCode: {} },
      { ...publishBody, expectedStateRevision: null },
      // `screenCode: {}` / `[]` 抛（Jackson 无法把容器读成 `String`）；`false` 不抛 ——
      // 它走 `String.valueOf` 变成 `"false"`，与 JVM 上 `String` 反序列化同口径，
      // 随后在 service 的乐观锁那一关 409（那一条由 `page-publish.test.ts` 覆盖）。
      { ...publishBody, expectedRevision: {} },
    ]) {
      expect(await failureOf(send(controller, 'POST', '/pages', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('发布：数字形态的文本字段放行（Jackson 的 `String` 收数字）', async () => {
    const { db, controller } = await harness()
    await seedPublishable(db)
    // `expectedRevision: 0` 与 `expectedStateRevision: 0` 是**非字符串**，
    // `legacyBodyText()` 转成 `"0"` —— 与 JVM 上 `String` 反序列化同口径。
    // 前端 `request.post` 在某些封装里会把这两条当数字发出去。
    const release = await send(controller, 'POST', '/pages', {
      ...publishBody,
      expectedStateRevision: 0,
      expectedRevision: 0,
    }) as { revision: string }
    expect(release.revision).toBe('1')
  })

  test('发布：`Content-Type` 不是 JSON → 形状错误', async () => {
    const { controller } = await harness()
    expect(await failureOf(send(controller, 'POST', '/pages', publishBody, 'text/plain')))
      .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('发布：没有工程权限 → 403 `需要工程权限`', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(send(controller, 'POST', '/pages', publishBody, 'application/json', [])),
    ).toEqual({ kind: 'authorization', message: '需要工程权限' })
  })

  test('发布：空串 `code` 放行到 service，回 400「页面标识以小写字母开头…」', async () => {
    const { controller } = await harness()
    // 形状层不拦空串：`""` 是合法 `String`。分成两层是刻意的 —— 这里的 400 指向
    // 「你填的标识不对」，形状错误指向「请求封装错了」。
    expect(await failureOf(send(controller, 'POST', '/pages', { ...publishBody, code: '' })))
      .toEqual({
        kind: 'validation',
        message: '页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位',
      })
  })

  test('回滚：两个字段齐全 → 200；`{code}` 取的是第 4 段', async () => {
    const { db, controller } = await harness()
    await seedPublishable(db)
    await send(controller, 'POST', '/pages', publishBody)
    await send(controller, 'POST', '/pages', { ...publishBody, name: '第二版', expectedRevision: '1' })
    // 段号写错成 5 会取到字面量 `'rollback'`，于是这里会得到 400 标识非法。
    const rolled = await send(controller, 'POST', '/pages/line_a/rollback', {
      revision: '1',
      expectedRevision: '2',
    }) as { revision: string; name: string }
    expect(rolled.revision).toBe('3')
    expect(rolled.name).toBe('A 线')
  })

  test('回滚：两个字段缺任一 → 400 形状错误', async () => {
    const { controller } = await harness()
    for (const body of [{ revision: '1' }, { expectedRevision: '1' }, {}, { revision: null, expectedRevision: '1' }]) {
      expect(await failureOf(send(controller, 'POST', '/pages/line_a/rollback', body)))
        .toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
    }
  })

  test('回滚：`revision: "abc"` 过形状层，service 回 400「发布版本无效」', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(send(controller, 'POST', '/pages/line_a/rollback', { revision: 'abc', expectedRevision: '0' })),
    ).toEqual({ kind: 'validation', message: '发布版本无效' })
  })

  test('回滚：没有工程权限 → 403；`Content-Type` 不对 → 形状错误', async () => {
    const { controller } = await harness()
    expect(
      await failureOf(
        send(controller, 'POST', '/pages/line_a/rollback', { revision: '1', expectedRevision: '0' }, 'application/json', []),
      ),
    ).toEqual({ kind: 'authorization', message: '需要工程权限' })
    expect(
      await failureOf(
        send(controller, 'POST', '/pages/line_a/rollback', { revision: '1', expectedRevision: '0' }, 'text/plain'),
      ),
    ).toEqual({ kind: 'validation', message: '请求体缺失、格式错误或 Content-Type 不受支持' })
  })

  test('没有租户上下文 → 403「资产需要明确的租户上下文」（两条都是）', async () => {
    const { controller } = await harness()
    for (const [pathAfterKey, body] of [
      ['/pages', publishBody],
      ['/pages/line_a/rollback', { revision: '1', expectedRevision: '0' }],
    ] as const) {
      const path = `/iot/scada-asset${pathAfterKey}`
      const rejected = controller.routeApp.handle({
        request: new Request(`http://route.test${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        path,
        query: new URLSearchParams(),
        context: {
          principal: principal({ userId: 7, tenantId: null, permissions: ['scada:engineering:access'] }),
        } as never,
      })
      expect(await failureOf(rejected as Promise<unknown>))
        .toEqual({ kind: 'authorization', message: '资产需要明确的租户上下文' })
    }
  })
})
