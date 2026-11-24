import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError, type CallContext } from '@zjarlin/platform-http/shared'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/system-api/backend'
import {
  MenuReadService,
  MenuTreeWriteService,
  reorderMenuSiblings,
  validateMenuParentChange,
  type MenuHierarchyRow,
} from '../backend/index.ts'
import { insertMenuRow, insertMetadataRow, openMenuWriteSqlite, readMenuRow, readOverrides, seedCommonStatus } from './support/menu.ts'

/**
 * `/system/menu` **树写侧**（`change-parent` / `move`）的语义测试。
 *
 * 与宿主 `backend-ts/tests/contracts/menu.test.ts` 的分工同读侧那一对：
 * 那份证明**协议**（路由、405/404/401 次序、信封形状），这一份证明**语义** ——
 * `dropType` / `source` / `target` 的判定次序、`0` 与 `NULL` 不同层、
 * 重排算法、写库范围（哪些行被写、哪些列被写）。
 *
 * 走真 sql.js 库而不是记录式假库：这一层真正会错的地方全在**次序**上，
 * 一个只回放预置结果的假 session 会把「`dropType` 校验先于 source 存在性」
 * 这类错误跑成绿。
 *
 * 182 真库键链（`wt_jvm_post` / `wt_dept_cmp`，探针 `pv45`/`pv46`/`pv51`/`pv52`/
 * `pv53`/`pv54`/`pv70`）：`2:0`、`1083:2`、`1084.parent_id = 1083`、
 * `1185` 的子是 `5(sort 1) / 1186(sort 2) / 1200(sort 3)`、
 * `1084` 的子是 `1089(1) / 1085(2) / 1086(3)`、`1186` 有 8 个子。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的调用上下文（菜单没有 `tenant_id`，`visitTenantId` 不参与判定）。 */
function adminContext(): CallContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: 2002, permissions: [], roles: [] },
    visitTenantId: 2002,
  }
}

/**
 * 夹具：把 182 上的键链原样搬过来。
 *
 * `1186` 的 8 个子用真编号（`1193/1187/2714/1209/2726/2731/2721/2724`），因为
 * 「移动一个有 8 个子的节点」在 182 上是常见的真实操作，而「有子节点」这条
 * 判据在 `move` 里恰好不参与 —— 用真实形状才能证明这一点。
 */
async function harness(): Promise<{
  readonly db: Db
  readonly write: MenuTreeWriteService
}> {
  const handle = await openMenuWriteSqlite()
  opened.push(handle)
  const db = handle.db
  await seedCommonStatus(db)
  await insertMenuRow(db, { id: 1, name: '根' })
  await insertMenuRow(db, { id: 2, name: '二级', parentId: 0, sort: 1 })
  await insertMenuRow(db, { id: 1001, name: '真叶子' })
  await insertMenuRow(db, { id: 1083, name: 'API 日志', parentId: 2, sort: 4 })
  await insertMenuRow(db, { id: 1084, name: '错误日志', parentId: 1083, sort: 2 })
  await insertMenuRow(db, { id: 1085, name: '子 A', parentId: 1084, sort: 2 })
  await insertMenuRow(db, { id: 1086, name: '子 B', parentId: 1084, sort: 3 })
  await insertMenuRow(db, { id: 1089, name: '子 C', parentId: 1084, sort: 1 })
  await insertMenuRow(db, { id: 1185, name: '工作流程', parentId: 0, sort: 50 })
  await insertMenuRow(db, { id: 5, name: 'OA 示例', parentId: 1185, sort: 1 })
  await insertMenuRow(db, { id: 1186, name: '流程管理', parentId: 1185, sort: 2 })
  await insertMenuRow(db, { id: 1200, name: '审批中心', parentId: 1185, sort: 3 })
  for (const [id, sort] of [[1193, 1], [1187, 2], [2714, 3], [1209, 4],
    [2726, 5], [2731, 6], [2721, 10], [2724, 11]] as const) {
    await insertMenuRow(db, { id, name: `子${id}`, parentId: 1186, sort })
  }
  return { db, write: new MenuTreeWriteService(db, new MenuReadService(db)) }
}

/** 断言校验类错误：`kind === 'validation'` 且文案逐字相同。 */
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

/** 某一层的 `id → sort` 现况（按 `sort, id` 出，方便与 182 的逐行输出对拍）。 */
async function siblingsOf(db: Db, parentId: number | null): Promise<string> {
  const result = await db.query<{ id: unknown; sort: unknown }>(
    parentId === null
      ? 'SELECT id, sort FROM system_menu WHERE parent_id IS NULL ORDER BY sort, id'
      : 'SELECT id, sort FROM system_menu WHERE parent_id = ? ORDER BY sort, id',
    parentId === null ? [] : [parentId],
  )
  return result.rows.map((row) => `${String(row.id)}:${String(row.sort)}`).join(',')
}

// ─────────────────────────── change-parent ───────────────────────────

describe('changeParent', () => {
  test('正常转移：只写 parent_id 与 update_time', async () => {
    const { db, write } = await harness()
    const before = await readMenuRow(db, 1186)
    expect(await write.changeParent(adminContext(), { nodeId: 1186, parentId: 1083 })).toBe(true)
    const after = await readMenuRow(db, 1186)
    expect(after?.parent_id).toBe(1083)
    expect(after?.update_time).not.toBe(before?.update_time)
    // 其余 16 列一位不动（`pv54`：`updater` / `creator` 不碰，`create_time` 不变）。
    expect(after?.name).toBe('流程管理')
    expect(after?.sort).toBe(2)
    expect(after?.create_time).toBe(before?.create_time)
    expect(after?.updater).toBe(null)
    expect(after?.creator).toBe(null)
    // 8 个子一个没动。
    expect(await siblingsOf(db, 1186)).toBe('1193:1,1187:2,2714:3,1209:4,2726:5,2731:6,2721:10,2724:11')
  })

  test('parentId 缺键 / null / 0 / "null" / "" 一律归根（写 SQL NULL）', async () => {
    const { db, write } = await harness()
    // `pv45`：`0` 与 `update` 的 `0` 方向相反 —— 这里 `0` 落 NULL。
    for (const body of [
      { nodeId: 1186 },
      { nodeId: 1186, parentId: null },
      { nodeId: 1186, parentId: 0 },
      { nodeId: 1186, parentId: 'null' },
      { nodeId: 1186, parentId: '' },
    ] as const) {
      await write.changeParent(adminContext(), { nodeId: 1186, parentId: 1185 })
      expect((await readMenuRow(db, 1186))?.parent_id).toBe(1185)
      expect(await write.changeParent(adminContext(), body)).toBe(true)
      expect((await readMenuRow(db, 1186))?.parent_id).toBe(null)
    }
  })

  test('悬空 nodeId / parentId 都是 400 树节点不存在', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 424242, parentId: 1185 }),
      '树节点不存在: 424242',
    )
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 1186, parentId: 424242 }),
      '树节点不存在: 424242',
    )
  })

  test('自指与成环的两种文案', async () => {
    const { db, write } = await harness()
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 1186, parentId: 1186 }),
      '不能设置自己为父节点',
    )
    // 1186 是 1185 的子，把 1185 挂到 1186 下面是成环。
    await expectValidationError(
      write.changeParent(adminContext(), { nodeId: 1185, parentId: 1186 }),
      '不能设置自己的子节点为父节点',
    )
    // 两条都没落库。
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(1185)
    expect((await readMenuRow(db, 1185))?.parent_id).toBe(0)
  })

  test('形状错误：nodeId 的六种坏值与 parentId 的容器形状', async () => {
    const { write } = await harness()
    for (const body of [
      {},
      { nodeId: null },
      { nodeId: 'null' },
      { nodeId: '' },
      { nodeId: true },
      { nodeId: [] },
      { nodeId: 1186, parentId: true },
      { nodeId: 1186, parentId: [] },
    ] as Readonly<Record<string, unknown>>[]) {
      await expectValidationError(write.changeParent(adminContext(), body), LEGACY_BODY_SHAPE_ERROR)
    }
    // `parentId: 1.9` 截断成 1，正常执行（`pv45`）。
    expect(await write.changeParent(adminContext(), { nodeId: 1186, parentId: 1.9 })).toBe(true)
  })

  test('写 metadata：overrides 多出 parentId，归根是 "0"', async () => {
    const { db, write } = await harness()
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"keep":"z"}' })
    await write.changeParent(adminContext(), { nodeId: 1186, parentId: 1083 })
    // `pv52`：`MenuOverrides.afterUpdate` 对树操作同样生效。
    expect(await readOverrides(db, 1186)).toEqual({ keep: 'z', parentId: '1083' })
    await write.changeParent(adminContext(), { nodeId: 1186, parentId: 0 })
    // 归根写 `"0"`（不是 `""`、不是 `"null"`）。
    expect(await readOverrides(db, 1186)).toEqual({ keep: 'z', parentId: '0' })
  })

  test('父行与子行的 metadata 都不动（record 只对 source 调一次）', async () => {
    const { db, write } = await harness()
    await insertMetadataRow(db, { id: 'p1083', menuId: 1083, overrides: '{"k":"p"}' })
    await insertMetadataRow(db, { id: 'p1085', menuId: 1085, overrides: '{"k":"c"}' })
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"k":"s"}' })
    await write.changeParent(adminContext(), { nodeId: 1186, parentId: 1083 })
    expect(await readOverrides(db, 1083)).toEqual({ k: 'p' })
    expect(await readOverrides(db, 1085)).toEqual({ k: 'c' })
    expect(await readOverrides(db, 1186)).toEqual({ k: 's', parentId: '1083' })
  })
})

// ────────────────────────────── move ──────────────────────────────

describe('move', () => {
  test('dropType 的判定先于一切：大小写敏感，"" 与 123 是那句 400', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1200, targetId: 5 }),
      LEGACY_BODY_SHAPE_ERROR,
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1200, targetId: 5, dropType: null }),
      LEGACY_BODY_SHAPE_ERROR,
    )
    for (const dropType of ['INNER', 'inner ', 'Inner', '', 123, true]) {
      await expectValidationError(
        write.move(adminContext(), { sourceId: 1200, targetId: 5, dropType }),
        '请求参数 dropType 只能是 before、after 或 inner',
      )
    }
    // `dropType` 先于 source 存在性：源不存在也报 dropType。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 424242, targetId: 5, dropType: 'INNER' }),
      '请求参数 dropType 只能是 before、after 或 inner',
    )
  })

  test('source 先于 target 查（同一次请求只报 source）', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.move(adminContext(), { sourceId: 424242, targetId: 424243, dropType: 'before' }),
      '树节点不存在: 424242',
    )
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1200, targetId: 424243, dropType: 'before' }),
      '树节点不存在: 424243',
    )
  })

  test('move inner 等价于 change-parent，且 0 不是归根', async () => {
    const { db, write } = await harness()
    expect(await write.move(adminContext(), { sourceId: 1186, targetId: 1083, dropType: 'inner' })).toBe(true)
    const row1186 = await readMenuRow(db, 1186)
    expect(row1186?.parent_id).toBe(1083)
    // `pv51`：`inner` 到 `0` 回 `400 树节点不存在: 0`，与 `change-parent` 的归根相反。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1200, targetId: 0, dropType: 'inner' }),
      '树节点不存在: 0',
    )
    // `inner` 的自指由 `validateMenuParentChange` 给出。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1186, targetId: 1186, dropType: 'inner' }),
      '不能设置自己为父节点',
    )
  })

  test('move inner 只写 source 一行，父行 update_time 不动', async () => {
    const { db, write } = await harness()
    const parentBefore = await readMenuRow(db, 1083)
    await write.move(adminContext(), { sourceId: 1186, targetId: 1083, dropType: 'inner' })
    // `pv53`：只写 source 的 `parent_id` + `update_time`。
    expect((await readMenuRow(db, 1186))?.parent_id).toBe(1083)
    expect((await readMenuRow(db, 1083))?.update_time).toBe(parentBefore?.update_time)
    expect((await readMenuRow(db, 1083))?.sort).toBe(parentBefore?.sort)
  })

  test('非同级拖拽是 400，NULL 与 0 是不同层', async () => {
    const { db, write } = await harness()
    // 1185 的父是 0，1083 的父是 2 —— 不同层。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1083, targetId: 1185, dropType: 'before' }),
      '拖拽排序仅支持同级节点',
    )
    // `pv70`：`1085` 的父是 1084，`1185` 的父是 0 —— 也不同层。
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1085, targetId: 1185, dropType: 'after' }),
      '拖拽排序仅支持同级节点',
    )
    // 一条都没落库。
    expect(await siblingsOf(db, null)).toBe('1:1,1001:1')
    expect(await siblingsOf(db, 1185)).toBe('5:1,1186:2,1200:3')
  })

  test('同级重排：整层压成 1..n，三行都刷新', async () => {
    const { db, write } = await harness()
    const before = {
      5: await readMenuRow(db, 5),
      1186: await readMenuRow(db, 1186),
      1200: await readMenuRow(db, 1200),
    }
    // `pv52`：`move 1200 before 5` → `1200=1 5=2 1186=3`。
    expect(await write.move(adminContext(), { sourceId: 1200, targetId: 5, dropType: 'before' })).toBe(true)
    expect(await siblingsOf(db, 1185)).toBe('1200:1,5:2,1186:3')
    for (const id of [5, 1186, 1200]) {
      const row = await readMenuRow(db, id)
      // 三行的 `update_time` 都变了（`sort` 与 `update_time` 一起写）。
      expect(row?.update_time).not.toBe(before[id as 5 | 1186 | 1200]?.update_time)
      // 只写两列：`parent_id` 与 `name` 一位不动。
      expect(row?.parent_id).toBe(1185)
    }
  })

  test('顺序没变也照样全写（不要写「没变化就跳过」的优化）', async () => {
    const { db, write } = await harness()
    const before5 = await readMenuRow(db, 5)
    // `pv53`：`move 1186 after 5` 排完序与原来一模一样，三行 `update_time` 仍然全写。
    expect(await write.move(adminContext(), { sourceId: 1186, targetId: 5, dropType: 'after' })).toBe(true)
    expect(await siblingsOf(db, 1185)).toBe('5:1,1186:2,1200:3')
    expect((await readMenuRow(db, 5))?.update_time).not.toBe(before5?.update_time)
  })

  test('同级但 source == target 落到「目标节点不在当前层级」', async () => {
    const { write } = await harness()
    await expectValidationError(
      write.move(adminContext(), { sourceId: 1186, targetId: 1186, dropType: 'before' }),
      '目标节点不在当前层级',
    )
  })

  test('重排给整层每一行各写一次 metadata（sort）', async () => {
    const { db, write } = await harness()
    for (const id of [5, 1186, 1200]) {
      await insertMetadataRow(db, { id: `p${id}`, menuId: id, overrides: '{"keep":"k"}' })
    }
    await insertMetadataRow(db, { id: 'p1083', menuId: 1083, overrides: '{"keep":"other"}' })
    await write.move(adminContext(), { sourceId: 1200, targetId: 5, dropType: 'before' })
    // `pv53`：5 / 1186 / 1200 三行的 `overrides` 各多出 `"sort"`。
    expect(await readOverrides(db, 1200)).toEqual({ keep: 'k', sort: '1' })
    expect(await readOverrides(db, 5)).toEqual({ keep: 'k', sort: '2' })
    expect(await readOverrides(db, 1186)).toEqual({ keep: 'k', sort: '3' })
    // 别的层不动。
    expect(await readOverrides(db, 1083)).toEqual({ keep: 'other' })
  })

  test('move inner 的 metadata 只写 parent', async () => {
    const { db, write } = await harness()
    await insertMetadataRow(db, { id: 'p1186', menuId: 1186, overrides: '{"keep":"z"}' })
    await insertMetadataRow(db, { id: 'p1083', menuId: 1083, overrides: '{"keep":"p"}' })
    await write.move(adminContext(), { sourceId: 1186, targetId: 1083, dropType: 'inner' })
    expect(await readOverrides(db, 1186)).toEqual({ keep: 'z', parentId: '1083' })
    expect(await readOverrides(db, 1083)).toEqual({ keep: 'p' })
  })

  test('形状错误：sourceId / targetId 的六种坏值都是同一句', async () => {
    const { write } = await harness()
    for (const body of [
      { dropType: 'before' },
      { sourceId: null, targetId: 5, dropType: 'before' },
      { sourceId: 'null', targetId: 5, dropType: 'before' },
      { sourceId: '', targetId: 5, dropType: 'before' },
      { sourceId: 1200, targetId: [], dropType: 'before' },
      { sourceId: 1200, targetId: 5, dropType: 'before', extra: true },
    ] as Readonly<Record<string, unknown>>[]) {
      const shapeOnly = 'extra' in body
      if (shapeOnly) {
        // 多余的键被 Jackson 忽略（`ignoreUnknown`），不是形状错误。
        expect(await write.move(adminContext(), body)).toBe(true)
        continue
      }
      await expectValidationError(write.move(adminContext(), body), LEGACY_BODY_SHAPE_ERROR)
    }
  })
})

// ─────────────────────── 纯逻辑层（与部门侧对称） ───────────────────────

describe('reorderMenuSiblings', () => {
  /** 一层的兄弟集合：`5:1 / 1186:2 / 1200:3`。 */
  const rows: readonly MenuHierarchyRow[] = [
    { id: '5', name: 'OA', parentId: '1185', status: 0 },
    { id: '1186', name: '流程', parentId: '1185', status: 0 },
    { id: '1200', name: '审批', parentId: '1185', status: 0 },
  ]

  test('before / after / 并列 sort', () => {
    expect(reorderMenuSiblings(rows, '1200', '5', 'before')).toEqual([['1200', 1], ['5', 2], ['1186', 3]])
    expect(reorderMenuSiblings(rows, '1186', '5', 'after')).toEqual([['5', 1], ['1186', 2], ['1200', 3]])
    expect(reorderMenuSiblings(rows, '5', '1200', 'after')).toEqual([['1186', 1], ['1200', 2], ['5', 3]])
  })

  test('source / target 查不到 → 树节点不存在（先 source 后 target）', () => {
    expect(() => reorderMenuSiblings(rows, '9999', '5', 'before')).toThrow('树节点不存在: 9999')
    expect(() => reorderMenuSiblings(rows, '5', '9999', 'before')).toThrow('树节点不存在: 9999')
  })

  test('source == target 也是那一句（同层但被剔出兄弟集合）', () => {
    expect(() => reorderMenuSiblings(rows, '1186', '1186', 'before'))
      .toThrow('目标节点不在当前层级')
  })
})

describe('validateMenuParentChange', () => {
  const rows: readonly MenuHierarchyRow[] = [
    { id: '2', name: '二级', parentId: '0', status: 0 },
    { id: '1083', name: 'API', parentId: '2', status: 0 },
    { id: '1084', name: '错误', parentId: '1083', status: 0 },
    { id: '1085', name: '子 A', parentId: '1084', status: 0 },
  ]

  test('自指 / 子孙 / 悬空三种文案', () => {
    expect(() => validateMenuParentChange(rows, '1083', '1083')).toThrow('不能设置自己为父节点')
    expect(() => validateMenuParentChange(rows, '1083', '1085')).toThrow('不能设置自己的子节点为父节点')
    expect(() => validateMenuParentChange(rows, '424242', '1083')).toThrow('树节点不存在: 424242')
    expect(() => validateMenuParentChange(rows, '1083', '424242')).toThrow('树节点不存在: 424242')
  })

  test('归根（null）与正常转移都放行', () => {
    expect(() => validateMenuParentChange(rows, '1085', null)).not.toThrow()
    expect(() => validateMenuParentChange(rows, '1085', '2')).not.toThrow()
  })
})
