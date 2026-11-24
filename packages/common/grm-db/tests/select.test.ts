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
 * 6. **`list()` 的排序 / 限量**：`ORDER BY` 的方向与 `LIMIT` 的数字都要真的进 SQL。
 *    这条是 `iot_scada_page_release` 需要的 —— 复合主键表只能走这条端口，而它的读
 *    是「按 `revision` 降序取第一条」。少了排序不会报错，只会让页面永远显示某一版
 *    随机版本，所以必须有用例钉住。
 * 7. **`limit: 0` 是显式拒绝**：本包的分页端口把 `0` / `-1` 当「不限量」，而这条
 *    端口只有 SQL 的 `LIMIT n` 一个意思 —— 在这里静默放开会让「取前 0 条」变成
 *    「取全表」。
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

  /**
   * 9) `list()` 的排序与限量。
   *
   * 判据不是「行数对」而是「**哪一行**在前」：只断行数的话，`ORDER BY` 被优化器
   * 忽略（或者根本没拼进 SQL）时用例仍然会绿。
   */
  const ordered = await db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
    .list({ kind: 'equals', match: { userId: '2080523674778288146' } }, {
      orders: [{ property: 'roleId', direction: 'desc' }],
    })
  expect(ordered.map((row) => row.roleId)).toEqual(['9', '2'])
  // 反向再跑一次：「降序对」也可能是碰巧，两个方向都对才证明是排序而不是巧合。
  const ascending = await db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
    .list({ kind: 'in', property: 'roleId', values: ['2', '9'] }, {
      orders: [{ property: 'roleId', direction: 'asc' }],
    })
  expect(ascending.map((row) => row.roleId)).toEqual(['2', '2', '9'])

  // 10) 限量与「多列排序 + 限量」：取前 N 条，且第一条就是排在最前的那条。
  const limited = await db.selects<EdgeRow>(USER_ROLE.name, ['roleId', 'userId'])
    .list({ kind: 'in', property: 'roleId', values: ['2', '9'] }, {
      orders: [{ property: 'roleId', direction: 'desc' }, { property: 'userId', direction: 'asc' }],
      limit: 1,
    })
  expect(limited).toHaveLength(1)
  expect(limited[0]).toEqual({ roleId: '9', userId: '2080523674778288146' })

  // 11) `limit: 0` / 负数 / 小数都是显式拒绝，不是「不限量」。
  for (const limit of [0, -1, 1.5]) {
    await expect(db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
      .list({ kind: 'equals', match: { userId: '3' } }, { limit }))
      .rejects.toThrow(/limit 必须是正安全整数/)
  }

  // 12) `list()` 的空 `IN` 同样早退回空（不落到 `in ()` 的语法错）。
  expect(await db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
    .list({ kind: 'in', property: 'roleId', values: [] })).toEqual([])

  // 13) 排序里的属性名同样在**发语句之前**校验（拼错不该变成 no such column）。
  await expect(db.selects<EdgeRow>(USER_ROLE.name, ['roleId'])
    .list({ kind: 'equals', match: { userId: '3' } }, {
      orders: [{ property: 'roleID', direction: 'asc' }],
    }))
    .rejects.toThrow(/没有属性 "roleID"/)
}

/**
 * 排序列**属性名与列名相同**的表 —— 专门复现「`ORDER BY` 解析到投影别名」的缺陷。
 *
 * ## 为什么必须在 `USER_ROLE` 之外另起一张表
 *
 * `roleId` 的列名是 `role_id`，投影出来的别名 `"roleId"` 与列名**不同**，
 * 于是 `order by "roleId"` 只能解析到别名，两者恰好一致 —— 缺陷被掩盖了
 * （实测：用 `USER_ROLE` 写这组断言，改坏实现也照样全绿，
 * `order by "roleId" desc` 与 `order by t."role_id" desc` 给同一份结果）。
 *
 * 而本仓真实的那张表 `iot_scada_page_release` 恰好是**驼峰属性名 == 蛇形列名**
 * 的那一类（`revision` / `code` / `name` / `payload`），投影给它们起同名别名
 * （`cast(revision as text) as "revision"`），于是 `order by "revision"` 有两个
 * 同名的候选，两种方言都**优先取别名**（cast 后的文本）。
 *
 * ## 实测（探针 `order-alias.ts`，两方言同一份结论）
 *
 * sql.js（`revision` 存 1/2/9/99/100/105）：
 *
 * ```
 * by alias  : [["99"],["9"],["2"]]
 * by t.col  : [["105"],["100"],["99"]]
 * ```
 *
 * PostgreSQL（`order_probe`，同样六行）：
 *
 * ```
 * revision |  order by revision desc  |  order by order_probe.revision desc
 * ---------+--------------------------+-------------------------------------
 *          |           99             |                 105
 *          |            9             |                 100
 *          |            2             |                  99
 * ```
 *
 * 症状：`history` 的「最多 100 条」回到 `revision` 1..99（把 105 排到了后面），
 * 「最新一版」变成 `99`。**不报任何错**，只是数据错 —— 所以必须有这条用例。
 */
const ORDER_PROBE: ModelDescriptor = {
  name: 'SelectOrderProbe',
  tableName: 'select_order_probe',
  columns: {
    // 属性名与列名**相同**：这是能复现缺陷的必要条件（见上面那段）。
    revision: { type: 'bigint', name: 'revision', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id', primary: true },
  },
}

const DDL_ORDER_PG = `
drop table if exists select_order_probe;
create table select_order_probe (
  revision bigint not null,
  tenant_id bigint not null,
  primary key (tenant_id, revision)
);
`

const DDL_ORDER_SQLITE = `
create table select_order_probe (
  revision integer not null,
  tenant_id integer not null,
  primary key (tenant_id, revision)
);
`

/** 排序按**原始列**而不是 cast 后的文本；`105 > 99` 是这条用例的全部意义。 */
async function expectNumericOrder(db: Db): Promise<void> {
  await db.inserts(ORDER_PROBE.name).values(
    [1, 2, 9, 99, 100, 105].map((revision) => ({ revision: String(revision), tenantId: '1' })),
  )
  const desc = await db.selects<{ readonly revision: string }>(ORDER_PROBE.name, ['revision'])
    .list({ kind: 'equals', match: { tenantId: 1 } }, {
      orders: [{ property: 'revision', direction: 'desc' }],
      limit: 3,
    })
  expect(desc.map((row) => row.revision)).toEqual(['105', '100', '99'])

  const asc = await db.selects<{ readonly revision: string }>(ORDER_PROBE.name, ['revision'])
    .list({ kind: 'equals', match: { tenantId: 1 } }, {
      orders: [{ property: 'revision', direction: 'asc' }],
      limit: 3,
    })
  expect(asc.map((row) => row.revision)).toEqual(['1', '2', '9'])
}

describe('按描述符读（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_ROLE, ORDER_PROBE])
    opened = await openPostgres({
      database: 'wt_grm_db_test',
      naming: namingOverridesOfDescriptors([USER_ROLE, ORDER_PROBE]),
    })
    db = opened.db
    // `db.transaction()` 对「零模型」是显式抛错，见 `tests/delete.test.ts` 文件头。
    db.registerModels('select-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of [...DDL_PG.split(';'), ...DDL_ORDER_PG.split(';')]) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / IN / 空 IN / 空条件 / 拼错属性 / 事务内 / 排序 / 限量', async () => {
    await expectSelectPort(db)
  })

  test('排序按原始列而不是 cast 后的别名（属性名 == 列名）', async () => {
    await expectNumericOrder(db)
  })
})

describe('按描述符读（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    registerDescriptors([USER_ROLE, ORDER_PROBE])
    const SQL = await initSqlJs()
    opened = await openSqlJs(
      SQL as never,
      undefined,
      namingOverridesOfDescriptors([USER_ROLE, ORDER_PROBE]),
    )
    db = opened.db
    db.registerModels('select-probe-sqljs', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
    await db.ready()
    for (const statement of [...DDL_SQLITE.split(';'), ...DDL_ORDER_SQLITE.split(';')]) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.connection().query(trimmed)
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('等值 / IN / 空 IN / 空条件 / 拼错属性 / 事务内 / 排序 / 限量', async () => {
    await expectSelectPort(db)
  })

  test('排序按原始列而不是 cast 后的别名（属性名 == 列名）', async () => {
    await expectNumericOrder(db)
  })
})
