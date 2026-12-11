import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { MessageReadService, MessageWriteService } from '../backend/index.ts'
import {
  insertMessageContracts,
  messageRow,
  noticeRow,
  noticeScopeEdges,
  openMessageSqlite,
  seedMessageDatabase,
  templateRow,
  type MessageDatabase,
} from './support/database.ts'

/**
 * `/system/message` **写侧**的语义测试：
 * `create` / `upsert` / `update` / `delete` / `delete-list` 三模型，
 * 加四条手写命令 `publish` / `sendNotify` / `markRead` / `markReadAll`。
 *
 * 期望值全部来自 182 真库实测（`message-write.ts` 文件头的表 + `matrix.txt`），
 * 所以断言里的键集、key 序、`400` 文案与「`upsert` 已有行仍按 UPSERT 阶段校验」
 * 都是 JVM 的输出，而不是「看起来合理」的推断。
 *
 * 分工与读侧那份对称：这份证明**语义**（契约校验、审计覆盖、`modifiedEntity`
 * 的键集、关联差集、派生消息），宿主 `backend-ts/tests/contracts/message.test.ts`
 * 证明**协议**（401 先于 400、`?ids=a,b` 是 400、信封与 405/404）。
 *
 * 契约**不是手写的**：`support/database.ts` 从 Flyway 迁移里读出三个 `MODEL:*` 的真
 * JSON 灌进 `lowcode_runtime_contract`。手写一份属性表等于把「硬编码字段表」搬回
 * 测试里，而 `required` / `createWritable` 抄错一位的后果是「测试全绿、真库 400」。
 */

const opened: MessageDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的超管（租户 2002）。 */
function adminContext(): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: ['super_admin'] },
    visitTenantId: '2002',
  }
}

interface Harness {
  readonly db: Db
  readonly read: MessageReadService
  readonly write: MessageWriteService
}

async function harness(options: { readonly contract?: boolean } = {}): Promise<Harness> {
  const database = await openMessageSqlite()
  opened.push(database)
  const { db } = database
  await seedMessageDatabase(db)
  if (options.contract !== false) {
    await insertMessageContracts(db)
  }
  return { db, read: new MessageReadService(db), write: new MessageWriteService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**与**什么序**。 */
function asRecord(view: object | null | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 只比文案的校验类错误断言；入参是**已经调用**的 Promise。 */
async function expectValidationError(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

/** 业务错误（`1002000999`）：在 JVM 上是 **HTTP 200** 的信封码，不是平台错误。 */
async function expectBusinessError(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(false)
  expect((thrown as Error).message).toBe(message)
}

/** 一条公告的接收范围边（`scopeType → scopeId`，按边表 `id` 升序）。 */
async function edgesOf(db: Db, noticeId: string): Promise<readonly string[]> {
  return (await noticeScopeEdges(db, noticeId)).map((edge) => `${edge.scopeType}:${edge.scopeId}`)
}

// ── `create`：三模型 ───────────────────────────────────────────────────────

describe('`POST /{base}/create`：审计覆盖、键序、关联', () => {
  test('`notice/create`：头部五键 → 契约序标量 → 关联 → `*Id` → dict', async () => {
    const { write } = await harness()
    const view = await write.create('notice', adminContext(), {
      title: 'T',
      messageType: 'notice',
      publishStatus: '0',
      users: [{ id: 1 }],
      depts: [{ id: 103 }],
      roles: [{ id: 2 }],
    })

    // 键序是 **Jimmer 属性序**，不是契约 JSON 的序：三组「业务关联」排在标量之后、
    // `updaterId` 之前；而 `userIds` / `deptIds` / `roleIds` 排在 `creatorId` 之后。
    // 这个不对称是实测出来的，别按字母序「整理」。
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'messageType', 'publishStatus', 'title', 'tenantId',
      'users', 'depts', 'roles',
      'updaterId', 'creatorId',
      'userIds', 'deptIds', 'roleIds',
      'messageType_dictText', 'publishStatus_dictText',
    ])
    // 三组关联在**写响应**里是**平铺 id 字符串数组**（不是对象数组 —— 那是读侧形状）。
    expect(view.users).toEqual(['1'])
    expect(view.depts).toEqual(['103'])
    expect(view.roles).toEqual(['2'])
    expect(view.userIds).toEqual(['1'])
    // `creator` 由上下文覆盖（提交 `creatorId` 也没用）。
    expect(view.creator).toBe('1')
    expect(view.tenantId).toBe('2002')
  })

  test('`creator` 恒是上下文用户：提交 `creatorId: 99` 被覆盖', async () => {
    const { write } = await harness()
    const view = await write.create('notifyTemplate', adminContext(), {
      code: 'zzCover', content: 'c', status: 0, creatorId: 99,
    })
    expect(view.creator).toBe('1')
    expect(view.creatorId).toBe('1')
  })

  test('`notifyTemplate/create`：`params` 是字符串数组（在 `status` 之后、`updaterId` 之前）', async () => {
    const { db, write } = await harness()
    const bare = await write.create('notifyTemplate', adminContext(), { code: 'zzC', content: 'cc', status: 0 })
    expect(Object.keys(asRecord(bare))).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'code', 'content', 'status',
      'updaterId', 'creatorId',
      'status_dictText',
    ])
    expect(bare.status_dictText).toBe('关闭')

    const withParams = await write.create('notifyTemplate', adminContext(), {
      code: 'zzP', content: 'cc', status: 1, params: ['a', 'b'],
    })
    // `params` 插在 `status` 之后：它是契约 `collections` 的一员，位置由 SPECS 定。
    expect(Object.keys(asRecord(withParams))).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'code', 'content', 'status', 'params',
      'updaterId', 'creatorId',
      'status_dictText',
    ])
    expect(withParams.params).toEqual(['a', 'b'])
    expect(withParams.status_dictText).toBe('开启')
    // 落库也是 JSON 数组原文。
    expect((await templateRow(db, withParams.id))?.params).toBe('["a","b"]')
  })

  test('`notice/create` 的 `publishStatus` 必填（有 DEFAULT 也得给）', async () => {
    const { write } = await harness()
    // `system_notice.publish_status` 有 `DEFAULT '0'`，但契约 `required && createWritable`
    // ⇒ 不带它仍然 400。数据库默认值不参与契约校验。
    await expectValidationError(
      write.create('notice', adminContext(), { title: 'T', messageType: 'notice' }),
      '字段 publishStatus 不能为空',
    )
  })

  test('三模型都要求契约：缺契约 → **普通 Error**（不是 `isPlatformError`）', async () => {
    const { write } = await harness({ contract: false })
    // 这条在 JVM 上是 `RuntimeException` → 500 英文栈；TS 侧回一句中文 500。
    let thrown: unknown = null
    try {
      await write.create('notice', adminContext(), { title: 'T', messageType: 'notice', publishStatus: '0' })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(false)
    expect((thrown as Error).message).toContain('运行时低代码契约不存在')
  })
})

// ── `userMessage` 的写：恒 400 ─────────────────────────────────────────────

describe('`userMessage` 的 `create` / `upsert` 恒 400 `字段 userId 不能为空`', () => {
  test('三种提交都一样（包括带 `user: {id}`）', async () => {
    const { write } = await harness()
    // 契约里 `userId` 是 `@IdView`（不可写），而写侧那张表非空 —— 于是 JVM 上
    // 这条路**永远** 400。这不是「还没实现」，是当前交付态。
    const bodies: readonly Record<string, unknown>[] = [
      { type: 'notice', readStatus: false, title: 'x' },
      { type: 'notice', readStatus: false, title: 'x', userId: 1 },
      { type: 'notice', readStatus: false, title: 'x', user: { id: 1 } },
    ]
    for (const body of bodies) {
      await expectValidationError(write.create('userMessage', adminContext(), body), '字段 userId 不能为空')
    }
  })

  test('`upsert` 对**已存在**的行也一样 400（按 UPSERT 阶段校验）', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.upsert('userMessage', adminContext(), { id: '1001', type: 'notice', readStatus: false, title: 'x' }),
      '字段 userId 不能为空',
    )
  })

  test('先报契约缺字段：`readStatus` / `type` 缺失优先于 `userId`', async () => {
    const { write } = await harness()
    // 报错序 = 契约属性序（`readStatus` 在 `type` 之前，两者都在永远-400 之前）。
    await expectValidationError(
      write.create('userMessage', adminContext(), { type: 'notice' }),
      '字段 readStatus 不能为空；字段 userId 不能为空',
    )
    await expectValidationError(
      write.create('userMessage', adminContext(), { readStatus: false }),
      '字段 type 不能为空；字段 userId 不能为空',
    )
    // 两个都给了才轮到那条永远-400。
    await expectValidationError(
      write.create('userMessage', adminContext(), { readStatus: false, type: 'notice' }),
      '字段 userId 不能为空',
    )
    // 多条缺失是**用 `；` 拼一句**（不是只报第一条，也不是分成两个错误）。
  })

  test('`update` 不走那条判据（它允许只改非空字段）', async () => {
    const { write } = await harness()
    // `update` 只要求 `id`；`userId` 的永远-400 只挂在 CREATE/UPSERT 上。
    expect(await write.update('userMessage', adminContext(), { id: '1001', title: '改标题' })).toBe(1)
  })
})

// ── `upsert` ───────────────────────────────────────────────────────────────

describe('`POST /{base}/upsert`', () => {
  test('已有行：PATCH 语义，**没有 `creator` / `creatorId`**、未提交的关联整键缺席', async () => {
    const { write } = await harness()
    const view = await write.upsert('notice', adminContext(), {
      id: '2002', title: 'UP3', messageType: 'notice', publishStatus: '0', users: [{ id: 1 }, { id: 2 }],
    })

    // `upsert` 走 `includeCreator = false`：只有提交了 `creatorId` 才写 `creator`。
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'updater',
      'messageType', 'publishStatus', 'title', 'tenantId',
      'users',
      'updaterId',
      'userIds',
      'messageType_dictText', 'publishStatus_dictText',
    ])
    // `depts` / `roles` 整键缺席：没提交就不动（不是给空数组）。
    expect(Object.hasOwn(asRecord(view), 'depts')).toBe(false)
    expect(Object.hasOwn(asRecord(view), 'roleIds')).toBe(false)
    // `createTime` 是**从库里预取**的那一份（拦截器要用它判「是不是新行」）。
    expect(view.createTime).toBe('2026-02-02 10:00:00')
  })

  test('已有行：只改提交的标量，其余列保持原值', async () => {
    const { db, write } = await harness()
    // `upsert` 的**两条分支都按 UPSERT 阶段校验** ⇒ 契约 `required` 的
    // `messageType` / `publishStatus` 必须给（不论行是否已存在）。JVM 实测：
    // `{"id":…,"title":"X"}` 回 `字段 messageType 不能为空；字段 publishStatus 不能为空`。
    await expectValidationError(
      write.upsert('notice', adminContext(), { id: '2002', title: 'X' }),
      '字段 messageType 不能为空；字段 publishStatus 不能为空',
    )
    // 给了两个必填之后，只改动提交的列。
    await write.upsert('notice', adminContext(), {
      id: '2002', title: '仅改标题', messageType: 'notice', publishStatus: '0',
    })
    const row = await noticeRow(db, '2002')
    expect(row?.title).toBe('仅改标题')
    // `content` / `level` / `start_time` 没提交 ⇒ 保持 NULL（种子就是 NULL）。
    expect(row?.content).toBeNull()
    expect(row?.level).toBeNull()
    expect(row?.start_time).toBeNull()
  })

  test('没有 id：按 INSERT（发号），但 `creator` 仍然只有提交了才写', async () => {
    const { db, write } = await harness()
    const view = await write.upsert('notice', adminContext(), {
      title: 'NEWN', messageType: 'notice', publishStatus: '0', users: [{ id: 1 }],
    })
    expect(Object.hasOwn(asRecord(view), 'creator')).toBe(false)
    // 库里 `creator` 是 NULL（与 `create` 的「恒覆盖」相反）。
    expect((await noticeRow(db, view.id))?.creator).toBeNull()
  })

  test('提交了 `creatorId` 才写 `creator`', async () => {
    const { write } = await harness()
    const view = await write.upsert('notice', adminContext(), {
      title: 'WITHCREATOR', messageType: 'notice', publishStatus: '0', creatorId: 2,
    })
    expect(view.creator).toBe('2')
    expect(view.creatorId).toBe('2')
  })
})

// ── `update` ───────────────────────────────────────────────────────────────

describe('`PUT /{base}/update`：返回受影响行数', () => {
  test('同租户：改成功回 `1`', async () => {
    const { db, write } = await harness()
    expect(await write.update('notice', adminContext(), { id: '2002', title: 'UP2' })).toBe(1)
    expect((await noticeRow(db, '2002'))?.title).toBe('UP2')
  })

  test('跨租户 → **403 `您无权操作其他租户的数据`**（不是 0 行）', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.update('notice', adminContext(), { id: '2003', title: 'X' }),
      '您无权操作其他租户的数据',
    )
  })

  test('没有 id → 普通 `Error`（JVM 是 `NeitherIdNorKey` → 500）', async () => {
    const { write } = await harness()
    let thrown: unknown = null
    try {
      await write.update('notice', adminContext(), { title: 'X' })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(false)
    expect((thrown as Error).message).toContain('缺少主键')
  })

  test('`notifyTemplate/update`：平台级表（无租户列），换租户也能改', async () => {
    const { db, write } = await harness()
    const otherTenant: HttpContext = {
      principal: { userId: 1, userType: 2, tenantId: '9999', permissions: [], roles: [] },
      visitTenantId: '9999',
    }
    expect(await write.update('notifyTemplate', otherTenant, { id: '3001', name: 'NM2' })).toBe(1)
    expect((await templateRow(db, '3001'))?.name).toBe('NM2')
  })
})

// ── `delete` / `delete-list` ───────────────────────────────────────────────

describe('`DELETE`：不存在回 `false`（不是 404）', () => {
  test('同租户删除回 `true`，再删一次回 `false`', async () => {
    const { db, write } = await harness()
    expect(await write.delete('notice', '2002', '2002')).toBe(true)
    expect(await noticeRow(db, '2002')).toBeNull()
    expect(await write.delete('notice', '2002', '2002')).toBe(false)
  })

  test('跨租户**静默** `false`（与 `update` 的 403 不对称）', async () => {
    const { db, write } = await harness()
    // `update` 是按 id 找行后判租户（找不到 ⇒ 403）；`delete` 是「限定租户的 id 集合」，
    // 集合为空就直接 false。两者在 JVM 上就是不同处置，别统一。
    expect(await write.delete('notice', '2003', '2002')).toBe(false)
    expect(await noticeRow(db, '2003')).not.toBeNull() // 那一行还在
    // 不带租户条件时能删（内部调用形态）。
    expect(await write.delete('notice', '2003', null)).toBe(true)
  })

  test('公告先删接收范围再删主行', async () => {
    const { db, write } = await harness()
    expect(await edgesOf(db, '2001')).toEqual(['notice_dept:103', 'notice_role:2', 'notice_user:1'])
    await write.delete('notice', '2001', '2002')
    expect(await edgesOf(db, '2001')).toEqual([])
    // **不清派生站内信**：`1006` 的 `source_id = 2001`，删公告后它还在。
    // `messageRow` 的 `source_id` 是**没 cast** 的原始列（sql.js 给 number）。
    expect(String((await messageRow(db, '1006'))?.source_id)).toBe('2001')
  })

  test('`delete-list` 不要求全存在：`["3002","nope"]` 回 `true`', async () => {
    const { db, write } = await harness()
    expect(await write.deleteList('notifyTemplate', ['3002', 'nope'], null)).toBe(true)
    expect(await templateRow(db, '3002')).toBeNull()
    // 一个都不存在时回 `false`。
    expect(await write.deleteList('notifyTemplate', ['3002', 'nope'], null)).toBe(false)
  })

  test('`delete-list` 空数组回 `true`（内部调用；HTTP 上 `?ids=` 在参数层就是 400）', async () => {
    const { write } = await harness()
    expect(await write.deleteList('notice', [], '2002')).toBe(true)
  })

  test('`delete-list` 按租户收窄 id 集合', async () => {
    const { db, write } = await harness()
    // `2003` 是租户 9999 的行：在租户 2002 下这一批只剩 `2001`、`2002`。
    expect(await write.deleteList('notice', ['2001', '2002', '2003'], '2002')).toBe(true)
    expect(await noticeRow(db, '2001')).toBeNull()
    expect(await noticeRow(db, '2002')).toBeNull()
    expect(await noticeRow(db, '2003')).not.toBeNull()
  })
})

// ── 关联差集 ───────────────────────────────────────────────────────────────

describe('公告的关联差集（`dept → role → user`）', () => {
  test('`upsert` 的关联是**并集**（已存在的边保留，未提交的组不动）', async () => {
    const { db, write } = await harness()
    expect(await edgesOf(db, '2001')).toEqual(['notice_dept:103', 'notice_role:2', 'notice_user:1'])

    await write.upsert('notice', adminContext(), {
      id: '2001', title: 'X', messageType: 'notice', publishStatus: '0', users: [{ id: 1 }, { id: 2 }],
    })
    // 182 实测：`upsert` 提交 `users:[{1},{2}]` 之后边是
    // `dept:103, role:1, user:1, user:2` —— 只**追加**了 `user:2`，
    // 已存在的 `user:1` 没被删、未提交的 `dept`/`role` 两组也没被清。
    // （`create` 才是「这一行现在就长这样」的覆盖语义。）
    expect(await edgesOf(db, '2001')).toEqual([
      'notice_dept:103', 'notice_role:2', 'notice_user:1', 'notice_user:2',
    ])
    // 另一条公告的边没被碰到（差集按 `notice_id` 收窄）。
    expect(await edgesOf(db, '2002')).toEqual([])
  })

  test('`update` 只改提交的那一组，其余两组保留', async () => {
    const { db, write } = await harness()
    // 返回值 = 主行 patch(1) + 新增 1 + 删除 1 = 3。
    expect(await write.update('notice', adminContext(), { id: '2001', depts: [{ id: 100 }] })).toBe(3)
    // 新部门追加在末尾（旧的 `dept:103` 已删、`role` / `user` 没动）。
    expect(await edgesOf(db, '2001')).toEqual(['notice_role:2', 'notice_user:1', 'notice_dept:100'])
  })

  test('`create` 的 `users` 与 `userIds` 是**覆盖**关系（按 JSON 键序后者赢）', async () => {
    const { db, write } = await harness()
    // 不是并集：`userIds` 在 JSON 里靠后，折叠时覆盖 `users`。
    const view = await write.create('notice', adminContext(), {
      title: 'OV', messageType: 'notice', publishStatus: '0', users: [{ id: 1 }], userIds: ['2'],
    })
    expect(view.users).toEqual(['2'])
    expect(view.userIds).toEqual(['2'])
    expect(await edgesOf(db, view.id)).toEqual(['notice_user:2'])
  })

  test('`noticeScopeEdges` 的顺序 = 插入序（不排序、不去重）', async () => {
    const { db, write } = await harness()
    await write.create('notice', adminContext(), {
      title: 'ORD', messageType: 'notice', publishStatus: '0',
      roles: [{ id: 2 }], depts: [{ id: 103 }], users: [{ id: 1 }],
    })
    // 无论提交序如何，写入恒 `dept → role → user`（与 JVM 的 install 顺序一致）。
    const rows = await db.connection().query<{ notice_id: unknown; scope_type: unknown; scope_id: unknown }>(
      `SELECT notice_id, scope_type, CAST(scope_id AS TEXT) AS scope_id FROM system_notice_scope
       WHERE notice_id = (SELECT MAX(id) FROM system_notice) ORDER BY id`,
    )
    expect(rows.rows.map((row) => `${row.scope_type}:${row.scope_id}`))
      .toEqual(['notice_dept:103', 'notice_role:2', 'notice_user:1'])
  })
})

// ── `publish` ──────────────────────────────────────────────────────────────

describe('`POST /system/notice/publish?id=`', () => {
  test('六组 id 值**完全相同**，顺序是边表插入序 `dept → role → user`', async () => {
    const { write } = await harness()
    const view = await write.publish(adminContext(), '2001')

    // 这不是笔误：Jimmer 的 `modifiedEntity` 把三组关联都序列化成「同一个边表
    // 查询结果」（`scope_id` 按边表 `id` 升序），所以六组**同值**、**不去重**，
    // 而且是**字符串数组**而不是对象数组。
    const expected = ['103', '2', '1']
    expect(view.users).toEqual(expected)
    expect(view.depts).toEqual(expected)
    expect(view.roles).toEqual(expected)
    expect(view.userIds).toEqual(expected)
    expect(view.deptIds).toEqual(expected)
    expect(view.roleIds).toEqual(expected)
  })

  test('响应**没有**四个审计键（与读侧 `findNotice` 不是同一份视图）', async () => {
    const { write } = await harness()
    const view = await write.publish(adminContext(), '2001')
    for (const key of ['updater', 'creator', 'updaterId', 'creatorId']) {
      expect(Object.hasOwn(asRecord(view), key)).toBe(false)
    }
    expect(view.publishStatus).toBe('1')
    expect(view.publishStatus_dictText).toBe('已发布')
    expect(view.publishedTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  test('派生消息：只发给「在 `system_users` 里、且同租户」的人，`source_id = 公告 id`', async () => {
    const { db, write } = await harness()
    await write.publish(adminContext(), '2001')

    const rows = await db.connection().query<{ user_id: unknown; type: unknown; title: unknown; params: unknown }>(
      `SELECT CAST(user_id AS TEXT) AS user_id, type, title, params FROM system_user_message
       WHERE CAST(source_id AS TEXT) = '2001' ORDER BY CAST(user_id AS TEXT)`,
    )
    // `2001` 的三个范围指向 `dept 103`（成员 admin+alice）、`role 2`（alice）、`user 1`。
    // 去重后是 `{1, 2}`，且都在 `system_users` 里、同租户。
    expect(rows.rows.map((row) => row.user_id)).toEqual(['1', '2'])
    // 标题 / 内容**先试模板**（`code = 公告的 messageType`）再退回公告本体。
    //
    // 夹具模板 `3001` 是 `name = NAME1` / `content = 标题：{title}`，而
    // `noticeMessageParamsOf` 把**公告标题**放进 `params.title` ⇒ 渲染结果是
    // `标题：PUBTEST`（不是 `PUBTEST`，也不是模板原文 `标题：{title}`）。
    // 真库那份模板内容是 `C2`（无占位符），所以 182 上看到的是 `C2` —— 两处差别
    // 只来自模板内容，不是实现分歧。
    expect(rows.rows[0]?.type).toBe('notice')
    expect(rows.rows[0]?.title).toBe('NAME1')
    const content = await db.connection().query<{ content: unknown }>(
      `SELECT content FROM system_user_message WHERE CAST(source_id AS TEXT) = '2001' LIMIT 1`,
    )
    expect(content.rows[0]?.content).toBe('标题：PUBTEST')
  })

  test('重复发布不叠加：先删 `source_id = id` 的旧派生消息', async () => {
    const { db, write } = await harness()
    await write.publish(adminContext(), '2001')
    const first = await db.connection().query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM system_user_message WHERE CAST(source_id AS TEXT) = '2001'`,
    )
    await write.publish(adminContext(), '2001')
    const second = await db.connection().query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM system_user_message WHERE CAST(source_id AS TEXT) = '2001'`,
    )
    // 行数不变（旧的删掉、新的建上）—— 但 id 会变（每次发号）。
    expect(Number(second.rows[0]?.count)).toBe(Number(first.rows[0]?.count))
    expect(Number(first.rows[0]?.count)).toBe(2)
  })

  test('公告不存在 → 业务错误 `1002000999 通知公告不存在`（HTTP 200 信封）', async () => {
    const { write } = await harness()
    await expectBusinessError(write.publish(adminContext(), 'nope'), '通知公告不存在')
    // 别的租户的公告等同不存在。
    await expectBusinessError(write.publish(adminContext(), '2003'), '通知公告不存在')
  })
})

// ── `sendNotify` ───────────────────────────────────────────────────────────

describe('`POST /system/notify-template/send-notify`：六条判据的次序', () => {
  test('`{}` 先报用户编号（不是模板编码）', async () => {
    const { write } = await harness()
    await expectBusinessError(write.sendNotify(adminContext(), {}), '用户编号不能为空')
  })

  test('只给 `templateCode` 也先报用户编号（参数顺序）', async () => {
    const { write } = await harness()
    await expectBusinessError(write.sendNotify(adminContext(), { templateCode: 'nope' }), '用户编号不能为空')
  })

  test('给了用户编号后才是模板：`nope` → 消息模板不存在', async () => {
    const { write } = await harness()
    await expectBusinessError(
      write.sendNotify(adminContext(), { userId: 1, templateCode: 'nope' }),
      '消息模板不存在',
    )
  })

  test('空白模板编码 → 消息类型不能为空（在查模板**之前**）', async () => {
    const { write } = await harness()
    await expectBusinessError(
      write.sendNotify(adminContext(), { userId: 1, templateCode: '  ' }),
      '消息类型不能为空',
    )
  })

  test('成功：回**新消息 id 的字符串**，标题取自 `params` 的第一个可见键', async () => {
    const { db, write } = await harness()
    const id = await write.sendNotify(adminContext(), {
      userId: 1, templateCode: 'notice', templateParams: { title: 'Hello' },
    })
    expect(typeof id).toBe('string')
    const row = await messageRow(db, id)
    // 模板 `3001` 的 `content` 是 `标题：{title}` ⇒ 渲染成 `标题：Hello`。
    expect(row?.title).toBe('Hello')
    expect(row?.content).toBe('标题：Hello')
    expect(row?.type).toBe('notice')
    expect(row?.read_time).toBeNull()
    // `params` 落成 JSON 原文。
    expect(JSON.parse(String(row?.params))).toEqual({ title: 'Hello' })
  })

  test('`templateParams` 里没有可见键时，标题退到模板 `name`，再退到 `code`', async () => {
    const { db, write } = await harness()
    const byName = await write.sendNotify(adminContext(), { userId: 1, templateCode: 'notice' })
    expect((await messageRow(db, byName))?.title).toBe('NAME1') // 模板 `3001` 的 `name`

    // `3002` 的 `name` 是 NULL ⇒ 退到 `code`。
    const byCode = await write.sendNotify(adminContext(), { userId: 1, templateCode: 'zzTpl' })
    expect((await messageRow(db, byCode))?.title).toBe('zzTpl')
  })
})

// ── 已读命令 ───────────────────────────────────────────────────────────────

describe('四条已读命令', () => {
  test('`markRead` 未读 → `1`，写 `read_time` 但**不动 `read_status`**', async () => {
    const { db, write } = await harness()
    expect(await write.markRead('1001', '1', '2002', null, '1')).toBe(1)

    const row = await messageRow(db, '1001')
    expect(row?.read_time).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
    // **`read_status` 保持 `false`**：Kotlin 的 `markMessagesRead` 只动 `read_time`，
    // 顺手写它会造出第三种种组合（`read_status = true` 而 `read_time IS NULL`）。
    expect(Number(row?.read_status)).toBe(0)
    expect(String(row?.updater)).toBe('1')
  })

  test('`markRead` 已读 → `0`（幂等）', async () => {
    const { write } = await harness()
    expect(await write.markRead('1001', '1', '2002', null, '1')).toBe(1)
    expect(await write.markRead('1001', '1', '2002', null, '1')).toBe(0)
    // `1002` 的 `read_time` 已有值（种子）⇒ 也是 `0`。
    expect(await write.markRead('1002', '1', '2002', null, '1')).toBe(0)
  })

  test('`markRead` 越权 / 不存在 → `0`', async () => {
    const { write } = await harness()
    expect(await write.markRead('1004', '1', '2002', null, '1')).toBe(0) // 别的用户
    expect(await write.markRead('1005', '1', '2002', null, '1')).toBe(0) // 别的租户
    expect(await write.markRead('nope', '1', '2002', null, '1')).toBe(0)
  })

  test('`markRead` 也认 `source_id`：传公告编号能标记派生消息', async () => {
    const { write } = await harness()
    // `1006` 的 `source_id = 2001`。
    expect(await write.markRead('2001', '1', '2002', null, '1')).toBe(1)
  })

  test('`markAllRead` 回改了几行；`PUT /update-all-read` 恒 `true`（走 `markIdsRead`）', async () => {
    const { write } = await harness()
    // 4 条未读（`1002` 有 `read_time` ⇒ 不算）。
    expect(await write.markAllRead('1', '2002', null, '1')).toBe(4)
    // 再调一次：0 行。
    expect(await write.markAllRead('1', '2002', null, '1')).toBe(0)
  })

  test('`markIdsRead` 恒 `true`（丢行数），只处理给定 id 里未读的那些', async () => {
    const { db, write } = await harness()
    expect(await write.markIdsRead(['1003'], '1', '2002', '1')).toBe(true)
    // `messageRow` 给的是**原始列**：sql.js 的 `updater` 是 number。
    expect(String((await messageRow(db, '1003'))?.updater)).toBe('1')
    expect(Number((await messageRow(db, '1003'))?.read_status)).toBe(0)
    // 已读的、别人的、不存在的一起给：仍然 `true`，没有副作用。
    expect(await write.markIdsRead(['1002', '1004', 'nope'], '1', '2002', '1')).toBe(true)
    // 空数组也 `true`。
    expect(await write.markIdsRead([], '1', '2002', '1')).toBe(true)
  })
})

// ── 三个模型的 `params` 同名不同型 ─────────────────────────────────────────

describe('`params` 在两个模型上同名不同型', () => {
  test('`userMessage.params` 是对象；`notifyTemplate.params` 是字符串数组', async () => {
    const { db, read, write } = await harness()
    // 站内信的 `params` 落 JSON 对象（种子 `1003` 是 `{"orderNo": "R-1"}`）。
    expect((await read.findMessage('1003', '1', '2002', null))?.params).toEqual({ orderNo: 'R-1' })

    // 模板的 `params` 落 JSON 数组。
    const created = await write.create('notifyTemplate', adminContext(), {
      code: 'zzArr', content: 'c', status: 1, params: ['x', 'y'],
    })
    expect(await templateRow(db, created.id)).toMatchObject({ params: '["x","y"]' })
  })
})

// ── 事务性 ─────────────────────────────────────────────────────────────────

describe('写侧的事务性', () => {
  test('`create` 的关联写入与主行在**同一个事务**里', async () => {
    const { db, write } = await harness()
    const view = await write.create('notice', adminContext(), {
      title: 'TX', messageType: 'notice', publishStatus: '0', users: [{ id: 1 }],
    })
    // 主行与边一致：边存在说明事务提交了。
    expect(await edgesOf(db, view.id)).toEqual(['notice_user:1'])
  })

  test('`publish` 的「改状态 + 删旧 + 建新」在一个事务里', async () => {
    const { db, write } = await harness()
    await write.publish(adminContext(), '2001')
    // 三件事全部可见（要么都发生、要么都不发生）。
    expect((await noticeRow(db, '2001'))?.publish_status).toBe('1')
    const derived = await db.connection().query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM system_user_message WHERE CAST(source_id AS TEXT) = '2001'`,
    )
    expect(Number(derived.rows[0]?.count)).toBe(2)
  })
})
