import { createMemoryDatabase, type MemoryDatabase } from '../../../backend/sqlite-memory.ts'
import { Context } from '@deepseek-ai/cordis'
import { Db } from '../../../backend/index.ts'
import { postgresDriver } from '../../../backend/driver/postgres.ts'
import { model, prop, dto } from '@ts-grm/core'
import { textOf } from '../../../backend/index.ts'

/**
 * 双方言的同一套夹具。
 *
 * 表结构逐字照抄本仓**既有**的 `system_post`
 * （`create_time timestamp not null, update_time timestamp, id bigint not null (pk),
 * updater bigint, creator bigint, code varchar(255) not null, name varchar(255),
 * sort integer, remark varchar(255), status integer not null`）。
 *
 * 为什么不自造一张三列表：本轮要证明的是「`save` 能写本仓既有的表」，而既有表的
 * 特征是「多列 NOT NULL + 19 位编号主键 + 可空列」。自造表只能证明它写得了自己建的表。
 *
 * 主键用 `prop.i64().asString()`：19 位编号必须走字符串，见 `BIG_ID` 的注释。
 */
export const PostSave = model('PostSaveProbe', 'id', class {
  id = prop.i64().asString()
  createTime = prop.dt()
  updateTime = prop.dt().nullable()
  updater = prop.i64().asString().nullable()
  creator = prop.i64().asString().nullable()
  code = prop.str(255)
  name = prop.str(255).nullable()
  sort = prop.i32().nullable()
  remark = prop.str(255).nullable()
  status = prop.i32()
})

/** 只声明部分列的 Input：用来验「没声明的列一律不写」。 */
export const PostPartialInput = dto.input(PostSave, (c) => [c.id, c.code, c.name, c.sort, c.status])

/** 全列 Input。 */
export const PostFullInput = dto.input(PostSave, (c) => [
  c.id, c.createTime, c.updateTime, c.updater, c.creator, c.code, c.name, c.sort, c.remark, c.status,
])

/**
 * 回读视图。
 *
 * `id` 必须走 `textOf()`（= `cast(id as text)`）：裸 `select id` 在 sql.js 上一定舍入，
 * 两种方言的 `asString()` 表现也不同（PG 精确、sql.js 已损）。这条 cast 是
 * 两边唯一共同成立的精度路径，与 `@zjarlin/tgm-ext` 的 `tests/precision.test.ts` 同一结论。
 */
export const PostView = dto.view(PostSave, (c) => [
  c.$formula.sql(textOf('id')),
  c.code,
  c.name,
  c.sort,
  c.status,
])

/**
 * 19 位雪花编号。
 *
 * **必须写成字符串**：写成数字字面量时 JS 在**解析源码阶段**就把它舍入成
 * `2080523674778288000`，断言会拿「一个已经错了的值」去比，这条最关键的精度
 * 验收会永远绿。实测：`String(2080523674778288146)` 末三位是 `000`。
 */
export const BIG_ID = '2080523674778288146'

export const POST_DDL_PG = `
drop table if exists post_save_probe;
create table post_save_probe (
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

export const POST_DDL_SQLITE = `
drop table if exists post_save_probe;
create table post_save_probe (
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

export interface PostgresOptions {
  readonly database: string
}

/** 真 PostgreSQL（本机 `pg-tst-252`，`127.0.0.1:55432`，`tst/tst`）。 */
export async function openPostgres(options: PostgresOptions): Promise<{ db: Db; dispose: () => Promise<void> }> {
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      host: '127.0.0.1',
      port: 55432,
      database: options.database,
      user: 'tst',
      password: 'tst',
      max: 2,
      connectionTimeoutMillis: 5_000,
      statementTimeoutMillis: 10_000,
    },
  })
  const db = root.grmDb as Db
  // 与 `tgm-ext/tests/support/harness.ts` 同一条：postgres 是装配层显式注册的驱动。
  db.useDriver(postgresDriver)
  return { db, dispose: async () => { await fiber.dispose() } }
}

/** 内存 SQLite（better-sqlite3 实现，驱动与生产同款）。 */
export async function openSqlJs(): Promise<{ db: Db; raw: MemoryDatabase; dispose: () => Promise<void> }> {
  const raw = createMemoryDatabase()
  const root = new Context()
  // 内存库句柄是**连接参数**，不是进程级全局（同进程多个应用各用各的库）。
  const fiber = await root.plugin(Db, { driver: 'better-sqlite3', options: { sqlJsDatabase: raw.native } })
  const db = root.grmDb as Db
  return { db, raw, dispose: async () => { await fiber.dispose() } }
}

/**
 * 建表 + 装模型。两种方言各传自己的 DDL。
 *
 * DDL **逐条**执行：sql.js 方言的 `query()` 走 `prepare`，一次只编译一条语句，
 * 把 `drop table …; create table …` 一起交给它只会跑掉第一句，
 * 症状是后续插入报 `no such table`（看着像建表 DDL 写错了）。
 */
export async function prepare(db: Db, ddl: string): Promise<void> {
  db.registerModels('probe', [PostSave])
  await db.ready()
  const connection = db.connection()
  for (const statement of ddl.split(';')) {
    const trimmed = statement.trim()
    if (trimmed === '') continue
    await connection.query(trimmed)
  }
}
