import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto } from '@ts-grm/core'
import initSqlJs from 'sql.js'
import { Db, textOf } from '../backend/index.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

/**
 * 编号精度的**双方言**验收。
 *
 * 这一份用例存在的理由是本轮唯一一个「不 cast 就一定错」的结论。三条路实测：
 *
 * | 读法 | PostgreSQL | sql.js |
 * | --- | --- | --- |
 * | 裸 `prop.i64()` | `2080523674778288000` | `2080523674778288000` |
 * | `prop.i64().asString()` | `"2080523674778288146"` | `"2080523674778288000"` |
 * | `$formula.sql(cast(... as text))` | `"2080523674778288146"` | `"2080523674778288146"` |
 *
 * 所以「按编号精确读」在两种方言上只有第三条成立。三条都写进断言，避免有人
 * 「简化」成 `asString()`：那会在浏览器形态（sql.js）里静默丢精度，
 * 而单测（PG）全绿。
 */

const PG_DATABASE = 'wt_grm_db_test'

const RawIds = dto.view(SystemPostProbe, (c) => [c.id, c.code])
const CastIds = dto.view(SystemPostProbe, (c) => [c.$formula.sql(textOf('id')), c.code])

describe('编号精度（PostgreSQL）', () => {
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

  test('cast 保精度，裸 asString 在 PG 上也对', async () => {
    await expectPrecision(db, { rawIsExact: true })
  })
})

describe('编号精度（sql.js）', () => {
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

  test('cast 保精度，裸读一定丢精度', async () => {
    await expectPrecision(db, { rawIsExact: false })
  })
})

interface IdRow {
  readonly id: string
  readonly code: string
}

async function expectPrecision(db: Db, options: { readonly rawIsExact: boolean }): Promise<void> {
  // 1) 裸读：PG 上 `asString()` 已经保住了精度，sql.js 上保不住（值到 JS 时已舍入）。
  const rawRows = (await db.reads(RawIds).where({ code: 'big' })) as unknown as IdRow[]
  expect(rawRows).toHaveLength(1)
  if (options.rawIsExact) {
    expect(rawRows[0]?.id).toBe(BIG_ID)
  } else {
    // 「末四位变成 000」是 double 舍入的指纹，不是随机错值 —— 断言它比断言「不等于」
    // 更能证明失败原因（否则任何 bug 都能让这条绿）。
    expect(rawRows[0]?.id).toBe('2080523674778288000')
  }

  // 2) cast 投影：两种方言都必须精确。
  const castRows = (await db.reads(CastIds).where({ code: 'big' })) as unknown as IdRow[]
  expect(castRows).toHaveLength(1)
  expect(castRows[0]?.id).toBe(BIG_ID)

  // 3) cast 出来的 `id` 仍然是**字符串**而不是数字（类型对齐 `PostView.id: string`）。
  expect(typeof castRows[0]?.id).toBe('string')

  // 4) 小编号不受影响（cast 不能把 `7` 变成 `'7.0'` 之类）。
  const small = (await db.reads(CastIds).where({ code: 'test' })) as unknown as IdRow[]
  expect(small[0]?.id).toBe('7')
}
