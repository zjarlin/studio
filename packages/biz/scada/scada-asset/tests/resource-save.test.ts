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
 * `PUT /resource`（单条资产保存）的**真 sql.js 库**测试。
 *
 * 这是资产库写侧最后一条通用入口：变量 / 函数 / 大屏 / 流程 / 脚本 / 控制逻辑 /
 * 接口 / 图元八种 kind 都从这里进（画面走 `PUT /drawings`）。迁移前它一直 reserved
 * ——`scada-host` 的 `asset-client.ts`（`save-asset`）、`api/scadaApi.ts`
 * （`saveScadaAsset`）、`scada-ui` 的 `api.ts` 三个调用点全是带令牌 404，于是
 * 「新建一个位号」「改一段脚本」「存一块大屏」在 TS 宿主的页面上全都报「请求地址不存在」。
 *
 * 这里守的是九步里**只有这一步才看得见**的东西：
 *
 * | 用例组 | 少了它会发生什么 |
 * | --- | --- |
 * | 八种 kind 各存一遍 | 少一支分派就是「某一类资产永远存不进去」，而分派表最容易漏最后一支 |
 * | 五档配额与新建/改写之分 | 改写一条已有资产被当成新建来判配额 → 目录满了之后连改名都不行 |
 * | 标识与类型不可改 | 一次「改标识」把历史上所有按 code 的引用静默断开 |
 * | 大屏/流程/其余三支的设备归属 | 位号绑到别的租户的设备上，运行态永远 BAD 而界面无提示 |
 * | 短路（内容没变） | 双击保存就把聚合修订推两次，所有画布的乐观锁失效 |
 * | `advance()` 只在有写入时 | 同上，而且多一条空历史 |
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
/** 图元菜单权限（不是工程权限）。 */
const SYMBOL_EDITOR = ['scada:symbol:access']
/** 普通查看者。 */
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

/** 一份 `ScadaResourceSave`（新建时 `id` 缺省）。 */
function saveOf(
  kind: string,
  code: string,
  content: Record<string, unknown>,
  options: { id?: string; name?: string; expectedRevision?: string } = {},
): {
  readonly id?: string
  readonly expectedRevision: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
} {
  return {
    ...(options.id === undefined ? {} : { id: options.id }),
    expectedRevision: options.expectedRevision ?? '0',
    code,
    name: options.name ?? code,
    kind,
    content,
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

/** 本租户某一 kind 的活行数。 */
async function countOf(db: Db, kind: string, tenantId: string = TENANT): Promise<number> {
  const result = await query<{ count: unknown }>(
    db,
    'SELECT COUNT(*) AS count FROM iot_scada_asset WHERE tenant_id = ? AND kind = ? AND deleted = 0',
    [tenantId, kind],
  )
  return Number(result.rows[0]?.count)
}

/** 状态行的修订。 */
async function revisionOf(db: Db, tenantId: string = TENANT): Promise<number | null> {
  const result = await query<{ revision: unknown }>(
    db,
    'SELECT revision FROM iot_scada_state WHERE tenant_id = ?',
    [tenantId],
  )
  const value = result.rows[0]?.revision
  return value === undefined ? null : Number(value)
}

/** 八个 kind 各一份最小合法内容（`SCREEN` 不在里面：它走 `PUT /drawings`）。 */
const VALID_CONTENTS: ReadonlyMap<string, Record<string, unknown>> = new Map([
  ['VARIABLE', { type: 'number', source: 'INTERNAL', value: 1 }],
  ['FUNCTION', { params: [], returns: 'number', body: '1' }],
  ['API', { transport: 'host', method: 'GET', url: '/system/user/profile/get' }],
  ['SCRIPT', { source: 'x = 1' }],
  ['CONTROL_LOGIC', { version: 1, fbd: { tags: [], blocks: [] }, sfc: { tags: [], steps: [], transitions: [] } }],
  ['FLOW', { version: 1, nodes: [], connections: [] }],
  ['DASHBOARD', { version: 1, canvas: { width: 1920, height: 1080 }, widgets: [] }],
  ['SYMBOL', {
    category: '工艺',
    width: 64,
    height: 64,
    parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    ports: [],
    signals: [],
  }],
])

describe('PUT /resource：八种 kind 各存一遍', () => {
  test('八种 kind 全部能新建，且新建后聚合修订推进到 1', async () => {
    const { db, assets } = await harness()
    let index = 0
    for (const [kind, content] of VALID_CONTENTS) {
      // 图元要 `custom_` 前缀（内置图元只读）。
      const code = kind === 'SYMBOL' ? `custom_${kind.toLowerCase()}` : `${kind.toLowerCase()}_a`
      const state = await assets.saveResource(
        contextOf(kind === 'SYMBOL' ? SYMBOL_EDITOR : ENGINEER),
        saveOf(kind, code, content),
      )
      // 图元支回**图元快照**（revision 恒 `'0'`），其余回租户全量状态。
      if (kind === 'SYMBOL') {
        expect(state.assets.every((asset) => asset.kind === 'SYMBOL')).toBe(true)
        expect(state.revision).toBe('0')
      } else {
        expect(state.assets.some((asset) => asset.code === code && asset.kind === kind)).toBe(true)
      }
      index += 1
    }
    // 八个 kind 都有一条活行（图元的 tenant_id 是 0）。
    for (const kind of VALID_CONTENTS.keys()) {
      expect(await countOf(db, kind, kind === 'SYMBOL' ? GLOBAL_TENANT_ID : TENANT)).toBe(1)
    }
    // 七条非图元写入各推进一次修订 → 7。图元支不推进任何租户的修订。
    expect(await revisionOf(db)).toBe(index - 1)
  })

  test('`kind="SCREEN"` 与未知 kind 都被兜底句拒掉（画面走 `PUT /drawings`）', async () => {
    const { assets } = await harness()
    for (const kind of ['SCREEN', 'WHATEVER']) {
      await expectPlatformError(
        assets.saveResource(contextOf(ENGINEER), saveOf(kind, 'x_a', { id: 'x_a' })),
        'validation',
        '该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产',
      )
    }
  })
})

describe('PUT /resource：权限与形状', () => {
  test('非图元要工程权限；图元要图元菜单权限', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(VIEWER), saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!)),
      'authorization',
      '需要工程权限',
    )
    // 只有图元菜单权限的人存不了变量。
    await expectPlatformError(
      assets.saveResource(contextOf(SYMBOL_EDITOR), saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!)),
      'authorization',
      '需要工程权限',
    )
    // 但能存图元；只有工程权限的人也能存图元（`scada:engineering:access` 是等价码）。
    await assets.saveResource(
      contextOf(SYMBOL_EDITOR),
      saveOf('SYMBOL', 'custom_a', VALID_CONTENTS.get('SYMBOL')!),
    )
    await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('SYMBOL', 'custom_b', VALID_CONTENTS.get('SYMBOL')!),
    )
  })

  test('内置图元（不带 `custom_`）拒绝原地改写', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('SYMBOL', 'centrifugal-pump', VALID_CONTENTS.get('SYMBOL')!)),
      'validation',
      '内置图库图元只读，请复制为项目图元后再修改',
    )
  })

  test('标识形状先于内容：两者都错时报标识那一句', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('VARIABLE', 'bad code', {})),
      'validation',
      '资产标识需使用字母、数字和下划线，且不能使用保留名称',
    )
  })

  test('内容形状在体积之前、在任何读库之前', async () => {
    const { db, assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('VARIABLE', 'v_a', { type: 'date' })),
      'validation',
      '变量类型应为 number、string 或 boolean',
    )
    // 一条都没建状态行（判据在事务之前）。
    expect(await revisionOf(db)).toBeNull()
  })

  test('没有租户 → 403「资产需要明确的租户上下文」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER, null), saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!)),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })
})

describe('PUT /resource：身份四条判据', () => {
  test('给了 id 但库里没有 → 404「资产不存在或不属于当前租户」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!, { id: '681511170000009001' }),
      ),
      'notFound',
      '资产不存在或不属于当前租户',
    )
  })

  test('修订对不上 → 409「资产已被其他成员修改，请保留草稿并重新加载」', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000009011', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '3', content: VALID_CONTENTS.get('VARIABLE')! })
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!, { id: '681511170000009011', expectedRevision: '2' }),
      ),
      'conflict',
      '资产已被其他成员修改，请保留草稿并重新加载',
    )
  })

  test('改 code 或改 kind 都是 400（要换标识请新建）', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000009021', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1', content: VALID_CONTENTS.get('VARIABLE')! })
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_b', VALID_CONTENTS.get('VARIABLE')!, { id: '681511170000009021', expectedRevision: '1' }),
      ),
      'validation',
      '资产标识与类型不可修改；名称可以修改',
    )
  })

  test('同标识（非画面）已存在 → 409「变量或函数标识已存在」', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000009031', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1', content: VALID_CONTENTS.get('VARIABLE')! })
    // 不带 id 即新建，但 code 已经占用。
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('FUNCTION', 'v_a', VALID_CONTENTS.get('FUNCTION')!)),
      'conflict',
      '变量或函数标识已存在',
    )
  })

  test('改名不算「同标识已存在」（排除自己那条 id）', async () => {
    const { db, assets } = await harness()
    await seed(db, { id: '681511170000009041', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1', content: VALID_CONTENTS.get('VARIABLE')! })
    const state = await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!, { id: '681511170000009041', name: '新名字', expectedRevision: '1' }),
    )
    expect(state.assets.find((asset) => asset.code === 'v_a')?.name).toBe('新名字')
  })
})

describe('PUT /resource：五档配额', () => {
  test('大屏第 201 个 → 400「一个租户最多保存 200 个大屏」', async () => {
    const { db, assets } = await harness()
    for (let index = 0; index < 200; index += 1) {
      await seed(db, {
        id: String(681511170000010000n + BigInt(index)), code: `dash_${index}`, name: `dash_${index}`,
        kind: 'DASHBOARD', revision: '1', content: VALID_CONTENTS.get('DASHBOARD')!,
      })
    }
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('DASHBOARD', 'dash_new', VALID_CONTENTS.get('DASHBOARD')!)),
      'validation',
      '一个租户最多保存 200 个大屏',
    )
  })

  test('变量与函数**合并**计数：各 500 条时第 1001 条被拒', async () => {
    const { db, assets } = await harness()
    // 500 变量 + 500 函数 = 1000，正好到顶。
    for (let index = 0; index < 500; index += 1) {
      await seed(db, {
        id: String(681511170000020000n + BigInt(index)), code: `v_${index}`, name: `v_${index}`,
        kind: 'VARIABLE', revision: '1', content: VALID_CONTENTS.get('VARIABLE')!,
      })
      await seed(db, {
        id: String(681511170000030000n + BigInt(index)), code: `f_${index}`, name: `f_${index}`,
        kind: 'FUNCTION', revision: '1', content: VALID_CONTENTS.get('FUNCTION')!,
      })
    }
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('FUNCTION', 'f_extra', VALID_CONTENTS.get('FUNCTION')!)),
      'validation',
      '一个租户最多保存 1000 个变量与函数',
    )
  })

  test('改写已有的不受配额限制（目录满了也能改名）', async () => {
    const { db, assets } = await harness()
    for (let index = 0; index < 200; index += 1) {
      await seed(db, {
        id: String(681511170000040000n + BigInt(index)), code: `dash_${index}`, name: `dash_${index}`,
        kind: 'DASHBOARD', revision: '1', content: VALID_CONTENTS.get('DASHBOARD')!,
      })
    }
    const state = await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('DASHBOARD', 'dash_0', VALID_CONTENTS.get('DASHBOARD')!, {
        id: '681511170000040000', name: '改名了', expectedRevision: '1',
      }),
    )
    expect(state.assets.find((asset) => asset.code === 'dash_0')?.name).toBe('改名了')
  })
})

describe('PUT /resource：设备归属（三支）', () => {
  test('变量支：绑本租户设备通过；别的租户的设备 → 403', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 9001, tenantId: TENANT })
    await insertDevice(db, { id: 9002, tenantId: OTHER_TENANT })

    await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('VARIABLE', 'v_dev', { type: 'number', source: 'DEVICE', deviceId: '9001', key: 'p1' }),
    )
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_other', { type: 'number', source: 'DEVICE', deviceId: '9002', key: 'p1' }),
      ),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
    // `"09001"` 与 `9001` 是同一台设备（走规范十进制文本）。
    await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('VARIABLE', 'v_padded', { type: 'number', source: 'DEVICE', deviceId: '09001', key: 'p1' }),
    )
  })

  test('变量支：deviceId 不是 int64 文本 → 400「设备变量需要有效的设备标识」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_dev', { type: 'number', source: 'DEVICE', deviceId: 'abc', key: 'p1' }),
      ),
      'validation',
      '设备变量需要有效的设备标识',
    )
  })

  test('流程支：只有 DEVICE_READ / DEVICE_WRITE 节点要设备归属', async () => {
    const { db, assets } = await harness()
    await insertDevice(db, { id: 9011, tenantId: TENANT })
    // INJECT 节点的 `config.deviceId` 不参与判定（就算写了别的租户的号也放行）。
    await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('FLOW', 'flow_a', {
        version: 1,
        nodes: [{ nodeId: 'n1', type: 'INJECT', config: { deviceId: '9999' } }],
        connections: [],
      }),
    )
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('FLOW', 'flow_b', {
        version: 1,
        nodes: [{ nodeId: 'n1', type: 'DEVICE_READ', config: { deviceId: '9999' } }],
        connections: [],
      })),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })

  test('大屏支：只查 `binding.deviceId` 且无 `variableId` 的组件', async () => {
    const { db, assets } = await harness()
    const variable = { id: '681511170000050001', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1', content: VALID_CONTENTS.get('VARIABLE')! }
    await seed(db, variable)
    // 有 `variableId` 的绑定不看 `deviceId`。
    await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('DASHBOARD', 'dash_v', {
        version: 1,
        canvas: { width: 1920, height: 1080 },
        widgets: [{
          id: 'w1', type: 'METRIC', rect: [0, 0, 100, 100],
          binding: { variableId: variable.id, deviceId: '9999' },
        }],
      }),
    )
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('DASHBOARD', 'dash_d', {
        version: 1,
        canvas: { width: 1920, height: 1080 },
        widgets: [{
          id: 'w1', type: 'METRIC', rect: [0, 0, 100, 100],
          binding: { deviceId: '9999', key: 'p1' },
        }],
      })),
      'authorization',
      '变量只能引用当前租户内的设备',
    )
  })
})

describe('PUT /resource：引用判定（大屏）', () => {
  test('大屏引用了别的租户的变量 → 400「大屏引用了不存在或不属于当前租户的变量」', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000060001', code: 'v_theirs', name: 'v_theirs', kind: 'VARIABLE',
      revision: '1', content: VALID_CONTENTS.get('VARIABLE')!,
    }, OTHER_TENANT)

    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('DASHBOARD', 'dash_a', {
        version: 1,
        canvas: { width: 1920, height: 1080 },
        widgets: [{
          id: 'w1', type: 'METRIC', rect: [0, 0, 100, 100],
          binding: { variableId: '681511170000060001' },
        }],
      })),
      'validation',
      '大屏引用了不存在或不属于当前租户的变量',
    )
  })

  test('大屏引用了不存在的画面 → 400「大屏引用了不存在或不属于当前租户的画面」', async () => {
    const { assets } = await harness()
    await expectPlatformError(
      assets.saveResource(contextOf(ENGINEER), saveOf('DASHBOARD', 'dash_b', {
        version: 1,
        canvas: { width: 1920, height: 1080 },
        widgets: [{ id: 'w1', type: 'SCREEN_REF', rect: [0, 0, 100, 100], viewId: 'no_such_screen' }],
      })),
      'validation',
      '大屏引用了不存在或不属于当前租户的画面',
    )
  })
})

describe('PUT /resource：短路与修订推进', () => {
  test('内容与名称都没变 → 不写库、不写历史、不推进修订', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000070001', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1',
      content: VALID_CONTENTS.get('VARIABLE')!,
    })
    await insertState(db, { tenantId: TENANT, revision: 5 })
    const before = await query<{ count: unknown }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset_change')

    const state = await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('VARIABLE', 'v_a', VALID_CONTENTS.get('VARIABLE')!, {
        id: '681511170000070001', expectedRevision: '1',
      }),
    )
    // 回的是**未改动**的那份状态（Kotlin `return@transaction previous`）。
    expect(state.revision).toBe('5')
    expect(await revisionOf(db)).toBe(5)
    const after = await query<{ count: unknown }>(db, 'SELECT COUNT(*) AS count FROM iot_scada_asset_change')
    expect(Number(after.rows[0]?.count)).toBe(Number(before.rows[0]?.count))
  })

  test('内容变了 → 推进一次聚合修订、写一条 UPDATE 历史、单行修订 +1', async () => {
    const { db, assets } = await harness()
    await seed(db, {
      id: '681511170000070011', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '1',
      content: VALID_CONTENTS.get('VARIABLE')!,
    })
    await insertState(db, { tenantId: TENANT, revision: 5 })

    const state = await assets.saveResource(
      contextOf(ENGINEER),
      saveOf('VARIABLE', 'v_a', { type: 'number', source: 'INTERNAL', value: 2 }, {
        id: '681511170000070011', expectedRevision: '1',
      }),
    )
    expect(state.revision).toBe('6')
    expect(state.assets.find((asset) => asset.code === 'v_a')?.revision).toBe('2')
    const history = await query<{ action: unknown; revision: unknown }>(
      db,
      `SELECT action, revision FROM iot_scada_asset_change WHERE code = 'v_a'`,
    )
    expect(history.rows).toHaveLength(1)
    expect(String(history.rows[0]!.action)).toBe('UPDATE')
    expect(Number(history.rows[0]!.revision)).toBe(2)
  })

  test('内容没变但引用坏了 → 仍然拒绝（短路在引用守卫之后）', async () => {
    const { db, assets } = await harness()
    // 一条表达式变量引用了不存在的位号。它已经在库里（历史脏数据），
    // 现在原样重复提交 —— 引用守卫必须在短路之前拦下。
    const broken = { type: 'number', source: 'EXPRESSION', expression: 'no_such_variable + 1' }
    await seed(db, {
      id: '681511170000070021', code: 'v_broken', name: 'v_broken', kind: 'VARIABLE', revision: '1',
      content: broken,
    })
    await expectPlatformError(
      assets.saveResource(
        contextOf(ENGINEER),
        saveOf('VARIABLE', 'v_broken', broken, { id: '681511170000070021', expectedRevision: '1' }),
      ),
      'validation',
    )
  })
})
