import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dsl } from '@ts-grm/core'
import initSqlJs from 'sql.js'
import { Db, containsPattern, renderFilter, renderFilters, type FieldFilter } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * 条件渲染层（`backend/filter.ts`）的**双方言**验收。
 *
 * ## 这一层守的是什么
 *
 * 换 ORM 后「怎么把请求里的条件变成谓词」换了实现，但**判据一条都不该变**：
 * 整型走字符串避免 19 位主键丢精度、时间已补零到定宽、`%` / `_` 不转义、
 * 反斜杠是转义符。这些是 182 实测出来的旧协议行为，判据留在 `system-api`
 * （纯 JS），渲染留在本包 —— 本组用例只验渲染这一半。
 *
 * 所以断言的是**命中哪些行**，不是 SQL 文本：SQL 文本由 ORM 生成，
 * 把它写进断言等于把 ORM 换回去。
 *
 * ## 为什么两种方言各跑一遍、期望值只写一份
 *
 * 「两边都绿」如果只是两份夹具各自自洽，就证明不了业务代码在两边同形。
 */

const CODES = ['se', 'user', 'HR', 'test', 'x\\%y', '100%', 'a_b', 'a\\b', '%', 'y%']

const DDL_PG = `
drop table if exists system_post_probe;
create table system_post_probe (
  create_time timestamp not null,
  update_time timestamp,
  id bigint not null primary key,
  updater bigint,
  creator bigint,
  code varchar(255) not null,
  name varchar(255),
  sort integer,
  remark varchar(255),
  status integer not null
);
`

const DDL_SQLITE = `
create table system_post_probe (
  create_time text not null,
  update_time text,
  id integer not null primary key,
  updater integer,
  creator integer,
  code text not null,
  name text,
  sort integer,
  remark text,
  status integer not null
);
`

/** 夹具行：`id` 与 `sort` 刻意不同，用来区分「按 id 命中」与「按 sort 命中」。 */
interface SeedRow {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly sort: number
  readonly status: number
  readonly createTime: string
}

/**
 * 十行，`id` 从 1 起，`sort` 反序（`id=1` 的 `sort=10`）。
 *
 * `%` 与 `y%` 两行是必要的：前者是「输入是纯通配符」的边界，后者区分
 * 「前导通配符最少吞一个字符」这种事（与 `like.test.ts` 同一份夹具口径）。
 */
const ROWS: readonly SeedRow[] = CODES.map((code, index) => ({
  id: String(index + 1),
  code,
  name: `n${index + 1}`,
  sort: CODES.length - index,
  status: index % 2 === 0 ? 0 : 1,
  createTime: '2021-01-05 17:03:48',
}))

/**
 * 一次条件查询：`filters` 走 {@link renderFilters}，返回命中行的 `code`（升序）。
 *
 * 投影走 `dsl.native.str` 的 `cast(id as text)`：与功能包里 `db.view()` 对
 * `bigint` 列的默认处理同一口径（裸投影在两种方言上都会舍入 19 位编号）。
 */
async function queryCodes(db: Db, filters: readonly FieldFilter[]): Promise<readonly string[]> {
  const query = db.client().createQuery(SystemPostProbe, (q, t) => {
    q.where(renderFilters(t, filters))
    q.orderBy(t.code)
    return q.select({ code: t.code })
  })
  const rows = (await query.fetchList()) as { readonly code: string }[]
  return rows.map((row) => row.code)
}

/** 单条判据的渲染结果直接观察：`renderFilter` 抛错的那条分支需要它。 */
async function expectFilterSemantics(db: Db): Promise<void> {
  // 1) `contains` 走 containsPattern + EXACT：与旧实现 `'%' + text + '%'` 逐条相同。
  expect(await queryCodes(db, [{ kind: 'contains', property: 'code', value: 'e' }]))
    .toEqual(['se', 'test', 'user'])
  // 通配符**不转义**（旧行为），所以 `a_` 同时命中 `a\b` 与 `a_b`。
  expect(await queryCodes(db, [{ kind: 'contains', property: 'code', value: 'a_' }]))
    .toEqual(['a\\b', 'a_b'])
  // 反斜杠是转义符：`\%` 是字面百分号，比 `\` 多命中中间带反斜杠的那一行。
  expect(await queryCodes(db, [{ kind: 'contains', property: 'code', value: '\\%' }]))
    .toEqual(['%', '100%', 'x\\%y', 'y%'])
  expect(await queryCodes(db, [{ kind: 'contains', property: 'code', value: '\\' }]))
    .toEqual(['%', '100%', 'y%'])

  // 2) `equals` 的六种标量。整型以**字符串**提交（19 位编号不能过 Number）。
  expect(await queryCodes(db, [{ kind: 'equals', property: 'id', value: '3' }])).toEqual(['HR'])
  expect(await queryCodes(db, [{ kind: 'equals', property: 'sort', value: '8' }])).toEqual(['HR'])
  // 夹具里 `status` 是 `index % 2`，偶数行（`se` / `HR` / `x\%y` / `a_b` / `%`）才是 0。
  expect(await queryCodes(db, [{ kind: 'equals', property: 'status', value: 0 }]))
    .toEqual(['%', 'HR', 'a_b', 'se', 'x\\%y'])
  // 时间：调用方已把输入补零到定宽（`coerceDateTime`），两种方言同形。
  expect(await queryCodes(db, [{ kind: 'equals', property: 'createTime', value: '2021-01-05 17:03:48' }]))
    .toHaveLength(ROWS.length)

  // 3) `oneOf`：命中给定集合里的任意一个；编号以字符串提交（19 位不能过 Number）。
  expect(await queryCodes(db, [{ kind: 'oneOf', property: 'code', value: ['se', 'HR'] }]))
    .toEqual(['HR', 'se'])
  // `CODES` 的下标：`HR` 是 `id=3`、`test` 是 `id=4`（`id` 从 1 起）。
  expect(await queryCodes(db, [{ kind: 'oneOf', property: 'id', value: ['3', '4'] }]))
    .toEqual(['HR', 'test'])
  expect(await queryCodes(db, [{ kind: 'oneOf', property: 'sort', value: ['8'] }])).toEqual(['HR'])
  // 空数组是**恒假**，不是「不挂条件」：调用方表达的是「这批 id 是空集合」，
  // 丢条件会把它变成「全部」——那是静默给错数据。
  expect(await queryCodes(db, [{ kind: 'oneOf', property: 'code', value: [] }])).toEqual([])

  // 3b) `notEquals`：逻辑删除的 `deleted <> 1`。夹具里没有 `deleted` 列，
  // 所以用 `status` 验否定语义 —— `status` 是 `index % 2`，奇数下标那五行。
  expect(await queryCodes(db, [{ kind: 'notEquals', property: 'status', value: 0 }]))
    .toEqual(['100%', 'a\\b', 'test', 'user', 'y%'])
  // `ne` 是**否定**而不是「不等于即忽略」：不存在的值命中全部行。
  expect(await queryCodes(db, [{ kind: 'notEquals', property: 'status', value: 9 }]))
    .toEqual([...CODES].sort())

  // 3b-2) `gte` / `lte`：闭区间两端。夹具的 `createTime` 十行同值，所以区间用例
  // 改按 `sort`（`id=1` 的 `sort=10`，`id=10` 的 `sort=1`）——期望值不依赖
  // 任何一行的具体时间，只依赖「下界含等号」这件事。
  expect(await queryCodes(db, [{ kind: 'gte', property: 'sort', value: '8' }]))
    .toEqual(['HR', 'se', 'user'])
  expect(await queryCodes(db, [{ kind: 'lte', property: 'sort', value: '2' }]))
    .toEqual(['%', 'y%'])
  // 两侧都给 = 闭区间；`sort=3..8` 正好三行（`sort` 是 `10..1` 递减，`id=3..8`）。
  expect(await queryCodes(db, [
    { kind: 'gte', property: 'sort', value: '3' },
    { kind: 'lte', property: 'sort', value: '8' },
  ])).toEqual(['100%', 'HR', 'a\\b', 'a_b', 'test', 'x\\%y'])
  // 边界含等号：`sort` 恰好等于下界 / 上界的那一行必须命中。
  expect(await queryCodes(db, [
    { kind: 'gte', property: 'sort', value: '10' },
    { kind: 'lte', property: 'sort', value: '10' },
  ])).toEqual(['se'])
  // 时间列同一条判据：定宽文本的字典序就是时间序，两种方言同一份原文。
  expect(await queryCodes(db, [{ kind: 'gte', property: 'createTime', value: '2021-01-05 17:03:48' }]))
    .toHaveLength(ROWS.length)
  expect(await queryCodes(db, [{ kind: 'lte', property: 'createTime', value: '2020-01-05 17:03:48' }]))
    .toEqual([])

  // 3b-3) `isNull`：`graph_id is null` 那一类「默认图」判据。
  // 夹具的 `remark` 十行全是 NULL、`sort` 十行都有值 —— 两条一起验，
  // 才能区分「真的判了 IS NULL」与「恒真 / 恒假」两种坏法。
  expect(await queryCodes(db, [{ kind: 'isNull', property: 'remark' }]))
    .toEqual([...CODES].sort())
  expect(await queryCodes(db, [{ kind: 'isNull', property: 'sort' }])).toEqual([])
  // 与其它判据一样取 AND：`isNull(remark)` 再叠一条只命中一行的条件。
  expect(await queryCodes(db, [
    { kind: 'isNull', property: 'remark' },
    { kind: 'equals', property: 'code', value: 'se' },
  ])).toEqual(['se'])

  // 3c) `anyContains`：一个关键字同时搜多列，是 OR 而不是 AND。
  // `n3` 只出现在 `name`（第 3 行 `HR`），`se` 只出现在 `code` —— 两条都命中同一行。
  expect(await queryCodes(db, [{ kind: 'anyContains', properties: ['code', 'name'], value: 'n3' }]))
    .toEqual(['HR'])
  // `se` 只在 `code` 里（`name` 是 `n1…n10`）：命中 `se` 与 `user`。
  expect(await queryCodes(db, [{ kind: 'anyContains', properties: ['code', 'name'], value: 'se' }]))
    .toEqual(['se', 'user'])
  // 三列同时「包含」不等于「任一列包含」：`e` 与 `3` 分处不同列，`anyContains` 仍命中。
  expect(await queryCodes(db, [{ kind: 'anyContains', properties: ['code', 'name'], value: 'e' }]))
    .toEqual(['se', 'test', 'user'])
  // 空属性列表是显式拒绝（否则「关键字筛选静默失效 = 回全量」）。
  expect(() => renderFilter({}, { kind: 'anyContains', properties: [], value: 'x' }))
    .toThrow(/没有给出任何属性/)

  // 4) 多条判据是 AND，不是 OR；空数组不挂 WHERE（回全部行）。
  // `e` 命中 se / test / user，其中只有 `se` 的 status 是 0 —— 若实现是 OR，这条会多两行。
  expect(await queryCodes(db, [
    { kind: 'equals', property: 'status', value: 0 },
    { kind: 'contains', property: 'code', value: 'e' },
  ])).toEqual(['se'])
  expect(await queryCodes(db, [])).toEqual([...CODES].sort())
}

describe('条件渲染（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_db_test' })
    db = opened.db
    db.registerModels('filter-probe-pg', [SystemPostProbe])
    await db.ready()
    await db.connection().query(DDL_PG)
    for (const row of ROWS) {
      await db.connection().query(
        'insert into system_post_probe (id, create_time, code, name, sort, remark, status)'
        + ' values ($1, $2, $3, $4, $5, $6, $7)',
        [row.id, row.createTime, row.code, row.name, row.sort, null, row.status],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('contains / equals / AND 组合 / 空条件 / 未知属性', async () => {
    await expectFilterSemantics(db)
  })
})

describe('条件渲染（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
    db = opened.db
    db.registerModels('filter-probe-sqljs', [SystemPostProbe])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
    for (const row of ROWS) {
      await db.connection().query(
        'insert into system_post_probe (id, create_time, code, name, sort, remark, status)'
        + ' values (?, ?, ?, ?, ?, ?, ?)',
        [row.id, row.createTime, row.code, row.name, row.sort, null, row.status],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('contains / equals / AND 组合 / 空条件 / 未知属性', async () => {
    await expectFilterSemantics(db)
  })
})

describe('renderFilters 的形状契约', () => {
  test('空数组回 undefined（不挂 WHERE），回的不是空 and()', () => {
    expect(renderFilters({}, [])).toBeUndefined()
  })

  test('containsPattern 仍是「两侧加 %」，与旧实现逐字相同', () => {
    expect(containsPattern('部')).toBe('%部%')
    expect(containsPattern('')).toBe('%%')
  })

  test('renderFilter 把 oneOf 交给 in(...)、空数组给恒假', () => {
    const calls: unknown[][] = []
    const table = {
      code: {
        in: (...values: readonly unknown[]) => { calls.push([...values]); return {} },
        isNull: () => ({}),
        isNotNull: () => ({}),
      },
    }
    renderFilter(table, { kind: 'oneOf', property: 'code', value: ['a', 'b'] })
    expect(calls).toEqual([['a', 'b']])
    // 空数组**不**调 `in()`：`in ()` 是语法错，恒假走 nullity 那一对。
    renderFilter(table, { kind: 'oneOf', property: 'code', value: [] })
    expect(calls).toEqual([['a', 'b']])
  })

  test('renderFilter 把 equals 交给 eq、contains 交给 ilike(containsPattern, EXACT)', () => {
    // 假表：只记「谁被怎么调用」。真库那条由上面两组用例守着，这里只验委托方向 ——
    // 委托写反（`equals` 走 like、`contains` 走 eq）在真库上也会红，但红在断言值上，
    // 看不出是哪一步错的。
    const calls: { readonly op: string; readonly value: unknown; readonly mode?: string }[] = []
    const table = {
      code: {
        eq: (value: unknown) => { calls.push({ op: 'eq', value }); return {} },
        ilike: (value: string, mode: string) => { calls.push({ op: 'ilike', value, mode }); return {} },
      },
    }
    renderFilter(table, { kind: 'equals', property: 'code', value: 'a' })
    renderFilter(table, { kind: 'contains', property: 'code', value: 'b' })
    expect(calls).toEqual([
      { op: 'eq', value: 'a' },
      // `EXACT` 而不是默认的 `CONTAINS`：上游 `likePattern()` 的「已带 % 就不补」
      // 判的是原文，会让输入 `\%` 与 `\` 撞成同一个模式（见 `backend/like.ts`）。
      { op: 'ilike', value: '%b%', mode: 'EXACT' },
    ])
  })

  test('renderFilter 把 isNull 交给 isNull()，绝不写成 eq(null)', () => {
    // `= NULL` 在两种方言上都是 `NULL` 而不是 `true`（命中 0 行），所以这条判据
    // 必须走一元谓词。桩记下每个方法是否被调用，判据只看调用名。
    const calls: string[] = []
    const table = {
      graphId: {
        isNull: () => { calls.push('isNull'); return {} },
        eq: (value: unknown) => { calls.push(`eq(${String(value)})`); return {} },
      },
    }
    renderFilter(table, { kind: 'isNull', property: 'graphId' })
    expect(calls).toEqual(['isNull'])
  })

  test('renderFilter 把 gte / lte 交给同名方法（不是 eq / 不是 ne）', () => {
    const calls: { readonly op: string; readonly value: unknown }[] = []
    const table = {
      createTime: {
        gte: (value: unknown) => { calls.push({ op: 'gte', value }); return {} },
        lte: (value: unknown) => { calls.push({ op: 'lte', value }); return {} },
      },
    }
    renderFilter(table, { kind: 'gte', property: 'createTime', value: '2021-01-01 00:00:00' })
    renderFilter(table, { kind: 'lte', property: 'createTime', value: '2021-12-31 23:59:59' })
    expect(calls).toEqual([
      { op: 'gte', value: '2021-01-01 00:00:00' },
      { op: 'lte', value: '2021-12-31 23:59:59' },
    ])
  })

  test('未知属性在 renderFilter 就抛错，不发出一条 no such column 的 SQL', () => {
    expect(() => renderFilter({}, { kind: 'equals', property: 'nope', value: 1 }))
      .toThrow(/没有属性 "nope"/)
  })
})
