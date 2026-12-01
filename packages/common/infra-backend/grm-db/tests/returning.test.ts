import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type ModelDescriptor,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'

/**
 * `insert … returning` / `update … returning` 的**双方言**验收。
 *
 * ## 为什么需要 `returning`（而不是「先写、再按主键回读」）
 *
 * 运行期 CRUD 的 `create` / `update` 响应体回的就是**这次写的那一行**。两段式
 * （先写、再按主键查一次）中间那一刻别的会话可以改掉这一行 —— 于是响应里的行
 * 是「别人改完的样子」，两个并发写入者的响应互相串。一条语句写完就带回结果，
 * 这个问题不存在。
 *
 * 迁移前 TypeORM 的实现正是两段式，而且 sql.js 分支更麻烦：`InsertQueryBuilder.returning()`
 * 在 sql.js 上直接抛 `OUTPUT or RETURNING clause only supported by …`，
 * 于是那条路只能读 `last_insert_rowid()`。**不是 SQLite 不支持** —— 是 ORM 按驱动
 * 类型拦掉的（实测 sql.js 1.17 / SQLite 3.54.1：`insert … returning cast("id" as text) as "id"`
 * 正常回 `[{"id":"3"}]`）。现在一条语句覆盖两种方言，`insertRow` 的两条分支可以删掉。
 *
 * ## 本文件守的五件事
 *
 * 1. **主键由库生成时也拿得到**：`returning` 里出现主键即可 —— PG 回序列刚生成的值、
 *    sql.js 回刚插入的 rowid，两者都是「这一次」的值。
 * 2. **编号列在 `returning` 里同样 `cast(… as text)`**：投影与读端口共用
 *    `projectionOfDescriptor()`，所以「列表里精确、刚写完的详情里被舍入」不可能发生。
 *    19 位编号必须有断言。
 * 3. **`update … returning` 命中 0 行回空数组**（不是 `undefined`、不是抛错）：
 *    调用方据此回 404。
 * 4. **`update … returning` 空 SET / 空条件 / 空 IN 的早退与 `set()` 逐字一致**：
 *    两个方法共用一个 `statementOf()`，早退在上游一处处置。
 * 5. **拼错的属性在发语句之前抛**（投影先算）。
 */

/**
 * 主键**由库生成**的表（登记里 `storage.generate` 缺省、`create: false` 的那一类）。
 *
 * `serial` 是 19 位编号列：`returning` 的投影必须把它 cast 成文本，否则它在
 * **离开数据库时**就已经经过 JS `number`（sql.js 自己 parse、pg 侧 parseInt），
 * 任何后置转换都补不回来。
 */
const GENERATED: ModelDescriptor = {
  name: 'ReturningGeneratedProbe',
  tableName: 'returning_generated_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    label: { type: 'varchar', name: 'label', nullable: true },
    serial: { type: 'bigint', name: 'serial', nullable: true },
  },
}

/**
 * **每一列都有库侧默认值**的表：`returningDefaults()` 的唯一正经用法。
 *
 * `id` 由序列 / rowid 给、`label` 与 `serial` 都带 `default`，所以
 * `insert into t default values` 一定成功 —— 断言能落在「回的是这一行」上，
 * 而不是「约束恰好没拦住」。
 */
const DEFAULTS: ModelDescriptor = {
  name: 'ReturningDefaultsProbe',
  tableName: 'returning_defaults_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    label: { type: 'varchar', name: 'label' },
    serial: { type: 'bigint', name: 'serial' },
  },
}

/** **没有**默认值且 NOT NULL 的表：`default values` 在这里必须由库判错。 */
const REQUIRED: ModelDescriptor = {
  name: 'ReturningRequiredProbe',
  tableName: 'returning_required_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    label: { type: 'varchar', name: 'label' },
  },
}

/** 条件更新的载体：`flag` 是载荷列，`label` 用来验多列投影。 */
const MUTABLE: ModelDescriptor = {
  name: 'ReturningMutableProbe',
  tableName: 'returning_mutable_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
    flag: { type: 'integer', name: 'flag', nullable: true },
    label: { type: 'varchar', name: 'label', nullable: true },
  },
}

const DESCRIPTORS = [GENERATED, MUTABLE, DEFAULTS, REQUIRED]

const DDL_PG = `
drop table if exists returning_defaults_probe;
create table returning_defaults_probe (
  id bigserial primary key,
  label varchar(255) not null default '默认',
  serial bigint not null default 0
);
drop table if exists returning_required_probe;
create table returning_required_probe (
  id bigint primary key,
  label varchar(255) not null
);
drop table if exists returning_generated_probe;
create table returning_generated_probe (
  id bigserial primary key,
  label varchar(255),
  serial bigint
);
drop table if exists returning_mutable_probe;
create table returning_mutable_probe (
  user_id bigint not null,
  post_id bigint not null,
  flag integer,
  label varchar(255),
  primary key (user_id, post_id)
);
`

const DDL_SQLITE = `
create table returning_defaults_probe (
  id integer primary key autoincrement,
  label text not null default '默认',
  serial integer not null default 0
);
create table returning_required_probe (
  id integer not null primary key,
  label text not null
);
create table returning_generated_probe (
  id integer primary key autoincrement,
  label text,
  serial integer
);
create table returning_mutable_probe (
  user_id integer not null,
  post_id integer not null,
  flag integer,
  label text,
  primary key (user_id, post_id)
);
`

/** 19 位编号：任何一处经过 `Number()` 都会变成 `…000`，所以刻意用它。 */
const BIG_SERIAL = '2080523674778288146'

async function expectReturningPort(db: Db): Promise<void> {
  // ── insert … returning ──────────────────────────────────────────────
  //
  // 1) 主键由库生成 → `returning` 给出**这一次**的值（`'1'` / `'2'`，不是别的 rowid），
  //    且它是十进制**文本**（投影里主键是 `bigint`，走 cast）。
  const first = await db.inserts(GENERATED.name)
    .returning({ label: '一', serial: BIG_SERIAL }, ['id', 'label', 'serial'])
  expect(first).toEqual({ id: '1', label: '一', serial: BIG_SERIAL })

  const second = await db.inserts(GENERATED.name)
    .returning({ label: '二' }, ['id', 'label', 'serial'])
  // `serial` 没提交 → 库里是 NULL → 投影里就是 `null`（不是键缺失）。
  expect(second).toEqual({ id: '2', label: '二', serial: null })

  // 2) 显式提交主键时 `returning` 回的也是提交的那个值（`iot_simulator` 那类应用赋值）。
  const explicit = await db.inserts(GENERATED.name)
    .returning({ id: '77', label: '手写', serial: '1' }, ['id', 'label'])
  expect(explicit).toEqual({ id: '77', label: '手写' })

  // 3) 投影**只**给要的列：`properties` 之外的一列都不出现。
  const projected = await db.inserts(GENERATED.name)
    .returning({ id: '88', label: '少一列' }, ['label'])
  expect(projected).toEqual({ label: '少一列' })

  // 4) 空行 / 拼错的属性 / 拼错的投影：三条都在发语句之前拒绝。
  await expect(db.inserts(GENERATED.name).returning({}, ['id']))
    .rejects.toThrow(/没有给出任何列/)
  await expect(db.inserts(GENERATED.name).returning({ label: 'x', serial: '1', nope: 1 }, ['id']))
    .rejects.toThrow(/没有属性 "nope"/)
  await expect(db.inserts(GENERATED.name).returning({ label: 'x' }, ['nope']))
    .rejects.toThrow(/没有属性 nope/)

  // 5) 唯一冲突仍然报错（`returning` 不改写错误语义）。
  await expect(db.inserts(GENERATED.name).returning({ id: '77', label: '重复' }, ['id']))
    .rejects.toThrow()

  // ── insert … default values returning ───────────────────────────────
  //
  // 6) 一列都不给也能写：库侧把每个默认值填上，回的是**这一行**（不是「随便一行」）。
  const defaults = await db.inserts(DEFAULTS.name)
    .returningDefaults(['id', 'label', 'serial'])
  expect(defaults).toEqual({ id: '1', label: '默认', serial: '0' })
  const defaultsAgain = await db.inserts(DEFAULTS.name).returningDefaults(['id', 'label'])
  // 第二次的 `id` 必须往前走 —— 证明每一次都真的插了一行，不是回读了同一行。
  expect(defaultsAgain).toEqual({ id: '2', label: '默认' })

  // 7) 全默认值插入里，NOT NULL 且**无默认**的列由**库**判错，端口不替它提前拒绝。
  //    这条是「客户端提交空表单」的判据来源：JVM 在同一请求上给 409（SQLSTATE 23502），
  //    若端口在这里 `throw` 一个普通 Error，调用方只能翻成 500。
  const requiredFailure = await db.inserts(REQUIRED.name)
    .returningDefaults(['id', 'label'])
    .then(() => null, (error: unknown) => error)
  expect(requiredFailure).toBeInstanceOf(Error)
  // 断言的是**「库判的」**，不是「端口判的」：端口一旦自己 throw，这条文案里
  // 就不会有表名。具体是哪一列**不钉** —— 方言差在这里是真的：
  //   PostgreSQL：`returning_required_probe.id` 没有序列/默认 → 报 `id`（23502）；
  //   SQLite：`integer primary key` 是 rowid 的别名，不交值也自增 → 只剩 `label` 不满足。
  // 钉死一个列名会让这条用例只在一种方言上成立，而两种方言都是交付目标。
  const requiredMessage = String((requiredFailure as Error).message)
  expect(requiredMessage).toContain('returning_required_probe')
  expect(requiredMessage.toLowerCase()).toMatch(/not.null|23502/)

  // 8) 投影拼错仍然在发语句之前拒绝（`default values` 不改这条）。
  await expect(db.inserts(DEFAULTS.name).returningDefaults(['nope']))
    .rejects.toThrow(/没有属性 nope/)

  // ── update … returning ──────────────────────────────────────────────
  await db.inserts(MUTABLE.name).values([
    { userId: '2', postId: '5', flag: null, label: 'a' },
    { userId: '3', postId: '5', flag: null, label: 'b' },
    { userId: '2', postId: '7', flag: null, label: 'c' },
  ])

  // 6) 命中：回**这次写进去的那一行**（不是「这行现在的样子」）。
  const updated = await db.updates(MUTABLE.name)
    .where({ userId: '2' })
    .where({ postId: '5' })
    .returning({ flag: 1, label: '改过' }, ['userId', 'postId', 'flag', 'label'])
  expect(updated).toEqual([{ userId: '2', postId: '5', flag: 1, label: '改过' }])

  // 7) `whereIn` 命中多行：每一行都回，且都是更新后的值。
  const batch = await db.updates(MUTABLE.name)
    .whereIn('postId', ['5', '7'])
    .returning({ flag: 2 }, ['userId', 'postId', 'flag'])
  expect(batch).toHaveLength(3)
  expect(batch.every((row) => row.flag === 2)).toBe(true)

  // 8) 命中 0 行 → **空数组**（不是 undefined、不是抛错）：调用方据此回 404。
  expect(await db.updates(MUTABLE.name)
    .where({ userId: '99' })
    .returning({ flag: 9 }, ['userId'])).toEqual([])

  // 9) 空 IN 早退：同样回空数组（与 `set()` 的「回 0、不发语句」同一处处置）。
  expect(await db.updates(MUTABLE.name)
    .whereIn('postId', [])
    .returning({ flag: 9 }, ['userId'])).toEqual([])

  // 10) 三条显式拒绝与 `set()` 逐字一致（共用一个 `statementOf()`）。
  await expect(db.updates(MUTABLE.name).returning({ flag: 0 }, ['userId']))
    .rejects.toThrow(/没有给出任何条件/)
  await expect(db.updates(MUTABLE.name).where({ userId: '2' }).returning({}, ['userId']))
    .rejects.toThrow(/没有给出任何列/)
  await expect(db.updates(MUTABLE.name).where({ userId: '2' }).returning({ nope: 1 }, ['userId']))
    .rejects.toThrow(/没有属性 "nope"/)
  await expect(db.updates(MUTABLE.name).where({ userId: '2' }).returning({ flag: 3 }, ['nope']))
    .rejects.toThrow(/没有属性 nope/)

  // 11) 事务内版本：回的行就是同一会话里能看到的那一行（未提交也一致）。
  const inside = await db.transaction(async (session) => {
    const rows = await db.updatesIn(session, MUTABLE.name)
      .where({ userId: '3' })
      .returning({ label: '事务内' }, ['userId', 'label'])
    const seen = await session.query<{ label: unknown }>(
      'select label from returning_mutable_probe where user_id = 3 and post_id = 5',
      [],
    )
    return { rows, seen: seen.rows.map((row) => String(row.label)) }
  })
  expect(inside).toEqual({ rows: [{ userId: '3', label: '事务内' }], seen: ['事务内'] })
}

describe('写后读回（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors(DESCRIPTORS)
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    })
    db = opened.db
    // `db.transaction()` 对「零模型」显式抛错，见 `tests/delete.test.ts` 文件头。
    db.registerModels('returning-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('insert/update 的 returning 变体', async () => {
    await expectReturningPort(db)
  })
})

describe('写后读回（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors(DESCRIPTORS)
    const SQL = await initSqlJs()
    opened = await openSqlJs(
      SQL as never,
      undefined,
      namingOverridesOfDescriptors(DESCRIPTORS),
    )
    db = opened.db
    db.registerModels('returning-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_SQLITE.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('insert/update 的 returning 变体', async () => {
    await expectReturningPort(db)
  })
})
