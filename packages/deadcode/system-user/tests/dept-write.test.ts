import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/system-api/backend'
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { ADMIN_USERNAME } from '@zjarlin/system-auth/backend'
import { DeptReadService, DeptWriteService, snapshotOf } from '../backend/index.ts'
import {
  insertUser,
  insertUserDept,
  openDeptSqlite,
  seedDeptDatabase,
} from './support/dept.ts'
import { insertLowcodeContract } from './support/lowcode.ts'

/**
 * `/system/dept` **通用 CRUD 写侧**的语义测试：`create` / `upsert` / `update` /
 * `delete` / `delete-list`。
 *
 * 分工与读侧、树写侧那两份完全对称：
 * - 这一份证明**语义** —— 契约校验、`children` 的三种冲突、`parent` / `parentId`
 *   的「后出现的赢」、`data` 的行数算法、级联删用户；
 * - 宿主 `backend-ts/tests/contracts/dept.test.ts` 证明**协议**（405/404/401 次序、
 *   信封形状、`text/plain` 也 200）。
 *
 * 为什么走真 sql.js 库而不是「记录 SQL 的假库」：这一层真正会错的地方全在
 * **次序与行数**上 —— 「403 先于必填」「不存在先于转移先于漏列」「`data` 是
 * 主行 + 目标行 + 子行」。假 session 会把这些次序跑绿，然后真库上换文案。
 *
 * 契约**不是**手写的：`support/lowcode.ts` 直接从 Flyway 迁移里读出
 * `MODEL:systemDept` 的真 JSON 灌进 `lowcode_runtime_contract`。手写一份属性表
 * 就等于把「硬编码字段表」又搬回测试里，而 `required` / `createWritable` 抄错一位
 * 的后果是「测试全绿、真库 400」。
 *
 * 期望值来自 182 真库实测（`dept-write.ts` 文件头十节的表），以及 2026-11-22 那轮
 * **JVM ⇄ TS 67 条对拍**（`cmp-dept.py`）：54 条一致、13 条分叉全部落在已记账的
 * 500/400 文案与 `system_area` 缺列上。对拍同时抓出三处 sql.js 测不到的缺陷
 * ——写响应时间戳被 `String(Date)` 成 `Tue Jan 05 2021 …`、
 * `update`/`upsert` 漏了 `tenant_id`/`updater`/`creator` 三列覆盖、
 * `updaterId`/`creatorId` 平铺 id 视图未解析——本文件末尾两组用例就是它们的回归钉。
 */

const opened: DatabaseHandle[] = []
const resolverReleases: (() => void)[] = []

afterEach(async () => {
  while (resolverReleases.length > 0) resolverReleases.pop()?.()
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 模拟宿主把 `ADMIN_USERNAME` 绑进容器。
 *
 * 服务的豁免判据走 `getServiceOptional(ADMIN_USERNAME)`（调用期解析），所以这里装的
 * 就是那一个解析器的真形态 —— 不是「给构造参数塞一个字符串」，后者会绕开
 * 「宿主到底绑没绑」这件事。
 */
function bindAdminUsername(username: string | undefined): void {
  resolverReleases.push(installServiceResolver(createStaticResolver(
    username === undefined ? [] : [[ADMIN_USERNAME, username]],
  )))
}

/** 已登录的 HttpContext；`visitTenantId` 与种子里的 `tenant_id = 2002` 一致。 */
function adminContext(visitTenantId: string | null = '2002'): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
    visitTenantId,
  }
}

interface Harness {
  readonly db: Db
  readonly read: DeptReadService
  readonly write: DeptWriteService
}

async function harness(): Promise<Harness> {
  const handle = await openDeptSqlite()
  opened.push(handle)
  const db = handle.db
  await seedDeptDatabase(db)
  await insertLowcodeContract(db)
  const read = new DeptReadService(db)
  return { db, read, write: new DeptWriteService(db, read) }
}

/** `system_dept` 的一行（断言「落库到底是什么」用，不经过被测代码）。 */
async function deptRow(
  db: Db,
  id: string | number,
): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT id, name, parent_id, leader_user_id, sort, status, leaf_flag, email, phone,
            tenant_id, creator, updater, create_time, update_time
     FROM system_dept WHERE id = ?`,
    [id],
  )
  return result.rows[0] ?? null
}

async function userName(db: Db, id: number): Promise<string | null> {
  const result = await db.query<Record<string, unknown>>(
    'SELECT username FROM system_users WHERE id = ?',
    [id],
  )
  const row = result.rows[0]
  return row === undefined ? null : String(row.username)
}

/** 已被删除的 `system_users`：`null` 表示真删掉了。 */
async function userOf(db: Db, id: number): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    'SELECT id, username, nickname FROM system_users WHERE id = ?',
    [id],
  )
  return result.rows[0] ?? null
}

/** 抛错的断言：只比 `kind`（有的话）与文案。 */
async function expectThrows(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  expect((thrown as Error).message).toBe(message)
}

/** 旧协议 500 的文案（`normalizeError` 对未知异常的统一出口）。 */
async function expectInternalError(pending: Promise<unknown>): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  // 未知异常没有 `kind`（不是 `platformError` 造的），宿主按 500 归一成
  // `服务器内部错误` —— 所以这里只看「不是平台错误」这一条。
  expect(isPlatformError(thrown)).toBe(false)
  expect(thrown).toBeInstanceOf(Error)
}

async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

// ───────────────────────────── create ─────────────────────────────

describe('create：必填只认 leafFlag 与 status', () => {
  test('缺 leafFlag / 缺 status / 两个都缺，文案与次序都按契约属性序', async () => {
    const { write } = await harness()
    const context = adminContext()
    await expectValidation(
      write.create(context, { name: '缺叶', status: 1 }),
      '字段 leafFlag 不能为空',
    )
    await expectValidation(
      write.create(context, { name: '缺状态', leafFlag: true }),
      '字段 status 不能为空',
    )
    await expectValidation(
      write.create(context, {}),
      '字段 leafFlag 不能为空；字段 status 不能为空',
    )
  })

  test('缺 name 是 200，name 落 NULL（契约里 name 是 required:false）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), { status: 1, leafFlag: true })
    const id = String(created.id)
    expect((await deptRow(db, id))?.name).toBeNull()
    expect(created).not.toHaveProperty('name')
  })

  test('显式 null 与缺键在 CREATE 上是同一件事（都是「不能为空」）', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { status: null, leafFlag: true }),
      '字段 status 不能为空',
    )
  })
})

describe('create：响应是 modifiedEntity，不是回读整行', () => {
  test('键集与键序：审计人恒在、未提交的列整个缺失、status_dictText 由字典补', async () => {
    const { write } = await harness()
    const created = await write.create(adminContext(), {
      name: '新部门',
      leafFlag: true,
      status: 1,
    })
    expect(Object.keys(created)).toEqual([
      'id', 'createTime', 'updateTime',
      // `withWriteContext` 把两个审计列覆盖成「只带主键」
      'updater', 'creator',
      // 然后是实体声明序里的标量，只出现提交过的那些
      'leafFlag', 'name', 'status', 'tenantId',
      // 关联的 id 视图按关联声明序追加
      'updaterId', 'creatorId',
      // 字典翻译最后
      'status_dictText',
    ])
    expect(created.updater).toBe('1')
    expect(created.creator).toBe('1')
    expect(created.tenantId).toBe('2002')
    expect(created.status_dictText).toBe('开启')
    // 没提交的可空列一个都不该出现 —— 回读整行会把这四个键全带出来。
    expect(created).not.toHaveProperty('email')
    expect(created).not.toHaveProperty('phone')
    expect(created).not.toHaveProperty('sort')
    expect(created).not.toHaveProperty('parent')
  })

  test('提交 parent / personInCharge 时出现裸 id 与 id 视图', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      name: '挂在深圳下面',
      leafFlag: true,
      status: 1,
      parent: { id: 101 },
      personInCharge: { id: 1 },
    })
    expect(created.parent).toBe('101')
    expect(created.parentId).toBe('101')
    expect(created.personInCharge).toBe('1')
    expect(created.personInChargeId).toBe('1')
    const row = await deptRow(db, String(created.id))
    expect(Number(row?.parent_id)).toBe(101)
    expect(Number(row?.leader_user_id)).toBe(1)
  })

  test('字典里查不到的状态：整个 status_dictText 键缺失（不是空串）', async () => {
    const { db, write } = await harness()
    await query(db, 'DELETE FROM system_dict_data WHERE value = ?', ['1'])
    const created = await write.create(adminContext(), { leafFlag: true, status: 1 })
    expect(created).not.toHaveProperty('status_dictText')
  })
})

describe('create：关联带标量会连带改写目标行', () => {
  test('parent:{id, name} 改掉 102 的 name，并回内联对象', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      parent: { id: 102, name: '改过的分公司' },
    })
    expect((await deptRow(db, 102))?.name).toBe('改过的分公司')
    // 只带主键的关联是裸 id，带标量的是内联对象
    expect(typeof created.parent).toBe('object')
    const parent = created.parent as Record<string, unknown>
    expect(parent.id).toBe('102')
    expect(parent.name).toBe('改过的分公司')
    // `createTime` 是目标行原来的值，`updateTime` 被刷新
    expect(parent.createTime).toBe('2021-01-05 17:03:47')
  })

  test('personInCharge 的标量写进 system_users，password 例外', async () => {
    const { db, write } = await harness()
    await write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      personInCharge: { id: 1, nickname: '新昵称', password: 'X' },
    })
    const user = await userOf(db, 1)
    expect(user?.nickname).toBe('新昵称')
    const password = await db.query<Record<string, unknown>>(
      'SELECT password FROM system_users WHERE id = ?',
      [1],
    )
    expect(password.rows[0]?.password).toBeNull()
  })

  test('目标行不存在却带标量 → 500；只给 id 则照写不误', async () => {
    const { db, write } = await harness()
    await expectInternalError(write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      parent: { id: 88888888, name: '没有这行' },
    }))
    const created = await write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      parent: { id: 88888888 },
    })
    expect(created.parent).toBe('88888888')
    expect(Number((await deptRow(db, String(created.id)))?.parent_id)).toBe(88888888)
  })
})

describe('create：children 只有空数组合法', () => {
  test('非空 children 是 500（新建的行还没有 id，任何目标都转不过来）', async () => {
    const { write } = await harness()
    await expectInternalError(write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      children: [{ id: 970 }],
    }))
  })

  test('children: [] 是 200，响应里带 children: [] 与 childrenIds: []', async () => {
    const { write } = await harness()
    const created = await write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      children: [],
    })
    expect(created.children).toEqual([])
    expect(created.childrenIds).toEqual([])
  })

  test('children: null 等于没提交，响应里没有 children 键', async () => {
    const { write } = await harness()
    const created = await write.create(adminContext(), {
      leafFlag: true,
      status: 1,
      children: null,
    })
    expect(created).not.toHaveProperty('children')
    expect(created).not.toHaveProperty('childrenIds')
  })
})

// ───────────────────────────── upsert ─────────────────────────────

describe('upsert：既有行只更新已给出的列', () => {
  test('响应里没有 name —— modifiedEntity 不是回读整行', async () => {
    const { db, write } = await harness()
    const saved = await write.upsert(adminContext(), { id: 105, status: 1, leafFlag: true })
    expect(saved.id).toBe('105')
    expect(saved).not.toHaveProperty('name')
    expect(saved.createTime).toBe('2021-01-05 17:03:47')
    // 库里 name 仍是「测试部门」—— 回读整行才会把它带出来
    expect((await deptRow(db, 105))?.name).toBe('测试部门')
  })

  test('只刷新已给出的列：没给的 email / sort 保持原值', async () => {
    const { db, write } = await harness()
    const before = await deptRow(db, 105)
    await write.upsert(adminContext(), { id: 105, status: 0, leafFlag: true })
    const after = await deptRow(db, 105)
    expect(after?.email).toBe(before?.email)
    expect(after?.sort).toBe(before?.sort)
    expect(after?.status).toBe(0)
  })

  test('不存在的 id → 插入；creator 不被上下文补（includeCreator=false）', async () => {
    const { db, write } = await harness()
    const saved = await write.upsert(adminContext(), {
      id: 7001,
      name: 'upsert 新建',
      leafFlag: true,
      status: 1,
    })
    expect(saved.id).toBe('7001')
    const row = await deptRow(db, 7001)
    expect(row?.name).toBe('upsert 新建')
    expect(row?.updater).toBe(1)
    // `upsert` 与 `create` 唯一的结构差异：`withWriteContext(includeCreator=false)`
    expect(row?.creator).toBeNull()
  })

  test('403 先于必填：别租户的行上缺必填也是 403', async () => {
    const { db, write } = await harness()
    await query(db, 
      `INSERT INTO system_dept (create_time, id, name, tenant_id, sort, parent_id, status, leaf_flag)
       VALUES ('2026-01-01 00:00:00', 900, '别的租户', 2003, 1, 0, 1, 1)`,
    )
    await expectValidation(write.upsert(adminContext(), { id: 900 }), '您无权操作其他租户的数据')
    await expectValidation(write.upsert(adminContext(), { id: 900, leafFlag: true, status: 1 }), '您无权操作其他租户的数据')
  })
})

// ───────────────────────────── update ─────────────────────────────

describe('update：data = 主行 + 关联目标行 + 子行', () => {
  test('只给 id 是 1；不存在的 id 是 0', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), { id: 105 })).toBe(1)
    expect(await write.update(adminContext(), { id: 999999 })).toBe(0)
  })

  test('parent 只给 id 不计行；带标量计一行', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 105, parent: { id: 101 } })).toBe(1)
    expect(Number((await deptRow(db, 105))?.parent_id)).toBe(101)
    expect(await write.update(adminContext(), {
      id: 105,
      parent: { id: 102, name: 'x', sort: 44 },
    })).toBe(2)
    const target = await deptRow(db, 102)
    expect(target?.name).toBe('x')
    expect(target?.sort).toBe(44)
  })

  test('主行不存在但目标行存在时是 1（不是加法）', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), {
      id: 999999,
      parent: { id: 102, name: 'x' },
    })).toBe(1)
  })

  test('挂一个不存在的父级只给 id：1 且 parent_id 照写', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 105, parent: { id: 88888888 } })).toBe(1)
    expect(Number((await deptRow(db, 105))?.parent_id)).toBe(88888888)
  })

  test('update 缺必填不报错（UPDATE 阶段只有「键存在且为 null」才算缺）', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), { id: 105 })).toBe(1)
  })

  test('update 上显式 null 的非空列折成「不动」', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 105, status: null })).toBe(1)
    expect((await deptRow(db, 105))?.status).toBe(1)
  })

  test('update 在别租户的行上是 403', async () => {
    const { db, write } = await harness()
    await query(db, 
      `INSERT INTO system_dept (create_time, id, name, tenant_id, sort, parent_id, status, leaf_flag)
       VALUES ('2026-01-01 00:00:00', 900, '别的租户', 2003, 1, 0, 1, 1)`,
    )
    await expectValidation(write.update(adminContext(), { id: 900 }), '您无权操作其他租户的数据')
  })

  test('updater 的标量不写目标行，creator 的写（不对称）', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 105, updater: { id: 1, nickname: 'UU' } })).toBe(1)
    expect((await userOf(db, 1))?.nickname).toBe('管理员')
    expect(await write.update(adminContext(), { id: 105, creator: { id: 1, nickname: 'UU' } })).toBe(2)
    expect((await userOf(db, 1))?.nickname).toBe('UU')
  })
})

/** 一条 `updater` 为 NULL 的部门：`withWriteContext` 是否真的补了 `updater`
 *  只有在「原本是 NULL」的行上才看得出来（种子里的行都已经有审计人了）。 */
async function insertAuditlessDept(db: Db, id: number): Promise<void> {
  await query(db, 
    `INSERT INTO system_dept (create_time, id, name, tenant_id, sort, parent_id, status, leaf_flag)
     VALUES ('2026-01-01 00:00:00', ?, '没有审计人', 2002, 9, 0, 1, 1)`,
    [id],
  )
}

describe('update / upsert：withWriteContext 的三列覆盖（tenant / updater / creator）', () => {
  test('空 body 也把 updater 刷成上下文用户', async () => {
    const { db, write } = await harness()
    await insertAuditlessDept(db, 940)
    expect((await deptRow(db, 940))?.updater).toBeNull()
    expect(await write.update(adminContext(), { id: 940 })).toBe(1)
    expect(Number((await deptRow(db, 940))?.updater)).toBe(1)
  })

  test('请求体里的 tenantId 被上下文覆盖：9999 与显式 null 都写回 2002', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 104, tenantId: 9999 })).toBe(1)
    expect(Number((await deptRow(db, 104))?.tenant_id)).toBe(2002)
    expect(await write.update(adminContext(), { id: 104, tenantId: null })).toBe(1)
    expect(Number((await deptRow(db, 104))?.tenant_id)).toBe(2002)
  })

  test('creator 不在覆盖范围：creator / creatorId / null 三种形态都写进 creator 列', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 104, creator: { id: 777 } })).toBe(1)
    expect(Number((await deptRow(db, 104))?.creator)).toBe(777)
    expect(await write.update(adminContext(), { id: 104, creatorId: 1 })).toBe(1)
    expect(Number((await deptRow(db, 104))?.creator)).toBe(1)
    expect(await write.update(adminContext(), { id: 104, creator: null })).toBe(1)
    expect((await deptRow(db, 104))?.creator).toBeNull()
  })

  test('updater 的平铺形态被覆盖成上下文用户，但解析照做（"null" 是 400）', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 104, updaterId: 777 })).toBe(1)
    expect(Number((await deptRow(db, 104))?.updater)).toBe(1)
    await expectValidation(
      write.update(adminContext(), { id: 104, updaterId: 'null' }),
      LEGACY_BODY_SHAPE_ERROR,
    )
    expect(Number((await deptRow(db, 104))?.updater)).toBe(1)
  })

  test('upsert 命中已有行时同样补 updater、同样不动 tenantId', async () => {
    const { db, write } = await harness()
    await insertAuditlessDept(db, 940)
    await write.upsert(adminContext(), { id: 940, status: 1, leafFlag: true, tenantId: 9999 })
    const row = await deptRow(db, 940)
    expect(Number(row?.updater)).toBe(1)
    expect(Number(row?.tenant_id)).toBe(2002)
  })

  test('没有租户上下文时 tenantId 才走 PATCH 语义（写请求体给的值）', async () => {
    const { db, write } = await harness()
    // `visitTenantIdOf` 会回落到 `principal.tenantId`，所以「没有租户上下文」要把
    // 两处都置空 —— 只有那样 `withWriteContext` 的 `tenantIdProp` 才不参与覆盖。
    const tenantless: HttpContext = {
      principal: { userId: 1, userType: 2, tenantId: null, permissions: [], roles: [] },
      visitTenantId: null,
    }
    expect(await write.update(tenantless, { id: 104, tenantId: 2003 })).toBe(1)
    expect(Number((await deptRow(db, 104))?.tenant_id)).toBe(2003)
  })
})

describe('写响应的快照时间戳：yyyy-MM-dd HH:mm:ss，不是 Date 的默认字符串', () => {
  test('PostgreSQL 驱动给的 Date → 本地墙钟时间；毫秒被截掉', () => {
    // `pg` 把 `timestamp without time zone` 解析成**本地** Date，所以这里也用本地构造。
    const snapshot = snapshotOf({
      id: 105,
      createTime: new Date(2021, 0, 5, 17, 3, 47, 619),
      updateTime: new Date(2026, 10, 21, 22, 6, 54, 0),
    })
    expect(snapshot.createTime).toBe('2021-01-05 17:03:47')
    expect(snapshot.updateTime).toBe('2026-11-21 22:06:54')
  })

  test('sql.js 给的文本同样收敛到 `yyyy-MM-dd HH:mm:ss`（微秒/`T` 都截掉）', () => {
    const snapshot = snapshotOf({
      id: '105',
      createTime: '2021-01-05T17:03:47.619241',
      updateTime: null,
    })
    expect(snapshot.createTime).toBe('2021-01-05 17:03:47')
    expect(snapshot.updateTime).toBeNull()
  })
})

describe('update：children 是完整替换集，三种 500 的次序是契约', () => {
  test('列出 101 的全部 6 个子 → 主行 + 6 行 = 7，且子行 update_time 全刷新', async () => {
    const { db, write } = await harness()
    const before = await deptRow(db, 103)
    const affected = await write.update(adminContext(), {
      id: 101,
      children: [{ id: 103 }, { id: 104 }, { id: 105 }, { id: 106 }, { id: 107 }, { id: 112 }],
    })
    expect(affected).toBe(7)
    expect((await deptRow(db, 103))?.update_time).not.toBe(before?.update_time)
  })

  test('childrenIds 是等价形态，元素可以是字符串', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), {
      id: 101,
      childrenIds: ['103', '104', '105', '106', '107', '112'],
    })).toBe(7)
  })

  test('漏列 → CannotDissociateTarget（500）', async () => {
    const { write } = await harness()
    await expectInternalError(write.update(adminContext(), {
      id: 101,
      children: [{ id: 103 }, { id: 104 }],
    }))
    await expectInternalError(write.update(adminContext(), { id: 101, children: [] }))
  })

  test('含已有别的父 → TargetIsNotTransferable（500）', async () => {
    const { write } = await harness()
    await expectInternalError(write.update(adminContext(), {
      id: 101,
      children: [{ id: 103 }, { id: 104 }, { id: 105 }, { id: 106 }, { id: 107 }, { id: 112 }, { id: 108 }],
    }))
  })

  test('含不存在的 id → ExecutionException（500），且它先于「漏列」', async () => {
    const { write } = await harness()
    await expectInternalError(write.update(adminContext(), {
      id: 101,
      children: [{ id: 103 }, { id: 104 }, { id: 1 }],
    }))
  })

  test('含孤儿（parent_id IS NULL）也是不可转移', async () => {
    const { db, write } = await harness()
    await query(db, 
      `INSERT INTO system_dept (create_time, id, name, tenant_id, sort, parent_id, status, leaf_flag)
       VALUES ('2026-01-01 00:00:00', 970, '孤儿', 2002, 1, NULL, 1, 1)`,
    )
    await expectInternalError(write.update(adminContext(), { id: 101, children: [{ id: 970 }] }))
  })

  test('children: null 不动关联；重复元素只算一行', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), { id: 105, children: null })).toBe(1)
    expect(await write.update(adminContext(), {
      id: 101,
      children: [103, 103, 104, 105, 106, 107, 112].map((id) => ({ id })),
    })).toBe(7)
  })
})

// ─────────────────── parentId / parent：后出现的赢 ───────────────────

describe('parentId 与 parent 共存：按 JSON 原文键序，后出现的赢', () => {
  test('{parent, parentId} → parent_id=101 且 102 的 name 未改', async () => {
    const { db, write } = await harness()
    await write.update(adminContext(), {
      id: 105,
      parent: { id: 102, name: '不该被改' },
      parentId: 101,
    })
    expect(Number((await deptRow(db, 105))?.parent_id)).toBe(101)
    expect((await deptRow(db, 102))?.name).toBe('长沙分公司')
  })

  test('{parentId, parent} → parent_id=102 且 102 的 name 被改', async () => {
    const { db, write } = await harness()
    await write.update(adminContext(), {
      id: 105,
      parentId: 101,
      parent: { id: 102, name: '该被改' },
    })
    expect(Number((await deptRow(db, 105))?.parent_id)).toBe(102)
    expect((await deptRow(db, 102))?.name).toBe('该被改')
  })

  test('{parent, parentId:null} → parent_id=NULL 且 102 的 name 未改', async () => {
    const { db, write } = await harness()
    await write.update(adminContext(), {
      id: 105,
      parent: { id: 102, name: '不该被改' },
      parentId: null,
    })
    expect((await deptRow(db, 105))?.parent_id).toBeNull()
    expect((await deptRow(db, 102))?.name).toBe('长沙分公司')
  })

  test('parentId 的 "null" / "" 是 400（Long 通道，不是 Long?）', async () => {
    const { write } = await harness()
    await expectValidation(
      write.update(adminContext(), { id: 105, parentId: 'null' }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
    await expectValidation(
      write.update(adminContext(), { id: 105, parentId: '' }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
  })

  test('parent 的 {"id":""} 是 500（Jimmer 构造不出目标草稿）', async () => {
    const { write } = await harness()
    await expectInternalError(write.update(adminContext(), { id: 105, parent: { id: '' } }))
  })
})

// ───────────────────────────── delete ─────────────────────────────

describe('delete：可见性、子节点冲突与级联删用户', () => {
  test('删掉是 true；再删 / 不存在 / 别租户 都是 false', async () => {
    const { db, write } = await harness()
    expect(await write.delete(adminContext(), '105')).toBe(true)
    expect(await write.delete(adminContext(), '105')).toBe(false)
    expect(await write.delete(adminContext(), '999999')).toBe(false)
    await query(db, 
      `INSERT INTO system_dept (create_time, id, name, tenant_id, sort, parent_id, status, leaf_flag)
       VALUES ('2026-01-01 00:00:00', 900, '别的租户', 2003, 1, 0, 1, 1)`,
    )
    expect(await write.delete(adminContext(), '900')).toBe(false)
    expect(await deptRow(db, 900)).not.toBeNull()
  })

  test('有子节点 → 500，且部门还在', async () => {
    const { db, write } = await harness()
    await expectInternalError(write.delete(adminContext(), '101'))
    expect(await deptRow(db, 101)).not.toBeNull()
  })

  test('级联删掉挂在部门上的用户，admin 例外', async () => {
    const { db, write } = await harness()
    await insertUser(db, { id: 2001, username: 'zhangsan' })
    await insertUserDept(db, 2001, 105)
    await insertUserDept(db, 1, 105)
    expect(await write.delete(adminContext(), '105')).toBe(true)
    expect(await userOf(db, 2001)).toBeNull()
    expect(await userName(db, 1)).toBe('admin')
    // 关联表的行也清掉了（sql.js 没有外键级联）
    const left = await query(db, 'SELECT * FROM system_user_dept WHERE dept_id = ?', [105])
    expect(left.rows).toHaveLength(0)
  })

  test('管理员登录名可配置时，豁免的是**配置的那个账号**而不是 admin', async () => {
    const { db, write } = await harness()
    // 改名后的现场形态：库里那一行叫 zjarlin，`admin` 这个名字已经不存在。
    await query(db, 'UPDATE system_users SET username = ? WHERE id = ?', ['zjarlin', 1])
    // 宿主装配等价物：容器里绑 `ADMIN_USERNAME`，服务在调用期解析它。
    bindAdminUsername('zjarlin')
    await insertUser(db, { id: 2003, username: 'wangwu' })
    await insertUserDept(db, 2003, 105)
    await insertUserDept(db, 1, 105)

    expect(await write.delete(adminContext(), '105')).toBe(true)
    expect(await userOf(db, 2003)).toBeNull()
    expect(await userName(db, 1)).toBe('zjarlin')
  })

  test('没配登录名时仍按 admin 豁免（历史部署行为不变）', async () => {
    bindAdminUsername(undefined)
    const { db, write } = await harness()
    await insertUser(db, { id: 2004, username: 'zhaoliu' })
    await insertUserDept(db, 2004, 105)
    await insertUserDept(db, 1, 105)

    expect(await write.delete(adminContext(), '105')).toBe(true)
    expect(await userOf(db, 2004)).toBeNull()
    expect(await userName(db, 1)).toBe('admin')
  })

  test('被删用户还被别的部门当创建人引用 → 整批回滚，500', async () => {
    const { db, write } = await harness()
    await insertUser(db, { id: 2002, username: 'lisi' })
    await insertUserDept(db, 2002, 105)
    await query(db, 'UPDATE system_dept SET creator = ? WHERE id = ?', [2002, 104])
    await expectInternalError(write.delete(adminContext(), '105'))
    expect(await deptRow(db, 105)).not.toBeNull()
    expect(await userOf(db, 2002)).not.toBeNull()
  })
})

describe('delete-list：整批原子，且不要求全存在', () => {
  test('有一个有子节点就整批回滚', async () => {
    const { db, write } = await harness()
    await expectInternalError(write.deleteList(adminContext(), ['104', '101']))
    expect(await deptRow(db, 104)).not.toBeNull()
    expect(await deptRow(db, 101)).not.toBeNull()
  })

  test('部分不存在是 true（与 role 的「有一个查不到就 400」相反）', async () => {
    const { db, write } = await harness()
    expect(await write.deleteList(adminContext(), ['104', '999999'])).toBe(true)
    expect(await deptRow(db, 104)).toBeNull()
  })

  test('全不存在是 false；重复 id 去重后只剩已删的那个', async () => {
    const { write } = await harness()
    expect(await write.deleteList(adminContext(), ['998', '999'])).toBe(false)
    expect(await write.deleteList(adminContext(), ['104', '104'])).toBe(true)
    expect(await write.deleteList(adminContext(), ['104', '104'])).toBe(false)
  })

  test('空列表是 true（Kotlin 的 `ids.isEmpty()` 分支）', async () => {
    const { write } = await harness()
    expect(await write.deleteList(adminContext(), [])).toBe(true)
  })
})
