import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, notNullFlagOf, placeholderOf, type QueryPort } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { BIG_ID, POST_DDL_PG, POST_DDL_SQLITE, seedPosts } from './support/post-fixture.ts'
import { expectNullableOrdering } from './support/null-order.ts'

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
 * 5. **计算列（`computed`）与投影合成一份 `select`**：`notNullFlagOf()` 在两种方言上
 *    都回整数 0/1，且不与投影键重名（重名在构造期抛错，见 `expectComputed`）。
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

/**
 * 计算列（`computed` / `notNullFlagOf`）的**双方言**验收。
 *
 * ## 为什么这条能力必须有用例
 *
 * 它是 `GET /changes` 的 `restorable` 那一列的唯一来源。`content_snapshot` 是几百 KB
 * 的资产原文，历史列表只需要「这一版能不能恢复」这一个布尔 —— 若有人把实现退回
 * 「把原文读出来再在 JS 里判空」，接口的响应形状**完全不变**，只会悄悄把一页 100 条
 * 变成几十 MB 的内存峰值。用例是这条约束唯一的执行者。
 *
 * ## 守的三件事
 *
 * 1. **不读原文也能算出 0/1**：种子行里 `remark` 是 `''`（非空）、`null`（空）、
 *    `'x'`（非空）三种，`''` 与 `null` 的区分正是 `IS NULL` 与「真值判断」的分水岭 ——
 *    写成 `where remark <> ''` 或 JS 的 `Boolean()` 都会在这里回 0。
 * 2. **两种方言同值**：`pg` 回 `number`、sql.js 也回 `number`，`Number(value) === 1` 归一。
 * 3. **计算列与投影合成一次查询**（不是二次读），且重名在构造期抛错。
 */
async function expectComputed(db: Db): Promise<void> {
  /**
   * 投影只声明 `id` / `code`，**不声明** `remark` —— 计算列的存在理由就是
   * 「列不进投影也能对它做判断」。`id` 是编号列（会被 `cast(… as text)`），
   * 顺带守住「计算列不影响投影口径」。
   */
  const port = db.queries<{ id: unknown; code: string; hasRemark: unknown }>(
    SYSTEM_POST_PROBE_DESCRIPTOR.name,
    ['id', 'code'],
  )
  const rows = await port.list({
    orders: [{ property: 'code', direction: 'asc' }],
    computed: { hasRemark: notNullFlagOf('remark') },
  })

  // 键集合：投影两列 + 计算列一列，且 `remark` 原文**没有**进响应。
  expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['code', 'hasRemark', 'id'])
  // 值：`big` → 'x'、`se` → ''（**空串也算有值**）、`test` → null。
  expect(rows.map((row) => [row.code, Number(row.hasRemark)])).toEqual([
    ['big', 1],
    ['se', 1],
    ['test', 0],
  ])
  // 编号列仍是精确的 19 位（计算列不该把整条投影降级成 `select *`）。
  expect(rows.find((row) => row.code === 'big')?.id).toBe(BIG_ID)

  // 计算列与判据 / 计数可以同用：计数只取 `dsl.count()`，不受 `computed` 影响。
  expect(await port.count({ filters: [{ kind: 'equals', property: 'code', value: 'big' }] })).toBe(1)

  // 重名：构造期抛错而不是「后者覆盖前者」（两种方言读到不同的那一份）。
  // 用 `rejects` 而不是 `toThrow`：`list()` 是 async 方法，`build()` 在它体内抛，
  // 对外是一个 rejected promise —— 写成 `toThrow` 会恒绿（抛在 promise 里，同步没抛）。
  await expect(port.list({ computed: { code: notNullFlagOf('remark') } }))
    .rejects.toThrow(/计算列 "code" 与投影里的同名属性冲突/)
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

  test('计算列 notNullFlagOf：不读原文也算得出 0/1', async () => {
    await expectComputed(db)
  })

  // `query.ts` 用 `ExpressionOrder(..., nulls)`，不写时是 `'UNSPECIFIED'` ——
  // 那会让两种方言各用各的默认（判据见 `support/null-order.ts`）。
  test('排序的 NULL 位置按 PostgreSQL 语义', async () => {
    await expectQueryNullOrdering(db)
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

  test('计算列 notNullFlagOf：不读原文也算得出 0/1', async () => {
    await expectComputed(db)
  })

  test('排序的 NULL 位置按 PostgreSQL 语义（SQLite 默认相反）', async () => {
    await expectQueryNullOrdering(db)
  })
})

/**
 * `query.ts` 的 `ExpressionOrder(..., nullsPlacementOf(...))` 有没有真的传下去。
 *
 * `remark` 不在 `PROPERTIES` 里 —— 排序用的是模型属性（`table[order.property]`），
 * 不是投影别名，所以「未投影的列也能排」顺带被这条守住。
 */
async function expectQueryNullOrdering(db: Db): Promise<void> {
  const port = queries(db)
  await expectNullableOrdering(async (direction) => {
    const rows = await port.list({ orders: [{ property: 'remark', direction }] })
    return rows.map((row) => row.code)
  })
}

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

/**
 * 事务内的谓词读（`db.queriesIn()`）。
 *
 * ## 为什么这条必须是**独立**入口
 *
 * 给 `queries()` 加一个可选会话位会让「传了会话却仍在池上读」静默通过 ——
 * 那个症状是「事务里写完立刻读，读到的是旧值」，在用例里只表现为一个对不上的数字。
 * 独立入口之后，「在池上读」与「在会话里读」在调用点上是两个不同的名字。
 *
 * ## 本组守的两件事
 *
 * 1. **同一份判据 / 投影 / 分页**：与池上入口逐条相同（同一条 `createQueryPortOnClient`）；
 * 2. **能看到未提交的写**：事务里 `update` 之后立刻读，读到的必须是新值 ——
 *    这一条同时证明 `session.sql` 与 `session.query` 落在同一条连接上。
 */
describe('事务内谓词读端口（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_db_test', naming: namingOverridesOfDescriptors([SYSTEM_POST_PROBE_DESCRIPTOR]) })
    db = opened.db
    db.registerModels('query-in-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of POST_DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('判据 / 计数 / 分页与池上一致，且看得到未提交的写', async () => {
    await expectQueriesIn(db)
  })
})

describe('事务内谓词读端口（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([SYSTEM_POST_PROBE_DESCRIPTOR]))
    db = opened.db
    db.registerModels('query-in-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    await db.connection().query(POST_DDL_SQLITE)
    await seedPosts(db.connection())
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('判据 / 计数 / 分页与池上一致，且看得到未提交的写', async () => {
    await expectQueriesIn(db)
  })
})

/** 事务内端口的行为断言，两种方言共用一份。 */
async function expectQueriesIn(db: Db): Promise<void> {
  const pooled = db.queries<Row>(SYSTEM_POST_PROBE_DESCRIPTOR.name, PROPERTIES)
  // 池上基线：`status = 0` 命中两行（`se` 与 `test`）。
  expect((await pooled.list({ filters: [{ kind: 'equals', property: 'status', value: 0 }] }))
    .map((row) => row.code).sort()).toEqual(['se', 'test'])

  const observed = await db.transaction(async (session) => {
    const scoped = db.queriesIn<Row>(session, SYSTEM_POST_PROBE_DESCRIPTOR.name, PROPERTIES)

    // 1) 同一份判据 / 投影：与池上逐条相同。
    const filtered = (await scoped.list({ filters: [{ kind: 'equals', property: 'status', value: 0 }] }))
      .map((row) => row.code).sort()
    const counted = await scoped.count({ filters: [{ kind: 'equals', property: 'status', value: 0 }] })
    const page = await scoped.page({
      pageNo: 1,
      pageSize: 2,
      orders: [{ property: 'sort', direction: 'asc' }],
    })

    // 2) 未提交的写立刻可见 —— 池上读**读不到**（那正是「事务边界没起作用」的症状）。
    await session.query('update system_post_probe set status = 1 where code = ' + placeholderOf(db.connection().placeholder, 1), ['se'])
    const afterWrite = (await scoped.list({ filters: [{ kind: 'equals', property: 'status', value: 0 }] }))
      .map((row) => row.code).sort()
    const pooledAfterWrite = (await pooled.list({ filters: [{ kind: 'equals', property: 'status', value: 0 }] }))
      .map((row) => row.code).sort()

    return { filtered, counted, page, afterWrite, pooledAfterWrite }
  })

  expect(observed.filtered).toEqual(['se', 'test'])
  expect(observed.counted).toBe(2)
  expect(observed.page.rows.map((row) => row.code)).toEqual(['big', 'se'])
  expect(observed.page.totalRowCount).toBe(3)
  // 事务里改过之后：`se` 不再命中。
  expect(observed.afterWrite).toEqual(['test'])

  /**
   * 同一时刻「池上那条端口」看到的值**随方言不同**，而这不是缺陷。
   *
   * | 方言 | 事务媒介 | 池上端口看到 |
   * | --- | --- | --- |
   * | PostgreSQL | 池里**另一条**连接 | 事务外快照 → `se` 仍命中（`['se','test']`） |
   * | sql.js | 同一个内存库、同一条连接 | 事务内的中间态 → `se` 不再命中（`['test']`） |
   *
   * 实测（`okm252`，本用例的第一版把两种方言都断言成 `['se','test']`，
   * sql.js 上如实回 `['test']`）。sql.js 没有第二条连接可用，
   * 所以「池上读 = 事务外快照」这条在它身上**不成立** —— 它也不该被要求成立：
   * 浏览器形态只有一个用户、一份内存库，没有并发读的另一方。
   *
   * 断言写成方言分支而不是放宽成「任选其一」：放宽之后，PG 上真的退化成
   * 「事务没隔离」也会绿。
   */
  expect(observed.pooledAfterWrite).toEqual(
    db.connection().placeholder === 'numbered' ? ['se', 'test'] : ['test'],
  )
}
