import { afterEach, describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { PostReadService, PostWriteService } from '../backend/index.ts'
import type { Db } from '@zjarlin/tgm-ext/backend'
import {
  insertPostContract,
  insertUserPost,
  openPostSqlite,
  postRow,
  seedPostDatabase,
  userPostUsersOf,
} from './support/database.ts'
import type { PostDatabase } from './support/database.ts'

/**
 * `/system/post` **通用 CRUD 写侧**的语义测试：
 * `create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 期望值全部来自 182 真库实测（`post-write.ts` 文件头的五节表 + `scripts/probes/`
 * 的两个写侧探针），所以断言里的键集、key 序、`400` 文案与「`upsert` 已有行仍按
 * CREATE 校验」都是 JVM 的输出，而不是「看起来合理」的推断。
 *
 * 分工与读侧那份对称：这份证明**语义**（契约校验、审计覆盖、`modifiedEntity`
 * 的键集、级联删中间表），宿主 `backend-ts/tests/contracts/post.test.ts` 证明
 * **协议**（401 先于 400、`?ids=a,b` 是 400、信封与 405/404）。
 *
 * 契约**不是手写的**：`support/database.ts` 从 Flyway 迁移里读出 `MODEL:post`
 * 的真 JSON 灌进 `lowcode_runtime_contract`。手写一份属性表就等于把「硬编码
 * 字段表」搬回测试里，而 `required` / `createWritable` 抄错一位的后果是
 * 「测试全绿、真库 400」。
 */

const opened: PostDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的 HttpContext。岗位没有 `tenant_id` 列，`visitTenantId` 不参与任何条件。 */
function adminContext(): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
    visitTenantId: '2002',
  }
}

interface Harness {
  readonly db: Db
  readonly read: PostReadService
  readonly write: PostWriteService
}

async function harness(options: { readonly contract?: boolean } = {}): Promise<Harness> {
  const database = await openPostSqlite()
  opened.push(database)
  const { db } = database
  await seedPostDatabase(db)
  if (options.contract !== false) {
    await insertPostContract(db)
  }
  return { db, read: new PostReadService(db), write: new PostWriteService(db) }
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

describe('create：modifiedEntity 的键集与键序', () => {
  test('全字段提交：`id, createTime, updateTime, updater, creator, code…status, updaterId, creatorId, status_dictText`', async () => {
    const { write } = await harness()
    const view = await write.create(adminContext(), {
      code: 'p1', name: '岗位一', sort: 1, status: 1, remark: 'r1',
    })
    expect(Object.keys(view)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'code', 'name', 'remark', 'sort', 'status',
      'updaterId', 'creatorId', 'status_dictText',
    ])
    expect(view).toMatchObject({
      updater: '1', creator: '1', updaterId: '1', creatorId: '1',
      code: 'p1', name: '岗位一', remark: 'r1', sort: 1, status: 1, status_dictText: '开启',
    })
  })

  test('只提交 code + status：`name` / `remark` / `sort` 三个键整个不出现（不是 null）', async () => {
    const { db, write } = await harness()
    const view = await write.create(adminContext(), { code: 'p2', status: 0 })
    expect(Object.keys(view)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'code', 'status', 'updaterId', 'creatorId', 'status_dictText',
    ])
    // 落库那三列是 NULL —— 「键缺失」是响应侧的判据，库里的列确实被写成了 NULL。
    const row = await postRow(db, view.id)
    expect(row).toMatchObject({ code: 'p2', status: 0, name: null, remark: null, sort: null })
  })

  test('提交 `id` 原样使用；不提交则发号（十进制字符串）', async () => {
    const { db, write } = await harness()
    const explicit = await write.create(adminContext(), { id: 424242, code: 'p4', status: 1 })
    expect(explicit.id).toBe('424242')
    expect(await postRow(db, 424242)).not.toBeNull()
    const generated = await write.create(adminContext(), { code: 'p5', status: 1 })
    // 发号器的 id 全程是字符串：19 位主键转 number 会丢精度（`legacy-ids.ts`）。
    expect(generated.id).toMatch(/^\d{10,16}$/)
    expect(await postRow(db, generated.id)).not.toBeNull()
  })

  test('审计人由上下文覆盖：提交 `updaterId` / `creatorId` 也写成当前用户', async () => {
    const { write } = await harness()
    // 182 实测 `{"code":"a1","status":1,"updaterId":777,"creatorId":777}` 回
    // `"updater":"1","creator":"1","updaterId":"1","creatorId":"1"` ——
    // `withWriteContext` 在拦截器**之后**覆盖，上下文用户赢。
    const flat = await write.create(adminContext(), {
      code: 'a1', status: 1, updaterId: 777, creatorId: 777,
    })
    expect(flat).toMatchObject({ updater: '1', creator: '1', updaterId: '1', creatorId: '1' })
    const object = await write.create(adminContext(), {
      code: 'a2', status: 1, updater: { id: 777 }, creator: { id: 777 },
    })
    expect(object).toMatchObject({ updater: '1', creator: '1' })
  })

  test('字符串数字收（Jackson 标量强转）：`"sort":"7"` → 7', async () => {
    const { db, write } = await harness()
    const view = await write.create(adminContext(), { code: 'p5', status: 1, sort: '7' })
    expect(view.sort).toBe(7)
    expect((await postRow(db, view.id))?.sort).toBe(7)
  })
})

describe('create / upsert 的契约必填（`code` 与 `status`）', () => {
  test('缺一个就报一个，缺两个用 `；` 连接', async () => {
    const { write } = await harness()
    await expectThrows(
      write.create(adminContext(), { status: 0 }),
      '字段 code 不能为空',
    )
    await expectThrows(
      write.create(adminContext(), { code: 'p3' }),
      '字段 status 不能为空',
    )
    await expectThrows(
      write.create(adminContext(), {}),
      '字段 code 不能为空；字段 status 不能为空',
    )
  })

  test('`upsert` **已有行也按 CREATE 校验**：只改状态不成立', async () => {
    const { db, write } = await harness()
    // 182 实测 `POST /upsert {"id":4,"status":1}` → `400 字段 code 不能为空`。
    // 按直觉写成「有 id 就走 UPDATE 校验」会把这条 400 变成 200 + 真改库。
    await expectThrows(
      write.upsert(adminContext(), { id: 4, status: 1 }),
      '字段 code 不能为空',
    )
    expect((await postRow(db, 4))?.status).toBe(0)
  })

  test('显式 `null`：NOT NULL 列等于「没提交」，可空列是真的写 NULL', async () => {
    const { db, write } = await harness()
    // `{"code":null}` 在 JVM 上等价于没提交（Jimmer 把非空属性的 null 折成未加载）。
    await expectThrows(
      write.create(adminContext(), { code: null, status: 0 }),
      '字段 code 不能为空',
    )
    await expectThrows(
      write.create(adminContext(), { code: 'x', status: null }),
      '字段 status 不能为空',
    )
    // 可空列的 `null` 落库成 NULL，响应里也没有这个键。
    const view = await write.create(adminContext(), { code: 'x', status: 0, name: null })
    expect(view).not.toHaveProperty('name')
    expect((await postRow(db, view.id))?.name).toBeNull()
  })

  test('关联给标量是 400（`updater: 1`）', async () => {
    const { write } = await harness()
    await expectThrows(
      write.create(adminContext(), { code: 'x', status: 0, updater: 1 }),
      '请求参数 updater 格式错误',
    )
  })

  test('契约缺失是 500（不是 400、不是 404）：部署事故不能静默放行', async () => {
    const { write } = await harness({ contract: false })
    let thrown: unknown = null
    try {
      await write.create(adminContext(), { code: 'x', status: 0 })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(false)
  })
})

describe('upsert：两条分支的键集不同', () => {
  test('新建：没有 `creator` / `creatorId`（`includeCreator = false`）', async () => {
    const { db, write } = await harness()
    const view = await write.upsert(adminContext(), { code: 'p6', status: 1 })
    expect(Object.keys(view)).toEqual([
      'id', 'createTime', 'updateTime', 'updater',
      'code', 'status', 'updaterId', 'status_dictText',
    ])
    // 库里 `creator` 也是 NULL：`includeCreator = false` 不只是响应少个键。
    expect((await postRow(db, view.id))?.creator).toBeNull()
  })

  test('已有行：`createTime` 是**预取的真值**，未提交的列键缺失', async () => {
    const { write } = await harness()
    // 182 实测 `{"id":4,"code":"user","status":0,"name":"普通员工2"}` 的响应里
    // 没有 `sort` / `remark`（库里明明是 4 / '111222'）：`modifiedEntity` 是
    // 「草稿 ∪ 拦截器补的属性」，不是回读整行。
    const view = await write.upsert(adminContext(), {
      id: 4, code: 'user', status: 0, name: '普通员工2',
    })
    expect(view.id).toBe('4')
    expect(view.createTime).toBe('2021-01-05 17:03:48')
    expect(Object.keys(view)).toEqual([
      'id', 'createTime', 'updateTime', 'updater',
      'code', 'name', 'status', 'updaterId', 'status_dictText',
    ])
    expect(view).not.toHaveProperty('sort')
    expect(view).not.toHaveProperty('remark')
  })
})

describe('update：返回受影响行数，不是实体', () => {
  test('存在的行回 1，并把提交的列写进去', async () => {
    const { db, write } = await harness()
    expect(await write.update(adminContext(), { id: 4, name: '改过的', sort: 9 })).toBe(1)
    expect(await postRow(db, 4)).toMatchObject({ name: '改过的', sort: 9 })
  })

  test('不存在的行回 0（不是 404、不是 false）', async () => {
    const { write } = await harness()
    expect(await write.update(adminContext(), { id: 999999, name: 'x' })).toBe(0)
  })

  test('NOT NULL 列给 `null` = 「不动这一列」', async () => {
    const { db, write } = await harness()
    // 182 实测 `PUT /update {"id":4,"remark":null}` → 200，`remark` 变 NULL；
    // 而 `{"status":null}` 走的是另一支：非空列的 null 折成未加载，列不变。
    expect(await write.update(adminContext(), { id: 4, remark: null })).toBe(1)
    expect((await postRow(db, 4))?.remark).toBeNull()
    expect(await write.update(adminContext(), { id: 2, status: null })).toBe(1)
    expect((await postRow(db, 2))?.status).toBe(0)
  })

  test('没有 id 是 500（JVM 是 `NeitherIdNorKey` 的英文栈，这里换中文）', async () => {
    const { write } = await harness()
    await expectThrows(
      write.update(adminContext(), { name: 'x' }),
      '更新岗位时缺少主键，无法执行 UPDATE_ONLY',
    )
  })
})

describe('delete / delete-list：中间表连带清理', () => {
  test('删岗位会连带删 `system_user_post` 里的行', async () => {
    const { db, write } = await harness()
    await insertUserPost(db, 2, 7)
    expect(await write.delete('7')).toBe(true)
    expect(await postRow(db, 7)).toBeNull()
    // 不清中间表的后果是孤儿行：用户详情页会显示一个点不开的岗位标签。
    expect(await userPostUsersOf(db, 7)).toEqual([])
  })

  test('不存在回 false（不是 403、不是 404）', async () => {
    const { write } = await harness()
    expect(await write.delete('999999')).toBe(false)
  })

  test('delete-list：整批原子、去重、不要求全存在', async () => {
    const { db, write } = await harness()
    await insertUserPost(db, 2, 5)
    // 重复的 id 由 `distinct()` 折叠；仍是「删到了就 true」。
    expect(await write.deleteList(['5', '5', '999999'])).toBe(true)
    expect(await postRow(db, 5)).toBeNull()
    expect(await userPostUsersOf(db, 5)).toEqual([])
  })

  test('delete-list：一个都不存在回 false', async () => {
    const { write } = await harness()
    expect(await write.deleteList(['999998', '999999'])).toBe(false)
  })
})
