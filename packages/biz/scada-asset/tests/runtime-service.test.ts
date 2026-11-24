import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { callContext, isPlatformError, principal } from '@zjarlin/platform-http/shared'
import {
  ScadaRuntimeRepository,
  ScadaRuntimeService,
} from '../backend/index.ts'
import { GLOBAL_TENANT_ID } from '../shared/index.ts'
import {
  insertAsset,
  insertLatest,
  insertState,
  openScadaSqlite,
  screenAsset,
  variableAsset,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 运行态视图的**真 sql.js 库**测试。
 *
 * 状态五态的判定次序、`configuration_revision` 过滤、`DISABLED/WAITING/STALE`
 * 三态置空值 —— 这三件事是这一层的全部可观测行为，全部在真库上验。
 * 不用记录式假库：它只会把 SQL 抄一遍再断言它等于自己。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = 2002
const OTHER_TENANT = 2001
/** 只要租户上下文就够了：运行态视图**不要**求工程权限。 */
const VIEWER = callContext(principal({ userId: 1, tenantId: TENANT, permissions: [] }))

/**
 * 一条夹具连接 + 被测服务。
 *
 * 返回 `db` 是因为好几条用例要**再塞一行**（第二个租户、另一版配置）来验过滤范围。
 * `dispose()` 而不是 `close()`：夹具是一个 Cordis fiber（`Context` + `Db` 插件），
 * 收回要 `fiber.dispose()`；`close()` 是 `platform-db` 那套 TypeORM 连接的形状。
 */
async function harness(): Promise<{ readonly db: Db; readonly runtime: ScadaRuntimeService }> {
  const openedHandle = await openScadaSqlite()
  opened.push(openedHandle)
  return {
    db: openedHandle.db,
    runtime: new ScadaRuntimeService(new ScadaRuntimeRepository(openedHandle.db)),
  }
}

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

describe('view：状态五态', () => {
  test('没有配置行时是 DISABLED + 默认值（周期 1000 / 保留 30 / 历史开启）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: TENANT,
      code: 'nh3n',
      name: 'nh3n',
      kind: 'VARIABLE',
      content: { unit: 'mg/L' },
    })
    const view = await runtime.view(VIEWER)
    expect(view.status).toBe('DISABLED')
    expect(view.enabled).toBe(false)
    expect(view.intervalMillis).toBe(1000)
    expect(view.retentionDays).toBe(30)
    expect(view.historyEnabled).toBe(true)
    expect(view.revision).toBe('0')
    expect(view.values).toHaveLength(1)
    // 置空值：`quality` 放状态本身，前端靠它区分「没在跑」与「采样失败」。
    expect(view.values[0]).toMatchObject({ value: null, quality: 'DISABLED', alarm: 'NORMAL' })
    expect(view.errors).toEqual([])
  })

  test('启用了但从没跑过是 WAITING', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, { tenantId: TENANT, enabled: true, revision: 3 })
    const view = await runtime.view(VIEWER)
    expect(view.status).toBe('WAITING')
    expect(view.revision).toBe('3')
    expect(view.values[0]).toMatchObject({ value: null, quality: 'WAITING' })
  })

  test('跑过且有采样、周期内是 RUNNING（值真的读出来）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 7, intervalMillis: 5000,
      lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 7,
      value: 1.25, sampledAt: 999_000, recordedAt: 1_000_000,
    })
    // now 在「上跑 + interval*2」之内 → RUNNING。
    const view = await runtime.view(VIEWER, 1_008_000)
    expect(view.status).toBe('RUNNING')
    expect(view.values[0]).toMatchObject({
      value: 1.25, quality: 'GOOD', sampledAt: 999_000, alarm: 'NORMAL',
    })
  })

  test('超过 max(interval*2, 10000) 是 STALE；周期很短时 10 秒下限生效', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    // 周期 1 秒：两个周期只有 2 秒，但下限是 10 秒 —— 9 秒还不算 STALE。
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 1000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1,
      value: 1, sampledAt: 999_000,
    })
    expect((await runtime.view(VIEWER, 1_009_000)).status).toBe('RUNNING')
    expect((await runtime.view(VIEWER, 1_011_000)).status).toBe('STALE')
  })

  test('周期很长时判据用周期本身而不是 10 秒', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    // 周期 10 分钟 → 两个周期 20 分钟。15 分钟不该算 STALE。
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 600_000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1,
      value: 1, sampledAt: 999_000,
    })
    expect((await runtime.view(VIEWER, 1_000_000 + 15 * 60_000)).status).toBe('RUNNING')
    expect((await runtime.view(VIEWER, 1_000_000 + 21 * 60_000)).status).toBe('STALE')
  })

  test('跑过、没超时、但上次带错误是 ERROR', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 60_000,
      lastRunAt: 1_000_000, lastError: '采集失败：连接超时',
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1,
      value: 1, sampledAt: 999_000,
    })
    const view = await runtime.view(VIEWER, 1_030_000)
    expect(view.status).toBe('ERROR')
    // 错误原文进 `errors`（前端顶部提示条直接用）。
    expect(view.errors).toEqual(['采集失败：连接超时'])
  })

  test('ERROR 排在 WAITING 之后：从没跑过就是 WAITING，不是 ERROR', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, lastError: '上一轮失败',
    })
    // `lastRunAt` 缺省 + 无采样 → WAITING（先于 ERROR 判定）。
    expect((await runtime.view(VIEWER)).status).toBe('WAITING')
  })

  test('STALE 排在 ERROR 之前：停摆且带错的采集器报 STALE', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 1000,
      lastRunAt: 1_000_000, lastError: '上一轮失败',
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1, value: 1,
    })
    expect((await runtime.view(VIEWER, 1_020_000)).status).toBe('STALE')
  })
})

describe('view：采样与资产的筛选', () => {
  test('只有 VARIABLE 进 values；画面/函数/图元都不进', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertAsset(db, {
      id: '681510160000000009', tenantId: TENANT, code: 'main', name: 'main',
      kind: 'SCREEN', content: {},
    })
    await insertAsset(db, {
      id: '681511170000000003', tenantId: TENANT, code: 'calc', name: 'calc',
      kind: 'FUNCTION', content: {},
    })
    // 图元是全局目录（tenant 0），且 `kind='SYMBOL'` 本就被 SQL 排除。
    await insertAsset(db, {
      id: '681511170000000004', tenantId: GLOBAL_TENANT_ID, code: 'valve_01',
      name: 'valve_01', kind: 'SYMBOL', content: {},
    })
    await insertState(db, { tenantId: TENANT, enabled: false })
    const view = await runtime.view(VIEWER)
    expect(view.values.map((entry) => entry.code)).toEqual(['nh3n'])
  })

  test('别的租户的资产与采样都不进（租户隔离）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'mine', name: 'mine',
      kind: 'VARIABLE', content: {},
    })
    await insertAsset(db, {
      id: '681511170000000002', tenantId: OTHER_TENANT, code: 'theirs', name: 'theirs',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, { tenantId: TENANT, enabled: false })
    const view = await runtime.view(VIEWER)
    expect(view.values.map((entry) => entry.code)).toEqual(['mine'])
  })

  test('configuration_revision 不匹配的采样不采用（旧配置的值不能当新值）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 9, intervalMillis: 60_000, lastRunAt: 1_000_000,
    })
    // 采样属于第 8 版配置，当前是第 9 版 → 不能采用。
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 8, value: 99,
    })
    const view = await runtime.view(VIEWER, 1_010_000)
    // 采样集为空 → WAITING（不是 RUNNING，也不是把 99 显示出来）。
    expect(view.status).toBe('WAITING')
    expect(view.values[0]).toMatchObject({ value: null, quality: 'WAITING' })
  })

  test('已删除（deleted=1）的位号不进 values', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'gone', name: 'gone',
      kind: 'VARIABLE', content: {}, deleted: 1,
    })
    await insertState(db, { tenantId: TENANT, enabled: false })
    expect((await runtime.view(VIEWER)).values).toEqual([])
  })

  test('告警状态与限值原样透出，不在读侧重算', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 60_000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1,
      value: 42.5, sampledAt: 999_000, alarm: 'HIHI', alarmLimit: 40, alarmLevel: 'CRITICAL',
    })
    const view = await runtime.view(VIEWER, 1_010_000)
    expect(view.values[0]).toMatchObject({
      value: 42.5, alarm: 'HIHI', alarmLimit: 40, alarmLevel: 'CRITICAL',
    })
  })

  test('采样带了 error 时原样进 `message`（前端用它显示失败原因）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 60_000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1,
      value: null, quality: 'BAD', error: 'PLC 无响应', sampledAt: 999_000,
    })
    const view = await runtime.view(VIEWER, 1_010_000)
    expect(view.values[0]).toMatchObject({ value: null, quality: 'BAD', message: 'PLC 无响应' })
  })

  test('DISABLED 时即便有采样也置空值（停用的采集器不能显示上次数值）', async () => {
    const { db, runtime } = await harness()
    await insertAsset(db, {
      id: '681511170000000001', tenantId: TENANT, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, { tenantId: TENANT, enabled: false, revision: 1, lastRunAt: 1_000_000 })
    await insertLatest(db, {
      assetId: '681511170000000001', tenantId: TENANT, configurationRevision: 1, value: 7,
    })
    const view = await runtime.view(VIEWER, 1_010_000)
    expect(view.values[0]).toMatchObject({ value: null, quality: 'DISABLED' })
  })
})

describe('view：权限与租户', () => {
  test('没有租户上下文是 403，不是 500', async () => {
    const { runtime } = await harness()
    // `tenantId: null` 而不是 `undefined`：`exactOptionalPropertyTypes` 下
    // 「字段缺失」与「值为 undefined」是两件事，而这里要表达的是**没有租户**。
    const anonymous = callContext(principal({ userId: 1, tenantId: null, permissions: [] }))
    await expectPlatformError(runtime.view(anonymous), 'authorization', '运行态需要租户上下文')
  })

  test('空权限也能看运行态（画布不需要工程权限）', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, enabled: false })
    const view = await runtime.view(VIEWER)
    expect(view.status).toBe('DISABLED')
  })
})

describe('view：BIGINT 精度', () => {
  test('19 位雪花 asset_id 读出来能对上采样（不靠 driver 的 double）', async () => {
    const { db, runtime } = await harness()
    // 同一个位号的 id 在 SQLite 里是 INTEGER PRIMARY KEY（rowid 别名），
    // 而 latest.asset_id 是 BIGINT：两边都走 CAST(... AS TEXT) 才对得上。
    const id = '681511170000000123'
    await insertAsset(db, {
      id, tenantId: TENANT, code: 'nh3n', name: 'nh3n', kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 60_000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: id, tenantId: TENANT, configurationRevision: 1, value: 3.5, sampledAt: 999_000,
    })
    const view = await runtime.view(VIEWER, 1_010_000)
    expect(view.values).toHaveLength(1)
    expect(view.values[0]!.id).toBe(id)
    expect(view.values[0]!.value).toBe(3.5)
  })
})
