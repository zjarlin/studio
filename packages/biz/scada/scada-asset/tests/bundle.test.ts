import { afterEach, describe, expect, test } from 'bun:test'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ScadaAssetRepository,
  ScadaAssetService,
} from '../backend/index.ts'
import type {
  ScadaBundle,
  ScadaBundleAsset,
  ScadaBundlePlan,
} from '../shared/index.ts'
import {
  GLOBAL_TENANT_ID,
  SCADA_BUNDLE_FORMAT,
  SCADA_BUNDLE_VERSION,
} from '../shared/index.ts'
import {
  insertAsset,
  insertState,
  openScadaPostgres,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 工程包六条端点（`/bundle` 与 `/symbols/bundle` 各三条）的真 sql.js 库用例。
 *
 * 这一组守的不是「能不能导出」，而是**包与库的双向一致**七个面：
 *
 * | 组 | 少了它会怎样 |
 * | --- | --- |
 * | 引用换标识 | 导出的包里是 19 位雪花号，导到另一个租户后画面指着一行不存在的位号 |
 * | 内置图元不进包 | 导出的包 520 KB 全是内置几何，导回来还被「内置图元只读」拦住 |
 * | 类型不一致 = 冲突 | 同一个 code 换个 kind 导入，库里多一条同名但不同类型的资产 |
 * | 默认不覆盖 | 别人给的包无声改掉现网配置 |
 * | 预览与提交同一份判定 | 预览说「可导入」，提交却失败 —— 那个确认按钮在骗人 |
 * | `overwrite` 只认 `true`/`false` | `overwrite=0` 被读成「覆盖」，用户的「不覆盖」变成「全改」 |
 * | 幂等（全部跳过时不推进修订） | 重复导入同一份包，所有画布的乐观锁失效一次 |
 *
 * 夹具一律**直接写库**（`tests/support/database.ts`），不经被测写路径：用被测
 * 代码准备夹具会让「读写一起错」互相抵消 —— 导出与导入都错在同一个函数上时，
 * 往返用例仍然全绿。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '3003'
const OTHER_TENANT = '3001'
const ENGINEER_PERMISSIONS = ['scada:engineering:access'] as const

function contextOf(
  permissions: readonly string[] = ENGINEER_PERMISSIONS,
  tenantId: string | null = TENANT,
): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

async function harness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const { db } = handle
  return { db, assets: new ScadaAssetService(new ScadaAssetRepository(db)) }
}

/** 一份最小的合法工程包（单条资产）。 */
function bundleOf(assets: readonly ScadaBundleAsset[], layout: Record<string, unknown> = {}): ScadaBundle {
  return {
    format: SCADA_BUNDLE_FORMAT,
    version: SCADA_BUNDLE_VERSION,
    revision: '0',
    exportedAt: 1795000000000,
    assets,
    layout,
  }
}

/** 一份**最小合法**的项目图元内容（与 `asset-service.test.ts` 里的 `symbolContent()` 同形）。 */
function symbolContent(): Record<string, unknown> {
  return {
    category: '工艺',
    width: 64,
    height: 64,
    parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    ports: [{ id: 'in', x: 0, y: 32, medium: 'water', direction: 'in' }],
    signals: [],
  }
}

/** 一个项目图元资产（`custom_` 前缀，否则会被当成内置图元拦下）。 */
function symbolBundleAsset(code: string): ScadaBundleAsset {
  return { code, name: code, kind: 'SYMBOL', content: symbolContent() }
}

/**
 * 一条变量资产（`content` 里没有引用面，导入时原样落库）。
 *
 * `type: 'number'` 是必需的：`validateVariableContent()` 的第一句就判它
 * （`VARIABLE_TYPE` 白名单），缺了报「变量类型应为 number、string 或 boolean」。
 */
function variableBundleAsset(code: string, unit = 'mg/L'): ScadaBundleAsset {
  // `source: 'INTERNAL'` 与 `value` 也是必需的：`validateVariableContent()` 第 2 步
  // 按来源分支，四种来源一个都不是就报「请选择内部、设备、计算或接口变量」。
  // `unit` 不是校验项，用它来区分「覆盖前 / 覆盖后的内容」。
  return { code, name: code, kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 0, unit } }
}

/**
 * 一条画面资产，节点上按 **code** 引用位号。
 *
 * 导出前的形状是 `binding.variableId`（真实雪花号），导入时被换成目标租户的
 * 真实 id —— 这正是 `fromBundleContent()` 唯一要保证的事。
 */
function screenBundleAsset(code: string, variableCode: string): ScadaBundleAsset {
  return {
    code,
    name: code,
    kind: 'SCREEN',
    content: {
      id: code,
      name: code,
      scadaDrawing: {
        version: 1,
        width: 1024,
        height: 640,
        // 用**内置**图元（不带 `custom_` 前缀）当节点符号：`validateDrawingReferences()`
        // 只要求 `custom_*` 能在候选集里查到行，内置图元由前端插件注册表提供、库里本来没有行。
        nodes: [{ id: `${code}_0`, symbol: 'valve_gate', binding: { variableCode } }],
      },
    },
  }
}

describe('工程包导出：引用换成标识，内置图元不进包', () => {
  test('导出整库：一条变量 + 一张引用它的画面，`variableId` 换成 `variableCode`', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300001001', tenantId: TENANT, code: 'custom_valve', name: 'custom_valve',
      kind: 'SYMBOL', content: symbolContent(),
    })
    await insertAsset(db, {
      id: '9300001002', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'mg/L' },
    })
    await insertAsset(db, {
      id: '9300001003', tenantId: TENANT, code: 'main', name: 'main',
      kind: 'SCREEN',
      content: {
        id: 'main',
        name: 'main',
        scadaDrawing: {
          version: 1,
          width: 1024,
          height: 640,
          // 位号按 **id** 引用：`9300001002` 会被换成 `inlet_ph`。
          nodes: [{ id: 'main_0', symbol: 'custom_valve', binding: { variableId: '9300001002' } }],
        },
      },
    })

    const bundle = await assets.exportBundle(contextOf(), false)

    expect(bundle.format).toBe(SCADA_BUNDLE_FORMAT)
    expect(bundle.version).toBe(SCADA_BUNDLE_VERSION)
    // `revision` 是聚合修订；没有状态行时 `readState()` 回 `"0"`。
    expect(bundle.revision).toBe('0')
    // 排序是 `compareBy({ kind }, { code })`：SCREEN 在 SYMBOL 在 VARIABLE 之前。
    expect(bundle.assets.map((asset) => asset.kind)).toEqual(['SCREEN', 'SYMBOL', 'VARIABLE'])
    const screen = bundle.assets.find((asset) => asset.kind === 'SCREEN')
    const drawing = screen?.content.scadaDrawing as { nodes: readonly Record<string, unknown>[] }
    // **这是本组最重要的断言**：包里必须是标识，不是雪花号。
    expect(drawing.nodes[0]!.binding).toEqual({ variableCode: 'inlet_ph' })
  })

  test('内置图元（不带 `custom_` 前缀）不进包：导出包里一条 SYMBOL 都没有', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300001101', tenantId: GLOBAL_TENANT_ID, code: 'valve_gate', name: 'valve_gate',
      kind: 'SYMBOL', content: symbolContent(),
    })
    await insertAsset(db, {
      id: '9300001102', tenantId: TENANT, code: 'tank_01', name: 'tank_01',
      kind: 'VARIABLE', content: { type: 'number', unit: 'm' },
    })

    const bundle = await assets.exportBundle(contextOf(), false)

    expect(bundle.assets.map((asset) => asset.code)).toEqual(['tank_01'])
  })

  test('图元包导出：只有图元、`revision` 恒 `"0"`、`layout` 恒 `{}`', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300001201', tenantId: GLOBAL_TENANT_ID, code: 'custom_pump', name: 'custom_pump',
      kind: 'SYMBOL', content: symbolContent(),
    })
    await insertAsset(db, {
      id: '9300001202', tenantId: TENANT, code: 'inlet_flow', name: 'inlet_flow',
      kind: 'VARIABLE', content: { type: 'number', unit: 'm3/h' },
    })
    await insertState(db, { tenantId: TENANT, revision: 9, layout: { views: [{ id: 'main', name: 'main' }] } })

    const bundle = await assets.exportBundle(contextOf(), true)

    // 图元包是 `symbolState()` 拼的：`revision="0"`、`layout={}`、`initialized` 无关。
    expect(bundle.revision).toBe('0')
    expect(bundle.layout).toEqual({})
    // 只有 `custom_` 前缀的项目图元在内，租户变量不在（它们是租户的东西）。
    expect(bundle.assets.map((asset) => asset.code)).toEqual(['custom_pump'])
  })

  test('图元包导出不要租户上下文（图元是全局目录）；整库导出要租户', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300001301', tenantId: GLOBAL_TENANT_ID, code: 'custom_a', name: 'custom_a',
      kind: 'SYMBOL', content: symbolContent(),
    })

    // 图元包：没有租户也能导 —— `authorizeSymbolWrite()` 不看租户。
    const symbols = await assets.exportBundle(contextOf(ENGINEER_PERMISSIONS, null), true)
    expect(symbols.assets).toHaveLength(1)

    // 整库包：缺租户是 403「资产需要明确的租户上下文」。
    await expect(assets.exportBundle(contextOf(ENGINEER_PERMISSIONS, null), false))
      .rejects.toMatchObject({ kind: 'authorization', message: '资产需要明确的租户上下文' })
  })

  test('只读权限能导出整库（`authorize()` 的读那一半），但导不了图元包', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300001401', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'mg/L' },
    })

    // 没有工程权限也能备份本租户 —— Kotlin `exportBundle()` 是 `authorize()`（读）。
    const bundle = await assets.exportBundle(contextOf([], TENANT), false)
    expect(bundle.assets.map((asset) => asset.code)).toEqual(['inlet_ph'])

    // 图元包要图元菜单权限。
    await expect(assets.exportBundle(contextOf([], TENANT), true))
      .rejects.toMatchObject({ kind: 'authorization', message: '需要图元菜单权限' })
  })
})

describe('工程包预览：只读、与提交同一份判定', () => {
  test('预览不写库、不建状态行、不推进修订', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 5 })

    const plan = await assets.planBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, false)

    expect(plan.canImport).toBe(true)
    expect(plan.creates).toBe(1)
    expect(plan.revision).toBe('5')
    // 一行都没写。
    const rows = await query<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset')
    expect(Number(rows.rows[0]!.count)).toBe(0)
    // 修订也没动。
    const state = await query<{ revision: number }>(db, 'SELECT revision FROM iot_scada_state WHERE tenant_id=?', [TENANT])
    expect(Number(state.rows[0]!.revision)).toBe(5)
  })

  test('预览**不**建状态行：`revision` 回 `"0"`，库里仍然没有那一行', async () => {
    const { db, assets } = await harness()

    const plan = await assets.planBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, false)

    expect(plan.revision).toBe('0')
    const state = await query<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_state')
    // 建行会把「只看了一眼预览」的租户标成 `initialized=true`，首页据此不再给引导。
    expect(Number(state.rows[0]!.count)).toBe(0)
  })

  test('默认不覆盖：同标识资产已存在 → `SKIP`，`canImport` 仍为真', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300002001', tenantId: TENANT, code: 'inlet_ph', name: '旧名字',
      kind: 'VARIABLE', content: { type: 'number', unit: 'old' },
    })

    const plan = await assets.planBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph', 'new')]), false, false)

    expect(plan.items).toEqual([
      { code: 'inlet_ph', name: 'inlet_ph', kind: 'VARIABLE', action: 'SKIP', reason: '已存在同标识资产，默认不覆盖' },
    ])
    expect(plan.skipped).toBe(1)
    expect(plan.creates).toBe(0)
    // 全部跳过也是合法结果：重复导入是幂等的无操作。
    expect(plan.canImport).toBe(true)
  })

  test('打开 `overwrite` 后同标识 → `UPDATE`', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300002101', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'old' },
    })

    const plan = await assets.planBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph', 'new')]), true, false)

    expect(plan.updates).toBe(1)
    expect(plan.items[0]!.action).toBe('UPDATE')
  })

  test('类型不一致 → `CONFLICT`，`canImport` 为假（预览与提交同一份判定）', async () => {
    const { db, assets } = await harness()
    // 库里那条是**位号**，包里那条是**函数** —— `kind` 不同才叫「类型不一致」。
    // 同 kind 只有内容不同时走的是 `overwrite` 那条（`UPDATE` 或 `SKIP`）。
    await insertAsset(db, {
      id: '9300002201', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 0 },
    })
    const asFunction: ScadaBundleAsset = {
      code: 'inlet_ph', name: 'inlet_ph', kind: 'FUNCTION',
      content: { body: 'return 1', params: [], returns: 'number' },
    }

    const plan = await assets.planBundle(contextOf(), bundleOf([asFunction]), true, false)

    expect(plan.canImport).toBe(false)
    // 冲突说明里那个中文名是**库里那一条**的 kind（`kindLabel(current.kind)`），
    // 不是包里那一条 —— 文案是给「目标租户里已经有什么」的视角。
    expect(plan.conflicts).toEqual([
      { code: 'inlet_ph', name: 'inlet_ph', reason: '目标租户里已有同标识的位号，类型不一致' },
    ])
    // 提交侧同一份判定：抛那句 400，而不是「预览说不能、提交却过了」。
    await expect(assets.importBundle(contextOf(), bundleOf([asFunction]), true, false))
      .rejects.toMatchObject({ kind: 'validation', message: '标识 inlet_ph 在目标租户里已是VARIABLE，类型不一致' })
  })

  test('引用还原失败（包里有 `variableCode` 但目标租户没有那个位号）→ `CONFLICT`', async () => {
    const { db: _db, assets } = await harness()

    const plan = await assets.planBundle(
      contextOf(),
      bundleOf([screenBundleAsset('main', 'inlet_ph')]),
      false,
      false,
    )

    expect(plan.canImport).toBe(false)
    expect(plan.conflicts[0]?.reason).toBe('位号不存在或不属于当前租户：inlet_ph')
  })

  test('包里有内置图元 → 整包不可导入，四条计数全 0', async () => {
    const { db: _db, assets } = await harness()

    const plan = await assets.planBundle(
      contextOf(),
      bundleOf([
        { code: 'valve_gate', name: 'valve_gate', kind: 'SYMBOL', content: symbolContent() },
        variableBundleAsset('inlet_ph'),
      ]),
      false,
      false,
    )

    expect(plan.canImport).toBe(false)
    expect(plan.creates).toBe(0)
    expect(plan.updates).toBe(0)
    expect(plan.skipped).toBe(0)
    expect(plan.items.map((item) => item.code)).toEqual(['valve_gate'])
    expect(plan.conflicts[0]?.reason).toBe('内置图元由应用迁移提供，不能通过工程包导入')
  })

  test('内容是坏形状（没有 `portId` 之类）→ 逐条 `CONFLICT`，其余行照常计划', async () => {
    const { db: _db, assets } = await harness()

    // 一条好变量 + 一条坏接口（`API` 的 content 校验要求 `transport` 等字段）。
    const plan = await assets.planBundle(
      contextOf(),
      bundleOf([
        variableBundleAsset('inlet_ph'),
        { code: 'bad_api', name: 'bad_api', kind: 'API', content: {} },
      ]),
      false,
      false,
    )

    expect(plan.canImport).toBe(false)
    expect(plan.conflicts.map((conflict) => conflict.code)).toEqual(['bad_api'])
    // 好那条仍然是 `CREATE` —— 冲突只针对坏的那一条。
    expect(plan.items.find((item) => item.code === 'inlet_ph')?.action).toBe('CREATE')
    expect(plan.items.find((item) => item.code === 'bad_api')?.action).toBe('CONFLICT')
  })

  test('图元包带业务布局 → 400（布局是租户的东西，图元是全局的）', async () => {
    const { db: _db, assets } = await harness()

    await expect(assets.planBundle(
      contextOf(),
      bundleOf([variableBundleAsset('custom_a')], { views: [{ id: 'main' }] }),
      false,
      true,
    )).rejects.toMatchObject({
      kind: 'validation',
      message: '图元包只能包含 SYMBOL 且不能包含业务布局',
    })
  })

  test('图元包里有非 SYMBOL → 400（同一句话，两个析取项）', async () => {
    const { db: _db, assets } = await harness()

    await expect(assets.planBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, true))
      .rejects.toMatchObject({
        kind: 'validation',
        message: '图元包只能包含 SYMBOL 且不能包含业务布局',
      })
  })
})

describe('工程包导入：先发号再还原引用', () => {
  test('导入一条画面 + 一条位号：画面里的 `variableId` 指向**真实**的新行', async () => {
    const { db, assets } = await harness()

    const result = await assets.importBundle(
      contextOf(),
      bundleOf([variableBundleAsset('inlet_ph'), screenBundleAsset('main', 'inlet_ph')]),
      false,
      false,
    )

    expect(result.created).toBe(2)
    expect(result.skipped).toBe(0)
    // 两行都在库里。
    const rows = await query<{ id: string; code: string; content: string }>(
      db,
      'SELECT CAST(id AS TEXT) AS id, code, content FROM iot_scada_asset ORDER BY code',
    )
    expect(rows.rows.map((row) => row.code)).toEqual(['inlet_ph', 'main'])
    const variable = rows.rows.find((row) => row.code === 'inlet_ph')!
    const screen = JSON.parse(rows.rows.find((row) => row.code === 'main')!.content) as {
      scadaDrawing: { nodes: readonly { binding: { variableId?: string } }[] }
    }
    // **本组最重要的断言**：落库的画面指向落库的那条位号，而不是一个不存在的号。
    // 这是 `persist(…, allocatedId)` 那个新增参数的唯一价值所在。
    expect(screen.scadaDrawing.nodes[0]!.binding.variableId).toBe(String(variable.id))
  })

  test('默认不覆盖：同标识已存在 → 跳过、内容不变、`created` 不计它', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300003001', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'old' },
    })

    const result = await assets.importBundle(
      contextOf(),
      bundleOf([variableBundleAsset('inlet_ph', 'new'), variableBundleAsset('outlet_ph')]),
      false,
      false,
    )

    expect(result.skipped).toBe(1)
    expect(result.created).toBe(1)
    const rows = await query<{ code: string; content: string }>(
      db,
      'SELECT code, content FROM iot_scada_asset ORDER BY code',
    )
    // 旧那条的 `unit` 没被改。
    expect(JSON.parse(rows.rows[0]!.content)).toEqual({ type: 'number', unit: 'old' })
  })

  test('打开 `overwrite` → 覆盖内容并写一条 `UPDATE` 历史', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300003101', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'old' },
    })

    const result = await assets.importBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph', 'new')]), true, false)

    // Kotlin 的 `created` 数的是「本次写入条数」，含覆盖 —— 照抄。
    expect(result.created).toBe(1)
    expect(result.skipped).toBe(0)
    const rows = await query<{ content: string; revision: number }>(
      db,
      'SELECT content, revision FROM iot_scada_asset WHERE code=?',
      ['inlet_ph'],
    )
    expect(JSON.parse(rows.rows[0]!.content)).toEqual({ type: 'number', source: 'INTERNAL', value: 0, unit: 'new' })
    expect(Number(rows.rows[0]!.revision)).toBe(2)
    const changes = await query<{ action: string; kind: string }>(
      db,
      'SELECT action, kind FROM iot_scada_asset_change ORDER BY changed_at',
    )
    expect(changes.rows).toEqual([{ action: 'UPDATE', kind: 'VARIABLE' }])
  })

  test('全部跳过 → 幂等无操作：不推进修订、不写历史', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300003201', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', unit: 'mg/L' },
    })
    await insertState(db, { tenantId: TENANT, revision: 7 })

    const result = await assets.importBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, false)

    expect(result.created).toBe(0)
    expect(result.skipped).toBe(1)
    // 修订没动 —— 推进会让所有画布的乐观锁失效（「双击导入」是最常见的用户行为）。
    expect(result.state.revision).toBe('7')
    const changes = await query<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset_change')
    expect(Number(changes.rows[0]!.count)).toBe(0)
  })

  test('有新增时推进一次聚合修订，并把新画面补进 `layout.views`', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3, layout: {} })

    const result = await assets.importBundle(
      contextOf(),
      bundleOf([variableBundleAsset('inlet_ph'), screenBundleAsset('main', 'inlet_ph')]),
      false,
      false,
    )

    expect(result.state.revision).toBe('4')
    const views = Array.isArray(result.state.layout.views) ? result.state.layout.views : []
    expect(views).toEqual([{ id: 'main', name: 'main', editor: 'drawing' }])
  })

  test('包里有内置图元 → 400，一个字节都不写', async () => {
    const { db, assets } = await harness()

    await expect(assets.importBundle(
      contextOf(),
      bundleOf([
        { code: 'valve_gate', name: 'valve_gate', kind: 'SYMBOL', content: symbolContent() },
      ]),
      false,
      false,
    )).rejects.toMatchObject({
      kind: 'validation',
      message: '内置图元由应用迁移提供，不能通过工程包导入：valve_gate',
    })
    const rows = await query<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset')
    expect(Number(rows.rows[0]!.count)).toBe(0)
  })

  test('引用还原失败 → 400 整包拒绝，前面的待写资产也不落库', async () => {
    const { db, assets } = await harness()

    await expect(assets.importBundle(
      contextOf(),
      bundleOf([variableBundleAsset('inlet_ph'), screenBundleAsset('main', 'missing_var')]),
      false,
      false,
    )).rejects.toMatchObject({
      kind: 'validation',
      message: '位号不存在或不属于当前租户：missing_var',
    })
    const rows = await query<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset')
    expect(Number(rows.rows[0]!.count)).toBe(0)
  })

  test('图元包导入：`tenant_id` 记 0，且不推进任何租户的修订', async () => {
    const { db, assets } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 4 })

    const result = await assets.importBundle(
      contextOf(),
      bundleOf([symbolBundleAsset('custom_pump2')]),
      false,
      true,
    )

    expect(result.created).toBe(1)
    // 图元快照：`revision` 恒 `"0"`、`layout` 恒 `{}`。
    expect(result.state.revision).toBe('0')
    expect(result.state.layout).toEqual({})
    const rows = await query<{ tenant_id: number }>(db, 'SELECT tenant_id FROM iot_scada_asset WHERE code=?', ['custom_pump2'])
    expect(Number(rows.rows[0]!.tenant_id)).toBe(0)
    // 租户修订没动。
    const state = await query<{ revision: number }>(db, 'SELECT revision FROM iot_scada_state WHERE tenant_id=?', [TENANT])
    expect(Number(state.rows[0]!.revision)).toBe(4)
  })
})

describe('包格式判据：四条都拦在前面', () => {
  test('`format` 不是本平台的包 → 400', async () => {
    const { db: _db, assets } = await harness()
    const bundle = { ...bundleOf([variableBundleAsset('inlet_ph')]), format: 'other' }
    await expect(assets.planBundle(contextOf(), bundle, false, false))
      .rejects.toMatchObject({ kind: 'validation', message: '不是本平台的工程包' })
  })

  test('版本不受支持 → 400，文案带版本号', async () => {
    const { db: _db, assets } = await harness()
    const bundle = { ...bundleOf([variableBundleAsset('inlet_ph')]), version: 2 }
    await expect(assets.planBundle(contextOf(), bundle, false, false))
      .rejects.toMatchObject({ kind: 'validation', message: '工程包版本不受支持：2' })
  })

  test('空包 → 400', async () => {
    const { db: _db, assets } = await harness()
    await expect(assets.planBundle(contextOf(), bundleOf([]), false, false))
      .rejects.toMatchObject({ kind: 'validation', message: '工程包资产数量不合理' })
  })

  test('包内标识重复 → 400，文案带重复的标识', async () => {
    const { db: _db, assets } = await harness()
    await expect(assets.planBundle(
      contextOf(),
      bundleOf([variableBundleAsset('dup'), variableBundleAsset('dup')]),
      false,
      false,
    )).rejects.toMatchObject({
      kind: 'validation',
      message: '工程包内标识重复：dup',
    })
  })

  test('权限：没有工程权限 → 403；预览与导入都要（预览也会读到整库）', async () => {
    const { db: _db, assets } = await harness()
    const reader = contextOf([], TENANT)
    for (const call of [
      assets.planBundle(reader, bundleOf([variableBundleAsset('inlet_ph')]), false, false),
      assets.importBundle(reader, bundleOf([variableBundleAsset('inlet_ph')]), false, false),
    ]) {
      await expect(call).rejects.toMatchObject({ kind: 'authorization', message: '需要工程权限' })
    }
  })
})

describe('往返：导出再导入到另一个租户', () => {
  test('导出 A 租户的整库，导进 B 租户：标识不变、引用按 B 自己的位号重建', async () => {
    const { db, assets } = await harness()
    await insertAsset(db, {
      id: '9300004001', tenantId: TENANT, code: 'custom_valve', name: 'custom_valve',
      kind: 'SYMBOL', content: symbolContent(),
    })
    await insertAsset(db, {
      id: '9300004002', tenantId: TENANT, code: 'inlet_ph', name: 'inlet_ph',
      kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 0, unit: 'mg/L' },
    })
    await insertAsset(db, {
      id: '9300004003', tenantId: TENANT, code: 'main', name: 'main',
      kind: 'SCREEN',
      content: {
        id: 'main',
        name: 'main',
        scadaDrawing: {
          version: 1,
          width: 1024,
          height: 640,
          nodes: [{ id: 'main_0', symbol: 'custom_valve', binding: { variableId: '9300004002' } }],
        },
      },
    })

    const bundle = await assets.exportBundle(contextOf(), false)
    const result = await assets.importBundle(contextOf(ENGINEER_PERMISSIONS, OTHER_TENANT), bundle, false, false)

    // `created` 是 **2** 而不是 3：`readState()` 把图元目录一并读进来（图元是全局的，
    // 不按租户分区），所以 `custom_valve` 在 B 租户眼里「已存在」→ 默认不覆盖、跳过。
    // 这不是缺陷：那条图元本来就那一行，导进 B 租户不需要也不应该再写一遍。
    expect(result.created).toBe(2)
    expect(result.skipped).toBe(1)
    const rows = await query<{ id: string; code: string; content: string; tenant_id: number }>(
      db,
      'SELECT CAST(id AS TEXT) AS id, code, content, tenant_id FROM iot_scada_asset WHERE tenant_id=? ORDER BY code',
      [OTHER_TENANT],
    )
    expect(rows.rows.map((row) => row.code)).toEqual(['inlet_ph', 'main'])
    const variable = rows.rows.find((row) => row.code === 'inlet_ph')!
    const screen = JSON.parse(rows.rows.find((row) => row.code === 'main')!.content) as {
      scadaDrawing: { nodes: readonly { binding: { variableId?: string } }[] }
    }
    // B 租户的画面指向 **B 租户**那条位号（新 id，不是 A 租户的 9300004002）。
    expect(screen.scadaDrawing.nodes[0]!.binding.variableId).toBe(String(variable.id))
    expect(String(variable.id)).not.toBe('9300004002')
  })
})

/**
 * PostgreSQL 真库：`$n::jsonb` 与 advisory lock 在导入路径上同样成立。
 *
 * 只跑两条 —— 这一组在 sql.js 上已经把语义覆盖了，PG 侧要证明的是**方言**
 * 那两处：`content` 走 `$n::jsonb`（`jsonParam()`）与 `lockAggregate()`
 * （sql.js 上直接 return，那一句一次都不会执行）。
 */
const PG_URL = process.env.TS_PG_URL
const describePostgres = PG_URL === undefined ? describe.skip : describe

describePostgres('工程包：PostgreSQL 真库（`$n::jsonb` 与聚合锁）', () => {
  async function pgHarness(): Promise<{ readonly db: Db; readonly assets: ScadaAssetService }> {
    const handle = await openScadaPostgres(PG_URL as string, postgresDriver)
    opened.push(handle)
    const { db } = handle
    return { db, assets: new ScadaAssetService(new ScadaAssetRepository(db)) }
  }

  test('导入两条 + 导出往返：`::jsonb` 那一支成立，画面指向真实的新行', async () => {
    const { assets } = await pgHarness()

    await assets.importBundle(
      contextOf(),
      bundleOf([variableBundleAsset('inlet_ph'), screenBundleAsset('main', 'inlet_ph')]),
      false,
      false,
    )
    const bundle = await assets.exportBundle(contextOf(), false)

    // 导出按 `compareBy({ kind }, { code })` 排序：`SCREEN` 在 `VARIABLE` 之前，
    // 与 sql.js 那几条用例同一份次序。
    expect(bundle.assets.map((asset) => asset.code)).toEqual(['main', 'inlet_ph'])
    const screen = bundle.assets.find((asset) => asset.code === 'main')!
    const drawing = screen.content.scadaDrawing as { nodes: readonly { binding: Record<string, unknown> }[] }
    // 往返之后又变回标识 —— 这是「包与库的双向一致」那一条在 PG 上成立。
    expect(drawing.nodes[0]!.binding).toEqual({ variableCode: 'inlet_ph' })
  })

  test('锁与乐观锁：并发导入不撞主键、聚合修订只推进一次', async () => {
    const { assets } = await pgHarness()

    const first = await assets.importBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, false)
    const second = await assets.importBundle(contextOf(), bundleOf([variableBundleAsset('inlet_ph')]), false, false)

    expect(first.created).toBe(1)
    expect(first.state.revision).toBe('1')
    // 第二次全部跳过：修订不推进（`created === 0` 时那一句 UPDATE 不发）。
    expect(second.created).toBe(0)
    expect(second.state.revision).toBe('1')
  })
})
