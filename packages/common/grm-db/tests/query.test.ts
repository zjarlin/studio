import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, type QueryPort } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

/**
 * 谓词读端口（`db.queries()`）的**双方言**验收。
 *
 * ## 这一条端口存在的理由
 *
 * `db.reads()` 的条件只能是 `Criteria`（等值 / `$in` / `$icontains` 那组固定操作符），
 * 而旧协议的条件层产出的是**谓词**：`%=and=`、显式 `EXACT` 的 `ilike`、租户列、
 * `json_each`。所以「条件来自请求」的读走这条端口。
 *
 * ## 本文件守的四件事
 *
 * 1. **投影口径与 `db.view()` 一致**：编号列 `cast(… as text)`，两种方言都精确到
 *    19 位。两个入口各写一份投影是必要的（`dto.view` 的产物在 `createQuery().select()`
 *    上会抛 `projection.selections[key].accept is not a function`，见 `backend/query.ts`
 *    文件头），但**口径必须同源** —— 所以这里用与 `read.test.ts` 相同的 `BIG_ID`。
 * 2. **分页不用 `fetchPage`**：它在 map 投影上是坏的，而且会把越界页号钳回去
 *    （`pageNo=99` 回最后一页）。旧协议回的是 `{rows: [], totalRowCount: <真实总数>}`。
 * 3. **`fetchCount()` 的返回值是对象**（`{ n: 3 }`），不是数字。
 * 4. **`-1` / `0` / `2147483647` 都是「不限量」**，且不限量那一支 `total` 是真实行数。
 */

interface Row {
  readonly id: unknown
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  readonly status: number
}

const PROPERTIES = ['id', 'code', 'name', 'sort', 'status'] as const

function queries(db: Db): QueryPort<Row> {
  return db.queries<Row>(SYSTEM_POST_PROBE_DESCRIPTOR.name, PROPERTIES)
}

async function expectQueryPort(db: Db): Promise<void> {
  const port = queries(db)

  // 1) 投影：编号走 cast，19 位编号精确；未声明的 `remark` 不该出现。
  const all = await port.list()
  expect(all).toHaveLength(3)
  expect(Object.keys(all[0] ?? {}).sort()).toEqual(['code', 'id', 'name', 'sort', 'status'])
  const big = all.find((row) => row.code === 'big')
  // 裸投影在两种方言上都会舍入成 `…288000`（`tests/precision.test.ts` 的三路对照）。
  expect(big?.id).toBe(BIG_ID)

  // 2) 排序：`sort` 数值序（`sort` 不是编号列，不 cast）。
  expect((await port.list({ orders: [{ property: 'sort', direction: 'asc' }] })).map((row) => row.code))
    .toEqual(['big', 'se', 'test'])
  expect((await port.list({ orders: [{ property: 'sort', direction: 'desc' }] })).map((row) => row.code))
    .toEqual(['test', 'se', 'big'])

  // 3) 判据：`contains` 与旧实现同义（`%v%`，大小写不敏感）。
  expect((await port.list({ filters: [{ kind: 'contains', property: 'code', value: 'e' }] }))
    .map((row) => row.code).sort()).toEqual(['se', 'test'])

  // 4) 计数：数字不是对象；与列表同源（同一份 WHERE）。
  expect(await port.count()).toBe(3)
  expect(await port.count({ filters: [{ kind: 'equals', property: 'status', value: 0 }] })).toBe(2)

  // 5) range：limit / offset。
  // `limit` 必填；不给 `orders` 时是数据库返回顺序（两种方言不同，所以这里只断数量）。
  expect((await port.range({ limit: 2 })).length).toBe(2)
  expect((await port.range({ limit: 2, offset: 1, orders: [{ property: 'sort', direction: 'asc' }] }))
    .map((row) => row.code)).toEqual(['se', 'test'])

  // 6) page：正常页 + 越界页。
  const first = await port.page({ pageNo: 1, pageSize: 2, orders: [{ property: 'sort', direction: 'asc' }] })
  expect(first.rows.map((row) => row.code)).toEqual(['big', 'se'])
  expect(first.totalRowCount).toBe(3)
  const second = await port.page({ pageNo: 2, pageSize: 2, orders: [{ property: 'sort', direction: 'asc' }] })
  expect(second.rows.map((row) => row.code)).toEqual(['test'])
  // 越界：**空页 + 真实总数**。上游 `fetchPage` 在这里会把页号钳到第 2 页并返回那一行
  // （实测 `pageNo=99, pageSize=2` 回 `pageNo: 3` —— 见 `backend/query.ts` 文件头）。
  const beyond = await port.page({ pageNo: 99, pageSize: 2, orders: [{ property: 'sort', direction: 'asc' }] })
  expect(beyond.rows).toEqual([])
  expect(beyond.totalRowCount).toBe(3)

  // 7) 三种「不限量」都回全量、`total` 是真实行数（不是 rows.length 的巧合：三行）。
  for (const pageSize of [-1, 0, 2147483647]) {
    const page = await port.page({ pageNo: 1, pageSize, orders: [{ property: 'sort', direction: 'asc' }] })
    expect([pageSize, page.rows.length, page.totalRowCount]).toEqual([pageSize, 3, 3])
  }
}

describe('谓词读端口（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_db_test', naming: namingOverridesOfDescriptors([SYSTEM_POST_PROBE_DESCRIPTOR]) })
    db = opened.db
    db.registerModels('query-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    await db.connection().query(POST_DDL_PG)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('投影 / 排序 / 判据 / 计数 / range / page / 不限量', async () => {
    await expectQueryPort(db)
  })
})

describe('谓词读端口（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([SYSTEM_POST_PROBE_DESCRIPTOR]))
    db = opened.db
    db.registerModels('query-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    await db.connection().query(POST_DDL_SQLITE)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('投影 / 排序 / 判据 / 计数 / range / page / 不限量', async () => {
    await expectQueryPort(db)
  })
})

describe('谓词读端口的装载期守卫', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([SYSTEM_POST_PROBE_DESCRIPTOR]))
    opened.db.registerModels('query-probe-guard', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await opened.db.ready()
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('属性名拼错在**声明期**抛错，不发出一条 no such column 的 SQL', () => {
    expect(() => opened.db.queries(SYSTEM_POST_PROBE_DESCRIPTOR.name, ['code', 'nope']))
      .toThrow(/没有属性 nope/)
  })

  test('模型名拼错时点名已注册清单（不是驱动层的 there is no entity）', () => {
    expect(() => opened.db.queries('Nope', ['code']))
      .toThrow(/没有名为 "Nope" 的模型/)
  })
})
