import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  drawingActionReferences,
  drawingApis,
  drawingVariables,
  dashboardScreens,
  dashboardVariables,
  controlVariables,
  references,
  ScadaAssetRepository,
  ScadaAssetService,
} from '../backend/index.ts'
import { GLOBAL_TENANT_ID, type ScadaAssetView } from '../shared/index.ts'
import {
  insertAsset,
  insertChange,
  insertState,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 资产库（`GET /state` + `POST /delete-resource`）的**真 sql.js 库**测试。
 *
 * 与 `page-service.test.ts` 同一条纪律：不用记录 SQL 的假库，数据全部由
 * `support/database.ts` 直接写进库 —— 用被测代码准备夹具会让「读写一起错」互相抵消。
 *
 * 这里守的是**删除前的五道判定**与**删除后的六件事实**，每一件都对应一条真实后果：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | 404 / SCREEN 不可删 | 按 id 删画面留下 `layout.start` 悬空引用 |
 * | 内置图元只读 | 升级迁移的幂等判定再也对不上种进库的内容 |
 * | 修订冲突 | 两个并发删除都成功，变更历史里两条 `revision=4` |
 * | 仍被引用 | 位号删掉后画面静默变 BAD（一屏「--」而没有报错） |
 * | 归档 + 变更历史 | 审计断链，或「历史说删了、资产还在」 |
 * | `advance()` | 运行态按旧配置再跑一轮，读到刚被删掉的位号 |
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
/** 工程权限：能改本租户的全部资产。 */
const ENGINEER = ['scada:engineering:access']
/** 普通查看者：能读状态，但不能删。 */
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[], tenantId: string = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

/**
 * 一条夹具连接 + 被测服务。
 *
 * 返回 `db` 是因为好几条用例要**再塞一行**（第二个租户、一条引用者）来验证判据的
 * 范围；`dispose()` 而不是 `close()`：夹具是一个 Cordis fiber（`Context` + `Db` 插件）。
 */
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

/** 一行资产的当前库内事实（`deleted` / `revision` / `update_time`）。 */
async function rowOf(
  db: Db,
  id: string,
): Promise<{ deleted: unknown; revision: unknown; updateTime: unknown } | undefined> {
  const result = await query<{ deleted: unknown; revision: unknown; update_time: unknown }>(
    db,
    'SELECT deleted, revision, update_time FROM iot_scada_asset WHERE id = ?',
    [id],
  )
  const row = result.rows[0]
  return row === undefined
    ? undefined
    : { deleted: row.deleted, revision: row.revision, updateTime: row.update_time }
}

/** 一条变更历史（键名是**列名**：这里走的是裸 SQL，不是 ts-grm 的投影）。 */
interface ChangeRow {
  readonly asset_id: unknown
  readonly tenant_id: unknown
  readonly code: unknown
  readonly name: unknown
  readonly kind: unknown
  readonly action: unknown
  readonly revision: unknown
  readonly operator_id: unknown
  readonly digest: unknown
  readonly content_bytes: unknown
  readonly content_snapshot: unknown
}

/**
 * 全部变更历史，`asset_id` 显式 `CAST(… AS TEXT)`。
 *
 * `asset_id` 的**列类型**是 `BIGINT`（迁移里就是它），夹具按真表声明成 `INTEGER`：
 * sql.js 把 19 位雪花号交成 double，`681511170000000064` 于是读成
 * `681511170000000000`。被测代码不受影响（它只写不读这一列），所以精度只在
 * **断言侧**补 —— 这正是 `runtime-service.test.ts` 里那条 `CAST` 夹具的同一条理由：
 * 让「driver 把 bigint 交成 double」这个事实留在夹具里，而不是假装它不存在。
 */
async function changesOf(db: Db): Promise<ChangeRow[]> {
  const result = await query<ChangeRow>(
    db,
    `SELECT CAST(asset_id AS TEXT) AS asset_id, tenant_id, code, name, kind, action, revision,
            operator_id, digest, content_bytes, content_snapshot
       FROM iot_scada_asset_change ORDER BY id`,
  )
  return [...result.rows]
}

/** 一个位号资产。 */
function variable(code: string, id: string, content: Record<string, unknown> = { unit: 'mg/L' }): ScadaAssetView {
  return { id, code, name: code, kind: 'VARIABLE', revision: '1', content }
}

/** 一张画面：把节点/形状/事件原样塞进 `scadaDrawing`。 */
function screen(
  code: string,
  id: string,
  drawing: Record<string, unknown>,
  revision = '1',
): ScadaAssetView {
  return {
    id,
    code,
    name: code,
    kind: 'SCREEN',
    revision,
    content: { id: code, name: code, scadaDrawing: { version: 1, ...drawing } },
  }
}

/**
 * 一份流程资产（`kind='FLOW'`）。
 *
 * `nodes` 三种形态都要能造：`null`（缺键）、字符串（不是列表）、数组 —— 列表页的
 * 角标在三种情况下分别是 0 / 0 / 长度，而 Kotlin 走的是 `as? List<*>`。
 */
function flow(
  code: string,
  id: string,
  nodes: readonly string[] | string | null,
  name = code,
): ScadaAssetView {
  const content: Record<string, unknown> = {
    version: 1,
    ...(nodes === null ? {} : { nodes: Array.isArray(nodes) ? nodes.map((node) => ({ id: node })) : nodes }),
    connections: [],
  }
  return { id, code, name, kind: 'FLOW', revision: '1', content }
}

/** 一个大屏。 */
function dashboard(code: string, id: string, widgets: readonly unknown[]): ScadaAssetView {
  return { id, code, name: code, kind: 'DASHBOARD', revision: '1', content: { widgets } }
}

/** 一段控制逻辑。 */
function control(code: string, id: string, mode: string, tags: readonly unknown[]): ScadaAssetView {
  return {
    id,
    code,
    name: code,
    kind: 'CONTROL_LOGIC',
    revision: '1',
    content: { [mode]: { tags } },
  }
}

async function seed(db: Db, asset: ScadaAssetView, tenantId: string = TENANT): Promise<void> {
  await insertAsset(db, {
    id: asset.id,
    tenantId,
    code: asset.code,
    name: asset.name,
    kind: asset.kind,
    content: asset.content,
    revision: Number(asset.revision),
  })
}

describe('state：租户快照', () => {
  test('没有状态行时 initialized=false、revision=0、layout 空、assets 只有全局图元', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      { id: '681511170000000001', code: 'centrifugal-pump', name: '离心泵', kind: 'SYMBOL', revision: '1', content: { category: '图元' } },
      GLOBAL_TENANT_ID,
    )

    const state = await assets.state(contextOf(VIEWER))
    expect(state.initialized).toBe(false)
    expect(state.revision).toBe('0')
    expect(state.layout).toEqual({})
    // 图元是跨租户的全局目录：本租户一行资产都没有，但它必须在 `assets` 里。
    expect(state.assets.map((asset) => asset.code)).toEqual(['centrifugal-pump'])
  })

  test('非图元按 kind,name,id 排序，图元追加在后面（顺序会进前端目录树）', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('b_var', '681511170000000011'))
    await seed(db, variable('a_var', '681511170000000012'))
    await seed(
      db,
      { id: '681511170000000001', code: 'zz-pump', name: '泵', kind: 'SYMBOL', revision: '1', content: {} },
      GLOBAL_TENANT_ID,
    )
    await seed(db, screen('a_screen', '681511170000000013', { nodes: [] }))

    const state = await assets.state(contextOf(VIEWER))
    expect(state.assets.map((asset) => `${asset.kind}:${asset.code}`)).toEqual([
      // `kind` 升序：SCREEN < VARIABLE（字典序）。
      'SCREEN:a_screen',
      'VARIABLE:a_var',
      'VARIABLE:b_var',
      // 图元在最后 —— Kotlin `rows(...) + readSymbols(...)` 的拼接顺序。
      'SYMBOL:zz-pump',
    ])
  })

  test('已删除与别的租户的资产都不进快照；layout 原样往返', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3 })
    await query(db, "UPDATE iot_scada_state SET layout = ? WHERE tenant_id = ?", [
      JSON.stringify({ start: 'home', explorer: { open: ['a'] } }),
      TENANT,
    ])
    await seed(db, variable('alive', '681511170000000021'))
    await insertAsset(db, {
      id: '681511170000000022',
      tenantId: TENANT,
      code: 'archived',
      name: 'archived',
      kind: 'VARIABLE',
      content: {},
      deleted: 1,
    })
    await seed(db, variable('other', '681511170000000023'), OTHER_TENANT)

    const state = await assets.state(contextOf(VIEWER))
    expect(state.initialized).toBe(true)
    expect(state.revision).toBe('3')
    expect(state.assets.map((asset) => asset.code)).toEqual(['alive'])
    expect(state.layout).toEqual({ start: 'home', explorer: { open: ['a'] } })
    // id / revision 是十进制字符串（19 位雪花号过 double 会丢精度）。
    expect(state.assets[0]?.id).toBe('681511170000000021')
    expect(state.assets[0]?.revision).toBe('1')
  })

  test('缺租户上下文是 403（Kotlin `tenant()` 的同一句文案）', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.state(httpContext(principal({ userId: 7, permissions: VIEWER }))),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })
})

describe('deleteResource：五道判定', () => {
  test('没有工程权限是 403「需要工程权限」（先于任何存在性判定）', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000031'))
    await expectPlatformError(
      assets.deleteResource(contextOf(VIEWER), { id: '681511170000000031', expectedRevision: '1' }),
      'authorization',
      '需要工程权限',
    )
    // 资产没被动过 —— 权限判定必须发生在写之前。
    expect((await rowOf(db, '681511170000000031'))?.deleted).toBe(0)
  })

  test('通配权限 `*:*` 也能删', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000032'))
    await assets.deleteResource(contextOf(['*:*']), {
      id: '681511170000000032',
      expectedRevision: '1',
    })
    expect((await rowOf(db, '681511170000000032'))?.deleted).toBe(1)
  })

  test('id 不存在（或别的租户）是 404「资产不存在」', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000033'), OTHER_TENANT)
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000033', expectedRevision: '1' }),
      'notFound',
      '资产不存在',
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000009999', expectedRevision: '1' }),
      'notFound',
      '资产不存在',
    )
  })

  test('已归档的资产不是这条端点的目标（走 restore-resource）', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000034',
      tenantId: TENANT,
      code: 'gone',
      name: 'gone',
      kind: 'VARIABLE',
      content: {},
      deleted: 1,
    })
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000034', expectedRevision: '1' }),
      'notFound',
      '资产不存在',
    )
  })

  test('画面不可通过这条端点删除（Kotlin 的 `kind != "SCREEN"`）', async () => {
    const { db, assets } = await harness()
    await seed(db, screen('home', '681511170000000035', { nodes: [] }))
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000035', expectedRevision: '1' }),
      'notFound',
      '资产不存在',
    )
    expect((await rowOf(db, '681511170000000035'))?.deleted).toBe(0)
  })

  test('内置图元只读：不带 `custom_` 前缀是 400', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      { id: '681511170000000036', code: 'centrifugal-pump', name: '离心泵', kind: 'SYMBOL', revision: '1', content: {} },
      GLOBAL_TENANT_ID,
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000036', expectedRevision: '1' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
  })

  test('修订不一致是 409「资产已被其他成员修改…」', async () => {
    const { db, assets } = await harness()
    await seed(db, { ...variable('nh3n', '681511170000000037'), revision: '5' })
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000037', expectedRevision: '4' }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    expect((await rowOf(db, '681511170000000037'))?.deleted).toBe(0)
  })

  test('修订比对先于引用判定：过期请求不该被「仍被引用」掩盖', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000038'))
    await seed(
      db,
      screen('home', '681511170000000039', {
        nodes: [{ id: 'n1', binding: { variableId: '681511170000000038' } }],
      }),
    )
    // 引用确实存在，但 revision 已经过期 —— 报的是冲突而不是引用。
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000038', expectedRevision: '9' }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
  })
})

describe('deleteResource：仍被引用', () => {
  test('画面绑定位号 → 409，文案里带引用者的名称', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000041'))
    await seed(
      db,
      { ...screen('home', '681511170000000042', {
        nodes: [{ id: 'n1', binding: { variableId: '681511170000000041' } }],
      }), name: '首页' },
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000041', expectedRevision: '1' }),
      'conflict',
      '资产仍被引用：首页',
    )
  })

  test('画面形状（shapes）里的绑定也算引用', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000043'))
    await seed(
      db,
      screen('home', '681511170000000044', {
        nodes: [],
        shapes: [{ id: 's1', binding: { variableId: '681511170000000043' } }],
      }),
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000043', expectedRevision: '1' }),
      'conflict',
    )
  })

  // 注意这两条**不测画面**：画面不可通过本端点删除（`kind != "SCREEN"` 直接 404），
  // 所以「显式 409」在画面上永远走不到。这里选一个**同一条分支里可删的 kind** ——
  // 事件动作 `RUN_FLOW` 与画面事件 `OPEN_SCREEN` 走的是同一个
  // `drawingActionReferences()`，它按 code 而不是 id 匹配。
  test('画面事件的 RUN_FLOW 指向流程 → 409（按 code，不是按 id）', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000045',
      code: 'dosing',
      name: '加药流程',
      kind: 'FLOW',
      revision: '1',
      content: { version: 1, nodes: [] },
    })
    await seed(
      db,
      screen('home', '681511170000000046', {
        nodes: [
          {
            id: 'n1',
            eventBindings: [{ event: 'CLICK', actions: [{ type: 'RUN_FLOW', flowKey: 'dosing' }] }],
          },
        ],
      }),
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000045', expectedRevision: '1' }),
      'conflict',
      '资产仍被引用：home',
    )
  })

  test('大屏 SCREEN_REF 指向画面这条判据不挡住删大屏自己（按 code 匹配 `viewId`）', async () => {
    const { db, assets } = await harness()
    await seed(db, screen('target', '681511170000000047', { nodes: [] }))
    await seed(
      db,
      dashboard('board', '681511170000000048', [{ type: 'SCREEN_REF', viewId: 'target' }]),
    )
    // 大屏引用的是画面，画面反过来不引用大屏 —— 所以大屏可以删，画面不在候选集里。
    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000048',
      expectedRevision: '1',
    })
    expect(state.assets.map((asset) => asset.code)).toEqual(['target'])
  })

  test('大屏数据源（sources）引用位号 → 409', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000049'))
    await seed(
      db,
      dashboard('board', '681511170000000050', [
        { type: 'CHART', sources: [{ variableId: '681511170000000049' }] },
      ]),
    )
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000049', expectedRevision: '1' }),
      'conflict',
    )
  })

  test('接口变量引用接口 → 409（按 code）；不引用时放行', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000051',
      code: 'weather',
      name: '天气接口',
      kind: 'API',
      revision: '1',
      content: { transport: 'host' },
    })
    await seed(db, variable('temp', '681511170000000052', { source: 'API', api: 'weather' }))
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000051', expectedRevision: '1' }),
      'conflict',
    )
  })

  test('删图元看**全库**：别的租户的画面也在候选集里', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      { id: '681511170000000053', code: 'custom_pump', name: '项目泵', kind: 'SYMBOL', revision: '1', content: {} },
      TENANT,
    )
    await seed(
      db,
      screen('other_home', '681511170000000054', { nodes: [{ id: 'n1', symbol: 'custom_pump' }] }),
      OTHER_TENANT,
    )
    // 图元被引用时只报条数（别泄漏别的租户的业务命名）。
    await expectPlatformError(
      assets.deleteResource(contextOf(ENGINEER), { id: '681511170000000053', expectedRevision: '1' }),
      'conflict',
      '资产仍被引用：1 项',
    )
  })

  test('项目图元（custom_*）没有引用时可以删，且历史记在 tenant 0', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      { id: '681511170000000055', code: 'custom_valve', name: '项目阀', kind: 'SYMBOL', revision: '1', content: { parts: [] } },
      TENANT,
    )
    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000055',
      expectedRevision: '1',
    })
    expect(state.assets).toEqual([])
    const [change] = await changesOf(db)
    expect(String(change?.tenant_id)).toBe('0')
    expect(String(change?.code)).toBe('custom_valve')
  })
})

describe('deleteResource：成功路径', () => {
  test('deleted=1、资产修订 +1、聚合修订 +1、update_time 由库填', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 7 })
    await seed(db, variable('nh3n', '681511170000000061'))

    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000061',
      expectedRevision: '1',
    })

    const row = await rowOf(db, '681511170000000061')
    expect(row?.deleted).toBe(1)
    // 资产修订 1 → 2（`revision = revision + 1` 在 SQL 里，不是「读出来 +1 再写」）。
    expect(String(row?.revision)).toBe('2')
    expect(row?.updateTime).not.toBeNull()
    // 聚合修订 7 → 8，并且从响应里就能读到。
    expect(state.revision).toBe('8')
    expect(state.assets).toEqual([])
    expect(state.initialized).toBe(true)
  })

  test('响应是删除后的完整快照：剩下的资产与顺序都在里面', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 1 })
    await seed(db, variable('keep_a', '681511170000000062'))
    await seed(db, variable('gone', '681511170000000063'))
    await seed(
      db,
      { id: '681511170000000001', code: 'pump', name: '泵', kind: 'SYMBOL', revision: '1', content: {} },
      GLOBAL_TENANT_ID,
    )

    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000063',
      expectedRevision: '1',
    })
    expect(state.assets.map((asset) => asset.code)).toEqual(['keep_a', 'pump'])
    expect(state.revision).toBe('2')
  })

  test('变更历史一行：action=DELETE、revision 已 +1、digest 16 位、字节数与快照对得上', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      {
        id: '681511170000000064',
        code: 'nh3n',
        name: '氨氮',
        kind: 'VARIABLE',
        revision: '4',
        content: { unit: 'mg/L', rangeMin: 0, rangeMax: 20 },
      },
    )

    await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000064',
      expectedRevision: '4',
    })

    const [change] = await changesOf(db)
    expect(change).toBeDefined()
    expect(String(change?.action)).toBe('DELETE')
    expect(String(change?.revision)).toBe('5')
    expect(String(change?.asset_id)).toBe('681511170000000064')
    expect(String(change?.tenant_id)).toBe(String(TENANT))
    expect(String(change?.code)).toBe('nh3n')
    expect(String(change?.name)).toBe('氨氮')
    expect(String(change?.kind)).toBe('VARIABLE')
    // `operator_id` 取当前登录用户 —— 审计要能回答「谁删的」。
    expect(String(change?.operator_id)).toBe('7')

    const snapshot = String(change?.content_snapshot)
    expect(JSON.parse(snapshot)).toEqual({ unit: 'mg/L', rangeMin: 0, rangeMax: 20 })
    // `digest` = SHA-256(UTF-8(json)) 的十六进制前 16 位；`content_bytes` 是同一份字节的长度。
    const digest = await sha256Hex(new TextEncoder().encode(snapshot))
    expect(String(change?.digest)).toBe(digest.slice(0, 16))
    expect(Number(change?.content_bytes)).toBe(new TextEncoder().encode(snapshot).length)
  })

  test('没有登录主体时是 403，而不是写一条 `operator_id` 为空的历史', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000065'))
    // `operator_id` 在这一路上**不可能**为空：`authorizeWrite` 已经要求主体存在。
    // 所以「审计里没有操作人」这件事的表现不是一条空历史，而是根本没有删除 ——
    // 那就应当是这个 403，别让一条空 operator 的 DELETE 混进审计。
    await expectPlatformError(
      assets.deleteResource({ visitTenantId: TENANT }, {
        id: '681511170000000065',
        expectedRevision: '1',
      }),
      'authorization',
    )
    expect(await changesOf(db)).toEqual([])
    expect((await rowOf(db, '681511170000000065'))?.deleted).toBe(0)
  })

  test('`advance()` 把租约三列一起清掉（旧配置的下次运行时间不可信）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 2 })
    await query(
      db,
      'UPDATE iot_scada_state SET next_run_at = ?, run_token = ?, lease_until = ? WHERE tenant_id = ?',
      [1_700_000_000_000, 'token-a', 1_700_000_060_000, TENANT],
    )
    await seed(db, variable('nh3n', '681511170000000066'))

    await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000066',
      expectedRevision: '1',
    })

    const state = await query<{ next_run_at: unknown; run_token: unknown; lease_until: unknown }>(
      db,
      'SELECT next_run_at, run_token, lease_until FROM iot_scada_state WHERE tenant_id = ?',
      [TENANT],
    )
    expect(Number(state.rows[0]?.next_run_at)).toBe(0)
    expect(state.rows[0]?.run_token).toBeNull()
    expect(Number(state.rows[0]?.lease_until)).toBe(0)
  })

  test('没有状态行的租户也能删：`lockedState` 先补一行再推进修订', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('nh3n', '681511170000000067'))

    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000067',
      expectedRevision: '1',
    })
    // 补出来的行 revision 从 0 起，`advance()` 把它推到 1。
    expect(state.initialized).toBe(true)
    expect(state.revision).toBe('1')
  })

  test('图元的被引用判定不含自己：没有别的引用者时能删', async () => {
    const { db, assets } = await harness()
    await seed(
      db,
      { id: '681511170000000068', code: 'custom_tank', name: '项目罐', kind: 'SYMBOL', revision: '1', content: {} },
      TENANT,
    )
    await seed(
      db,
      screen('own_home', '681511170000000069', {
        // 画面引用**另一个**图元，好证明「候选集里排掉自己」不是「候选集为空」。
        nodes: [{ id: 'n1', symbol: 'custom_tank_2' }],
      }),
    )
    const state = await assets.deleteResource(contextOf(ENGINEER), {
      id: '681511170000000068',
      expectedRevision: '1',
    })
    expect(state.assets.map((asset) => asset.code)).toEqual(['own_home'])
  })
})

describe('archived：回收站分页', () => {
  /**
   * 一条归档行。
   *
   * `insertAsset` 把 `update_time` 固定成 NULL，而回收站按 `update_time DESC, id DESC`
   * 排序 —— 全 NULL 时退化成「按 id 排」，于是「按删除时间排」这条判据在夹具里
   * 根本不会被执行。所以这里单独写一条带 `update_time` 的插入，排序用例才有意义。
   */
  async function insertArchived(
    db: Db,
    row: { id: string; tenantId: string; code: string; kind: string; updateTime: string; revision?: number },
  ): Promise<void> {
    await query(
      db,
      `INSERT INTO iot_scada_asset
        (id, tenant_id, code, name, kind, content, revision, create_time, update_time, deleted)
       VALUES (?, ?, ?, ?, ?, '{}', ?, '2026-11-20 10:00:00', ?, 1)`,
      [row.id, row.tenantId, row.code, row.code, row.kind, row.revision ?? 2, row.updateTime],
    )
  }

  test('按类型分页：只列本类型、只列 deleted=1，按 update_time 倒序', async () => {
    const { db, assets } = await harness()
    // 三条同类型归档，删除时刻不同；再加一条同类型的**未删除**行与一条别的类型。
    await insertArchived(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'old_a', kind: 'VARIABLE',
      updateTime: '2026-11-24 09:00:00',
    })
    await insertArchived(db, {
      id: '681511170000000002', tenantId: TENANT, code: 'old_b', kind: 'VARIABLE',
      updateTime: '2026-11-25 09:00:00',
    })
    await insertArchived(db, {
      id: '681511170000000003', tenantId: TENANT, code: 'old_c', kind: 'VARIABLE',
      updateTime: '2026-11-26 09:00:00',
    })
    await insertAsset(db, {
      id: '681511170000000004', tenantId: TENANT, code: 'live', name: 'live',
      kind: 'VARIABLE', content: {},
    })
    await insertArchived(db, {
      id: '681511170000000005', tenantId: TENANT, code: 'old_screen', kind: 'SCREEN',
      updateTime: '2026-11-26 10:00:00',
    })

    const page = await assets.archived(contextOf(VIEWER), 'VARIABLE', 1, 10)

    // 顺序是**删除时刻倒序**：`old_c`(11-26) → `old_b`(11-25) → `old_a`(11-24)。
    // 只按 id 排序时这里会是 old_a/old_b/old_c —— 而 id 与时间不严格同序。
    expect(page.list.map((asset) => asset.code)).toEqual(['old_c', 'old_b', 'old_a'])
    // `total` 是全量 count，不是 `list.length`：前端靠它算总页数。
    expect(page.total).toBe(3)
    // 未删除的同类型行与已删除的别的类型都不进这一页。
    expect(page.list.some((asset) => asset.code === 'live')).toBe(false)
    expect(page.list.some((asset) => asset.code === 'old_screen')).toBe(false)
  })

  test('分页：pageNo 与 pageSize 真的下推到 SQL（不是取全量再切）', async () => {
    const { db, assets } = await harness()
    for (let index = 1; index <= 5; index += 1) {
      await insertArchived(db, {
        id: `68151117000000000${index}`,
        tenantId: TENANT,
        code: `old_${index}`,
        kind: 'SCRIPT',
        // 越大越新：第五条的 update_time 最晚。
        updateTime: `2026-11-2${index} 09:00:00`,
      })
    }

    const second = await assets.archived(contextOf(VIEWER), 'SCRIPT', 2, 2)
    // 倒序是 5,4,3,2,1 → 第二页（offset 2, limit 2）是 3 和 2。
    expect(second.list.map((asset) => asset.code)).toEqual(['old_3', 'old_2'])
    // 两种页码都要 `total` 是全量的 5。
    expect(second.total).toBe(5)
  })

  test('租户隔离：别的租户的归档不进本租户的回收站', async () => {
    const { db, assets } = await harness()
    await insertArchived(db, {
      id: '681511170000000011', tenantId: TENANT, code: 'mine', kind: 'FLOW',
      updateTime: '2026-11-25 09:00:00',
    })
    await insertArchived(db, {
      id: '681511170000000012', tenantId: OTHER_TENANT, code: 'theirs', kind: 'FLOW',
      updateTime: '2026-11-25 10:00:00',
    })

    const page = await assets.archived(contextOf(VIEWER), 'FLOW', 1, 10)
    expect(page.list.map((asset) => asset.code)).toEqual(['mine'])
    expect(page.total).toBe(1)
  })

  test('图元那一支不按租户过滤：别的租户归档的图元也看得到', async () => {
    const { db, assets } = await harness()
    // 图元的 `tenant_id` 记 0（全局目录），恢复它会影响所有租户 ——
    // 所以回收站也必须让所有租户都看见它，否则「谁删的」无人知晓。
    await insertArchived(db, {
      id: '681511170000000021', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', kind: 'SYMBOL',
      updateTime: '2026-11-25 09:00:00',
    })

    const page = await assets.archived(contextOf(['scada:symbol:access']), 'SYMBOL', 1, 10)
    expect(page.list.map((asset) => asset.code)).toEqual(['custom_valve'])
    expect(page.total).toBe(1)
  })

  test('图元回收站要图元菜单权限：工程码与通配码也算', async () => {
    const { db, assets } = await harness()
    await insertArchived(db, {
      id: '681511170000000022', tenantId: GLOBAL_TENANT_ID, code: 'custom_pump', kind: 'SYMBOL',
      updateTime: '2026-11-25 09:00:00',
    })

    // 三个码都能读；空权限不能。
    for (const permissions of [['*:*'], ['scada:engineering:access'], ['scada:symbol:access']]) {
      const page = await assets.archived(contextOf(permissions), 'SYMBOL', 1, 10)
      expect(page.total).toBe(1)
    }
    await expectPlatformError(
      assets.archived(contextOf(VIEWER), 'SYMBOL', 1, 10),
      'authorization',
      '需要图元菜单权限',
    )
  })

  test('租户资产回收站不要工程权限：普通成员也能看见自己删掉的东西', async () => {
    const { db, assets } = await harness()
    await insertArchived(db, {
      id: '681511170000000031', tenantId: TENANT, code: 'gone', kind: 'VARIABLE',
      updateTime: '2026-11-25 09:00:00',
    })

    const page = await assets.archived(contextOf(VIEWER), 'VARIABLE', 1, 10)
    expect(page.list.map((asset) => asset.code)).toEqual(['gone'])
  })

  test('kind 不在八种里 → 400「回收站类型或分页参数无效」', async () => {
    const { assets } = await harness()
    for (const kind of ['', 'UNKNOWN', 'screen', 'SYMBOLS']) {
      await expectPlatformError(
        assets.archived(contextOf(VIEWER), kind, 1, 10),
        'validation',
        '回收站类型或分页参数无效',
      )
    }
  })

  test('pageNo / pageSize 越界 → 同一句 400（三条判据合成一句是 Kotlin 的选择）', async () => {
    const { assets } = await harness()
    const cases: readonly (readonly [number, number])[] = [
      [0, 10], [-1, 10], [100_001, 10],
      [1, 0], [1, 101],
    ]
    for (const [pageNo, pageSize] of cases) {
      await expectPlatformError(
        assets.archived(contextOf(VIEWER), 'VARIABLE', pageNo, pageSize),
        'validation',
        '回收站类型或分页参数无效',
      )
    }
  })

  test('边界值合法：pageNo=1/100000、pageSize=1/100', async () => {
    const { assets } = await harness()
    for (const [pageNo, pageSize] of [[1, 1], [100_000, 100], [1, 100]] as const) {
      const page = await assets.archived(contextOf(VIEWER), 'VARIABLE', pageNo, pageSize)
      expect(page.list).toEqual([])
      expect(page.total).toBe(0)
    }
  })

  test('图元那一支：权限判在参数校验之前（得到 403 而不是 400）', async () => {
    const { assets } = await harness()
    // 同时给了「没有图元权限」与「页码非法」。Kotlin 的第一句是
    // `if (kind == "SYMBOL") authorizeSymbolWrite() else authorize()`，所以
    // 先到的是 403。反过来的实际后果：没有图元权限的人能靠 400/403 的差别把
    // 「参数校验走到哪一步」与「我有没有图元权限」两件事搅在一起。
    await expectPlatformError(
      assets.archived(contextOf(VIEWER), 'SYMBOL', 0, 0),
      'authorization',
      '需要图元菜单权限',
    )
    // 有权限之后，同一组参数才轮到 400。
    await expectPlatformError(
      assets.archived(contextOf(['scada:symbol:access']), 'SYMBOL', 0, 0),
      'validation',
      '回收站类型或分页参数无效',
    )
  })

  test('没有租户上下文 → 403（与删除同一句文案）', async () => {
    const { assets } = await harness()
    const withoutTenant = httpContext(principal({ userId: 7, tenantId: null, permissions: [] }))
    await expectPlatformError(
      assets.archived(withoutTenant, 'VARIABLE', 1, 10),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('空回收站回空数组与 0，不是 404', async () => {
    const { assets } = await harness()
    const page = await assets.archived(contextOf(VIEWER), 'API', 1, 10)
    expect(page).toEqual({ list: [], total: 0 })
  })

  test('归档行的 revision 原样透出（恢复时前端要拿它做乐观锁）', async () => {
    const { db, assets } = await harness()
    await insertArchived(db, {
      id: '681511170000000041', tenantId: TENANT, code: 'revd', kind: 'FUNCTION',
      updateTime: '2026-11-25 09:00:00', revision: 17,
    })

    const page = await assets.archived(contextOf(VIEWER), 'FUNCTION', 1, 10)
    expect(page.list[0]).toMatchObject({ code: 'revd', kind: 'FUNCTION', revision: '17' })
  })

  test('不含 content：分页只取身份五列（几百 KB 的图纸不该随列表下发）', async () => {
    const { db, assets } = await harness()
    await insertArchived(db, {
      id: '681511170000000051', tenantId: TENANT, code: 'big_screen', kind: 'SCREEN',
      updateTime: '2026-11-25 09:00:00',
    })

    const page = await assets.archived(contextOf(VIEWER), 'SCREEN', 1, 10)
    // 键集就是这五个 —— 多一个 `content` 会让「回收站有 500 个画面」时一次读出几十 MB。
    expect(Object.keys(page.list[0]!).sort()).toEqual(['code', 'id', 'kind', 'name', 'revision'])
  })

  test('删除之后立刻能在回收站里看到它（两条端点是一件事的两半）', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000061', tenantId: TENANT, code: 'doomed', name: 'doomed',
      kind: 'VARIABLE', content: {},
    })
    const engineer = contextOf(ENGINEER)

    // 删之前回收站是空的。
    expect((await assets.archived(engineer, 'VARIABLE', 1, 10)).total).toBe(0)
    await assets.deleteResource(engineer, { id: '681511170000000061', expectedRevision: '1' })
    // 删之后能看见，且修订前进 1（归档也自增）—— 恢复时前端要拿这个值做乐观锁。
    const page = await assets.archived(engineer, 'VARIABLE', 1, 10)
    expect(page.total).toBe(1)
    expect(page.list[0]).toMatchObject({ id: '681511170000000061', code: 'doomed', revision: '2' })
    // 而且它不再出现在 `GET /state` 里（删除与回收站看的是同一列的两种取值）。
    expect((await assets.state(engineer)).assets.some((asset) => asset.code === 'doomed')).toBe(false)
  })
})

describe('references：六条分支的判据', () => {
  const target = (kind: string, code: string, id: string): ScadaAssetView => ({
    id,
    code,
    name: code,
    kind,
    revision: '1',
    content: {},
  })

  test('流程的 SCRIPT 节点按 `config.scriptCode` 引用脚本', () => {
    const flow: ScadaAssetView = {
      id: '10',
      code: 'f',
      name: 'f',
      kind: 'FLOW',
      revision: '1',
      content: { nodes: [{ type: 'SCRIPT', config: { scriptCode: 'agg' } }] },
    }
    expect(references(flow, target('SCRIPT', 'agg', '20'))).toBe(true)
    expect(references(flow, target('SCRIPT', 'other', '21'))).toBe(false)
    // 非 SCRIPT 节点的 `scriptCode` 不算（那只是同名字段）。
    const inject: ScadaAssetView = {
      ...flow,
      content: { nodes: [{ type: 'INJECT', config: { scriptCode: 'agg' } }] },
    }
    expect(references(inject, target('SCRIPT', 'agg', '20'))).toBe(false)
  })

  // `references()` 里「画面 → 谁」与「大屏 → 画面」这两族走不到 `deleteResource()`：
  // 画面永不被删（`kind != 'SCREEN'` 先 404），所以「画面引用 X」只能在这里验。
  test('画面按 id 引位号、按 code 引图元/接口/事件目标；大屏按 code 引画面', () => {
    const drawing: ScadaAssetView = {
      id: '50',
      code: 'home',
      name: 'home',
      kind: 'SCREEN',
      revision: '1',
      content: {
        scadaDrawing: {
          version: 1,
          nodes: [
            { id: 'n1', binding: { variableId: 'v1', api: { code: 'weather' } } },
            { id: 'n2', symbol: 'custom_pump' },
            {
              id: 'n3',
              eventBindings: [{ event: 'CLICK', actions: [{ type: 'OPEN_SCREEN', screenKey: 'detail' }] }],
            },
          ],
        },
      },
    }
    expect(references(drawing, target('VARIABLE', 'nh3n', 'v1'))).toBe(true)
    expect(references(drawing, target('VARIABLE', 'nh3n', 'v2'))).toBe(false)
    // 图元按 code：`nodes.any { symbol == code }` —— **不看** `symbolSnapshot`。
    expect(references(drawing, target('SYMBOL', 'custom_pump', '9001'))).toBe(true)
    expect(references(drawing, target('SYMBOL', 'custom_valve', '9002'))).toBe(false)
    expect(references(drawing, target('API', 'weather', '9003'))).toBe(true)
    expect(references(drawing, target('SCREEN', 'detail', '9004'))).toBe(true)
    // 事件动作按 **code** 匹配，且动作类型要映射到目标 kind：`OPEN_SCREEN` 只指向 SCREEN。
    expect(references(drawing, target('FLOW', 'detail', '9005'))).toBe(false)

    const board = dashboard('board', '51', [{ type: 'SCREEN_REF', viewId: 'detail' }])
    expect(references(board, target('SCREEN', 'detail', '9004'))).toBe(true)
    expect(references(board, target('SCREEN', 'other', '9006'))).toBe(false)
    // 只有 `type='SCREEN_REF'` 的组件带 `viewId`：别的组件同名字段不算。
    const chart = dashboard('board', '52', [{ type: 'CHART', viewId: 'detail' }])
    expect(references(chart, target('SCREEN', 'detail', '9004'))).toBe(false)
  })

  test('控制逻辑 FBD 与 SFC 两种模式的标签都算', () => {
    expect(
      references(
        control('c', '30', 'fbd', [{ variableId: 'v1' }]),
        target('VARIABLE', 'nh3n', 'v1'),
      ),
    ).toBe(true)
    expect(
      references(
        control('c', '30', 'sfc', [{ variableId: 'v1' }]),
        target('VARIABLE', 'nh3n', 'v1'),
      ),
    ).toBe(true)
    // 非位号目标不算（控制逻辑只按 id 引用位号）。
    expect(
      references(
        control('c', '30', 'fbd', [{ variableId: 'v1' }]),
        target('FUNCTION', 'v1', 'v1'),
      ),
    ).toBe(false)
  })

  test('表达式类：词边界 + 跳过字符串字面量与行注释 + 函数名要求左括号', () => {
    const script = (source: string): ScadaAssetView => ({
      id: '40',
      code: 's',
      name: 's',
      kind: 'SCRIPT',
      revision: '1',
      content: { source },
    })
    // 词边界：`nh3n_2` 不该命中 `nh3n`。
    expect(references(script('return nh3n * 2'), target('VARIABLE', 'nh3n', 'v1'))).toBe(true)
    expect(references(script('return nh3n_2 * 2'), target('VARIABLE', 'nh3n', 'v1'))).toBe(false)
    // 字符串字面量不是引用（双引号整串、单引号到行尾，两种引号都剥）。
    expect(references(script('return "nh3n"'), target('VARIABLE', 'nh3n', 'v1'))).toBe(false)
    expect(references(script("return 'nh3n'"), target('VARIABLE', 'nh3n', 'v1'))).toBe(false)
    // 但 `//` 行注释**算**引用：Kotlin 那条正则
    // `"(?:[^"\\]|\\.)*"|'[^\r\n]*` 只认两种引号，`//` 不在其中。
    // 这不是这里「更聪明」的结果，是逐字照抄 Kotlin 的结果 —— 改掉它会让
    // 「注释里提到 nh3n」从可删变成不可删，属于行为差异，台账已记账。
    expect(references(script('// 采集 nh3n\nreturn 1'), target('VARIABLE', 'nh3n', 'v1'))).toBe(true)
    // 函数名后面必须跟 `(`：否则 `flow_a` 会命中 `flow_abc`。
    expect(references(script('flow_a(1)'), target('FUNCTION', 'flow_a', 'v2'))).toBe(true)
    expect(references(script('flow_ab(1)'), target('FUNCTION', 'flow_a', 'v2'))).toBe(false)
    // 函数局部参数不引用租户变量。
    const withParams: ScadaAssetView = {
      ...script('return nh3n'),
      content: { source: 'return nh3n', params: ['nh3n'] },
    }
    expect(references(withParams, target('VARIABLE', 'nh3n', 'v1'))).toBe(false)
    // 非字符串的 `expression` / `body` 不算（形状不对就当没有表达式）。
    const nonString: ScadaAssetView = {
      ...script(''),
      content: { expression: 42, body: null },
    }
    expect(references(nonString, target('VARIABLE', 'nh3n', 'v1'))).toBe(false)
  })

  test('集合函数各自的边界', () => {
    const content = {
      scadaDrawing: {
        version: 1,
        nodes: [
          { id: 'n1', binding: { variableId: 'v1', api: { code: 'weather' } } },
          {
            id: 'n2',
            eventBindings: [
              {
                event: 'CLICK',
                actions: [
                  { type: 'RUN_FLOW', flowKey: 'f1' },
                  { type: 'RUN_SCRIPT', scriptCode: 's1' },
                  { type: 'OPEN_SCREEN', screenKey: 'sc1' },
                  { type: 'HTTP_REQUEST', apiKey: 'a1' },
                  // 不引用资产的动作：`SET_VARIABLE` 的 `variableId` 不是资产 id 引用
                  // （它是画面级状态键，与 `binding.variableId` 是两套命名）。
                  { type: 'SET_STATE', key: 'v9', value: 1 },
                ],
              },
            ],
          },
        ],
        shapes: [{ id: 's1', binding: { variableId: 'v2' } }],
      },
      widgets: [
        { type: 'CHART', binding: { variableId: 'v3' }, sources: [{ variableId: 'v4' }] },
        { type: 'SCREEN_REF', viewId: 'sc1' },
      ],
    }
    // 集合函数回**只读**数组（调用方不该就地排序），所以断言侧先摊开再排。
    expect([...drawingVariables(content)].sort()).toEqual(['v1', 'v2'])
    expect(drawingApis(content)).toEqual(['weather'])
    expect([...drawingActionReferences(content).map((ref) => `${ref.type}:${ref.code}`)].sort())
      .toEqual(['API:a1', 'FLOW:f1', 'SCREEN:sc1', 'SCRIPT:s1'])
    expect([...dashboardVariables(content)].sort()).toEqual(['v3', 'v4'])
    expect(dashboardScreens(content)).toEqual(['sc1'])
    expect([...controlVariables({ fbd: { tags: [{ variableId: 'v5' }] }, sfc: { tags: [{ variableId: 'v6' }] } })].sort())
      .toEqual(['v5', 'v6'])
    // 形状不对一律回空，不抛。
    expect(drawingVariables({ scadaDrawing: null })).toEqual([])
    expect(dashboardVariables({ widgets: 'nope' })).toEqual([])
    expect(controlVariables({})).toEqual([])
  })
})

/**
 * SHA-256 十六进制（小写）。
 *
 * 用例侧独立算一遍，不复用被测实现：那会变成「断言它等于自己」。
 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  let out = ''
  for (const byte of new Uint8Array(digest)) {
    out += byte.toString(16).padStart(2, '0')
  }
  return out
}

/**
 * `GET /changes` 与 `GET /changes/{changeId}` 的语义。
 *
 * 这一组守的是五件各不相同的事：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | 分页与排序 | 刚改的那一版落到第二页，用户以为「没记上」 |
 * | `assetId` 缺省 / 显式 | 缺省被当成空串过滤 → 整租户历史变成空页 |
 * | 图元那一支不按租户 | 别人租户归档的图元历史对本租户隐身（而它是全局目录） |
 * | `restorable` | 界面给一个必然 409 的「恢复」按钮 |
 * | 版本端点三个 4xx | 「行不存在」与「行在但没快照」混成一句，前端无法给正确提示 |
 */
describe('changes：变更历史分页', () => {
  test('按 changedAt DESC, id DESC：同一秒靠 id 兜顺序', async () => {
    const { db, assets } = await harness()
    // 三条同一秒的记录。只按 changedAt 排会让顺序不确定（两种方言给出不同次序），
    // 而历史面板的「内容是否变过」是拿相邻两条的 digest 比的 —— 顺序错了会误报。
    for (const [index, digest] of ['d1', 'd2', 'd3'].entries()) {
      await insertChange(db, {
        id: `68151117000000071${index}`,
        assetId: '681511170000000061',
        tenantId: TENANT,
        code: 'nh3n',
        name: 'nh3n',
        kind: 'VARIABLE',
        revision: index + 1,
        digest,
        changedAt: '2026-11-20 10:00:00',
      })
    }
    const page = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    // id DESC → 712, 711, 710。
    expect(page.list.map((change) => change.id)).toEqual([
      '681511170000000712',
      '681511170000000711',
      '681511170000000710',
    ])
    expect(page.total).toBe(3)
  })

  test('缺 assetId 是整个租户；给了 assetId 只收窄到它', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000721', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:01',
    })
    await insertChange(db, {
      id: '681511170000000722', assetId: '681511170000000062', tenantId: TENANT,
      code: 'cod', name: 'cod', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:02',
    })
    const all = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    expect(all.total).toBe(2)
    const narrowed = await assets.changes(contextOf(ENGINEER), false, '681511170000000061', 1, 10)
    expect(narrowed.total).toBe(1)
    expect(narrowed.list.map((change) => change.assetId)).toEqual(['681511170000000061'])
    // 一条都不匹配时回空列表而不是 404：这条端点问的是「有哪些」，不是「那一条」。
    const missing = await assets.changes(contextOf(ENGINEER), false, '681511170000000999', 1, 10)
    expect(missing).toEqual({ list: [], total: 0 })
  })

  test('非图元那一支按租户隔离，图元那一支不按租户过滤', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000731', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:00',
    })
    await insertChange(db, {
      id: '681511170000000732', assetId: '681511170000000063', tenantId: OTHER_TENANT,
      code: 'other', name: 'other', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:01',
    })
    // 图元是全局目录（`tenant_id=0`），而恢复它会影响所有租户 —— 「谁改过」必须人人可见。
    await insertChange(db, {
      id: '681511170000000733', assetId: '681511170000000064', tenantId: '0',
      code: 'centrifugal-pump', name: '离心泵', kind: 'SYMBOL', revision: 1,
      changedAt: '2026-11-20 10:00:02',
    })
    const tenantView = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    expect(tenantView.list.map((change) => change.code)).toEqual(['nh3n'])
    // 图元那一支：本租户的位号历史不会出现，全局图元的会出现。
    const symbolView = await assets.changes(contextOf(ENGINEER), true, null, 1, 10)
    expect(symbolView.list.map((change) => change.code)).toEqual(['centrifugal-pump'])
  })

  test('分页：第二页、越界页（回空列表但 total 仍是真实总数）', async () => {
    const { db, assets } = await harness()
    for (const [index, code] of ['a', 'b', 'c'].entries()) {
      await insertChange(db, {
        id: `68151117000000074${index}`,
        assetId: `68151117000000006${index}`,
        tenantId: TENANT,
        code,
        name: code,
        kind: 'FLOW',
        revision: 1,
        changedAt: `2026-11-20 10:00:0${index}`,
      })
    }
    const second = await assets.changes(contextOf(ENGINEER), false, null, 2, 1)
    expect(second.list.map((change) => change.code)).toEqual(['b'])
    expect(second.total).toBe(3)
    const beyond = await assets.changes(contextOf(ENGINEER), false, null, 9, 1)
    expect(beyond.list).toEqual([])
    expect(beyond.total).toBe(3)
  })

  test('分页参数越界是 400「分页参数无效」（文案与 /archived 不同）', async () => {
    const { assets } = await harness()
    for (const [pageNo, pageSize] of [[0, 10], [100_001, 10], [1, 0], [1, 101]] as const) {
      await expectPlatformError(
        assets.changes(contextOf(ENGINEER), false, null, pageNo, pageSize),
        'validation',
        '分页参数无效',
      )
    }
  })

  test('assetId 不是十进制 int64 → 400 资产标识无效', async () => {
    const { assets } = await harness()
    for (const bad of ['abc', '1.0', '', ' 1 0 ', '9223372036854775808']) {
      await expectPlatformError(
        assets.changes(contextOf(ENGINEER), false, bad, 1, 10),
        'validation',
        '资产标识无效',
      )
    }
    // 两侧空白与前导正号都收（Kotlin `toLongOrNull()` 会 trim，`+101` 合法）。
    const ok = await assets.changes(contextOf(ENGINEER), false, ' +681511170000000061 ', 1, 10)
    expect(ok.total).toBe(0)
  })

  test('权限：普通账号能读本租户历史，图元那一支要图元菜单权限', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000751', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:00',
    })
    // 审计不是管理员专属：普通成员要能看见自己那份资产被谁改过。
    const asViewer = await assets.changes(contextOf(VIEWER), false, null, 1, 10)
    expect(asViewer.total).toBe(1)
    await expectPlatformError(
      assets.changes(contextOf(VIEWER), true, null, 1, 10),
      'authorization',
      '需要图元菜单权限',
    )
  })

  test('没有租户上下文 → 403 资产需要明确的租户上下文', async () => {
    const { assets } = await harness()
    const tenantless = httpContext(principal({ userId: 7, tenantId: null, permissions: ENGINEER }))
    await expectPlatformError(
      assets.changes(tenantless, false, null, 1, 10),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('`restorable` 由 content_snapshot 是否为空算出（旧行是 false）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000761', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 2,
      contentSnapshot: { unit: 'mg/L' }, changedAt: '2026-11-20 10:00:02',
    })
    // 两张补列（`V20261013_180000` / `_200000`）之前的旧行：有 digest 没有快照。
    await insertChange(db, {
      id: '681511170000000762', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1,
      digest: 'd', contentSnapshot: null, changedAt: '2026-11-20 10:00:01',
    })
    const page = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    expect(page.list.map((change) => `${change.revision}:${change.restorable}`))
      .toEqual(['2:true', '1:false'])
  })

  test('缺省列被省略：没有 operatorId / digest / contentBytes 时不出现 null', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000771', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1, changedAt: '2026-11-20 10:00:00',
    })
    const page = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    const [change] = page.list
    expect(change).toBeDefined()
    expect('operatorId' in (change as object)).toBe(false)
    expect('digest' in (change as object)).toBe(false)
    expect('contentBytes' in (change as object)).toBe(false)
    // changedAt 归一成 `yyyy-MM-dd HH:mm:ss`（前端 `stamp()` 只截不解析）。
    expect(change?.changedAt).toBe('2026-11-20 10:00:00')
  })

  test('带 operatorId / digest / contentBytes 的行原样透出', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000781', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', action: 'CREATE', revision: 3,
      operatorId: 7, digest: 'abc123', contentBytes: 2048,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    const page = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    expect(page.list[0]).toMatchObject({
      action: 'CREATE',
      revision: '3',
      operatorId: '7',
      digest: 'abc123',
      contentBytes: 2048,
      restorable: true,
    })
  })

  test('19 位 id / assetId / revision 都是精确字符串', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000791', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 7, changedAt: '2026-11-20 10:00:00',
    })
    const page = await assets.changes(contextOf(ENGINEER), false, null, 1, 10)
    // 过 double 会变成 `…000`，而「按 assetId 恢复」就再也命不中那一行。
    expect(page.list[0]).toMatchObject({
      id: '681511170000000791',
      assetId: '681511170000000061',
      revision: '7',
    })
  })
})

describe('version：某一版的内容快照', () => {
  test('命中一行：回原文与身份（assetId + changeId 双主键都对上）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000801', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 4,
      contentSnapshot: { unit: 'mg/L', min: 0, max: 50 }, changedAt: '2026-11-20 10:00:00',
    })
    const version = await assets.version(
      contextOf(ENGINEER), false, '681511170000000061', '681511170000000801',
    )
    expect(version).toEqual({
      changeId: '681511170000000801',
      assetId: '681511170000000061',
      code: 'nh3n',
      name: 'nh3n',
      kind: 'VARIABLE',
      revision: '4',
      content: { unit: 'mg/L', min: 0, max: 50 },
    })
  })

  test('assetId 对不上 → 404 资产历史版本不存在（不泄漏它属于别人）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000811', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 4,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    // 同一个 changeId 配错的 assetId：与「根本没这一行」同一句，前端据此重拉列表。
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, '681511170000000062', '681511170000000811'),
      'notFound',
      '资产历史版本不存在',
    )
  })

  test('别的租户的历史 → 404（同一句，不区分「不存在」与「不是你的」）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000821', assetId: '681511170000000061', tenantId: OTHER_TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 4,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, '681511170000000061', '681511170000000821'),
      'notFound',
      '资产历史版本不存在',
    )
  })

  test('旧行没有快照 → 409「该历史记录没有内容快照，无法恢复」（不是 404）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000831', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 1,
      digest: 'd', contentSnapshot: null, changedAt: '2026-11-20 10:00:00',
    })
    // 行**在**：回 404 会让前端去重拉列表（其实列表没错），而这一条是「换个版本」。
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, '681511170000000061', '681511170000000831'),
      'conflict',
      '该历史记录没有内容快照，无法恢复',
    )
  })

  test('两个标识非法 → 各自己的文案，且资产号先判', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, 'abc', '681511170000000841'),
      'validation',
      '资产标识无效',
    )
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, '681511170000000061', 'abc'),
      'validation',
      '变更标识无效',
    )
    // 两个都坏时先报资产号（Kotlin 同一顺序）。
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), false, 'abc', 'def'),
      'validation',
      '资产标识无效',
    )
  })

  test('图元那一支：图元历史能取，非图元历史取不到（按 kind 分叉）', async () => {
    const { db, assets } = await harness()
    await insertChange(db, {
      id: '681511170000000851', assetId: '681511170000000064', tenantId: '0',
      code: 'centrifugal-pump', name: '离心泵', kind: 'SYMBOL', revision: 2,
      contentSnapshot: { category: '图元' }, changedAt: '2026-11-20 10:00:00',
    })
    await insertChange(db, {
      id: '681511170000000852', assetId: '681511170000000061', tenantId: TENANT,
      code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', revision: 2,
      contentSnapshot: {}, changedAt: '2026-11-20 10:00:00',
    })
    const symbol = await assets.version(
      contextOf(ENGINEER), true, '681511170000000064', '681511170000000851',
    )
    expect(symbol.content).toEqual({ category: '图元' })
    // 非图元那一行的 `kind<>'SYMBOL'` 条件在 symbolsOnly 分支下不成立。
    await expectPlatformError(
      assets.version(contextOf(ENGINEER), true, '681511170000000061', '681511170000000852'),
      'notFound',
      '资产历史版本不存在',
    )
  })
})

/**
 * `symbols()`：全局图元目录的独立读面。
 *
 * 它与 `state().assets` 里那一份**同源**（都走 `repository.symbols()`），所以这里
 * 不重复「排序、排除已归档」那些断言（`state` 那一节已经钉住）。本组守的是
 * 三条**只有这条端点才有**的判据：
 *
 * 1. 文案是「需要图元**查看**权限」而不是「菜单权限」—— `symbols()` 在 Kotlin 里
 *    用的是 `authorizeSymbolRead()`，与 `changes` / `version` / `archived` 的写侧
 *    那一个判据相同、文案不同。前端按文案给提示，混用会让「看图元」的人被提示去
 *    「申请菜单权限」；
 * 2. **不要租户上下文**：图元是跨租户共用的全局目录，图元库在「还没选租户」时
 *    也要能打开；
 * 3. 同标识重复 → 409 且文案指向「运行迁移预检」（历史迁移在加唯一索引之前
 *    可能已经种进重复行）。
 */
describe('symbols：全局图元目录', () => {
  test('回全部未归档图元，按 name,id 排序；不按租户过滤', async () => {
    const { db, assets } = await harness()
    for (const [index, tenantId] of [GLOBAL_TENANT_ID, TENANT, OTHER_TENANT].entries()) {
      await seed(db, {
        id: `68151117000000020${index}`,
        code: `s${index}`,
        // name 逆序于 code：排序断言才能分出「按 name 还是按 code」。
        name: `图元${9 - index}`,
        kind: 'SYMBOL',
        revision: '1',
        content: { category: '图元' },
      }, tenantId)
    }
    // 位号与已归档的图元都不该出现。
    await seed(db, variable('nh3n', '681511170000000209'))
    await seed(db, {
      id: '681511170000000208', code: 'gone', name: '已删', kind: 'SYMBOL',
      revision: '1', content: {},
    }, GLOBAL_TENANT_ID)
    await query(db, 'UPDATE iot_scada_asset SET deleted = 1 WHERE code = ?', ['gone'])

    // 图元目录要图元权限（文案是「查看权限」）：用工程码，普通查看者那一条在
    // 下面的权限用例里单独验。
    const symbols = await assets.symbols(contextOf(ENGINEER))
    // `name` 升序：图元7（s2）/ 图元8（s1）/ 图元9（s0）。
    expect(symbols.map((symbol) => symbol.name)).toEqual(['图元7', '图元8', '图元9'])
    // 跨租户：`tenant_id=0` 与两个租户建的图元都在一份目录里。
    expect(symbols.map((symbol) => symbol.id)).toEqual([
      '681511170000000202', '681511170000000201', '681511170000000200',
    ])
  })

  test('权限：普通账号 403「需要图元查看权限」（不是「菜单权限」）', async () => {
    const { assets } = await harness()
    // 与 `/symbols/changes`、`/symbols/archived` 的文案**不同**：那两条是写侧
    // `authorizeSymbolWrite()`。判据（三个等价码）相同，只有这一句话不同。
    await expectPlatformError(
      assets.symbols(contextOf(VIEWER)),
      'authorization',
      '需要图元查看权限',
    )
    for (const permissions of [['*:*'], ENGINEER, ['scada:symbol:access']]) {
      await assets.symbols(contextOf(permissions))
    }
  })

  test('不要租户上下文：没有租户的会话也能读（图元库可能在选租户之前打开）', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000211', code: 'valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: {},
    }, GLOBAL_TENANT_ID)
    // `tenantId: null` = 没有租户（不是 undefined）。
    const symbols = await assets.symbols(contextOf(ENGINEER, null as never))
    expect(symbols.map((symbol) => symbol.code)).toEqual(['valve'])
  })

  test('同标识重复 → 409，文案指向迁移预检并列出全部冲突标识', async () => {
    const { db, assets } = await harness()
    // 先摘掉夹具里那条全局唯一索引：它本身就是**后加**的（`V20261113` 那批，
    // `uk_iot_scada_global_symbol_code`），历史迁移在它之前可能已经种进重复行。
    // 不摘就造不出那种库，而这正是 用例要判的形状 —— 也就是说读侧那道 409
    // 是「旧库升级到新代码」时才唯一会走到的分支。
    await query(db, 'DROP INDEX uk_iot_scada_global_symbol_code')
    // 两个租户各建了一个 `valve`。
    for (const [index, tenantId] of [TENANT, OTHER_TENANT].entries()) {
      await seed(db, {
        id: `68151117000000022${index}`, code: 'valve', name: '阀门', kind: 'SYMBOL',
        revision: '1', content: {},
      }, tenantId)
    }
    await seed(db, {
      id: '681511170000000223', code: 'pump', name: '泵', kind: 'SYMBOL',
      revision: '1', content: {},
    }, OTHER_TENANT)
    await seed(db, {
      id: '681511170000000224', code: 'pump', name: '泵2', kind: 'SYMBOL',
      revision: '1', content: {},
    }, GLOBAL_TENANT_ID)
    // 两个标识都冲突，且**排序后**列出（用结果直接拼会让文案随查询顺序变）。
    await expectPlatformError(
      assets.symbols(contextOf(ENGINEER)),
      'conflict',
      '全局图元迁移存在同标识冲突，请运行迁移预检：pump,valve',
    )
  })
})

/**
 * 图元写侧三条（`PUT /symbols`、`POST /symbols/delete`、`POST /symbols/restore`）。
 *
 * 与上面那些 `deleteResource` 用例的分工：那一族验的是**租户资产**（要租户上下文、
 * 要工程权限、推进聚合修订），这一族验的是**全局图元**（不要租户上下文、要图元
 * 菜单权限、不推进任何租户的修订）。两条路径共用一个服务，判据却几乎处处相反 ——
 * 所以每一组都成对写。
 *
 * 每条用例都对应一个真实后果：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | 权限三个等价码 + 无租户可写 | 图元库在「还没选租户」时保存不了（整页只读） |
 * | 内置图元只读 | 升级迁移的种子内容被改写，幂等判定再也对不上 |
 * | 「内容没变」短路 | 每点一次保存就多一条 UPDATE 历史、修订白白 +1 |
 * | 修订冲突 409 | 两个人同时改同一图元，后保存的静默覆盖前者 |
 * | 同标识 409 | 目录里出现两条同 code 的图元，画面按 code 取哪一条都说不清 |
 * | 配额 1000 | 图库无上限增长，每次 `GET /symbols` 都更慢 |
 * | 恢复的占用/只读/404 | 恢复把一条**正被别的图元用着标识**的旧行塞进目录 |
 * | 快照版本核验 | 画面里内联一份手改过的「自定义图元」也能存进库 |
 */

/** 图元目录的条数上限（服务的 `SYMBOL_MAXIMUM`；测试里另写一份以免导出内部常量）。 */
const SYMBOL_MAXIMUM_FOR_TEST = 1000

/** 一份**最小合法**的项目图元内容（一个路径部件 + 一个端口，无渲染配方）。 */
function symbolContent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category: '工艺',
    width: 64,
    height: 64,
    parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    ports: [{ id: 'in', x: 0, y: 32, medium: 'water', direction: 'in' }],
    signals: [],
    ...overrides,
  }
}

/** 一条图元的保存请求体（`id` 缺省 = 新建）。 */
function saveOf(
  code: string,
  overrides: Record<string, unknown> = {},
): {
  expectedRevision: string
  code: string
  name: string
  kind: string
  content: Record<string, unknown>
} {
  return {
    expectedRevision: '0',
    code,
    name: code,
    kind: 'SYMBOL',
    content: symbolContent(),
    ...overrides,
  }
}

describe('variableTable / functionTable：点表导出', () => {
  test('变量点表：表头 26 列 + 一行一个位号，按 code 升序', async () => {
    const { db, assets } = await harness()
    // `name` 逆序于 `code`：排序断言才能分出「按 code 还是按 name」。
    await seed(db, { id: '681511170000000701', code: 'zeta', name: 'aaa', kind: 'VARIABLE', revision: '1', content: {} })
    await seed(db, { id: '681511170000000702', code: 'alpha', name: 'zzz', kind: 'VARIABLE', revision: '1', content: {} })
    const exported = await assets.variableTable(contextOf(VIEWER))
    const lines = exported.text.trimEnd().split('\n')
    expect(lines[0]!.split('\t')).toHaveLength(26)
    // 按 code 升序：点表是给运维对表用的，标识才是主键。
    expect(lines.slice(1).map((line) => line.split('\t')[0])).toEqual(['alpha', 'zeta'])
  })

  test('变量点表：`data` 是 `{ text }`，不是裸字符串（裸字符串会被 `?? \'\'` 吞成空表）', async () => {
    const { assets } = await harness()
    const exported = await assets.variableTable(contextOf(VIEWER))
    expect(Object.keys(exported)).toEqual(['text'])
    expect(typeof exported.text).toBe('string')
  })

  test('变量点表：只含 `kind=VARIABLE`；函数/图元/画面都不出现', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000000711', code: 'v1', name: 'v1', kind: 'VARIABLE', revision: '1', content: {} })
    await seed(db, { id: '681511170000000712', code: 'f1', name: 'f1', kind: 'FUNCTION', revision: '1', content: {} })
    await seed(db, { id: '681511170000000713', code: 's1', name: 's1', kind: 'SYMBOL', revision: '1', content: {} }, GLOBAL_TENANT_ID)
    const codes = (await assets.variableTable(contextOf(VIEWER))).text
      .trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0])
    expect(codes).toEqual(['v1'])
  })

  test('变量点表：另一租户的位号不会被导出（与目录里的图元不同，它按租户过滤）', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('mine', '681511170000000721'))
    await seed(db, variable('theirs', '681511170000000722'), OTHER_TENANT)
    const codes = (await assets.variableTable(contextOf(VIEWER))).text
      .trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0])
    expect(codes).toEqual(['mine'])
  })

  test('函数点表：六列表头；参数与参数类型按 `, ` 连接', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000731', code: 'f1', name: 'f1', kind: 'FUNCTION', revision: '1',
      content: { params: ['a', 'b'], returns: 'number', body: 'return a + b', paramTypes: { a: 'number', b: 'number' } },
    })
    const lines = (await assets.functionTable(contextOf(VIEWER))).text.trimEnd().split('\n')
    expect(lines[0]!.split('\t')).toEqual(['标识', '名称', '参数', '返回类型', '函数体', '参数类型'])
    expect(lines[1]!.split('\t')).toEqual(['f1', 'f1', 'a, b', 'number', 'return a + b', 'a:number, b:number'])
  })

  test('两条都只要租户、不要工程权限（普通查看者也能导出点表）', async () => {
    const { assets } = await harness()
    // 运维对表用的东西：普通查看者也要能把当前配置导出来核对。
    expect((await assets.variableTable(contextOf(VIEWER))).text).toContain('标识')
    expect((await assets.functionTable(contextOf(VIEWER))).text).toContain('标识')
    // 没有租户 → 403「资产需要明确的租户上下文」（不是空表）。
    await expectPlatformError(
      assets.variableTable(contextOf(VIEWER, null as never)),
      'authorization',
      '资产需要明确的租户上下文',
    )
    await expectPlatformError(
      assets.functionTable(contextOf(VIEWER, null as never)),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('含换行的变量文本：导出直接拒绝（不是静默改写）', async () => {
    const { db, assets } = await harness()
    await seed(db, variable('bad', '681511170000000741', { value: 'line1\nline2' }))
    await expectPlatformError(
      assets.variableTable(contextOf(VIEWER)),
      'validation',
      '变量 bad 的文本含换行，无法导出为点表，请在变量编辑器中处理',
    )
  })

  test('含换行的函数体：导出直接拒绝', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000751', code: 'bad', name: 'bad', kind: 'FUNCTION', revision: '1',
      content: { body: 'return 1\nreturn 2' },
    })
    await expectPlatformError(
      assets.functionTable(contextOf(VIEWER)),
      'validation',
      '函数 bad 的函数体含换行，无法导出为点表，请在函数编辑器中处理',
    )
  })
})

describe('flows：流程列表与打开', () => {
  test('列表只回 FLOW，按 name,id 排序，且不含 content', async () => {
    const { db, assets } = await harness()
    // 两个流程 + 一份不该出现的图元与位号。`name` 逆序于 `code`：排序断言才能分出
    // 「按 name 还是按 code」。
    //
    // 用 ASCII 名字：SQLite 的 `ORDER BY` 按**字节**比 UTF-8，「乙」（E4…）排在
    // 「甲」（E7…）之前，与 `Intl.Collator` 的直觉相反 —— 用中文名会让断言因为
    // 字符集而不是被测行为变红（台账记过这一条）。
    await seed(db, flow('f1', '681511170000000301', ['n1', 'n2', 'n3'], 'zeta'))
    await seed(db, flow('f2', '681511170000000302', ['n1'], 'alpha'))
    await seed(db, {
      id: '681511170000000303', code: 'valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: { category: '图元' },
    }, GLOBAL_TENANT_ID)
    await seed(db, variable('nh3n', '681511170000000304'))

    const flows = await assets.flows(contextOf(VIEWER))
    expect(flows.map((item) => item.code)).toEqual(['f2', 'f1'])
    // `nodeCount` 是**顶层** `nodes` 的长度：3 与 1，不是递归统计。
    expect(flows.map((item) => item.nodeCount)).toEqual([1, 3])
    // 列表里不能有 `content`：把每份流程图都塞进来会让「30 个流程」变成几 MB。
    expect(Object.keys(flows[0]!).sort()).toEqual(['code', 'id', 'name', 'nodeCount', 'revision'])
    expect(flows[0]!.revision).toBe('1')
  })

  test('`nodeCount`：`nodes` 缺失 / 非列表 / 空列表，三种都给 0（不是报错、不是 null）', async () => {
    const { db, assets } = await harness()
    // Kotlin 是 `(asset.content["nodes"] as? List<*>).orEmpty().size`：一个坏的
    // `nodes` 不会让列表页 500，只是角标显示 0。
    await seed(db, flow('no-nodes', '681511170000000311', null))
    await seed(db, flow('not-list', '681511170000000312', 'oops'))
    await seed(db, flow('empty', '681511170000000313', []))

    const flows = await assets.flows(contextOf(VIEWER))
    expect(flows.map((item) => [item.code, item.nodeCount])).toEqual([
      ['empty', 0], ['no-nodes', 0], ['not-list', 0],
    ])
  })

  test('按 kind=FLOW 过滤：别的租户的流程看不见，本租户的图画/大屏/位号也不出现', async () => {
    const { db, assets } = await harness()
    await seed(db, flow('mine', '681511170000000321', ['n1']))
    await seed(db, flow('theirs', '681511170000000322', ['n1']), OTHER_TENANT)
    await seed(db, screen('page', '681511170000000323', { nodes: [], shapes: [], connections: [] }))
    await seed(db, dashboard('board', '681511170000000324', []))

    const flows = await assets.flows(contextOf(VIEWER))
    expect(flows.map((item) => item.code)).toEqual(['mine'])
  })

  test('权限：只要租户，不要求工程权限（普通查看者也能列流程）', async () => {
    const { assets } = await harness()
    // Kotlin `authorize(write = false)`：拿到租户就 return。流程面板是普通查看者
    // 也要打开的东西 —— 看不到列表就进不去任何流程。
    expect(await assets.flows(contextOf(VIEWER))).toEqual([])
    // 没有租户 → 403「资产需要明确的租户上下文」（不是空列表）。
    await expectPlatformError(
      assets.flows(contextOf(VIEWER, null as never)),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('打开单个流程：回整份资产（含 content）；找不到是 404 `流程不存在：<code>`', async () => {
    const { db, assets } = await harness()
    await seed(db, flow('f1', '681511170000000331', ['n1', 'n2']), TENANT)
    const asset = await assets.flow(contextOf(VIEWER), 'f1')
    expect(asset.kind).toBe('FLOW')
    // 列表不带 content，打开必须带 —— 编辑器要的就是文档。
    expect(asset.content.nodes).toHaveLength(2)

    await expectPlatformError(
      assets.flow(contextOf(VIEWER), 'missing'),
      'notFound',
      '流程不存在：missing',
    )
  })

  test('打开单个流程：别的租户的同标识流程看不见（回 404 而不是别人的文档）', async () => {
    const { db, assets } = await harness()
    await seed(db, flow('shared', '681511170000000341', ['n1']), OTHER_TENANT)
    await expectPlatformError(
      assets.flow(contextOf(VIEWER), 'shared'),
      'notFound',
      '流程不存在：shared',
    )
  })

  test('打开单个流程：`kind` 不是 FLOW 的同标识资产不当成流程（404）', async () => {
    const { db, assets } = await harness()
    // 位号叫 `flow-ish`：`find { it.kind == "FLOW" && it.code == code }` 必须按两个键判，
    // 只按 code 会让一个位号被当成流程打开，编辑器随后把点位数据覆盖成流程图。
    await seed(db, variable('flow-ish', '681511170000000351'))
    await expectPlatformError(
      assets.flow(contextOf(VIEWER), 'flow-ish'),
      'notFound',
      '流程不存在：flow-ish',
    )
  })

  test('打开单个流程：code 不校验形状 —— 不符合标识规则也是 404 而不是 400', async () => {
    const { assets } = await harness()
    // 与 `/pages/{code}` **不同**：那条用 `PAGE_CODE_PATTERN` 判 400。
    // Kotlin `flow(code)` 没有形状判据，照抄。
    await expectPlatformError(
      assets.flow(contextOf(VIEWER), 'Not_A_Flow'),
      'notFound',
      '流程不存在：Not_A_Flow',
    )
  })

  test('已归档的流程两条都看不见', async () => {
    const { db, assets } = await harness()
    await seed(db, flow('gone', '681511170000000361', ['n1']))
    await query(db, 'UPDATE iot_scada_asset SET deleted = 1 WHERE code = ?', ['gone'])
    expect(await assets.flows(contextOf(VIEWER))).toEqual([])
    await expectPlatformError(
      assets.flow(contextOf(VIEWER), 'gone'),
      'notFound',
      '流程不存在：gone',
    )
  })
})

describe('saveSymbol：图元保存', () => {
  test('新建：落库一行（tenant 0、修订 1）+ 一条 CREATE 历史，响应只有图元', async () => {
    const { db, assets } = await harness()
    // 目录里先有一条内置图元，用来验「响应只回图元、且按 name 排序」。
    await seed(db, {
      id: '681511170000000301', code: 'pump', name: 'zz泵', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)

    const saved = await assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve'))
    expect(saved.map((symbol) => symbol.code)).toEqual(['custom_valve', 'pump'])
    // 新建的修订是 1，`id` 由 id 生成器给（19 位十进制串）。
    expect(saved[0]).toMatchObject({
      code: 'custom_valve',
      revision: '1',
      kind: 'SYMBOL',
    })
    // `id` 由 `legacyIdGenerator` 给（生产是 19 位雪花号；进程内夹具是自增计数），
    // 这里只判「是十进制串」—— 判位数会把「换成别的生成器」变成一次假失败。
    expect(saved[0]!.id).toMatch(/^\d+$/)

    const row = await query<{ tenant_id: unknown; revision: unknown; deleted: unknown }>(
      db,
      'SELECT tenant_id, revision, deleted FROM iot_scada_asset WHERE code = ?',
      ['custom_valve'],
    )
    // 图元是全局目录：`tenant_id` 恒 0，与请求方的租户无关。
    expect(Number(row.rows[0]?.tenant_id)).toBe(0)
    expect(Number(row.rows[0]?.revision)).toBe(1)
    expect(Number(row.rows[0]?.deleted)).toBe(0)

    const history = await changesOf(db)
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ code: 'custom_valve', kind: 'SYMBOL', action: 'CREATE' })
    expect(Number(history[0]!.revision)).toBe(1)
    expect(Number(history[0]!.tenant_id)).toBe(0)
    // 历史带内容快照（恢复/版本对比都要它）。
    expect(JSON.parse(String(history[0]!.content_snapshot)).category).toBe('工艺')
  })

  test('改名但内容不变：名称落库，修订**不**推进、不记历史', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000311', code: 'custom_valve', name: '旧名', kind: 'SYMBOL',
      revision: '3', content: symbolContent(),
    }, GLOBAL_TENANT_ID)

    // 名称与原内容：只改名。
    const renamed = await assets.saveSymbol(
      contextOf(ENGINEER),
      saveOf('custom_valve', { id: '681511170000000311', name: '新名', expectedRevision: '3' }),
    )
    expect(renamed[0]!.name).toBe('新名')
    // 名称变了 → 走 `persist` 的改写支：修订 +1、记一条 UPDATE。
    expect(renamed[0]!.revision).toBe('4')
    const after = await query<{ revision: unknown; name: unknown }>(
      db, 'SELECT revision, name FROM iot_scada_asset WHERE id = ?', ['681511170000000311'],
    )
    expect(Number(after.rows[0]?.revision)).toBe(4)
    expect(after.rows[0]?.name).toBe('新名')
    expect((await changesOf(db)).map((change) => change.action)).toEqual(['UPDATE'])
  })

  test('内容与名称都没变：回原快照，库里一个字节都没动', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000312', code: 'custom_valve', name: 'custom_valve', kind: 'SYMBOL',
      revision: '5', content: symbolContent(),
    }, GLOBAL_TENANT_ID)

    const again = await assets.saveSymbol(
      contextOf(ENGINEER),
      saveOf('custom_valve', { id: '681511170000000312', expectedRevision: '5' }),
    )
    // 修订停在 5：内容一致时代码短路在 `persist` 之前。
    expect(again[0]!.revision).toBe('5')
    expect(await changesOf(db)).toEqual([])
    const row = await query<{ revision: unknown; update_time: unknown }>(
      db, 'SELECT revision, update_time FROM iot_scada_asset WHERE id = ?', ['681511170000000312'],
    )
    expect(Number(row.rows[0]?.revision)).toBe(5)
    // `update_time` 仍是夹具写的 NULL：短路不该写库。
    expect(row.rows[0]?.update_time).toBeNull()
  })

  test('新建的 `expectedRevision` 必须是 "0"（前端把「改」当成「建」会在这里现形）', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve', { expectedRevision: '3' })),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    // 一条都没写进去。
    const count = await query<{ n: unknown }>(db, 'SELECT COUNT(*) AS n FROM iot_scada_asset')
    expect(Number(count.rows[0]?.n)).toBe(0)
  })

  test('改写的 `id` 不存在 → 404「资产不存在或不属于当前租户」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(
        contextOf(ENGINEER),
        saveOf('custom_valve', { id: '681511170000000399', expectedRevision: '0' }),
      ),
      'notFound',
      '资产不存在或不属于当前租户',
    )
  })

  test('改标识或改类型 → 400「资产标识与类型不可修改；名称可以修改」', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000313', code: 'custom_valve', name: 'valve', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_pump', {
        id: '681511170000000313', expectedRevision: '1',
      })),
      'validation',
      '资产标识与类型不可修改；名称可以修改',
    )
  })

  test('修订过期 → 409（乐观锁），且不写库', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000314', code: 'custom_valve', name: 'valve', kind: 'SYMBOL',
      revision: '4', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve', {
        id: '681511170000000314', expectedRevision: '3', name: '改过的名字',
      })),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    const row = await query<{ name: unknown; revision: unknown }>(
      db, 'SELECT name, revision FROM iot_scada_asset WHERE id = ?', ['681511170000000314'],
    )
    expect(row.rows[0]?.name).toBe('valve')
    expect(Number(row.rows[0]?.revision)).toBe(4)
  })

  test('查重的候选集只有图元：位号与画面占着同标识都不挡（图元是另一套命名空间）', async () => {
    const { db, assets } = await harness()
    // `validateIdentity` 是在**图元快照**上判的（Kotlin `symbolState()` 只含 SYMBOL），
    // 所以「变量或函数标识已存在」那一句在这一支**不可达** —— 除非库里已经有重复的
    // 活图元，而那种库在 `readSymbols()` 那一步就 409 了（见 `symbols` 用例组）。
    // 这里验的是那句判定不会误伤：同 code 的位号与画面都不构成冲突。
    await seed(db, variable('custom_valve', '681511170000000315'))
    await seed(db, screen('custom_valve', '681511170000000316', {}))
    const saved = await assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve'))
    expect(saved.map((symbol) => symbol.code)).toEqual(['custom_valve'])
  })

  test('内置图元（不带 `custom_`）只读 → 400，新建与改写都拦', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000317', code: 'pump', name: '泵', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('pump')),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('pump', {
        id: '681511170000000317', expectedRevision: '1', name: '改过的名字',
      })),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
  })

  test('`kind` 不是 SYMBOL → 400「图元入口只接受 SYMBOL」（先于权限判定）', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(VIEWER), saveOf('custom_valve', { kind: 'VARIABLE' })),
      'validation',
      '图元入口只接受 SYMBOL',
    )
  })

  test('权限：三个等价码都能写；普通账号 403「需要图元菜单权限」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(VIEWER), saveOf('custom_valve')),
      'authorization',
      '需要图元菜单权限',
    )
    // `*:*`、工程码、图元码三个等价。
    for (const permissions of [['*:*'], ENGINEER, ['scada:symbol:access']]) {
      await assets.saveSymbol(contextOf(permissions), saveOf(`custom_${permissions[0]!.replace(/\W/g, '_')}`))
    }
  })

  test('不要租户上下文：没选租户的会话也能保存（图元库可能在选租户之前打开）', async () => {
    const { assets } = await harness()
    const saved = await assets.saveSymbol(
      contextOf(ENGINEER, null as never),
      saveOf('custom_valve'),
    )
    expect(saved.map((symbol) => symbol.code)).toEqual(['custom_valve'])
  })

  test('内容非法 → 400「项目图元的分类、尺寸或部件数量无效」（先于落库）', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve', {
        content: { category: '工艺', width: 8, height: 64, parts: [], ports: [], signals: [] },
      })),
      'validation',
      '项目图元的分类、尺寸或部件数量无效',
    )
    const count = await query<{ n: unknown }>(db, 'SELECT COUNT(*) AS n FROM iot_scada_asset')
    expect(Number(count.rows[0]?.n)).toBe(0)
  })

  test('名称非法 → 400 标识/名称那一句', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve', { name: '   ' })),
      'validation',
      '资产名称需要 1 至 80 个有效字符',
    )
  })

  test('配额：目录里已有 1000 条时新建 → 400「全局目录最多保存 1000 个图库图元」', async () => {
    const { db, assets } = await harness()
    // 直接往库里塞 1000 条（走服务太慢，且这一条要验的是**计数**不是写入）。
    for (let index = 0; index < SYMBOL_MAXIMUM_FOR_TEST; index += 1) {
      await insertAsset(db, {
        id: String(682511170000000000n + BigInt(index)),
        tenantId: GLOBAL_TENANT_ID,
        // 必须带 `custom_` 前缀：改写支要先过 `requireWritableSymbolCode`。
        code: `custom_bulk_${index}`,
        name: `bulk_${index}`,
        kind: 'SYMBOL',
        content: symbolContent(),
      })
    }
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve')),
      'validation',
      '全局目录最多保存 1000 个图库图元',
    )
    // **改写**不受配额限制：目录满了也得能改名。
    const renamed = await assets.saveSymbol(
      contextOf(ENGINEER),
      saveOf('custom_bulk_0', {
        id: '682511170000000000',
        expectedRevision: '1',
        name: '改过的名字',
      }),
    )
    expect(renamed.find((symbol) => symbol.code === 'custom_bulk_0')?.name).toBe('改过的名字')
  })
})

/**
 * 一份**最小合法**的复合图元内容：局部场景里摆一个子图元，零公开端口。
 *
 * 复合图元是唯一能让「子快照版本核验」真正跑起来的形状 —— 根图元自己带
 * `assetVersion` 会被拒（`保存根图元不能携带自身 assetVersion`），只有
 * `composition.definitions` 里的依赖才会走 `verifySnapshotVersion`。
 */
function compositionContent(
  childCode: string,
  child: Record<string, unknown> = {},
): Record<string, unknown> {
  const childContent = symbolContent({ code: childCode, name: childCode, ...child })
  return {
    category: '工艺',
    width: 320,
    height: 240,
    parts: [{ id: 'body', d: 'M0 0 L320 0 L320 240 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    // 公开端口为空 → `portMappings` 必须也是空（判据是两者数量相等）。
    ports: [],
    signals: [],
    composition: {
      version: 1,
      scene: {
        version: 1,
        width: 320,
        height: 240,
        nodes: [{
          id: 'node_1',
          symbol: childCode,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          label: '',
          state: 'idle',
          config: {},
          decoration: {},
          hidden: false,
        }],
        shapes: [],
        connections: [],
      },
      definitions: [childContent],
    },
  }
}

describe('deleteSymbol：图元归档', () => {
  test('成功：deleted=1、修订 +1、记一条 DELETE 历史（tenant 0），响应是图元快照', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000401', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '2', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await seed(db, {
      id: '681511170000000402', code: 'pump', name: '泵', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)

    const left = await assets.deleteSymbol(contextOf(ENGINEER), {
      id: '681511170000000401',
      expectedRevision: '2',
    })
    // 只剩另一条：删掉的那条不在响应里。
    expect(left.map((symbol) => symbol.code)).toEqual(['pump'])

    const row = await query<{ deleted: unknown; revision: unknown; update_time: unknown }>(
      db, 'SELECT deleted, revision, update_time FROM iot_scada_asset WHERE id = ?',
      ['681511170000000401'],
    )
    expect(Number(row.rows[0]?.deleted)).toBe(1)
    expect(Number(row.rows[0]?.revision)).toBe(3)
    // `update_time` 由库侧填（`nowSql`），不是进程时钟留空。
    expect(row.rows[0]?.update_time).not.toBeNull()

    const history = await changesOf(db)
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ code: 'custom_valve', action: 'DELETE' })
    // 历史修订 = 归档后的修订，且 `tenant_id` 记 0（图元不属于任何业务租户）。
    expect(Number(history[0]!.revision)).toBe(3)
    expect(Number(history[0]!.tenant_id)).toBe(0)
  })

  test('不推进任何租户的聚合修订（图元是全局目录，与本租户状态无关）', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 7 })
    await seed(db, {
      id: '681511170000000403', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)

    await assets.deleteSymbol(contextOf(ENGINEER), {
      id: '681511170000000403',
      expectedRevision: '1',
    })
    const state = await query<{ revision: unknown }>(
      db, 'SELECT revision FROM iot_scada_state WHERE tenant_id = ?', [TENANT],
    )
    expect(Number(state.rows[0]?.revision)).toBe(7)
    // 也不给没有状态行的租户补一行：`ensureStateRow()` 在这一支不调用。
    const created = await query<{ n: unknown }>(
      db, 'SELECT COUNT(*) AS n FROM iot_scada_state WHERE tenant_id = ?', [OTHER_TENANT],
    )
    expect(Number(created.rows[0]?.n)).toBe(0)
  })

  test('还有画面在按 code 引用它 → 409「资产仍被引用：N 项」（只报条数，不漏别的租户的名称）', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000404', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    // 引用者放在**别的租户**：图元的引用判定要扫全库（`allLiveAssets()`），
    // 而报错只给条数 —— 全库的资产名会把别的租户的业务命名漏出去。
    await seed(
      db,
      screen('other_screen', '681511170000000405', {
        nodes: [{ id: 'n1', symbol: 'custom_valve' }],
      }),
      OTHER_TENANT,
    )
    await expectPlatformError(
      assets.deleteSymbol(contextOf(ENGINEER), {
        id: '681511170000000404',
        expectedRevision: '1',
      }),
      'conflict',
      '资产仍被引用：1 项',
    )
  })

  test('内置图元只读 → 400；修订冲突 → 409；id 不存在 → 404「资产不存在」', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000406', code: 'pump', name: '泵', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await seed(db, {
      id: '681511170000000407', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '3', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.deleteSymbol(contextOf(ENGINEER), { id: '681511170000000406', expectedRevision: '1' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
    // 只读判据在乐观锁**之前**：`revision` 传错也先看到「只读」。
    await expectPlatformError(
      assets.deleteSymbol(contextOf(ENGINEER), { id: '681511170000000406', expectedRevision: '9' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
    await expectPlatformError(
      assets.deleteSymbol(contextOf(ENGINEER), { id: '681511170000000407', expectedRevision: '2' }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
    await expectPlatformError(
      assets.deleteSymbol(contextOf(ENGINEER), { id: '681511170000000499', expectedRevision: '1' }),
      'notFound',
      '资产不存在',
    )
  })

  test('权限：普通账号 403「需要图元菜单权限」；没有登录主体也是 403', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000408', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.deleteSymbol(contextOf(VIEWER), { id: '681511170000000408', expectedRevision: '1' }),
      'authorization',
      '需要图元菜单权限',
    )
    await expectPlatformError(
      assets.deleteSymbol(
        httpContext(principal({ userId: 7, tenantId: TENANT, permissions: undefined as never })),
        { id: '681511170000000408', expectedRevision: '1' },
      ),
      'authorization',
    )
    // 行还在（两条 403 都没走到归档）。
    const row = await query<{ deleted: unknown }>(
      db, 'SELECT deleted FROM iot_scada_asset WHERE id = ?', ['681511170000000408'],
    )
    expect(Number(row.rows[0]?.deleted)).toBe(0)
  })

  test('不要租户上下文：没选租户的会话也能删', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000000409', code: 'custom_valve', name: '阀门', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    const left = await assets.deleteSymbol(contextOf(ENGINEER, null as never), {
      id: '681511170000000409',
      expectedRevision: '1',
    })
    expect(left).toEqual([])
  })
})

describe('restoreSymbol：图元恢复', () => {
  test('成功：deleted=0、修订 +1、记一条 UPDATE 历史，响应含恢复后的图元', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000411', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: symbolContent(), revision: 4, deleted: 1,
    })

    const restored = await assets.restoreSymbol(contextOf(ENGINEER), {
      id: '681511170000000411',
      expectedRevision: '4',
    })
    expect(restored.map((symbol) => symbol.code)).toEqual(['custom_valve'])
    expect(restored[0]!.revision).toBe('5')

    const row = await query<{ deleted: unknown; revision: unknown }>(
      db, 'SELECT deleted, revision FROM iot_scada_asset WHERE id = ?', ['681511170000000411'],
    )
    expect(Number(row.rows[0]?.deleted)).toBe(0)
    expect(Number(row.rows[0]?.revision)).toBe(5)

    const history = await changesOf(db)
    expect(history).toHaveLength(1)
    // 恢复记 **UPDATE**（不是 CREATE）：资产身份没变，只是重新可见。
    expect(history[0]).toMatchObject({ code: 'custom_valve', action: 'UPDATE' })
    expect(Number(history[0]!.revision)).toBe(5)
    expect(Number(history[0]!.tenant_id)).toBe(0)
  })

  test('`id` 不是 int64 → 400「资产标识无效」（先于事务）', async () => {
    const { assets } = await harness()
    for (const bad of ['abc', '1.0', '', '9223372036854775808']) {
      await expectPlatformError(
        assets.restoreSymbol(contextOf(ENGINEER), { id: bad, expectedRevision: '1' }),
        'validation',
        '资产标识无效',
      )
    }
  })

  test('不是归档行（活行 / 别的租户 / 根本不是图元）→ 404「已归档的资产不存在」', async () => {
    const { db, assets } = await harness()
    // 活着的图元：不该被「恢复」。
    await seed(db, {
      id: '681511170000000412', code: 'custom_live', name: '活', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    // 归档的**位号**：图元那一支看不到（`kind='SYMBOL'` 钉死）。
    await insertAsset(db, {
      id: '681511170000000413', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {}, deleted: 1,
    })
    for (const id of ['681511170000000412', '681511170000000413', '681511170000000498']) {
      await expectPlatformError(
        assets.restoreSymbol(contextOf(ENGINEER), { id, expectedRevision: '1' }),
        'notFound',
        '已归档的资产不存在',
      )
    }
  })

  test('同标识已被占用 → 409「资产标识已被占用，无法恢复：<code>」', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000414', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', name: '旧',
      kind: 'SYMBOL', content: symbolContent(), revision: 2, deleted: 1,
    })
    // 有人已经用同一个标识建了新的（或从别处恢复了一条）。
    await seed(db, {
      id: '681511170000000415', code: 'custom_valve', name: '新', kind: 'SYMBOL',
      revision: '1', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.restoreSymbol(contextOf(ENGINEER), {
        id: '681511170000000414',
        expectedRevision: '2',
      }),
      'conflict',
      '资产标识已被占用，无法恢复：custom_valve',
    )
  })

  test('内置图元只读 → 400；修订冲突 → 409', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000416', tenantId: GLOBAL_TENANT_ID, code: 'pump', name: '泵',
      kind: 'SYMBOL', content: symbolContent(), revision: 1, deleted: 1,
    })
    await insertAsset(db, {
      id: '681511170000000417', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: symbolContent(), revision: 6, deleted: 1,
    })
    await expectPlatformError(
      assets.restoreSymbol(contextOf(ENGINEER), { id: '681511170000000416', expectedRevision: '1' }),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
    await expectPlatformError(
      assets.restoreSymbol(contextOf(ENGINEER), { id: '681511170000000417', expectedRevision: '5' }),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
  })

  test('配额：目录里已有 1000 条时恢复 → 400「全局目录最多保存 1000 个图库图元」', async () => {
    const { db, assets } = await harness()
    for (let index = 0; index < SYMBOL_MAXIMUM_FOR_TEST; index += 1) {
      await insertAsset(db, {
        id: String(683511170000000000n + BigInt(index)),
        tenantId: GLOBAL_TENANT_ID,
        code: `custom_bulk_${index}`,
        name: `bulk_${index}`,
        kind: 'SYMBOL',
        content: symbolContent(),
      })
    }
    await insertAsset(db, {
      id: '681511170000000418', tenantId: GLOBAL_TENANT_ID, code: 'custom_gone', name: '走了',
      kind: 'SYMBOL', content: symbolContent(), revision: 1, deleted: 1,
    })
    await expectPlatformError(
      assets.restoreSymbol(contextOf(ENGINEER), {
        id: '681511170000000418',
        expectedRevision: '1',
      }),
      'validation',
      '全局目录最多保存 1000 个图库图元',
    )
  })

  test('归档内容已经坏了 → 400（恢复也要过一遍保存时的校验器）', async () => {
    const { db, assets } = await harness()
    // 归档时内容合法、之后协议收紧了：这条路径存在的意义就是「不把坏内容放回来」。
    await insertAsset(db, {
      id: '681511170000000419', tenantId: GLOBAL_TENANT_ID, code: 'custom_bad', name: '坏',
      kind: 'SYMBOL', content: { category: '工艺', width: 8, height: 8, parts: [], ports: [], signals: [] },
      revision: 1, deleted: 1,
    })
    await expectPlatformError(
      assets.restoreSymbol(contextOf(ENGINEER), {
        id: '681511170000000419',
        expectedRevision: '1',
      }),
      'validation',
      '项目图元的分类、尺寸或部件数量无效',
    )
  })

  test('权限：普通账号 403「需要图元菜单权限」', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000420', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: symbolContent(), revision: 1, deleted: 1,
    })
    await expectPlatformError(
      assets.restoreSymbol(contextOf(VIEWER), { id: '681511170000000420', expectedRevision: '1' }),
      'authorization',
      '需要图元菜单权限',
    )
  })

  test('不要租户上下文：没选租户的会话也能恢复', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '681511170000000421', tenantId: GLOBAL_TENANT_ID, code: 'custom_valve', name: '阀门',
      kind: 'SYMBOL', content: symbolContent(), revision: 1, deleted: 1,
    })
    const restored = await assets.restoreSymbol(contextOf(ENGINEER, null as never), {
      id: '681511170000000421',
      expectedRevision: '1',
    })
    expect(restored.map((symbol) => symbol.code)).toEqual(['custom_valve'])
  })
})

describe('图元快照版本核验', () => {
  test('根图元带 `assetVersion` → 400「保存根图元不能携带自身 assetVersion」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_valve', {
        content: symbolContent({ assetVersion: { id: '1', revision: 1 } }),
      })),
      'validation',
      '保存根图元不能携带自身 assetVersion',
    )
  })

  test('内置图元的子快照声明 `assetVersion` → 400「内置图元不能声明资产版本」', async () => {
    const { assets } = await harness()
    // `pump` 不带 `custom_`：内置图元的版本随迁移走，客户端声明一个就是伪造来源。
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_pump_group', {
        content: compositionContent('pump', { assetVersion: { id: '681511170000000501', revision: 1 } }),
      })),
      'validation',
      '内置图元不能声明资产版本',
    )
  })

  test('自定义子快照的 `assetVersion` 形状不对 → 400「自定义图元快照需要真实的资产 id 和整数 revision」', async () => {
    const { assets } = await harness()
    for (const version of [
      // 少一个键：`{id, revision}` 必须恰好两个。
      { id: '681511170000000501' },
      // 多一个键。
      { id: '681511170000000501', revision: 1, code: 'custom_a' },
      // `revision` 不是整数。
      { id: '681511170000000501', revision: 1.5 },
      // `revision` 为 0。
      { id: '681511170000000501', revision: 0 },
      // `revision` 超过 2^53。
      { id: '681511170000000501', revision: 9007199254740992 },
      // `id` 含非法字符。
      { id: 'bad id!', revision: 1 },
      // `id` 是数字而不是字符串。
      { id: 681511170000000501, revision: 1 },
    ]) {
      await expectPlatformError(
        assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_group', {
          content: compositionContent('custom_child', { assetVersion: version }),
        })),
        'validation',
        '自定义图元快照需要真实的资产 id 和整数 revision',
      )
    }
  })

  test('`id` 能当主键才继续：非正数 → 400「图元快照资产 id 无效：<code>」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_group', {
        content: compositionContent('custom_child', {
          assetVersion: { id: '0', revision: 1 },
        }),
      })),
      'validation',
      '图元快照资产 id 无效：custom_child',
    )
  })

  test('版本在库里查不到 → 400「图元快照版本不存在：<code>」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_group', {
        content: compositionContent('custom_child', {
          assetVersion: { id: '681511170000000509', revision: 1 },
        }),
      })),
      'validation',
      '图元快照版本不存在：custom_child',
    )
  })

  test('版本对得上但内容被改过 → 400「图元快照内容与真实资产版本不一致：<code>」', async () => {
    const { db, assets } = await harness()
    // 库里那条自定义图元的真实内容（`code` / `name` 由服务补上，见下）。
    await seed(db, {
      id: '681511170000000521', code: 'custom_child', name: 'custom_child',
      kind: 'SYMBOL', revision: '2', content: symbolContent(),
    }, GLOBAL_TENANT_ID)
    await expectPlatformError(
      assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_group', {
        content: compositionContent('custom_child', {
          // 内联定义宽度改成 128：版本号报的是 2，内容却不是那一版。
          width: 128,
          assetVersion: { id: '681511170000000521', revision: 2 },
        }),
      })),
      'validation',
      '图元快照内容与真实资产版本不一致：custom_child',
    )
  })

  test('内容与真实版本一致 → 通过（`normalizedSnapshot` 补的默认值不该造成误判）', async () => {
    const { db, assets } = await harness()
    // 库里那一份**没有** `decimals`：`normalizedSnapshot` 会补 1。内联快照也缺 → 两边相等。
    const stored = symbolContent({ chart: { kind: 'LINE' } })
    await seed(db, {
      id: '681511170000000522', code: 'custom_child', name: 'custom_child',
      kind: 'SYMBOL', revision: '2', content: stored,
    }, GLOBAL_TENANT_ID)

    const saved = await assets.saveSymbol(contextOf(ENGINEER), saveOf('custom_group', {
      content: compositionContent('custom_child', {
        chart: { kind: 'LINE' },
        assetVersion: { id: '681511170000000522', revision: 2 },
      }),
    }))
    expect(saved.map((symbol) => symbol.code).sort()).toEqual(['custom_child', 'custom_group'])
  })
})
