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
 * 按描述符删除的端口（`db.deletes()` / `db.deletesIn()`）的**双方言**验收。
 *
 * ## 这条端口存在的理由
 *
 * 复合主键表建不出 ts-grm 模型（`model()` 只收一个 `idKey`），所以
 * `writes().delete()` 够不到它们；而「删岗位要连带清 `system_user_post`」是真实需求。
 * 这条端口只读**描述符**，于是 129 张表全覆盖。
 *
 * ## 本文件守的五件事
 *
 * 1. **属性名进、列名出**：调用点写 `postId`，落库是 `post_id` —— 与读侧同源，
 *    功能包里一个字面量列名都不出现。
 * 2. **空条件是显式拒绝**：静默 `delete from t` 的代价远高于一次报错。
 * 3. **空列表是「什么都不删」**：拼成 `in ()` 是语法错，而传入空数组是正常输入。
 * 4. **拼错的属性在发语句之前抛错**：两种方言对「删一条不存在的列」的处置不同，
 *    不能指望驱动报。
 * 5. **事务内版本落在同一条连接上**：否则 `delete` 与随后的读会看到两份快照。
 *    这一条同时证明占位符风格取的是连接的（`$N` vs `?`），不是写死的。
 *
 * ## 为什么夹具还注册了一个**用不到**的模型
 *
 * `db.transaction()` 会走 `openContext()`，而那里对「零模型」是**显式抛错**
 * （`grm-db: 没有任何已注册模型，无法构造客户端`），因为会话上的 `session.sql`
 * 需要一个实体管理器。这条约束在生产上恒满足（装配层 `registerGrmModels()` 注册
 * 129 张表），但在只测删除端口的用例里会误报 —— 所以这里顺手注册一个不建表的模型。
 *
 * 不为此放宽 `transaction()`：让「零模型的事务」可用，等于让「装配漏了所有表」
 * 这个部署事故静默通过。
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
  tableName: 'system_user_post_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    postId: { type: 'bigint', name: 'post_id', primary: true },
  },
}

const DDL_PG = `
drop table if exists system_user_post_probe;
create table system_user_post_probe (
  user_id bigint not null,
  post_id bigint not null,
  primary key (user_id, post_id)
);
`

const DDL_SQLITE = `
create table system_user_post_probe (
  user_id integer not null,
  post_id integer not null,
  primary key (user_id, post_id)
);
`

/** 三行中间表：`post 5` 挂两个人，`post 7` 挂一个人。 */
const SEED: readonly (readonly [number, number])[] = [[2, 5], [3, 5], [2, 7]]

/**
 * 中间表的三行。
 *
 * 占位符风格从**连接**取，不由用例喂一个常量：喂常量就会在 PG 上写成 `?`
 * （实测 `42601` `syntax error at or near ","`，位置正好落在第一个 `?`），
 * 而那个报错离「用例传错了风格」隔着驱动层。
 */
async function seed(db: Db): Promise<void> {
  const conn = db.connection()
  for (const [userId, postId] of SEED) {
    await conn.query(
      `insert into system_user_post_probe (user_id, post_id) values (${placeholderOf(conn.placeholder, 1)}, ${placeholderOf(conn.placeholder, 2)})`,
      [userId, postId],
    )
  }
}

async function rowsOf(db: Db): Promise<readonly string[]> {
  const result = await db.connection().query<{ user_id: unknown; post_id: unknown }>(
    'select user_id, post_id from system_user_post_probe order by user_id, post_id',
    [],
  )
  return result.rows.map((row) => `${String(row.user_id)}:${String(row.post_id)}`)
}

async function expectDeletePort(db: Db): Promise<void> {
  await seed(db)
  expect(await rowsOf(db)).toEqual(['2:5', '2:7', '3:5'])

  // 1) 属性名进、列名出：`postId` → `post_id`。
  expect(await db.deletes(USER_POST.name).whereIn('postId', ['5'])).toBe(2)
  expect(await rowsOf(db)).toEqual(['2:7'])

  // 2) 复合条件取 AND（一行命中）。
  expect(await db.deletes(USER_POST.name).where({ userId: '2', postId: '7' })).toBe(1)
  expect(await rowsOf(db)).toEqual([])

  // 3) 空条件是显式拒绝（不是 `delete from t`）。
  await expect(db.deletes(USER_POST.name).where({})).rejects.toThrow(/没有给出任何条件/)

  // 4) 空列表是「什么都不删」。
  expect(await db.deletes(USER_POST.name).whereIn('postId', [])).toBe(0)

  // 5) 拼错的属性在发语句之前抛错，且点名属性名。
  await expect(db.deletes(USER_POST.name).whereIn('postID', ['1']))
    .rejects.toThrow(/没有属性 "postID"/)

  // 6) 事务内版本：删掉的行在同一事务里读不到（同一条连接）。
  await seed(db)
  const inside = await db.transaction(async (session) => {
    const removed = await db.deletesIn(session, USER_POST.name).whereIn('postId', ['5'])
    const remaining = await session.query<{ post_id: unknown }>(
      'select post_id from system_user_post_probe order by post_id',
      [],
    )
    return { removed, remaining: remaining.rows.map((row) => String(row.post_id)) }
  })
  expect(inside).toEqual({ removed: 2, remaining: ['7'] })
  // 事务已提交：池上看到的也是同一份。
  expect(await rowsOf(db)).toEqual(['2:7'])

  // 7) 事务回滚：删掉的行还在。
  await expect(db.transaction(async (session) => {
    await db.deletesIn(session, USER_POST.name).whereIn('postId', ['7'])
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect(await rowsOf(db)).toEqual(['2:7'])

  /**
   * 8) `undefined` 在**发语句之前**被拒（见 `delete.ts` 的 `rejectUndefined`）。
   *
   * 这一格是 `:48201` 那处「关联删多个一行没删」的底层成因。**两种方言都静默**：
   *
   * | 路径 | `whereIn('postId', ['5'], { userId: undefined })` |
   * | --- | --- |
   * | PostgreSQL | `pg` 把 `undefined` 当未定义参数绑成 `NULL` → `user_id = NULL` 恒不成立 → **删 0 行，无异常** |
   * | sql.js（本驱动） | `runQuery()` 的 `sqlValueOf()` 把 `undefined` → `null` → 同上，**删 0 行，无异常** |
   *
   * 注意第二行：`sql.js` **裸驱动**会抛 `tried to bind a value of an unknown type
   * (undefined)`，而本驱动的 `runQuery()` 在绑定之前先过一次 `sqlValueOf()`，所以那条
   * 抛错**走不到**。变异验证实测过：去掉守卫后两侧的 promise 都是 **resolve** ——
   * 「本地会红、只有生产静默」是错的，本地也静默。
   *
   * 三条形状都要钉：`values` 里的 `undefined`、`match` 里的 `undefined`、
   * 以及 `where()` 里的 `undefined`。
   */
  // 上一条（事务回滚）之后表里还剩 1 行，先清干净再种 —— 否则 `seed()` 撞主键。
  await db.connection().query('delete from system_user_post_probe')
  await seed(db)
  await expect(db.deletes(USER_POST.name).whereIn('postId', [undefined as never]))
    .rejects.toThrow(/取值里有 1 个 undefined/)
  await expect(db.deletes(USER_POST.name).whereIn('postId', ['5'], { userId: undefined }))
    .rejects.toThrow(/删除条件里有 undefined/)
  await expect(db.deletes(USER_POST.name).where({ postId: undefined }))
    .rejects.toThrow(/删除条件里有 undefined/)
  // 一条都不许落库：拒绝发生在拼语句之前。
  expect(await rowsOf(db)).toEqual(['2:5', '2:7', '3:5'])

  // 显式 `null` **不**被这条守卫拦：它由 SQL 自己的 `= NULL` 语义负责（恒不成立）。
  expect(await db.deletes(USER_POST.name).whereIn('postId', ['5'], { userId: null })).toBe(0)
  expect(await rowsOf(db)).toEqual(['2:5', '2:7', '3:5'])
}

describe('按描述符删除（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([USER_POST]),
    })
    db = opened.db
    // 见文件头「为什么夹具还注册了一个用不到的模型」。
    db.registerModels('delete-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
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

  test('等值 / whereIn / 空条件 / 空列表 / 拼错的属性 / 事务内', async () => {
    await expectDeletePort(db)
  })
})

describe('按描述符删除（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_POST])
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([USER_POST]))
    db = opened.db
    db.registerModels('delete-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / whereIn / 空条件 / 空列表 / 拼错的属性 / 事务内', async () => {
    await expectDeletePort(db)
  })
})
