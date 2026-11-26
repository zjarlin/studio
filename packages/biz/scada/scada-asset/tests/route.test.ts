import { afterEach, describe, expect, test } from 'bun:test'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Context } from '@deepseek-ai/cordis'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { isPlatformError, principal } from '@zjarlin/platform-http/shared'
import { ScadaAssetController } from '../backend/index.ts'
import { insertAsset, insertChange, openScadaSqlite, type ScadaDatabase } from './support/database.ts'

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

const TENANT = 2002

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
  return { db: database.db, controller: root.di.get(ScadaAssetController) }
}

/**
 * 发一条路由请求。
 *
 * `path` 必须带 `routeKey`（`/iot/scada-asset/...`）：`RouteAppRequest.path` 的口径是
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
