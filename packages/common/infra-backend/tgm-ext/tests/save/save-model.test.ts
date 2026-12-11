import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto, model, prop } from '@ts-grm/core'
import { Db, textOf } from '@zjarlin/tgm-ext'
import { save, saveModel, saveModelOnSession, saveOnSession } from '../../backend/index.ts'
import {
  BIG_ID,
  POST_DDL_PG,
  POST_DDL_SQLITE,
  PostSave,
  openPostgres,
  openSqlJs,
  prepare,
} from './support/fixture.ts'

/**
 * `saveModel`（按模型的入口）与 `save`（按 Input DTO 的入口）的**逐条对拍**。
 *
 * 为什么必须对拍而不是各自断言一遍：两条入口共享 `runWith()` 与 `saveOneWithPlan()`
 * 这一条流水线，各自写一份断言等于把同一份期望抄两遍 —— 抄错一处就会「一边绿一边绿、
 * 但两边其实都在验同一个错值」。这里让**同一个用例**先按模型写、再按 Input 写，
 * 断言落在库里那一行上，于是「两条入口对同一份数据给出同一个结果」是被证明的，
 * 而不是被声明的。
 *
 * 双方言各跑一遍：`cast(主键 as text)` 的定位条件、占位符风格、引号都随方言变，
 * 只在一个方言上绿说明不了「换方言不用改业务代码」。
 */

const PG_DATABASE = 'wt_grm_save_test'

/** 三种键顺序不同的行，用来抓「列序跟着声明走」这类偏差。 */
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

/** 全列 Input，与 `fixture.ts` 的 `PostFullInput` 同形但在这里独立声明一份。 */
const FullInput = dto.input(PostSave, (c) => [
  c.id, c.createTime, c.updateTime, c.updater, c.creator, c.code, c.name, c.sort, c.remark, c.status,
])

/** 只含 4 列的 Input：用于验「部分列」在两条入口上同形。 */
const PartialInput = dto.input(PostSave, (c) => [c.id, c.code, c.sort, c.status])

const ModelView = dto.view(PostSave, (c) => [
  c.$formula.sql(textOf('id')),
  c.code,
  c.name,
  c.sort,
  c.status,
])

describe('saveModel（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db
  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    await prepare(db, POST_DDL_PG)
  })
  afterAll(async () => { await opened.dispose() })
  test('与 Input 入口逐条对拍 + 事务 + 视图回读', async () => { await expectSameAsSave(db) })
})

describe('saveModel（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db
  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepare(db, POST_DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })
  test('与 Input 入口逐条对拍 + 事务 + 视图回读', async () => { await expectSameAsSave(db) })
})

interface Row {
  readonly id: string
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  readonly status: number
  readonly remark: string | null
}

/** 直接查库：绕开两条入口，钉住「库里真的是那个值」。 */
async function rowsOf(db: Db): Promise<Row[]> {
  const { rows } = await db.connection().query<Record<string, unknown>>(
    'select cast(id as text) as id, code, name, sort, status, remark from post_save_probe'
    + ' order by cast(id as text)',
  )
  return rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: row.name === null ? null : String(row.name),
    sort: row.sort === null ? null : Number(row.sort),
    status: Number(row.status),
    remark: row.remark === null ? null : String(row.remark),
  }))
}

async function truncate(db: Db): Promise<void> {
  await db.connection().query('delete from post_save_probe')
}

async function expectSameAsSave(db: Db): Promise<void> {
  const modelOf = db.modelNamed('PostSaveProbe')

  // ── 1. INSERT：两条入口写同一行到同一张表，结果必须逐列相同 ─────────────
  await truncate(db)
  await saveModel(db, modelOf, ROW, { root: 'INSERT' })
  const viaModel = await rowsOf(db)

  await truncate(db)
  await save(db, FullInput, ROW, { root: 'INSERT' })
  const viaInput = await rowsOf(db)
  expect(viaModel).toEqual(viaInput)
  // 19 位编号精确（两条入口都要，`cast(... as text)` 是双方言唯一共同成立的路径）。
  expect(viaModel[0]?.id).toBe(BIG_ID)

  // ── 2. 部分列 UPSERT：没提交的列保持原值（不是整行覆盖） ────────────────
  const patch = { id: BIG_ID, code: 'patched', sort: 9, status: 0 }
  const modelTotal = await saveModel(db, modelOf, patch)
  expect(modelTotal.affected.$total).toBe(1)
  const afterModelUpsert = await rowsOf(db)
  expect(afterModelUpsert[0]?.code).toBe('patched')
  expect(afterModelUpsert[0]?.name).toBe('最大编号')
  expect(afterModelUpsert[0]?.remark).toBe('x')

  // 换成 Input 入口做同一件事，库里的行必须**已经**是这个状态（UPSERT 幂等）。
  const inputTotal = await save(db, PartialInput, patch)
  expect(inputTotal.affected.$total).toBe(1)
  expect(await rowsOf(db)).toEqual(afterModelUpsert)

  // ── 3. UPDATE 不命中：0 行，两条入口都不能顺手插入 ────────────────────
  expect((await saveModel(db, modelOf, { id: '999', code: 'nope', status: 0 }, { root: 'UPDATE' }))
    .affected.$total).toBe(0)
  expect((await save(db, PartialInput, { id: '999', code: 'nope', status: 0 }, { root: 'UPDATE' }))
    .affected.$total).toBe(0)
  expect((await rowsOf(db)).length).toBe(1)

  // ── 4. UPSERT 缺主键：两条入口给同一句错误（不能猜「插一条新的」） ──────
  await expect(saveModel(db, modelOf, { code: 'x', status: 1 })).rejects.toThrow(/UPSERT 缺主键/)
  await expect(save(db, PartialInput, { code: 'x', status: 1 })).rejects.toThrow(/UPSERT 缺主键/)

  // ── 5. 批量：逐条串行，`$total` 是求和 ────────────────────────────────
  const batch = [
    { ...ROW, id: '10', code: 'ten' },
    { ...ROW, id: '11', code: 'eleven' },
  ]
  expect((await saveModel(db, modelOf, batch, { root: 'INSERT' })).affected.$total).toBe(2)
  const afterModelBatch = await rowsOf(db)

  // 换成 Input 入口把同一串写入重放一遍：先 INSERT 基线行，再做同一次部分列 UPSERT，
  // 最后批量。三步都做完之后，表内容必须与按模型那条路径**逐列相同** ——
  // 顺序由 `rowsOf` 的 `order by cast(id as text)` 固定，不受插入次序影响。
  await truncate(db)
  await save(db, FullInput, ROW, { root: 'INSERT' })
  expect((await save(db, PartialInput, patch)).affected.$total).toBe(1)
  expect((await save(db, FullInput, batch, { root: 'INSERT' })).affected.$total).toBe(2)
  expect(afterModelBatch).toEqual(await rowsOf(db))

  // ── 6. INSERT_IF_ABSENT：已存在则一行不写 ─────────────────────────────
  const before = await rowsOf(db)
  expect((await saveModel(db, modelOf, { ...ROW, id: '10', code: 'ignored' }, { root: 'INSERT_IF_ABSENT' }))
    .affected.$total).toBe(0)
  expect(await rowsOf(db)).toEqual(before)

  // ── 7. 带 view 的回读：`data` 的键是模型属性名，编号是精确字符串 ────────
  const withView = await saveModel(db, modelOf, { id: '10', code: 'ten2', sort: 5, status: 3 }, { view: ModelView })
  expect(withView.affected.$total).toBe(1)
  const data = (withView as { data?: Record<string, unknown> }).data
  expect(String(data?.id)).toBe('10')
  expect(String(data?.code)).toBe('ten2')
  expect(Number(data?.sort)).toBe(5)
  expect(Number(data?.status)).toBe(3)

  // ── 8. 事务：抛错整批回滚 ─────────────────────────────────────────────
  await expect(db.transaction(async (session) => {
    const scoped = saveModelOnSession(db, session)
    await scoped(modelOf, { ...ROW, id: '20', code: 'rolled-back' }, { root: 'INSERT' })
    throw new Error('故意失败')
  })).rejects.toThrow('故意失败')
  expect((await rowsOf(db)).some((row) => row.id === '20')).toBe(false)

  // ── 9. 事务内 UPSERT 能看到自己刚写的行（同一条会话） ──────────────────
  //
  //     若 `saveModelOnSession` 误用了池上连接，第二次 UPSERT 看不到未提交的行，
  //     会走 INSERT 并撞主键 —— 那正是「事务边界等于没起作用」的症状。
  const total = await db.transaction(async (session) => {
    const scoped = saveModelOnSession(db, session)
    const created = await scoped(modelOf, { ...ROW, id: '21', code: 'v1' }, { root: 'INSERT' })
    const patched = await scoped(modelOf, { id: '21', code: 'v2', sort: 7, status: 1 })
    return created.affected.$total + patched.affected.$total
  })
  expect(total).toBe(2)
  const row21 = (await rowsOf(db)).find((row) => row.id === '21')
  expect(row21?.code).toBe('v2')
  expect(row21?.sort).toBe(7)

  // ── 10. 两条入口在事务里可以混用（同一个 `DbSession`，同一份语义） ─────
  await expect(db.transaction(async (session) => {
    await saveModelOnSession(db, session)(modelOf, { ...ROW, id: '30', code: 'm' }, { root: 'INSERT' })
    // 按 Input 的入口看到它 —— 证明两者落在同一条连接、同一份可见性上。
    const seen = await saveOnSession(db, session)(PartialInput, { id: '30', code: 'm2', sort: 2, status: 2 })
    expect(seen.affected.$total).toBe(1)
  })).resolves.toBeUndefined()
  const row30 = (await rowsOf(db)).find((row) => row.id === '30')
  expect(row30?.code).toBe('m2')
  expect(row30?.sort).toBe(2)

  // ── 11. 未知属性：按模型的入口直接拒绝（不能静默丢一个键） ──────────────
  //
  //     为什么这条只对按模型的入口成立：`save` 的第二参有 `TypeOf<TInput>` 在编译期
  //     把关，写错键是编译错误；而 `saveModel` 的第二参只能是 `Record<string, unknown>`
  //     （属性集合是运行期才知道的），写错一个字母在「丢弃未声明键」的实现里会
  //     静默变成「不动这一列」—— 那是一条查不出来的缺陷。
  await expect(saveModel(db, modelOf, { id: '30', sortNo: 1 }))
    .rejects.toThrow(/没有可写属性 sortNo/)
  // 值必须没被改动：拒绝发生在发 SQL 之前，不是「写了一半才报错」。
  expect((await rowsOf(db)).find((row) => row.id === '30')?.sort).toBe(2)
}
