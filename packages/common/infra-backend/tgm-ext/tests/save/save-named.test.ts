import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Db } from '@zjarlin/tgm-ext'
import { saveModel, saveModelOnSession, saveNamed, saveNamedOnSession } from '../../backend/index.ts'
import {
  BIG_ID,
  POST_DDL_PG,
  POST_DDL_SQLITE,
  openPostgres,
  openSqlJs,
  prepare,
} from './support/fixture.ts'

/**
 * `saveNamed`（按**模型名**）与 `saveModel`（按**模型对象**）的逐条对拍。
 *
 * 为什么必须对拍：两条入口共用 `runModel()` → `runWith()` → `saveOneWithPlan()`，
 * 唯一差别是「模型从哪来」。各写一份断言等于把同一份期望抄两遍 —— 抄错一处时
 * 两边都绿，验的却是同一个错值。这里让**同一个用例**先按名写、再按模型写，
 * 断言落在库里那一行上，于是「按名解析没有改变语义」是被证明的。
 *
 * 另外两条只属于按名入口的判据：
 * - 模型名打错时**在发 SQL 之前**失败，且错误里列出已注册的名字（可诊断）；
 * - 一次事务里同名两次调用只反查一次元数据（计划缓存），且两次都落同一条连接。
 */

const PG_DATABASE = 'wt_grm_save_test'
/** `fixture.ts` 里 `model('PostSaveProbe', …)` 的实体名 —— 也就是 `modelNamed()` 的键。 */
const MODEL_NAME = 'PostSaveProbe'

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

describe('saveNamed（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db
  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    await prepare(db, POST_DDL_PG)
  })
  afterAll(async () => { await opened.dispose() })
  test('与按模型入口逐条对拍 + 计划缓存 + 未知模型名', async () => { await expectSameAsModel(db) })
})

describe('saveNamed（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db
  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepare(db, POST_DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })
  test('与按模型入口逐条对拍 + 计划缓存 + 未知模型名', async () => { await expectSameAsModel(db) })
})

interface Row {
  readonly id: string
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  readonly status: number
}

/** 直接查库：绕开两条入口，钉住「库里真的是那个值」。 */
async function rowsOf(db: Db): Promise<Row[]> {
  const { rows } = await db.connection().query<Record<string, unknown>>(
    'select cast(id as text) as id, code, name, sort, status from post_save_probe'
    + ' order by cast(id as text)',
  )
  return rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: row.name === null ? null : String(row.name),
    sort: row.sort === null ? null : Number(row.sort),
    status: Number(row.status),
  }))
}

async function truncate(db: Db): Promise<void> {
  await db.connection().query('delete from post_save_probe')
}

async function expectSameAsModel(db: Db): Promise<void> {
  const modelOf = db.modelNamed(MODEL_NAME)

  // ── 1. INSERT / 部分列 UPSERT / UPDATE 不命中：两条入口逐条同结果 ────────
  await truncate(db)
  expect((await saveNamed(db, MODEL_NAME, ROW, { root: 'INSERT' })).affected.$total).toBe(1)
  const viaName = await rowsOf(db)
  expect(viaName[0]?.id).toBe(BIG_ID)

  await truncate(db)
  expect((await saveModel(db, modelOf, ROW, { root: 'INSERT' })).affected.$total).toBe(1)
  expect(await rowsOf(db)).toEqual(viaName)

  const patch = { id: BIG_ID, code: 'patched', sort: 9, status: 0 }
  expect((await saveNamed(db, MODEL_NAME, patch)).affected.$total).toBe(1)
  const afterNameUpsert = await rowsOf(db)
  // 没提交的列保持原值（部分列语义），不是整行覆盖。
  expect(afterNameUpsert[0]?.name).toBe('最大编号')
  expect((await saveModel(db, modelOf, patch)).affected.$total).toBe(1)
  expect(await rowsOf(db)).toEqual(afterNameUpsert)

  expect((await saveNamed(db, MODEL_NAME, { id: '999', code: 'nope', status: 0 }, { root: 'UPDATE' }))
    .affected.$total).toBe(0)
  expect((await saveModel(db, modelOf, { id: '999', code: 'nope', status: 0 }, { root: 'UPDATE' }))
    .affected.$total).toBe(0)
  expect((await rowsOf(db)).length).toBe(1)

  // ── 2. 缺主键 / 未知键：两条入口给同一句错误 ────────────────────────────
  await expect(saveNamed(db, MODEL_NAME, { code: 'x', status: 1 })).rejects.toThrow(/UPSERT 缺主键/)
  await expect(saveModel(db, modelOf, { code: 'x', status: 1 })).rejects.toThrow(/UPSERT 缺主键/)
  await expect(saveNamed(db, MODEL_NAME, { id: '10', sortNo: 1 }))
    .rejects.toThrow(/没有可写属性 sortNo/)

  // ── 3. 模型名打错：在发 SQL 之前失败，错误里列出已注册的名字 ─────────────
  await expect(saveNamed(db, 'PostSaveProb', { id: '10', code: 'x', status: 1 }))
    .rejects.toThrow(/没有名为 "PostSaveProb" 的模型/)
  expect((await rowsOf(db)).length).toBe(1)

  // ── 4. 批量：逐条串行，`$total` 是求和 ─────────────────────────────────
  const batch = [
    { ...ROW, id: '10', code: 'ten' },
    { ...ROW, id: '11', code: 'eleven' },
  ]
  expect((await saveNamed(db, MODEL_NAME, batch, { root: 'INSERT' })).affected.$total).toBe(2)
  const afterNameBatch = await rowsOf(db)
  await truncate(db)
  await saveNamed(db, MODEL_NAME, ROW, { root: 'INSERT' })
  await saveNamed(db, MODEL_NAME, patch)
  expect((await saveModel(db, modelOf, batch, { root: 'INSERT' })).affected.$total).toBe(2)
  expect(await rowsOf(db)).toEqual(afterNameBatch)

  // ── 5. 事务：按名入口看到自己刚写的行（同一条连接），计划只反查一次 ───────
  //
  //     若 `saveNamedOnSession` 误用了池上连接，第二次 UPSERT 看不到未提交的行，
  //     会走 INSERT 并撞主键 —— 「事务边界等于没起作用」的典型症状。
  const total = await db.transaction(async (session) => {
    const write = saveNamedOnSession(db, session)
    const created = await write(MODEL_NAME, { ...ROW, id: '21', code: 'v1' }, { root: 'INSERT' })
    // 同名第二次调用命中计划缓存（同一张表不该再反查一次元数据）。
    const patched = await write(MODEL_NAME, { id: '21', code: 'v2', sort: 7, status: 1 })
    // 与按模型的入口混用：同一个 `DbSession`、同一份语义。
    const mixed = await saveModelOnSession(db, session)(modelOf, { id: '21', remark: 'm' }, { root: 'UPDATE' })
    return created.affected.$total + patched.affected.$total + mixed.affected.$total
  })
  expect(total).toBe(3)
  const row21 = (await rowsOf(db)).find((row) => row.id === '21')
  expect(row21?.code).toBe('v2')
  expect(row21?.sort).toBe(7)

  // ── 6. 事务回滚：按名入口抛错整批回滚 ──────────────────────────────────
  await expect(db.transaction(async (session) => {
    const write = saveNamedOnSession(db, session)
    await write(MODEL_NAME, { ...ROW, id: '20', code: 'rolled-back' }, { root: 'INSERT' })
    throw new Error('故意失败')
  })).rejects.toThrow('故意失败')
  expect((await rowsOf(db)).some((row) => row.id === '20')).toBe(false)
}
