import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  Db,
  buildModelsFromSpecs,
  resetModelSpecCacheForTests,
  type ModelSpec,
} from '../backend/index.ts'
import { openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'

/**
 * 「从元数据反序列化出的模型」能不能走**按名字工作的**读端口。
 *
 * ## 这条判据从哪来
 *
 * 用户的写法是 `db.modelNamed('SystemUser')` + `createQuery(model, …)` —— 那条链
 * 只认模型实例，不看描述符。但本仓的端口（`db.queries()` / `db.view()` / `db.pages()`
 * …）按**模型名**工作，要一份描述符才知道「属性名 → 列名」与「哪一列要 cast」。
 * 于是「反序列化模型」与「正常写法」之间原来少一根线：
 *
 * ```
 * db.modelNamed() → createQuery()          ✅ 能跑
 * db.queries() / db.view()                 ❌ 没有对应的描述符
 * ```
 *
 * `buildModelsFromSpecs()` 现在会派生并登记描述符（见 `backend/model-loader.ts` 的
 * `descriptorsOfSpecs()`），本文件守的就是这根线。
 *
 * ## 判据是**编号精确**，不是「能查」
 *
 * 裸 `createQuery()` 的 map 投影没有 `cast(… as text)`：19 位编号先过 JS `number`，
 * 末三位变成 `000`。所以这里必须用 `BIG_ID` 断言，否则「补了描述符但没生效」
 * 也会绿 —— 那正是这条桥要消灭的静默缺陷。
 */
const SPEC: ModelSpec = {
  name: 'SpecLoadedPostProbe',
  tableName: 'system_post_probe',
  idKey: 'id',
  columns: [
    { property: 'id', column: { p: 'i64' } },
    { property: 'code', column: { p: 'str', length: 255 } },
    { property: 'name', column: { p: 'str', length: 255 }, nullable: true },
    { property: 'sort', column: { p: 'i32' }, nullable: true },
    { property: 'status', column: { p: 'i32' } },
  ],
}

describe('元数据模型走按名字的读端口（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    resetModelSpecCacheForTests()
    opened = await openSqlJs()
    db = opened.db
    db.registerModels('spec-loaded-probe', buildModelsFromSpecs([SPEC]))
    await db.ready()
    await db.connection().query(POST_DDL_SQLITE)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('db.queries()：bigint 走 cast(… as text)，19 位编号精确', async () => {
    const rows = await db
      .queries<{ readonly id: unknown; readonly code: string }>(SPEC.name, ['id', 'code'])
      .list({ orders: [{ property: 'code', direction: 'asc' }] })
    expect(rows.map((row) => row.code)).toEqual(['big', 'se', 'test'])
    // 裸 createQuery 的 map 投影在这里回 `…288000`（见文件头）。
    expect(rows.find((row) => row.code === 'big')?.id).toBe(BIG_ID)
  })

  test('db.view() + findMany：同一条投影口径（两处必须同源）', async () => {
    const view = db.view(SPEC.name, ['id', 'code'])
    const rows = (await db.client().findMany(view, { criteria: {} })) as unknown as ReadonlyArray<{
      readonly id: unknown
      readonly code: string
    }>
    expect(rows.length).toBe(3)
    expect(rows.find((row) => row.code === 'big')?.id).toBe(BIG_ID)
  })

  test('db.pages()：按描述符分页，总数与行序来自同一份判据', async () => {
    const page = await db.pages<{ readonly code: string }>(SPEC.name).page({
      properties: ['code'],
      limit: 2,
      offset: 0,
      orders: [{ property: 'code', direction: 'asc' }],
    })
    expect(page.rows.map((row) => row.code)).toEqual(['big', 'se'])
    expect(Number(page.total)).toBe(3)
  })
})
