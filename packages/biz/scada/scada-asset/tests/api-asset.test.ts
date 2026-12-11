import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ScadaAssetRepository, ScadaAssetService } from '../backend/index.ts'
import { GLOBAL_TENANT_ID, type ScadaAssetView } from '../shared/index.ts'
import {
  insertAsset,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 接口资产两条端点（`GET /apis/{code}` + `POST /default-apis`）的**真 sql.js 库**测试。
 *
 * 这两条能成一组、也是本轮优先级最高的原因：`scada-host` 的
 * `workspace/scada-asset-cache.ts#loadScadaAssets()` 在**第一次加载资产库之前**就
 * `await ensureDefaultScadaApis()`，而那条端点在迁移前是 reserved（带令牌 404）——
 * 于是整个组态工作台的资产库打不开，用户看到的是「组态画布空白」而不是「接口 404」。
 * 同一个前缀下的 `project-assets/api-polling.ts` 每个绑定了接口的图元都在轮询
 * `GET /apis/{code}`，同样 404。
 *
 * 这里守的是三组事实，每一组都对应一条真实后果：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | `apiContent` 的四种「查不到」 | 分开回答会让这条端点变成探测口，能读出别的租户存了哪些接口 |
 * | `ensureDefaultApis` 的幂等 / 占用 / 归档 | 二次初始化把用户特意归档的声明**复活**，或每次首页加载都推进聚合修订（所有画布下一次保存假冲突 409） |
 * | 九条内置声明的逐字内容 | 键序变了 `digest` 就变，「同一条内置接口在 JVM 与 TS 上算不算同一版」得到一个假差异 |
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
/** 工程权限。 */
const ENGINEER = ['scada:engineering:access']
/** 普通查看者：没有工程权限、也没有图元菜单权限。 */
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[], tenantId: string | null = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

async function harness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
  const openedHandle = await openScadaSqlite()
  opened.push(openedHandle)
  return {
    db: openedHandle.db,
    assets: new ScadaAssetService(new ScadaAssetRepository(openedHandle.db)),
  }
}

async function expectPlatformError(
  pending: Promise<unknown>,
  kind: string,
  message?: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: string }).kind).toBe(kind)
  if (message !== undefined) {
    expect((thrown as Error).message).toBe(message)
  }
}

/** 一条接口资产。 */
function api(
  code: string,
  id: string,
  content: Record<string, unknown>,
  name = code,
  revision = '1',
): ScadaAssetView {
  return { id, code, name, kind: 'API', revision, content }
}

async function seed(
  db: Db,
  asset: ScadaAssetView,
  tenantId: string = TENANT,
  deleted = 0,
): Promise<void> {
  await insertAsset(db, {
    id: asset.id,
    tenantId,
    code: asset.code,
    name: asset.name,
    kind: asset.kind,
    content: asset.content,
    revision: Number(asset.revision),
    deleted,
  })
}

/**
 * 把前 `count` 条内置声明塞进**回收站**（`deleted=1`）。
 *
 * 单写一个助手是因为「回收站里的内置声明」在三条用例里都要造，而每一处的
 * 编号与内容都必须与真实内置声明一致 —— 手抄三遍会让某一条漂移。
 */
async function seedArchivedDefaults(db: Db, count = KOTLIN_DEFAULTS.length): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const [code, name, content] = KOTLIN_DEFAULTS[index]!
    await seed(
      db,
      api(code, String(681511170000600100n + BigInt(index)), content, name),
      TENANT,
      1,
    )
  }
}

/** 本租户 `kind='API' AND deleted=0` 的行数与全部 code（升序）。 */
async function liveApisOf(
  db: Db,
  tenantId: string = TENANT,
): Promise<{ count: number; codes: string[] }> {
  const result = await query<{ code: unknown }>(
    db,
    `SELECT code FROM iot_scada_asset
      WHERE tenant_id = ? AND kind = 'API' AND deleted = 0 ORDER BY code`,
    [tenantId],
  )
  return { count: result.rows.length, codes: result.rows.map((row) => String(row.code)) }
}

/** 状态行的修订；行不存在时回 `null`。 */
async function revisionOf(db: Db, tenantId: string = TENANT): Promise<unknown> {
  const result = await query<{ revision: unknown }>(
    db,
    'SELECT revision FROM iot_scada_state WHERE tenant_id = ?',
    [tenantId],
  )
  return result.rows[0]?.revision ?? null
}

/**
 * Kotlin `DEFAULT_SCADA_PAGE_APIS` 的逐字副本（`ScadaAssetStore.kt:1290`）。
 *
 * 在测试里**再抄一遍**而不是 import service 的那个常量：那份常量是被测对象，
 * 拿它自己当期望值等于「改错了也全绿」。这一份抄自 Kotlin 原文，是独立的一侧。
 */
const KOTLIN_DEFAULTS: readonly (readonly [string, string, Record<string, unknown>])[] = [
  ['scada_page_read', '读取发布页面', {
    transport: 'host', method: 'GET', url: '/iot/scada-asset/pages/{{code}}', params: '{{params}}',
  }],
  ['scada_page_history', '读取发布历史', {
    transport: 'host', method: 'GET', url: '/iot/scada-asset/pages/{{code}}/history', params: '{{params}}',
  }],
  ['scada_page_publish', '发布页面', {
    transport: 'host', method: 'POST', url: '/iot/scada-asset/pages', data: '{{data}}',
  }],
  ['scada_page_rollback', '回滚发布页面', {
    transport: 'host', method: 'POST', url: '/iot/scada-asset/pages/{{code}}/rollback', data: '{{data}}',
  }],
  ['page_api_7d99c3fec2169696c7e3', '读取个人资料', {
    transport: 'host', method: 'GET', url: '/system/user/profile/get',
  }],
  ['page_api_0a36a5119818202dee10', '读取当前权限', {
    transport: 'host', method: 'GET', url: '/system/auth/get-permission-info',
  }],
  ['page_api_07bf0a60bd2125c436e2', '上传头像', {
    transport: 'host', method: 'POST', url: '/infra/file/upload', requestType: 'multipart',
  }],
  ['page_api_3153e05ddfb1a9caeb3d', '更新个人资料', {
    transport: 'host', method: 'PUT', url: '/system/user/profile/update', data: '{{data}}',
  }],
  ['page_api_27a2a0246513954b8ac6', '更新登录密码', {
    transport: 'host', method: 'PUT', url: '/system/user/profile/update-password', data: '{{data}}',
  }],
]

describe('apiContent：只回裸 content', () => {
  test('命中时回的是裸 content 对象，不是 `{ content }`', async () => {
    const { db, assets } = await harness()
    const content = { transport: 'host', method: 'GET', url: '/system/user/profile/get' }
    await seed(db, api('page_api_read_profile', '681511170000000001', content))

    const result = await assets.apiContent(contextOf(VIEWER), 'page_api_read_profile')
    // 逐字节：键序也是契约（`api-polling.ts` 直接读 `content.transport` / `content.url`）。
    expect(result).toEqual(content)
    expect(Object.keys(result)).toEqual(['transport', 'method', 'url'])
    // 没有多包一层 —— 包了之后调用点会拿到 `undefined` 再被兜成默认值，
    // 表现为「绑定的接口永远发不出去」而不是报错。
    expect(result).not.toHaveProperty('content')
  })

  test('普通查看者就能读（只要租户，不要求工程权限）', async () => {
    const { db, assets } = await harness()
    await seed(db, api('page_api_a', '681511170000000011', { method: 'GET', url: '/x' }))
    expect(await assets.apiContent(contextOf(VIEWER), 'page_api_a')).toEqual({ method: 'GET', url: '/x' })
  })

  test('四种「查不到」都是同一句 404（不区分，避免变成探测口）', async () => {
    const { db, assets } = await harness()
    // 别的租户的接口
    await seed(db, api('theirs', '681511170000000021', { method: 'GET', url: '/x' }), OTHER_TENANT)
    // 本租户但已归档
    await seed(db, api('archived', '681511170000000022', { method: 'GET', url: '/x' }), TENANT, 1)
    // 本租户、活行，但 kind 不是 API（画面/变量即使 code 撞上也不该被当成接口返回）
    await seed(db, {
      id: '681511170000000023', code: 'not_api', name: 'not_api', kind: 'VARIABLE',
      revision: '1', content: { method: 'GET', url: '/x' },
    })
    // 全局图元目录里的行（tenant_id=0）
    await seed(db, {
      id: '681511170000000024', code: 'centrifugal-pump', name: '离心泵', kind: 'SYMBOL',
      revision: '1', content: { category: '图元' },
    }, GLOBAL_TENANT_ID)

    for (const code of ['theirs', 'archived', 'not_api', 'centrifugal-pump', 'missing']) {
      expect(await assets.apiContent(contextOf(VIEWER), code).catch((error: unknown) => error))
        .toMatchObject({ kind: 'notFound', message: '接口不存在或无权访问' })
    }
  })

  test('没有租户 → 403「资产需要明确的租户上下文」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.apiContent(contextOf(VIEWER, null), 'x'),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('不加聚合锁、不建状态行（这条端点会被反复轮询）', async () => {
    const { db, assets } = await harness()
    await seed(db, api('page_api_a', '681511170000000031', { method: 'GET', url: '/x' }))
    // sql.js 上 `lockAggregate()` 本来就是空操作，PG 上才会发 advisory lock；
    // 这里守的是**不产生副作用**这一面：一次读不该凭空造出 `iot_scada_state` 行。
    expect(await revisionOf(db)).toBeNull()
    await assets.apiContent(contextOf(VIEWER), 'page_api_a')
    expect(await revisionOf(db)).toBeNull()
  })
})

describe('ensureDefaultApis：九条内置声明的补齐', () => {
  test('空租户：插入九条、推进一次修订、回新状态', async () => {
    const { db, assets } = await harness()

    const state = await assets.ensureDefaultApis(contextOf(VIEWER))
    // 普通查看者也能调（前端首次加载资产库时打的就是它）。
    expect(state.revision).toBe('1')
    expect(state.initialized).toBe(true)
    const apis = state.assets.filter((asset) => asset.kind === 'API')
    expect(apis.map((asset) => asset.code).sort()).toEqual(
      KOTLIN_DEFAULTS.map(([code]) => code).sort(),
    )
    // 落库的事实：九条活行 + 修订从 0 到 1。
    expect(await liveApisOf(db)).toEqual({
      count: 9,
      codes: [...KOTLIN_DEFAULTS.map(([code]) => code)].sort(),
    })
    expect(Number(await revisionOf(db))).toBe(1)
  })

  test('九条内容与 Kotlin 逐字相同（含键序，因为 digest 对字节算）', async () => {
    const { db, assets } = await harness()
    await assets.ensureDefaultApis(contextOf(VIEWER))

    const rows = await query<{ code: unknown; name: unknown; content: unknown }>(
      db,
      `SELECT code, name, content FROM iot_scada_asset WHERE kind = 'API' AND deleted = 0`,
    )
    const actual = new Map(
      rows.rows.map((row) => [
        String(row.code),
        { name: String(row.name), content: JSON.parse(String(row.content)) as Record<string, unknown> },
      ]),
    )
    expect(actual.size).toBe(KOTLIN_DEFAULTS.length)
    for (const [code, name, content] of KOTLIN_DEFAULTS) {
      expect(actual.get(code)).toEqual({ name, content })
      // 键序单独断一次：`toEqual` 不看键序，而 `content` 的 JSON 文本会进
      // `content_snapshot` 与 `digest`。键序变了摘要就变了。
      expect(Object.keys(actual.get(code)!.content)).toEqual(Object.keys(content))
    }
  })

  test('再调一次是幂等：不新增、不推进修订、不写历史', async () => {
    const { db, assets } = await harness()
    const first = await assets.ensureDefaultApis(contextOf(VIEWER))
    const historyBefore = await query<{ count: unknown }>(
      db,
      'SELECT COUNT(*) AS count FROM iot_scada_asset_change',
    )

    const second = await assets.ensureDefaultApis(contextOf(VIEWER))
    // 修订不能动：推进一次会让所有画布下一次保存撞 409「请保留草稿并重新加载」，
    // 而这条端点是首页每次加载资产库前都会打的。
    expect(second.revision).toBe(first.revision)
    expect(second.assets.filter((asset) => asset.kind === 'API')).toHaveLength(9)
    expect(await liveApisOf(db)).toMatchObject({ count: 9 })
    const historyAfter = await query<{ count: unknown }>(
      db,
      'SELECT COUNT(*) AS count FROM iot_scada_asset_change',
    )
    expect(Number(historyAfter.rows[0]?.count)).toBe(Number(historyBefore.rows[0]?.count))
  })

  test('code 已被占用（活行）就跳过，且不改它', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      api('scada_page_read', '681511170000000041', { method: 'GET', url: '/custom' }, '我的读取'),
    )

    await assets.ensureDefaultApis(contextOf(VIEWER))
    // 只补了剩下八条，那一条原样留着（内容与名称都没被内置声明覆盖）。
    expect(await liveApisOf(db)).toMatchObject({ count: 9 })
    const row = await query<{ name: unknown; content: unknown }>(
      db,
      `SELECT name, content FROM iot_scada_asset WHERE code = 'scada_page_read'`,
    )
    expect(row.rows).toHaveLength(1)
    expect(String(row.rows[0]!.name)).toBe('我的读取')
    expect(JSON.parse(String(row.rows[0]!.content))).toEqual({ method: 'GET', url: '/custom' })
  })

  test('name 已被占用也跳过（两个集合分别判，不是成对判）', async () => {
    const { db, assets } = await harness()
    // code 与内置声明**都不同**，但 name 撞上「读取发布页面」。
    await seed(
      db,
      api('my_reader', '681511170000000051', { method: 'GET', url: '/custom' }, '读取发布页面'),
    )

    await assets.ensureDefaultApis(contextOf(VIEWER))
    const live = await liveApisOf(db)
    // 8 条内置 + 1 条自己的：`scada_page_read` **没有**被插入 —— 否则库里会有两条
    // 同名接口，而接口没有唯一索引兜底。
    expect(live.count).toBe(9)
    expect(live.codes).not.toContain('scada_page_read')
  })

  test('已归档的同 code 记录不复活，也不新建同 code 的活行', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      api('scada_page_publish', '681511170000000061', { method: 'GET', url: '/old' }, '发布页面'),
      TENANT,
      1,
    )

    await assets.ensureDefaultApis(contextOf(VIEWER))
    // 占用集**含回收站**：`scada_page_publish` 被跳过。
    expect(await liveApisOf(db)).toMatchObject({ count: 8 })
    // 那一行还在回收站里，内容与修订都没动。
    const archived = await query<{ content: unknown; deleted: unknown }>(
      db,
      `SELECT content, deleted FROM iot_scada_asset WHERE code = 'scada_page_publish'`,
    )
    expect(archived.rows).toHaveLength(1)
    expect(Number(archived.rows[0]!.deleted)).toBe(1)
    expect(JSON.parse(String(archived.rows[0]!.content))).toEqual({ method: 'GET', url: '/old' })
  })

  test('配额：活接口 492 条 + 9 条缺口 → 400「一个租户最多保存 500 个接口资产」', async () => {
    const { db, assets } = await harness()
    // 492 条活接口，标识都避开内置那九条。
    for (let index = 0; index < 492; index += 1) {
      await seed(
        db,
        api(`filler_${index}`, String(681511170000000100n + BigInt(index)), { method: 'GET', url: '/x' }),
      )
    }
    expect((await liveApisOf(db)).count).toBe(492)

    await expectPlatformError(
      assets.ensureDefaultApis(contextOf(VIEWER)),
      'validation',
      '一个租户最多保存 500 个接口资产',
    )
    // 一条都没写进去（判据在写循环之前）。
    expect((await liveApisOf(db)).count).toBe(492)
  })

  test('配额判据只在有缺口时生效：正好 500 条活接口 + 全部已占用 → 幂等 200', async () => {
    const { db, assets } = await harness()
    // 九条内置（全部已占用）+ 491 条填充 = 500 条活接口。缺口的条数是 0，
    // 所以「500 + 0 > 500」不成立 —— 一条满载的租户仍然调得通这条端点。
    await assets.ensureDefaultApis(contextOf(VIEWER))
    for (let index = 0; index < 491; index += 1) {
      await seed(
        db,
        api(`filler_${index}`, String(681511170000100100n + BigInt(index)), { method: 'GET', url: '/x' }),
      )
    }
    expect((await liveApisOf(db)).count).toBe(500)

    const state = await assets.ensureDefaultApis(contextOf(VIEWER))
    expect(state.assets.filter((asset) => asset.kind === 'API')).toHaveLength(500)
    // 修订已经在第一次调用时推到 1；第二次没有新增，**不该**再推进。
    expect(Number(await revisionOf(db))).toBe(1)
  })

  test('归档行不挡配额、但挡住补齐：九条全在回收站 → 缺口 0，回 200 且一条不写', async () => {
    const { db, assets } = await harness()
    for (let index = 0; index < 492; index += 1) {
      await seed(
        db,
        api(`filler_${index}`, String(681511170000200100n + BigInt(index)), { method: 'GET', url: '/x' }),
      )
    }
    await seedArchivedDefaults(db)

    const state = await assets.ensureDefaultApis(contextOf(VIEWER))
    // 占用集含回收站 → 缺口是 0（不是 9），于是 492 + 0 不超限。
    expect(state.assets.filter((asset) => asset.kind === 'API')).toHaveLength(492)
    expect((await liveApisOf(db)).count).toBe(492)
  })

  test('缺口超限时回 400（回收站挡住一部分缺口，剩下的仍可能超限）', async () => {
    const { db, assets } = await harness()
    // 496 条活接口 + 九条内置里只有三条在回收站里 → 缺口 6，496 + 6 > 500。
    for (let index = 0; index < 496; index += 1) {
      await seed(
        db,
        api(`filler_${index}`, String(681511170000400100n + BigInt(index)), { method: 'GET', url: '/x' }),
      )
    }
    await seedArchivedDefaults(db, 3)

    await expectPlatformError(
      assets.ensureDefaultApis(contextOf(VIEWER)),
      'validation',
      '一个租户最多保存 500 个接口资产',
    )
    expect((await liveApisOf(db)).count).toBe(496)
  })

  test('每条内置接口都写了一条 CREATE 历史（审计与保存路径同形）', async () => {
    const { db, assets } = await harness()
    await assets.ensureDefaultApis(contextOf(VIEWER))

    const rows = await query<{ action: unknown; kind: unknown; revision: unknown; operator_id: unknown }>(
      db,
      `SELECT action, kind, revision, operator_id FROM iot_scada_asset_change ORDER BY code`,
    )
    expect(rows.rows).toHaveLength(9)
    for (const row of rows.rows) {
      expect(String(row.action)).toBe('CREATE')
      expect(String(row.kind)).toBe('API')
      // 新建的修订固定 1（Kotlin `recordChange(..., "CREATE", 1, json)`）。
      expect(Number(row.revision)).toBe(1)
      // `operator_id` 取自当前登录用户（这里 userId=7）。
      expect(Number(row.operator_id)).toBe(7)
    }
  })

  test('没有租户 → 403，且一条都没写', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.ensureDefaultApis(contextOf(VIEWER, null)),
      'authorization',
      '资产需要明确的租户上下文',
    )
    expect((await liveApisOf(db)).count).toBe(0)
  })

  test('只影响本租户：别的租户的同 code 行不会挡住初始化', async () => {
    const { db, assets } = await harness()
    await seed(db, api('scada_page_read', '681511170000000071', { method: 'GET', url: '/theirs' }), OTHER_TENANT)

    await assets.ensureDefaultApis(contextOf(VIEWER))
    // 本租户九条齐（占用集按 tenant_id 过滤）。
    expect((await liveApisOf(db)).count).toBe(9)
    // 别的租户那一行原样留着（同 code 允许跨租户并存：接口没有全局唯一索引）。
    expect((await liveApisOf(db, OTHER_TENANT)).count).toBe(1)
  })
})
