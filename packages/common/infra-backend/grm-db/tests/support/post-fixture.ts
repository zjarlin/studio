import { placeholderOf, type DbConnection } from '../../backend/index.ts'

/**
 * `system_post` 的 DDL 与种子，**两种方言各一份**。
 *
 * 列集合逐字照抄迁移（PG 侧 `V1000.938570725__model_jimmer_generated.sql`，
 * SQLite 侧 `V20260926_110003__system_foundation_baseline.sql`），
 * 种子行逐字照抄 `V20260702_170500__system_post_initial_data.sql`。
 *
 * 为什么不「两边用同一份 DDL 字符串」：`timestamp` 与 `text` 的差别正是要验的东西
 * —— 写侧传 `yyyy-MM-dd HH:mm:ss` 文本，在 PG 上要被隐式转成 `timestamp`、
 * 在 sql.js 上原样存 `text`。用一份 DDL 就等于放弃这一条。
 */

export const POST_DDL_PG = `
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

export const POST_DDL_SQLITE = `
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

/**
 * 越过 2^53 的 19 位雪花编号。
 *
 * **必须写成字符串**：写成数字字面量时，JS 在**解析源码的阶段**就已经把它舍入成
 * `2080523674778288000`，用例断言会拿「一个已经错了的值」去比，于是这条最关键的
 * 精度验收会永远绿（或者永远红，而原因看着像驱动问题）。
 * 实测：`2080523674778288146` 这个数字字面量 `String()` 出来末三位是 `000`。
 */
export const BIG_ID = '2080523674778288146'

/**
 * 三行种子：`se` / `test`（小 id）与 `big`（19 位 id）。
 *
 * 三行而不是四行：用例要断言「总数 3」「pageSize=2 → 2+1」这两个边界，
 * 三行刚好同时覆盖「整页」「半页」，四行会让第二个断言不区分 `ceil` 与 `floor`。
 */
export async function seedPosts(conn: DbConnection): Promise<void> {
  const p = (index: number): string => placeholderOf(conn.placeholder, index)
  const insert = `insert into system_post_probe (id, create_time, update_time, updater, creator, code, name, sort, remark, status)
     values (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)}, ${p(10)})`
  await conn.query(insert, [2, '2021-01-05 17:03:48', '2023-11-15 09:18:20', 1, 1, 'se', '项目经理', 2, '', 0])
  await conn.query(insert, [7, '2025-09-02 08:45:57', '2025-09-02 08:45:57', 1, 1, 'test', '测试', 10, null, 0])
  await conn.query(insert, [BIG_ID, '2026-01-01 00:00:00', null, 1, 1, 'big', '最大编号', 1, 'x', 1])
}
