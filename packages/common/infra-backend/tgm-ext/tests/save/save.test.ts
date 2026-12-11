import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext'
import { save, saveOnSession } from '../../backend/index.ts'
import {
  BIG_ID,
  POST_DDL_PG,
  POST_DDL_SQLITE,
  PostFullInput,
  PostPartialInput,
  PostView,
  openPostgres,
  openSqlJs,
  prepare,
} from './support/fixture.ts'

/**
 * `save` 的**双方言**验收：一个用例、两种方言跑同一份断言。
 *
 * 分开写两份用例会让两边慢慢分叉，而分叉后「两边都绿」不再意味着
 * 「换方言不用改业务代码」—— 那正是本包存在的全部理由。
 */

const PG_DATABASE = 'wt_grm_save_test'

/** 一次 `INSERT` 的完整行（两种方言都要，因为 `create_time` 是 NOT NULL）。 */
const ROW = {
  id: BIG_ID,
  createTime: '2026-01-01 00:00:00',
  updateTime: null,
  updater: null,
  creator: '1',
  code: 'big',
  name: '最大编号',
  sort: 1,
  remark: 'x',
  status: 1,
}

describe('save（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    await prepare(db, POST_DDL_PG)
  })
  afterAll(async () => { await opened.dispose() })

  test('五种 root 模式 + 部分列 + 精确回读', async () => { await expectAllModes(db) })
})

describe('save（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepare(db, POST_DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })

  test('五种 root 模式 + 部分列 + 精确回读', async () => { await expectAllModes(db) })
})

/** 直接查库（绕过 ts-grm）以钉住「列里真的是那个值」。 */
async function rawRows(db: Db): Promise<Record<string, unknown>[]> {
  const connection = db.connection()
  // 主键 `cast(... as text)`：sql.js 上裸列一定舍入（见 fixture 的 BIG_ID 注释）。
  const { rows } = await connection.query<Record<string, unknown>>(
    'select cast(id as text) as id, code, name, sort, status, remark from post_save_probe'
    + ' order by cast(id as text)',
  )
  return rows
}

async function countOf(db: Db): Promise<number> {
  const { rows } = await db.connection().query<{ n: unknown }>('select count(*) as n from post_save_probe')
  return Number(rows[0]?.n)
}

async function expectAllModes(db: Db): Promise<void> {
  // ── 1. INSERT：无条件插入 ────────────────────────────────────────────────
  const inserted = await save(db, PostFullInput, ROW, { root: 'INSERT' })
  expect(inserted.affected.$total).toBe(1)
  expect(await countOf(db)).toBe(1)

  const rows = await rawRows(db)
  expect(String(rows[0]?.id)).toBe(BIG_ID)
  expect(String(rows[0]?.code)).toBe('big')
  expect(String(rows[0]?.name)).toBe('最大编号')
  expect(Number(rows[0]?.sort)).toBe(1)
  expect(String(rows[0]?.remark)).toBe('x')

  // ── 2. INSERT 重复主键：库拒绝，不能静默变成 UPDATE ──────────────────────
  await expect(save(db, PostFullInput, ROW, { root: 'INSERT' })).rejects.toThrow()
  expect(await countOf(db)).toBe(1)

  // ── 3. UPSERT 命中已有行 + **只提交部分列** ─────────────────────────────
  //
  //     这是 `on conflict do update set c = excluded.c` 做不到的那条：
  //     两种方言都在选择分支**之前**校验 NOT NULL，于是只提交 `sort` / `status`
  //     会先撞 `code` 的 NOT NULL。预查再分派才同形。
  const upserted = await save(db, PostPartialInput, { id: BIG_ID, code: 'big2', sort: 9, status: 0 })
  expect(upserted.affected.$total).toBe(1)
  const afterUpsert = await rawRows(db)
  expect(String(afterUpsert[0]?.code)).toBe('big2')
  expect(Number(afterUpsert[0]?.sort)).toBe(9)
  expect(Number(afterUpsert[0]?.status)).toBe(0)
  // 没提交的列必须保持原值 —— 这是「部分列」区别于「整行覆盖」的唯一证据。
  expect(String(afterUpsert[0]?.name)).toBe('最大编号')
  expect(String(afterUpsert[0]?.remark)).toBe('x')

  // ── 4. UPSERT 不命中：插入 ──────────────────────────────────────────────
  const created = await save(db, PostFullInput, { ...ROW, id: '7', code: 'seven' })
  expect(created.affected.$total).toBe(1)
  expect(await countOf(db)).toBe(2)

  // ── 5. UPSERT 缺主键必须抛错（不能猜「插一条新的」） ────────────────────
  await expect(save(db, PostPartialInput, { code: 'x', status: 1 })).rejects.toThrow(/UPSERT 缺主键/)

  // ── 6. UPDATE 无条件：命中 1 行 ─────────────────────────────────────────
  const updated = await save(db, PostPartialInput, { id: '7', code: 'seven2', status: 2 }, { root: 'UPDATE' })
  expect(updated.affected.$total).toBe(1)
  const afterUpdate = await rawRows(db)
  expect(String(afterUpdate[1]?.code)).toBe('seven2')
  expect(Number(afterUpdate[1]?.status)).toBe(2)

  // ── 7. UPDATE 不命中：0 行，且**不**插入 ────────────────────────────────
  const missed = await save(db, PostPartialInput, { id: '999', code: 'nope', status: 0 }, { root: 'UPDATE' })
  expect(missed.affected.$total).toBe(0)
  expect(await countOf(db)).toBe(2)

  // ── 8. UPDATE 只给主键：没有列要改，回 0（不能拼出 `update t set where …`） ─
  const noop = await save(db, PostPartialInput, { id: '7' }, { root: 'UPDATE' })
  expect(noop.affected.$total).toBe(0)

  // ── 9. INSERT_IF_ABSENT：已存在则一行不写 ───────────────────────────────
  const skipped = await save(db, PostFullInput, { ...ROW, id: '7', code: 'ignored' }, { root: 'INSERT_IF_ABSENT' })
  expect(skipped.affected.$total).toBe(0)
  const afterSkip = await rawRows(db)
  expect(String(afterSkip[1]?.code)).toBe('seven2')
  expect(await countOf(db)).toBe(2)

  // ── 10. INSERT_IF_ABSENT：不存在则插入 ──────────────────────────────────
  const added = await save(db, PostFullInput, { ...ROW, id: '8', code: 'eight' }, { root: 'INSERT_IF_ABSENT' })
  expect(added.affected.$total).toBe(1)
  expect(await countOf(db)).toBe(3)

  // ── 11. NON_IDEMPOTENT_UPSERT：没主键 = 插入 ────────────────────────────
  //
  //     本仓主键是雪花值（库不生成），所以「没主键的插入」必须由调用方给主键，
  //     否则库会拒绝 NOT NULL。这里给主键、但不走 UPSERT 的重复检查语义：
  //     已有行时**覆盖**（不是 0 行）。
  const nonIdempotent = await save(db, PostFullInput, { ...ROW, id: '7', code: 'overwritten' }, { root: 'NON_IDEMPOTENT_UPSERT' })
  expect(nonIdempotent.affected.$total).toBe(1)
  const afterNonIdempotent = await rawRows(db)
  const seven = afterNonIdempotent.find((row) => String(row.id) === '7')
  expect(String(seven?.code)).toBe('overwritten')

  // ── 12. 批量：逐条施加，`$total` 是求和 ────────────────────────────────
  const before = await countOf(db)
  const batched = await save(db, PostFullInput, [
    { ...ROW, id: '10', code: 'ten' },
    { ...ROW, id: '11', code: 'eleven' },
  ], { root: 'INSERT' })
  expect(batched.affected.$total).toBe(2)
  expect(await countOf(db)).toBe(before + 2)

  // ── 13. 带 view：写完按主键回读，`id` 是精确字符串 ──────────────────────
  const withView = await save(db, PostPartialInput, { id: '10', code: 'ten2', sort: 5, status: 3 }, { view: PostView })
  expect(withView.affected.$total).toBe(1)
  const data = (withView as { data?: Record<string, unknown> }).data
  expect(data).toBeDefined()
  // 19 位编号必须逐位相同：`cast(... as text)` 是两种方言唯一共同成立的路径。
  expect(String(data?.id)).toBe('10')
  expect(String(data?.code)).toBe('ten2')
  expect(Number(data?.sort)).toBe(5)
  expect(Number(data?.status)).toBe(3)

  // ── 14. 事务：抛错整批回滚 ──────────────────────────────────────────────
  await expect(db.transaction(async (session) => {
    const scoped = saveOnSession(db, session)
    await scoped(PostFullInput, { ...ROW, id: '20', code: 'rolled-back' }, { root: 'INSERT' })
    throw new Error('故意失败')
  })).rejects.toThrow('故意失败')
  const afterRollback = await rawRows(db)
  expect(afterRollback.some((row) => String(row.id) === '20')).toBe(false)

  // ── 15. 事务内 UPSERT 能看到自己刚写的行（同一条会话） ──────────────────
  const insideTotal = await db.transaction(async (session) => {
    const scoped = saveOnSession(db, session)
    const first = await scoped(PostFullInput, { ...ROW, id: '21', code: 'v1' }, { root: 'INSERT' })
    const second = await scoped(PostPartialInput, { id: '21', code: 'v2', sort: 7, status: 1 })
    return first.affected.$total + second.affected.$total
  })
  expect(insideTotal).toBe(2)
  const afterInside = await rawRows(db)
  const row21 = afterInside.find((row) => String(row.id) === '21')
  // 第二次是 UPSERT：若看不到未提交的行，它会走 INSERT 并撞主键。
  expect(String(row21?.code)).toBe('v2')
  expect(Number(row21?.sort)).toBe(7)
}
