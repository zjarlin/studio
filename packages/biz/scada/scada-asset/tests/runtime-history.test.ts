import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { httpContext, isPlatformError, principal } from '@zjarlin/platform-http-contract/shared'
import { ScadaRuntimeRepository, ScadaRuntimeService } from '../backend/index.ts'
import {
  insertAsset,
  insertHistory,
  openScadaPostgres,
  openScadaSqlite,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * `GET /history`（位号采样历史）的**真 sql.js 库**用例。
 *
 * 这一层的可观测行为只有五件事，全部在这里验，且全部属于「换成另一种写法
 * 也能跑、但结果会悄悄变」的那一类：
 *
 * | 判据 | 换成别的会怎样 |
 * | --- | --- |
 * | `recorded_at >= from AND recorded_at < to` | 右开改右闭 → 跨窗口翻页时同一条重复出现 |
 * | `ORDER BY recorded_at DESC, id DESC` | 只按时间 → 同一毫秒的多条在两次查询间换序 |
 * | `total` 用同一组时间条件 | 用 `list.length` → 前端算出比实际多的页数 |
 * | 判据次序（区间 → 形状 → 归属） | 换序 → 同一个坏请求在 JVM 与 TS 上得到不同文案 |
 * | `value` 两方言收敛 | 交给驱动 → sql.js 给字符串 `1`、PG 给数字 `1` |
 *
 * 不用记录式假库：它只会把 SQL 抄一遍再断言它等于自己 —— 而上面五条里有四条
 * 的正确性取决于**数据库真的这么排、真的这么截**。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'

/**
 * 一个**没有任何权限码**的普通查看者。
 *
 * `history()` 的第一句是 `assets.authorize()` 的读那一半 —— 它只要求租户。
 * 给这一组用例一个无权限主体，是为了让「把工程码判据也加到这条端点上」这种
 * 重构在测试阶段就红（否则它会静默上线成「看曲线要有编辑权限」）。
 */
const VIEWER = httpContext(principal({ userId: 1, tenantId: TENANT, permissions: [] }))

/** 有工程权限的主体：用来证明权限**不是**这条端点的判据。 */
const ENGINEER = httpContext(
  principal({ userId: 1, tenantId: TENANT, permissions: ['scada:engineering:access'] }),
)

/** 19 位雪花号：`Number(...)` 会把它舍成 `…064`，所以全程用字符串传。 */
const ASSET_ID = '681511170000000061'
const OTHER_ASSET_ID = '681511170000000062'

async function harness(): Promise<{ readonly db: Db; readonly runtime: ScadaRuntimeService }> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  return {
    db: handle.db,
    runtime: new ScadaRuntimeService(new ScadaRuntimeRepository(handle.db)),
  }
}

/** 一条位号资产（默认 `kind='VARIABLE'`）。 */
async function seedVariable(
  db: Db,
  options: {
    readonly id?: string
    readonly tenantId?: string
    readonly kind?: string
    readonly deleted?: number
  } = {},
): Promise<string> {
  const id = options.id ?? ASSET_ID
  await insertAsset(db, {
    id,
    tenantId: options.tenantId ?? TENANT,
    code: 'nh3n',
    name: 'nh3n',
    kind: options.kind ?? 'VARIABLE',
    content: { unit: 'mg/L' },
    deleted: options.deleted ?? 0,
  })
  return id
}

/**
 * 调用被测方法，参数按**路由层交出来的形状**给：`assetId` / `from` / `to` 是
 * 字符串，`pageNo` / `pageSize` 是 number。用 number 传时间戳会让
 * 「`int64OrNull` 收字符串」这条实现细节永远测不到。
 */
function history(
  runtime: ScadaRuntimeService,
  overrides: {
    readonly context?: ReturnType<typeof httpContext>
    readonly assetId?: string
    readonly from?: number
    readonly to?: number
    readonly pageNo?: number
    readonly pageSize?: number
  } = {},
): Promise<unknown> {
  return runtime.history(
    overrides.context ?? VIEWER,
    overrides.assetId ?? ASSET_ID,
    String(overrides.from ?? 1_000),
    String(overrides.to ?? 2_000),
    overrides.pageNo ?? 1,
    overrides.pageSize ?? 10,
  )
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

const RANGE_ERROR = '历史范围须不超过 31 天，页码与每页 1 至 100 条须有效'
const NOT_FOUND_ERROR = '变量不存在或不属于当前租户'
const BAD_ID_ERROR = '变量标识无效'
const NO_TENANT_ERROR = '运行态需要租户上下文'

describe('history：时间窗右开与排序', () => {
  test('`recorded_at = from` 进本页、`= to` 不进（右开区间）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // 三条卡在边界上：下界、上界、上界。把 `<` 写成 `<=` 时第三条会进本页，
    // 而相邻两个窗口的翻页正是靠这一毫秒不重叠。
    await insertHistory(db, { id: 1, assetId: ASSET_ID, recordedAt: 1_000, value: '1' })
    await insertHistory(db, { id: 2, assetId: ASSET_ID, recordedAt: 1_999, value: '2' })
    await insertHistory(db, { id: 3, assetId: ASSET_ID, recordedAt: 2_000, value: '3' })

    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly { id: string }[]
      total: number
    }
    expect(page.list.map((row) => row.id)).toEqual(['2', '1'])
    // `total` 与窗口同一组条件：`= to` 那条既不在 list 里也不在 total 里。
    expect(page.total).toBe(2)
  })

  test('同一毫秒的多条按 id DESC 兜顺序（两次查询不会换序）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const id of [11, 12, 13]) {
      await insertHistory(db, { id, assetId: ASSET_ID, recordedAt: 1_500, value: String(id) })
    }
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly { id: string }[]
    }
    // 只按 `recorded_at DESC` 时这个顺序由存储层自由决定；带 `id DESC` 之后
    // 「加载更多」的分页边界才是确定的。
    expect(page.list.map((row) => row.id)).toEqual(['13', '12', '11'])
  })

  test('主序是 `recorded_at DESC`、次序才是 `id DESC`（不是按 id 排）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // id 与时间反相关：只按 id 排会得到完全相反的答案。
    await insertHistory(db, { id: 21, assetId: ASSET_ID, recordedAt: 1_900, value: '1' })
    await insertHistory(db, { id: 22, assetId: ASSET_ID, recordedAt: 1_800, value: '2' })
    await insertHistory(db, { id: 23, assetId: ASSET_ID, recordedAt: 1_100, value: '3' })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly { id: string }[]
    }
    expect(page.list.map((row) => row.id)).toEqual(['21', '22', '23'])
  })
})

describe('history：total 与分页', () => {
  test('`total` 是全窗口条数，不是 `list.length`', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const id of [31, 32, 33, 34, 35]) {
      await insertHistory(db, { id, assetId: ASSET_ID, recordedAt: 1_000 + id, value: String(id) })
    }
    const first = await history(runtime, { from: 1_000, to: 2_000, pageNo: 1, pageSize: 2 }) as {
      list: readonly { id: string }[]
      total: number
    }
    // 一页 2 条、总数 5：`total` 拿 `list.length` 的话前端只会画出一页。
    expect(first.list).toHaveLength(2)
    expect(first.total).toBe(5)
    expect(first.list.map((row) => row.id)).toEqual(['35', '34'])
  })

  test('最后一页拿剩余条数；越过末页是空 list + 真实 total', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const id of [41, 42, 43]) {
      await insertHistory(db, { id, assetId: ASSET_ID, recordedAt: 1_000 + id, value: String(id) })
    }
    const last = await history(runtime, { from: 1_000, to: 2_000, pageNo: 2, pageSize: 2 }) as {
      list: readonly { id: string }[]
      total: number
    }
    expect(last.list.map((row) => row.id)).toEqual(['41'])
    expect(last.total).toBe(3)

    // 越过末页**不是** 400：`pageNo` 在 1..100000 内就合法，空页只是空页。
    // 但 `total` 仍要真实 —— 否则前端会以为「一条历史都没有」。
    const beyond = await history(runtime, { from: 1_000, to: 2_000, pageNo: 3, pageSize: 2 }) as {
      list: readonly { id: string }[]
      total: number
    }
    expect(beyond.list).toEqual([])
    expect(beyond.total).toBe(3)
  })

  test('窗口内一条都没有 → `{ list: [], total: 0 }`', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // 有历史但全在窗口之外：证证明空页不是「表本来就没数据」那种平凡情况。
    await insertHistory(db, { id: 51, assetId: ASSET_ID, recordedAt: 9_000, value: '1' })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly unknown[]
      total: number
    }
    expect(page.list).toEqual([])
    expect(page.total).toBe(0)
  })

  test('别的位号的行不进本页（`asset_id` 过滤）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await seedVariable(db, { id: OTHER_ASSET_ID })
    await insertHistory(db, { id: 61, assetId: ASSET_ID, recordedAt: 1_500, value: '1' })
    await insertHistory(db, { id: 62, assetId: OTHER_ASSET_ID, recordedAt: 1_500, value: '2' })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly { id: string }[]
      total: number
    }
    expect(page.list.map((row) => row.id)).toEqual(['61'])
    expect(page.total).toBe(1)
  })
})

describe('history：行形状（两方言收敛）', () => {
  test('七个字段逐一同形，`error` 列映射成 `message`', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await insertHistory(db, {
      id: 71,
      assetId: ASSET_ID,
      tenantId: TENANT,
      configurationRevision: 4,
      sampledAt: 1_400,
      recordedAt: 1_500,
      value: '1',
      quality: 'GOOD',
      error: null,
    })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly Record<string, unknown>[]
    }
    const row = page.list[0]!
    expect(row.id).toBe('71')
    // 修订号是 `BIGINT` 的精确投影：19 位修订过 `number` 会丢精度，所以给字符串。
    expect(row.configurationRevision).toBe('4')
    expect(row.sampledAt).toBe(1_400)
    expect(row.recordedAt).toBe(1_500)
    expect(row.quality).toBe('GOOD')
    // 库列叫 `error`、响应字段叫 `message`（Kotlin 同名）：改名会破坏前端契约。
    expect('error' in row).toBe(false)
    // 空 `error` 不该变成空串 message。
    expect('message' in row).toBe(false)
  })

  test('`value` 的 JSON 原文收敛成 JS 值（不是把字符串原样交出去）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    const cases: readonly {
      readonly id: number
      readonly recordedAt: number
      readonly value: string
      readonly expected: unknown
    }[] = [
      { id: 81, recordedAt: 1_100, value: '1', expected: 1 },
      // 前端 `VariableHistoryRow.value` 是 `number | string | boolean | null`：
      // 串与布尔都要从 JSON 原文还原，否则 `"1"` 与 `1` 在图上会变成两个点。
      { id: 82, recordedAt: 1_200, value: '"abc"', expected: 'abc' },
      { id: 83, recordedAt: 1_300, value: 'true', expected: true },
      { id: 84, recordedAt: 1_400, value: 'null', expected: null },
      { id: 85, recordedAt: 1_500, value: '{"a":1}', expected: { a: 1 } },
    ]
    for (const entry of cases) {
      await insertHistory(db, {
        id: entry.id,
        assetId: ASSET_ID,
        recordedAt: entry.recordedAt,
        value: entry.value,
      })
    }
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly { recordedAt: number; value: unknown }[]
    }
    const byTime = new Map(page.list.map((row) => [row.recordedAt, row.value]))
    for (const entry of cases) {
      expect(byTime.get(entry.recordedAt)).toEqual(entry.expected)
    }
  })

  test('`sampled_at` 为空时响应里**没有** `sampledAt` 这个键（不是 null）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await insertHistory(db, { id: 91, assetId: ASSET_ID, sampledAt: null, recordedAt: 1_500, value: '1' })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly Record<string, unknown>[]
    }
    // 可选字段 vs 显式 null：Kotlin 的 `sampledAt: Long?` 序列化时省略空值，
    // 前端按 `row.sampledAt` 是否有值分支 —— 变成 null 会让它走进另一个分支。
    expect('sampledAt' in page.list[0]!).toBe(false)
  })

  test('`error` 非空时映射成 `message`（与 `quality` 是两件事）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await insertHistory(db, {
      id: 92,
      assetId: ASSET_ID,
      recordedAt: 1_500,
      value: 'null',
      quality: 'BAD',
      error: '读取超时',
    })
    const page = await history(runtime, { from: 1_000, to: 2_000 }) as {
      list: readonly Record<string, unknown>[]
    }
    expect(page.list[0]!.quality).toBe('BAD')
    expect(page.list[0]!.message).toBe('读取超时')
  })
})

describe('history：时间窗与分页的判据', () => {
  /** 一条合法基线；每个用例只改一个字段，失败时能立刻看出是哪个判据没生效。 */
  const BASE = { from: 1_000, to: 2_000, pageNo: 1, pageSize: 10 } as const

  test('`from < 0` → 400 范围那一句', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await expectPlatformError(history(runtime, { ...BASE, from: -1 }), 'validation', RANGE_ERROR)
  })

  test('`to <= from` → 400（零宽与倒序都算）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const [from, to] of [[1_000, 1_000], [2_000, 1_000]] as const) {
      await expectPlatformError(history(runtime, { ...BASE, from, to }), 'validation', RANGE_ERROR)
    }
  })

  test('跨度 31 天整通过、31 天 + 1 毫秒 → 400', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    const span = 31 * 86_400_000
    // 边界两侧各一次：`>` 写成 `>=` 会把合法的最宽窗口也挡掉，
    // 而用户看到的是「查一个月」这个最常见操作直接报错。
    const widest = await history(runtime, { ...BASE, from: 1_000, to: 1_000 + span }) as {
      total: number
    }
    expect(widest.total).toBe(0)
    await expectPlatformError(
      history(runtime, { ...BASE, from: 1_000, to: 1_000 + span + 1 }),
      'validation',
      RANGE_ERROR,
    )
  })

  test('`pageNo` 越界（0 / 100001）→ 400，上界本身合法', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const pageNo of [0, -1, 100_001]) {
      await expectPlatformError(history(runtime, { ...BASE, pageNo }), 'validation', RANGE_ERROR)
    }
    // 上界本身合法（与 Kotlin `pageNo !in 1..100000` 逐字一致）。
    const highest = await history(runtime, { ...BASE, pageNo: 100_000 }) as { total: number }
    expect(highest.total).toBe(0)
  })

  test('`pageSize` 越界（0 / 101）→ 400，100 合法', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const pageSize of [0, -1, 101]) {
      await expectPlatformError(history(runtime, { ...BASE, pageSize }), 'validation', RANGE_ERROR)
    }
    const largest = await history(runtime, { ...BASE, pageSize: 100 }) as { total: number }
    expect(largest.total).toBe(0)
  })

  test('毫秒时间戳（1.7e12）不被 int32 判据挡掉', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // 十二位时间戳越过 int32 上界：按 `Int` 判的实现在这里会对每一条合法请求报 400。
    const now = 1_765_000_000_000
    const page = await history(runtime, { ...BASE, from: now, to: now + 60_000 }) as {
      total: number
    }
    expect(page.total).toBe(0)
  })

  test('跨度超 31 天时即使 `pageNo` 也坏，报的仍是同一句（判据合成一句）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // 三个判据共用一句文案是 Kotlin 原文：它把五个条件写在同一个 `if` 里。
    await expectPlatformError(
      history(runtime, { ...BASE, to: 1_000 + 40 * 86_400_000, pageNo: 0 }),
      'validation',
      RANGE_ERROR,
    )
  })
})

describe('history：`assetId` 的形状与归属', () => {
  test('不是 int64 → 400「变量标识无效」（不是「格式错误」）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    for (const assetId of ['abc', '', '1.0', '12a', '0x1f', '1e3', '1 2']) {
      await expectPlatformError(history(runtime, { assetId }), 'validation', BAD_ID_ERROR)
    }
    // `-1` **不是**形状错：`"-1".toLongOrNull()` 在 Kotlin 上是 `-1L`，于是它走到
    // 归属判据那一句。把形状判据写成「只收正整数」会让这个请求换个文案。
    await expectPlatformError(history(runtime, { assetId: '-1' }), 'validation', NOT_FOUND_ERROR)
  })

  test('两侧空白与正号照 Kotlin `toLongOrNull()` 归一', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await insertHistory(db, { id: 101, assetId: ASSET_ID, recordedAt: 1_500, value: '1' })
    // Kotlin 的 `toLongOrNull()` 自己 trim：`" 681…061 "` 就是那个号。判成非法
    // 会让「从表格里复制过来的 id 带了空格」变成 400。
    for (const assetId of [` ${ASSET_ID} `, `+${ASSET_ID}`]) {
      const page = await history(runtime, { assetId }) as { total: number }
      expect(page.total).toBe(1)
    }
  })

  test('位号不存在 → 400「变量不存在或不属于当前租户」', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await expectPlatformError(
      history(runtime, { assetId: '681511170000000099' }),
      'validation',
      NOT_FOUND_ERROR,
    )
  })

  test('别的租户的同号资产 → 400（历史表只按 asset_id 存行，这一句挡越权读）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db, { tenantId: OTHER_TENANT })
    // 历史行照写：少了归属判据的话这里会真的把别家的曲线交出去。
    await insertHistory(db, {
      id: 111,
      assetId: ASSET_ID,
      tenantId: OTHER_TENANT,
      recordedAt: 1_500,
      value: '1',
    })
    await expectPlatformError(history(runtime), 'validation', NOT_FOUND_ERROR)
  })

  test('`kind` 不是 `VARIABLE`（画面/图元）→ 400', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db, { kind: 'SCREEN' })
    await expectPlatformError(history(runtime), 'validation', NOT_FOUND_ERROR)
  })

  test('已删除的位号**仍可**读到历史（Kotlin 那句不过滤 `deleted`）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db, { deleted: 1 })
    await insertHistory(db, { id: 121, assetId: ASSET_ID, recordedAt: 1_500, value: '1' })
    // 这一条是**照抄**而不是「更合理」：Kotlin 的归属查询是
    // `WHERE id=? AND tenant_id=? AND kind='VARIABLE'`，没有 `deleted=0`。
    // 加上它会让「回收站里的位号」在曲线上变成 400，而用户刚删掉它正是想
    // 回看最后一段数据。迁移期两端必须给同一种答案。
    const page = await history(runtime) as { total: number }
    expect(page.total).toBe(1)
  })
})

describe('history：判据次序', () => {
  test('范围也坏、`assetId` 也坏 → 报范围那一句（与 JVM 同一句）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    // Kotlin 先解析参数、判区间，再进 `database.read` 解 `assetId`。次序反过来
    // 会让同一个坏请求在两端得到不同文案，而前端按文案给不同提示。
    await expectPlatformError(
      history(runtime, { assetId: 'abc', from: 0, to: 0 }),
      'validation',
      RANGE_ERROR,
    )
  })

  test('范围合法但位号不存在 → 归属那一句（不是范围那句）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await expectPlatformError(
      history(runtime, { assetId: '681511170000000099' }),
      'validation',
      NOT_FOUND_ERROR,
    )
  })
})

describe('history：权限', () => {
  test('没有工程权限的查看者也能读（这条端点只要求租户）', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    await insertHistory(db, { id: 131, assetId: ASSET_ID, recordedAt: 1_500, value: '1' })
    const page = await history(runtime, { context: VIEWER }) as { total: number }
    expect(page.total).toBe(1)
    // 有工程权限的人看到的完全一样：权限不是判据的一部分。
    const engineer = await history(runtime, { context: ENGINEER }) as { total: number }
    expect(engineer.total).toBe(1)
  })

  test('没有租户上下文 → 403，且在参数判据之前', async () => {
    const { db, runtime } = await harness()
    await seedVariable(db)
    const withoutTenant = httpContext(principal({ userId: 1, tenantId: null, permissions: [] }))
    // 参数同时也坏（`from=0`）：403 优先，否则外部能靠错误码的差别探出
    // 「这条端点存在吗」。与 `/runtime` 的 `requireTenant()` 同一句文案。
    await expectPlatformError(
      history(runtime, { context: withoutTenant, from: 0, to: 0 }),
      'authorization',
      NO_TENANT_ERROR,
    )
  })
})

/**
 * PostgreSQL 真库：`value` 那一列的方言差异只有真库能测。
 *
 * sql.js 上 `value` 是 `TEXT`（交回字符串），PG 上是 `JSONB`（`pg` 交回**已解析
 * 的对象/数字**）。`jsonValueOf()` 的两支就是为这两条路径写的 —— 只跑 sql.js
 * 时「`typeof value !== 'string'` 直接返回」那一支永远不执行，于是 PG 上会不会
 * 把 `1` 变成 `"1"` 完全没验过。
 *
 * `recorded_at` 在 PG 上是 `BIGINT`（`pg` 交回字符串），`numberOf()` 的
 * `Number(...)` 那一支同样只在真库上生效。
 */
const pgUrl = process.env.TS_PG_URL
const pgSuite = pgUrl === undefined ? describe.skip : describe

pgSuite('history：PostgreSQL 真库（JSONB 与 BIGINT 的映射）', () => {
  test('jsonb 的值直接就是 JS 值、BIGINT 的时间戳收敛成 number', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const runtime = new ScadaRuntimeService(new ScadaRuntimeRepository(db))

    await insertAsset(db, {
      id: ASSET_ID,
      tenantId: TENANT,
      code: 'nh3n',
      name: 'nh3n',
      kind: 'VARIABLE',
      content: { unit: 'mg/L' },
    })
    // 三个不同 JSON 形状：数字、串、对象。`insertHistory` 交的是**原文**，
    // 由 PG 自己 cast 进 jsonb。
    await insertHistory(db, { id: 141, assetId: ASSET_ID, recordedAt: 1_700_000_001_000, value: '1' })
    await insertHistory(db, { id: 142, assetId: ASSET_ID, recordedAt: 1_700_000_002_000, value: '"abc"' })
    await insertHistory(db, { id: 143, assetId: ASSET_ID, recordedAt: 1_700_000_003_000, value: '{"a":1}' })

    const page = await runtime.history(
      VIEWER,
      ASSET_ID,
      '1700000000000',
      '1700000004000',
      1,
      10,
    ) as { list: readonly { recordedAt: number; value: unknown }[]; total: number }

    expect(page.total).toBe(3)
    expect(page.list.map((row) => row.recordedAt)).toEqual([
      1_700_000_003_000,
      1_700_000_002_000,
      1_700_000_001_000,
    ])
    // 关键两条：jsonb 的对象**不能**被再 `JSON.parse` 一次（那是 TypeError），
    // 数字也**不能**被当成字符串交出去（前端画图会得到 NaN）。
    expect(page.list[0]!.value).toEqual({ a: 1 })
    expect(page.list[1]!.value).toBe('abc')
    expect(page.list[2]!.value).toBe(1)
  })

  test('右开区间与 `cast(… as text)` 的编号投影在 PG 上都成立', async () => {
    const handle = await openScadaPostgres(pgUrl!, postgresDriver)
    opened.push(handle)
    const { db } = handle
    const runtime = new ScadaRuntimeService(new ScadaRuntimeRepository(db))

    await insertAsset(db, {
      id: ASSET_ID,
      tenantId: TENANT,
      code: 'nh3n',
      name: 'nh3n',
      kind: 'VARIABLE',
      content: {},
    })
    // 19 位编号：`BIGINT` 走 `cast(… as text)` 才是精确的（描述符声明 `bigint`
    // 之后由 `queries()` 主动 cast），这条投影在 sql.js 与 PG 上都要验。
    const bigId = '6815111700000000901'
    await insertHistory(db, {
      id: bigId,
      assetId: ASSET_ID,
      configurationRevision: '6815111700000000002',
      recordedAt: 1_700_000_001_000,
      value: '1',
    })
    await insertHistory(db, { id: 151, assetId: ASSET_ID, recordedAt: 1_700_000_005_000, value: '2' })

    const page = await runtime.history(
      VIEWER,
      ASSET_ID,
      '1700000000000',
      '1700000005000',
      1,
      10,
    ) as { list: readonly { id: string; configurationRevision: string }[]; total: number }
    // 右开：`= to` 那条（id=151）不在这一页，也不在 total 里。
    expect(page.total).toBe(1)
    expect(page.list[0]!.id).toBe(bigId)
    expect(page.list[0]!.configurationRevision).toBe('6815111700000000002')
  })
})
