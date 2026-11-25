import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  placeholderOf,
  registerDescriptors,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import type { ModelDescriptor } from '../backend/model.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'

/**
 * 按描述符插入的端口（`db.inserts()` / `db.insertsIn()`）的**双方言**验收。
 *
 * ## 这条端口存在的理由
 *
 * 与 `delete.ts` 同一条：复合主键表建不出 ts-grm 模型（`model()` 只收一个
 * `idKey`），而 `system_user_role` / `system_user_dept` / `system_user_post` /
 * `role_menu_mapping` 的插入是真实需求 —— 一次 `PUT /system/tenant/update` 里的
 * `contactUser.roles:[{id:2}]` 就要往边表写一行 speaker。`writes().insert()` 够不到
 * 它们，手写 `insert into system_user_role (user_id, role_id) values (?, ?)` 又会把
 * 表名 / 列名写进功能包。
 *
 * ## 本文件守的六件事
 *
 * 1. **属性名进、列名出**：调用点写 `roleId`，落库是 `role_id`。
 * 2. **未出现的属性不进列集合**：让库侧默认值生效（不是「静默补 NULL」）。
 * 3. **多行是一条语句**：`values([row, row])` 拼 `values (…), (…)`，占位符从连接的
 *    风格取（`$N` vs `?`）—— 写死风格在 sql.js 上是 `datatype mismatch`。
 * 4. **多行的列集合必须逐行一致**：少一个键不补 `NULL`，直接抛错并点名第几行。
 * 5. **空数组回 0、不发语句**：与 `DeletePort.whereIn()` 同一口径。
 * 6. **事务内版本落在同一条连接上**：回滚之后行不在。
 */

/**
 * `system_user_post` 的描述符：**复合主键**，`modelOfDescriptor()` 会拒绝建模型。
 *
 * 直接声明一份而不是 `grmModelOf(SystemUserPost)`：那需要 `@zjarlin/entity-model`
 * （TypeORM 依赖），而 `grm-db` 刻意不依赖它（见 `backend/model.ts` 文件头）。
 * 列集合与 `entity-model/backend/entities.ts` 的 `SystemUserPost` 逐字相同。
 */
const USER_POST: ModelDescriptor = {
  name: 'SystemUserPostInsertProbe',
  tableName: 'system_user_post_insert_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
  },
}

/**
 * 一张**带默认值**的表，用来证明「没给的列交给库」。
 *
 * `note` 有 `default 'd'`：插入时不给它，读回来是 `'d'` 而不是 `NULL` ——
 * 如果端口「缺失的键补 null」，这条会变成 `null` 而断言会红。
 */
const NOTED_EDGE: ModelDescriptor = {
  name: 'NotedEdgeProbe',
  tableName: 'noted_edge_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
    note: { type: 'varchar', name: 'note', nullable: true, default: 'd' },
  },
}

const DDL_PG = `
drop table if exists system_user_post_insert_probe;
create table system_user_post_insert_probe (
  user_id bigint not null,
  post_id bigint not null,
  primary key (user_id, post_id)
);
drop table if exists noted_edge_probe;
create table noted_edge_probe (
  user_id bigint not null,
  post_id bigint not null,
  note varchar(255) default 'd',
  primary key (user_id, post_id)
);
`

const DDL_SQLITE = `
create table system_user_post_insert_probe (
  user_id integer not null,
  post_id integer not null,
  primary key (user_id, post_id)
);
create table noted_edge_probe (
  user_id integer not null,
  post_id integer not null,
  note text default 'd',
  primary key (user_id, post_id)
);
`

/** 边表的所有行，`user:post` 升序。 */
async function edgesOf(db: Db, table: string): Promise<readonly string[]> {
  const result = await db.connection().query<{ user_id: unknown; post_id: unknown }>(
    `select user_id, post_id from ${table} order by user_id, post_id`,
    [],
  )
  return result.rows.map((row) => `${String(row.user_id)}:${String(row.post_id)}`)
}

/** 一张 `note` 列的值（升序取第一行）；用来断言「没给的列用了库默认值」。 */
async function noteOf(db: Db): Promise<unknown> {
  const result = await db.connection().query<{ note: unknown }>(
    'select note from noted_edge_probe order by user_id, post_id',
    [],
  )
  return result.rows[0]?.note
}

async function expectInsertPort(db: Db): Promise<void> {
  // 1) 属性名进、列名出：`postId` → `post_id`。
  expect(await db.inserts(USER_POST.name).values({ userId: '2', postId: '5' })).toBe(1)
  expect(await edgesOf(db, 'system_user_post_insert_probe')).toEqual(['2:5'])

  // 2) 多行是一条语句（两次 `values` 合并成一批）。
  expect(await db.inserts(USER_POST.name).values([
    { userId: '3', postId: '5' },
    { userId: '2', postId: '7' },
  ])).toBe(2)
  expect(await edgesOf(db, 'system_user_post_insert_probe')).toEqual(['2:5', '2:7', '3:5'])

  // 3) 空数组回 0、不发语句（回滚之后仍然只有三行，见第 6 条之前的状态）。
  expect(await db.inserts(USER_POST.name).values([])).toBe(0)
  expect(await edgesOf(db, 'system_user_post_insert_probe')).toEqual(['2:5', '2:7', '3:5'])

  // 4) 空列集合是显式拒绝。
  await expect(db.inserts(USER_POST.name).values({})).rejects.toThrow(/没有给出任何列/)

  // 5) 多行的列集合不一致：抛错并点名第几行（不是静默补 NULL）。
  await expect(db.inserts(USER_POST.name).values([
    { userId: '9', postId: '9' },
    { userId: '8' },
  ])).rejects.toThrow(/第 2 行列集合与第 1 行不一致/)

  // 6) 拼错的属性在发语句之前抛错，且点名属性名。
  await expect(db.inserts(USER_POST.name).values({ userID: '1', postId: '1' }))
    .rejects.toThrow(/没有属性 "userID"/)

  // 7) 没给的列交给库默认值（`note` 的 default 'd'），不是写 NULL。
  await db.inserts(NOTED_EDGE.name).values({ userId: '1', postId: '2' })
  expect(await noteOf(db)).toBe('d')

  // 8) 事务内版本：插的行在同一事务里读得到（同一条连接）。
  const inside = await db.transaction(async (session) => {
    const written = await db.insertsIn(session, USER_POST.name).values({ userId: '9', postId: '9' })
    const seen = await session.query<{ post_id: unknown }>(
      'select post_id from system_user_post_insert_probe where user_id = 9 order by post_id',
      [],
    )
    return { written, seen: seen.rows.map((row) => String(row.post_id)) }
  })
  expect(inside).toEqual({ written: 1, seen: ['9'] })
  // 事务已提交：池上看到的也是同一份。
  expect(await edgesOf(db, 'system_user_post_insert_probe')).toEqual(['2:5', '2:7', '3:5', '9:9'])

  // 9) 事务回滚：插的行不在。
  await expect(db.transaction(async (session) => {
    await db.insertsIn(session, USER_POST.name).values({ userId: '7', postId: '7' })
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect(await edgesOf(db, 'system_user_post_insert_probe')).toEqual(['2:5', '2:7', '3:5', '9:9'])
}

describe('按描述符插入（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST, NOTED_EDGE])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([USER_POST, NOTED_EDGE]),
    })
    db = opened.db
    // `db.transaction()` 的 `openContext()` 对「零模型」是显式抛错
    // （`grm-db: 没有任何已注册模型`），所以注册一个不参与本用例的模型。
    // 理由与 `tests/delete.test.ts` 文件头同一段。
    db.registerModels('insert-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    // PG 的 `query()` 不接受一整个串里的多条语句（实测 `42601` / `scanner_yyerror`），
    // 所以要逐条发 —— 与 `tests/write.test.ts` 的夹具同一个处置。
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('单行 / 批量 / 空数组 / 空列 / 列集合不一致 / 默认值 / 事务内', async () => {
    await expectInsertPort(db)
  })
})

describe('按描述符插入（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST, NOTED_EDGE])
    const SQL = await initSqlJs()
    opened = await openSqlJs(
      SQL as never,
      undefined,
      namingOverridesOfDescriptors([USER_POST, NOTED_EDGE]),
    )
    db = opened.db
    db.registerModels('insert-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    // sql.js 的 `prepare()` 只执行串里的第一条语句，其余静默丢弃 —— 必须逐条。
    for (const statement of DDL_SQLITE.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('单行 / 批量 / 空数组 / 空列 / 列集合不一致 / 默认值 / 事务内', async () => {
    await expectInsertPort(db)
  })
})
