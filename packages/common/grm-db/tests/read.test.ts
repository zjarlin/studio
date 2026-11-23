import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto } from '@ts-grm/core'
import { textOf } from '../backend/index.ts'
import initSqlJs from 'sql.js'
import { Db } from '../backend/index.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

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
}
