import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError, type CallContext } from '@zjarlin/platform-http/shared'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/system-api/backend'
import {
  MenuReadService,
  MenuWriteService,
  parseMenuBody,
  receiveMenuWriteBody,
} from '../backend/index.ts'
import { insertLowcodeContract } from './support/lowcode.ts'
import {
  insertMenuRow,
  insertMetadataRow,
  insertRoleMapping,
  insertUserRow,
  openMenuWriteSqlite,
  readMappedMenuIds,
  readApplied,
  readMenuRow,
  readOverrides,
  seedCommonStatus,
} from './support/menu.ts'

/**
 * `/system/menu` **通用 CRUD 写侧**的语义测试：`create` / `upsert` / `update` /
 * `delete` / `delete-list`。
 *
 * 分工与部门侧三份完全对称：
 * - 这一份证明**语义** —— 必填次序、`children` 的三种 500、`parent` / `parentId`
 *   的「后出现的赢」、`data` 的行数算法、`MenuOverrides.record` 的触发时机；
 * - `menu-tree-write.test.ts` 证明两个手写树操作；
 * - 宿主 `backend-ts/tests/contracts/menu.test.ts` 证明**协议**
 *   （405/404/401 次序、信封形状、`text/plain` 也 200）。
 *
 * 走真 sql.js 库而不是记录式假库：这一层会错的地方全在**次序与行数**上 ——
 * 「判环先于必填」「不存在先于转移先于漏列」「`data` 是主行 + 目标行 + 子行」。
 * 假 session 会把这些次序跑绿，然后真库上换文案。
 *
 * 契约**不是**手写的：`support/lowcode.ts` 直接从 Flyway 迁移里读出
 * `MODEL:systemMenu` 的真 JSON 灌进 `lowcode_runtime_contract`。
 *
 * 期望值来自 182 真库实测（`menu-write.ts` 文件头十节的表，探针
 * `/tmp/tprobe/pv27.py`–`pv50.py`，机器 `okm252` → 隧道 `127.0.0.1:48097`，
 * 容器 `wt-jvm-post`，库 `wt_dept_cmp`，租户 `2002`）。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的调用上下文（菜单没有 `tenant_id`，所以 `visitTenantId` 不参与判定）。 */
function adminContext(): CallContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: 2002, permissions: [], roles: [] },
    visitTenantId: 2002,
  }
}

interface Harness {
  readonly db: Db
  readonly write: MenuWriteService
}

async function harness(): Promise<Harness> {
  const handle = await openMenuWriteSqlite()
  opened.push(handle)
  const db = handle.db
  await seedCommonStatus(db)
  await insertLowcodeContract(db, 'MODEL:systemMenu')
  const read = new MenuReadService(db)
  return { db, write: new MenuWriteService(db, read) }
}

/** 断言校验类错误：只比 `kind` 与文案（入参是**已调用的** Promise）。 */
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

describe('create', () => {
  test('四个必填按契约属性序报，用「；」连接', async () => {
    const { write } = await harness()
    // 契约 `MODEL:systemMenu` 里满足 `required && createWritable && !identifier`
    // 的是 name / sort / status / type。182 实测（`pv40`）逐格：
    // `{}` → 四条；`{name}` → 后三条；……；四全 → 200。
    await expectValidationError(
      write.create(adminContext(), {}),
      '字段 name 不能为空；字段 sort 不能为空；字段 status 不能为空；字段 type 不能为空',
    )
    await expectValidationError(
      write.create(adminContext(), { name: 'X' }),
      '字段 sort 不能为空；字段 status 不能为空；字段 type 不能为空',
    )
    await expectValidationError(
      write.create(adminContext(), { name: 'X', sort: 1 }),
      '字段 status 不能为空；字段 type 不能为空',
    )
    await expectValidationError(
      write.create(adminContext(), { name: 'X', sort: 1, status: 1 }),
      '字段 type 不能为空',
    )
  })

  test('落库 + 响应是 modifiedEntity，键序与本文件表一致', async () => {
    const { db, write } = await harness()
    await insertUserRow(db, { id: 1, username: 'admin' })
    const view = await write.create(adminContext(), {
      name: '设备台账', type: 2, sort: 3, status: 1, path: '/device', icon: 'ep:box',
    })
    // 键序是契约：Jimmer 按属性声明序写出，`JSON.stringify` 保序、对拍按字节比。
    // 182 实测（`pv78`，提交 name/type/sort/status/path/icon 六个标量）：
    // 只有**加载过**的键在，`alwaysShow` / `component` / `keepAlive` / `permission` /
    // `visible` 都没提交、也就都不出现；`parent` / `children` 同理。
    expect(Object.keys(view)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator',
      'icon', 'name', 'path', 'sort', 'status', 'type',
      'updaterId', 'creatorId', 'status_dictText',
    ])
    // `withWriteContext(includeCreator = true)`：两个审计列都被上下文覆盖成
    // 「只带主键」的关联，所以响应里是裸 id 字符串 + 对应的 `<name>Id`。
    expect(view.updater).toBe('1')
    expect(view.creator).toBe('1')
    expect(view.updaterId).toBe('1')
    expect(view.creatorId).toBe('1')
    // 请求体里没提交的标量**不出现**在响应里（`modifiedEntity` 是草稿，不是回读）。
    expect('permission' in view).toBe(false)
    expect('visible' in view).toBe(false)
    const row = await readMenuRow(db, Number(view.id))
    expect(row?.name).toBe('设备台账')
    expect(row?.creator).toBe(1)
    expect(row?.updater).toBe(1)
  })

  test('parentId 为 0 / 悬空都照写（不校验、不归一成 NULL）', async () => {
    const { db, write } = await harness()
    const zero = await write.create(adminContext(), { name: 'A', type: 1, sort: 1, status: 1, parentId: 0 })
    // 182 实测（`pv45`）：`create parentId=0` 落的是 **0**，不是 NULL。
    expect((await readMenuRow(db, Number(zero.id)))?.parent_id).toBe(0)
    const dangling = await write.create(adminContext(), {
      name: 'B', type: 1, sort: 1, status: 1, parentId: 424242,
    })
    expect((await readMenuRow(db, Number(dangling.id)))?.parent_id).toBe(424242)
  })

  test('children 非空是 500（新行还没有 id，任何子都转不过来）', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 9, name: '子' })
    let thrown: unknown = null
    try {
      await write.create(adminContext(), {
        name: 'A', type: 1, sort: 1, status: 1, children: [{ id: 9 }],
      })
    } catch (error) {
      thrown = error
    }
    // 文案只进日志：旧协议 500 一律归一成 `服务器内部错误`。
    expect((thrown as Error).message).toContain('目标不可转移')
    // `children: []` 是**另一个**结果（200，回空数组）：
    const empty = await write.create(adminContext(), {
      name: 'A', type: 1, sort: 1, status: 1, children: [],
    })
    expect(empty.children).toEqual([])
    expect(empty.childrenIds).toEqual([])
  })
})

describe('upsert', () => {
  test('命中已有行时只写给出的列，响应里没有未提交的标量', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', icon: 'fa:dedent', path: 'manager', status: 0 })
    const view = await write.upsert(adminContext(), {
      id: 1186, name: '流程管理2', sort: 2, status: 0, type: 1,
    })
    // 182 实测（`pv31`）：库里明明有 icon / path，响应里**没有**这两个键 ——
    // `modifiedEntity` 是「草稿 ∪ 拦截器补的属性」，不是回读整行。
    expect('icon' in view).toBe(false)
    expect('path' in view).toBe(false)
    expect(view.name).toBe('流程管理2')
    // 但库里那两个值一位不变。
    const row = await readMenuRow(db, 1186)
    expect(row?.icon).toBe('fa:dedent')
    expect(row?.path).toBe('manager')
    expect(row?.name).toBe('流程管理2')
  })

  test('命中已有行时必填同样报错', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    // `pv31`：`upsert {"id":1186,"status":0}` 是 400 缺必填，不是「只更新 status」。
    await expectValidationError(
      write.upsert(adminContext(), { id: 1186, status: 0 }),
      '字段 name 不能为空；字段 sort 不能为空；字段 type 不能为空',
    )
  })

  test('不判环：parentId 指向自己照写', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })
    // 182 实测（`pv47`）：`upsert` 调的是 `beforeUpsert`，而 `MenuOverrides`
    // 只实现了 `beforeUpdate` —— 所以这里真的写成 `1186.parent_id = 1186`。
    await write.upsert(adminContext(), {
      id: 1186, name: '流程管理', sort: 2, status: 0, type: 1, parentId: 1186,
    })
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(1186)
  })
})

describe('update', () => {
  test('无 id 是 500（NeitherIdNorKey），不是 400', async () => {
    const { write } = await harness()
    let thrown: unknown = null
    try {
      await write.update(adminContext(), { name: 'X' })
    } catch (error) {
      thrown = error
    }
    // `id` 在契约里是 identifier，必填判定跳过它；`UPDATE_ONLY` 没有主键时
    // Jimmer 抛 `NeitherIdNorKey`，经 StatusPages 归一成 500（`pv40`）。
    expect(isPlatformError(thrown)).toBe(false)
    expect((thrown as Error).message).toContain('缺少主键')
  })

  test('判环的三种文案，且都在写库之前', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })
    await expectValidationError(
      write.update(adminContext(), { id: 1186, parentId: 1186 }),
      '不能设置自己为父节点',
    )
    await expectValidationError(
      write.update(adminContext(), { id: 1185, parentId: 1186 }),
      '不能设置自己的子节点为父节点',
    )
    await expectValidationError(
      write.update(adminContext(), { id: 1186, parentId: 424242 }),
      '树节点不存在: 424242',
    )
    // 三次都没落库：判环在 UPDATE 之前。
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(1185)
    expect((await readMenuRow(db, 1185))?.parent_id).toBe(null)
  })

  test('parentId = 0 是 200 且真写 0（与 change-parent 的归根相反）', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })
    expect(await write.update(adminContext(), { id: 1186, parentId: 0 })).toBe(1)
    // 187 实测（`pv45`）：`update` 的 `0` 真落库，`change-parent` 的 `0` 落 NULL。
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(0)
  })

  test('data = 主行 + parent 目标行 + children 的行数之和', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1083, name: 'API 日志' })
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 1084, name: '错误日志', parentId: 1083 })
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })
    await insertMenuRow(db, { id: 5, name: 'OA 示例', parentId: 1185, sort: 1 })
    await insertMenuRow(db, { id: 1200, name: '审批中心', parentId: 1185, sort: 3 })

    // 每个锚点在 182 上都是**独立一次请求**（探针每次 `reset`），所以这里也要把
    // 树还原到夹具的初始形状：1186 挂 1185、1083 是根、1185 的子是 5/1186/1200。
    // 少了这一步，锚点 3 之后 1083 就已挂着 1186、1185 又多出 1083 这个子，
    // 后面两条 `children` 会变成「漏列」→ 500（182 实测 `pv81` S1 组对拍）。
    const restore = async (): Promise<void> => {
      await write.update(adminContext(), { id: 1186, parentId: 1185 })
      await write.update(adminContext(), { id: 1083, parentId: null })
    }
    // 锚点 1：只给 id → 1。
    expect(await write.update(adminContext(), { id: 1186 })).toBe(1)
    // 锚点 2：`parent:{id}`（只主键）→ 1 —— 目标行没有被写、响应里是裸 id。
    expect(await write.update(adminContext(), { id: 1186, parent: { id: 1083 } })).toBe(1)
    await restore()
    // 锚点 3：`parent:{id,name}` → 2（主行 + 目标行）。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, name: 'API 日志 2' },
    })).toBe(2)
    await restore()
    // 锚点 4：两层 id-only 也是 2（外层 parent 目标行的 update_time 被刷新）。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 1185 } },
    })).toBe(2)
    await restore()
    // 锚点 5：`parent:{id:1083, children:[{id:1084}]}`（1083 唯一子）→ 3。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, children: [{ id: 1084 }] },
    })).toBe(3)
    await restore()
    // 锚点 6：`children` 完整 3 → 1 + 3 = 4。
    expect(await write.update(adminContext(), {
      id: 1185, children: [{ id: 5 }, { id: 1186 }, { id: 1200 }],
    })).toBe(4)
    // 锚点 7：`{id:999999}` → 0。
    expect(await write.update(adminContext(), { id: 999999 })).toBe(0)
  })

  test('children 是完整替换集：子集 / 空集都是 500 CannotDissociateTarget', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 5, name: 'OA', parentId: 1185, sort: 1 })
    await insertMenuRow(db, { id: 1186, name: '流程', parentId: 1185, sort: 2 })
    await insertMenuRow(db, { id: 1200, name: '审批', parentId: 1185, sort: 3 })
    let thrown: unknown = null
    try {
      await write.update(adminContext(), { id: 1185, children: [{ id: 5 }] })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('无法解绑')
    thrown = null
    try {
      // ⚠️ 关键一条：`children: []` 在「目标自己有子」时也是 500（`pv28`）。
      // 不能按「空集合跳过」写 —— 那句优化会让真库上的 500 变成 200。
      await write.update(adminContext(), { id: 1185, children: [] })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('无法解绑')
    // 三个子一个没动。
    for (const id of [5, 1186, 1200]) {
      expect((await readMenuRow(db, id))?.parent_id).toBe(1185)
    }
  })

  test('children 含非自己子（含自己）是 TargetIsNotTransferable', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 5, name: 'OA', parentId: 1185, sort: 1 })
    let thrown: unknown = null
    try {
      await write.update(adminContext(), { id: 1185, children: [{ id: 5 }, { id: 1185 }] })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('无法转移')
  })

  test('parent 链：只给 id 的层不写目标行，带内容的层写整行', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1, name: '根' })
    await insertMenuRow(db, { id: 2, name: '二级', parentId: 1 })
    await insertMenuRow(db, { id: 1083, name: 'API 日志', parentId: 2 })
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })

    // 182 实测（`pv74` a3 / `pv77` 1 层）：`parent:{id:1083}` 只让主行落库，
    // 1083 的 `update_time` 一位不动。
    expect(await write.update(adminContext(), { id: 1186, parent: { id: 1083 } })).toBe(1)
    expect((await readMenuRow(db, 1083))?.update_time).toBe(null)
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(1083)

    // 182 实测（`pv74` a5 / `pv77` 2 层）：非末端层虽然只给 id，也要落它自己的
    // `parent_id` —— `data=2`（主行 + 1083），1083 的 `parent_id` 仍是 2。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 2 } },
    })).toBe(2)
    const row1083 = await readMenuRow(db, 1083)
    expect(row1083?.parent_id).toBe(2)
    expect(row1083?.update_time).not.toBe(null)
    // 2 本身没有自己的 `parent`／标量／`children`，所以一个字节不动。
    expect((await readMenuRow(db, 2))?.update_time).toBe(null)

    // 182 实测（`pv74` a5c）：三层，末层带 `name` 才是 4；否则是 3。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 2, parent: { id: 1 } } },
    })).toBe(3)
    expect((await readMenuRow(db, 1))?.update_time).toBe(null)
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 2, parent: { id: 1, name: 'ROOT' } } },
    })).toBe(4)
    expect((await readMenuRow(db, 1))?.name).toBe('ROOT')
  })

  test('parent 链：只给 id 的层序列化成裸 id，带内容的层是内联对象', async () => {
    const { db, write: writeService } = await harness()
    await insertMenuRow(db, { id: 1, name: '根' })
    await insertMenuRow(db, { id: 2, name: '二级', parentId: 1 })
    await insertMenuRow(db, { id: 1083, name: 'API 日志', parentId: 2 })
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    // 182 实测（`pv77`）：一层裸 id；两层时外层变对象、内层仍是裸 id；
    // 第三层再把第二层变对象，最末层裸 id。
    const one = await writeService.upsert(adminContext(), {
      id: 1186, name: '流程管理', sort: 2, status: 0, type: 1, parent: { id: 1083 },
    })
    expect(one.parent).toBe('1083')
    const two = await writeService.upsert(adminContext(), {
      id: 1186, name: '流程管理', sort: 2, status: 0, type: 1,
      parent: { id: 1083, parent: { id: 2 } },
    })
    const twoParent = two.parent as Record<string, unknown>
    expect(twoParent.parent).toBe('2')
    expect(twoParent.parentId).toBe('2')
    const three = await writeService.upsert(adminContext(), {
      id: 1186, name: '流程管理', sort: 2, status: 0, type: 1,
      parent: { id: 1083, parent: { id: 2, parent: { id: 1 } } },
    })
    const threeParent = three.parent as Record<string, unknown>
    const middle = threeParent.parent as Record<string, unknown>
    expect(middle.parent).toBe('1')
    expect(middle.parentId).toBe('1')
  })

  test('parent 链：深层 0 行是 ExecutionException，浅层不会被写', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1083, name: 'API 日志' })
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    let thrown: unknown = null
    try {
      // 182 实测（`pv74` b2）：第二层 424242 不存在（带它自己的 `parent`，于是要写）
      // → 500，1083 的 `update_time` 一位不动。
      await write.update(adminContext(), {
        id: 1186, parent: { id: 1083, parent: { id: 424242, parent: { id: 5 } } },
      })
    } catch (error) {
      thrown = error
    }
    expect(thrown).not.toBeNull()
    expect((thrown as Error).message).toContain('关联目标行不存在')
    expect((await readMenuRow(db, 1083))?.update_time).toBe(null)
    // 只给 id 时目标行不必存在（`pv74` b1）：1083 的 `parent_id` 真落 424242。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 424242 } },
    })).toBe(2)
    expect((await readMenuRow(db, 1083))?.parent_id).toBe(424242)
  })

  test('parent 链：沿线任何一层 children 非法都整单 500，且一行不写', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1083, name: 'API 日志' })
    await insertMenuRow(db, { id: 1084, name: '错误日志', parentId: 1083 })
    await insertMenuRow(db, { id: 1085, name: '子', parentId: 1084 })
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    let thrown: unknown = null
    try {
      // 182 实测（`pv92` D/E）：1084 有 3 个真子，`children: []` 是 CannotDissociateTarget。
      await write.update(adminContext(), {
        id: 1186, parent: { id: 1084, name: '不该落库', children: [] },
      })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('无法解绑')
    // 校验全在写库之前：1084 的 name 与时间戳都没变。
    const row = await readMenuRow(db, 1084)
    expect(row?.name).toBe('错误日志')
    expect(row?.update_time).toBe(null)
  })

  test('嵌套层的 parentId 与 parent 都用同一套「后出现的赢」', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 2, name: '二级' })
    await insertMenuRow(db, { id: 1083, name: 'API 日志', parentId: 2 })
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    // 182 实测（`pv75` e / f / g）：嵌套层的 `parentId: null` 是**真写 NULL**
    // （不是「不动」），`parentId: 5` 与 `parent:{id:2}` 都是真写。
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parentId: null },
    })).toBe(2)
    expect((await readMenuRow(db, 1083))?.parent_id).toBe(null)
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parentId: 5 },
    })).toBe(2)
    expect((await readMenuRow(db, 1083))?.parent_id).toBe(5)
    expect(await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, parent: { id: 2 } },
    })).toBe(2)
    expect((await readMenuRow(db, 1083))?.parent_id).toBe(2)
    // 嵌套层空对象 / `{id:null}` 都构造不出目标草稿 → 500（`pv75` c / d）。
    for (const nested of [{}, { id: null }]) {
      let thrown: unknown = null
      try {
        await write.update(adminContext(), { id: 1186, parent: { id: 1083, parent: nested } })
      } catch (error) {
        thrown = error
      }
      expect(thrown).not.toBeNull()
      expect((thrown as Error).message).toContain('缺少 id')
    }
  })

  test('parent 链的校验压过根 children 的校验（顺序反了文案就不对）', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1083, name: 'API 日志' })
    await insertMenuRow(db, { id: 1084, name: '错误日志', parentId: 1083 })
    await insertMenuRow(db, { id: 1185, name: '工作流程' })
    await insertMenuRow(db, { id: 5, name: 'OA', parentId: 1185 })
    await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185 })
    await insertMenuRow(db, { id: 1200, name: '审批', parentId: 1185 })
    let thrown: unknown = null
    try {
      // 182 实测（`pv86` A）：根 `children` 是 ExecutionException（424242 不存在），
      // `parent.children` 是 CannotDissociateTarget，报出来的是**后者**。
      await write.update(adminContext(), {
        id: 1186, parent: { id: 1083, children: [] }, children: [{ id: 424242 }],
      })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('无法解绑')
  })

  test('真叶子给 children:[] 是 200，data=1', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1001, name: '真叶子' })
    // `pv28` 干净复核：`1001` 没有子，`children: []` 是 200。
    expect(await write.update(adminContext(), { id: 1001, children: [] })).toBe(1)
  })

  test('creator 原样生效且带标量时连带写 system_users', async () => {
    const { db, write } = await harness()
    await insertUserRow(db, { id: 3, username: 'tom' })
    await insertMenuRow(db, { id: 1200, name: '审批中心', creator: 9 })
    // `creatorId` 平铺通道。
    expect(await write.update(adminContext(), { id: 1200, creatorId: 3 })).toBe(1)
    expect((await readMenuRow(db, 1200))?.creator).toBe(3)
    // `creator: {id, nickname}` → 主行 + 目标 user 行 = 2。
    const affected = await write.update(adminContext(), {
      id: 1200, creator: { id: 3, nickname: 'Tom' },
    })
    expect(affected).toBe(2)
    const user = await db.query<Record<string, unknown>>(
      'SELECT nickname FROM system_users WHERE id = 3',
    )
    expect(user.rows[0]?.nickname).toBe('Tom')
  })

  test('NOT NULL 列传 null 折成「未加载」，可空列真清空', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1200, name: '审批中心', component: 'x/index', status: 1 })
    // `pv40`：`name: null` → `data=1` 且 name 不变（NOT NULL 折成未加载）；
    // `component: null` → 真的清成 NULL（可空）。
    expect(await write.update(adminContext(), { id: 1200, name: null, component: null })).toBe(1)
    const row = await readMenuRow(db, 1200)
    expect(row?.name).toBe('审批中心')
    expect(row?.component).toBe(null)
  })
})

describe('delete / delete-list', () => {
  test('删除时把 role_menu_mapping 一起清掉，metadata 行保留', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 900, name: '可删' })
    await insertRoleMapping(db, 1, 900)
    await insertRoleMapping(db, 2, 900)
    await insertMetadataRow(db, { id: 'p900', menuId: 900 })
    expect(await write.delete(adminContext(), '900')).toBe(true)
    expect(await readMenuRow(db, 900)).toBe(null)
    // 182 实测（`pv13`）：授权行一起删、metadata 行**保留**。
    expect(await readMappedMenuIds(db, 1)).toEqual([])
    expect(await readMappedMenuIds(db, 2)).toEqual([])
    expect(await readOverrides(db, 900)).toEqual({})
  })

  test('有子的行删不掉（500），不存在的行回 false', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1185, name: '父' })
    await insertMenuRow(db, { id: 5, name: '子', parentId: 1185 })
    let thrown: unknown = null
    try {
      await write.delete(adminContext(), '1185')
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('还有子菜单')
    expect((await readMenuRow(db, 1185))?.name).toBe('父')
    expect(await write.delete(adminContext(), '424242')).toBe(false)
  })

  test('delete-list 整批原子：混一条有子的，可删的也不删', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 900, name: '可删' })
    await insertMenuRow(db, { id: 1185, name: '父' })
    await insertMenuRow(db, { id: 5, name: '子', parentId: 1185 })
    let thrown: unknown = null
    try {
      await write.deleteList(adminContext(), ['900', '1185'])
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('还有子菜单')
    expect((await readMenuRow(db, 900))?.name).toBe('可删')
    // 全不存在 → false；重复 id 去重。
    expect(await write.deleteList(adminContext(), ['424242'])).toBe(false)
    await insertMenuRow(db, { id: 901, name: '另一个' })
    expect(await write.deleteList(adminContext(), ['901', '901'])).toBe(true)
    expect(await readMenuRow(db, 901)).toBe(null)
  })
})

describe('MenuOverrides.record 的触发时机', () => {
  test('update 只给 id 时 overrides 不变，但 applied 被重写', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', sort: 2, status: 0 })
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"k":"A"}' })
    await write.update(adminContext(), { id: 1186 })
    // 182 实测（`pv47`）：`update {id}` 一个菜单值都没加载 → `overrides` 原样。
    expect(await readOverrides(db, 1186)).toEqual({ k: 'A' })
    const applied = await readApplied(db, 1186)
    expect(applied?.name).toBe('流程管理')
    expect(applied?.sort).toBe('2')
  })

  test('update 提交标量时合并进 overrides；component 被白名单排除', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', sort: 2, status: 0, component: 'a/index' })
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"k":"A"}' })
    await write.update(adminContext(), { id: 1186, name: '改名', component: 'b/index' })
    const overrides = await readOverrides(db, 1186)
    expect(overrides?.k).toBe('A')
    expect(overrides?.name).toBe('改名')
    // `component` / `componentName` 是源码声明，人工覆盖它等于把菜单指向不存在的页面。
    expect('component' in (overrides ?? {})).toBe(false)
  })

  test('create 完全不动 metadata；upsert 新建/命中都写', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1186, name: '流程管理', sort: 2, status: 0 })
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"k":"A"}' })
    const created = await write.create(adminContext(), { name: '新', type: 1, sort: 1, status: 1 })
    // `afterCreate` 没挂 `record`。
    expect(await readOverrides(db, Number(created.id))).toBe(null)
    // `upsert` 命中已有行 → 合并。
    await write.upsert(adminContext(), { id: 1186, name: '流程管理2', sort: 2, status: 0, type: 1 })
    expect((await readOverrides(db, 1186))?.name).toBe('流程管理2')
    // `upsert` 新建 → 也写（`afterUpsert` 两支都挂）。
    const fresh = await write.upsert(adminContext(), {
      id: 7000, name: '新建', sort: 1, status: 1, type: 1,
    })
    expect(fresh.id).toBe('7000')
  })

  test('parent 目标行与 children 子行的 metadata 不变（record 只对根实体调一次）', async () => {
    const { db, write } = await harness()
    await insertMenuRow(db, { id: 1083, name: 'API 日志' })
    await insertMenuRow(db, { id: 1084, name: '错误日志', parentId: 1083 })
    await insertMenuRow(db, { id: 1186, name: '流程管理' })
    await insertMetadataRow(db, { id: 'p1083', menuId: 1083, overrides: '{"keep":"x"}' })
    await insertMetadataRow(db, { id: 'p1084', menuId: 1084, overrides: '{"keep":"y"}' })
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"keep":"z"}' })
    await write.update(adminContext(), {
      id: 1186, parent: { id: 1083, name: 'API 日志 2' }, children: [],
    })
    // 182 实测（`pv78` 第 3 段）：`afterUpdate` 只对根实体调一次 —— 1083 / 1084 的
    // `overrides` 一位不动，而 1186 自己多出 `"parentId":"1083"`。
    expect(await readOverrides(db, 1083)).toEqual({ keep: 'x' })
    expect(await readOverrides(db, 1084)).toEqual({ keep: 'y' })
    expect(await readOverrides(db, 1186)).toEqual({ keep: 'z', parentId: '1083' })
  })
})

describe('请求体通道', () => {
  test('receiveMenuWriteBody 对空体 / 坏 JSON / 非对象都是同一句', () => {
    for (const raw of ['', '   ', '{oops', '[]', '123', '"str"', 'true']) {
      let thrown: unknown = null
      try {
        receiveMenuWriteBody(raw)
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as Error).message).toBe(LEGACY_BODY_SHAPE_ERROR)
    }
  })

  test('childrenIds:null 是「请求体格式错误」，children:null 是「不动关联」', () => {
    let thrown: unknown = null
    try {
      parseMenuBody({ childrenIds: null })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('请求体格式错误')
    // `children: null` 是 200（不动关联），落到 `undefined`。
    expect(parseMenuBody({ children: null }).children).toBe(undefined)
  })

  test('parentId 与 parent 共存时后出现的赢（按 JSON 原文键序）', () => {
    // `parentId` 在后 → 它生效，`parent` 里的标量完全被丢掉。
    const first = parseMenuBody({ parent: { id: 1083, name: 'X' }, parentId: 1185 })
    expect(first.parent?.id).toBe('1185')
    expect(first.parent?.scalars.size).toBe(0)
    // `parent` 在后 → 它生效。
    const second = parseMenuBody({ parentId: 1185, parent: { id: 1083, name: 'X' } })
    expect(second.parent?.id).toBe('1083')
    expect(second.parent?.scalars.get('name')).toBe('X')
  })

  test('parentId 走 long 的严格通道：null 清空，""/"null" 是 400', () => {
    expect(parseMenuBody({ parentId: null }).parent?.id).toBe(null)
    for (const bad of ['', 'null', '  ']) {
      let thrown: unknown = null
      try {
        parseMenuBody({ parentId: bad })
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as Error).message).toBe(LEGACY_BODY_SHAPE_ERROR)
    }
    // `"5"` / `" 5 "` / `1.9` 都合法（1.9 截断成 1）。
    expect(parseMenuBody({ parentId: '5' }).parent?.id).toBe('5')
    expect(parseMenuBody({ parentId: ' 5 ' }).parent?.id).toBe('5')
    expect(parseMenuBody({ parentId: 1.9 }).parent?.id).toBe('1')
  })

  test('parent 的七种坏形状：{} / {id:null} / {id:"null"} / {id:""} 是 500；裸标量是 400', () => {
    for (const bad of [{}, { id: null }, { id: 'null' }, { id: '' }]) {
      let thrown: unknown = null
      try {
        parseMenuBody({ parent: bad })
      } catch (error) {
        thrown = error
      }
      // 500 而不是 400：Jimmer 拿不到目标实体的 Draft。
      expect(isPlatformError(thrown)).toBe(false)
      expect((thrown as Error).message).toContain('无法构造关联实体')
    }
    for (const bad of [1, 'x']) {
      let thrown: unknown = null
      try {
        parseMenuBody({ parent: bad })
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as Error).message).toBe(LEGACY_BODY_SHAPE_ERROR)
    }
  })
})
