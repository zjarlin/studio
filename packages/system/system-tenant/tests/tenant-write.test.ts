import { afterEach, describe, expect, test } from 'bun:test'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { CallContext } from '@zjarlin/platform-http/shared'
import {
  TenantPackageWriteService,
  TenantWriteService,
} from '../backend/index.ts'
import {
  edgeIdsOf,
  openTenantSqlite,
  seedWriteDatabase,
  tenantRow,
} from './support/database.ts'

/**
 * `/system/tenant` 与 `/system/tenant-package` **写侧五端点**的语义测试。
 *
 * ## 期望值的来源
 *
 * 全部来自 182 真库（`wt_dept_cmp`）的逐格对拍，探针在 `/tmp/tprobe/`
 * （`pc43`~`pca`，每个用例的断言后面都标了格号）。所以「`data` 是几」「哪个键
 * 出现」「目标行有没有被改」都是 JVM 的输出，不是「看起来合理」的推断。
 *
 * ## `data` 的唯一模型
 *
 * ```
 * data = 主行 affected(0|1)
 *      + Σ 每个关联子树的「被写行数」
 *
 * 关联子树被写行数 = 目标行自己(0|1) + Σ 它自己的子关联(递归)
 * 集合的一段     = distinct(新增) + distinct(删除) + Σ 元素子树
 * ```
 *
 * 逐格锚点：`pc87`（16 格，单值/集合/审计）、`pc93`（12 格，边表增删）、
 * `pcc`（14 格，单值关联与 `children`）。旧的「每个单值关联键在就 +1」那种
 * 说法是错的 —— `pc87`5 `roles:[]` 与 `pc87`2 `roles:[{2}]` 的差就是边表那一格。
 *
 * 分工与 `route.test.ts` 对称：这份证明**语义**（契约校验、审计覆盖、关联
 * upsert、`data` 计数、`modifiedEntity` 键集），那份证明**协议**
 * （鉴权先于解析、请求体怎么翻成调用、`?ids=a,b` 是 400）。
 */

const opened: DbConnection[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.close()
  }
})

/** 已登录的调用上下文（182 上的 admin 是 `userId = 1`、`tenantId = 2002`）。 */
function adminContext(): CallContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: 2002, permissions: [], roles: [] },
    visitTenantId: 2002,
  }
}

interface Harness {
  readonly db: DbConnection
  readonly write: TenantWriteService
  readonly packages: TenantPackageWriteService
}

async function harness(): Promise<Harness> {
  const db = await openTenantSqlite()
  opened.push(db)
  await seedWriteDatabase(db)
  return {
    db,
    write: new TenantWriteService(db),
    packages: new TenantPackageWriteService(db),
  }
}

/** 一行的时间戳（断言「这行被写了吗」用）。 */
async function stampOf(
  db: DbConnection,
  table: string,
  id: number,
): Promise<{ readonly updateTime: string | null; readonly updater: string | null }> {
  const result = await db.query<{ update_time: unknown; updater: unknown }>(
    `SELECT update_time, updater FROM ${table} WHERE id = ?`,
    [id],
  )
  const row = result.rows[0]
  return {
    updateTime: row?.update_time === null || row?.update_time === undefined
      ? null
      : String(row.update_time),
    updater: row?.updater === null || row?.updater === undefined ? null : String(row.updater),
  }
}

/** 「这一行在这次写之后变了吗」——夹具的 `update_time` 都是 `2020-01-01`。 */
function touched(stamp: { readonly updateTime: string | null }): boolean {
  return stamp.updateTime !== null && stamp.updateTime > '2020-01-02'
}

/** 重设夹具里的行到基线（每个用例都要从头算 `data`，不能带上一个用例的边）。 */
async function resetWriteState(db: DbConnection): Promise<void> {
  await db.query("DELETE FROM system_user_role")
  await db.query("DELETE FROM system_user_dept")
  await db.query("DELETE FROM system_user_post")
  await db.query("DELETE FROM role_menu_mapping")
  await db.query('INSERT INTO system_user_role (user_id, role_id) VALUES (2, 2)')
  await db.query('INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (2, 2)')
  for (const [table, ids] of [
    ['system_role', [2]],
    ['system_dept', [100, 103, 104]],
    ['system_post', [1]],
    ['system_menu', [2, 3]],
    ['system_users', [2, 3]],
  ] as const) {
    await db.query(
      `UPDATE ${table} SET update_time = '2020-01-01 00:00:00', updater = NULL WHERE id IN (${ids.join(',')})`,
    )
  }
}

describe('update：`data` = 主行 + 每个关联子树被写的行数', () => {
  test('只有主行：`data = 1`（`pc87`1）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), { id: 2001 })).toBe(1)
  })

  test('`contactUser{2}` 只给 id：目标行完全不碰，`data = 1`（`pce`B）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), { id: 2001, contactUser: { id: 2 } })).toBe(1)
    // 只给 id = 目标行**一格都不写**（`update_time` 不刷新）。
    expect(touched(await stampOf(db, 'system_users', 2))).toBe(false)
  })

  test('`contactUser{2,nickname}`：目标行被写，`data = 2`（`pc87`2）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    const fired = await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, nickname: 'CU' },
    })
    expect(fired).toBe(2)
    const result = await db.query<{ nickname: unknown }>(
      'SELECT nickname FROM system_users WHERE id = 2',
    )
    expect(String(result.rows[0]?.nickname)).toBe('CU')
  })

  test('`roles:[{id:2}]`：边存在 → 只多元素 0 格，`data = 2`（`pc87`2）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 2 }] },
    })).toBe(2)
  })

  test('`roles:[{id:2,name:"ROLE2"}]` 提交原值也算元素被写：`data = 3`（`pc87`3）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 2, name: 'ROLE2' }] },
    })).toBe(3)
  })

  test('`roles:[]` 删一条边：`data = 3`（主 1 + contactUser 1 + 删除 1，`pc87`5）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [] },
    })).toBe(3)
    expect(await edgeIdsOf(db, 'system_user_role', 'user_id', 2, 'role_id')).toEqual([])
  })

  test('新增不存在目标 id 的边：只算边那一格（`pc93`1：`base{} → [{3}]` 是 3）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_role')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 3 }] },
    })).toBe(3)
    expect(await edgeIdsOf(db, 'system_user_role', 'user_id', 2, 'role_id')).toEqual([3])
  })

  test('`depts:[{id:103}]`：边表加一行，`data = 3`（`pcc`1）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_dept')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103 }] },
    })).toBe(3)
    expect(await edgeIdsOf(db, 'system_user_dept', 'user_id', 2, 'dept_id')).toEqual([103])
  })

  test('`depts:[{id:103,parent:{id:100}}]` 单值关联只写元素行：`data = 4`（`pcc`5）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_dept')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103, parent: { id: 100 } }] },
    })).toBe(4)
    // 目标行 d100 完全不动（只给 id 不算「有内容」）。
    expect(touched(await stampOf(db, 'system_dept', 100))).toBe(false)
    // 元素行的 `parent_id` 真的写了。
    const dept = await db.query<{ parent_id: unknown }>(
      'SELECT parent_id FROM system_dept WHERE id = 103',
    )
    expect(Number(dept.rows[0]?.parent_id)).toBe(100)
  })

  test('`depts:[{id:103,parent:{id:100,name:"PN"}}]` 带标量：目标行也被写，`data = 5`（`pc90`F）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_dept')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103, parent: { id: 100, name: 'PN' } }] },
    })).toBe(5)
    const parent = await db.query<{ name: unknown }>(
      'SELECT name FROM system_dept WHERE id = 100',
    )
    expect(String(parent.rows[0]?.name)).toBe('PN')
  })

  test('两个单值关联同时提交不改第二段：`parent` + `personInCharge` 仍是 4（`pcc`6）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_dept')
    expect(await write.update(adminContext(), {
      id: 2001,
      contactUser: {
        id: 2,
        depts: [{ id: 103, parent: { id: 100 }, personInCharge: { id: 3 } }],
      },
    })).toBe(4)
  })

  test('`children:[]` 只校验、不计 `data`：`data` 与不带它相同（`pcc`3）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_dept')
    // d103 在夹具里没有子（d104 挂在 100 下）。
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103, children: [] }] },
    })).toBe(4)
  })

  test('`children` 非空一律 500（`TargetIsNotTransferable`，`pc78`3）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    let thrown: unknown = null
    try {
      await write.update(adminContext(), {
        id: 2001, contactUser: { id: 2, depts: [{ id: 103, children: [{ id: 104 }] }] },
      })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toBe('部门下的子部门不支持转移，无法挂载')
  })

  test('`children:[]` 且目标行还有子 → 500（`CannotDissociateTarget`，`pc77`A2）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('UPDATE system_dept SET parent_id = 103 WHERE id = 104')
    let thrown: unknown = null
    try {
      await write.update(adminContext(), {
        id: 2001, contactUser: { id: 2, depts: [{ id: 103, children: [] }] },
      })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toBe('部门下还有子部门，无法解绑')
  })

  test('`currentArea:{id:5}` 只写列、不查目标表：`data = 2`（`pcb`E）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, currentArea: { id: 5 } },
    })).toBe(2)
    const user = await db.query<{ current_area_id: unknown }>(
      'SELECT current_area_id FROM system_users WHERE id = 2',
    )
    expect(Number(user.rows[0]?.current_area_id)).toBe(5)
  })

  test('`roles:[{id:2,menus:[{id:3}]}]`：元素下面的边表增删各自计（`pc99`D）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    // `pc99`D 实测：base{2} → menus[{3}] 是 **5**（主 1 + contactUser 1 + 角色 1 +
    // 删边 1 + 加边 1；菜单目标行只给 id 不写）。
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 2, menus: [{ id: 3 }] }] },
    })).toBe(5)
    expect(await edgeIdsOf(db, 'role_menu_mapping', 'role_id', 2, 'menu_id')).toEqual([3])
  })
})

describe('update：元素与目标行的审计关联真的落库', () => {
  test('`roles:[{id:2,updater:{id:9}}]`：写进 `system_role.updater`，只多元素 1 格（`pc75`A）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query(
      `INSERT INTO system_users (id, create_time, update_time, username, status, user_type)
       VALUES (9, '2026-01-01 00:00:00', '2020-01-01 00:00:00', 'u9', 0, 2)`,
    )
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 2, updater: { id: 9 } }] },
    })).toBe(3)
    expect((await stampOf(db, 'system_role', 2)).updater).toBe('9')
    // user9 本身**没被写**（只给 id 不算有内容）。
    expect(touched(await stampOf(db, 'system_users', 9))).toBe(false)
  })

  test('`roles:[{id:2,updater:{id:9,nickname}}]`：审计人目标行也被写，`data = 4`（`pc86`A）', async () => {
    const { db, write } = await harness()
    await db.query(
      `INSERT INTO system_users (id, create_time, update_time, username, status, user_type)
       VALUES (9, '2026-01-01 00:00:00', '2020-01-01 00:00:00', 'u9', 0, 2)`,
    )
    await resetWriteState(db)
    expect(await write.update(adminContext(), {
      id: 2001,
      contactUser: { id: 2, roles: [{ id: 2, updater: { id: 9, nickname: 'U9' } }] },
    })).toBe(4)
    const user = await db.query<{ nickname: unknown }>(
      'SELECT nickname FROM system_users WHERE id = 9',
    )
    expect(String(user.rows[0]?.nickname)).toBe('U9')
  })
})

describe('create / upsert：顶层审计列的相反语义', () => {
  test('`create` 忽略 `creatorId`（上下文用户赢，`pc63`F/L）', async () => {
    const { db, write } = await harness()
    const view = await write.create(adminContext(), { name: 'c1', status: 0, creatorId: 42 })
    expect(view.creator).toBe('1')
    expect(view.creatorId).toBe('1')
    const row = await db.query<{ creator: unknown }>(
      'SELECT creator FROM system_tenant WHERE name = ?', ['c1'],
    )
    expect(String(row.rows[0]?.creator)).toBe('1')
  })

  test('`create` 里 `creator:{id:9,nickname}` 完全不动 user9（`pc80`4）', async () => {
    const { db, write } = await harness()
    await db.query(
      `INSERT INTO system_users (id, create_time, update_time, username, nickname, status, user_type)
       VALUES (9, '2026-01-01 00:00:00', '2020-01-01 00:00:00', 'u9', 'N9', 0, 2)`,
    )
    await write.create(adminContext(), {
      name: 'c2', status: 0, creator: { id: 9, nickname: 'CC' },
    })
    const user = await db.query<{ nickname: unknown }>(
      'SELECT nickname FROM system_users WHERE id = 9',
    )
    expect(String(user.rows[0]?.nickname)).toBe('N9')
  })

  test('`upsert` 新建认 `creatorId`（`pc63`K）', async () => {
    const { db, write } = await harness()
    const view = await write.upsert(adminContext(), { name: 'u1', status: 0, creatorId: 42 })
    expect(view.creatorId).toBe('42')
    const row = await db.query<{ creator: unknown }>(
      'SELECT creator FROM system_tenant WHERE name = ?', ['u1'],
    )
    expect(String(row.rows[0]?.creator)).toBe('42')
  })

  test('`upsert` 已有行：`creator:{id:9,nickname}` 真的改 user9（`pca`C）', async () => {
    const { db, write } = await harness()
    await db.query(
      `INSERT INTO system_users (id, create_time, update_time, username, nickname, status, user_type)
       VALUES (9, '2026-01-01 00:00:00', '2020-01-01 00:00:00', 'u9', 'N9', 0, 2)`,
    )
    const view = await write.upsert(adminContext(), {
      id: 2001, name: '天津北玻', status: 0, creator: { id: 9, nickname: 'CC' },
    })
    expect(view.creatorId).toBe('9')
    const user = await db.query<{ nickname: unknown }>(
      'SELECT nickname FROM system_users WHERE id = 9',
    )
    expect(String(user.rows[0]?.nickname)).toBe('CC')
  })

  test('`updater` 的内联标量从不落库：`updater:{id:9,nickname}` 只写主行（`pc76`A）', async () => {
    const { db, write } = await harness()
    await db.query(
      `INSERT INTO system_users (id, create_time, update_time, username, nickname, status, user_type)
       VALUES (9, '2026-01-01 00:00:00', '2020-01-01 00:00:00', 'u9', 'N9', 0, 2)`,
    )
    expect(await write.update(adminContext(), {
      id: 2001, updater: { id: 9, nickname: 'UX' },
    })).toBe(1)
    const user = await db.query<{ nickname: unknown }>(
      'SELECT nickname FROM system_users WHERE id = 9',
    )
    expect(String(user.rows[0]?.nickname)).toBe('N9')
  })
})

describe('upsert：两条分支都按 CREATE 阶段校验', () => {
  test('`upsert {id:121}` 缺 name 是 400（不是「只改状态」）', async () => {
    const { write } = await harness()
    let thrown: unknown = null
    try {
      await write.upsert(adminContext(), { id: 2001 })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toContain('字段 name 不能为空')
  })

  test('`upsert {}` 同时报 name 与 status', async () => {
    const { write } = await harness()
    let thrown: unknown = null
    try {
      await write.upsert(adminContext(), {})
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toContain('字段 name 不能为空')
    expect((thrown as Error | null)?.message).toContain('字段 status 不能为空')
  })
})

describe('delete / delete-list', () => {
  test('租户随便删：留下 `system_users.tenant_id` 的悬空引用（`pc55`J）', async () => {
    const { db, write } = await harness()
    expect(await write.delete('2002')).toBe(true)
    expect(await tenantRow(db, 2002)).toBeNull()
    const user = await db.query<{ tenant_id: unknown }>(
      'SELECT tenant_id FROM system_users WHERE id = 2',
    )
    expect(Number(user.rows[0]?.tenant_id)).toBe(2002)
  })

  test('不存在的 id 回 `false`（不是 403、不是 404）', async () => {
    const { write } = await harness()
    expect(await write.delete('0')).toBe(false)
    expect(await write.delete('999999999')).toBe(false)
  })

  test('套餐被租户引用 → 500 `CannotDissociateTarget`，一行不删（`pc55`K）', async () => {
    const { db, packages } = await harness()
    let thrown: unknown = null
    try {
      await packages.delete('111')
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toBe('租户套餐仍被租户引用，无法解绑')
    const still = await db.query('SELECT id FROM system_tenant_package WHERE id = 111')
    expect(still.rows).toHaveLength(1)
  })

  test('`delete-list` 混合「被引用 + 孤儿」整批回滚（`pc13`G）', async () => {
    const { db, packages } = await harness()
    await db.query(
      `INSERT INTO system_tenant_package
        (id, create_time, update_time, name, status, menu_ids)
       VALUES (777, '2026-01-01 00:00:00', NULL, '孤儿套餐', 0, NULL)`,
    )
    let thrown: unknown = null
    try {
      await packages.deleteList(['111', '777'])
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toBe('租户套餐仍被租户引用，无法解绑')
    const rows = await db.query('SELECT id FROM system_tenant_package WHERE id IN (111, 777)')
    expect(rows.rows).toHaveLength(2)
  })

  test('全不存在回 `false`；空数组回 `true`', async () => {
    const { packages } = await harness()
    expect(await packages.deleteList(['888888'])).toBe(false)
    // `888888` 既不存在也没被任何租户引用，所以引用检查为空、删除 0 行。
    // 空数组直接回 `true`，连引用检查都不做（`pc55`：`delete-list` 空批不改库）。
    expect(await packages.deleteList([])).toBe(true)
  })
})

describe('create：主键已存在是 500（`NotUnique`，`pc55`H）', () => {
  test('`create {id:121}` 抛错且不动原行', async () => {
    const { db, write } = await harness()
    let thrown: unknown = null
    try {
      await write.create(adminContext(), { id: 2001, name: 'dup', status: 0 })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error | null)?.message).toContain('租户主键已存在')
    const row = await tenantRow(db, 2001)
    expect(String(row?.name)).toBe('天津北玻')
  })
})

describe('`data` 的旧口径反例（旧摘要里「parent 键在就 +1」是错的）', () => {
  test('`depts:[{id:103}]` 在边**已存在**时是 2 而不是 3（`pc90`G）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('INSERT INTO system_user_dept (user_id, dept_id) VALUES (2, 103)')
    // 边已在 → 只多 contactUser 那 1 格（元素没有可识别键）。
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103 }] },
    })).toBe(2)
  })

  test('`depts:[{id:103,parent:{id:100}}]` 边已存在时是 3 —— `parent` 键让元素被写，边不再算（`pcf`D）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('INSERT INTO system_user_dept (user_id, dept_id) VALUES (2, 103)')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, depts: [{ id: 103, parent: { id: 100 } }] },
    })).toBe(3)
    // 元素行确实被写（`update_time` 刷新），所以那 1 格不是白算的。
    expect(touched(await stampOf(db, 'system_dept', 103))).toBe(true)
  })

  test('`roles:[{id:2},{id:3}]` 两个元素都没有可识别键 → 只算一条边（`pc93`10）', async () => {
    const { db, write } = await harness()
    await resetWriteState(db)
    await db.query('DELETE FROM system_user_role')
    expect(await write.update(adminContext(), {
      id: 2001, contactUser: { id: 2, roles: [{ id: 2 }, { id: 3 }] },
    })).toBe(4)
  })
})
