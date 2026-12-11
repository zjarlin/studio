import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  renderFilter,
  type FieldFilter,
  type ModelDescriptor,
} from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * `jsonArray` / `longset` 两条判据的**双方言**验收。
 *
 * ## 为什么这两条要单独一组
 *
 * 它们是 `filter.ts` 里**唯一**按方言分叉的渲染（`jsonb` 值等值 vs SQLite 的规范
 * 签名、`jsonb_array_elements_text` vs `json_each`）。其余判据（`equals` /
 * `contains`）在两种方言上是同一条 SQL，写错只会在真库上 `syntax error`；
 * 这两条写错的症状是**静默 0 行**或**静默全命中** —— 接口回 200，数据不对。
 *
 * ## 断言的是「命中哪些行」，不是 SQL 文本
 *
 * SQL 文本由 ORM + 方言生成，写进断言等于把实现抄一遍。所以两侧都建同一张表、
 * 灌同一批行，然后用同一串判据查，比 `id` 集合。
 *
 * ## 口径来自 182 实测（`system-api/backend/legacy-conditions.ts` 的
 * `jsonArrayEqualsClause` / `canonicalLongSetSql`）
 *
 * | 判据 | 语义 |
 * | --- | --- |
 * | `jsonArray` | **有序等值**：`["a","b"]` ≠ `["b","a"]`，`[1,1]` ≠ `[1]`；`1.0` = `1`（jsonb 归一） |
 * | `longset` | **集合等值**：顺序无关、重复折叠、元素截断成整数 |
 */

/**
 * 探针表：一列 `jsonArray`（`@Serialized List<String>`）+ 一列 `longset`
 * （`@Serialized Set<Long>`），列集合与 `system_tenant.websites` /
 * `system_role.data_scope_dept_ids` 同形（PG 上是 `jsonb`，SQLite 上是 `TEXT`）。
 */
const JSON_PROBE: ModelDescriptor = {
  name: 'JsonProbe',
  tableName: 'json_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    websites: { type: 'varchar', name: 'websites', nullable: true },
    deptIds: { type: 'varchar', name: 'dept_ids', nullable: true },
  },
}

const DDL_PG = `
drop table if exists json_probe;
create table json_probe (
  id bigint not null primary key,
  websites jsonb,
  dept_ids jsonb
);
`

const DDL_SQLITE = `
create table json_probe (
  id integer not null primary key,
  websites text,
  dept_ids text
);
`

/**
 * 七行，每行守一条判据。
 *
 * | id | websites | deptIds | 守什么 |
 * | --- | --- | --- | --- |
 * | 1 | `["a","b"]` | `[100,112]` | 正常行 |
 * | 2 | `["b","a"]` | `[112,100]` | 数组顺序不同（`jsonArray` 应不命中）、集合顺序不同（`longset` 应命中） |
 * | 3 | `[1]` | `[100]` | 数字元素：`jsonArray` 与 `["1"]` **不等** |
 * | 4 | `["1"]` | `[100,100,112]` | 字符串元素；集合带重复（应折叠） |
 * | 5 | `[]` | `[]` | 空数组（`IS NOT NULL` 要过、签名是空串） |
 * | 6 | `NULL` | `NULL` | 列是 NULL（**任何**判据都不该命中） |
 * | 7 | `[1.0]` | `[112.9]` | 数字归一（`jsonb`：`1.0` = `1`）、集合截断（`112.9` → `112`） |
 */
const SEED: readonly { readonly id: number; readonly websites: string | null; readonly deptIds: string | null }[] = [
  { id: 1, websites: '["a","b"]', deptIds: '[100,112]' },
  { id: 2, websites: '["b","a"]', deptIds: '[112,100]' },
  { id: 3, websites: '[1]', deptIds: '[100]' },
  { id: 4, websites: '["1"]', deptIds: '[100,100,112]' },
  { id: 5, websites: '[]', deptIds: '[]' },
  { id: 6, websites: null, deptIds: null },
  { id: 7, websites: '[1.0]', deptIds: '[112.9]' },
]

/** 命中行的编号（升序），一次判据查询。 */
async function idsOf(db: Db, filter: FieldFilter): Promise<readonly string[]> {
  const rows = await db.queries<{ id: unknown }>('JsonProbe', ['id']).list({
    filters: [filter],
    orders: [{ property: 'id', direction: 'asc' }],
  })
  return rows.map((row) => String(row.id))
}

/** 两条方言共用的那组断言。 */
async function expectJsonSemantics(db: Db): Promise<void> {
  // ── jsonArray：有序等值 ───────────────────────────────────────────────
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '["a","b"]' })).toEqual(['1'])
  // 顺序反了就不等 —— 与「集合相等」区分开的唯一一格。
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '["b","a"]' })).toEqual(['2'])
  // 数字 `1` 与字符串 `"1"` 不等：`jsonb` 的类型是值的一部分，SQLite 侧靠签名前缀区分。
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '[1]' })).toEqual(['3', '7'])
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '["1"]' })).toEqual(['4'])
  // 空数组命中空数组，且**不**命中 NULL 列（`IS NOT NULL` 的用处）。
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '[]' })).toEqual(['5'])
  // 多一个元素 / 少一个元素 / 换一个值都是 0 行。
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '["a"]' })).toEqual([])
  expect(await idsOf(db, { kind: 'jsonArray', property: 'websites', value: '["a","b","c"]' })).toEqual([])

  // ── longset：集合等值 ───────────────────────────────────────────────
  // 顺序无关、重复折叠：`[100,112]` / `[112,100]` / `[100,100,112]` 三行同命中。
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '100,112' })).toEqual(['1', '2', '4'])
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '100' })).toEqual(['3'])
  // 空集合命中空数组，且不命中 NULL 列。
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '' })).toEqual(['5'])
  // 多一个元素 / 少一个元素都是 0 行。
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '100,112,999' })).toEqual([])
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '100,112' })).not.toContain('3')
  // 元素**截断**成整数（`112.9` → `112`）：Java 侧是 `longValue()`，PG 的 `::bigint`
  // 却是四舍五入 —— 所以渲染写的是 `trunc(...)::bigint`。若改回 `::bigint`，
  // 这一行会在 PG 上变成 `113`、于是这条断言单独红。
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '112' })).toEqual(['7'])
  expect(await idsOf(db, { kind: 'longset', property: 'deptIds', value: '113' })).toEqual([])
}

describe('jsonArray / longset 判据（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([JSON_PROBE]),
    })
    db = opened.db
    db.registerModels('json-probe-pg', [modelOfDescriptor(JSON_PROBE)])
    await db.ready()
    await db.connection().query(DDL_PG)
    for (const row of SEED) {
      await db.connection().query(
        'insert into json_probe (id, websites, dept_ids) values ($1, $2::jsonb, $3::jsonb)',
        [row.id, row.websites, row.deptIds],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('有序等值 / 集合等值 / NULL 不命中', async () => {
    await expectJsonSemantics(db)
  })

  test('连接上带方言位（postgres），渲染据此选 jsonb 分支', () => {
    expect(db.connection().dialect).toBe('postgres')
  })
})

describe('jsonArray / longset 判据（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    opened = await openSqlJs(undefined, namingOverridesOfDescriptors([JSON_PROBE]))
    db = opened.db
    db.registerModels('json-probe-sqljs', [modelOfDescriptor(JSON_PROBE)])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
    for (const row of SEED) {
      await db.connection().query(
        'insert into json_probe (id, websites, dept_ids) values (?, ?, ?)',
        [row.id, row.websites, row.deptIds],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('有序等值 / 集合等值 / NULL 不命中', async () => {
    await expectJsonSemantics(db)
  })

  test('连接上带方言位（sqlite），渲染据此选规范签名分支', () => {
    expect(db.connection().dialect).toBe('sqlite')
  })
})

describe('缺方言时的拒绝面', () => {
  test('jsonArray / longset 不给 RenderContext 就抛错，不猜一个方言', () => {
    const table = { websites: { eq: () => ({}), ilike: () => ({}), isNotNull: () => ({}) } }
    expect(() => renderFilter(table, { kind: 'jsonArray', property: 'websites', value: '[]' }))
      .toThrow(/渲染需要方言/)
    expect(() => renderFilter(table, { kind: 'longset', property: 'websites', value: '1,2' }))
      .toThrow(/渲染需要方言/)
  })

  test('给了未交付的方言（mysql / oracle）也抛错，不回落 sqlite 的规范签名', () => {
    // `DbDialect` 是上游 `Dialect`（5 个值），所以「渲染只实现了 postgres / sqlite」
    // 这件事只能在这里守：回落会把 `json_each` 发到 MySQL 上，报一句语法错。
    const table = { websites: { eq: () => ({}), ilike: () => ({}), isNotNull: () => ({}) } }
    expect(() =>
      renderFilter(table, { kind: 'jsonArray', property: 'websites', value: '[]' }, { dialect: 'mysql' }),
    ).toThrow(/mysql/)
    expect(() =>
      renderFilter(table, { kind: 'longset', property: 'websites', value: '1,2' }, { dialect: 'oracle' }),
    ).toThrow(/oracle/)
  })
})

describe('方言位不是猜出来的', () => {
  test('两个内置驱动各自声明方言，且与驱动名无关', async () => {
    // 驱动名是注册表键（`better-sqlite3` / `postgres`），方言是连接上自报的
    // （`sqlite` / `postgres`）。两者不是同一个词，浏览器形态的 `sqljs` 也报 `sqlite`。
    const opened = await openSqlJs()
    try {
      expect(opened.db.connection('better-sqlite3').dialect).toBe('sqlite')
    } finally {
      await opened.dispose()
    }
    const pg = await openPostgres({ database: 'wt_grm_db_test' })
    try {
      pg.db.useDriver(postgresDriver)
      expect(pg.db.connection('postgres').dialect).toBe('postgres')
    } finally {
      await pg.dispose()
    }
  })
})
