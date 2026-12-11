import { afterEach, describe, expect, test } from 'bun:test'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ScadaAssetRepository, ScadaAssetService } from '../backend/index.ts'
import type { ScadaDrawingSave } from '../shared/index.ts'
import {
  insertAsset,
  insertDevice,
  insertState,
  openScadaPostgres,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 画面整批保存（`PUT /drawings`）的**真 sql.js 库**用例。
 *
 * 这条端点是画布**唯一**的画面写入口（`scada-host` 的 `writeViews → saveDrawings`
 * 每次点保存都把「当前全部画面 + 布局」整份传上来），所以它守的不是「一张画面能不能存」，
 * 而是**整批替换**的十一件事：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 500 上限 | `/state` 一次吐出上万个画面内容，浏览器直接卡死 |
 * | 标识/名称/体积 | 一张没名字的画面进库，目录树里出现一行空白 |
 * | 标识重复 | 同一次提交里两张同名画面互相覆盖，用户以为丢了一张 |
 * | 快照版本 | 画面里内联一份手改过的「自定义图元」也能存进库，发布包与库不一致 |
 * | 引用校验 | 画面指向已删的位号，运行期只有 BAD 而没有报错 |
 * | 设备归属 | 画面直连别的租户的设备，读数永远是空的 |
 * | 被大屏引用 | 删掉画面后大屏上留一块永远加载不出来的区域 |
 * | 乐观锁 | 两个窗口同时保存，后保存的把前者的编辑静默覆盖 |
 * | 没变化短路 | 每点一次保存就多 500 条 UPDATE 历史、所有画布收到假冲突 |
 * | 落库/归档/布局 | 删掉的画面还在库里、布局写不回去、聚合修订不推进 |
 * | 租户隔离 | 别的租户的画面被这次提交顺手归档 |
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
const ENGINEER = ['scada:engineering:access']
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[] = ENGINEER, tenantId: string = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

async function harness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  return { db: handle.db, assets: new ScadaAssetService(new ScadaAssetRepository(handle.db)) }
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

/**
 * 一张画面的**内容**（提交时 `views` 的元素就是它）。
 *
 * 三个键与前端 `asset-client.ts` 的 `blankContent()` 同形：画面内容自带
 * `id` / `name`（服务层就是从这里取这两个字段），图纸在 `scadaDrawing` 里。
 */
function screenOf(
  code: string,
  overrides: Record<string, unknown> = {},
  drawing: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: code,
    name: code,
    scadaDrawing: { version: 1, width: 1024, height: 640, nodes: [], shapes: [], ...drawing },
    ...overrides,
  }
}

/** 一份提交（三个字段全给，`views` 与 `layout` 可覆盖）。 */
function saveOf(
  views: readonly Record<string, unknown>[],
  overrides: Partial<ScadaDrawingSave> = {},
): ScadaDrawingSave {
  return { expectedRevision: '0', views, layout: {}, ...overrides }
}

/** 直接塞一行资产（不经过被测写路径）。 */
async function seed(
  db: Db,
  row: {
    readonly id: string
    readonly code: string
    readonly name?: string
    readonly kind: string
    readonly content: Record<string, unknown>
    readonly revision?: number
    readonly tenantId?: string
  },
): Promise<void> {
  await insertAsset(db, {
    id: row.id,
    tenantId: row.tenantId ?? TENANT,
    code: row.code,
    name: row.name ?? row.code,
    kind: row.kind,
    content: row.content,
    revision: row.revision ?? 1,
  })
}

/** `iot_scada_state` 的当前事实。 */
async function stateOf(db: Db, tenantId: string = TENANT): Promise<{
  readonly revision: number
  readonly layout: unknown
  readonly nextRunAt: unknown
  readonly runToken: unknown
  readonly leaseUntil: unknown
} | undefined> {
  const result = await query<{
    revision: number
    layout: unknown
    next_run_at: unknown
    run_token: unknown
    lease_until: unknown
  }>(
    db,
    'SELECT revision, layout, next_run_at, run_token, lease_until FROM iot_scada_state WHERE tenant_id = ?',
    [tenantId],
  )
  const row = result.rows[0]
  return row === undefined
    ? undefined
    : {
      revision: row.revision,
      layout: row.layout,
      nextRunAt: row.next_run_at,
      runToken: row.run_token,
      leaseUntil: row.lease_until,
    }
}

/** 一行资产的当前库内事实（按 code 取第一行）。 */
async function rowOf(db: Db, code: string, tenantId: string = TENANT): Promise<{
  readonly revision: unknown
  readonly deleted: unknown
  readonly name: unknown
} | undefined> {
  const result = await query<{ revision: unknown; deleted: unknown; name: unknown }>(
    db,
    'SELECT revision, deleted, name FROM iot_scada_asset WHERE code = ? AND tenant_id = ? ORDER BY id',
    [code, tenantId],
  )
  return result.rows[0]
}

/** 变更历史（`code` / `action` / `revision`），按写入次序。 */
async function changesOf(db: Db): Promise<readonly { code: string; action: string; revision: string }[]> {
  const result = await query<{ code: unknown; action: unknown; revision: unknown }>(
    db,
    'SELECT code, action, revision FROM iot_scada_asset_change ORDER BY id',
  )
  return result.rows.map((row) => ({
    code: String(row.code),
    action: String(row.action),
    revision: String(row.revision),
  }))
}

describe('PUT /drawings：上限、形状与权限', () => {
  test('恰好 500 张通过；501 张 → 400「一个租户最多保存 500 个画面」', async () => {
    const { assets } = await harness()
    const many = Array.from({ length: 500 }, (_, index) => screenOf(`screen_${index}`))
    const saved = await assets.saveDrawings(contextOf(), saveOf(many))
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN')).toHaveLength(500)

    const tooMany = Array.from({ length: 501 }, (_, index) => screenOf(`screen_${index}`))
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf(tooMany)),
      'validation',
      '一个租户最多保存 500 个画面',
    )
  })

  test('缺 `id` / `id` 不是字符串 → 400「画面缺少标识」', async () => {
    const { assets } = await harness()
    const noId = { name: 'x', scadaDrawing: { version: 1, width: 1024, height: 640, nodes: [] } }
    await expectPlatformError(assets.saveDrawings(contextOf(), saveOf([noId])), 'validation', '画面缺少标识')
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([{ ...screenOf('a'), id: 7 }])),
      'validation',
      '画面缺少标识',
    )
  })

  test('缺 `name` → 「画面缺少名称」；全空白名称 → 「资产名称需要 1 至 80 个有效字符」', async () => {
    const { assets } = await harness()
    const noName = { id: 'x', scadaDrawing: { version: 1, width: 1024, height: 640, nodes: [] } }
    await expectPlatformError(assets.saveDrawings(contextOf(), saveOf([noName])), 'validation', '画面缺少名称')
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', { name: '  ' })])),
      'validation',
      '资产名称需要 1 至 80 个有效字符',
    )
  })

  test('标识形状：`1f_main` 合法（现场命名有数字开头），含空格的 400', async () => {
    const { assets } = await harness()
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('1f_main')]))
    expect(saved.assets.some((asset) => asset.code === '1f_main')).toBe(true)
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('has space')])),
      'validation',
      '资产标识需使用字母、数字和下划线，且不能使用保留名称',
    )
  })

  test('标识重复 → 400「画面标识重复」，且库一个字节都没写', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('dup'), screenOf('dup')])),
      'validation',
      '画面标识重复',
    )
    expect(await rowOf(db, 'dup')).toBeUndefined()
    expect(await stateOf(db)).toBeUndefined()
  })

  test('单张画面内容超过 4 MiB → 400「单项资产内容不得超过 4 MiB」', async () => {
    const { assets } = await harness()
    const huge = screenOf('huge', { note: 'x'.repeat(4 * 1024 * 1024 + 1) })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([huge])),
      'validation',
      '单项资产内容不得超过 4 MiB',
    )
  })

  test('布局超过 4 MiB 同样 400（`layout` 也是内容）', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveDrawings(
        contextOf(),
        saveOf([screenOf('a')], { layout: { pad: 'x'.repeat(4 * 1024 * 1024 + 1) } }),
      ),
      'validation',
      '单项资产内容不得超过 4 MiB',
    )
  })

  test('权限先于上限：没有工程权限时 501 张也报 403（不让人靠错误码探出上限）', async () => {
    const { assets } = await harness()
    const tooMany = Array.from({ length: 501 }, (_, index) => screenOf(`screen_${index}`))
    await expectPlatformError(
      assets.saveDrawings(contextOf(VIEWER), saveOf(tooMany)),
      'authorization',
      '需要工程权限',
    )
  })

  test('没有租户上下文 → 403「资产需要明确的租户上下文」', async () => {
    const { assets } = await harness()
    const context = httpContext(principal({ userId: 7, tenantId: null, permissions: ENGINEER }))
    await expectPlatformError(
      assets.saveDrawings(context, saveOf([screenOf('a')])),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })
})

describe('PUT /drawings：内联图元快照必须先对回库里的真实版本', () => {
  /**
   * 一份**形状合法**的快照内容（除 `code` 外的固定部分）。
   *
   * 必需：`validateSymbolSnapshot()` 先跑 `validateSymbolContent()` 再核版本
   * （Kotlin 同一次序），所以「部件为空」会在版本核验**之前**被
   * 「项目图元的分类、尺寸或部件数量无效」挡住 —— 那些用例想测的是版本，不是形状。
   */
  function snapshotBody(): Record<string, unknown> {
    return {
      category: '工艺',
      width: 64,
      height: 64,
      parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
      ports: [],
      signals: [],
    }
  }

  /** 一份带 `symbolSnapshot` 的节点（图元标识与快照内容由调用方给）。 */
  function nodeWithSnapshot(symbol: string, snapshot: Record<string, unknown>): Record<string, unknown> {
    return { nodes: [{ id: 'n1', symbol, x: 0, y: 0, symbolSnapshot: snapshot }] }
  }

  test('自定义图元声明的版本在库里不存在 → 400「图元快照版本不存在」', async () => {
    const { assets } = await harness()
    const drawing = nodeWithSnapshot('custom_valve', {
      code: 'custom_valve',
      ...snapshotBody(),
      assetVersion: { id: '681511170000000901', revision: 1 },
    })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '图元快照版本不存在：custom_valve',
    )
  })

  test('内置图元的内联快照不能声明 `assetVersion`（伪造升级来源）', async () => {
    const { assets } = await harness()
    const drawing = nodeWithSnapshot('centrifugal-pump', {
      code: 'centrifugal-pump',
      ...snapshotBody(),
      assetVersion: { id: '681511170000000902', revision: 1 },
    })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '内置图元不能声明资产版本',
    )
  })

  test('快照 `code` 与 `node.symbol` 不一致 → 400「实例快照 code 必须等于 node.symbol」', async () => {
    const { assets } = await harness()
    const drawing = nodeWithSnapshot('centrifugal-pump', { code: 'other-pump', ...snapshotBody() })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '实例快照 code 必须等于 node.symbol',
    )
  })

  test('快照自身内容不合法 → 「项目图元的分类、尺寸或部件数量无效」（先于版本核验）', async () => {
    const { assets } = await harness()
    const drawing = nodeWithSnapshot('custom_x', { code: 'custom_x' })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '项目图元的分类、尺寸或部件数量无效',
    )
  })

  test('版本号对了但内容被改过 → 400「图元快照内容与真实资产版本不一致」', async () => {
    const { db, assets } = await harness()
    // 库里真有一版 `custom_valve`（revision 1），快照声明了这一版但部件被改过。
    await seed(db, {
      id: '681511170000000903',
      code: 'custom_valve',
      kind: 'SYMBOL',
      tenantId: '0',
      content: {
        category: '工艺',
        width: 64,
        height: 64,
        parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
        ports: [],
        signals: [],
      },
    })
    const drawing = nodeWithSnapshot('custom_valve', {
      code: 'custom_valve',
      name: 'custom_valve',
      category: '工艺',
      width: 64,
      height: 64,
      parts: [{ id: 'tampered', d: 'M0 0 L1 0 L1 1 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
      ports: [],
      signals: [],
      assetVersion: { id: '681511170000000903', revision: 1 },
    })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '图元快照内容与真实资产版本不一致：custom_valve',
    )
  })
})

describe('PUT /drawings：引用校验（候选集 = 非画面资产 + 本批 draft）', () => {
  test('引用了不存在的位号 → 400「画面引用了不存在或不属于当前租户的变量」', async () => {
    const { assets } = await harness()
    const drawing = { nodes: [{ id: 'n1', binding: { variableId: '681511170000009999' } }] }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '画面引用了不存在或不属于当前租户的变量',
    )
  })

  test('引用了本租户真实位号 → 保存成功（同一事务里新建位号也能被引）', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000001001', code: 'level', kind: 'VARIABLE', content: { type: 'number' } })
    const drawing = { nodes: [{ id: 'n1', binding: { variableId: '681511170000001001' } }] }
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)]))
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code)).toEqual(['a'])
  })

  test('别的租户的位号不算「本租户」：同一 id 在 2001 上存在也拦', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000001002',
      code: 'level',
      kind: 'VARIABLE',
      content: { type: 'number' },
      tenantId: OTHER_TENANT,
    })
    const drawing = { nodes: [{ id: 'n1', binding: { variableId: '681511170000001002' } }] }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '画面引用了不存在或不属于当前租户的变量',
    )
  })

  test('引用了不存在的 `custom_*` 图元 → 400 带标识', async () => {
    const { assets } = await harness()
    const drawing = { nodes: [{ id: 'n1', symbol: 'custom_missing', x: 0, y: 0 }] }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '画面引用了不存在或不属于当前租户的图库图元：custom_missing',
    )
  })

  test('内置图元（不带 `custom_`）不需要库里有行：插件图元由前端注册表提供', async () => {
    const { assets } = await harness()
    const drawing = { nodes: [{ id: 'n1', symbol: 'centrifugal-pump', x: 0, y: 0 }] }
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)]))
    expect(saved.assets.some((asset) => asset.code === 'a')).toBe(true)
  })

  test('引用了不存在的接口 → 400 带标识', async () => {
    const { assets } = await harness()
    // `binding.api` 的**形状**校验在前（`code` + `path`/`script` + `maxAgeMillis`），
    // 这一条要测的是「形状对了、但库里没有这个接口」，所以三个字段都给齐。
    const drawing = {
      nodes: [{
        id: 'n1',
        binding: { api: { code: 'no_such_api', path: 'value', maxAgeMillis: 60000 } },
      }],
    }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '画面图元引用了不存在或不属于当前租户的接口：no_such_api',
    )
  })

  test('接口取值的形状先于「接口存不存在」：缺 `path` 报的是形状那一句', async () => {
    const { assets } = await harness()
    const drawing = { nodes: [{ id: 'n1', binding: { api: { code: 'no_such_api' } } }] }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'validation',
      '接口取值的接口标识、取值方式或有效期不正确',
    )
  })

  test('本批没交上来的旧画面会被归档，所以它引用的坏位号不阻断保存', async () => {
    const { db, assets } = await harness()
    // 一张库里既有的画面，指向一个不存在的位号（历史脏数据）。
    await seed(db, {
      id: '681511170000001003',
      code: 'old_screen',
      kind: 'SCREEN',
      content: screenOf('old_screen', {}, { nodes: [{ id: 'n1', binding: { variableId: 'gone' } }] }),
    })
    // 这次提交只交一张干净的新画面 → `old_screen` 归档，脏数据不参与判定。
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('new_screen')]))
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code)).toEqual(['new_screen'])
    expect(await rowOf(db, 'old_screen')).toMatchObject({ deleted: 1 })
  })
})

describe('PUT /drawings：设备归属', () => {
  /** 一个「只绑设备、不绑位号」的节点。 */
  function deviceNode(deviceId: unknown): Record<string, unknown> {
    return { nodes: [{ id: 'n1', binding: { deviceId } }] }
  }

  test('本租户已装配的设备 → 通过', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 2002_1, tenantId: TENANT })
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('a', {}, deviceNode('20021'))]),
    )
    expect(saved.assets.some((asset) => asset.code === 'a')).toBe(true)
  })

  test('平台级设备（`iot_node.tenant_id IS NULL`）所有租户都能引用', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 2002_2, tenantId: null })
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('a', {}, deviceNode('20022'))]),
    )
    expect(saved.assets.some((asset) => asset.code === 'a')).toBe(true)
  })

  test('已从装配树上摘下的设备 → 403「变量只能引用当前租户内的设备」', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 2002_3, tenantId: TENANT, archived: true })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, deviceNode('20023'))])),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('已删除的设备 → 同样 403', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 2002_4, tenantId: TENANT, deleted: 1 })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, deviceNode('20024'))])),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('别的租户的设备 → 403', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 2002_5, tenantId: OTHER_TENANT })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, deviceNode('20025'))])),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('`deviceId` 不是 int64 文本 → 400「设备变量需要有效的设备标识」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, deviceNode('abc'))])),
      'validation',
      '设备变量需要有效的设备标识',
    )
  })

  test('`deviceId` 是数字而不是字符串 → 400（Kotlin 的 `as? String` 也是 null）', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, deviceNode(20021))])),
      'validation',
      '设备变量需要有效的设备标识',
    )
  })

  test('带 `variableId` 的绑定不查设备（那条归属由引用校验负责）', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000001004', code: 'level', kind: 'VARIABLE', content: { type: 'number' } })
    const drawing = {
      nodes: [{ id: 'n1', binding: { variableId: '681511170000001004', deviceId: '999999999' } }],
    }
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)]))
    expect(saved.assets.some((asset) => asset.code === 'a')).toBe(true)
  })

  test('`shapes` 上的设备绑定同样判（`validateDrawingDevices` 遍历 nodes + shapes）', async () => {
    const { assets } = await harness()
    const drawing = { shapes: [{ id: 's1', binding: { deviceId: '404' } }] }
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a', {}, drawing)])),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('一个不需要判设备的提交只读一次设备集（没有直接绑定就不发那句 SQL）', async () => {
    const { assets } = await harness()
    // 没有任何 `iot_device` 行：一旦发了归属查询，这里的合法提交就会 403。
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('a')]))
    expect(saved.assets.some((asset) => asset.code === 'a')).toBe(true)
  })
})

describe('PUT /drawings：被大屏引用的画面不能删（409）', () => {
  test('被大屏 `SCREEN_REF` 引用 → 409 带大屏名称，库一个字节都没变', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000001101',
      code: 'screen_a',
      kind: 'SCREEN',
      content: screenOf('screen_a'),
    })
    await seed(db, {
      id: '681511170000001102',
      code: 'dash_a',
      name: '总览大屏',
      kind: 'DASHBOARD',
      content: { widgets: [{ id: 'w1', type: 'SCREEN_REF', viewId: 'screen_a' }] },
    })
    await insertState(db, { tenantId: TENANT, revision: 1 })

    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([], { expectedRevision: '1' })),
      'conflict',
      '画面仍被大屏引用：总览大屏',
    )
    // 两个字面事实：画面没归档、聚合修订没推进。
    expect(await rowOf(db, 'screen_a')).toMatchObject({ deleted: 0 })
    expect((await stateOf(db))?.revision).toBe(1)
  })

  test('没被引用 → 正常归档（`deleted=1`）并记一条 DELETE 历史', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000001103', code: 'screen_a', kind: 'SCREEN', content: screenOf('screen_a') })
    await seed(db, {
      id: '681511170000001104',
      code: 'dash_a',
      kind: 'DASHBOARD',
      content: { widgets: [{ id: 'w1', type: 'SCREEN_REF', viewId: 'other_screen' }] },
    })
    await insertState(db, { tenantId: TENANT, revision: 1 })

    await assets.saveDrawings(contextOf(), saveOf([], { expectedRevision: '1' }))
    expect(await rowOf(db, 'screen_a')).toMatchObject({ deleted: 1 })
    expect(await changesOf(db)).toEqual([{ code: 'screen_a', action: 'DELETE', revision: '2' }])
  })
})

describe('PUT /drawings：乐观锁与「没变化」短路', () => {
  test('拿旧修订提交 → 409「资产已被其他成员修改，请保留草稿并重新加载」', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 5 })
    await expectPlatformError(
      assets.saveDrawings(contextOf(), saveOf([screenOf('a')], { expectedRevision: '4' })),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    expect(await rowOf(db, 'a')).toBeUndefined()
  })

  test('一张画面都没变 → 修订不动、不写历史、不清租约（一次空保存等于空操作）', async () => {
    const { db, assets } = await harness()
    const view = screenOf('screen_a')
    const first = await assets.saveDrawings(contextOf(), saveOf([view]))
    expect(first.revision).toBe('1')
    const changesAfterFirst = await changesOf(db)
    expect(changesAfterFirst).toEqual([{ code: 'screen_a', action: 'CREATE', revision: '1' }])

    // 模拟采集跑过一轮：清了租约与下次运行时间，再点一次「保存」不该惊动它们。
    await query(db, 'UPDATE iot_scada_state SET next_run_at = 999, run_token = ?, lease_until = 888', ['tok'])

    const second = await assets.saveDrawings(contextOf(), saveOf([view], { expectedRevision: '1' }))
    expect(second.revision).toBe('1')
    expect(await changesOf(db)).toEqual(changesAfterFirst)
    expect(await stateOf(db)).toMatchObject({ revision: 1, nextRunAt: 999, runToken: 'tok', leaseUntil: 888 })
  })

  test('只改一张画面的内容 → 只有它 +1 版，其余画面不被碰（这是 `persist()` 短路的意义）', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a'), screenOf('screen_b'), screenOf('screen_c')]),
    )
    expect(await changesOf(db)).toHaveLength(3)

    await assets.saveDrawings(
      contextOf(),
      saveOf([
        screenOf('screen_a'),
        screenOf('screen_b', {}, { nodes: [{ id: 'n1', x: 10, y: 10 }] }),
        screenOf('screen_c'),
      ], { expectedRevision: '1' }),
    )
    // 新增的只有 screen_b 的 UPDATE；a / c 的修订必须还是 1。
    expect((await changesOf(db)).slice(3)).toEqual([{ code: 'screen_b', action: 'UPDATE', revision: '2' }])
    expect(await rowOf(db, 'screen_a')).toMatchObject({ revision: 1 })
    expect(await rowOf(db, 'screen_c')).toMatchObject({ revision: 1 })
    expect(await rowOf(db, 'screen_b')).toMatchObject({ revision: 2 })
  })

  test('只改名称 → 记一条 UPDATE（改名与改内容都算变化）', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(contextOf(), saveOf([screenOf('screen_a')]))
    await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a', { name: '首页' })], { expectedRevision: '1' }),
    )
    expect(await rowOf(db, 'screen_a')).toMatchObject({ name: '首页', revision: 2 })
    expect((await changesOf(db)).slice(1)).toEqual([{ code: 'screen_a', action: 'UPDATE', revision: '2' }])
  })

  test('只改布局 → 落库并推进修订，画面行一动不动', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(contextOf(), saveOf([screenOf('screen_a')]))
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a')], { expectedRevision: '1', layout: { start: 'screen_a' } }),
    )
    expect(saved.revision).toBe('2')
    expect(saved.layout).toEqual({ start: 'screen_a' })
    expect(await rowOf(db, 'screen_a')).toMatchObject({ revision: 1 })
    expect(await changesOf(db)).toEqual([{ code: 'screen_a', action: 'CREATE', revision: '1' }])
  })

  test('布局键序不同但结构相同 → 仍算「没变化」（`deepEqual` 而不是字节比较）', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a')], { layout: { start: 'screen_a', views: [] } }),
    )
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a')], { expectedRevision: '1', layout: { views: [], start: 'screen_a' } }),
    )
    expect(saved.revision).toBe('1')
  })
})

describe('PUT /drawings：落库后果', () => {
  test('新建画面：资产 revision=1 + 一条 CREATE；聚合修订推进一次', async () => {
    const { db, assets } = await harness()
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('a'), screenOf('b')], { layout: { start: 'a' } }),
    )
    expect(saved.revision).toBe('1')
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code)).toEqual(['a', 'b'])
    expect(await changesOf(db)).toEqual([
      { code: 'a', action: 'CREATE', revision: '1' },
      { code: 'b', action: 'CREATE', revision: '1' },
    ])
    expect(await stateOf(db)).toMatchObject({ revision: 1, layout: JSON.stringify({ start: 'a' }) })
  })

  test('布局写回时三列租约一起清（`next_run_at` / `run_token` / `lease_until`）', async () => {
    const { db, assets } = await harness()
    await insertState(db, {
      tenantId: TENANT,
      revision: 3,
    })
    await query(db, 'UPDATE iot_scada_state SET next_run_at = 500, run_token = ?, lease_until = 600', ['abc'])
    await assets.saveDrawings(contextOf(), saveOf([screenOf('a')], { expectedRevision: '3' }))
    expect(await stateOf(db)).toMatchObject({ revision: 4, nextRunAt: 0, runToken: null, leaseUntil: 0 })
  })

  test('返回的是**整份**新状态：含非画面资产与全局图元目录（前端直接换掉本地目录）', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000001201', code: 'level', kind: 'VARIABLE', content: { type: 'number' } })
    await seed(db, {
      id: '681511170000001202',
      code: 'centrifugal-pump',
      kind: 'SYMBOL',
      tenantId: '0',
      content: { category: '图元' },
    })
    const saved = await assets.saveDrawings(contextOf(), saveOf([screenOf('a')]))
    expect(saved.assets.map((asset) => `${asset.kind}:${asset.code}`)).toEqual([
      'SCREEN:a',
      'VARIABLE:level',
      'SYMBOL:centrifugal-pump',
    ])
    expect(saved.initialized).toBe(true)
  })

  test('别的租户的画面不被这次提交归档（整批替换只作用于本租户）', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000001301',
      code: 'their_screen',
      kind: 'SCREEN',
      content: screenOf('their_screen'),
      tenantId: OTHER_TENANT,
    })
    await assets.saveDrawings(contextOf(), saveOf([screenOf('mine')]))
    expect(await rowOf(db, 'their_screen', OTHER_TENANT)).toMatchObject({ deleted: 0 })
  })

  test('空提交：本租户画面全部归档，布局照样写回，修订 +1', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(contextOf(), saveOf([screenOf('a'), screenOf('b')]))
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([], { expectedRevision: '1', layout: { start: '' } }),
    )
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN')).toHaveLength(0)
    expect(await rowOf(db, 'a')).toMatchObject({ deleted: 1, revision: 2 })
    expect(await rowOf(db, 'b')).toMatchObject({ deleted: 1, revision: 2 })
    expect(saved.revision).toBe('2')
    expect(saved.layout).toEqual({ start: '' })
  })

  test('归档后同标识再保存 → 新建一行（不复用那条已归档的 id）', async () => {
    const { db, assets } = await harness()
    await assets.saveDrawings(contextOf(), saveOf([screenOf('a')]))
    await assets.saveDrawings(contextOf(), saveOf([], { expectedRevision: '1' }))
    const restored = await assets.saveDrawings(contextOf(), saveOf([screenOf('a')], { expectedRevision: '2' }))
    const screens = restored.assets.filter((asset) => asset.kind === 'SCREEN')
    expect(screens).toHaveLength(1)
    expect(screens[0]!.revision).toBe('1')
    // 库里两行（旧行 deleted=1、新行 deleted=0），活行只有一条。
    const live = await query<{ total: number }>(
      db,
      'SELECT COUNT(*) AS total FROM iot_scada_asset WHERE code = ? AND deleted = 0',
      ['a'],
    )
    expect(Number(live.rows[0]?.total)).toBe(1)
  })
})

/**
 * PostgreSQL 真库的那一组（`TS_PG_URL` 没设就跳过）。
 *
 * 这一轮有**三句**在 sql.js 上不可能验到：
 *
 * 1. `UPDATE … SET layout=$1::jsonb, revision=revision+1, …` —— 那句方言分叉
 *    （`jsonParam()`）只在 PG 上走 `::jsonb` 那一支。写错的表现是 `22P02`
 *    `invalid input syntax for type json`，而 sql.js 的裸 `?` 永远是绿的。
 * 2. `layout` 的**读回**：PG 上是 `TEXT`（迁移里就是 `text`，不是 `jsonb`），
 *    但 `objectOf()` 的「字符串要 parse / 已是对象直接用」两支都得走一遍。
 * 3. 归档 + `advance()` 的 `next_run_at=0 / run_token=NULL / lease_until=0`
 *    在同一句里落地 —— PG 的 `bigint` 交回字符串，断言要用 `String()` 归一。
 */
const pgUrl = process.env.TS_PG_URL
const pgSuite = pgUrl === undefined ? describe.skip : describe

pgSuite('PUT /drawings：PostgreSQL 真库（`$1::jsonb` 与聚合修订）', () => {
  test('新建两张画面 + 布局写回：`::jsonb` 那一支成立，修订推进一次', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const assets = new ScadaAssetService(new ScadaAssetRepository(db))
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await query(
      db,
      'UPDATE iot_scada_state SET next_run_at = 500, run_token = ?, lease_until = 600 WHERE tenant_id = ?',
      ['abc', TENANT],
    )

    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('screen_a'), screenOf('screen_b')], { layout: { start: 'screen_a' } }),
    )
    expect(saved.revision).toBe('1')
    expect(saved.layout).toEqual({ start: 'screen_a' })
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code))
      .toEqual(['screen_a', 'screen_b'])

    // 三列租约在同一句里被清掉（PG 的 BIGINT 交回字符串，`String()` 归一）。
    const state = await query<{ next_run_at: unknown; run_token: unknown; lease_until: unknown }>(
      db,
      'SELECT next_run_at, run_token, lease_until FROM iot_scada_state WHERE tenant_id = ?',
      [TENANT],
    )
    expect(state.rows[0]).toEqual({ next_run_at: '0', run_token: null, lease_until: '0' })
  })

  test('没变化短路在 PG 上同样成立（一句 UPDATE 都不发）', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const assets = new ScadaAssetService(new ScadaAssetRepository(db))
    const view = screenOf('screen_a')
    await assets.saveDrawings(contextOf(), saveOf([view], { layout: { start: 'screen_a' } }))
    await query(
      db,
      'UPDATE iot_scada_state SET next_run_at = 999, run_token = ?, lease_until = 888 WHERE tenant_id = ?',
      ['tok', TENANT],
    )

    const again = await assets.saveDrawings(
      contextOf(),
      saveOf([view], { expectedRevision: '1', layout: { start: 'screen_a' } }),
    )
    expect(again.revision).toBe('1')
    const state = await query<{ next_run_at: unknown; run_token: unknown; lease_until: unknown }>(
      db,
      'SELECT next_run_at, run_token, lease_until FROM iot_scada_state WHERE tenant_id = ?',
      [TENANT],
    )
    expect(state.rows[0]).toEqual({ next_run_at: '999', run_token: 'tok', lease_until: '888' })
  })

  test('归档 + 落库混在一批：DELETE 与 CREATE 各一条历史，聚合修订只推进一次', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const assets = new ScadaAssetService(new ScadaAssetRepository(db))
    await assets.saveDrawings(contextOf(), saveOf([screenOf('old_screen')]))
    const saved = await assets.saveDrawings(
      contextOf(),
      saveOf([screenOf('new_screen', {}, { nodes: [{ id: 'n1', x: 5, y: 5 }] })], { expectedRevision: '1' }),
    )
    expect(saved.revision).toBe('2')
    expect(saved.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code))
      .toEqual(['new_screen'])
    const changes = await query<{ code: unknown; action: unknown; revision: unknown }>(
      db,
      'SELECT code, action, revision FROM iot_scada_asset_change ORDER BY id',
    )
    expect(changes.rows.map((row) => ({
      code: String(row.code),
      action: String(row.action),
      revision: String(row.revision),
    }))).toEqual([
      { code: 'old_screen', action: 'CREATE', revision: '1' },
      { code: 'new_screen', action: 'CREATE', revision: '1' },
      { code: 'old_screen', action: 'DELETE', revision: '2' },
    ])
  })
})
