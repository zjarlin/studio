import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { httpContext, isPlatformError, principal } from '@zjarlin/platform-http-contract/shared'
import {
  ScadaRuntimeRepository,
  ScadaRuntimeService,
} from '../backend/index.ts'
import { GLOBAL_TENANT_ID } from '../shared/index.ts'
import {
  insertAsset,
  insertLatest,
  insertState,
  openScadaPostgres,
  openScadaSqlite,
  query,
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

const TENANT = '2002'
const OTHER_TENANT = '2001'
/** 只要租户上下文就够了：运行态视图**不要**求工程权限。 */
const VIEWER = httpContext(principal({ userId: 1, tenantId: TENANT, permissions: [] }))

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
  test('19 位租户按十进制文本精确命中设置与采样', async () => {
    const { db, runtime } = await harness()
    const largeTenant = '9223372036854775807'
    const context = httpContext(principal({ userId: 1, tenantId: largeTenant, permissions: [] }))
    await insertAsset(db, {
      id: '681511170000000091', tenantId: largeTenant, code: 'nh3n', name: 'nh3n',
      kind: 'VARIABLE', content: {},
    })
    await insertState(db, {
      tenantId: largeTenant, enabled: true, revision: 3, intervalMillis: 5000, lastRunAt: 1_000_000,
    })
    await insertLatest(db, {
      assetId: '681511170000000091', tenantId: largeTenant, configurationRevision: 3,
      value: 1.25, sampledAt: 999_000, recordedAt: 1_000_000,
    })
    const view = await runtime.view(context, 1_008_000)
    expect(view.revision).toBe('3')
    expect(view.values).toHaveLength(1)
    expect(view.values[0]).toMatchObject({ value: 1.25, quality: 'GOOD' })
  })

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
    const anonymous = httpContext(principal({ userId: 1, tenantId: null, permissions: [] }))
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

/**
 * `PUT /runtime`（配置提交）的用例。
 *
 * 这一组守的是「乐观锁真的锁住了」与「判定次序不换」两件事 —— 它们都不会在
 * 一次串行调用里暴露：把 `revision=revision+1` 写成「先读 3 再写 4」、
 * 把 `expectedRevision` 的比对去掉、或者把区间校验挪到事务外面，成功路径
 * **一条都不会变红**。所以每条用例都改成断言「失败时库里的值没变」
 * 或「成功时修订确实前进 1」。
 */
describe('configure：提交运行配置', () => {
  /** 一条有工程权限的上下文；`configure` 要求 `*:*` 或 `scada:engineering:access`。 */
  const ENGINEER = httpContext(
    principal({ userId: 1, tenantId: TENANT, permissions: ['scada:engineering:access'] }),
  )

  const VALID = {
    expectedRevision: '3',
    enabled: true,
    intervalMillis: 5000,
    historyEnabled: false,
    retentionDays: 7,
  } as const

  /** 库里那一行的原始值（用 `?` 占位符，夹具负责翻译风格）。 */
  async function stateRow(db: Db): Promise<Record<string, unknown> | undefined> {
    const result = await query(
      db,
      `SELECT revision, enabled, interval_millis, history_enabled, retention_days,
              next_run_at, run_token, lease_until, last_error
         FROM iot_scada_state WHERE tenant_id = ?`,
      [TENANT],
    )
    return result.rows[0]
  }

  test('修订对得上：配置落库、revision 前进 1，响应就是新的视图', async () => {
    const { db, runtime } = await harness()
    await insertState(db, {
      tenantId: TENANT, revision: 3, enabled: false, intervalMillis: 1000,
      historyEnabled: true, retentionDays: 30, lastRunAt: 1_000_000,
    })

    const view = await runtime.configure(ENGINEER, VALID)

    expect(view.revision).toBe('4')
    expect(view.enabled).toBe(true)
    expect(view.intervalMillis).toBe(5000)
    expect(view.historyEnabled).toBe(false)
    expect(view.retentionDays).toBe(7)
    // 返回的是「提交之后」的视图，不是「提交之后重新发一次 GET」：
    // Kotlin `configure()` 结尾就是 `return view()`。
    expect(view.status).toBe('WAITING')
  })

  test('三列被清：next_run_at / run_token / lease_until 归零，last_error 置 NULL', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3, lastError: '上一轮失败' })
    // 先把租约与错误写进去 —— `insertState` 只填了 `last_error`。
    await query(
      db,
      `UPDATE iot_scada_state SET next_run_at = ?, run_token = ?, lease_until = ?
        WHERE tenant_id = ?`,
      [999_000, 'token-abc', 999_000, TENANT],
    )

    await runtime.configure(ENGINEER, VALID)

    const row = await stateRow(db)
    expect(Number(row?.next_run_at)).toBe(0)
    expect(row?.run_token).toBeNull()
    expect(Number(row?.lease_until)).toBe(0)
    expect(row?.last_error).toBeNull()
  })

  test('过期修订 → 409，且库里的配置一个字节都没动', async () => {
    const { db, runtime } = await harness()
    await insertState(db, {
      tenantId: TENANT, revision: 5, enabled: false, intervalMillis: 1000, retentionDays: 30,
    })

    await expectPlatformError(
      runtime.configure(ENGINEER, { ...VALID, expectedRevision: '3' }),
      'conflict',
      '运行配置已被修改，请重新加载后保存',
    )

    const row = await stateRow(db)
    // 「先读出 revision 再比对」的写法在这条用例上也会红：它读到 5 之后
    // 直接抛错，但**并发**场景下两个提交都读到 5 就都能过。所以这里还要求
    // `revision` 没被推进 —— 只看错误码分不出「预检拦下」与「UPDATE 命中 0 行」。
    expect(Number(row?.revision)).toBe(5)
    expect(Number(row?.interval_millis)).toBe(1000)
    expect(Boolean(row?.enabled)).toBe(false)
  })

  test('expectedRevision 不是数字 → 当成 -1 → 409（Kotlin toLongOrNull() ?: -1）', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 0 })

    await expectPlatformError(
      runtime.configure(ENGINEER, { ...VALID, expectedRevision: 'abc' }),
      'conflict',
      '运行配置已被修改，请重新加载后保存',
    )
    // **不是 400**：Kotlin 把解不出来的字符串当 -1，于是它走的是「修订对不上」
    // 那条 409。换成 400 会让前端把「有人先改了」显示成「表单填错了」。
    expect(Number((await stateRow(db))?.revision)).toBe(0)
  })

  test('首次配置（库里没有状态行）：先建行再改，expectedRevision=0 就能成功', async () => {
    const { db, runtime } = await harness()

    const view = await runtime.configure(ENGINEER, { ...VALID, expectedRevision: '0' })

    // `revision` 从 0 变成 1：这条断言同时证明 `ensureStateRow()` 跑在 UPDATE 之前 ——
    // 顺序反过来时那句 UPDATE 命中 0 行，于是这里会拿到 409 而不是 '1'。
    expect(view.revision).toBe('1')
    expect(view.enabled).toBe(true)
    const row = await stateRow(db)
    expect(row?.revision).toBeDefined()
  })

  test('周期越界（999 / 3600001）→ 400，文案是 Kotlin 那一句', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3 })

    for (const intervalMillis of [999, 3_600_001, 0, -1]) {
      await expectPlatformError(
        runtime.configure(ENGINEER, { ...VALID, intervalMillis }),
        'validation',
        '运行周期须为 1 秒至 1 小时，历史保留须为 1 至 365 天',
      )
    }
    // 区间校验在**事务之外**：一条必然失败的请求不该先拿一次聚合锁。
    expect(Number((await stateRow(db))?.revision)).toBe(3)
  })

  test('保留天数越界（0 / 366）→ 400，同一句文案', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3 })

    for (const retentionDays of [0, 366, -1]) {
      await expectPlatformError(
        runtime.configure(ENGINEER, { ...VALID, retentionDays }),
        'validation',
        '运行周期须为 1 秒至 1 小时，历史保留须为 1 至 365 天',
      )
    }
    expect(Number((await stateRow(db))?.revision)).toBe(3)
  })

  test('边界值合法：周期 1000 / 3600000、保留 1 / 365 都能提交', async () => {
    const { db, runtime } = await harness()

    const lower = await runtime.configure(ENGINEER, {
      ...VALID, expectedRevision: '0', intervalMillis: 1000, retentionDays: 1,
    })
    expect(lower.intervalMillis).toBe(1000)
    expect(lower.retentionDays).toBe(1)

    const upper = await runtime.configure(ENGINEER, {
      ...VALID, expectedRevision: lower.revision, intervalMillis: 3_600_000, retentionDays: 365,
    })
    expect(upper.intervalMillis).toBe(3_600_000)
    expect(upper.retentionDays).toBe(365)
    expect(upper.revision).toBe(String(Number(lower.revision) + 1))
    expect(db).toBeDefined()
  })

  test('没有工程权限 → 403「需要工程权限」，且不写库', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: TENANT, revision: 3 })

    await expectPlatformError(
      runtime.configure(VIEWER, VALID),
      'authorization',
      '需要工程权限',
    )
    // 权限判在**最前面**：否则没有工程权限的人能靠 409/200 的差别把
    // 「当前聚合修订是多少」摸出来。
    expect(Number((await stateRow(db))?.revision)).toBe(3)
  })

  test('没有租户上下文 → 403「运行态需要租户上下文」', async () => {
    const { runtime } = await harness()
    const withoutTenant = httpContext(
      principal({ userId: 1, tenantId: null, permissions: ['scada:engineering:access'] }),
    )
    await expectPlatformError(
      runtime.configure(withoutTenant, VALID),
      'authorization',
      '运行态需要租户上下文',
    )
  })

  test('通配权限 *:* 也能提交（与工程码等价）', async () => {
    const { runtime } = await harness()
    const wildcard = httpContext(
      principal({ userId: 1, tenantId: TENANT, permissions: ['*:*'] }),
    )
    const view = await runtime.configure(wildcard, { ...VALID, expectedRevision: '0' })
    expect(view.revision).toBe('1')
  })

  test('租户隔离：别的租户的行不会被改', async () => {
    const { db, runtime } = await harness()
    await insertState(db, { tenantId: OTHER_TENANT, revision: 3, intervalMillis: 1000 })
    await insertState(db, { tenantId: TENANT, revision: 3, intervalMillis: 1000 })

    await runtime.configure(ENGINEER, VALID)

    const other = await query(
      db,
      `SELECT revision, interval_millis FROM iot_scada_state WHERE tenant_id = ?`,
      [OTHER_TENANT],
    )
    expect(Number(other.rows[0]?.revision)).toBe(3)
    expect(Number(other.rows[0]?.interval_millis)).toBe(1000)
  })

  test('expectedRevision 两侧空白与正号都归一（toLongOrNull 自己 trim）', async () => {
    const { runtime } = await harness()
    const view = await runtime.configure(ENGINEER, { ...VALID, expectedRevision: ' +0 ' })
    expect(view.revision).toBe('1')
  })
})

/**
 * `lockAggregate()` 的 PostgreSQL 真库用例。
 *
 * 这一组**默认跳过**（`TS_PG_URL` 未设时 `describe.skip`）：本包要在 Mac、CI、
 * 嵌入式交付里都能 `bun test` 通过，只有显式给了连接串才连库。
 *
 * 为什么单独一条：`lockAggregate()` 在 SQLite 上**直接 return**
 * （`AssemblySqlDialect.kt` 的 `if (!sqlite)`，桌面宿主是单连接单实例）。
 * 所以那句
 *
 * ```sql
 * SELECT pg_advisory_xact_lock(hashtextextended($1,0))
 * ```
 *
 * 在 sql.js 上一行都不会被执行 —— 语法错、`hashtextextended` 不存在（PG 14 才有）、
 * 或者把它放到事务外（锁会落在池化连接上然后立刻释放），三种缺陷在 sql.js 上
 * **全是绿的**。`configure()` 是第一个用它的写端点，正好在这一轮补。
 */
const pgUrl = process.env.TS_PG_URL
const pgSuite = pgUrl === undefined ? describe.skip : describe

pgSuite('configure：PostgreSQL 真库（聚合锁真的被执行）', () => {
  const ENGINEER = httpContext(
    principal({ userId: 1, tenantId: TENANT, permissions: ['scada:engineering:access'] }),
  )

  test('聚合锁、建行、乐观锁三句在 PG 上都成立', async () => {
    const openedHandle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(openedHandle)
    const { db } = openedHandle
    const runtime = new ScadaRuntimeService(new ScadaRuntimeRepository(db))

    // 库里没有状态行：`ensureStateRow()` 的 `insert … on conflict do nothing`
    // 是 PG 上的真语句（sql.js 那份走的是同一句，但 `do nothing` 的行为在
    // 两种方言上不同 —— PG 会真的跳过，sql.js 也是，但只有 PG 会因
    // `conflictOn` 拼错而报 `there is no unique or exclusion constraint`）。
    const created = await runtime.configure(ENGINEER, {
      expectedRevision: '0',
      enabled: true,
      intervalMillis: 5000,
      historyEnabled: false,
      retentionDays: 7,
    })
    expect(created.revision).toBe('1')
    expect(created.enabled).toBe(true)
    expect(created.intervalMillis).toBe(5000)

    // 第二句：带 `AND revision=$6` 的 UPDATE 在 PG 上必须命中 1 行 ——
    // `pg` 的 `rowCount` 与 sql.js 的 `getRowsModified()` 是两条完全不同的实现，
    // 只跑 sql.js 会漏掉「PG 上参数类型推不出来 → 0 行命中」那类缺陷。
    const updated = await runtime.configure(ENGINEER, {
      expectedRevision: created.revision,
      enabled: false,
      intervalMillis: 60_000,
      historyEnabled: true,
      retentionDays: 30,
    })
    expect(updated.revision).toBe('2')
    expect(updated.enabled).toBe(false)

    // 过期修订：0 行命中 → 409，且库里的值不变。
    await expectPlatformError(
      runtime.configure(ENGINEER, {
        expectedRevision: '1',
        enabled: true,
        intervalMillis: 1000,
        historyEnabled: true,
        retentionDays: 30,
      }),
      'conflict',
      '运行配置已被修改，请重新加载后保存',
    )
    // `BOOLEAN` 列在 PG 上是真布尔，`BIGINT` 是字符串（防精度丢失）：
    // 两边都由驱动的类型映射决定，这一句同时验两个。
    const row = await query(db, 'SELECT revision, enabled::text AS enabled FROM iot_scada_state', [])
    expect(String(row.rows[0]?.revision)).toBe('2')
    expect(String(row.rows[0]?.enabled)).toBe('false')
  })

  /**
   * `value` 是 JSON **标量**列：PostgreSQL 上必须 `cast(… as text)` 才与 sql.js 同形。
   *
   * 这一条是**回归**用例，不是新行为：`pg` 会把 `jsonb` 先 `JSON.parse` 再交给
   * 驱动，于是「字符串型采样值」到 `jsonValueOf()` 手里时已经是一个裸的
   * `运行` —— 它又不是合法 JSON，`JSON.parse` 抛异常 → `null`。而在 sql.js 上
   * 同一行是 JSON 原文 `"运行"`（带引号），parse 成功。两端给出不同的值，
   * 症状是「PG 部署上文本型点位全是空」。
   *
   * 数字与布尔看不出这个缺陷（它们 parse 与原样返回结果一致），所以必须专门
   * 用字符串值验一次。
   */
  test('字符串型采样值在 PG 上不会变成 null（`cast(… as text)` 的回归）', async () => {
    const openedHandle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(openedHandle)
    const { db } = openedHandle
    const runtime = new ScadaRuntimeService(new ScadaRuntimeRepository(db))

    await insertAsset(db, {
      id: '681511170000000071',
      tenantId: TENANT,
      code: 'pump_state',
      name: 'pump_state',
      kind: 'VARIABLE',
      content: {},
    })
    await insertState(db, {
      tenantId: TENANT, enabled: true, revision: 1, intervalMillis: 60_000, lastRunAt: 1_000_000,
    })
    // 文本型点位（枚举量）。`insertLatest` 写的是 JSON 原文，由 PG cast 进 jsonb。
    await insertLatest(db, {
      assetId: '681511170000000071', tenantId: TENANT, configurationRevision: 1,
      value: '运行', sampledAt: 999_000,
    })

    const view = await runtime.view(VIEWER, 1_010_000)
    expect(view.status).toBe('RUNNING')
    expect(view.values[0]).toMatchObject({ code: 'pump_state', value: '运行', quality: 'GOOD' })
  })
})
