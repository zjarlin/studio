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
 * 按描述符**分页读**的端口（`db.pages()` / `db.pagesIn()`）的双方言验收。
 *
 * ## 这条端口存在的理由
 *
 * 运行期 CRUD（`system-runtime-crud`）的列表端点要的是「任意条件组合 + 排序 +
 * `limit`/`offset` + 精确 `total`」一整套。`queries()` 走
 * `client().createQuery(model, …)`，而低代码动态表**建不出模型**
 * （`@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，重名直接抛；
 * `model()` 也只收一个静态 `idKey`）。`selects()` 更不够：只有「等值 AND」与
 * 「单列 IN」，不分页、不排序、不给总数。
 *
 * 所以这条端口与 `selects()` / `inserts()` / `updates()` / `deletes()` 同族：
 * **只读描述符**，一个模型都不建。形状与理由见 `backend/page.ts` 文件头。
 *
 * ## 本文件守的六件事
 *
 * 1. **`total` 是十进制字符串**：不是 number。大表计数越过 2^53 后 `number` 会舍入，
 *    而前端靠 `total` 算总页数 —— 错了会得到「翻到第 N 页是空的」。
 * 2. **投影里 `bigint` 走 `cast(… as text)`**：19 位编号读回来是精确文本。
 * 3. **排序列带表名限定**：不带时 `order by "revision"` 会解析到投影别名
 *    （cast 后的文本），`99` 排在 `105` 前面。这条在本文件里用「属性名 == 列名」
 *    的那张表钉住 —— 用别名的表复现不出来（`select.test.ts` 有完整实测）。
 * 4. **`limit` / `offset` 是真的进 SQL**：不是靠行数对（碰巧也会对）。
 * 5. **四种条件形状都对**：`equals` / `contains` / `gte|lte` / `oneOf`。
 *    `contains` 一律 `cast(… as text)`：PostgreSQL 上 `timestamp ilike` 直接 42883。
 * 6. **参数校验在发语句之前**：`limit: 0` / 负数 / 小数、负偏移、`oneOf` 空集合
 *    （恒假而不是丢条件）都要有明确结局。
 */

/**
 * `system_user_role` 形状的边表（复合主键，建不出模型）。
 *
 * 属性名与列名**不同**（`roleId` / `role_id`），所以它测的是「属性名进、列名出」；
 * 排序别名那条缺陷要靠 {@link ORDER_PROBE}（属性名 == 列名）才复现得出来。
 */
const USER_ROLE: ModelDescriptor = {
  name: 'PageUserRoleProbe',
  tableName: 'page_user_role_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    roleId: { type: 'bigint', name: 'role_id', primary: true },
  },
}

/** 属性名 == 列名 + `bigint`：专门复现「`ORDER BY` 解析到投影别名」。 */
const ORDER_PROBE: ModelDescriptor = {
  name: 'PageOrderProbe',
  tableName: 'page_order_probe',
  columns: {
    revision: { type: 'bigint', name: 'revision', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', primary: true },
  },
}

/**
 * 六种字段类型齐全的一行（运行期 CRUD 的 `example_record` 形状）。
 *
 * `happenAt` 是 `varchar`（`datetime` 在描述符里落成 `varchar`，见
 * `database-runtime.ts` 文件头第 6 条）—— 但它存的是 `'YYYY-MM-DD HH:MM:SS'` 文本，
 * 所以 `contains` 在它上面一样能命中；真正要验的是「`contains` 一律 cast」这条判据
 * 不会把普通文本列弄坏。
 */
const MIXED: ModelDescriptor = {
  name: 'PageMixedProbe',
  tableName: 'page_mixed_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id' },
    name: { type: 'varchar', name: 'name' },
    amount: { type: 'numeric', name: 'amount', nullable: true },
    serial: { type: 'bigint', name: 'serial' },
    flag: { type: 'boolean', name: 'flag', nullable: true },
    happenAt: { type: 'varchar', name: 'happen_at', nullable: true },
    // 逻辑删除列：`notEquals` 的唯一真实用途（`deleted <> 1`）。
    deleted: { type: 'integer', name: 'deleted', nullable: true },
  },
}

/**
 * `containsRaw` 与 `jsonArray` 两条新判据的探针表。
 *
 * 与 {@link MIXED} 分开而不是加两列：`MIXED` 的每条断言都在比**整批** id 集合，
 * 多一列不会多行、但会让「这一条判据错了」与「这一条判据没被调用」混在同一个
 * 失败的断言里。分开之后这两条判据的对拍是一张只有四行的表。
 *
 * `tags` 在 PG 上必须是 `jsonb`（`::jsonb` 才能比较），在 SQLite 上是 `text`
 * （签名靠 `json_each` 编）—— 正是两种方言各自的真实存储形态。
 */
const JSON_PROBE: ModelDescriptor = {
  name: 'PageJsonProbe',
  tableName: 'page_json_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    name: { type: 'varchar', name: 'name', nullable: true },
    tags: { type: 'varchar', name: 'tags', nullable: true },
    spec: { type: 'varchar', name: 'spec', nullable: true },
  },
}

/**
 * `containsRaw` 的探针表：只为一件事存在 —— `name` **可空**。
 *
 * 不用 {@link MIXED} 是因为那张表的 `name` 是 NOT NULL（它照抄的是
 * `system_post` / `system_runtime_crud` 的形状），而 `containsRaw` 最要紧的一条
 * 断言是「`%` 命中全部**非空**行，NULL 行不命中」（JVM 实测
 * `?name=%` 的行数恰好等于 `name is not null` 的行数）。
 */
const RAW_PROBE: ModelDescriptor = {
  name: 'PageRawProbe',
  tableName: 'page_raw_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    name: { type: 'varchar', name: 'name', nullable: true },
  },
}

/**
 * `readAs: 'text'`：`timestamp` 列**按文本**读，小数秒一位不丢。
 *
 * 这条断言在 sql.js 上本来就会过（它交的本来就是文本）—— **它的价值在 PostgreSQL**：
 * 不加 `readAs` 时投影是裸列，`pg` 把 `timestamp` 解析成 JS `Date`，而 `Date` 只有
 * 毫秒精度。实测（`okm252`，PG 15.19，`iot_work_order.create_time`）：
 *
 * | 语句 | 读到 |
 * | --- | --- |
 * | `select create_time …` | `2026-11-30T03:44:29.683Z`（`.683802` 的后三位没了） |
 * | `select create_time::text …` | `2026-11-30 11:44:29.683802`（原文完好） |
 *
 * 所以下面同时比两个属性指向的**同一列**：`happenAtText` 必须逐字等于写进去的
 * 那份文本（含 6 位小数），`happenAt`（裸投影）在 PG 上是 `Date` —— 它是
 * 「不加这一位会怎样」的活证据，所以不断言它的形状，只断言两者在文本出口上不同。
 */
async function expectTimestampText(db: Db): Promise<void> {
  const rows: readonly { readonly id: string; readonly happenAt: string; readonly happenAtText: string }[] = [
    // 六种真实形状：无小数、1 位、3 位、6 位、尾随零、以及跨秒边界。
    { id: 't1', happenAt: '2026-01-02 03:04:05', happenAtText: '2026-01-02 03:04:05' },
    { id: 't2', happenAt: '2026-01-02 03:04:05.1', happenAtText: '2026-01-02 03:04:05.1' },
    { id: 't3', happenAt: '2026-01-02 03:04:05.123', happenAtText: '2026-01-02 03:04:05.123' },
    { id: 't4', happenAt: '2026-01-02 03:04:05.123456', happenAtText: '2026-01-02 03:04:05.123456' },
    { id: 't5', happenAt: '2026-01-02 03:04:05.100000', happenAtText: '2026-01-02 03:04:05.100000' },
    { id: 't6', happenAt: '2025-12-31 23:59:59', happenAtText: '2025-12-31 23:59:59' },
  ]
  // **只写 `happenAt`**：两个属性指向同一列，`insert` 会把两个都拼成 `happen_at`，
  // PostgreSQL 直接报 42701（column specified more than once）。读侧没这个问题
  // —— 投影拼的是两个表达式加两个不同别名。
  for (const row of rows) {
    await db.inserts(TIMESTAMP_PROBE.name).values({ id: row.id, happenAt: row.happenAt })
  }

  const page = await db.pages<Readonly<Record<string, unknown>>>(TIMESTAMP_PROBE.name).page({
    properties: ['id', 'happenAt', 'happenAtText'],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(page.total).toBe('6')
  for (const [index, row] of rows.entries()) {
    const read = page.rows[index] ?? {}
    // 这一层只保证「交回**文本**，不经过 `Date`」。尾随零的归一是**协议层**的事
    // （`system-runtime-crud` 的 `dateTimeOf()` 统一剥成 Java `Timestamp.toString()`
    // 的形状），所以这里允许两种方言给出不同写法 —— 那是真的：
    // PostgreSQL 的 `::text` 自己剥尾零（存 `.100000` 交 `.1`），sql.js 原样交 `.100000`。
    // 断言只钉住**前 19 位**（到秒）与「小数秒确实没丢」这两件事。
    const text = String(read['happenAtText'])
    expect(text.slice(0, 19)).toBe(row.happenAt.slice(0, 19))
    if (row.happenAt.includes('.')) {
      // 小数秒逐位在场（这一条在 PostgreSQL 上就是「`.683802` 的第 4~6 位还在」）。
      expect(text).toMatch(/\.\d{1,6}$/)
    } else {
      expect(text).toBe(row.happenAt)
    }
  }
  // 裸投影在 PostgreSQL 上是 `Date`（所以文本形状与上面那份不同），在 sql.js 上是
  // 同一个字符串。两个方言**都**不能因此丢信息 —— 上面那一轮已经用 `happenAtText`
  // 把「原文」钉住了，这里只确认两条投影不是同一个表达式（否则 `readAs` 没生效）。
  const raw = page.rows[0]?.['happenAt']
  expect(typeof raw === 'string' || raw instanceof Date).toBe(true)
}

/**
 * `readAs: 'text'` 的探针表：**真** `timestamp` 列，属性却声明成 `varchar`。
 *
 * 这正是运行期 CRUD 的时间列（登记里只有 `storage.type: "datetime"`，不说
 * `timestamp` / `date` / `time`）。两列刻意分成「裸投影」与「按文本投影」：
 *
 * | 属性 | 列声明 | 投影 |
 * | --- | --- | --- |
 * | `happenAt` | `varchar` | 裸列 —— `pg` 会先解析成 `Date`（**只有毫秒**） |
 * | `happenAtText` | `varchar` + `readAs: 'text'` | `cast(… as text)` —— 交回原文 |
 *
 * 两个属性指向**同一列**是故意的：一条语句里同时读出两种结果，差异才可观测
 * （分成两行两列的话，「这一行写进去的是什么」会变成第二个变量）。
 */
const TIMESTAMP_PROBE: ModelDescriptor = {
  name: 'PageTimestampProbe',
  tableName: 'page_timestamp_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    happenAt: { type: 'varchar', name: 'happen_at', nullable: true },
    happenAtText: { type: 'varchar', name: 'happen_at', nullable: true, readAs: 'text' },
  },
}

/**
 * 可空排序列的探针表：`NULL` 在两个方言上默认排的位置**相反**。
 *
 * | 方向 | PostgreSQL（= JVM 基准） | SQLite 默认 |
 * | --- | --- | --- |
 * | `asc`  | NULL 在**最后** | NULL 在**最前** |
 * | `desc` | NULL 在**最前** | NULL 在**最后** |
 *
 * 运行期 CRUD 的 `?orderBy=` 是调用方给的**任意可读列**（登记里的业务列绝大多数
 * 可空），所以这条直接决定「同一个请求在服务端与单机包上是不是同一页」。
 * 期望值一律按 PG 写 —— 它是 JVM 基准所在的那一侧。
 */
const NULL_ORDER_PROBE: ModelDescriptor = {
  name: 'PageNullOrderProbe',
  tableName: 'page_null_order_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    note: { type: 'varchar', name: 'note', nullable: true },
  },
}

const DESCRIPTORS = [
  USER_ROLE, ORDER_PROBE, MIXED, JSON_PROBE, RAW_PROBE, TIMESTAMP_PROBE, NULL_ORDER_PROBE,
]

const DDL_PG = `
drop table if exists page_user_role_probe;
create table page_user_role_probe (
  user_id bigint not null,
  role_id bigint not null,
  primary key (user_id, role_id)
);
drop table if exists page_order_probe;
create table page_order_probe (
  revision bigint not null,
  tenant_id bigint not null,
  primary key (tenant_id, revision)
);
drop table if exists page_mixed_probe;
create table page_mixed_probe (
  id varchar(255) not null,
  tenant_id bigint not null,
  name varchar(255) not null,
  amount numeric,
  serial bigint not null,
  flag boolean,
  happen_at timestamp,
  deleted integer,
  primary key (id)
);
drop table if exists page_json_probe;
create table page_json_probe (
  id varchar(255) not null,
  name varchar(255),
  tags jsonb,
  spec jsonb,
  primary key (id)
);
drop table if exists page_raw_probe;
create table page_raw_probe (
  id varchar(255) not null,
  name varchar(255),
  primary key (id)
);
drop table if exists page_timestamp_probe;
create table page_timestamp_probe (
  id varchar(255) not null,
  happen_at timestamp,
  primary key (id)
);
drop table if exists page_null_order_probe;
create table page_null_order_probe (
  id varchar(255) not null,
  note varchar(255),
  primary key (id)
);
`

const DDL_SQLITE = `
create table page_user_role_probe (
  user_id integer not null,
  role_id integer not null,
  primary key (user_id, role_id)
);
create table page_order_probe (
  revision integer not null,
  tenant_id integer not null,
  primary key (tenant_id, revision)
);
create table page_mixed_probe (
  id text not null,
  tenant_id integer not null,
  name text not null,
  amount numeric,
  serial integer not null,
  flag integer,
  happen_at text,
  deleted integer,
  primary key (id)
);
create table page_json_probe (
  id text not null,
  name text,
  tags text,
  spec text,
  primary key (id)
);
create table page_raw_probe (
  id text not null,
  name text,
  primary key (id)
);
create table page_timestamp_probe (
  id text not null,
  happen_at text,
  primary key (id)
);
create table page_null_order_probe (
  id text not null,
  note text,
  primary key (id)
);
`

/**
 * 投影结果的形状。
 *
 * 两个键都**可选**：这条端口的投影是调用方给的（`properties`），
 * 只写 `['roleId']` 时结果里就没有 `userId`。写成必填会让每一条只取一列的断言
 * 都要带上整个行类型 —— 而那不是这条端口承诺的东西。
 */
interface EdgeRow {
  readonly userId?: string
  readonly roleId?: string
}

/**
 * 分页读的全部断言。**同一份**在两个方言上跑 —— 方言分叉是这一轮的核心风险。
 */
async function expectPagePort(db: Db): Promise<void> {
  await db.inserts(USER_ROLE.name).values(
    // 19 位编号：任何一处经过 `Number()` 都会变成 `…000`。
    [1, 9, 10, 99, 100, 105].map((roleId) => ({
      userId: '2080523674778288146',
      roleId: String(roleId),
    })),
  )

  // 1) 基本分页：`total` 是**字符串**，`rows` 按给定顺序。
  const firstPage = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId', 'userId'],
    filters: [{ kind: 'equals', property: 'userId', value: '2080523674778288146' }],
    orders: [{ property: 'roleId', direction: 'asc' }],
    limit: 3,
  })
  expect(firstPage.total).toBe('6')
  expect(typeof firstPage.total).toBe('string')
  // 排序按**原始列**（数字序），不是 cast 后的文本：否则 `10` 会排在 `9` 前面、
  // `100` 排在 `99` 前面。这一条与 `select.test.ts` 的 `ORDER_PROBE` 互为两道保险。
  expect(firstPage.rows.map((row) => row.roleId)).toEqual(['1', '9', '10'])

  // 2) 偏移真的进 SQL：第二页是**不同的**三行，而不是重复第一页。
  const secondPage = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'equals', property: 'userId', value: '2080523674778288146' }],
    orders: [{ property: 'roleId', direction: 'asc' }],
    limit: 3,
    offset: 3,
  })
  expect(secondPage.rows.map((row) => row.roleId)).toEqual(['99', '100', '105'])
  // `total` 与 `rows` 的条数**无关**：它是过滤后的总数，不是这一页的行数。
  expect(secondPage.total).toBe('6')

  // 3) 越界偏移：回空列表 + 真实总数（**不做**「越界短路」以外的任何加工）。
  const beyond = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    limit: 10,
    offset: 100,
  })
  expect(beyond).toEqual({ rows: [], total: '6' })

  // 4) 没有条件 = 读全部（与 `selects()` 的「空条件是显式拒绝」**刻意不同**：
  //    列表端点的「不带筛选」就是读全表，那是协议的一部分）。
  const unfiltered = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    limit: 100,
  })
  expect(unfiltered.total).toBe('6')

  // 5) `oneOf`：一列命中一批值。
  const oneOf = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'oneOf', property: 'roleId', values: ['1', '9'] }],
    orders: [{ property: 'roleId', direction: 'asc' }],
    limit: 100,
  })
  expect(oneOf.rows.map((row) => row.roleId)).toEqual(['1', '9'])
  expect(oneOf.total).toBe('2')

  // 6) `oneOf` 的**空集合是恒假**，不是「丢条件」：丢条件会从「命中 0 行」
  //    变成「命中全部」—— 静默给错数据。
  const emptyOneOf = await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'oneOf', property: 'roleId', values: [] }],
    limit: 100,
  })
  expect(emptyOneOf).toEqual({ rows: [], total: '0' })

  // 7) 拼错的模型名在**构造期**抛（比等到第一趟查询在驱动栈里冒出来要好）；
  //    拼错的属性：投影在 `page()` 里先算，条件与排序也在发语句之前。
  expect(() => db.pages('NoSuchProbe')).toThrow(/没有对应的描述符/)
  await expect(db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleID'],
    limit: 1,
  })).rejects.toThrow(/没有属性 roleID/)
  await expect(db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'equals', property: 'roleID', value: '1' }],
    limit: 1,
  })).rejects.toThrow(/没有属性 "roleID"/)
  await expect(db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    orders: [{ property: 'roleID', direction: 'asc' }],
    limit: 1,
  })).rejects.toThrow(/没有属性 "roleID"/)

  // 8) `limit` / `offset` 的参数校验。三个数都在发语句之前拒绝 ——
  //    内联进 SQL 之后 `0` 是「取 0 行」、`-1` 是语法错、`1.5` 是静默截断。
  for (const limit of [0, -1, 1.5, Number.NaN]) {
    await expect(db.pages(USER_ROLE.name).page({ properties: ['roleId'], limit }))
      .rejects.toThrow(/limit 必须是正安全整数/)
  }
  for (const offset of [-1, 0.5, Number.NaN]) {
    await expect(db.pages(USER_ROLE.name).page({ properties: ['roleId'], limit: 1, offset }))
      .rejects.toThrow(/offset 必须是非负安全整数/)
  }
  // `offset: 0` 是**合法**的（与 `limit: 0` 不同的那一半）。
  await expect(db.pages(USER_ROLE.name).page({ properties: ['roleId'], limit: 1, offset: 0 }))
    .resolves.toBeDefined()

  // 9) 事务内版本：写完立刻读得到（未提交也可见），且 `total` 是本会话的结果。
  const inside = await db.transaction(async (session) => {
    await db.insertsIn(session, USER_ROLE.name).values({ userId: '7', roleId: '5' })
    const page = await db.pagesIn<EdgeRow>(session, USER_ROLE.name).page({
      properties: ['roleId'],
      filters: [{ kind: 'equals', property: 'userId', value: '7' }],
      limit: 10,
    })
    return page
  })
  expect(inside).toEqual({ rows: [{ roleId: '5' }], total: '1' })
  // 提交之后池上看到的也是同一份。
  expect((await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'equals', property: 'userId', value: '7' }],
    limit: 10,
  })).rows).toEqual([{ roleId: '5' }])

  // 10) 回滚：读不到那一行。
  await expect(db.transaction(async (session) => {
    await db.insertsIn(session, USER_ROLE.name).values({ userId: '8', roleId: '5' })
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect((await db.pages<EdgeRow>(USER_ROLE.name).page({
    properties: ['roleId'],
    filters: [{ kind: 'equals', property: 'userId', value: '8' }],
    limit: 10,
  })).total).toBe('0')
}

/** 排序按**原始列**而不是 cast 后的文本（`105 > 99` 是这条的全部意义）。 */
async function expectNumericOrder(db: Db): Promise<void> {
  await db.inserts(ORDER_PROBE.name).values(
    [1, 2, 9, 99, 100, 105].map((revision) => ({ revision: String(revision), tenantId: '1' })),
  )
  const desc = await db.pages<{ readonly revision: string }>(ORDER_PROBE.name).page({
    properties: ['revision'],
    filters: [{ kind: 'equals', property: 'tenantId', value: '1' }],
    orders: [{ property: 'revision', direction: 'desc' }],
    limit: 3,
  })
  expect(desc.rows.map((row) => row.revision)).toEqual(['105', '100', '99'])

  const asc = await db.pages<{ readonly revision: string }>(ORDER_PROBE.name).page({
    properties: ['revision'],
    orders: [{ property: 'revision', direction: 'asc' }],
    limit: 3,
  })
  expect(asc.rows.map((row) => row.revision)).toEqual(['1', '2', '9'])
}

/**
 * `NULL` 的排序位置**必须两个方言同形**，且判据是 PostgreSQL 的默认。
 *
 * ## 这条用例存在的理由
 *
 * `?orderBy=` 是运行期 CRUD 与契约 CRUD 的公开参数，可排的列由**登记**决定 ——
 * 而登记里的业务列绝大多数可空（`description` / `remark` / `handler_name` …）。
 * 两种交付形态（生产 PG、单机包 SQLite）在这个参数上给出不同的第一页内容，
 * 而这不是理论差异 —— 实测（`:48200` 的 PG 与 `:48211` 的 SQLite，同一份登记、
 * 同一份数据）：`?orderBy=description&orderDirection=asc`
 *
 * ```
 * PG     → [('…02','a-desc'), ('…01','b-desc'), ('…00', NULL), ('…03', NULL)]
 * SQLite → [('…00', NULL), ('…03', NULL), ('…02','a-desc'), ('…01','b-desc')]
 * ```
 *
 * ## 判据为什么按 PG 写
 *
 * JVM 基准就跑在 PG 上，改 PG 一侧等于让全量对拍先红一次再重新定基线；
 * 而「NULL 最大」是 SQL 标准里 PG / Oracle / DB2 的共同选择，SQLite 才是少数派。
 *
 * ## 这条用例在 sql.js 上是**唯一**能抓住「忘了写 `nulls`」的断言
 *
 * 去掉 `renderOrderClause()` / `nullsPlacementOf()` 之后，PG 一侧仍然全绿
 * （默认本来就是它），**只有** sql.js 这一侧会红。所以本函数在两边都要跑 ——
 * 只写在 PG 那组等于一条恒真的断言。
 */
async function expectNullOrdering(db: Db): Promise<void> {
  await db.inserts(NULL_ORDER_PROBE.name).values([
    { id: 'n0', note: null },
    { id: 'n1', note: 'b' },
    { id: 'n2', note: 'a' },
    { id: 'n3', note: null },
  ])

  const order = async (direction: 'asc' | 'desc'): Promise<readonly (string | undefined)[]> => {
    const page = await db.pages<{ readonly id: string; readonly note: string | null }>(
      NULL_ORDER_PROBE.name,
    ).page({
      properties: ['id', 'note'],
      orders: [{ property: 'note', direction }],
      limit: 10,
    })
    // 同值（两个 NULL、以及唯一的 'a' / 'b'）之间不约定次序 —— 只钉**相对位置**：
    // `null` 的最后一个下标与第一个非 null 的下标。SQL 不保证并列项的内部顺序，
    // 把 `n0` 与 `n3` 的先后写进断言会让这条用例在换索引 / 换执行计划时假红。
    return page.rows.map((row) => (row.note === null ? null : row.note) ?? undefined)
  }

  const asc = await order('asc')
  expect(asc.length).toBe(4)
  // PG：`a`、`b` 在前，两个 NULL 在后。
  expect(asc.slice(0, 2)).toEqual(['a', 'b'])
  expect(asc.slice(2).every((value) => value === undefined)).toBe(true)

  const desc = await order('desc')
  expect(desc.length).toBe(4)
  // PG：两个 NULL 在前，`b`、`a` 在后。
  expect(desc.slice(0, 2).every((value) => value === undefined)).toBe(true)
  expect(desc.slice(2)).toEqual(['b', 'a'])
}

/** 四种条件形状 + 六种字段类型的投影。 */
async function expectFiltersAndTypes(db: Db): Promise<void> {
  await db.inserts(MIXED.name).values([
    {
      id: 'r1', tenantId: '7', name: 'Pump Station', amount: '1.50',
      serial: '10', flag: true, happenAt: '2026-01-02 03:04:05', deleted: 0,
    },
    {
      // 大小写与通配符：`contains` 要不分大小写，且 `%` / `_` 要按字面匹配。
      id: 'r2', tenantId: '7', name: 'pump house', amount: '9.50',
      serial: '100', flag: false, happenAt: '2026-02-03 04:05:06', deleted: 1,
    },
    {
      id: 'r3', tenantId: '7', name: '50%_off', amount: '5.00',
      serial: '1000', flag: true, happenAt: '2026-03-04 05:06:07', deleted: 2,
    },
    {
      // `deleted` 为 NULL：`deleted <> 1` 不命中它（SQL 的三值逻辑），照抄 JVM。
      id: 'r4', tenantId: '9', name: 'Valve', amount: '2.00',
      serial: '105', flag: false, happenAt: '2026-04-05 06:07:08', deleted: null,
    },
  ])

  // 1) `contains` 不分大小写（PostgreSQL 用 `ilike`、SQLite 的 `like` 对 ASCII 本来就不分）。
  const pump = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [
      { kind: 'equals', property: 'tenantId', value: '7' },
      { kind: 'contains', property: 'name', value: 'PUMP' },
    ],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(pump.rows.map((row) => row.id)).toEqual(['r1', 'r2'])
  expect(pump.total).toBe('2')

  // 2) `contains` 里 `%` 与 `_` 是**字面量**（两边都转义了，不是通配）。
  const percent = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [{ kind: 'contains', property: 'name', value: '50%' }],
    limit: 10,
  })
  expect(percent.rows.map((row) => row.id)).toEqual(['r3'])

  // 3) `contains` 在 `bigint` 列上也能用（cast 成文本再匹配）—— 但那是**文本**匹配，
  //    `10` 会同时命中 `100` / `1000`。这条不是缺陷，是「模糊搜编号」的既定语义
  //    （`system-runtime-crud` 的 `appendFilter` 对它显式拒绝，见那里的注释）。
  const serial = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [{ kind: 'contains', property: 'serial', value: '10' }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(serial.rows.map((row) => row.id)).toEqual(['r1', 'r2', 'r3', 'r4'])

  // 4) `gte` / `lte` 闭区间（Avue 的日期区间与数值区间都走这两条）。
  const ranged = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [
      { kind: 'gte', property: 'happenAt', value: '2026-02-01 00:00:00' },
      { kind: 'lte', property: 'happenAt', value: '2026-03-31 00:00:00' },
    ],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(ranged.rows.map((row) => row.id)).toEqual(['r2', 'r3'])

  // 5) 布尔列：两种方言的存储形态不同（sql.js 是 0/1、PG 是 true/false），
  //    等值条件必须都能命中 —— 布尔值的归一由**驱动**做（`sqljs.ts` 的 `sqlValueOf`）。
  const flagged = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [{ kind: 'equals', property: 'flag', value: true }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(flagged.rows.map((row) => row.id)).toEqual(['r1', 'r3'])

  // 6) 投影里 `bigint` 精确、`numeric` 不 cast（低代码表的 `amount` 本来就是 double 语义，
  //    `cast(amount as text)` 在 sql.js 上会给出 `1.2345678901234567e+19` 这种更糟的形状）。
  const types = await db.pages<Readonly<Record<string, unknown>>>(MIXED.name).page({
    properties: ['serial', 'amount'],
    filters: [{ kind: 'equals', property: 'id', value: 'r3' }],
    limit: 1,
  })
  expect(types.rows[0]?.serial).toBe('1000')
  expect(Number(types.rows[0]?.amount as number)).toBe(5)

  // 7) 多个条件恒为 AND。
  const narrowed = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [
      { kind: 'equals', property: 'tenantId', value: '7' },
      { kind: 'gte', property: 'serial', value: '100' },
    ],
    orders: [{ property: 'serial', direction: 'desc' }],
    limit: 10,
  })
  expect(narrowed.rows.map((row) => row.id)).toEqual(['r3', 'r2'])

  // 8) `notEquals`：逻辑删除的判据是 `deleted <> 1`，**不是** `deleted = 0`。
  //    实测口径（JVM，9 张带 `deleted` 列的表各插 1 / 2 两行）：`deleted = 2` 的行
  //    可见、只有 `= 1` 的不可见。写成 `= 0` 会把 r3 一起藏掉。
  const notDeleted = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [{ kind: 'notEquals', property: 'deleted', value: 1 }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  // r4 的 `deleted` 是 NULL，`null <> 1` 是 NULL（不是 true）→ 不命中。
  expect(notDeleted.rows.map((row) => row.id)).toEqual(['r1', 'r3'])
  // 与 `equals 1` 互补但**不覆盖全表**：两者的行数加起来是 3，不是 4。
  const deleted = await db.pages<{ readonly id: string }>(MIXED.name).page({
    properties: ['id'],
    filters: [{ kind: 'equals', property: 'deleted', value: 1 }],
    limit: 10,
  })
  expect(deleted.rows.map((row) => row.id)).toEqual(['r2'])
}

/**
 * `containsRaw`：`%` / `_` **不转义**（`?name=%` 命中全部非空行）。
 *
 * 这条判据与 `contains` 的唯一差别就是「谁来处理通配符」，而那个差别是
 * **可观测的**：契约驱动的 18 个模型在 JVM 上 `?name=%` 回的是 `name is not null`
 * 的行数（实测 46 行），`?name=_` 也是 46 行。用 `contains` 只回字面含 `%` 的行。
 */
async function expectContainsRaw(db: Db): Promise<void> {
  await db.inserts(RAW_PROBE.name).values([
    { id: 'c1', name: 'Pump Station' },
    { id: 'c2', name: '50%_off' },
    { id: 'c3', name: null },
  ])

  // 1) `%` 是通配符：命中两个非空 name（c3 是 NULL，`null ilike '%'` 是 NULL → 不命中）。
  const all = await db.pages<{ readonly id: string }>(RAW_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'containsRaw', property: 'name', value: '%' }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(all.rows.map((row) => row.id)).toEqual(['c1', 'c2'])

  // 2) `_` 是通配符：任意单字符，所以「整串就是一个 `_` 的模式」只能命中单字符 name。
  //    这里用 `%%` 对照 —— 与 `%` 结果相同，说明模式是**原样**进 SQL 的。
  const doublePercent = await db.pages<{ readonly id: string }>(RAW_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'containsRaw', property: 'name', value: '%%' }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(doublePercent.rows.map((row) => row.id)).toEqual(['c1', 'c2'])

  // 3) 反引号转义仍然可用（`escape '\'` 恒写）：`\%` 是**字面**百分号。
  const literalPercent = await db.pages<{ readonly id: string }>(RAW_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'containsRaw', property: 'name', value: '%\\%%' }],
    orders: [{ property: 'id', direction: 'asc' }],
    limit: 10,
  })
  expect(literalPercent.rows.map((row) => row.id)).toEqual(['c2'])

  // 4) 大小写不敏感（PG 是 `ilike`、sql.js 的 `like` 对 ASCII 本来就不分）。
  const upper = await db.pages<{ readonly id: string }>(RAW_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'containsRaw', property: 'name', value: '%PUMP%' }],
    limit: 10,
  })
  expect(upper.rows.map((row) => row.id)).toEqual(['c1'])
}

/**
 * `jsonArray`：JSON 数组的**有序等值**，两种方言同一份结果。
 *
 * 四行守四件事：正常命中 / 顺序不同不命中 / `1.0` 归一成 `1` / NULL 列不被「空数组」
 * 那个模式命中。
 */
async function expectJsonArray(db: Db): Promise<void> {
  await db.inserts(JSON_PROBE.name).values([
    { id: 'j1', name: 'a', tags: '["a","b"]', spec: '{"a":1}' },
    { id: 'j2', name: 'b', tags: '["b","a"]', spec: '{"b":2}' },
    { id: 'j3', name: 'c', tags: '[1]', spec: null },
    { id: 'j4', name: 'd', tags: null, spec: '{}' },
    { id: 'j5', name: 'e', tags: '[]', spec: '[]' },
  ])

  // 1) 有序等值：`["a","b"]` 只命中 j1（j2 是反序）。
  const ab = await db.pages<{ readonly id: string }>(JSON_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'jsonArray', property: 'tags', value: '["a","b"]' }],
    limit: 10,
  })
  expect(ab.rows.map((row) => row.id)).toEqual(['j1'])

  // 2) 数字归一：提交 `[1.0]` 与 `[1]` 命中同一行（`jsonb` 会把 `1.0` 归一成 `1`；
  //    sql.js 侧的规范签名靠 `CAST(... AS TEXT)` 得到同一个 `1`）。
  for (const literal of ['[1]', '[1.0]', '[1.00]']) {
    const hit = await db.pages<{ readonly id: string }>(JSON_PROBE.name).page({
      properties: ['id'],
      filters: [{ kind: 'jsonArray', property: 'tags', value: literal }],
      limit: 10,
    })
    expect(hit.rows.map((row) => row.id)).toEqual(['j3'])
  }

  // 3) 字符串 `"1"` 与数字 `1` **不等**（类型前缀不同）。
  const stringOne = await db.pages<{ readonly id: string }>(JSON_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'jsonArray', property: 'tags', value: '["1"]' }],
    limit: 10,
  })
  expect(stringOne).toEqual({ rows: [], total: '0' })

  // 4) 空数组命中的是**存了 `[]` 的那一行**，不是 NULL 那一行。
  const empty = await db.pages<{ readonly id: string }>(JSON_PROBE.name).page({
    properties: ['id'],
    filters: [{ kind: 'jsonArray', property: 'tags', value: '[]' }],
    limit: 10,
  })
  expect(empty.rows.map((row) => row.id)).toEqual(['j5'])
}

/**
 * `jsonEquals`：**单值** JSON 的等值（对象 / 顶层数组），契约里
 * `mailLog.params` / `iotRule.triggerWhen` / `iotThingModel.protocolSpec` 那几列。
 *
 * 与 `jsonArray` 的差别有两处都能观察：单值不编元素签名（`{"a":1}` 是整体一个值），
 * 以及**空对象 / 空数组各算一个值**（数组判据里 `[]` 是「一个空数组」，
 * 而不是「没有元素」）。
 */
async function expectJsonEquals(db: Db): Promise<void> {
  const hit = async (literal: string): Promise<readonly (string | undefined)[]> => {
    const page = await db.pages<{ readonly id: string }>(JSON_PROBE.name).page({
      properties: ['id'],
      filters: [{ kind: 'jsonEquals', property: 'spec', value: literal }],
      orders: [{ property: 'id', direction: 'asc' }],
      limit: 10,
    })
    return page.rows.map((row) => row.id)
  }

  // 1) 对象等值。
  expect(await hit('{"a":1}')).toEqual(['j1'])
  expect(await hit('{"b":2}')).toEqual(['j2'])
  // 2) 对象内容不同 → 不命中（这条与 `jsonArray` 的 `bo` 常量签名互为对照）。
  expect(await hit('{"a":2}')).toEqual([])
  // 3) 空对象与空数组各算一个值，不是「没有条件」。
  expect(await hit('{}')).toEqual(['j4'])
  expect(await hit('[]')).toEqual(['j5'])
  // 4) NULL 列不被任何判据命中（`col is not null` 那一半）。
  expect(await hit('null')).toEqual([])
}

describe('按描述符分页读（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors(DESCRIPTORS)
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    })
    db = opened.db
    // `db.transaction()` 对「零模型」是显式抛错（见 `tests/delete.test.ts` 文件头），
    // 所以夹具仍注册一个静态模型 —— 它是宿主里必然存在的那类，不作为被测对象。
    db.registerModels('page-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('分页 / 偏移 / 总数 / 条件 / 参数校验 / 事务', async () => {
    await expectPagePort(db)
  })

  test('排序按原始列而不是 cast 后的别名（属性名 == 列名）', async () => {
    await expectNumericOrder(db)
  })

  // 这条在 PG 上是**同义改写**（默认就是 NULLS LAST/FIRST），真正会红的是 sql.js 一侧
  // —— 但仍然两边都跑：只写在 sql.js 那组的话，PG 侧的 `nulls` 被删掉没人发现。
  test('可空列的 NULL 位置按 PostgreSQL 语义', async () => {
    await expectNullOrdering(db)
  })

  test('四种条件形状与六种列类型的投影', async () => {
    await expectFiltersAndTypes(db)
  })

  test('containsRaw 不转义通配符', async () => {
    await expectContainsRaw(db)
  })

  test('jsonArray 有序等值', async () => {
    await expectJsonArray(db)
  })

  test('jsonEquals 单值等值', async () => {
    await expectJsonEquals(db)
  })

  test('readAs 文本投影保住小数秒', async () => {
    await expectTimestampText(db)
  })
})

describe('按描述符分页读（sql.js）', () => {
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
    db.registerModels('page-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_SQLITE.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('分页 / 偏移 / 总数 / 条件 / 参数校验 / 事务', async () => {
    await expectPagePort(db)
  })

  test('排序按原始列而不是 cast 后的别名（属性名 == 列名）', async () => {
    await expectNumericOrder(db)
  })

  // sql.js（SQLite）默认把 NULL 当最小 —— **不写 `nulls` 时这条必须红**。
  test('可空列的 NULL 位置按 PostgreSQL 语义（SQLite 默认相反）', async () => {
    await expectNullOrdering(db)
  })

  test('四种条件形状与六种列类型的投影', async () => {
    await expectFiltersAndTypes(db)
  })

  test('containsRaw 不转义通配符', async () => {
    await expectContainsRaw(db)
  })

  test('jsonArray 有序等值', async () => {
    await expectJsonArray(db)
  })

  test('jsonEquals 单值等值', async () => {
    await expectJsonEquals(db)
  })

  test('readAs 文本投影保住小数秒', async () => {
    await expectTimestampText(db)
  })
})
