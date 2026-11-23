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
 * 按描述符条件更新的端口（`db.updates()` / `db.updatesIn()`）的**双方言**验收。
 *
 * ## 这条端口存在的理由
 *
 * `writes().update(model, id, values)` 的条件恒为主键。而真实写里有两条不是：
 *
 * 1. **管理员口令门禁的乐观锁**：`where username = 'admin' and password in (公开摘要…)`。
 *    命中 0 行是「写之前已经被别人改过」，调用方要据此回滚并复查 —— 换成按 id 写
 *    会静默覆盖另一个实例刚设好的密码。
 * 2. **部门树重排**：一层兄弟逐条 `update system_dept set sort = ? where id = ?`。
 *
 * 复合主键表建不出模型（`model()` 只收一个 `idKey`），所以这条端口与
 * `delete.ts` / `insert.ts` / `select.ts` 一样**只读描述符**，129 张表全覆盖。
 *
 * ## 本文件守的七件事
 *
 * 1. **属性名进、列名出**：调用点写 `postId`，落库是 `post_id`。
 * 2. **条件之间取 AND**：`where({a}).where({b})` 两列同时命中的行才被改。
 * 3. **空条件显式拒绝**：没有 WHERE 的 update 会改整张表。
 * 4. **空 SET 显式拒绝**：`update t set  where …` 是语法错（不是「什么都不做」）。
 * 5. **空 IN 是「什么都不更新」**：回 0、不发语句（与 `DeletePort.whereIn()` 同一口径）。
 * 6. **拼错的属性在发语句之前抛错**，且点名属性名。
 * 7. **事务内版本落在同一条连接上**：写完之后同一会话立刻读得到新值 ——
 *    这一条同时证明占位符风格取的是连接的（`$N` vs `?`），不是写死的。
 *
 * ## 为什么夹具还注册了一个**用不到**的模型
 *
 * `db.transaction()` 走 `openContext()`，那里对「零模型」是显式抛错
 * （`grm-db: 没有任何已注册模型，无法构造客户端`），因为会话上的 `session.sql`
 * 需要一个实体管理器。这与 `delete.test.ts` 的处置逐字相同。
 */

/**
 * `system_user_post` 的描述符：**复合主键**，`modelOfDescriptor()` 会拒绝建模型。
 *
 * 直接声明一份而不是 `grmModelOf(SystemUserPost)`：那需要 `@zjarlin/entity-model`
 * （TypeORM 依赖），而 `grm-db` 刻意不依赖它（见 `backend/model.ts` 文件头）。
 * 列集合与 `entity-model/backend/entities.ts` 的 `SystemUserPost` 逐字相同。
 */
const USER_POST: ModelDescriptor = {
  name: 'SystemUserPostProbe',
  tableName: 'system_user_post_update_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
  },
}

/**
 * 更新的载荷列。
 *
 * 边表本身没有业务列，所以这张探针表多一列 `flag` —— 目的正是「改一列、
 * 不动主键」。主键列在 `set()` 里出现时应该照常写（`update t set post_id = ?`），
 * 这条端口不像 `writes().update()` 那样拒绝改主键：条件与赋值是两件事，
 * 而乐观锁那种条件里本来就可能有主键。
 */
const FLAGGED: ModelDescriptor = {
  name: 'SystemUserPostFlagProbe',
  tableName: 'system_user_post_update_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
    flag: { type: 'integer', name: 'flag', nullable: true },
  },
}

const DDL_PG = `
drop table if exists system_user_post_update_probe;
create table system_user_post_update_probe (
  user_id bigint not null,
  post_id bigint not null,
  flag integer,
  primary key (user_id, post_id)
);
`

const DDL_SQLITE = `
create table system_user_post_update_probe (
  user_id integer not null,
  post_id integer not null,
  flag integer,
  primary key (user_id, post_id)
);
`

/** 三行中间表：`post 5` 挂两个人，`post 7` 挂一个人。 */
const SEED: readonly (readonly [number, number])[] = [[2, 5], [3, 5], [2, 7]]

const TABLE = 'system_user_post_update_probe'

/**
 * 三行种子。
 *
 * 占位符风格从**连接**取，不由用例喂常量：喂常量就会在 PG 上写成 `?`
 * （实测 `42601` `syntax error at or near ","`，位置正好落在第一个 `?`）。
 */
async function seed(db: Db): Promise<void> {
  const conn = db.connection()
  const p = (index: number): string => placeholderOf(conn.placeholder, index)
  await conn.query(`delete from ${TABLE}`)
  for (const [userId, postId] of SEED) {
    await conn.query(
      `insert into ${TABLE} (user_id, post_id, flag) values (${p(1)}, ${p(2)}, ${p(3)})`,
      [userId, postId, null],
    )
  }
}

/** 现状：`user:post:flag` 升序。 */
async function rowsOf(db: Db): Promise<readonly string[]> {
  const result = await db.connection().query<{ user_id: unknown; post_id: unknown; flag: unknown }>(
    `select user_id, post_id, flag from ${TABLE} order by user_id, post_id`,
    [],
  )
  return result.rows.map((row) => `${String(row.user_id)}:${String(row.post_id)}:${String(row.flag)}`)
}

async function expectUpdatePort(db: Db): Promise<void> {
  await seed(db)
  expect(await rowsOf(db)).toEqual(['2:5:null', '2:7:null', '3:5:null'])

  // 1) 属性名进、列名出 + whereIn：两个 post 5 都被改，post 7 不动。
  expect(await db.updates(FLAGGED.name).whereIn('postId', ['5']).set({ flag: 1 })).toBe(2)
  expect(await rowsOf(db)).toEqual(['2:5:1', '2:7:null', '3:5:1'])

  // 2) 条件之间取 AND：只有 (2,5) 这一行同时命中 user 与 post。
  expect(await db.updates(FLAGGED.name).where({ userId: '2' }).where({ postId: '5' }).set({ flag: 2 })).toBe(1)
  expect(await rowsOf(db)).toEqual(['2:5:2', '2:7:null', '3:5:1'])

  // 3) 等值 + IN 叠在一条语句上（乐观锁那一句的形状）。
  expect(await db.updates(FLAGGED.name).where({ userId: '3' }).whereIn('postId', ['5', '7']).set({ flag: 3 })).toBe(1)
  expect(await rowsOf(db)).toEqual(['2:5:2', '2:7:null', '3:5:3'])

  // 4) 条件命中 0 行时回 0（乐观锁的判据），且什么都不改。
  expect(await db.updates(FLAGGED.name).where({ userId: '99' }).set({ flag: 9 })).toBe(0)
  // 5) 空 IN：回 0，不发语句。
  expect(await db.updates(FLAGGED.name).whereIn('postId', []).set({ flag: 9 })).toBe(0)
  expect(await rowsOf(db)).toEqual(['2:5:2', '2:7:null', '3:5:3'])

  // 6) 三条显式拒绝：空条件（`set()` 前没有 where）/ 空 SET / 空 `where({})`。
  await expect(db.updates(FLAGGED.name).set({ flag: 0 })).rejects.toThrow(/没有给出任何条件/)
  await expect(db.updates(FLAGGED.name).where({ userId: '2' }).set({})).rejects.toThrow(/没有给出任何列/)
  //    这一条是**同步**抛：`where()` 在构造期就校验，不必等到 `set()`。
  expect(() => db.updates(FLAGGED.name).where({})).toThrow(/where\(\) 没有给出任何条件/)

  // 7) 拼错的属性在发语句之前抛错，且点名属性名（条件与赋值两条路径都要守）。
  await expect(db.updates(FLAGGED.name).where({ postID: '1' }).set({ flag: 1 }))
    .rejects.toThrow(/没有属性 "postID"/)
  await expect(db.updates(FLAGGED.name).where({ postId: '1' }).set({ postID: 1 }))
    .rejects.toThrow(/没有属性 "postID"/)

  // 8) 事务内版本：写完在同一会话里立刻读得到（同一条连接）。
  const inside = await db.transaction(async (session) => {
    const updated = await db.updatesIn(session, FLAGGED.name).where({ userId: '2' }).set({ flag: 7 })
    const read = await session.query<{ flag: unknown }>(
      `select flag from ${TABLE} where user_id = 2 order by post_id`,
      [],
    )
    return { updated, flags: read.rows.map((row) => String(row.flag)) }
  })
  expect(inside).toEqual({ updated: 2, flags: ['7', '7'] })
  // 事务已提交：池上看到的也是同一份。
  expect(await rowsOf(db)).toEqual(['2:5:7', '2:7:7', '3:5:3'])

  // 9) 事务回滚：更新不生效。
  await expect(db.transaction(async (session) => {
    await db.updatesIn(session, FLAGGED.name).where({ userId: '3' }).set({ flag: 8 })
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect(await rowsOf(db)).toEqual(['2:5:7', '2:7:7', '3:5:3'])

  // 10) 复合主键表不需要模型：这条端口只读描述符。
  expect(await db.updates(USER_POST.name).where({ userId: '3' }).set({ postId: '11' })).toBe(1)
  expect(await rowsOf(db)).toEqual(['2:5:7', '2:7:7', '3:11:3'])
}

describe('按描述符条件更新（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST, FLAGGED])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([USER_POST, FLAGGED]),
    })
    db = opened.db
    // 见文件头「为什么夹具还注册了一个用不到的模型」。
    db.registerModels('update-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    // PG 的 `query()` 不接受一整个串里的多条语句（实测 `42601` / `scanner_yyerror`），
    // 所以要逐条发 —— 与 `tests/delete.test.ts` 的夹具同一个处置。
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / whereIn / AND / 空条件 / 空 SET / 空 IN / 拼错的属性 / 事务内', async () => {
    await expectUpdatePort(db)
  })
})

describe('按描述符条件更新（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST, FLAGGED])
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([USER_POST, FLAGGED]))
    db = opened.db
    db.registerModels('update-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / whereIn / AND / 空条件 / 空 SET / 空 IN / 拼错的属性 / 事务内', async () => {
    await expectUpdatePort(db)
  })
})
