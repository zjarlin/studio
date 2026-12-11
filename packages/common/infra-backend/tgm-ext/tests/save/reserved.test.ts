import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto, model, prop } from '@ts-grm/core'
import { PostgresDriver, SqliteDriver } from '@ts-grm/sql'
import type { Db } from '@zjarlin/tgm-ext'
import { save } from '../../backend/index.ts'
import { openPostgres, openSqlJs } from './support/fixture.ts'

/**
 * 保留字列名。
 *
 * 这是「写侧的引号策略必须问驱动」这件事的**唯一**验收：`update` / `set` / `values`
 * 这三个词在手写判定表里被漏掉，在驱动里被引号包住（实测 108 个词差 40 个）。
 * 表名 `order` 与列名 `key` / `select` 同理。
 *
 * 不用 `system_post` 做这件事：那张表没有任何保留字列，跑通了也证明不了引号对不对。
 */
const ReservedProbe = model('Order', 'id', class {
  id = prop.i64().asString()
  // 这些词在 PostgreSQL 与 SQLite 里都是关键字。
  update = prop.str(64).nullable()
  set = prop.str(64).nullable()
  values = prop.str(64).nullable()
  key = prop.str(64).nullable()
  select = prop.i64().asString().nullable()
})

const ReservedInput = dto.input(ReservedProbe, (c) => [
  c.id, c.update, c.set, c.values, c.key, c.select,
])

const DDL_PG = `
drop table if exists "order";
create table "order" (
  id bigint not null primary key,
  "update" varchar(64),
  "set" varchar(64),
  "values" varchar(64),
  "key" varchar(64),
  "select" bigint
);
`

const DDL_SQLITE = `
drop table if exists "order";
create table "order" (
  id integer not null primary key,
  "update" text,
  "set" text,
  "values" text,
  "key" text,
  "select" integer
);
`

async function prepare(db: Db, ddl: string): Promise<void> {
  db.registerModels('reserved', [ReservedProbe])
  await db.ready()
  for (const statement of ddl.split(';')) {
    const trimmed = statement.trim()
    if (trimmed !== '') await db.connection().query(trimmed)
  }
}

describe('保留字标识符（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db
  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_save_test' })
    db = opened.db
    await prepare(db, DDL_PG)
  })
  afterAll(async () => { await opened.dispose() })
  test('写侧引号与读侧一致', async () => { await expectReserved(db, new PostgresDriver({} as never)) })
})

describe('保留字标识符（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db
  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepare(db, DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })
  test('写侧引号与读侧一致', async () => { await expectReserved(db, new SqliteDriver({} as never)) })
})

/**
 * 标识符引号必须**与驱动逐字一致**，不能是一份自备判定表。
 *
 * 这是下面那条 SQL 断言的**方言无关**版本：SQL 断言只在 sql.js 上一定红
 * （PostgreSQL 接受 `insert into t (update)` 这种写法 —— `update` 在那一位置不是保留字，
 * 实测通过），所以光靠它无法在 PG 侧暴露「判定表与驱动分叉」。
 *
 * 对照物是**真驱动**（`@ts-grm/sql` 的 `PostgresDriver` / `SqliteDriver`），
 * 不是 `connection.strategy.keywordStrategy` 自己 —— 后者与自己做是同义反复，
 * 无论策略内容如何都会绿。这条区别是实测出来的：第一版写成自比较，
 * 故意把策略换成自备判定表之后测试仍然通过。
 */
function expectQuoteMatchesDriver(db: Db, driver: { quoteIdentifier(v: string): string }): void {
  const strategy = db.connection().strategy
  const probes = [
    'update', 'set', 'values', 'key', 'delete', 'order', 'select', 'desc', 'user', 'group',
    'only', 'analyze', 'code', 'status', 'sort', 'create_time', 'system_post',
  ]
  for (const probe of probes) {
    expect(strategy.keywordStrategy.quoteIdentifier(probe)).toBe(driver.quoteIdentifier(probe))
  }
}

async function expectReserved(db: Db, driver: { quoteIdentifier(v: string): string }): Promise<void> {
  expectQuoteMatchesDriver(db, driver)
  const row = {
    id: '1',
    update: 'u',
    set: 's',
    values: 'v',
    key: 'k',
    select: '9',
  }
  const inserted = await save(db, ReservedInput, row, { root: 'INSERT' })
  expect(inserted.affected.$total).toBe(1)

  // 直接查库：列名若没被正确引号包住，这条 SQL 自己就会语法错，
  // 而不是「查出来是 null」—— 那是「写进了别的列」的症状。
  const { rows } = await db.connection().query<Record<string, unknown>>(
    'select cast(id as text) as id, "update", "set", "values", "key", cast("select" as text) as sel'
    + ' from "order"',
  )
  expect(rows).toHaveLength(1)
  expect(String(rows[0]?.id)).toBe('1')
  expect(String(rows[0]?.update)).toBe('u')
  expect(String(rows[0]?.set)).toBe('s')
  expect(String(rows[0]?.values)).toBe('v')
  expect(String(rows[0]?.key)).toBe('k')
  expect(String(rows[0]?.sel)).toBe('9')

  // UPSERT 命中已有行：走 UPDATE 分支，仍然要正确引号。
  const upserted = await save(db, ReservedInput, { id: '1', update: 'u2', key: 'k2' })
  expect(upserted.affected.$total).toBe(1)
  const after = await db.connection().query<Record<string, unknown>>(
    'select "update", "set", "key" from "order"',
  )
  expect(String(after.rows[0]?.update)).toBe('u2')
  expect(String(after.rows[0]?.key)).toBe('k2')
  // 没提交的列保持原值。
  expect(String(after.rows[0]?.set)).toBe('s')
}
