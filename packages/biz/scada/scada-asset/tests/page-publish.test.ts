import { afterEach, describe, expect, test } from 'bun:test'
import { postgresDriver } from '@zjarlin/grm-db/postgres'
import type { Db } from '@zjarlin/grm-db/backend'
import {
  httpContext,
  isPlatformError,
  principal,
  type HttpContext,
} from '@zjarlin/platform-http/shared'
import {
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaPageRepository,
  ScadaPageService,
} from '../backend/index.ts'
import type { ScadaPagePublish, ScadaPageRelease, ScadaPageRollback } from '../shared/index.ts'
import {
  insertAsset,
  insertRelease,
  insertState,
  openScadaPostgres,
  openScadaSqlite,
  query,
  screenContent,
  screenWithBinding,
  symbolAsset,
  variableAsset,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 发布页**写侧**（`POST /pages` 与 `POST /pages/{code}/rollback`）的真 sql.js 库用例。
 *
 * 这一轮守的不是「能不能写一行」，而是**发布不可变**这一个不变量的七个面：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 快照范围（入口图纸 + 引用图元 + 引用位号） | 发布包带上整个资产库，首屏几十 MB；或者漏掉的图元画不出来 |
 * | 两条修订（`stateRevision` / `revision`） | 有人刚改了位号量程，发布出去的页面仍按旧量程画；或两个人同时发布互相覆盖 |
 * | 版本号由库定（`max + 1`） | 并发发布落在同一个版本号上，主键冲突变 500 |
 * | 名称与标识判据 | 一页没名字的页面进目录树；非法标识进库之后路由取不到 |
 * | 体积上限（16 MiB） | 一次发布把几十 MB 塞进前端首屏，且**写了一半**留在库里 |
 * | 引用校验（`validateDrawingReferences`） | 发布出去的页面引用了已归档的位号，运行态一屏 `--` |
 * | 回滚是「再发一版」 | 删掉历史，追溯链断裂，「回滚的回滚」无从下手 |
 *
 * 夹具全部直接写库（`tests/support/database.ts`），不经被测写路径 —— 用被测代码
 * 准备夹具会让「读写一起错」互相抵消。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = 2002
const OTHER_TENANT = 2001
const ENGINEER_PERMISSIONS = ['scada:engineering:access'] as const

function contextOf(
  permissions: readonly string[] = ENGINEER_PERMISSIONS,
  tenantId: number | null = TENANT,
): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

/**
 * 一条夹具连接 + 被测服务。
 *
 * `ScadaPageService` 现在要两个依赖（仓库 + 资产库服务），这里手工 `new` 与
 * `scada-di.test.ts` 走容器是两件事：那边守装配，这里守语义。手工 `new` 的好处
 * 是**能顺手拿到 `db`** 去直接读库验「写下去的是不是只有返回值」。
 */
async function harness(): Promise<{
  readonly db: Db
  readonly pages: ScadaPageService
  readonly assets: ScadaAssetService
}> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const { db } = handle
  return {
    db,
    pages: new ScadaPageService(
      new ScadaPageRepository(db),
      new ScadaAssetService(new ScadaAssetRepository(db)),
    ),
    assets: new ScadaAssetService(new ScadaAssetRepository(db)),
  }
}

/** 只比文案的平台错误；入参是**已经调用**的 Promise。 */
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

/** 一条发布请求（五字段全给，按需覆盖）。 */
function publishOf(overrides: Partial<ScadaPagePublish> = {}): ScadaPagePublish {
  return {
    code: 'line_a',
    name: 'A 线',
    screenCode: 'line_a',
    expectedStateRevision: '0',
    expectedRevision: '0',
    ...overrides,
  }
}

/** 一条回滚请求。 */
function rollbackOf(overrides: Partial<ScadaPageRollback> = {}): ScadaPageRollback {
  return { revision: '1', expectedRevision: '1', ...overrides }
}

/**
 * 一页可发布的最小资产集：一张入口图纸（引用一个图元 + 一个位号）+ 那个图元 + 那个位号。
 *
 * **id 一律十位可读值**（`9000002001` 这种）：19 位雪花号在 sql.js 里离开 SQL
 * 之前就被舍成同一个 double，夹具里两个不同 id 会变成同一个，于是「按 id 挑位号」
 * 这条判据永远测不准（`tests/support/database.ts` 文件头有实测账）。
 */
async function seedPublishable(db: Db): Promise<void> {
  const variableId = '9000002001'
  const symbolId = '9000002002'
  const screenId = '9000002003'
  await insertAsset(db, {
    id: variableId, tenantId: TENANT, code: 'level', name: '液位',
    kind: 'VARIABLE', content: { unit: 'm' },
  })
  await insertAsset(db, {
    id: symbolId, tenantId: 0, code: 'custom_pump', name: '泵',
    kind: 'SYMBOL', content: { category: '工艺', parts: [], ports: [], signals: [] },
  })
  await insertAsset(db, {
    id: screenId, tenantId: TENANT, code: 'line_a', name: 'A 线',
    kind: 'SCREEN', content: screenWithBinding('line_a', ['custom_pump'], [variableId]),
  })
}

/** 直接写一行租户状态（`iot_scada_state`），用来摆「聚合修订已经推进过」。 */
async function seedState(db: Db, revision: number): Promise<void> {
  await insertState(db, { tenantId: TENANT, revision })
}

/** 库里该租户该页面的全部发布行（按 revision 升序，`payload` 是原文）。 */
async function releasesOf(
  db: Db,
  code = 'line_a',
  tenantId = TENANT,
): Promise<readonly { revision: string; name: string; payload: string; operatorId: unknown }[]> {
  const result = await query<{
    revision: unknown
    name: unknown
    payload: unknown
    operator_id: unknown
  }>(
    db,
    `SELECT revision, name, payload, operator_id FROM iot_scada_page_release
     WHERE tenant_id = ? AND code = ? ORDER BY revision`,
    [tenantId, code],
  )
  return result.rows.map((row) => ({
    revision: String(row.revision),
    name: String(row.name),
    payload: String(row.payload),
    operatorId: row.operator_id,
  }))
}

describe('publish：快照范围只含入口图纸 + 引用的图元 / 位号', () => {
  test('发布成功：revision=1、stateRevision 取聚合修订、assets 只含三类', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await seedState(db, 4)
    // 一个**没被引用**的位号与图元：它们不该进发布包。
    await insertAsset(db, {
      id: '9000002004', tenantId: TENANT, code: 'unused', name: '未引用',
      kind: 'VARIABLE', content: { unit: 'm' },
    })
    await insertAsset(db, {
      id: '9000002005', tenantId: 0, code: 'custom_unused', name: '未引用图元',
      kind: 'SYMBOL', content: { category: '工艺', parts: [], ports: [], signals: [] },
    })

    const release = await pages.publish(contextOf(), publishOf({ expectedStateRevision: '4' }))

    expect(release.code).toBe('line_a')
    expect(release.name).toBe('A 线')
    expect(release.revision).toBe('1')
    expect(release.screenCode).toBe('line_a')
    // 两条修订是**独立**线索：发布号是 1，资产库修订是 4。
    expect(release.stateRevision).toBe('4')
    // 三个一类：入口图纸在前，其余按资产序（图元在非图元之后，所以是 位号 → 图元）。
    expect(release.assets.map((asset) => `${asset.kind}:${asset.code}`))
      .toEqual(['SCREEN:line_a', 'VARIABLE:level', 'SYMBOL:custom_pump'])
    expect(release.publishedAt).toBeGreaterThan(0)
  })

  test('落库的就这一行：名称为 trim 后的值、operator_id 是当前用户、payload 可解析', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)

    await pages.publish(contextOf(), publishOf({ name: '  A 线  ' }))

    const rows = await releasesOf(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.revision).toBe('1')
    // 名称落库是 trim 后的值（Kotlin `input.name.trim()`），而长度校验用的是原值。
    expect(rows[0]?.name).toBe('A 线')
    expect(rows[0]?.operatorId).toBe(7)
    const payload = JSON.parse(rows[0]!.payload) as ScadaPageRelease
    expect(payload.revision).toBe('1')
    expect(payload.stateRevision).toBe('0')
    expect(payload.assets).toHaveLength(3)
  })

  test('再发一版：revision=2、stateRevision 跟着资产库走', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf())

    await seedState(db, 3)
    const second = await pages.publish(contextOf(), publishOf({ expectedStateRevision: '3', expectedRevision: '1' }))
    expect(second.revision).toBe('2')
    expect(second.stateRevision).toBe('3')
    expect((await releasesOf(db)).map((row) => row.revision)).toEqual(['1', '2'])
  })

  test('第一次发布时库里还没有状态行：stateRevision 是 "0"，不顺手建行', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    const release = await pages.publish(contextOf(), publishOf())
    expect(release.stateRevision).toBe('0')
    // Kotlin `publish()` 不建状态行（只有 `lockedState()` 才建）。建了会让「第一次
    // 初始化」这件事凭空发生一次，运行态据此以为租户已经配过采集。
    const state = await query(db, 'SELECT tenant_id FROM iot_scada_state WHERE tenant_id = ?', [TENANT])
    expect(state.rows).toHaveLength(0)
  })

  test('入口图纸不存在 → 404「图纸不存在或不属于当前租户」', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ screenCode: 'nope' })),
      'notFound',
      '图纸不存在或不属于当前租户',
    )
  })

  test('别的租户的画面不算「本租户」：同一 code 在 2001 上有也拦', async () => {
    const { db, pages } = await harness()
    await insertAsset(db, {
      id: '9000002010', tenantId: OTHER_TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenContent('line_a'),
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'notFound',
      '图纸不存在或不属于当前租户',
    )
  })

  test('画面没有 `scadaDrawing` → 404「图纸没有可运行的二维内容」', async () => {
    const { db, pages } = await harness()
    await insertAsset(db, {
      id: '9000002011', tenantId: TENANT, code: 'line_a', name: '空画面',
      kind: 'SCREEN', content: { id: 'line_a', name: '空画面' },
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'notFound',
      '图纸没有可运行的二维内容',
    )
  })

  test('画面引用了已删的位号 → 引用校验那一句，库一行都没写', async () => {
    const { db, pages } = await harness()
    await insertAsset(db, {
      id: '9000002012', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenWithBinding('line_a', [], ['9000002999']),
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'validation',
      '画面引用了不存在或不属于当前租户的变量',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('画面引用了不存在的项目图元 → 引用校验那一句，库一行都没写', async () => {
    const { db, pages } = await harness()
    await insertAsset(db, {
      id: '9000002013', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenWithBinding('line_a', ['custom_gone']),
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'validation',
      '画面引用了不存在或不属于当前租户的图库图元：custom_gone',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('形状里绑的位号也进发布包（`drawingVariables` 读 nodes + shapes）', async () => {
    const { db, pages } = await harness()
    await insertAsset(db, {
      id: '9000002020', tenantId: TENANT, code: 'level', name: '液位',
      kind: 'VARIABLE', content: { unit: 'm' },
    })
    await insertAsset(db, {
      id: '9000002021', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenWithBinding('line_a', [], [], ['9000002020']),
    })
    const release = await pages.publish(contextOf(), publishOf())
    expect(release.assets.map((asset) => asset.kind)).toEqual(['SCREEN', 'VARIABLE'])
  })

  test('快照超过 16 MiB → 400，库一行都没写（体积在写之前判）', async () => {
    const { db, pages } = await harness()
    // 撑体积靠一个**被引用**的图元：判据要落在「即将写下去的那份 payload」上。
    await insertAsset(db, {
      id: '9000002030', tenantId: 0, code: 'custom_bulk', name: 'bulk',
      kind: 'SYMBOL',
      content: { category: '图元', parts: [], ports: [], signals: [], pad: 'x'.repeat(17 * 1024 * 1024) },
    })
    await insertAsset(db, {
      id: '9000002031', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenWithBinding('line_a', ['custom_bulk']),
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'validation',
      '页面及其依赖超过 16 MiB，请拆分页面或图元',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })
})

describe('publish：两条修订各自挡一种情况', () => {
  test('`expectedStateRevision` 过期 → 409「内容或发布版本已变化，请刷新后重试」', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await seedState(db, 5)
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ expectedStateRevision: '4' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('`expectedRevision` 过期 → 同一句 409', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await insertRelease(db, {
      tenantId: TENANT, code: 'line_a', revision: 1, name: 'A 线',
      screenCode: 'line_a', publishedAt: 1, assets: [],
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ expectedRevision: '0' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
    expect((await releasesOf(db)).map((row) => row.revision)).toEqual(['1'])
  })

  test('两条修订不互相顶替：资产变了但本页没变，仍然要求 stateRevision 对', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf())
    // 现在发布号是 1、资产库修订是 0。只改资产库（模拟别人保存了一张别的画面）。
    await seedState(db, 1)
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ expectedStateRevision: '0', expectedRevision: '1' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
    // 反过来：资产库没变、本页有人发过新版，也要拦。
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ expectedStateRevision: '1', expectedRevision: '0' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
  })

  test('另一个页面发布过**不影响**这一页（`expectedRevision` 按 (tenant, code) 算）', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await insertAsset(db, {
      id: '9000002040', tenantId: TENANT, code: 'line_b', name: 'B 线',
      kind: 'SCREEN', content: screenContent('line_b'),
    })
    await pages.publish(contextOf(), publishOf({ code: 'line_b', screenCode: 'line_b' }))
    // B 页发了第 1 版；A 页的 `expectedRevision` 仍然是 0。
    const a = await pages.publish(contextOf(), publishOf())
    expect(a.revision).toBe('1')
  })
})

describe('publish：标识、名称与权限', () => {
  test('名称空白 → 400「页面名称应为 1 到 100 个字符」', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    for (const name of ['', '   ', '\t\n']) {
      await expectPlatformError(
        pages.publish(contextOf(), publishOf({ name })),
        'validation',
        '页面名称应为 1 到 100 个字符',
      )
    }
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('名称超过 100 → 同一句（判的是**原值**长度，trim 之后 100 也拦）', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ name: 'a'.repeat(101) })),
      'validation',
      '页面名称应为 1 到 100 个字符',
    )
    // `" " + 'a'.repeat(100)` 原值 101 位、trim 之后 100 位 —— Kotlin 判的是原值。
    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ name: ` ${'a'.repeat(100)}` })),
      'validation',
      '页面名称应为 1 到 100 个字符',
    )
    // 恰好 100 位通过。
    expect((await pages.publish(contextOf(), publishOf({ name: 'a'.repeat(100) }))).name).toHaveLength(100)
  })

  test('标识形状非法 → 400「页面标识以小写字母开头…」', async () => {
    const { pages } = await harness()
    for (const code of ['Line_a', '1abc', 'a'.repeat(65), 'a b', 'a.b']) {
      await expectPlatformError(
        pages.publish(contextOf(), publishOf({ code })),
        'validation',
        '页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位',
      )
    }
  })

  test('没有工程权限 → 403「需要工程权限」，一行都不写', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await expectPlatformError(
      pages.publish(contextOf(['scada:page:line_a:view']), publishOf()),
      'authorization',
      '需要工程权限',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('`*:*` 通配码等价于工程码', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    expect((await pages.publish(contextOf(['*:*']), publishOf())).revision).toBe('1')
  })

  test('没有租户上下文 → 403「资产需要明确的租户上下文」（写侧文案 ≠ 读侧）', async () => {
    const { pages } = await harness()
    await expectPlatformError(
      pages.publish(contextOf(ENGINEER_PERMISSIONS, null), publishOf()),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('权限先于标识形状：没有工程码时非法标识也是 403（Kotlin 同序）', async () => {
    const { pages } = await harness()
    await expectPlatformError(
      pages.publish(contextOf([]), publishOf({ code: 'BadCode' })),
      'authorization',
      '需要工程权限',
    )
  })
})

describe('rollback：再发一版，不是删版本', () => {
  test('回滚到第 1 版：新版本号是 max + 1，内容取第 1 版', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf({ name: '第一版' }))
    await pages.publish(contextOf(), publishOf({ name: '第二版', expectedRevision: '1' }))

    const rolled = await pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '2' }))
    expect(rolled.revision).toBe('3')
    expect(rolled.name).toBe('第一版')
    // 落库三行，第 1 版与第 2 版的原样保留。
    const rows = await releasesOf(db)
    expect(rows.map((row) => row.revision)).toEqual(['1', '2', '3'])
    expect(rows.map((row) => row.name)).toEqual(['第一版', '第二版', '第一版'])
  })

  test('被回滚那一版的 payload 逐字节不变', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf({ name: '第一版' }))
    const before = (await releasesOf(db))[0]!.payload
    await pages.publish(contextOf(), publishOf({ name: '第二版', expectedRevision: '1' }))
    await pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '2' }))
    const rows = await releasesOf(db)
    // 第 1 行还是原来那一份字节 —— 回滚**不改写**历史，只追加新行。
    expect(rows[0]?.payload).toBe(before)
    // 新行与被回滚的那一版内容相同，只有 `revision` / `publishedAt` 不同。
    const replayed = JSON.parse(rows[2]!.payload) as ScadaPageRelease
    const source = JSON.parse(rows[0]!.payload) as ScadaPageRelease
    expect(replayed.assets).toEqual(source.assets)
    expect(replayed.stateRevision).toBe(source.stateRevision)
    expect(replayed.revision).toBe('3')
  })

  test('回滚也会补齐缺失的图元定义（旧快照只带项目图元）', async () => {
    const { db, pages } = await harness()
    // 一个「历史快照」：画面引用了 `custom_pump`，但快照里**没有**它的定义
    // （早期版本把内置图元写在前端代码里）。
    await insertAsset(db, {
      id: '9000002050', tenantId: 0, code: 'custom_pump', name: '泵',
      kind: 'SYMBOL', content: { category: '工艺', parts: [], ports: [], signals: [] },
    })
    await insertRelease(db, {
      tenantId: TENANT, code: 'line_a', revision: 1, name: '旧版',
      screenCode: 'line_a', publishedAt: 1,
      assets: [{
        id: '9000002051', code: 'line_a', name: 'A 线', kind: 'SCREEN', revision: '1',
        content: screenWithBinding('line_a', ['custom_pump']),
      }],
    })
    const rolled = await pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '1' }))
    expect(rolled.revision).toBe('2')
    expect(rolled.assets.map((asset) => asset.kind)).toEqual(['SCREEN', 'SYMBOL'])
    expect(rolled.assets[1]?.code).toBe('custom_pump')
  })

  test('`revision` 非正整数 → 400「发布版本无效」', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    for (const revision of ['0', '-1', 'abc', '1.5', ' 1', '']) {
      await expectPlatformError(
        pages.rollback(contextOf(), 'line_a', rollbackOf({ revision })),
        'validation',
        '发布版本无效',
      )
    }
    expect(await releasesOf(db)).toHaveLength(0)
  })

  test('回滚到不存在的版本 → 404「页面尚未发布或版本不存在」，不写新行', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf())
    await expectPlatformError(
      pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '7', expectedRevision: '1' })),
      'notFound',
      '页面尚未发布或版本不存在',
    )
    expect((await releasesOf(db)).map((row) => row.revision)).toEqual(['1'])
  })

  test('`expectedRevision` 过期 → 409（别人抢在我前面发布了）', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    await pages.publish(contextOf(), publishOf())
    await expectPlatformError(
      pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '0' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
  })

  test('标识形状非法 → 400；没有工程权限 → 403', async () => {
    const { pages } = await harness()
    await expectPlatformError(
      pages.rollback(contextOf(), 'BadCode', rollbackOf()),
      'validation',
      '页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位',
    )
    await expectPlatformError(
      pages.rollback(contextOf([]), 'line_a', rollbackOf()),
      'authorization',
      '需要工程权限',
    )
  })

  test('回滚别的租户的同名页面 → 404（按 (tenant, code) 取）', async () => {
    const { db, pages } = await harness()
    // 本租户**没有**任何发布行（`expectedRevision` 必须是 `0`），而 2001 有第 1 版。
    // 顺序也值得钉一下：`nextRevision` 先跑（它过了），`releaseOf` 再跑（查不到）——
    // 这正是 Kotlin 的次序，反过来会先撞一个 409「请刷新后重试」，指向错的方向。
    await insertRelease(db, {
      tenantId: OTHER_TENANT, code: 'line_a', revision: 1, name: '别人的',
      screenCode: 'line_a', publishedAt: 1, assets: [],
    })
    await expectPlatformError(
      pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '0' })),
      'notFound',
      '页面尚未发布或版本不存在',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })
})

describe('发布之后读侧能读回同一份快照', () => {
  test('publish → read 回的内容与返回值逐字段相同', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    const published = await pages.publish(contextOf(), publishOf({ name: 'A 线' }))
    const read = await pages.read(contextOf(), 'line_a')
    expect(read.assets).toEqual(published.assets)
    expect(read.revision).toBe(published.revision)
    expect(read.stateRevision).toBe(published.stateRevision)
    expect(read.name).toBe(published.name)
  })

  test('history 按版本降序回摘要（不含 payload）', async () => {
    const { db, pages } = await harness()
    await seedPublishable(db)
    const service = pages
    await service.publish(contextOf(), publishOf({ name: 'v1' }))
    await service.publish(contextOf(), publishOf({ name: 'v2', expectedRevision: '1' }))
    const history = await service.history(contextOf(), 'line_a')
    expect(history.map((entry) => entry.revision)).toEqual(['2', '1'])
    expect(history.map((entry) => entry.name)).toEqual(['v2', 'v1'])
    expect(Object.keys(history[0]!).sort()).toEqual(
      ['code', 'name', 'publishedAt', 'revision', 'screenCode'],
    )
  })
})

/**
 * PostgreSQL 真库的那一组（`TS_PG_URL` 没设就跳过）。
 *
 * 三句在 sql.js 上验不到，而它们都是发布写侧的核心：
 *
 * 1. `INSERT … payload=$8::jsonb` —— 方言分叉那一支只在 PG 上走。写错的表现是
 *    `22P02 invalid input syntax for type json` 或 `42804 column "payload" is of
 *    type jsonb but expression is of type text`，而 sql.js 的裸 `?` 永远是绿的。
 * 2. `pg_advisory_xact_lock(hashtextextended($1,0))` —— 发布与图纸保存共用的那把锁
 *    在 SQLite 上**直接 return**（`PageSession.lockAggregate`），一次都不会被执行。
 *    语法错、函数签名错、或者把它放在事务外，三种缺陷在 sql.js 上都是全绿。
 * 3. `revision` 的 `BIGINT` 往返：`selectsIn()` 的投影 `cast(… as text)` 之后
 *    `max + 1` 仍然精确（PG 的 `bigint` 若被 `pg` 交成字符串、而这里又按字符串比，
 *    两边必须对得上）。
 */
const pgUrl = process.env.TS_PG_URL
const pgSuite = pgUrl === undefined ? describe.skip : describe

pgSuite('publish / rollback：PostgreSQL 真库（`$8::jsonb` 与聚合锁）', () => {
  test('发布三版 + 回滚：`::jsonb` 那一支成立，版本号精确递增', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const pages = new ScadaPageService(
      new ScadaPageRepository(db),
      new ScadaAssetService(new ScadaAssetRepository(db)),
    )
    await seedPublishable(db)

    // 总计三次写，每次都过一遍 `lockAggregate`（PG 上真发 advisory lock）与
    // `payload=$8::jsonb`。
    const first = await pages.publish(contextOf(), publishOf({ name: 'v1' }))
    expect(first.revision).toBe('1')
    const second = await pages.publish(contextOf(), publishOf({ name: 'v2', expectedRevision: '1' }))
    expect(second.revision).toBe('2')
    const rolled = await pages.rollback(contextOf(), 'line_a', rollbackOf({ revision: '1', expectedRevision: '2' }))
    expect(rolled.revision).toBe('3')
    expect(rolled.name).toBe('v1')

    // 落库三行，`payload` 是 jsonb（`pg` 已经解成 JS 值，不是字符串）。
    const rows = await query<{ revision: unknown; payload: unknown }>(
      db,
      `SELECT revision, payload FROM iot_scada_page_release
       WHERE tenant_id = ? AND code = ? ORDER BY revision`,
      [TENANT, 'line_a'],
    )
    expect(rows.rows.map((row) => String(row.revision))).toEqual(['1', '2', '3'])
    const last = rows.rows[2]?.payload as ScadaPageRelease
    expect(last.revision).toBe('3')
    expect(last.assets.map((asset) => asset.kind)).toEqual(['SCREEN', 'VARIABLE', 'SYMBOL'])

    // 读侧回同一个快照（`releaseOf()` 在 PG 上拿到的是已解析的对象，不是字符串）。
    const read = await pages.read(contextOf(), 'line_a')
    expect(read.revision).toBe('3')
    expect(read.name).toBe('v1')
  })

  test('16 MiB 判据与乐观锁在 PG 上同样成立（超限时一行都不写）', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const pages = new ScadaPageService(
      new ScadaPageRepository(db),
      new ScadaAssetService(new ScadaAssetRepository(db)),
    )
    await insertAsset(db, {
      id: '9000004001', tenantId: 0, code: 'custom_bulk', name: 'bulk',
      kind: 'SYMBOL',
      content: { category: '图元', parts: [], ports: [], signals: [], pad: 'x'.repeat(17 * 1024 * 1024) },
    })
    await insertAsset(db, {
      id: '9000004002', tenantId: TENANT, code: 'line_a', name: 'A 线',
      kind: 'SCREEN', content: screenWithBinding('line_a', ['custom_bulk']),
    })
    await expectPlatformError(
      pages.publish(contextOf(), publishOf()),
      'validation',
      '页面及其依赖超过 16 MiB，请拆分页面或图元',
    )
    expect(await releasesOf(db)).toHaveLength(0)

    await expectPlatformError(
      pages.publish(contextOf(), publishOf({ expectedStateRevision: '3' })),
      'conflict',
      '内容或发布版本已变化，请刷新后重试',
    )
    expect(await releasesOf(db)).toHaveLength(0)
  })
})
