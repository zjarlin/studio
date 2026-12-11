import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaPageRepository,
  ScadaPageService,
  drawingSymbols,
} from '../backend/index.ts'
import { GLOBAL_TENANT_ID } from '../shared/index.ts'
import {
  insertAsset,
  insertRelease,
  openScadaSqlite,
  query,
  screenAsset,
  screenContent,
  symbolAsset,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 发布页读侧的**真 sql.js 库**测试。
 *
 * 不用「记录 SQL 的假库」：这一层的可观测行为全在判据上 —— 全局回退的**范围**、
 * 「租户版本优先于全局版本」的排序、`UNAVAILABLE` 的三合一、图元补齐的**触发条件**、
 * `symbolSnapshot` 不被顶掉。记录式假库只会把 SQL 抄一遍再断言它等于自己。
 *
 * 数据全部由 `support/database.ts` 直接写库，不经被测接口：用被测代码准备
 * 夹具，会让「读写一起错」互相抵消。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
/** 权限里带工程码：能看所有发布页、能看发布历史。 */
const ENGINEER = httpContext(principal({ userId: 1, tenantId: TENANT, permissions: ['scada:engineering:access'] }))

/**
 * 一条夹具连接 + 被测服务。
 *
 * 返回 `db`（而不是只回服务）是因为三条用例要**直接读库**验「改的是不是只有返回值」
 * —— 那是「补齐不改已存 payload」这一组断言的唯一判据。
 *
 * `dispose()` 而不是 `close()`：夹具现在是一个 Cordis fiber（`Context` + `Db`
 * 插件），收回要 `fiber.dispose()` 才能把连接池一起关掉；`close()` 是
 * `platform-db` 那套 TypeORM 连接的形状，已经不在这里了。
 */
async function harness(): Promise<{ readonly db: Db; readonly pages: ScadaPageService }> {
  const openedHandle = await openScadaSqlite()
  opened.push(openedHandle)
  return {
    db: openedHandle.db,
    pages: new ScadaPageService(
      new ScadaPageRepository(openedHandle.db),
      new ScadaAssetService(new ScadaAssetRepository(openedHandle.db)),
    ),
  }
}

/** 只比文案的校验/权限类错误；入参是**已经调用**的 Promise。 */
async function expectPlatformError(pending: Promise<unknown>, kind: string, message?: string): Promise<void> {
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

describe('read：租户版本与全局回退', () => {
  test('全局页（home_overview）在租户没发布时回退 tenant 0', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: GLOBAL_TENANT_ID,
      code: 'home_overview',
      revision: 1,
      name: '首页',
      screenCode: 'home_overview',
      publishedAt: 1_763_172_000_000,
      assets: [screenAsset('home_overview', '681510160000000001')],
    })
    const release = await pages.read(ENGINEER, 'home_overview')
    expect(release.code).toBe('home_overview')
    expect(release.revision).toBe('1')
    expect(release.assets).toHaveLength(1)
  })

  /**
   * 回归：随应用交付的页面**不按源码白名单**判定。
   *
   * 这里曾经有一份 `GLOBAL_PAGE_CODES = ['home_overview', 'profile']` 写在
   * `shared/index.ts` 里，只有那两页能回退 `tenant_id = 0`。后果是任何**新增**的
   * 随应用交付页面（本轮七张画布页就是这样）即使迁移已经插好了全局行，`read()`
   * 也会走「只查本租户」那一条 → 404「页面尚未发布或版本不存在」。
   *
   * 之所以必须是一条**新标识**的用例：拿 `home_overview` 测不出来 —— 它在白名单里，
   * 旧代码也能过。判据是「库里有没有 tenant 0 的那一行」，不是「这个标识眼熟不眼熟」。
   */
  test('任意标识都能回退 tenant 0（白名单已删除）：库里没有全局行才 404', async () => {
    const { db, pages } = await harness()
    // `post-page` 是真实的第三张随应用交付页面，旧白名单里没有它。
    await insertRelease(db, {
      tenantId: GLOBAL_TENANT_ID,
      code: 'post-page',
      revision: 1,
      name: '岗位管理',
      screenCode: 'post-page',
      publishedAt: 1_764_000_000_000,
      assets: [screenAsset('post-page', '681510170000000004')],
    })
    const release = await pages.read(ENGINEER, 'post-page')
    expect(release.code).toBe('post-page')
    expect(release.name).toBe('岗位管理')
    // 直接回库确认「本租户那一份确实不存在」：这样上面那次读只可能来自全局行，
    // 而不是「租户恰好也有一份」。不查库的话，一个「只查本租户」的实现漏建了
    // 本租户的行也会让这条用例变绿。
    const ownRows = await query<{ count: number }>(
      db,
      `SELECT count(*) AS count FROM iot_scada_page_release WHERE tenant_id = ? AND code = ?`,
      [TENANT, 'post-page'],
    )
    expect(Number(ownRows.rows[0]?.count)).toBe(0)
  })

  test('租户没发布、库里也没有全局行 → 仍是 404（回退不是「什么都能读」）', async () => {
    const { pages } = await harness()
    await expectPlatformError(
      pages.read(ENGINEER, 'post-page'),
      'notFound',
      '页面尚未发布或版本不存在',
    )
  })

  test('租户发布过同 code 时租户版本赢，哪怕全局版本的修订号更大', async () => {
    const { db, pages } = await harness()
    // 全局第 9 版：如果按「谁新用谁」，它会顶掉租户的第 1 版。
    await insertRelease(db, {
      tenantId: GLOBAL_TENANT_ID,
      code: 'home_overview',
      revision: 9,
      name: '全局首页',
      screenCode: 'home_overview',
      publishedAt: 1,
      assets: [screenAsset('home_overview', '681510160000000001')],
    })
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'home_overview',
      revision: 1,
      name: '租户首页',
      screenCode: 'home_overview',
      publishedAt: 2,
      assets: [screenAsset('home_overview', '681510160000000002')],
    })
    const release = await pages.read(ENGINEER, 'home_overview')
    expect(release.name).toBe('租户首页')
    expect(release.revision).toBe('1')
  })

  test('非全局页不回退：别的租户发布了也看不到', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: OTHER_TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    await expectPlatformError(pages.read(ENGINEER, 'line_a'), 'notFound', '页面尚未发布或版本不存在')
  })

  test('同一租户取修订号最大的那一版', async () => {
    const { db, pages } = await harness()
    for (const revision of [1, 3, 2]) {
      await insertRelease(db, {
        tenantId: TENANT,
        code: 'line_a',
        revision,
        name: `A 线 v${revision}`,
        screenCode: 'line_a',
        publishedAt: revision,
        assets: [screenAsset('line_a', '681510160000000003')],
      })
    }
    const release = await pages.read(ENGINEER, 'line_a')
    expect(release.revision).toBe('3')
    expect(release.name).toBe('A 线 v3')
  })

  test('19 位修订号不丢精度：读回来的 revision 与写进去的十进制逐字相同', async () => {
    const { db, pages } = await harness()
    const revision = 9_007_199_254_740_993 // 2^53 + 1：number 在这里已经不可逆
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    const release = await pages.read(ENGINEER, 'line_a')
    // 这里是 `read()` 的返回值，它来自 payload 的原文（`revision` 是字符串）；
    // 下一组用例检查的是**列**上的 CAST 路径。
    expect(release.revision).toBe(String(revision))
  })

  test('19 位租户不丢精度：当前版本候选的 tenantId 是写进去的十进制文本', async () => {
    const { db, pages } = await harness()
    const largeTenant = '9223372036854775807'
    const context = httpContext(principal({
      userId: 1,
      tenantId: largeTenant,
      permissions: ['scada:engineering:access'],
    }))
    await insertRelease(db, {
      tenantId: largeTenant,
      code: 'line_a',
      revision: 1,
      name: '大租户线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    const release = await pages.read(context, 'line_a')
    expect(release.name).toBe('大租户线')
    // 直接走 `currentReleases()` 的列投影：这里过去经 `numberOf()` 会变成
    // `9223372036854776000`，随后按错误租户回查快照。
    const candidates = await new ScadaPageRepository(db).currentReleases(largeTenant)
    expect(candidates.map((page) => page.tenantId)).toEqual([largeTenant])
    expect(candidates[0]?.summary.name).toBe('大租户线')
  })
})

describe('read：标识形状、租户与权限三道闸', () => {
  test('标识形状先于租户：非法标识 + 无租户头是 400 而不是 403', async () => {
    const { pages } = await harness()
    const anonymous = httpContext(principal({ userId: 1, tenantId: null, permissions: ['*:*'] }))
    await expectPlatformError(
      pages.read(anonymous, 'BadCode'),
      'validation',
      '页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位',
    )
  })

  test('没有租户上下文是 403（不是 400、不是空结果）', async () => {
    const { pages } = await harness()
    const noTenant = httpContext(principal({ userId: 1, tenantId: null, permissions: ['*:*'] }))
    await expectPlatformError(pages.read(noTenant, 'line_a'), 'authorization', '页面需要租户上下文')
  })

  test('三种读权限码任一即可：`*:*`、工程码、`scada:page:<code>:view`', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    const contexts: readonly HttpContext[] = [
      httpContext(principal({ userId: 1, tenantId: TENANT, permissions: ['*:*'] })),
      httpContext(principal({ userId: 1, tenantId: TENANT, permissions: ['scada:engineering:access'] })),
      httpContext(principal({ userId: 1, tenantId: TENANT, permissions: ['scada:page:line_a:view'] })),
    ]
    for (const context of contexts) {
      expect((await pages.read(context, 'line_a')).code).toBe('line_a')
    }
  })

  test('只有别的页面的读权限时是 403 没有此页面的访问权限', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    // `scada:page:line_a:view` **不是**前缀匹配：给 `line_a_2` 的权限不覆盖 `line_a`。
    const context = httpContext(
      principal({ userId: 1, tenantId: TENANT, permissions: ['scada:page:line_a_2:view'] }),
    )
    await expectPlatformError(pages.read(context, 'line_a'), 'authorization', '没有此页面的访问权限')
  })

  test('没有登录主体是 403（不是 UNAVAILABLE、不是空结果）', async () => {
    const { pages } = await harness()
    // 适配器在 HTTP 路径上会先拦成 401，但功能包的 `handle` 也被用例直接调用，
    // 所以这一支必须自己站得住。租户上下文照常给（它来自请求头），主体缺失：
    // Kotlin 这里是 `principal?.permissions ?: throw AuthorizationException()`，
    // 也就是 403 默认文案 —— 不是 `UNAVAILABLE`（那会把「会话坏了」说成「页面不存在」）。
    await expectPlatformError(
      pages.read({ visitTenantId: TENANT }, 'line_a'),
      'authorization',
      '没有该操作权限',
    )
  })
})

describe('history：只给工程码、只回摘要、最多 100 条', () => {
  test('工程码能看，普通读权限是 403 需要工程权限', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1,
      assets: [screenAsset('line_a', '681510160000000003')],
    })
    const onlyView = httpContext(principal({ userId: 1, tenantId: TENANT, permissions: ['scada:page:line_a:view'] }))
    // 能看页面 ≠ 能看它的发布历史：历史里有判别信息（谁在什么时候发了什么）。
    await expectPlatformError(pages.history(onlyView, 'line_a'), 'authorization', '需要工程权限')
    expect(await pages.history(ENGINEER, 'line_a')).toHaveLength(1)
  })

  test('摘要里没有 assets（不下载历史 payload），按修订号降序', async () => {
    const { db, pages } = await harness()
    for (const revision of [1, 2, 3]) {
      await insertRelease(db, {
        tenantId: TENANT,
        code: 'line_a',
        revision,
        name: `A 线 v${revision}`,
        screenCode: 'line_a',
        publishedAt: revision,
        assets: [screenAsset('line_a', '681510160000000003')],
      })
    }
    const history = await pages.history(ENGINEER, 'line_a')
    expect(history.map((entry) => entry.revision)).toEqual(['3', '2', '1'])
    expect(history[0]).toEqual({
      code: 'line_a',
      name: 'A 线 v3',
      revision: '3',
      screenCode: 'line_a',
      publishedAt: 3,
    })
  })

  test('上限 100 条（Kotlin 的 `LIMIT 100`）', async () => {
    const { db, pages } = await harness()
    for (let revision = 1; revision <= 105; revision += 1) {
      await insertRelease(db, {
        tenantId: TENANT,
        code: 'line_a',
        revision,
        name: `A 线 v${revision}`,
        screenCode: 'line_a',
        publishedAt: revision,
        assets: [],
      })
    }
    const history = await pages.history(ENGINEER, 'line_a')
    expect(history).toHaveLength(100)
    expect(history[0]?.revision).toBe('105')
    expect(history[99]?.revision).toBe('6')
  })

  test('历史里的 publishedAt 是 number、revision 是字符串（与 Kotlin 的 Long/String 一一对应）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'line_a',
      publishedAt: 1_763_172_000_000,
      assets: [],
    })
    const entry = (await pages.history(ENGINEER, 'line_a'))[0]
    expect(typeof entry?.publishedAt).toBe('number')
    expect(typeof entry?.revision).toBe('string')
  })
})

describe('resolve：当前版本、三种状态、权限过滤', () => {
  test('按 screen_code 命中 → RESOLVED，且响应里没有 assets', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 2,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 2,
      assets: [screenAsset('published', '681510160000000003')],
    })
    const resolution = await pages.resolve(ENGINEER, 'published')
    expect(resolution).toEqual({
      status: 'RESOLVED',
      target: { code: 'line_a', name: 'A 线', revision: '2', screenCode: 'published' },
    })
    // 画布跳转只需要摘要：整份快照有几百 KB。
    expect(JSON.stringify(resolution)).not.toContain('assets')
  })

  test('按入口图纸的资产 id 也能命中（图纸 id 与 screen_code 不同时）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009')],
    })
    expect((await pages.resolve(ENGINEER, '681510160000000009')).status).toBe('RESOLVED')
  })

  test('非入口图纸的资产 id 不算命中（只比 id 会让图元误命）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [
        screenAsset('published', '681510160000000009'),
        // 另一张被引用的画面：它的 id 不是这个发布页的入口。
        { ...screenAsset('other_screen', '681510160000000010'), kind: 'SCREEN' },
      ],
    })
    expect((await pages.resolve(ENGINEER, '681510160000000010')).status).toBe('UNAVAILABLE')
  })

  test('两个页面都命中 → AMBIGUOUS', async () => {
    const { db, pages } = await harness()
    for (const code of ['line_a', 'line_b']) {
      await insertRelease(db, {
        tenantId: TENANT,
        code,
        revision: 1,
        name: code,
        screenCode: 'published',
        publishedAt: 1,
        assets: [screenAsset('published', `${code}_screen`)],
      })
    }
    expect((await pages.resolve(ENGINEER, 'published')).status).toBe('AMBIGUOUS')
  })

  test('不存在 / 无权限 / 没有匹配 都是 UNAVAILABLE（不泄漏存在性）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009')],
    })
    // 不存在
    expect(await pages.resolve(ENGINEER, 'nothing')).toEqual({ status: 'UNAVAILABLE' })
    // 无权限：只给了别的页面的读权限
    const other = httpContext(principal({ userId: 2, tenantId: TENANT, permissions: ['scada:page:line_z:view'] }))
    expect(await pages.resolve(other, 'published')).toEqual({ status: 'UNAVAILABLE' })
  })

  test('只取当前版本：被回滚掉的历史版不能成为跳转目标', async () => {
    const { db, pages } = await harness()
    // 第 2 版把入口图纸换成了 `attempt`，第 1 版的 `abandoned` 不该还能命中。
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线 v1',
      screenCode: 'abandoned',
      publishedAt: 1,
      assets: [screenAsset('abandoned', '681510160000000011')],
    })
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 2,
      name: 'A 线 v2',
      screenCode: 'attempt',
      publishedAt: 2,
      assets: [screenAsset('attempt', '681510160000000012')],
    })
    expect(await pages.resolve(ENGINEER, 'abandoned')).toEqual({ status: 'UNAVAILABLE' })
    expect(await pages.resolve(ENGINEER, 'attempt')).toMatchObject({ status: 'RESOLVED' })
  })

  test('全局页也进候选：租户没发布 home_overview 时按 tenant 0 的那一版命中', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: GLOBAL_TENANT_ID,
      code: 'home_overview',
      revision: 1,
      name: '首页',
      screenCode: 'home_overview',
      publishedAt: 1,
      assets: [screenAsset('home_overview', '681510160000000001')],
    })
    const resolution = await pages.resolve(ENGINEER, 'home_overview')
    expect(resolution.status).toBe('RESOLVED')
    expect(resolution.target?.code).toBe('home_overview')
  })

  test('租户覆盖全局页之后，解析的目标是租户那一版（修订号取租户的）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: GLOBAL_TENANT_ID,
      code: 'home_overview',
      revision: 7,
      name: '全局首页',
      screenCode: 'home_overview',
      publishedAt: 1,
      assets: [screenAsset('home_overview', '681510160000000001')],
    })
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'home_overview',
      revision: 1,
      name: '租户首页',
      screenCode: 'home_overview',
      publishedAt: 2,
      assets: [screenAsset('home_overview', '681510160000000002')],
    })
    const resolution = await pages.resolve(ENGINEER, 'home_overview')
    expect(resolution.target).toEqual({
      code: 'home_overview',
      name: '租户首页',
      revision: '1',
      screenCode: 'home_overview',
    })
  })

  test('图纸标识长度边界：空串与 161 字符是 400，1 与 160 合法', async () => {
    const { pages } = await harness()
    await expectPlatformError(pages.resolve(ENGINEER, ''), 'validation', '目标图纸标识应为 1 到 160 个字符')
    await expectPlatformError(
      pages.resolve(ENGINEER, 'a'.repeat(161)),
      'validation',
      '目标图纸标识应为 1 到 160 个字符',
    )
    // 合法长度只是「没有可打开的页面」，不是 400。
    expect(await pages.resolve(ENGINEER, 'a')).toEqual({ status: 'UNAVAILABLE' })
    expect(await pages.resolve(ENGINEER, 'a'.repeat(160))).toEqual({ status: 'UNAVAILABLE' })
  })
})

describe('enrich：按图纸引用补齐缺失的图元', () => {
  test('快照里缺的图元从库里补，且不改已存的 payload', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      // 快照里只有画面，没有它引用的图元（历史快照的实际形状）。
      assets: [screenAsset('published', '681510160000000009', ['valve_01'])],
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元', parts: [], ports: [], signals: [] },
    })
    const release = await pages.read(ENGINEER, 'line_a')
    expect(release.assets.map((asset) => `${asset.kind}:${asset.code}`)).toEqual([
      'SCREEN:published',
      'SYMBOL:valve_01',
    ])
    // 补齐只发生在**返回给调用方**的那一份上，库里的 payload 一个字节都没动：
    // 存的那一份 `assets` 仍然只含画面（图元的**引用**当然还在图纸节点上，
    // 这就是为什么断言看的是 `assets` 长度而不是「payload 里有没有这个词」）。
    const stored = await query<{ payload: string }>(
      db,
      `SELECT payload FROM iot_scada_page_release WHERE tenant_id = ? AND code = ?`,
      [TENANT, 'line_a'],
    )
    const storedAssets = (JSON.parse(stored.rows[0]?.payload ?? '{}') as { assets?: unknown[] }).assets ?? []
    expect(storedAssets).toHaveLength(1)
  })

  test('快照里已有的图元不重复补（按 code 判，不按 id 判）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [
        screenAsset('published', '681510160000000009', ['valve_01']),
        // 快照里的版本号是 1，库里的是 5：补齐不该把已发布的那一版顶掉。
        symbolAsset('valve_01', '681511170000000001', '1'),
      ],
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元' },
      revision: 5,
    })
    const release = await pages.read(ENGINEER, 'line_a')
    expect(release.assets).toHaveLength(2)
    expect(release.assets[1]?.revision).toBe('1')
  })

  test('`symbolSnapshot` 内联了定义的节点不补（发布时定版的语义）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', [], ['valve_01'])],
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元' },
    })
    expect((await pages.read(ENGINEER, 'line_a')).assets).toHaveLength(1)
  })

  test('库里没有那个图元时保持原样（不报错、不补空定义）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', ['ghost'])],
    })
    expect((await pages.read(ENGINEER, 'line_a')).assets).toHaveLength(1)
  })

  test('已删除（deleted=1）的图元不补', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', ['valve_01'])],
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元' },
      deleted: 1,
    })
    expect((await pages.read(ENGINEER, 'line_a')).assets).toHaveLength(1)
  })

  test('补齐进来的图元按 name,id 排序（Kotlin 的 `ORDER BY name,id`）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', ['zeta', 'alpha'])],
    })
    // id 的**字典序**与 name 的字典序相反：排序只对了一条也过不了这条断言。
    await insertAsset(db, {
      id: '681511170000000002',
      tenantId: GLOBAL_TENANT_ID,
      code: 'zeta',
      name: 'zeta',
      kind: 'SYMBOL',
      content: {},
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'alpha',
      name: 'alpha',
      kind: 'SYMBOL',
      content: {},
    })
    const release = await pages.read(ENGINEER, 'line_a')
    expect(release.assets.slice(1).map((asset) => asset.code)).toEqual(['alpha', 'zeta'])
  })

  test('图元是跨租户的全局目录：别的租户种进来的内置图元也补得到', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', ['valve_01'])],
    })
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: OTHER_TENANT,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元' },
    })
    expect((await pages.read(ENGINEER, 'line_a')).assets).toHaveLength(2)
  })

  test('补齐后超过 16 MiB 是 400 校验错（Kotlin `enrichRelease` 的同一条判据）', async () => {
    const { db, pages } = await harness()
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [screenAsset('published', '681510160000000009', ['bulk_01'])],
    })
    // 17 MiB 的图元：快照本身没超限（16 MiB），补进来之后才超。
    // 用 `content.pad` 撑体积而不是靠大量小图元 —— 后者会让「补了几个」也变化，
    // 一旦断言失败就分不清是体积判据错了还是补齐判据错了。
    await insertAsset(db, {
      id: '681511170000000002',
      tenantId: GLOBAL_TENANT_ID,
      code: 'bulk_01',
      name: 'bulk_01',
      kind: 'SYMBOL',
      content: { category: '图元', pad: 'x'.repeat(17 * 1024 * 1024) },
    })
    await expectPlatformError(
      pages.read(ENGINEER, 'line_a'),
      'validation',
      '页面及其依赖超过 16 MiB，请拆分页面或图元',
    )
  })

  test('快照原本就超限、但没有可补的图元时照样读得出来', async () => {
    const { db, pages } = await harness()
    // 判据只能放在「真的补了东西」的分支里：超限是**发布**侧拦的，
    // 读侧再拦一次会让一页历史上发布成功的内容从此打不开。
    await insertRelease(db, {
      tenantId: TENANT,
      code: 'line_a',
      revision: 1,
      name: 'A 线',
      screenCode: 'published',
      publishedAt: 1,
      assets: [
        {
          ...screenAsset('published', '681510160000000009', []),
          content: { category: '画面', pad: 'x'.repeat(17 * 1024 * 1024) },
        },
      ],
    })
    expect((await pages.read(ENGINEER, 'line_a')).assets).toHaveLength(1)
  })
})

describe('drawingSymbols：图纸里按 code 引用、且没有内联快照的图元', () => {
  test('只取 `symbol` 非空且 `symbolSnapshot` 为空的节点', () => {
    expect(
      drawingSymbols(screenContent('s', ['a', 'b'], ['c'])),
    ).toEqual(['a', 'b'])
  })

  test('没有 `scadaDrawing` / `nodes` 不是数组时回空（不许抛）', () => {
    expect(drawingSymbols({})).toEqual([])
    expect(drawingSymbols({ scadaDrawing: null })).toEqual([])
    expect(drawingSymbols({ scadaDrawing: { nodes: 'nope' } })).toEqual([])
  })

  test('空串与缺 key 的 `symbol` 跳过', () => {
    expect(
      drawingSymbols({ scadaDrawing: { nodes: [{ symbol: '' }, {}, null, 3] } }),
    ).toEqual([])
  })
})
