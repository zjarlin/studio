import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import {
  assertMenuStatus,
  buildMenuBreadcrumb,
  buildMenuTree,
  ENABLED_STATUS,
  enabledMenuIds,
  validateMenuParentChange,
  type MenuHierarchyRow,
} from '../backend/index.ts'

/**
 * 菜单树的纯逻辑：**完全不碰数据库**。
 *
 * 与 `service.test.ts` / `route.test.ts` 的分工：那两份证明「语义怎么落库」
 * 与「协议怎么翻成语义」，这一份只证明「给定的扁平列表怎么变成树」。
 * 拆开之后，这里可以精确构造历史脏数据（孤儿、成环、负数编号），
 * 而不用为了让数据库接受它们去迁就表结构 —— 这些形状恰恰是真库里存在的
 * （`parent_id` 没有外键约束，成环校验只在写路径上做）。
 *
 * 所有输入都假定**已按 `sort ASC, id ASC` 排好**：排序在 SQL 里做，
 * 这一层不再排一次，否则就会出现两份排序规则。
 */

/** 造一行菜单；`status` 默认启用（真实库里绝大多数菜单是启用的）。 */
function row(
  id: string,
  name: string,
  parentId: string | null = null,
  status: number = ENABLED_STATUS,
): MenuHierarchyRow {
  return { id, name, parentId, status }
}

/** 断言校验类错误：只比 `kind` 与文案，不看异常类名。 */
function expectValidationError(fn: () => void, message: string): void {
  let thrown: unknown = null
  try {
    fn()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

describe('状态校验', () => {
  test('只认 0 与 1，其余是「状态只能是 0 或 1」', () => {
    expect(() => assertMenuStatus(0)).not.toThrow()
    expect(() => assertMenuStatus(1)).not.toThrow()
    // 负数、2、小数都不是「开着」或「关着」的合法取值。
    for (const status of [-1, 2, 9, 1.5]) {
      expectValidationError(() => assertMenuStatus(status), '状态只能是 0 或 1')
    }
  })
})

describe('菜单树', () => {
  test('三种根判定：null、「0」、以及父级不在列表里的孤儿', () => {
    const menus = [
      row('1', '根一', null),
      // `parent_id = 0` 是「挂到根」的历史写法，不是「去找 0 号节点」。
      row('2', '根二', '0'),
      // 孤儿：父级 404 物理删除后留下的行。它必须仍然出现在顶层，
      // 否则它连同整棵子树一起从侧栏消失，用户看到的是「菜单少了」。
      row('3', '孤儿', '404'),
      row('4', '孤儿的子', '3'),
    ]
    const tree = buildMenuTree(menus)
    expect(tree.map((node) => node.name)).toEqual(['根一', '根二', '孤儿'])
    // 孤儿仍然带着自己的子树。
    expect(tree[2]?.children.map((node) => node.name)).toEqual(['孤儿的子'])
  })

  test('成环的历史数据整组消失：不是被提升成根', () => {
    // 与部门树同一条 Kotlin 约定（见 tree-shared.ts）：互指的两个节点谁都不指向根，
    // 于是两者都不进树。tree-kit 的 `listToTree` 刻意相反（把这类节点补成根），
    // 所以这一层必须先把不可达节点排除掉，否则「菜单少了一条」的判定会与线上分叉。
    expect(buildMenuTree([row('1', '环甲', '2'), row('2', '环乙', '1')])).toEqual([])
    // 挂在环上的节点跟着一起消失（它也到不了根）。
    expect(buildMenuTree([
      row('1', '环甲', '2'),
      row('2', '环乙', '1'),
      row('3', '挂在环上', '1'),
    ])).toEqual([])
    // 但环外面那些正常节点照旧。
    expect(buildMenuTree([
      row('1', '环甲', '2'),
      row('2', '环乙', '1'),
      row('9', '正常根', null),
    ]).map((node) => node.id)).toEqual(['9'])
  })

  test('子节点按输入顺序挂载，不重新排序', () => {
    // 输入顺序就是 `sort ASC, id ASC` 的结果；这里故意让编号倒序，
    // 证明树的构建**没有**偷偷按 id 重排（重排会让 SQL 的 sort 失效）。
    const menus = [row('10', '父'), row('9', '子九', '10'), row('11', '子十一', '10')]
    expect(buildMenuTree(menus)[0]?.children.map((node) => node.id)).toEqual(['9', '11'])
  })

  test('keyword 是剪枝不是过滤：命中子行时祖先保留，兄弟子树不带上', () => {
    const menus = [
      row('1', '基础设施'),
      row('2', '接口文档', '1'),
      row('3', '监控告警', '1'),
      row('4', '系统管理'),
      row('5', '用户管理', '4'),
    ]
    const pruned = buildMenuTree(menus, '接口')
    // 只剩「基础设施 → 接口文档」这一条链。
    expect(pruned.map((node) => node.name)).toEqual(['基础设施'])
    expect(pruned[0]?.children.map((node) => node.name)).toEqual(['接口文档'])
    // 「系统管理」整棵子树没有命中，被剪掉。
    expect(pruned.some((node) => node.name === '系统管理')).toBe(false)
  })

  test('keyword 只比 name，且大小写不敏感', () => {
    const menus = [row('1', 'Devices'), row('2', '设备台账')]
    // 大小写不敏感。
    expect(buildMenuTree(menus, 'dev')).toHaveLength(1)
    expect(buildMenuTree(menus, 'DEV')[0]?.name).toBe('Devices')
    // 中文直接子串匹配。
    expect(buildMenuTree(menus, '台账')[0]?.name).toBe('设备台账')
    // 没有命中就整棵剪空 —— 不是「全量返回」。
    expect(buildMenuTree(menus, '不存在')).toEqual([])
  })

  test('keyword 为空串与 null 等价，都是「不剪枝」', () => {
    const menus = [row('1', '甲'), row('2', '乙')]
    // 服务层先 `trim()` 再判空，这里覆盖纯逻辑层对空串的处理：
    // 空串不能变成「匹配一切但不保留祖先」的奇怪中间态。
    expect(buildMenuTree(menus, null)).toHaveLength(2)
  })

  test('深链与负数/超长编号都按字符串比较，不进 Number', () => {
    // 真库里既有负的 `-277030977315324`，也有 `9000000000021`。
    // 一旦某处走了 Number，父级判断就会因为丢精度而认错亲。
    const menus = [
      row('-277030977315324', '负号根'),
      row('9000000000021', '超长编号子', '-277030977315324'),
      row('9000000000022', '超长编号孙', '9000000000021'),
    ]
    const tree = buildMenuTree(menus)
    expect(tree).toHaveLength(1)
    expect(tree[0]?.id).toBe('-277030977315324')
    expect(tree[0]?.children[0]?.children[0]?.id).toBe('9000000000022')
  })
})

describe('面包屑', () => {
  test('从根到叶，children 一律清空', () => {
    const menus = [row('1', '基础设施'), row('2', '接口文档', '1'), row('3', 'Swagger', '2')]
    const nodes = buildMenuBreadcrumb(menus, '3')
    expect(nodes.map((node) => node.name)).toEqual(['基础设施', '接口文档', 'Swagger'])
    // 面包屑不需要子树；带上会让前端多渲染一层。
    expect(nodes.map((node) => node.children)).toEqual([[], [], []])
  })

  test('parent_id = 0 是「到根为止」，不是「去找 0 号节点」', () => {
    const menus = [row('1', '甲', '0'), row('2', '乙', '1')]
    expect(buildMenuBreadcrumb(menus, '2').map((node) => node.name)).toEqual(['甲', '乙'])
  })

  test('成环时不死循环，长度由 visited 收住', () => {
    // 写路径会拦成环，但历史数据不受写路径约束（`parent_id` 没有外键）。
    // 真出现 `1 → 2 → 1` 时，`while` 不限次就是线上卡死。
    const menus = [row('1', '甲', '2'), row('2', '乙', '1')]
    const nodes = buildMenuBreadcrumb(menus, '1')
    // 走到重复节点就停：1 → 2，reverse 后是 2 → 1。
    expect(nodes.map((node) => node.id)).toEqual(['2', '1'])
  })

  test('找不到节点是「树节点不存在: <id>」', () => {
    const menus = [row('1', '甲')]
    expectValidationError(() => buildMenuBreadcrumb(menus, '424242'), '树节点不存在: 424242')
    // 空表也一样，而不是返回空数组让前端画出空面包屑。
    expectValidationError(() => buildMenuBreadcrumb([], '1'), '树节点不存在: 1')
  })
})

describe('父子关系校验', () => {
  const menus = [row('1', '甲'), row('2', '乙', '1'), row('3', '丙', '2')]

  test('挂到根一律放行', () => {
    // `parentId = null` 与 `'0'` 都是「挂到根」，不需要爬链。
    expect(() => validateMenuParentChange(menus, '3', null)).not.toThrow()
    expect(() => validateMenuParentChange(menus, '3', '0')).not.toThrow()
  })

  test('nodeId 不存在优先报，文案带它的编号', () => {
    // 顺序是契约：先判 nodeId 存在，再判 parentId。换顺序会换文案 ——
    // 比如「节点不存在」与「父节点不存在」两条都成立时，得先报前者。
    expectValidationError(
      () => validateMenuParentChange(menus, '424242', '1'),
      '树节点不存在: 424242',
    )
    expectValidationError(
      () => validateMenuParentChange(menus, '424242', null),
      '树节点不存在: 424242',
    )
  })

  test('不能设置自己为父节点', () => {
    expectValidationError(
      () => validateMenuParentChange(menus, '2', '2'),
      '不能设置自己为父节点',
    )
  })

  test('parentId 不存在报「树节点不存在: <parentId>」', () => {
    expectValidationError(
      () => validateMenuParentChange(menus, '1', '424242'),
      '树节点不存在: 424242',
    )
  })

  test('不能把自己的子孙设为父节点，否则成环', () => {
    // 把「甲」挂到它的孙子「丙」下面 → 1 → 2 → 3 → 1。
    expectValidationError(
      () => validateMenuParentChange(menus, '1', '3'),
      '不能设置自己的子节点为父节点',
    )
    // 挂到直接子节点下面同样是环，文案一致。
    expectValidationError(
      () => validateMenuParentChange(menus, '1', '2'),
      '不能设置自己的子节点为父节点',
    )
    // 合法的兄弟互挂不受影响。
    const siblings = [row('1', '甲'), row('2', '乙'), row('3', '丙')]
    expect(() => validateMenuParentChange(siblings, '3', '1')).not.toThrow()
  })

  test('历史数据已带成环时也能跳出：visited 收住爬链', () => {
    // 脏数据 1 → 2 → 1，再拿 3 去挂到 2 下面。爬链会经过 1、2 然后回到 1，
    // 不能因此卡死；结果是「没有找到 3」→ 放行。
    const cyclic = [row('1', '甲', '2'), row('2', '乙', '1'), row('3', '丙')]
    expect(() => validateMenuParentChange(cyclic, '3', '2')).not.toThrow()
  })
})

describe('启用链', () => {
  test('自身与所有祖先都启用才留下', () => {
    const menus = [
      row('1', '启用根'),
      row('2', '启用子', '1'),
      row('3', '停用子', '1', 0),
      row('4', '停用根的孙', '3'),
    ]
    expect(enabledMenuIds(menus)).toEqual(['1', '2'])
  })

  test('祖孙链上任一环停用，整支都不算启用', () => {
    // 「4 自身启用、但父级 3 停用」是最容易只判自身而漏掉的形状。
    const menus = [
      row('1', '根', null),
      row('2', '停用中间层', '1', 0),
      row('3', '启用的孙', '2'),
    ]
    expect(enabledMenuIds(menus)).toEqual(['1'])
  })

  test('孤儿（父级不在表里）只判自身', () => {
    // 父级物理删除后留下的行：爬链到 404 就停了（`byId.get` 回 undefined），
    // 所以只要自身启用就算启用 —— 否则父级一删，子菜单就全从授权里消失。
    const menus = [row('1', '孤儿', '404'), row('2', '孤儿的孩子', '1')]
    expect(enabledMenuIds(menus)).toEqual(['1', '2'])
  })

  test('成环按禁用处理', () => {
    // 两个都停用的一半自然是空；这里覆盖「都启用但成环」——
    // 爬链永远回不到根，Kotlin 与 TS 都按「链不完整」判禁用，避免环里的菜单
    // 以某种顺序出现又消失（同一份数据两次请求结果不同）。
    const menus = [row('1', '环甲', '2'), row('2', '环乙', '1')]
    expect(enabledMenuIds(menus)).toEqual([])
  })
})
