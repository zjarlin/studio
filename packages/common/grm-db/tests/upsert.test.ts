import { afterEach, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
} from '../backend/index.ts'
import type { ModelDescriptor } from '../backend/model.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'

/**
 * 按描述符 upsert（`db.upserts()` / `db.upsertsIn()`）的**双方言**验收。
 *
 * ## 这条端口存在的理由
 *
 * `inserts()` 冲突就报错，而 `system_user_preference`（`user_id + application`）
 * 的设置中心保存语义是「有就覆盖」——上一版是 `repo.upsert(…, ['userId','application'])`，
 * 那个方法在 `grm-db` 上没有对应项：`writes()` 要模型，而复合主键表建不出模型
 * （`model()` 只收一个 `idKey`，见 `model.ts` 文件头）。
 *
 * ## 本文件守的八件事
 *
 * 1. **属性名进、列名出**：调用点写 `postId`，落库是 `post_id`。
 * 2. **冲突时覆盖、不插重复行**：同键第二次写只改值，行数不变。
 * 3. **冲突列自身不被改写**：`on conflict (a, b)` 里那两个列在 `do update` 的
 *    `set` 列表里必须缺席 —— 写它们等于「把这行换成另一行」。
 * 4. **全部列都是冲突列时走 `do nothing`**：纯边表「已存在则不动」，值不丢。
 * 5. **未出现的属性不进列集合**：让库侧默认值生效（不是隐式补 NULL）。
 * 6. **四条显式拒绝**：空冲突列、空列集合、冲突列不在值里、多行列集合不一致。
 * 7. **空数组回 0、不发语句**。
 * 8. **事务内版本落在同一条连接上**：回滚之后改动不在。
 * 9. **覆盖白名单（第三参）**：只覆盖名单里的列 —— `create_time` 留在原值、
 *    `update_time` 刷新（`system_menu` 目录同步的语义）；名单里出现冲突列、或出现
 *    `values()` 没给的列，都在发语句之前抛。
 *
 * ## 为什么两种方言都要跑
 *
 * `on conflict` 的 `excluded` 别名在 PG 与 sql.js 上的「能过」范围不同（实测见
 * `backend/upsert.ts` 的文件头）。这一段最容易写成「在 PG 上过了就以为通用」，
 * 而 sql.js 是单机 SQLite 交付与全部契约测试唯一会走的那条路。
 */

/**
 * `system_user_preference` 的描述符：复合主键 + **一个业务列**。
 *
 * 声明成 `user_id + application` 复刻真实表；`value` 是那个要被覆盖的列。
 * 直接写描述符而不是 `grmModelOf(SystemUserPreference)`：后者要
 * `@zjarlin/entity-model`（TypeORM 依赖），而 `grm-db` 刻意不依赖它。
 */
const PREFERENCE: ModelDescriptor = {
  name: 'UpsertPreferenceProbe',
  tableName: 'upsert_preference_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    application: { type: 'varchar', name: 'application', primary: true },
    value: { type: 'varchar', name: 'value', nullable: true },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
  },
}

/**
 * 一张**两列都是主键**的表：只有它是「全部列都是冲突列」，因而走 `do nothing`。
 *
 * 形状取 `system_user_post`（边表没有业务列）。
 */
const EDGE: ModelDescriptor = {
  name: 'UpsertEdgeProbe',
  tableName: 'upsert_edge_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
  },
}

/**
 * 一张**除冲突列外还有可空列**的边表，用来证明「没给的列交给库默认值」。
 *
 * `note` 的 `default 'd'`：写一行不给它，读回来必须是 `'d'` ——
 * 端口若「缺失的键补 null」，这条会变成 `null` 而断言会红。
 */
/**
 * 一张有**不可覆盖列**的表：复刻 `system_menu` 的 `create_time`（只在新行写、
 * 冲突时留在原值）与 `update_time`（每次覆盖都刷新）。
 *
 * 两者都出现在 `values()` 里（新行需要它们），所以区分只能靠第三参 `overwrite`。
 */
const AUDITED: ModelDescriptor = {
  name: 'UpsertAuditedProbe',
  tableName: 'upsert_audited_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    name: { type: 'varchar', name: 'name', nullable: true },
    createTime: { type: 'varchar', name: 'create_time', nullable: true },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
  },
}

const NOTED_EDGE: ModelDescriptor = {
  name: 'UpsertNotedEdgeProbe',
  tableName: 'upsert_noted_edge_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
    note: { type: 'varchar', name: 'note', nullable: true, default: 'd' },
  },
}

const DDL_PG = `
drop table if exists upsert_preference_probe;
create table upsert_preference_probe (
  user_id bigint not null,
  application varchar(128) not null,
  value varchar(1024),
  update_time varchar(32),
  primary key (user_id, application)
);
drop table if exists upsert_edge_probe;
create table upsert_edge_probe (
  user_id bigint not null,
  post_id bigint not null,
  primary key (user_id, post_id)
);
drop table if exists upsert_noted_edge_probe;
create table upsert_noted_edge_probe (
  user_id bigint not null,
  post_id bigint not null,
  note varchar(255) default 'd',
  primary key (user_id, post_id)
);
drop table if exists upsert_audited_probe;
create table upsert_audited_probe (
  id bigint not null,
  name varchar(255),
  create_time varchar(32),
  update_time varchar(32),
  primary key (id)
);
`

const DDL_SQLITE = `
create table upsert_preference_probe (
  user_id integer not null,
  application text not null,
  value text,
  update_time text,
  primary key (user_id, application)
);
create table upsert_edge_probe (
  user_id integer not null,
  post_id integer not null,
  primary key (user_id, post_id)
);
create table upsert_noted_edge_probe (
  user_id integer not null,
  post_id integer not null,
  note text default 'd',
  primary key (user_id, post_id)
);
create table upsert_audited_probe (
  id integer not null,
  name text,
  create_time text,
  update_time text,
  primary key (id)
);
`

/** 偏好表的全部行，按主键升序；`user:app=value` 便于一次断言形状与内容。 */
async function preferencesOf(db: Db): Promise<readonly string[]> {
  const result = await db.connection().query<{ user_id: unknown; application: unknown; value: unknown }>(
    'select user_id, application, value from upsert_preference_probe order by user_id, application',
    [],
  )
  return result.rows.map((row) => `${String(row.user_id)}:${String(row.application)}=${String(row.value)}`)
}

/** 一张表的总行数（用来证明「覆盖」不是「删了再插」）。 */
async function rowCountOf(db: Db, table: string): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>(`select count(*) as n from ${table}`, [])
  return Number(result.rows[0]?.n)
}

/** 边表的所有行，`user:post` 升序。 */
async function edgesOf(db: Db, table: string): Promise<readonly string[]> {
  const result = await db.connection().query<{ user_id: unknown; post_id: unknown }>(
    `select user_id, post_id from ${table} order by user_id, post_id`,
    [],
  )
  return result.rows.map((row) => `${String(row.user_id)}:${String(row.post_id)}`)
}

/** `upsert_audited_probe` 的空闲行形状：`name/create/update` 三段。 */
async function auditedOf(db: Db): Promise<readonly string[]> {
  const result = await db.connection().query<{
    name: unknown
    create_time: unknown
    update_time: unknown
  }>('select name, create_time, update_time from upsert_audited_probe order by id', [])
  return result.rows.map((row) => `${String(row.name)}|${String(row.create_time)}|${String(row.update_time)}`)
}

/** `note` 列的值（升序取第一行）：断言「没给的列用了库默认值」。 */
async function noteOf(db: Db): Promise<unknown> {
  const result = await db.connection().query<{ note: unknown }>(
    'select note from upsert_noted_edge_probe order by user_id, post_id',
    [],
  )
  return result.rows[0]?.note
}

async function expectUpsertPort(db: Db): Promise<void> {
  const preferences = (): ReturnType<typeof db.upserts> => db.upserts(PREFERENCE.name)

  // 1) 首插：属性名进、列名出（`userId` → `user_id`）。
  expect(await preferences().values(
    { userId: '1', application: 'water-treatment', value: '{"theme":"dark"}', updateTime: '2026-01-01 00:00:00' },
    ['userId', 'application'],
  )).toBe(1)
  expect(await preferencesOf(db)).toEqual(['1:water-treatment={"theme":"dark"}'])

  // 2) 同键再写：覆盖而不是插重复行（行数仍是一）。
  expect(await preferences().values(
    { userId: '1', application: 'water-treatment', value: '{"theme":"light"}', updateTime: '2026-01-02 00:00:00' },
    ['userId', 'application'],
  )).toBe(1)
  expect(await preferencesOf(db)).toEqual(['1:water-treatment={"theme":"light"}'])
  // 行数仍是一 —— 覆盖不是「删了再插」。
  expect(await rowCountOf(db, 'upsert_preference_probe')).toBe(1)

  // 3) 批量：一条语句里两行，其中一行命中冲突、一行是新的。
  expect(await preferences().values([
    { userId: '1', application: 'water-treatment', value: '{"theme":"auto"}', updateTime: '2026-01-03 00:00:00' },
    { userId: '2', application: 'water-treatment', value: '{"theme":"dark"}', updateTime: '2026-01-03 00:00:00' },
  ], ['userId', 'application'])).toBe(2)
  expect(await preferencesOf(db)).toEqual([
    '1:water-treatment={"theme":"auto"}',
    '2:water-treatment={"theme":"dark"}',
  ])

  // 4) 空数组回 0、不发语句。
  expect(await preferences().values([], ['userId', 'application'])).toBe(0)
  expect(await preferencesOf(db)).toHaveLength(2)

  // 5) 全部列都是冲突列（纯边表）：`do nothing`，已存在的行不动、不报错。
  await db.upserts(EDGE.name).values({ userId: '5', postId: '7' }, ['userId', 'postId'])
  expect(await edgesOf(db, 'upsert_edge_probe')).toEqual(['5:7'])
  expect(await db.upserts(EDGE.name).values({ userId: '5', postId: '7' }, ['userId', 'postId'])).toBe(0)
  expect(await edgesOf(db, 'upsert_edge_probe')).toEqual(['5:7'])

  // 6) 没给的列交给库默认值（`note` 的 default 'd'），不是写 NULL。
  await db.upserts(NOTED_EDGE.name).values({ userId: '1', postId: '2' }, ['userId', 'postId'])
  expect(await noteOf(db)).toBe('d')

  // 7) 显式拒绝：空冲突列。
  await expect(preferences().values({ userId: '1', application: 'x' }, []))
    .rejects.toThrow(/没有给出冲突列/)

  // 8) 显式拒绝：空列集合。
  await expect(preferences().values({}, ['userId'])).rejects.toThrow(/没有给出任何列/)

  // 9) 显式拒绝：冲突列不在值里（缺键会插出默认值，冲突判定不到它）。
  await expect(preferences().values({ userId: '3', value: 'v' }, ['userId', 'application']))
    .rejects.toThrow(/冲突列 application 没有出现在值里/)

  // 10) 显式拒绝：多行列集合不一致，且点名第几行。
  await expect(preferences().values([
    { userId: '8', application: 'a', value: 'v' },
    { userId: '9', application: 'a' },
  ], ['userId', 'application'])).rejects.toThrow(/第 2 行列集合与第 1 行不一致/)

  /**
   * 11) 拼错的属性：把冲突列也拼错，让校验走到 `columnOf` 那一层。
   *
   * 只拼错**非冲突列**（`{ userID, application }` 配 `['userId','application']`）时，
   * 先命中的是「冲突列 userId 没有出现在值里」—— 那条文案同样是正确的诊断
   * （拼错 `userID` 的结果就是 `userId` 缺席），只是比属性名更早一层。
   * 两条断言都留着：先后次序本身也是契约（缺键比拼错更该先说）。
   */
  await expect(preferences().values({ userID: '1', application: 'a' }, ['userId', 'application']))
    .rejects.toThrow(/冲突列 userId 没有出现在值里/)
  await expect(preferences().values({ userID: '1', application: 'a' }, ['userID', 'application']))
    .rejects.toThrow(/没有属性 "userID"/)

  /**
   * 12) 冲突列里拼错：同样先命中「缺键」，再命中「没有属性」。
   *
   * 这一条钉的是**校验次序**：属性名校验与缺键校验都在发语句之前，但缺键先跑
   * （`conflictOn.filter(...)` 在 `properties` 之后、`columnOf` 之前）。两道都留着，
   * 因为它们的诊断信息不同 —— 「缺键」告诉调用方「你少给了一个列」，
   * 「没有属性」告诉调用方「这个列名根本不存在」。混成一条就丢一半信息。
   */
  await expect(preferences().values({ userId: '1', application: 'a' }, ['userId', 'applicaton']))
    .rejects.toThrow(/冲突列 applicaton 没有出现在值里/)
  await expect(preferences().values({ userId: '1', application: 'a', applicaton: 'a' }, ['userId', 'applicaton']))
    .rejects.toThrow(/没有属性 "applicaton"/)

  /**
   * 12b) 覆盖白名单（第三参 `overwrite`）：只改名单里的列。
   *
   * 这一条钉的是 `system_menu` 目录同步的语义 —— `create_time` 是「这条菜单什么时候
   * 被创建」的审计事实，每次同步都刷新会让它变成「上次同步时间」；而 `update_time`
   * 必须刷新（JVM 的 `BaseUpdateTimeDraftInterceptor` 在每次 save 时写 now）。
   * 两者都出现在 `values()` 里（新行需要它们），所以只能靠白名单区分。
   */
  const audited = (): ReturnType<typeof db.upserts> => db.upserts(AUDITED.name)
  expect(await audited().values(
    { id: '1', name: 'HOME', createTime: '2020-01-01 00:00:00', updateTime: '2020-01-01 00:00:00' },
    ['id'],
    ['name', 'updateTime'],
  )).toBe(1)
  expect(await auditedOf(db)).toEqual(['HOME|2020-01-01 00:00:00|2020-01-01 00:00:00'])

  // 同一行再写：`name` / `update_time` 变，`create_time` 留在 2020-01-01。
  expect(await audited().values(
    { id: '1', name: 'HOME-2', createTime: '2026-11-24 10:00:00', updateTime: '2026-11-24 10:00:00' },
    ['id'],
    ['name', 'updateTime'],
  )).toBe(1)
  expect(await auditedOf(db)).toEqual(['HOME-2|2020-01-01 00:00:00|2026-11-24 10:00:00'])

  // 省略第三参就是「提交过的非冲突列全部覆盖」——`create_time` 被覆盖（对照组）。
  expect(await audited().values(
    { id: '1', name: 'HOME-3', createTime: '2027-01-01 00:00:00', updateTime: '2027-01-01 00:00:00' },
    ['id'],
  )).toBe(1)
  expect(await auditedOf(db)).toEqual(['HOME-3|2027-01-01 00:00:00|2027-01-01 00:00:00'])

  // 覆盖名单里的冲突列：显式拒绝（写它等于「把这行换成另一行」）。
  await expect(audited().values(
    { id: '1', name: 'X', createTime: 'c', updateTime: 'u' },
    ['id'],
    ['id', 'name'],
  )).rejects.toThrow(/覆盖名单里出现了冲突列 id/)

  // 覆盖名单里的列没有出现在值里：显式拒绝（do update set 引用 EXCLUDED 里不存在的列）。
  await expect(audited().values(
    { id: '2', createTime: 'c', updateTime: 'u' },
    ['id'],
    ['name'],
  )).rejects.toThrow(/覆盖名单里有 name，但它们在值里没有出现/)

  // 13) 事务内版本：同一条连接上读得到，提交后池上也看得到。
  const inside = await db.transaction(async (session) => {
    const written = await db.upsertsIn(session, PREFERENCE.name).values(
      { userId: '4', application: 'water-treatment', value: '{"theme":"dark"}', updateTime: '2026-01-04 00:00:00' },
      ['userId', 'application'],
    )
    const seen = await session.query<{ value: unknown }>(
      'select value from upsert_preference_probe where user_id = 4',
      [],
    )
    return { written, seen: seen.rows.map((row) => String(row.value)) }
  })
  expect(inside).toEqual({ written: 1, seen: ['{"theme":"dark"}'] })
  expect(await preferencesOf(db)).toHaveLength(3)

  // 14) 事务回滚：覆盖没生效。
  await expect(db.transaction(async (session) => {
    await db.upsertsIn(session, PREFERENCE.name).values(
      { userId: '1', application: 'water-treatment', value: '{"theme":"rolled-back"}', updateTime: '2026-01-05 00:00:00' },
      ['userId', 'application'],
    )
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect(await preferencesOf(db)).toContain('1:water-treatment={"theme":"auto"}')
}

describe('按描述符 upsert（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  afterEach(async () => {
    if (opened !== undefined) await opened.dispose()
  })

  test('首插 / 覆盖 / 批量 / do nothing / 默认值 / 覆盖白名单 / 六条拒绝 / 事务内', async () => {
    registerDescriptors([PREFERENCE, EDGE, NOTED_EDGE, AUDITED])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([PREFERENCE, EDGE, NOTED_EDGE]),
    })
    db = opened.db
    // `db.transaction()` 的 `openContext()` 对「零模型」是显式抛错
    // （`grm-db: 没有任何已注册模型`），所以注册一个不参与本用例的模型。
    // 理由与 `tests/insert.test.ts` 同一段。
    db.registerModels('upsert-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    // PG 的 `query()` 不接受一整个串里的多条语句（实测 `42601`），逐条发。
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
    await expectUpsertPort(db)
  })
})

describe('按描述符 upsert（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  afterEach(async () => {
    if (opened !== undefined) await opened.dispose()
  })

  test('首插 / 覆盖 / 批量 / do nothing / 默认值 / 覆盖白名单 / 六条拒绝 / 事务内', async () => {
    registerDescriptors([PREFERENCE, EDGE, NOTED_EDGE, AUDITED])
    const SQL = await initSqlJs()
    opened = await openSqlJs(
      SQL as never,
      undefined,
      namingOverridesOfDescriptors([PREFERENCE, EDGE, NOTED_EDGE]),
    )
    db = opened.db
    db.registerModels('upsert-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    // sql.js 的 `prepare()` 只执行串里的第一条语句，其余静默丢弃 —— 必须逐条。
    for (const statement of DDL_SQLITE.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
    await expectUpsertPort(db)
  })
})
