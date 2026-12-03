import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { dto } from '@ts-grm/core'
import { textOf } from '../backend/index.ts'
import initSqlJs from 'sql.js'
import { Db } from '../backend/index.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'
import { expectNullableOrdering } from './support/null-order.ts'

/**
 * 读侧端口的**双方言**验收。
 *
 * 断言只写「业务看得到的形状」（键集、值、顺序、总数），不写 SQL 文本：
 * 读侧的意义就是「SQL 由 ORM 生成」，把 SQL 文本写进断言等于把 ORM 换回去。
 */

const PG_DATABASE = 'wt_grm_db_test'

/**
 * 视图里的 `id` 走 `textOf()` 而不是裸 `c.id`。
 *
 * 裸 `c.id` 在 sql.js 上会把 19 位编号舍入（见 `precision.test.ts` 的三路对照），
 * 于是「按 id 倒序取第一行」这条断言在两种方言上会得到不同的行。本仓所有对外
 * 响应里的编号都是**字符串**（`PostView.id: string`），所以视图本来就该走 cast。
 */
const PostSummary = dto.view(SystemPostProbe, (c) => [
  c.$formula.sql(textOf('id')),
  c.code,
  c.name,
  c.sort,
  c.status,
])

describe('读侧端口（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
    await db.connection().query(POST_DDL_PG)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('all / where / first / page / range', async () => {
    await expectReads(db)
  })

  // 可空列的 NULL 位置：PG 上是同义改写（默认就是这样），真正会红的是 sql.js 一侧
  // —— 仍然两边都跑，否则 PG 侧漏写 `nulls` 没人发现（判据见 `support/null-order.ts`）。
  test('排序的 NULL 位置按 PostgreSQL 语义', async () => {
    await expectReadRangeNullOrdering(db)
  })
})

describe('读侧端口（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
    await db.connection().query(POST_DDL_SQLITE)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('all / where / first / page / range', async () => {
    await expectReads(db)
  })

  test('排序的 NULL 位置按 PostgreSQL 语义（SQLite 默认相反）', async () => {
    await expectReadRangeNullOrdering(db)
  })
})

interface Summary {
  readonly id: unknown
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  readonly status: number
}

async function expectReads(db: Db): Promise<void> {
  const reads = db.reads(PostSummary)

  // 1) all：三行，键集合与视图声明一致（不会多读出 `remark` / `create_time`）。
  const all = (await reads.all()) as unknown as Summary[]
  expect(all).toHaveLength(3)
  expect(Object.keys(all[0] ?? {}).sort()).toEqual(['code', 'id', 'name', 'sort', 'status'])

  // 2) where：等值条件。
  const se = (await reads.where({ code: 'se' })) as unknown as Summary[]
  expect(se).toHaveLength(1)
  expect(se[0]?.name).toBe('项目经理')

  // 3) 脏键：`{ status: undefined }` 与「没有这条条件」同义，不能查出 0 行。
  const dirty = (await reads.where({ status: undefined })) as unknown as Summary[]
  expect(dirty).toHaveLength(3)

  // 4) first：命中 / 不命中。
  const hit = (await reads.first({ code: 'test' })) as Summary | null
  expect(hit?.name).toBe('测试')
  // 视图没声明 `remark`：读出来必须**没有这个键**（不是 undefined 值）。
  expect(Object.keys(hit ?? {})).not.toContain('remark')
  expect(await reads.first({ code: '不存在' })).toBeNull()

  // 5) page：总数、页数、边界标志。
  const firstPage = await reads.page({ pageNo: 1, pageSize: 2 })
  expect(firstPage.rows).toHaveLength(2)
  expect(firstPage.totalRowCount).toBe(3)
  expect(firstPage.totalPageCount).toBe(2)
  expect(firstPage.isFirstPage).toBe(true)
  expect(firstPage.isLastPage).toBe(false)
  const lastPage = await reads.page({ pageNo: 2, pageSize: 2 })
  expect(lastPage.rows).toHaveLength(1)
  expect(lastPage.isFirstPage).toBe(false)
  expect(lastPage.isLastPage).toBe(true)

  // 6) 「不限量」三写法必须同义（这是 el-pagination 的实际输入）。
  for (const pageSize of [-1, 0, 2147483647]) {
    const unlimited = await reads.page({ pageSize })
    expect(unlimited.rows).toHaveLength(3)
    expect(unlimited.totalRowCount).toBe(3)
    expect(unlimited.isLastPage).toBe(true)
  }

  // 7) range + order：`id desc` 的第一行是那个 19 位编号。
  const ordered = (await reads.range({ limit: 1, order: [{ property: 'id', direction: 'desc' }] })) as unknown as Summary[]
  expect(ordered).toHaveLength(1)
  expect(String(ordered[0]?.id)).toBe(String(BIG_ID))

  // 8) range + offset：跳过最大的那行之后是 `test`。
  const skipped = (await reads.range({
    limit: 1,
    offset: 1,
    order: [{ property: 'id', direction: 'desc' }],
  })) as unknown as Summary[]
  expect(skipped[0]?.code).toBe('test')

  // 9) criteria + range 组合：种子里 `status: 0` 的是 `se` 与 `test` 两行，
  //    第三行（19 位编号那行）是 `status: 1`。断言 2 而不是 3 —— 这条用例的价值
  //    就在于「条件真的进了 WHERE」，写成 3 会因为种子里刚好有两行而漏掉回归。
  const narrowed = await reads.range({ limit: 10, criteria: { status: 0 } })
  expect(narrowed).toHaveLength(2)
  const enabled = await reads.range({ limit: 10, criteria: { status: 1 } })
  expect(enabled).toHaveLength(1)
  expect(String((enabled[0] as unknown as Summary)?.id)).toBe(String(BIG_ID))

  // 10) count：`page` 的 `total` 口径。三个数字互不相同，所以「取错了哪一个」
  //     一定被抓住 —— 无条件 3 行、`status=0` 2 行、`status=9` 0 行。
  expect(await reads.count()).toBe(3)
  expect(await reads.count({ status: 0 })).toBe(2)
  expect(await reads.count({ status: 9 })).toBe(0)
  // 脏键同义：`{ status: undefined }` 不该变成「status = NULL」而数出 0 行。
  expect(await reads.count({ status: undefined })).toBe(3)

  // 11) page + order：「不限量」的三种写法也要走同一份排序。
  //
  //     这一条守的是一个真实分支：`pageSize: -1` 在 `findPage` 那里是非法值，
  //     端口把它折算成 `findRange`。若那一条路径忘了传 `orders`，同一个端点的
  //     「不限量」与「限量」会给出相反的次序 —— 而两边的 `rows.length` 都对。
  const lastIdFirst = [{ property: 'id', direction: 'desc' as const }]
  const limited = await reads.page({ pageNo: 1, pageSize: 1, order: lastIdFirst })
  expect(String((limited.rows[0] as unknown as Summary)?.id)).toBe(String(BIG_ID))
  for (const pageSize of [-1, 0, 2147483647]) {
    const unlimited = await reads.page({ pageSize, order: lastIdFirst })
    expect(unlimited.rows).toHaveLength(3)
    expect(String((unlimited.rows[0] as unknown as Summary)?.id)).toBe(String(BIG_ID))
    expect(String((unlimited.rows[2] as unknown as Summary)?.id)).not.toBe(String(BIG_ID))
  }
  // 不给 `order` 时仍然可用（退回数据库物理顺序），且总数不变。
  const unordered = await reads.page({ pageSize: -1 })
  expect(unordered.rows).toHaveLength(3)
  expect(unordered.totalRowCount).toBe(3)
}

/**
 * `read.ts` 的 `ordersOf()` 有没有把 `nulls` 交给 ts-grm。
 *
 * 走 `range()` 而不是 `page()`：`page()` 在「不限量」那一支会绕到 `findRange`，
 * 两条路径最终都过 `ordersOf()`，但 `range()` 是最短的一条 —— 这里要验的是排序
 * 声明本身，不是分页折算。`remark` 不在视图里：排序列不必进投影，SQL 完全允许。
 */
async function expectReadRangeNullOrdering(db: Db): Promise<void> {
  const reads = db.reads(PostSummary)
  await expectNullableOrdering(async (direction) => {
    const rows = (await reads.range({
      limit: 10,
      order: [{ property: 'remark', direction }],
    })) as unknown as Summary[]
    return rows.map((row) => row.code)
  })
}

describe('同进程多份内存库互不顶替', () => {
  /**
   * ## 这条用例守的是一个**已实测的缺陷**
   *
   * sql.js 方言曾经把内存库挂在模块级变量上（`useSqlJsDatabase(raw)` + 全局
   * `activeDatabase`）。那在「一个进程一个应用」时成立，而本仓的常态是**同进程多个
   * 应用**：契约测试每条用例起一个应用（各自一份内存库）、`createApp()` 会被重复调用、
   * 浏览器形态重建应用也走同一路径。
   *
   * 全局变量的后果是「后建的应用把先建的库顶掉」：所有 `DbConnection` 都指向最后
   * 设置的那一份。症状是「甲用例的写入出现在乙用例的表里」，而两边的断言各自
   * 都「有时对」——比直接报错难查得多。
   *
   * 现在句柄是**连接参数**（`DbConnectOptions.sqlJsDatabase`），下面两条连接各自
   * 指向自己的库；写进 A 的行在 B 里读不到，正是这条修复的判据。
   */
  test('两条连接各写各的库，互相看不见', async () => {
    const SQL = await initSqlJs()
    // 两份独立的空库。**不跑迁移**：这里要验的是连接绑定，不是表结构。
    const first = await openSqlJs(SQL as never)
    const second = await openSqlJs(SQL as never)
    try {
      // 两个库各自建同名表（DDL 相同，数据不同）。
      for (const opened of [first, second]) {
        opened.db.registerModels('probe', [SystemPostProbe])
        await opened.db.ready()
        await opened.db.connection().query(POST_DDL_SQLITE)
      }
      await seedPosts(first.db.connection())

      const inFirst = await first.db.connection().query<{ c: number }>('select count(*) as c from system_post_probe')
      const inSecond = await second.db.connection().query<{ c: number }>('select count(*) as c from system_post_probe')
      expect(Number(inFirst.rows[0]?.c ?? 0)).toBe(3)
      // 关键断言：第二份库是空的。若句柄还是模块级全局，这里会读到 3 ——
      // 两条连接都打在最后设置的那份库上。
      expect(Number(inSecond.rows[0]?.c ?? 0)).toBe(0)
    } finally {
      await first.dispose()
      await second.dispose()
    }
  })

  test('不给句柄：报错点名该给什么，不自己造空库', async () => {
    const root = new Context()
    // 不传 `sqlJsDatabase` / `sqlJs`：驱动必须**拒绝**而不是默默建一个空库。
    // 造空库的后果是「迁移跑的库」与「业务读写的库」变成两份（业务表 no such table），
    // 而两份库各自都自洽，极难定位。
    const fiber = await root.plugin(Db, { driver: 'sqljs', options: {} })
    try {
      const db = root.grmDb as Db
      db.registerModels('probe', [SystemPostProbe])
      await db.ready()
      // `connection()` 是同步的（惰性建池），所以这里用 `toThrow` 而不是 rejects。
      expect(() => db.connection()).toThrow(/缺建库能力/)
    } finally {
      await fiber.dispose()
    }
  })
})
