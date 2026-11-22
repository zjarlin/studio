import type { DbConnection } from '@zjarlin/platform-db/backend'
import { toDialectPlaceholders } from '@zjarlin/platform-db/shared'
import { postgresDriver, sqljsDriver } from '@zjarlin/platform-db/drivers'

/**
 * 真 sql.js 夹具。
 *
 * **为什么不再用「记录 SQL 字符串」的假连接**：上一版的断言全是
 * `call.sql.startsWith('SELECT "id"')` / `toContain('WHERE "tenant_id" = ?')` ——
 * 它们证明的是「我拼出了我以为的那条 SQL」，而不是「这条 SQL 在库上做对了事」。
 * 换 ORM 之后连 SQL 形状都不再由本包决定（那是 TypeORM 的输出），那批断言会
 * **整体失效却看起来仍然在测东西**。
 *
 * 现在断言的是三样真东西：库里留下的行、响应的形状、抛出的错误种类。
 * 假连接能证明的一切，真 sql.js 都能证明；反过来不成立。
 *
 * ## DDL 口径
 *
 * `runtime_resource` 逐字对齐 `V20261112_170000__runtime_resource.sql`（SQLite 方言）。
 * 其余四张是**夹具专用表**：只承载「六种字段类型 × 租户 × 只读列」的组合，生产里没有
 * 这几张表，所以没有迁移可抄 —— 但列类型（`TEXT` / `INTEGER` / `NUMERIC` / `TIMESTAMP`）
 * 与真实表的写法一致，sql.js 的类型亲和性行为才与线上相同。
 *
 * 命名不叫 `orders`：`backend-ts` 的契约夹具已经用了那个名字，两处同名会让
 * 「读这份 DDL 猜生产表结构」的人多一次误判。
 */
const SCHEMA = `
CREATE TABLE runtime_resource (
  code TEXT PRIMARY KEY,
  definition TEXT NOT NULL
);

CREATE TABLE example_record (
  id TEXT NOT NULL,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  serial BIGINT NOT NULL,
  readonly_value TEXT,
  nested_owner TEXT,
  flag INTEGER,
  happen_at TIMESTAMP,
  PRIMARY KEY (id)
);

CREATE TABLE decimal_record (
  id INTEGER NOT NULL,
  amount NUMERIC,
  PRIMARY KEY (id)
);

CREATE TABLE datetime_record (
  id INTEGER NOT NULL,
  happen_at TIMESTAMP,
  start_date DATE,
  start_time TIME,
  PRIMARY KEY (id)
);

CREATE TABLE serial_record (
  id INTEGER NOT NULL,
  label TEXT,
  PRIMARY KEY (id)
);

CREATE TABLE generated_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT
);

-- 对齐生产 system_mail_account 的形状：BIGINT 主键没有 DEFAULT 也没有
-- AUTOINCREMENT（Kotlin 侧靠应用层雪花号发号），外加一个「能写不能读」的口令列。
-- 这两条正是运行期 CRUD 之前表达不了的两件事。
-- 注意：本段在模板字符串里，不要写反引号。
CREATE TABLE snowflake_record (
  id INTEGER NOT NULL,
  host TEXT NOT NULL,
  password TEXT,
  create_time TIMESTAMP NOT NULL,
  PRIMARY KEY (id)
);
`

/**
 * 夹具专用的写入口：`?` 占位符按方言翻成 `$n`。
 *
 * `DbConnection.query()` 是驱动原语，**不做**这层翻译（PostgreSQL 只认 `$n`）。
 * 生产代码不该用它拼 SQL —— 业务读写走实体层；夹具要往两种方言的同一批表里灌同样的
 * 数据，所以翻译集中在这里，而不是每个辅助函数各写一份双方言 SQL。
 */
function execute(
  db: DbConnection,
  text: string,
  params: readonly unknown[] = [],
): Promise<unknown> {
  return db.query(toDialectPlaceholders(db.dialect, text), params)
}

/** 纯内存 sql.js 连接；不挂 `location`，不会落盘。 */
export async function openRuntimeSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里的第一条语句，其余静默丢弃。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  return db
}

/**
 * 登记表**自身**作为一种资源（生产迁移 `runtime_resource` 那条登记的同形副本）。
 *
 * 夹具需要它才能验证两件事：`runtime_resource` 的写入会先校验 definition
 * （{@link parseResource} 与编码一致性），以及删除登记行会摘掉对应的动态实体。
 * 生产登记的 `delete` 是空串（元数据管理页不提供删除，见 `bundle.ts` 里那条 `INSERT`）。
 * 空权限在 {@link allowed} 里是「该操作不提供」，连 `*:*` 都不放行 —— 所以夹具这里必须给一个
 * **真实权限值**，否则「删除登记行 → 摘掉动态实体」那条分支根本走不到。
 */
export const REGISTRY_RESOURCE = {
  code: 'runtime_resource',
  table: 'runtime_resource',
  id: 'code',
  permissions: {
    read: 'runtime_resource:read',
    create: 'runtime_resource:create',
    update: 'runtime_resource:update',
    // 与生产登记的差别只有这一处，理由见上方注释。
    delete: 'runtime_resource:delete',
  },
  option: {
    title: '元数据管理',
    rowKey: 'code',
    column: [
      {
        prop: 'code',
        type: 'input',
        storage: { column: 'code', type: 'string', nullable: false, create: true, update: false },
      },
      {
        prop: 'definition',
        type: 'textarea',
        storage: { column: 'definition', type: 'string', nullable: false, create: true, update: true },
      },
    ],
  },
} as const

/**
 * 主键**由数据库生成**的资源（登记里 `id` 的 `create` 为 false，客户端交不了它）。
 *
 * 存在的唯一理由是覆盖 `insertRow()` 里那条方言分支：PostgreSQL 用 `.returning()`
 * 取回序列值、sql.js 用 `last_insert_rowid()`（`InsertQueryBuilder.returning()`
 * 在 sql.js 上被 ORM 拒绝，见 `database-runtime.ts` 文件头第 1 条）。别的资源都显式
 * 提交主键，两条分支一条都走不到。
 */
export const GENERATED_RESOURCE = {
  code: 'GeneratedRecord',
  table: 'generated_record',
  id: 'id',
  permissions: {
    read: 'GET:/generated',
    create: 'POST:/generated',
    update: '',
    delete: '',
  },
  option: {
    title: '自增主键记录',
    column: [
      { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false } },
      { prop: 'label', type: 'input', storage: { column: 'label', type: 'string', nullable: true } },
    ],
  },
} as const

/**
 * 「long 主键 + 无默认值 + 隐藏列」的资源，对齐 `system_mail_account`。
 *
 * 三件事必须同时成立才能复现生产形状：主键是 `long`（不是 string，所以走不到 UUID
 * 那条补号分支）、登记为 `create: false`（客户端提交不了）、库里没有 DEFAULT/自增
 * （所以不补就是撞 NOT NULL）。`password` 则是「能写不能读」那一轴。
 */
export const SNOWFLAKE_RESOURCE = {
  code: 'SnowflakeRecord',
  table: 'snowflake_record',
  id: 'id',
  permissions: {
    read: 'GET:/snowflake',
    create: 'POST:/snowflake',
    update: 'PUT:/snowflake',
    delete: 'DELETE:/snowflake',
  },
  option: {
    title: '发号主键记录',
    column: [
      { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
      { prop: 'host', type: 'input', storage: { column: 'host', type: 'string', nullable: false } },
      // 能写（新建账号要提交口令）但永不回显。
      { prop: 'password', type: 'password', storage: { column: 'password', type: 'string', nullable: true, read: false } },
      { prop: 'createTime', type: 'datetime', storage: { column: 'create_time', type: 'datetime', nullable: false } },
    ],
  },
} as const

/** 带租户列、六种字段类型齐全的示例资源。 */
export const EXAMPLE_RESOURCE = {
  code: 'ExampleRecord',
  table: 'example_record',
  id: 'id',
  tenantColumn: 'tenant_id',
  permissions: {
    read: 'GET:/example-record',
    create: 'POST:/example-record',
    update: 'PUT:/example-record',
    delete: 'DELETE:/example-record',
  },
  option: {
    title: '示例记录',
    column: [
      {
        prop: 'id',
        type: 'string',
        storage: { type: 'string', nullable: false, create: false, update: false },
      },
      { prop: 'name', type: 'input', storage: { type: 'string', nullable: false } },
      { prop: 'amount', type: 'number', storage: { type: 'decimal', nullable: false } },
      { prop: 'serial', type: 'number', storage: { type: 'long', nullable: false } },
      { prop: 'flag', type: 'switch', storage: { type: 'boolean', nullable: true } },
      {
        prop: 'happenAt',
        type: 'datetime',
        storage: { column: 'happen_at', type: 'datetime', nullable: true },
      },
      {
        prop: 'readonlyValue',
        type: 'input',
        storage: { column: 'readonly_value', type: 'string', nullable: true, create: false, update: false },
      },
      {
        // 嵌套对象列：Avue 用 `children` 描述子字段，落库只是一个 JSON 列。
        // 这里同时承担两件事：children 里的 storage 用来验证 metadata 的**递归**剥离，
        // 列本身的 json 类型用来验证查询筛选里的非法 JSON 被翻成 400。
        prop: 'nestedOwner',
        type: 'dynamic',
        storage: { column: 'nested_owner', type: 'json', nullable: true },
        children: [
          { prop: 'nestedCode', type: 'string', storage: { type: 'string', nullable: true } },
        ],
      },
    ],
  },
} as const

/** 无租户列的资源：验证「非租户资源不要求租户上下文」。 */
export const UNBOUND_RESOURCE = {
  code: 'UnboundRecord',
  table: 'serial_record',
  id: 'id',
  permissions: {
    read: 'GET:/unbound',
    create: 'POST:/unbound',
    update: 'PUT:/unbound',
    delete: 'DELETE:/unbound',
  },
  option: {
    title: '无租户记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
    ],
  },
} as const

/** 只读资源（没有写权限）：验证写接口在权限层就被拒，不会走到库。 */
export const READONLY_RESOURCE = {
  code: 'ReadonlyRecord',
  table: 'serial_record',
  id: 'id',
  permissions: { read: 'GET:/readonly', create: '', update: '', delete: '' },
  option: {
    title: '只读记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: false, update: false } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
    ],
  },
} as const

/** 十进制精度资源：验证 `numeric` 不在 sql.js 上被 CAST 成科学计数法。 */
export const DECIMAL_RESOURCE = {
  code: 'DecimalRecord',
  table: 'decimal_record',
  id: 'id',
  permissions: { read: 'GET:/decimal', create: 'POST:/decimal', update: '', delete: '' },
  option: {
    title: '小数记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'amount', type: 'number', storage: { type: 'decimal', nullable: true } },
    ],
  },
} as const

/** 三种时间列（`datetime` / `date` / `time`）：验证读回文本的形状。 */
export const DATETIME_RESOURCE = {
  code: 'DatetimeRecord',
  table: 'datetime_record',
  id: 'id',
  permissions: { read: 'GET:/datetime', create: 'POST:/datetime', update: '', delete: '' },
  option: {
    title: '时间记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'happenAt', type: 'datetime', storage: { column: 'happen_at', type: 'datetime', nullable: true } },
      { prop: 'startDate', type: 'date', storage: { column: 'start_date', type: 'datetime', nullable: true } },
      { prop: 'startTime', type: 'time', storage: { column: 'start_time', type: 'datetime', nullable: true } },
    ],
  },
} as const

/** 登记表的一行；`definition` 是整段 Avue option（JSON 文本）。 */
export async function registerResource(
  db: DbConnection,
  definition: { readonly code: string },
): Promise<void> {
  await execute(
    db,
    'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
    [definition.code, JSON.stringify(definition)],
  )
}

/**
 * `example_record` 的一行（断言「库里到底留下了什么」用，不经过被测代码）。
 *
 * `serial` 必须 `CAST(... AS TEXT)`：sql.js 的驱动把 INTEGER 列交回 JS number，
 * 超过 2^53 的编号在这一步就被四舍五入了（实测 `9223372036854775807` 读成
 * `9223372036854776000`）。不 CAST 的话，这条断言测的是驱动精度而不是写入精度 ——
 * 它会在写入正确时也失败。`amount` 故意不 CAST：`numeric` 列本来就是 double 语义。
 */
export async function exampleRow(
  db: DbConnection,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    toDialectPlaceholders(
      db.dialect,
      `SELECT id, tenant_id, name, amount, CAST(serial AS TEXT) AS serial,
              readonly_value, nested_owner, flag, happen_at
       FROM example_record WHERE id = ?`,
    ),
    [id],
  )
  return result.rows[0] ?? null
}

/** 某张表的行数。 */
export async function rowCount(db: DbConnection, table: string): Promise<number> {
  const result = await db.query<{ total: unknown }>(`SELECT COUNT(*) AS total FROM ${table}`)
  return Number(result.rows[0]?.total ?? 0)
}

/**
 * 同一份夹具的 **PostgreSQL** 版本（`TS_PG_URL` 门控）。
 *
 * 表名带上 `rt_` 前缀：测试库可能同时被别的包的对拍用着，两边各有一张
 * `example_record` 会互相 `DROP`。列类型按生产方言写（`BIGINT` / `NUMERIC` /
 * `BOOLEAN` / `TIMESTAMP`），不是把 SQLite 那份文本 DDL 原样搬过来 ——
 * 那会让「sql.js 上是 TEXT 所以怎么都比得中」的偏差漏过对拍。
 *
 * 每次调用都先 `DROP` 再建：对拍要能重复跑，且上一轮残留的行会让计数类断言变成
 * 「上一轮的行数 + 本轮的行数」。
 */
export async function openRuntimePostgres(url: string): Promise<DbConnection> {
  const db = await postgresDriver.connect({
    url,
    host: '127.0.0.1',
    port: 5432,
    database: 'postgres',
    user: 'postgres',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  const statements = [
    'DROP TABLE IF EXISTS example_record',
    'DROP TABLE IF EXISTS decimal_record',
    'DROP TABLE IF EXISTS datetime_record',
    'DROP TABLE IF EXISTS serial_record',
    'DROP TABLE IF EXISTS runtime_resource',
    `CREATE TABLE runtime_resource (
      code VARCHAR(255) PRIMARY KEY,
      definition TEXT NOT NULL
    )`,
    `CREATE TABLE example_record (
      id VARCHAR(255) NOT NULL,
      tenant_id BIGINT NOT NULL,
      name VARCHAR(255) NOT NULL,
      amount NUMERIC NOT NULL,
      serial BIGINT NOT NULL,
      readonly_value VARCHAR(255),
      nested_owner TEXT,
      flag BOOLEAN,
      happen_at TIMESTAMP,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE decimal_record (
      id BIGINT NOT NULL,
      amount NUMERIC,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE datetime_record (
      id BIGINT NOT NULL,
      happen_at TIMESTAMP,
      start_date DATE,
      start_time TIME,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE serial_record (
      id BIGINT NOT NULL,
      label VARCHAR(255),
      PRIMARY KEY (id)
    )`,
    // 主键由库生成的那张表：PostgreSQL 走序列、sql.js 走 rowid。取回生成值的两条
    // 分支（`RETURNING` 与 `last_insert_rowid()`）只有这张表能走到。
    `DROP TABLE IF EXISTS generated_record`,
    `CREATE TABLE generated_record (
      id BIGSERIAL PRIMARY KEY,
      label VARCHAR(255)
    )`,
    // 与 SQLite 侧同名同形，但主键**没有**序列：PostgreSQL 里 `BIGINT PRIMARY KEY`
    // 不会自增，不交值就撞 NOT NULL —— 这正是 `system_mail_account` 的行为，
    // 与 SQLite 的 rowid 别名语义形成对照（那是一处真实方言差异，不是夹具缺陷）。
    `DROP TABLE IF EXISTS snowflake_record`,
    `CREATE TABLE snowflake_record (
      id BIGINT NOT NULL,
      host VARCHAR(255) NOT NULL,
      password VARCHAR(255),
      create_time TIMESTAMP NOT NULL,
      PRIMARY KEY (id)
    )`,
  ]
  for (const statement of statements) {
    await db.query(statement)
  }
  return db
}
