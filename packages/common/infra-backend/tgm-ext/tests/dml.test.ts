import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { model, prop } from '@ts-grm/core'
import type { Db } from '../backend/index.ts'
import { createMemoryDatabase } from '../backend/sqlite-memory.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { SystemPostProbe } from './support/models.ts'

/**
 * 上游 0.0.15 DML 的**双方言对拍**。
 *
 * ## 为什么这份用例存在
 *
 * `tests/save/upstream-save.test.ts` 守着「上游 `save` 还没实现」那条闹钟；
 * 这里守的是另一面：**0.0.15 新给的 DML 面**（`createInsert` / `createUpdate` /
 * `createDelete` / `createMerge`）在本仓两个驱动上真能跑、语义一致。
 *
 * 判据按规格 `docs/finished/ts-grm-dml/README.md` 的第五节逐条落：
 *
 * 1. `createUpdate(...).set(key, expr)` **能写库侧表达式**（`rev = rev + 1`）；
 * 2. `createInsert(...).rows(...)` 批量一条语句；
 * 3. `onConflict(...).doUpdate(...)` 的 SQL 文本过 `repairUpdateSetKeyword`
 *    （0.0.15 的 `do update set` 中间缺空格，见 `order-executor.ts`）；
 * 4. `returning(...)` 的 `bigint` 列按字符串回（防 19 位编号舍入）。
 *
 * ## 为什么还要属性用例
 *
 * `set` 的表达式是「列自身 + 常量」的组合，手写两条覆盖不到 `0` / 负数 / 边界。
 * 用 fast-check 扫一段整数区间，断言「库里读回的值 = 写前 + 累加量」。
 *
 * ## 两个方言共用一份断言
 *
 * 各自的表名不同（PG 的 `search_path` 在 `wt_grm_dml_test`，SQLite 是内存库），
 * 但下面每一条断言只写一次 —— 分开写两份会让「两边都绿」不再意味着
 * 「换方言不用改业务代码」。
 */
const DmlProbe = model('DmlProbe', 'id', class {
  id = prop.i64().asString()
  rev = prop.i32()
  code = prop.str(64)
})

/**
 * 表名：两个方言都用 `dml_probe`（由模型名默认策略推导，与 `model()` 一致）。
 * PG 侧是独立库 `wt_grm_dml_test`，不会碰到别的用例表。
 */
const TABLE = 'dml_probe'

const DDL_SQLITE = `
CREATE TABLE IF NOT EXISTS ${TABLE} (
  id INTEGER PRIMARY KEY,
  rev INTEGER NOT NULL,
  code TEXT NOT NULL
)
`

const DDL_PG = `
CREATE TABLE IF NOT EXISTS ${TABLE} (
  id BIGINT PRIMARY KEY,
  rev INTEGER NOT NULL,
  code VARCHAR(64) NOT NULL
)
`

const PG_DATABASE = 'wt_grm_dml_test'

/** 一方言夹具：`db` 已 `ready()`，表已建好。 */
interface DmlCase {
  readonly db: Db
  readonly dispose: () => Promise<void>
}

async function sqliteCase(): Promise<DmlCase> {
  const opened = await openSqlJs()
  opened.db.registerModels('probe', [SystemPostProbe, DmlProbe])
  await opened.db.ready()
  await opened.db.client().rawSql(DDL_SQLITE)
  await opened.db.client().rawSql(`DELETE FROM ${TABLE}`)
  return { db: opened.db, dispose: opened.dispose }
}

async function postgresCase(): Promise<DmlCase> {
  const opened = await openPostgres({ database: PG_DATABASE })
  opened.db.registerModels('probe', [SystemPostProbe, DmlProbe])
  await opened.db.ready()
  await opened.db.client().rawSql(DDL_PG)
  await opened.db.client().rawSql(`DELETE FROM ${TABLE}`)
  return { db: opened.db, dispose: opened.dispose }
}

/**
 * 裸 SQL 直读的 `id` **两个方言不同**：sql.js 回 number（`INTEGER` 列亲和），
 * PG 回 string（`pg` 把 `BIGINT` 驱动成字符串）—— 而 DML 的 `returning` 走
 * `prop.i64().asString()`，两边都回 string。所以裸 SQL 的比较用 `String()` 归一，
 * `returning` 的比较**不归一**（它必须两端都是 string）。
 */
async function idsOf(db: Db): Promise<string[]> {
  const rows = await db.client().rawSql<readonly [unknown]>(`SELECT id FROM ${TABLE} ORDER BY id`)
  return rows.map((row) => String(row[0]))
}

function suiteOf(dialect: string, open: () => Promise<DmlCase>): void {
  describe(`上游 0.0.15 DML（${dialect}）`, () => {
    let db: Db
    let dispose: () => Promise<void>

    beforeAll(async () => {
      const opened = await open()
      db = opened.db
      dispose = opened.dispose
    })

    afterAll(async () => {
      await dispose()
    })

    test('createInsert 批量 rows 写一条语句；returning 的 bigint 主键按字符串回', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      const result = await db.client().execute(async () => {
        return await db.client().createInsert(DmlProbe, 'id', 'rev', 'code')
          .rows(['1', 0, 'a'], ['2', 0, 'b'])
          .returning('id', 'rev', 'code')
          .execute()
      })
      expect(result.affectedRowCount).toBe(2)
      expect(result.rows).toEqual([
        ['1', 0, 'a'],
        ['2', 0, 'b'],
      ])
      expect(await idsOf(db)).toEqual(['1', '2'])
    })

    test('createUpdate 的 set 能写库侧表达式 rev = rev + 1，where 条件写生效', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      await db.client().execute(async () => {
        await db.client().createInsert(DmlProbe, 'id', 'rev', 'code').rows(['1', 0, 'a'], ['2', 0, 'b']).execute()
        const result = await db.client().createUpdate(DmlProbe, (u, t) => {
          u.set('rev', t.rev.plus(1))
          u.where(t.id.eq('2'))
        }).returning('id', 'rev').execute()
        expect(result.affectedRowCount).toBe(1)
        expect(result.rows).toEqual([['2', 1]])
      })
      const rows = await db.client().rawSql<readonly [unknown, unknown]>(
        `SELECT id, rev FROM ${TABLE} ORDER BY id`,
      )
      expect(rows.map(([id, rev]) => [String(id), Number(rev)])).toEqual([['1', 0], ['2', 1]])
    })

    test('createDelete 按条件批量删，命中行数与 returning 一致', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      await db.client().execute(async () => {
        await db.client().createInsert(DmlProbe, 'id', 'rev', 'code').rows(['1', 0, 'a'], ['2', 0, 'b']).execute()
        const result = await db.client().createDelete(DmlProbe, (t) => t.id.in('1', '2'))
          .returning('id')
          .execute()
        expect(result.affectedRowCount).toBe(2)
        expect(result.rows).toEqual(['1', '2'])
      })
      expect(await idsOf(db)).toEqual([])
    })

    test('onConflict doNothing 不覆盖已有行；doUpdate 过空格修补后能写', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      await db.client().execute(async () => {
        await db.client().createInsert(DmlProbe, 'id', 'rev', 'code').row('1', 0, 'a').execute()
        const skipped = await db.client().createInsert(DmlProbe, 'id', 'rev', 'code')
          .row('1', 7, 'should-not-write')
          .onConflict('id')
          .doNothing()
          .returning('id')
          .execute()
        expect(skipped.affectedRowCount).toBe(0)
        const updated = await db.client().createInsert(DmlProbe, 'id', 'rev', 'code')
          .row('1', 7, 'b')
          .onConflict('id')
          .doUpdate((ctx) => {
            ctx.update('rev', ctx.new.rev)
            ctx.update('code', ctx.new.code)
          })
          .returning('id', 'rev', 'code')
          .execute()
        expect(updated.affectedRowCount).toBe(1)
        expect(updated.rows).toEqual([['1', 7, 'b']])
      })
      const rows = await db.client().rawSql<readonly [unknown, unknown, unknown]>(
        `SELECT id, rev, code FROM ${TABLE}`,
      )
      expect(rows.map(([id, rev, code]) => [String(id), Number(rev), String(code)])).toEqual([['1', 7, 'b']])
    })

    test('负例：未知属性名在构造期就抛（不是静默丢列）', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      const outcome = await db.client().execute(async () => {
        // `createInsert` 的第一个参数是模型对象，`noSuchColumn` 不是它的属性 →
        // 类型层挡不住（这里故意 `as never` 绕过编译期），运行时必须由上游当场抛。
        try {
          await db.client().createInsert(DmlProbe, 'id', 'noSuchColumn' as never)
          return null
        } catch (error) {
          return error as Error
        }
      })
      expect(outcome).toBeInstanceOf(Error)
      expect((outcome as Error).message).toMatch(/noSuchColumn|property|属性/i)
    })

    test('属性：set(rev, rev.plus(n)) 的库侧结果 = 写前 + n（含 0 与负数）', async () => {
      await fc.assert(fc.asyncProperty(fc.integer({ min: -1000, max: 1000 }), async (delta) => {
        await db.client().rawSql(`DELETE FROM ${TABLE}`)
        await db.client().execute(async () => {
          await db.client().createInsert(DmlProbe, 'id', 'rev', 'code').row('1', 0, 'a').execute()
          await db.client().createUpdate(DmlProbe, (u, t) => {
            u.set('rev', t.rev.plus(delta))
            u.where(t.id.eq('1'))
          }).execute()
        })
        const rows = await db.client().rawSql<readonly [unknown]>(`SELECT rev FROM ${TABLE} WHERE id = '1'`)
        expect(Number(rows[0]?.[0])).toBe(delta)
      }), { numRuns: 16 })
    })

    test('批量 rows 的空数组不发言（不抛，0 行）', async () => {
      await db.client().rawSql(`DELETE FROM ${TABLE}`)
      const result = await db.client().execute(async () => {
        return await db.client().createInsert(DmlProbe, 'id', 'rev', 'code').rows().execute()
      })
      expect(result.affectedRowCount).toBe(0)
      expect(await idsOf(db)).toEqual([])
    })
  })
}

suiteOf('sql.js', sqliteCase)
suiteOf('PostgreSQL', postgresCase)

/**
 * `createMemoryDatabase` 不留全局状态：上面每条用例自己 `DELETE FROM`。
 * 这里只守住夹具本身没被谁改成共享单例。
 */
test('夹具隔离：内存库句柄互不影响', async () => {
  const first = createMemoryDatabase()
  const second = createMemoryDatabase()
  try {
    first.run(`CREATE TABLE probe_only_first (id INTEGER PRIMARY KEY)`)
    expect(() => second.run(`SELECT * FROM probe_only_first`)).toThrow()
  } finally {
    first.close()
    second.close()
  }
})
