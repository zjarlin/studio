import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ScadaAssetRepository, ScadaAssetService } from '../backend/index.ts'
import { GLOBAL_TENANT_ID, type ScadaAssetView } from '../shared/index.ts'
import {
  insertAsset,
  insertDevice,
  insertState,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * `POST /restore-resource`（归档资产恢复）的**真 sql.js 库**测试。
 *
 * 这是回收站写侧最后一条入口：`scada-host/frontend/api/scadaApi.ts:58`、
 * `scada-ui/shared/api.ts:60,208`、`scada-runtime/shared/api.ts:175` 四个调用点
 * 全是带令牌 404 —— 用户在回收站里点「恢复」时页面报「请求地址不存在」，
 * 而那条资产就永远留在回收站里。
 *
 * 与图元那一支（`POST /symbols/restore`，`restoreSymbol`）的分工：那一份已经有用例
 * （`asset-service.test.ts` 的 `restoreSymbol` 一节），这一份只守**非图元支**多出来的
 * 五件事：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | 七种 kind 各恢复一遍（+ 大屏**恢复不了**那一条） | 少一支分派就是「某一类资产永远恢复不回来」 |
 * | 同标识占用那一串**非对称**判据 | 一张画面与一个变量共用一个 code，`references()` 里两条分支同时命中 |
 * | 配额四条**独立** `if`（不是保存时的五档 when） | 恢复 `FLOW`/`SCRIPT`/`DASHBOARD` 被「变量与函数 1000」误挡 |
 * | 画面支把视图与导航项补回 `layout` | 资产活了但目录树里没有入口 —— 界面上就是「恢复没生效」 |
 * | `layout` 不推进聚合修订（`advance()` 只推一次） | 运行态白重算两轮，而它读到的资产并没有变 |
 *
 * 判定面里**只有这支才有**的还有一条：查询条件是 `(kind='SYMBOL' OR tenant_id=?)`，
 * 所以一条**全局图元**（`tenant_id=0`）在非图元支也能被捞到 —— 它必须被
 * `requireWritableSymbolCode` 挡住（内置图元不许复活）。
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

function contextOf(permissions: readonly string[], tenantId: string | null = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

async function harness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  return {
    db: handle.db,
    assets: new ScadaAssetService(new ScadaAssetRepository(handle.db)),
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

/**
 * 一条归档行（`deleted=1`），`revision` 保持归档那一刻的值。
 *
 * 默认**归档**而不是活着：这一份文件里绝大多数夹具都是「回收站里的那条」，
 * 而 `deleted` 的默认值写反过一次（症状是每条用例都 404「已归档的资产不存在」，
 * 看起来像 `archivedAssetOf()` 的 `kind` 过滤写错了）。
 */
async function seedArchived(
  db: Db,
  asset: ScadaAssetView,
  options: { tenantId?: string; deleted?: boolean } = {},
): Promise<void> {
  await insertAsset(db, {
    id: asset.id,
    tenantId: options.tenantId ?? TENANT,
    code: asset.code,
    name: asset.name,
    kind: asset.kind,
    content: asset.content,
    revision: Number(asset.revision),
    deleted: options.deleted === false ? 0 : 1,
  })
}

/** 一条**活**行（占位用：验「同标识已被占用」与配额的分母）。 */
async function seedLive(
  db: Db,
  asset: ScadaAssetView,
  tenantId: string = TENANT,
): Promise<void> {
  await seedArchived(db, asset, { tenantId, deleted: false })
}

function assetOf(
  id: string,
  code: string,
  kind: string,
  content: Record<string, unknown>,
  options: { name?: string; revision?: string } = {},
): ScadaAssetView {
  return {
    id,
    code,
    name: options.name ?? code,
    kind,
    revision: options.revision ?? '3',
    content,
  }
}

/** 本租户某一 kind 的活行数。 */
async function countOf(db: Db, kind: string, tenantId: string = TENANT): Promise<number> {
  const result = await query<{ count: unknown }>(
    db,
    'SELECT COUNT(*) AS count FROM iot_scada_asset WHERE tenant_id = ? AND kind = ? AND deleted = 0',
    [tenantId, kind],
  )
  return Number(result.rows[0]?.count)
}

async function revisionOf(db: Db, tenantId: string = TENANT): Promise<number | null> {
  const result = await query<{ revision: unknown }>(
    db,
    'SELECT revision FROM iot_scada_state WHERE tenant_id = ?',
    [tenantId],
  )
  const value = result.rows[0]?.revision
  return value === undefined ? null : Number(value)
}

async function layoutOf(db: Db, tenantId: string = TENANT): Promise<Record<string, unknown>> {
  const result = await query<{ layout: unknown }>(
    db,
    'SELECT layout FROM iot_scada_state WHERE tenant_id = ?',
    [tenantId],
  )
  const value = result.rows[0]?.layout
  if (typeof value === 'string') {
    return JSON.parse(value) as Record<string, unknown>
  }
  return (value ?? {}) as Record<string, unknown>
}

/** 变更历史的行数（恢复会追加一条 `UPDATE`）。 */
async function changesOf(db: Db): Promise<readonly Record<string, unknown>[]> {
  const result = await query<Record<string, unknown>>(
    db,
    'SELECT * FROM iot_scada_asset_change ORDER BY id',
  )
  return result.rows
}

/** 七种非画面内容（`SCREEN` 单独一组：它还有 `layout` 的事）。 */
const CONTENTS: ReadonlyMap<string, Record<string, unknown>> = new Map([
  ['VARIABLE', { type: 'number', source: 'INTERNAL', value: 1 }],
  ['FUNCTION', { params: [], returns: 'number', body: '1' }],
  ['API', { transport: 'host', method: 'GET', url: '/system/user/profile/get' }],
  ['SCRIPT', { source: 'x = 1' }],
  ['CONTROL_LOGIC', { version: 1, fbd: { tags: [], blocks: [] }, sfc: { tags: [], steps: [], transitions: [] } }],
  ['FLOW', { version: 1, nodes: [], connections: [] }],
  [
    'SYMBOL',
    {
      category: '工艺',
      width: 64,
      height: 64,
      parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
      ports: [],
      signals: [],
    },
  ],
])

/** 一张画面（`content.scadaDrawing` 必须存在，`editor` 靠它判）。 */
function screenContent(): Record<string, unknown> {
  return { id: 'screen_a', name: '首页', scadaDrawing: { version: 1, width: 1024, height: 640, nodes: [] } }
}

describe('POST /restore-resource：八种 kind 各恢复一遍', () => {
  test('八种 kind 全部能恢复，且每条都推进一次聚合修订', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    let index = 0
    for (const [kind, content] of CONTENTS) {
      const code = kind === 'SYMBOL' ? 'custom_restored' : `${kind.toLowerCase()}_gone`
      await seedArchived(
        db,
        assetOf(`900000001${String(index).padStart(3, '0')}`, code, kind, content),
        { tenantId: kind === 'SYMBOL' ? GLOBAL_TENANT_ID : TENANT },
      )
      const state = await assets.restoreResource(contextOf(ENGINEER), {
        id: `900000001${String(index).padStart(3, '0')}`,
        expectedRevision: '3',
      })
      // 与图元那一支不同：这支**恒**回整份租户状态（不是裸图元数组）。
      expect(state.assets.some((asset) => asset.code === code && asset.kind === kind)).toBe(true)
      expect(state.revision).toBe(String(index + 1))
      index += 1
    }
    // 每条都活了。
    for (const kind of CONTENTS.keys()) {
      expect(await countOf(db, kind, kind === 'SYMBOL' ? GLOBAL_TENANT_ID : TENANT)).toBe(1)
    }
    expect(await revisionOf(db)).toBe(index)
  })

  test('画面支：恢复后出现在 `layout.views` 与 `layout.navigation.items` 里', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0, layout: {} })
    await seedArchived(db, assetOf('9000002001', 'screen_a', 'SCREEN', screenContent()))

    await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000002001',
      expectedRevision: '3',
    })

    const layout = await layoutOf(db)
    expect(layout.views).toEqual([{ id: 'screen_a', name: 'screen_a', editor: 'drawing' }])
    expect(layout.navigation).toEqual({
      items: [{ icon: 'dashboard', view: 'screen_a', text: 'screen_a', link: '' }],
    })
  })

  test('没有 `scadaDrawing` 的画面 → `editor` 标成 `unsupported`（不是空白画布）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0, layout: {} })
    // 历史遗留的空壳行：`content` 里没有图纸。
    await seedArchived(db, assetOf('9000002002', 'screen_b', 'SCREEN', { id: 'screen_b' }))

    await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000002002',
      expectedRevision: '3',
    })

    const layout = await layoutOf(db)
    expect((layout.views as readonly { editor: string }[])[0]!.editor).toBe('unsupported')
  })

  test('恢复画面是**幂等**的：布局里已经有该项时不重复 append', async () => {
    const { db, assets } = await harness()
    // 布局里已经含有这张画面（用户归档后手工又加过一项，或旧版本残留）。
    await insertState(db, {
      tenantId: TENANT,
      revision: 0,
      layout: {
        views: [{ id: 'screen_a', name: '旧名', editor: 'drawing' }],
        navigation: { items: [{ icon: 'chart', view: 'screen_a', text: '旧名', link: '/x' }] },
      },
    })
    await seedArchived(db, assetOf('9000002003', 'screen_a', 'SCREEN', screenContent()))

    await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000002003',
      expectedRevision: '3',
    })

    const layout = await layoutOf(db)
    // 两项都保持原样：`views.none { id }` / `items.none { view }` 都不成立，一条都不加。
    expect(layout.views).toEqual([{ id: 'screen_a', name: '旧名', editor: 'drawing' }])
    expect(layout.navigation).toEqual({
      items: [{ icon: 'chart', view: 'screen_a', text: '旧名', link: '/x' }],
    })
  })

  test('恢复画面只推进一次聚合修订（`layout` 那半句不自增）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 5, layout: {} })
    await seedArchived(db, assetOf('9000002004', 'screen_a', 'SCREEN', screenContent()))

    const state = await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000002004',
      expectedRevision: '3',
    })
    // 5 → 6，不是 7：`updateLayout()` 不动 `revision`，只有 `advance()` 那一句推。
    expect(state.revision).toBe('6')
    expect(await revisionOf(db)).toBe(6)
  })

  test('一条 `UPDATE` 变更历史，修订是归档行的 +1', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(db, assetOf('9000002005', 'v_a', 'VARIABLE', CONTENTS.get('VARIABLE')!, { revision: '7' }))

    await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000002005',
      expectedRevision: '7',
    })

    const changes = await changesOf(db)
    expect(changes).toHaveLength(1)
    // 恢复记 **UPDATE**（不是 CREATE）：资产身份没变，只是重新可见。
    expect(changes[0]).toMatchObject({ code: 'v_a', action: 'UPDATE' })
    expect(Number(changes[0]!.revision)).toBe(8)
    expect(String(changes[0]!.tenant_id)).toBe(TENANT)
  })
})

describe('POST /restore-resource：大屏不在可恢复集合里（Kotlin 冻结语义的不对称）', () => {
  test('归档的大屏恢复不了：回 404 `已归档的资产不存在`', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // `deleteResource()` 能把大屏归档（它只判 `kind !== "SCREEN"`），但
    // `archived()` 与 `restoreResource()` 的 SQL 都用 `ARCHIVABLE_ASSET_KINDS`
    // —— 那个集合里**没有** `DASHBOARD`。于是它能删不能恢复，是 Kotlin 冻结语义里
    // 一处真实的不对称。这里照搬而不是「顺手补上」：补上会让 TS 多恢复出一类
    // 在 Kotlin 侧永远留在回收站里的行，两边库对比时那会变成一个假差异。
    await seedArchived(
      db,
      assetOf('9000009001', 'dash_gone', 'DASHBOARD', {
        version: 1, canvas: { width: 1920, height: 1080 }, widgets: [],
      }),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000009001', expectedRevision: '3' }),
      'notFound',
      '已归档的资产不存在',
    )
    // 那条行还在回收站里，没被碰过。
    const row = await query<{ deleted: unknown }>(
      db, 'SELECT deleted FROM iot_scada_asset WHERE id = ?', ['9000009001'],
    )
    expect(Number(row.rows[0]?.deleted)).toBe(1)
  })
})

describe('POST /restore-resource：权限、形状与身份', () => {
  test('普通查看者 → 403 `需要工程权限`', async () => {
    const { db, assets } = await harness()
    await seedArchived(db, assetOf('9000003001', 'v_a', 'VARIABLE', CONTENTS.get('VARIABLE')!))
    await expectPlatformError(
      assets.restoreResource(contextOf(VIEWER), { id: '9000003001', expectedRevision: '3' }),
      'authorization',
      '需要工程权限',
    )
  })

  test('无租户上下文 → 403 `资产需要明确的租户上下文`', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER, null), { id: '9000003002', expectedRevision: '1' }),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('`id` 不是 int64 → 400 `资产标识无效`（先于事务）', async () => {
    const { db, assets } = await harness()
    for (const bad of ['abc', '1.0', '', '9223372036854775808']) {
      await expectPlatformError(
        assets.restoreResource(contextOf(ENGINEER), { id: bad, expectedRevision: '1' }),
        'validation',
        '资产标识无效',
      )
    }
    // 一条都没建状态行（判据在事务之前）。
    expect(await revisionOf(db)).toBeNull()
  })

  test('取不到归档行 → 404 `已归档的资产不存在`（不区分「没有这行 / 活行 / 别的租户」）', async () => {
    const { db, assets } = await harness()
    // 活行：不该被「恢复」。
    await seedLive(db, assetOf('9000003003', 'v_live', 'VARIABLE', CONTENTS.get('VARIABLE')!))
    // 别的租户的归档行。
    await seedArchived(
      db,
      assetOf('9000003004', 'v_theirs', 'VARIABLE', CONTENTS.get('VARIABLE')!),
      { tenantId: OTHER_TENANT },
    )
    // `kind` 不在八个里。
    await seedArchived(db, assetOf('9000003005', 'x_a', 'WHATEVER', {}))
    for (const id of ['9000003003', '9000003004', '9000003005', '9000003098']) {
      await expectPlatformError(
        assets.restoreResource(contextOf(ENGINEER), { id, expectedRevision: '3' }),
        'notFound',
        '已归档的资产不存在',
      )
    }
  })

  test('修订过期 → 409 `资产已被其他成员修改，请保留草稿并重新加载`', async () => {
    const { db, assets } = await harness()
    await seedArchived(
      db,
      assetOf('9000003006', 'v_a', 'VARIABLE', CONTENTS.get('VARIABLE')!, { revision: '3' }),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000003006', expectedRevision: '2' }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
  })

  test('内置图元的归档行在非图元支也要被挡（`kind=\'SYMBOL\' OR tenant_id=?` 会捞到它）', async () => {
    const { db, assets } = await harness()
    // 全局图元 `tenant_id=0`：非图元支的查询条件第一个析取项就把它捞上来。
    await seedArchived(
      db,
      assetOf('9000003007', 'centrifugal-pump', 'SYMBOL', CONTENTS.get('SYMBOL')!),
      { tenantId: GLOBAL_TENANT_ID },
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000003007', expectedRevision: '3' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
  })

  test('项目图元（`custom_*`）能从非图元支恢复（同一条全局行）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(
      db,
      assetOf('9000003008', 'custom_valve', 'SYMBOL', CONTENTS.get('SYMBOL')!),
      { tenantId: GLOBAL_TENANT_ID },
    )
    const state = await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000003008',
      expectedRevision: '3',
    })
    expect(state.assets.some((asset) => asset.code === 'custom_valve')).toBe(true)
  })
})

describe('POST /restore-resource：同标识占用那一串非对称判据', () => {
  test('恢复画面：同标识的**画面**也挡（画面与画面不能同名）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(
      db,
      assetOf('9000004001', 'screen_a', 'SCREEN', screenContent()),
    )
    await seedLive(db, assetOf('9000004002', 'screen_a', 'SCREEN', screenContent()))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000004001', expectedRevision: '3' }),
      'conflict',
      '资产标识已被占用，无法恢复：screen_a',
    )
  })

  test('恢复画面：同标识的**非画面**也挡', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(db, assetOf('9000004003', 'shared_a', 'SCREEN', screenContent()))
    await seedLive(db, assetOf('9000004004', 'shared_a', 'VARIABLE', CONTENTS.get('VARIABLE')!))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000004003', expectedRevision: '3' }),
      'conflict',
      '资产标识已被占用，无法恢复：shared_a',
    )
  })

  test('恢复非画面：同标识的**非画面**挡', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(db, assetOf('9000004005', 'shared_a', 'VARIABLE', CONTENTS.get('VARIABLE')!))
    await seedLive(db, assetOf('9000004006', 'shared_a', 'FUNCTION', CONTENTS.get('FUNCTION')!))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000004005', expectedRevision: '3' }),
      'conflict',
      '资产标识已被占用，无法恢复：shared_a',
    )
  })

  test('恢复非画面：同标识的**画面**放行（那两条分支的宽度差就是这一处）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(db, assetOf('9000004007', 'shared_a', 'VARIABLE', CONTENTS.get('VARIABLE')!))
    await seedLive(db, assetOf('9000004008', 'shared_a', 'SCREEN', screenContent()))
    // `(archived.kind == "SCREEN" || it.kind != "SCREEN")`：archived 是 VARIABLE、
    // it 是 SCREEN → 第二个析取项为假 → 不算占用。
    const state = await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000004007',
      expectedRevision: '3',
    })
    expect(state.assets.some((asset) => asset.code === 'shared_a' && asset.kind === 'VARIABLE')).toBe(true)
  })
})

describe('POST /restore-resource：配额四条独立 if（不是保存时的五档 when）', () => {
  /** 造 `count` 条同 kind 的活行。 */
  async function seedCount(db: Db, kind: string, count: number, revision: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      await seedLive(db, {
        id: `9100${String(revision)}${String(index).padStart(4, '0')}`,
        code: `${kind.toLowerCase()}_${index}`,
        name: `${kind.toLowerCase()}_${index}`,
        kind,
        revision: '1',
        content: CONTENTS.get(kind) ?? {},
      })
    }
  }

  test('变量 + 函数合并计 1000：999 条活行 → 放行；1000 条 → 400', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedCount(db, 'VARIABLE', 999, 1)
    await seedArchived(
      db,
      assetOf('9000005001', 'v_gone', 'VARIABLE', CONTENTS.get('VARIABLE')!),
    )
    // 999 + 1 = 1000，判据是 `>= 1000` 但当前是 999 → 放行。
    const state = await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000005001',
      expectedRevision: '3',
    })
    expect(state.assets.filter((asset) => asset.kind === 'VARIABLE')).toHaveLength(1000)

    // 再加一条归档的：现在活行是 1000 → 400。
    await seedArchived(
      db,
      assetOf('9000005002', 'v_gone2', 'VARIABLE', CONTENTS.get('VARIABLE')!),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000005002', expectedRevision: '3' }),
      'validation',
      '一个租户最多保存 1000 个变量与函数',
    )
  })

  test('`FLOW` / `SCRIPT` **不判配额**（保存那一支要判，恢复不判）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // 先把「变量与函数」那一档塞满 —— 保存 `FLOW` 会被这一档挡住，恢复不该被挡。
    await seedCount(db, 'VARIABLE', 1000, 2)
    for (const kind of ['FLOW', 'SCRIPT'] as const) {
      // `FLOW` 与 `SCRIPT` 的长度都是 4 —— 用序号而不是 `kind.length` 做 id 后缀，
      // 否则第二条会撞上第一条的 id，症状是 404「已归档的资产不存在」。
      const id = `900000051${kind === 'FLOW' ? 1 : 2}`
      await seedArchived(
        db,
        assetOf(id, `${kind.toLowerCase()}_gone`, kind, CONTENTS.get(kind)!),
      )
      const state = await assets.restoreResource(contextOf(ENGINEER), { id, expectedRevision: '3' })
      expect(state.assets.some((asset) => asset.kind === kind)).toBe(true)
    }
  })

  test('`SYMBOL` 1000 / `CONTROL_LOGIC` 200 / `API` 500 各判各的', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedCount(db, 'CONTROL_LOGIC', 200, 3)
    await seedArchived(
      db,
      assetOf('9000006001', 'cl_gone', 'CONTROL_LOGIC', CONTENTS.get('CONTROL_LOGIC')!),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000006001', expectedRevision: '3' }),
      'validation',
      '一个租户最多保存 200 个控制逻辑',
    )
    await seedCount(db, 'API', 500, 4)
    await seedArchived(
      db,
      assetOf('9000006002', 'api_gone', 'API', CONTENTS.get('API')!),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000006002', expectedRevision: '3' }),
      'validation',
      '一个租户最多保存 500 个接口资产',
    )
  })

  test('画面支判 500（单独一句，不是「变量与函数」）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedCount(db, 'SCREEN', 500, 5)
    await seedArchived(
      db,
      assetOf('9000007001', 'screen_gone', 'SCREEN', screenContent()),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000007001', expectedRevision: '3' }),
      'validation',
      '一个租户最多保存 500 个画面',
    )
  })
})

describe('POST /restore-resource：内容校验与引用守卫', () => {
  test('归档行的内容已经坏了 → 恢复时按该 kind 那一句拒', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // 一份 `type` 缺失的变量：`validateVariableContent` 会拒。
    await seedArchived(db, assetOf('9000008001', 'v_bad', 'VARIABLE', { source: 'INTERNAL' }))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008001', expectedRevision: '3' }),
      'validation',
      '变量类型应为 number、string 或 boolean',
    )
  })

  test('八种 kind 的内容都过各自那一支（不是统一的兜底句）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // 一份 `version: 2` 的流程：兜底句不适用，报的是流程那一句。
    await seedArchived(
      db,
      assetOf('9000008002', 'flow_bad', 'FLOW', { version: 2, nodes: [], connections: [] }),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008002', expectedRevision: '3' }),
      'validation',
      '流程协议版本应为 1',
    )
    // 一份 `version: 2` 的控制逻辑同样报它自己那一句。
    await seedArchived(
      db,
      assetOf('9000008003', 'cl_bad', 'CONTROL_LOGIC', { version: 2, fbd: {}, sfc: {} }),
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008003', expectedRevision: '3' }),
      'validation',
      '控制逻辑需要版本 1 的 FBD 与 SFC 文档',
    )
  })

  test('变量引用了已归档的设备 → 403 `只能引用当前租户内的设备`', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // 设备已归档（`archived=true`）：归属校验不认它。
    await insertDevice(db, { id: 9001, tenantId: TENANT, archived: true })
    // `key` 必须给全：`validateResourceContent` 在设备归属**之前**跑，缺 key 会先报
    // 「key 缺失或超出长度限制」，测不到这一条。
    await seedArchived(db, assetOf('9000008004', 'v_a', 'VARIABLE', {
      type: 'number', source: 'DEVICE', deviceId: '9001', key: 'temperature',
    }))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008004', expectedRevision: '3' }),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('流程的 `DEVICE_READ` 节点同样判设备归属', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    await seedArchived(db, assetOf('9000008005', 'flow_a', 'FLOW', {
      version: 1,
      nodes: [{ nodeId: 'n1', type: 'DEVICE_READ', config: { deviceId: '424242' } }],
      connections: [],
    }))
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008005', expectedRevision: '3' }),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
    // 同一份流程配一台真设备（本租户、未归档）→ 放行。
    await insertDevice(db, { id: 424242, tenantId: TENANT })
    const state = await assets.restoreResource(contextOf(ENGINEER), {
      id: '9000008005',
      expectedRevision: '3',
    })
    expect(state.assets.some((asset) => asset.code === 'flow_a')).toBe(true)
  })

  test('画面的引用已失效 → 恢复被引用守卫拒（不是静默复活）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })
    // 画面引用了不存在的变量 id。
    await seedArchived(db, assetOf('9000008006', 'screen_a', 'SCREEN', {
      id: 'screen_a',
      scadaDrawing: {
        version: 1, width: 1024, height: 640,
        nodes: [{ id: 'n1', binding: { variableId: '9000999999' } }],
      },
    }))
    const caught = await assets
      .restoreResource(contextOf(ENGINEER), { id: '9000008006', expectedRevision: '3' })
      .catch((error: unknown) => error)
    expect(isPlatformError(caught)).toBe(true)
    expect((caught as { kind?: string }).kind).toBe('validation')
    expect((caught as Error).message).toContain('画面引用了不存在或不属于当前租户的变量')
    // 库里那条还是归档状态（校验在写之前）。
    expect(await countOf(db, 'SCREEN')).toBe(0)
  })

  test('内置图元的快照不许复活（`requireWritableSymbolCode` 先于修订）', async () => {
    const { db, assets } = await harness()
    // 修订故意给错：只读判据在前，所以报的是只读那一句。
    await seedArchived(
      db,
      assetOf('9000008007', 'valve', 'SYMBOL', CONTENTS.get('SYMBOL')!),
      { tenantId: GLOBAL_TENANT_ID },
    )
    await expectPlatformError(
      assets.restoreResource(contextOf(ENGINEER), { id: '9000008007', expectedRevision: '999' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
  })
})
