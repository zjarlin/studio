import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import type { ModelDescriptor } from '../backend/model.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'

/**
 * 按描述符读的端口（`db.selects()` / `db.selectsIn()`）的**双方言**验收。
 *
 * ## 这条端口存在的理由
 *
 * 与 `insert.ts` / `delete.ts` 同一条：复合主键表建不出 ts-grm 模型
 * （`model()` 只收一个 `idKey`），`queries()` 对它们直接报「没有名为 … 的模型」。
 * 而它们的**读**是真实需求 —— 一次 `PUT /system/tenant/update` 里的
 * `contactUser.roles:[{id:2}]` 要先读回 `system_user_role` 现有的一批 `role_id`，
 * 才能算出「新增了谁、删掉了谁」。
 *
 * ## 本文件守的五件事
 *
 * 1. **属性名进、列名出**：调用点写 `roleId`，落库是 `role_id`。
 * 2. **编号列自动 cast 成精确文本**：19 位编号读回来是字符串（`bigint` 判据来自
 *    描述符，不是调用点手写的 `cast`）。
 * 3. **空条件是显式拒绝**：边表上的「无条件读」会把别人的边也读进来。
 * 4. **空 `IN` 回空结果、不发语句**：与 `DeletePort.whereIn()` 同一口径。
 * 5. **事务内版本落在同一条连接上**：写完立刻读，看得到未提交的行。
 */

/**
 * `system_user_role` 的描述符：**复合主键**，`modelOfDescriptor()` 会拒绝建模型。
 *
 * 直接声明一份而不是 `grmModelOf(SystemUserRole)`：那需要 `@zjarlin/entity-model`
 * （TypeORM 依赖），而 `grm-db` 刻意不依赖它（见 `backend/model.ts` 文件头）。
 * 列集合与 `entity-model/backend/entities.ts` 的 `SystemUserRole` 逐字相同。
 */
const USER_ROLE: ModelDescriptor = {
  name: 'SystemUserRoleProbe',
  tableName: 'system_user_role_probe',
  columns: {
    userId: { type: 'bigint', name: 'user_id', primary: true },
    roleId: { type: 'bigint', name: 'role_id', primary: true },
  },
}

const DDL_PG = `
drop table if exists system_user_role_probe;
create table system_user_role_probe (
  user_id bigint not null,
  role_id bigint not null,
  primary key (user_id, role_id)
);
`

const DDL_SQLITE = `
create table system_user_role_probe (
  user_id integer not null,
  role_id integer not null,
  primary key (user_id, role_id)
);
`

/** 一行：`userId` / `roleId` 都是字符串（投影后编号一律精确文本）。 */
interface EdgeRow {
  readonly userId: string
  readonly roleId: string
}

async function expectSelectPort(db: Db): Promise<void> {
  await db.inserts(USER_ROLE.name).values([
    // 19 位编号：任何一处经过 `Number()` 都会变成 `…000`，所以这里刻意用它。
    { userId: '2080523674778288146', roleId: '2' },
    { userId: '2080523674778288146', roleId: '9' },
    { userId: '3', roleId: '2' },
  ])

  // 1) 属性名进、列名出（`role_id`），编号精确。
  const owned = await db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
    .where({ userId: '2080523674778288146' })
  expect(owned.map((row) => row.roleId).sort()).toEqual(['2', '9'])

  // 2) 多列投影按**声明序**给出键（`userId` 在前），值都是精确文本。
  const [first] = await db.selects<EdgeRow>(USER_ROLE.name, ['roleId', 'userId'])
    .where({ userId: '3' })
  expect(first).toEqual({ roleId: '2', userId: '3' })
  expect(Object.keys(first as object)).toEqual(['roleId', 'userId'])

  // 3) `whereIn`：一列命中一批值（租户写侧「这些角色现在还挂着谁」）。
  const byRole = await db.selects<EdgeRow>(USER_ROLE.name, ['userId'])
    .whereIn('roleId', ['2'])
  expect(byRole.map((row) => row.userId).sort())
    .toEqual(['2080523674778288146', '3'])

  // 4) 空 `IN` 回空结果、不发语句。
  expect(await db.selects<EdgeRow>(USER_ROLE.name, ['roleId']).whereIn('roleId', [])).toEqual([])

  // 5) 空条件是显式拒绝（不是「读全表」）。
  await expect(db.selects(USER_ROLE.name, ['roleId']).where({}))
    .rejects.toThrow(/没有给出任何条件/)

  // 6) 拼错的属性：投影在构造期抛，条件在发语句之前抛。
  expect(() => db.selects(USER_ROLE.name, ['roleID'])).toThrow(/没有属性 roleID/)
  await expect(db.selects(USER_ROLE.name, ['roleId']).where({ roleID: '2' }))
    .rejects.toThrow(/没有属性 "roleID"/)

  // 7) 事务内版本：同一会话写完立刻读得到（未提交也可见）。
  const inside = await db.transaction(async (session) => {
    await db.insertsIn(session, USER_ROLE.name).values({ userId: '7', roleId: '5' })
    const rows = await db.selectsIn<EdgeRow>(session, USER_ROLE.name, ['roleId'])
      .where({ userId: '7' })
    return rows.map((row) => row.roleId)
  })
  expect(inside).toEqual(['5'])
  // 事务已提交：池上看到的也是同一份。
  expect((await db.selects<EdgeRow>(USER_ROLE.name, ['roleId']).where({ userId: '7' }))
    .map((row) => row.roleId)).toEqual(['5'])

  // 8) 回滚：读不到那一行。
  await expect(db.transaction(async (session) => {
    await db.insertsIn(session, USER_ROLE.name).values({ userId: '8', roleId: '5' })
    throw new Error('故意回滚')
  })).rejects.toThrow('故意回滚')
  expect(await db.selects<EdgeRow>(USER_ROLE.name, ['roleId']).where({ userId: '8' })).toEqual([])
}

describe('按描述符读（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_ROLE])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([USER_ROLE]),
    })
    db = opened.db
    // `db.transaction()` 对「零模型」是显式抛错，见 `tests/delete.test.ts` 文件头。
    db.registerModels('select-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_PG.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / IN / 空 IN / 空条件 / 拼错属性 / 事务内', async () => {
    await expectSelectPort(db)
  })
})

describe('按描述符读（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_ROLE])
    const SQL = await initSqlJs()
    opened = await openSqlJs(
      SQL as never,
      undefined,
      namingOverridesOfDescriptors([USER_ROLE]),
    )
    db = opened.db
    db.registerModels('select-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of DDL_SQLITE.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / IN / 空 IN / 空条件 / 拼错属性 / 事务内', async () => {
    await expectSelectPort(db)
  })
})
