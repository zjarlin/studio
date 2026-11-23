import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { Db, placeholderOf, type DbConnection } from '../backend/index.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

/**
 * 写入端口的**双方言**验收。
 *
 * 一个用例、两种方言跑同一份断言：这是本轮唯一能证明「换方言不用改业务代码」
 * 的东西。分开写两份用例会让两边慢慢分叉，而分叉后「两边都绿」不再意味着什么。
 *
 * DDL 逐字照抄既有表（`system_post`，见 `support/models.ts` 的文件头）。
 */

const PG_DATABASE = 'wt_grm_db_test'

describe('写入端口（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('建表 + insert/update/delete 全链', async () => {
    const conn = db.connection()
    await conn.query(POST_DDL_PG)
    await seedPosts(conn)
    await expectAllWrites(db)
  })
})

describe('写入端口（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('建表 + insert/update/delete 全链', async () => {
    const conn = db.connection()
    await conn.query(POST_DDL_SQLITE)
    await seedPosts(conn)
    await expectAllWrites(db)
  })
})

async function expectAllWrites(db: Db): Promise<void> {
  const writes = db.writes()

  // 1) insert：模型属性名（驼峰）进来，列名（下划线）出去。
  const inserted = await writes.insert(SystemPostProbe, {
    id: 77, createTime: '2026-01-01 00:00:00', updateTime: null,
    updater: null, creator: 1, code: 'new', name: '新岗位', sort: 3, remark: null, status: 1,
  })
  expect(inserted.rowCount).toBe(1)

  // 2) 读回：确认值真的落到正确列上（不是「写到隔壁列」）。
  const rows = await db.connection().query<Record<string, unknown>>(
    'select id, code, name, sort, status, remark from system_post_probe where id = 77',
  )
  expect(rows.rows).toHaveLength(1)
  expect(String(rows.rows[0]?.code)).toBe('new')
  expect(String(rows.rows[0]?.name)).toBe('新岗位')
  expect(Number(rows.rows[0]?.sort)).toBe(3)
  expect(Number(rows.rows[0]?.status)).toBe(1)
  expect(rows.rows[0]?.remark).toBeNull()

  // 3) update：只写提交过的列（未提交的 `name` 必须保持原值）。
  const updated = await writes.update(SystemPostProbe, 77, { sort: 9, status: 0 })
  expect(updated.rowCount).toBe(1)
  const after = await db.connection().query<Record<string, unknown>>(
    'select name, sort, status from system_post_probe where id = 77',
  )
  expect(String(after.rows[0]?.name)).toBe('新岗位')
  expect(Number(after.rows[0]?.sort)).toBe(9)
  expect(Number(after.rows[0]?.status)).toBe(0)

  // 4) 空 values 的 update：不生成 `UPDATE t SET WHERE ...`，返回 0 行。
  const noop = await writes.update(SystemPostProbe, 77, {})
  expect(noop.rowCount).toBe(0)

  // 5) 未知属性必须抛错，不能静默丢弃。
  await expect(
    writes.update(SystemPostProbe, 77, { nope: 1 }),
  ).rejects.toThrow(/没有属性 "nope"/)

  // 6) delete 按主键。
  const deleted = await writes.delete(SystemPostProbe, 77)
  expect(deleted.rowCount).toBe(1)
  const gone = await db.connection().query('select 1 from system_post_probe where id = 77')
  expect(gone.rows).toHaveLength(0)

  // 7) 19 位编号原样往返。
  //
  //    投影里**必须** `cast(id as text)`：裸 `select id` 在 sql.js 上一定舍入
  //    （`sql.js` 把整数 parse 成 double，见 `precision.test.ts` 的三路对照）。
  //    这里验的是「写入层把字符串原样交给了驱动」，所以用 cast 拿到精确原文；
  //    换成裸列会让这条断言在 sql.js 上永远红，而原因看着像写入层出错。
  const castId = `cast(id as text)`
  const big = await db.connection().query<{ id: unknown }>(
    `select ${castId} as id from system_post_probe where code = ${placeholderOf(db.connection().placeholder, 1)}`,
    ['big'],
  )
  expect(String(big.rows[0]?.id)).toBe(BIG_ID)

  // 8) 事务：抛错整批回滚。
  await expect(
    writes.atomic(async (session) => {
      const scoped = writes.inTransaction(session)
      await scoped.insert(SystemPostProbe, {
        id: 99, createTime: '2026-01-01 00:00:00', updateTime: null,
        updater: null, creator: 1, code: 'rollback', name: null, sort: null, remark: null, status: 0,
      })
      throw new Error('故意失败')
    }),
  ).rejects.toThrow('故意失败')
  const rolled = await db.connection().query('select 1 from system_post_probe where id = 99')
  expect(rolled.rows).toHaveLength(0)

  // 9) 事务内能读到未提交的行（证明 `session.query` 与 `session.sql` 同会话）。
  const seen = await writes.atomic(async (session) => {
    const scoped = writes.inTransaction(session)
    await scoped.insert(SystemPostProbe, {
      id: 100, createTime: '2026-01-01 00:00:00', updateTime: null,
      updater: null, creator: 1, code: 'inside', name: null, sort: null, remark: null, status: 0,
    })
    const marker = session.query<{ code: string }>(
      `select code from system_post_probe where id = ${placeholderOf(db.connection().placeholder, 1)}`,
      [100],
    )
    return marker
  })
  expect(seen.rows).toHaveLength(1)
  expect(seen.rows[0]?.code).toBe('inside')

  // 10) `deleteWhere` 走显式条件（列名 + 调用方给的占位符）。
  const purged = await writes.deleteWhere(SystemPostProbe, {
    sql: `code = ${placeholderOf(db.connection().placeholder, 1)}`,
    params: ['inside'],
  })
  expect(purged.rowCount).toBe(1)
}
