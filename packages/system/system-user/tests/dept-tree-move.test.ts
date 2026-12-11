import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  DeptReadService,
  DeptTreeWriteService,
  reorderDeptSiblings,
  validateDeptParentChange,
  type DeptHierarchyRow,
} from '../backend/index.ts'
import { openDeptSqlite, seedDeptDatabase } from './support/dept.ts'

/**
 * `/system/dept` 树写侧的**纯逻辑 + 小库**测试。
 *
 * 与宿主 `backend-ts/tests/contracts/dept-write.test.ts` 的分工和读侧那一对完全
 * 对称：那份证明**协议**（四段次序、405/404、`ContentTransformationException`
 * 的唯一文案、响应 `true` 落库到底改了什么），这一份证明**语义**——
 * 重排算法、`dropType`/`source`/`target` 的判定次序、`0` 与 `NULL` 同层、
 * 写成环的四条文案。
 *
 * 为什么不写成「记录 SQL 的假库」：这一层真正会错的地方全在**次序**上 ——
 * `dropType` 先于存在性、`source` 先于 `target`、自指先于成环。一个只回放
 * 预置结果的假 session 这三条一条都拦不住（它照样会把错次序跑绿），所以下面
 * 的 `move` 用例一律走真 sql.js 库，用**文案**而不是「有没有 UPDATE」来断言。
 *
 * 182 真库口径：`101` 的子是 `103=1 104=2 105=3 106=4 107=5 112=100`（12 行部门
 * 见 `support/dept.ts` 的 `DEPT_SEED`）。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的 HttpContext；`visitTenantId` 与种子里的 `tenant_id = 2002` 一致。 */
function adminContext(visitTenantId: string | null = '2002'): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
    visitTenantId,
  }
}

async function harness(): Promise<{
  readonly db: Db
  readonly read: DeptReadService
  readonly write: DeptTreeWriteService
}> {
  const handle = await openDeptSqlite()
  opened.push(handle)
  const db = handle.db
  await seedDeptDatabase(db)
  const read = new DeptReadService(db)
  return { db, read, write: new DeptTreeWriteService(db, read) }
}

/** 只比 `kind` 与文案的校验类错误断言；入参是**已经调用**的 Promise。 */
async function expectValidationError(
  pending: Promise<unknown>,
  message: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

/** 同上的同步版，给纯函数用。 */
function expectValidationErrorSync(fn: () => unknown, message: string): void {
  let thrown: unknown = null
  try {
    fn()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

/** 读一整层的 `sort`，按 `sort ASC, id ASC`（**不能**用 `list`，它 `ORDER BY id DESC`）。 */
async function siblingSorts(
  db: Db,
  parentId: number,
): Promise<readonly (readonly [string, number | null])[]> {
  const result = await db.query<{ id: unknown; sort: unknown }>(
    'SELECT id, sort FROM system_dept WHERE parent_id = ? ORDER BY sort ASC, id ASC',
    [parentId],
  )
  return result.rows.map((row) => [
    String(row.id),
    row.sort === null || row.sort === undefined ? null : Number(row.sort),
  ] as const)
}

/** 单行的一列。 */
async function columnOf(db: Db, id: number, column: string): Promise<unknown> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT ${column} AS value FROM system_dept WHERE id = ?`,
    [id],
  )
  const row = result.rows[0]
  return row === undefined ? undefined : row.value
}

/**
 * `reorderSiblings` 的输入：182 真库 `101` 那一层的六行（`sort` 原样，含 `112=100`）。
 *
 * 顺序按 `sort ASC, id ASC`，与 `findAllBlocking()` 的 `ORDER BY` 一致 ——
 * 算法要靠这个前提，乱序输入本来就不在契约里。
 */
const LEVEL_101: readonly DeptHierarchyRow[] = [
  { id: '103', name: '研发部门', parentId: '101' },
  { id: '104', name: '市场部门', parentId: '101' },
  { id: '105', name: '测试部门', parentId: '101' },
  { id: '106', name: '财务部门', parentId: '101' },
  { id: '107', name: '运维部门', parentId: '101' },
  { id: '112', name: '产品部门', parentId: '101' },
]

/** 把 `reorderDeptSiblings` 的结果摊成 `{id: sort}`，便于与实测表对齐。 */
function asSortMap(
  entries: readonly (readonly [string, number])[],
): Record<string, number> {
  return Object.fromEntries(entries)
}

describe('reorderSiblings：四组 182 真库实测（每组独立干净基线）', () => {
  test('105 after 106：source 在 target 前，插到它后面', () => {
    expect(asSortMap(reorderDeptSiblings(LEVEL_101, '105', '106', 'after'))).toEqual({
      103: 1, 104: 2, 106: 3, 105: 4, 107: 5, 112: 6,
    })
  })

  test('105 before 104：source 在 target 后，往前插', () => {
    expect(asSortMap(reorderDeptSiblings(LEVEL_101, '105', '104', 'before'))).toEqual({
      103: 1, 105: 2, 104: 3, 106: 4, 107: 5, 112: 6,
    })
  })

  test('106 after 104：source 在 target 后且不紧邻', () => {
    // ⚠️ 这一组与第 1 组结果相同，但**不是同一组**：第 1 组 source 在 target 前，
    // 这一组 source 在 target 后。第一版注释把这一行写成「与上一条相同」是错的 ——
    // 结果相同不等于路径相同，`indexOf` 撞巧对齐而已。留着两组就是为了钉住这一点。
    expect(asSortMap(reorderDeptSiblings(LEVEL_101, '106', '104', 'after'))).toEqual({
      103: 1, 104: 2, 106: 3, 105: 4, 107: 5, 112: 6,
    })
  })

  test('104 before 107：source 在 target 前且不紧邻', () => {
    expect(asSortMap(reorderDeptSiblings(LEVEL_101, '104', '107', 'before'))).toEqual({
      103: 1, 105: 2, 106: 3, 104: 4, 107: 5, 112: 6,
    })
  })

  test('整层压实成 1..n：种子里 112 的 sort=100 被压成 6', () => {
    // Kotlin `siblings.mapIndexed { index, it -> it.sort = index + 1 }` ——
    // 是「把整层重编号」而不是「只挪 source 一个」。所以拖一次就把
    // 手工留出的间距（`112=100`）抹平。这是 JVM 的真行为，不要在 TS 侧「优化」成
    // 只改 source。任何一组操作都能观察到，这里用最安静的一组。
    const result = asSortMap(reorderDeptSiblings(LEVEL_101, '105', '106', 'after'))
    expect(result['112']).toBe(6)
    expect(Object.values(result).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6])
  })

  test('返回的是整层全部行，不是只改动的两行', () => {
    // 写侧拿这个结果逐行 UPDATE，少一行就少写一行的 sort ——
    // 表现是「拖完之后某些兄弟的顺序是旧的」，很难从响应上看出来。
    const entries = reorderDeptSiblings(LEVEL_101, '105', '106', 'after')
    expect(entries).toHaveLength(LEVEL_101.length)
    expect(new Set(entries.map(([id]) => id))).toEqual(new Set(['103', '104', '105', '106', '107', '112']))
  })

  test('source 与 target 三方任一不在输入里都是「树节点不存在」', () => {
    // `move` 在上游已经查过存在性，所以这条实测走不到；留着是为了不把
    // 「上游漏判」变成 `indexOf(-1)` 静默插到第一位。
    expectValidationErrorSync(
      () => reorderDeptSiblings(LEVEL_101, '999', '106', 'after'),
      '树节点不存在: 999',
    )
    expectValidationErrorSync(
      () => reorderDeptSiblings(LEVEL_101, '105', '999', 'after'),
      '树节点不存在: 999',
    )
  })

  test('source 与 target 同 id 时是「目标节点不在当前层级」', () => {
    // 这一条**实测走得到**：`move` 的同级判定成立（自己跟自己同一层），
    // 然后 source 被剔出兄弟集合，`indexOf(target)` 落空 → 这一句。
    // 182 干净库实测 `{"sourceId":105,"targetId":105,"dropType":"before"}` 与
    // `"after"` 都是它（`inner` 才是「不能设置自己为父节点」）。
    expectValidationErrorSync(
      () => reorderDeptSiblings(LEVEL_101, '105', '105', 'before'),
      '目标节点不在当前层级',
    )
    expectValidationErrorSync(
      () => reorderDeptSiblings(LEVEL_101, '105', '105', 'after'),
      '目标节点不在当前层级',
    )
  })

  test('兄弟集合严格按 target.parentId 筛：0 与 NULL 不是同一层', () => {
    // 实测 `parent_id = 0` 与 `parent_id = NULL` 的行不能一起重排
    // （`wp-roots.py`：`0 vs NULL` 两个方向都是「拖拽排序仅支持同级节点」）。
    // 这里把「不做归一」这件事钉在纯函数上：target 在 `'0'` 层时，
    // `null` 层的 source 不在兄弟集合里 → 目标找得到（target 自己在该层），
    // 于是 source 被插进 `'0'` 那一层 —— 归一会把它算成同一层、结果不同。
    const mixed: readonly DeptHierarchyRow[] = [
      { id: '100', name: '水处理厂', parentId: '0' },
      { id: '150', name: '另一顶层', parentId: null },
    ]
    // target=100（`'0'` 层）；siblings = `'0'` 层去掉 source → 只有 100。
    expect(asSortMap(reorderDeptSiblings(mixed, '150', '100', 'before'))).toEqual({
      150: 1, 100: 2,
    })
    // target=150（`null` 层）；siblings = `null` 层去掉 source → 只有 150。
    expect(asSortMap(reorderDeptSiblings(mixed, '100', '150', 'before'))).toEqual({
      100: 1, 150: 2,
    })
  })
})

describe('move 的判定次序（次序错就换文案）', () => {
  test('dropType 取值域在存在性之前判：两个 id 都悬空也先报 dropType', async () => {
    const { write } = await harness()
    // 182 实测：`dropType=bad` + 两个不存在的 id → 报 dropType 那句。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 999, targetId: 998, dropType: 'bad' }),
      '请求参数 dropType 只能是 before、after 或 inner',
    )
  })

  test('dropType 大小写敏感：INNER / Before 都不是合法值', async () => {
    const { write } = await harness()
    for (const dropType of ['INNER', 'Before', 'After', ' inner', 'inner ']) {
      await expectValidationError(
        write.move(adminContext(), { sourceId: 105, targetId: 106, dropType }),
        '请求参数 dropType 只能是 before、after 或 inner',
      )
    }
  })

  test('source 先于 target 查：两个都悬空时报 source', async () => {
    const { write } = await harness()
    // 182 实测 `{"sourceId":0,"targetId":106,"dropType":"inner"}` → `树节点不存在: 0`
    // 而不是「target 不存在」。换过来查会换文案，前端按文案分支。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 0, targetId: 106, dropType: 'inner' }),
      '树节点不存在: 0',
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 999, targetId: 998, dropType: 'inner' }),
      '树节点不存在: 999',
    )
    // source 真实、target 悬空 → 报 target。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 105, targetId: 998, dropType: 'inner' }),
      '树节点不存在: 998',
    )
  })

  test('自指的文案取决于 dropType：inner 一句，before/after 另一句', async () => {
    const { write } = await harness()
    // 182 干净库实测（`wp-selfref.py`）：**两句话，不是一句**。
    // - inner 走 `validateDeptParentChange` → 「不能设置自己为父节点」
    // - before/after 同级判定成立，然后 `reorderSiblings` 里 `indexOf` 落空
    //   → 「目标节点不在当前层级」
    // 早先按「先统一拦自指」写，会让后两条报错文案与 JVM 分叉。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 105, targetId: 105, dropType: 'inner' }),
      '不能设置自己为父节点',
    )
    for (const dropType of ['before', 'after']) {
      await expectValidationError(
        write.move(adminContext(), { sourceId: 105, targetId: 105, dropType }),
        '目标节点不在当前层级',
      )
    }
  })

  test('inner 到自己子孙是「不能设置自己的子节点为父节点」', async () => {
    const { write } = await harness()
    // 100 → 101 → 103：把 100 挂到孙子下面会成环。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 100, targetId: 103, dropType: 'inner' }),
      '不能设置自己的子节点为父节点',
    )
  })

  test('非 inner 的跨级拖拽是「拖拽排序仅支持同级节点」', async () => {
    const { write } = await harness()
    // 105 在 101 层，108 在 102 层。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 105, targetId: 108, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 105, targetId: 108, dropType: 'after' }),
      '拖拽排序仅支持同级节点',
    )
  })

  test('跨级判定比的是**原始 parent_id**：0 与 NULL 是不同层', async () => {
    const { db, write } = await harness()
    // 种子里的 100 是 `parent_id = 0`，这里插一行 `parent_id = NULL` 的顶层部门。
    // ⚠️ 与 `change-parent` 的「0 与 NULL 都归根」**方向相反**：182 干净库实测
    // （`wp-roots.py`）`0 vs NULL` 两个方向都是 `400 拖拽排序仅支持同级节点`。
    // 原因：`DEPARTMENT_TREE_FETCHER` 的 `add("parent")` 只取 id、不 join，
    // 于是 `parent?.id` 就是原始外键值；按关联解析才会把两者都看成 null。
    await query(db, 
      `INSERT INTO system_dept
        (create_time, update_time, id, updater, creator, name, tenant_id, sort,
         parent_id, status, leader_user_id, phone, email, leaf_flag)
        VALUES (?, NULL, 150, 1, 1, '另一顶层', 2002, 1, NULL, 1, NULL, NULL, NULL, 0)`,
      ['2026-11-24 00:00:00'],
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 150, targetId: 100, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 100, targetId: 150, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
    // 一行都没被改。
    expect(await columnOf(db, 100, 'sort')).toBe(0)
    expect(await columnOf(db, 150, 'sort')).toBe(1)
  })

  test('悬挂父级：同号悬挂算同层，与 0/NULL 都不算', async () => {
    const { db, write } = await harness()
    // 这一条最能区分「原始外键」与「关联解析」两种模型：按关联解析两个悬挂行
    // 都会解析成 null（判成同层），实测是**同号同层、异号不同层**。
    for (const [id, parentId] of [[160, 199], [161, 199], [162, 198]] as const) {
      await query(db, 
        `INSERT INTO system_dept
          (create_time, update_time, id, updater, creator, name, tenant_id, sort,
           parent_id, status, leader_user_id, phone, email, leaf_flag)
          VALUES (?, NULL, ?, 1, 1, '孤儿', 2002, ?, ?, 1, NULL, NULL, NULL, 0)`,
        ['2026-11-24 00:00:00', id, id - 159, parentId],
      )
    }
    expect(await write.move(adminContext(), { sourceId: 160, targetId: 161, dropType: 'before' }))
      .toBe(true)
    await expectValidationError(
      write.move(adminContext(), { sourceId: 160, targetId: 162, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 160, targetId: 100, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
  })
})

describe('change-parent', () => {
  test('正常改父级：只动 parent_id 与 update_time', async () => {
    const { db, write } = await harness()
    const beforeLeaf = await columnOf(db, 105, 'leaf_flag')
    const beforeCreate = await columnOf(db, 105, 'create_time')
    const beforeCreator = await columnOf(db, 105, 'creator')
    expect(await write.changeParent(adminContext(), { nodeId: 105, parentId: 102 })).toBe(true)
    expect(await columnOf(db, 105, 'parent_id')).toBe(102)
    expect(await columnOf(db, 105, 'update_time')).not.toBeNull()
    // `leaf_flag` 不跟着变 —— 读侧 `tree` 会把它算成 `children.isEmpty()`，
    // 写侧不回写。改回写它会让 `list` / `tree` 的形状不一致。
    expect(await columnOf(db, 105, 'leaf_flag')).toBe(beforeLeaf)
    // 审计列一概不碰。
    expect(await columnOf(db, 105, 'create_time')).toBe(beforeCreate)
    expect(await columnOf(db, 105, 'creator')).toBe(beforeCreator)
    // `sort` 也不动：`change-parent` 不重排（只有 `move` 的 before/after 会）。
    expect(await columnOf(db, 105, 'sort')).toBe(3)
  })

  test('parentId 缺键 / null / 0 三种「归根」都落 parent_id = NULL', async () => {
    for (const body of [{ nodeId: 105 }, { nodeId: 105, parentId: null }, { nodeId: 105, parentId: 0 }]) {
      const { db, write } = await harness()
      expect(await write.changeParent(adminContext(), body)).toBe(true)
      // ⚠️ 落库是 NULL，不是 0。写 0 的话读侧 `list` 会去连 `id = 0` 的行
      // （不存在）→ 形状恰好也对；但 `tree` 会把 `parent` 输出成 `"0"`，
      // 于是「归根」在两种出口上分叉。182 实测是 NULL。
      expect(await columnOf(db, 105, 'parent_id')).toBeNull()
      await opened.pop()?.dispose()
    }
  })

  test('nodeId 悬空 / parentId 悬空都是「树节点不存在: <id>」', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 999, parentId: 101 }),
      '树节点不存在: 999',
    )
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 105, parentId: 999 }),
      '树节点不存在: 999',
    )
  })

  test('自指与成环各一句', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 105, parentId: 105 }),
      '不能设置自己为父节点',
    )
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 100, parentId: 103 }),
      '不能设置自己的子节点为父节点',
    )
  })

  test('别租户的节点是「不存在」，不是「无权限」', async () => {
    const { db, write } = await harness()
    // 182 实测：`visit-tenant-id: 2001` 打 `tenant_id = 2002` 的行 → `树节点不存在`
    // （校验阶段用的是同租户的整棵树，那一行根本不在结果里）。
    await query(db, 'UPDATE system_dept SET tenant_id = 2001 WHERE id = 105')
    // 105 现在是 2001 唯一的行；101 不在 2001 的树里，所以只能归根。
    expect(await write.changeParent(adminContext('2001'), { nodeId: 105, parentId: null })).toBe(true)
    // 换个方向：用 2002 的身份打 2001 的那一行。
    await expectValidationError(
      write.changeParent(adminContext('2002'), { nodeId: 105, parentId: null }),
      '树节点不存在: 105',
    )
  })

  test('非空 Long 字段的空档走「请求体缺失」那一句', async () => {
    const { write } = await harness()
    // `nodeId` 是命令 DTO 上的非空 `Long`：缺键 / null / "null" / "" 全落到
    // `ContentTransformationException`。与 `parentId`（`Long?`）的通道不同 ——
    // 后者 `"null"` / `""` 是合法「归根」。
    for (const body of [{}, { nodeId: null }, { nodeId: 'null' }, { nodeId: '' }]) {
      await expectValidationError(
        write.changeParent(adminContext(), body),
        '请求体缺失、格式错误或 Content-Type 不受支持',
      )
    }
  })
})

describe('validateDeptParentChange 的次序（被 change-parent 与 move.inner 共用）', () => {
  const rows: readonly DeptHierarchyRow[] = [
    { id: '100', name: '水处理厂', parentId: '0' },
    { id: '101', name: '深圳总公司', parentId: '100' },
    { id: '103', name: '研发部门', parentId: '101' },
  ]

  test('nodeId 存在性先于 parentId 的一切判断', () => {
    // 连「挂到根」那一句 return 也在存在性之后。
    expectValidationErrorSync(() => validateDeptParentChange(rows, '999', null), '树节点不存在: 999')
    expectValidationErrorSync(() => validateDeptParentChange(rows, '999', '0'), '树节点不存在: 999')
  })

  test('parentId 是根就在自指之前放行', () => {
    // 自指判在「是根 → return」之后，所以 `nodeId = '0'` 这种构造不出来；
    // 但一行挂在根上再挂回根必须放行（否则每次保存都把父级清一次就报错）。
    expect(() => validateDeptParentChange(rows, '103', null)).not.toThrow()
    expect(() => validateDeptParentChange(rows, '103', '0')).not.toThrow()
  })

  test('visited 收住历史脏环，不卡死', () => {
    const cyclic: readonly DeptHierarchyRow[] = [
      { id: '1', name: '甲', parentId: '2' },
      { id: '2', name: '乙', parentId: '1' },
      { id: '3', name: '丙', parentId: null },
    ]
    // 爬链 2 → 1 → 2 …，visited 收住之后「没找到 3」→ 放行。
    expect(() => validateDeptParentChange(cyclic, '3', '1')).not.toThrow()
    expectValidationErrorSync(
      () => validateDeptParentChange(cyclic, '1', '2'),
      '不能设置自己的子节点为父节点',
    )
  })
})

describe('写侧的落库细节', () => {
  test('move inner 等价于 change-parent：不重排，两侧 sort 都保留', async () => {
    const { db, write } = await harness()
    expect(await write.move(adminContext(), { sourceId: 105, targetId: 102, dropType: 'inner' })).toBe(true)
    expect(await columnOf(db, 105, 'parent_id')).toBe(102)
    // 105 带着 sort=3 去了 102 层，与 113 的 sort=3 撞号 —— JVM 允许。
    expect(await columnOf(db, 105, 'sort')).toBe(3)
    // 原层（101）一个都没被重编号，`112` 的 100 还在。
    expect(await siblingSorts(db, 101)).toEqual([
      ['103', 1], ['104', 2], ['106', 4], ['107', 5], ['112', 100],
    ])
    expect(await siblingSorts(db, 102)).toEqual([
      ['108', 1], ['109', 2], ['105', 3], ['113', 3],
    ])
  })

  test('move before/after 把整层压实成 1..n，邻级不受影响', async () => {
    const { db, write } = await harness()
    expect(await write.move(adminContext(), { sourceId: 105, targetId: 106, dropType: 'after' })).toBe(true)
    expect(await siblingSorts(db, 101)).toEqual([
      ['103', 1], ['104', 2], ['106', 3], ['105', 4], ['107', 5], ['112', 6],
    ])
    // 102 层一根手指都没动。
    expect(await siblingSorts(db, 102)).toEqual([['108', 1], ['109', 2], ['113', 3]])
  })

  test('校验失败时一行都不写（事务回滚）', async () => {
    const { db, write } = await harness()
    const before = await siblingSorts(db, 101)
    await expectValidationError(
      write.move(adminContext(), { sourceId: 105, targetId: 108, dropType: 'after' }),
      '拖拽排序仅支持同级节点',
    )
    // 次序判在前，压根没开始写；但这条守的是「以后有人把写挪到校验之前」。
    expect(await siblingSorts(db, 101)).toEqual(before)
    expect(await columnOf(db, 105, 'parent_id')).toBe(101)
  })

  test('新插入的节点立刻可当父级：写侧不缓存树', async () => {
    const { db, write } = await harness()
    await query(db, 
      `INSERT INTO system_dept
        (create_time, update_time, id, updater, creator, name, tenant_id, sort,
         parent_id, status, leader_user_id, phone, email, leaf_flag)
        VALUES (?, NULL, 200, 1, 1, '新部门', 2002, 9, 100, 1, NULL, NULL, NULL, 1)`,
      ['2026-11-24 00:00:00'],
    )
    expect(await write.changeParent(adminContext(), { nodeId: 105, parentId: 200 })).toBe(true)
    expect(await columnOf(db, 105, 'parent_id')).toBe(200)
  })
})
