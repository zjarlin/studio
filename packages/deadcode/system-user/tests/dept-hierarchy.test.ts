import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  buildDeptBreadcrumb,
  buildDeptTree,
  validateDeptParentChange,
  type DeptHierarchyRow,
} from '../backend/index.ts'

/**
 * 部门树的纯逻辑：**完全不碰数据库**。
 *
 * 与 `dept-read.test.ts` 的分工：那一份证明「库里的行怎么变成响应体」
 * （键序、`parent` 的两种形状、`status_dictText` 查不查字典），这一份只证明
 * 「给定的扁平列表怎么变成树 / 面包屑 / 能不能改父级」。拆开之后，这里可以
 * 精确构造真库里不存在的历史脏数据（孤儿、成环、`name` 为 null），而不需要
 * 为了让数据库接受它们去迁就表结构。
 *
 * 与菜单 `hierarchy.test.ts` 的**三处刻意差异**（Kotlin 侧就是两套实现，
 * 别照抄菜单那份的期望值）：
 *
 * 1. 部门的 `name` 可空 —— `keyword` 匹配要先判 null，null 名字算不命中。
 * 2. `leafFlag` 的覆写在 `dept-read.ts` 的 `withDeptChildren`（序列化层），
 *    不在这一层；这一层只管分组与剪枝，返回的节点仍带库里那一列。
 * 3. `parentId = '0'` 在 `tree` 上要原样输出 `"0"`（不归成 null），
 *    这一层只负责**判断**它是根，不做归一。
 *
 * 所有输入都假定**已按 `sort ASC, id ASC` 排好**：排序在 SQL 里做，
 * 这一层不再排一次，否则就会出现两份排序规则。
 */

/** 造一行部门；部门没有像菜单 `status` 那样参与树运算的列，所以只留三项必需。 */
function row(
  id: string,
  name: string | null,
  parentId: string | null = null,
): DeptHierarchyRow {
  return { id, name, parentId }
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

describe('部门树', () => {
  test('三种根判定：null、「0」、以及父级不在列表里的孤儿', () => {
    const departments = [
      row('100', '水处理厂', null),
      // `parent_id = 0` 是「挂到根」的历史写法（真库 id=100 就是），不是「去找 0 号节点」。
      row('200', '号为零根', '0'),
      // 孤儿：父级被物理删除后留下的行。它必须仍然出现在顶层，否则它连同整棵子树
      // 一起从「用户表单」的部门选择器里消失，用户看到的是「部门少了」。
      row('300', '孤儿', '404'),
      row('301', '孤儿的子', '300'),
    ]
    const tree = buildDeptTree(departments)
    expect(tree.map((node) => node.name)).toEqual(['水处理厂', '号为零根', '孤儿'])
    expect(tree[2]?.children.map((node) => node.name)).toEqual(['孤儿的子'])
  })

  test('子节点按输入顺序挂载，不重新排序', () => {
    // 输入顺序就是 `sort ASC, id ASC` 的结果；这里故意让编号倒序，
    // 证明树的构建**没有**偷偷按 id 重排（重排会让 SQL 的 sort 失效）。
    const departments = [row('100', '父'), row('99', '子九九', '100'), row('101', '子一零一', '100')]
    expect(buildDeptTree(departments)[0]?.children.map((node) => node.id)).toEqual(['99', '101'])
  })

  test('真库 12 行的形状：一个根、两棵子树、六片叶子', () => {
    // 逐字照抄 182 真库（`support/dept.ts` 的 `DEPT_SEED` 是同一份数据），
    // 只保留这一层关心的三列：id / name / parent_id。
    const departments = [
      row('100', '水处理厂', '0'),
      row('101', '深圳总公司', '100'),
      row('102', '长沙分公司', '100'),
      row('103', '研发部门', '101'),
      row('104', '市场部门', '101'),
      row('105', '测试部门', '101'),
      row('106', '财务部门', '101'),
      row('107', '运维部门', '101'),
      row('108', '市场部门', '102'),
      row('109', '财务部门', '102'),
      row('112', '产品部门', '101'),
      row('113', '支持部门', '102'),
    ]
    const tree = buildDeptTree(departments)
    expect(tree).toHaveLength(1)
    expect(tree[0]?.id).toBe('100')
    expect(tree[0]?.children.map((node) => node.id)).toEqual(['101', '102'])
    expect(tree[0]?.children[0]?.children.map((node) => node.id)).toEqual([
      '103', '104', '105', '106', '107', '112',
    ])
    expect(tree[0]?.children[1]?.children.map((node) => node.id)).toEqual(['108', '109', '113'])
    // 叶子节点的 children 是空数组而不是缺键 —— 前端可以直接 `.length`。
    expect(tree[0]?.children[0]?.children[0]?.children).toEqual([])
  })

  test('keyword 是剪枝不是过滤：命中子行时祖先保留，兄弟子树不带上', () => {
    const departments = [
      row('100', '水处理厂', '0'),
      row('101', '深圳总公司', '100'),
      row('102', '长沙分公司', '100'),
      row('103', '研发部门', '101'),
      row('104', '市场部门', '101'),
    ]
    const pruned = buildDeptTree(departments, '研发')
    // 只剩「水处理厂 → 深圳总公司 → 研发部门」这一条链（182 实测就是这个形状）。
    expect(pruned.map((node) => node.name)).toEqual(['水处理厂'])
    expect(pruned[0]?.children.map((node) => node.name)).toEqual(['深圳总公司'])
    expect(pruned[0]?.children[0]?.children.map((node) => node.name)).toEqual(['研发部门'])
    // 「长沙分公司」整棵子树没有命中，被剪掉。
    expect(pruned.some((node) => node.name === '长沙分公司')).toBe(false)
  })

  test('命中祖先时子级**不留**：剪枝两个方向对称，祖先只作为路径出现', () => {
    // 这一条容易被想成「搜到父级就把子树全带上」，实测不是：Kotlin 的
    // `if (!matches && children.isEmpty()) return null` 对每一层独立判定，
    // 所以搜「总公司」留下的是 100 → 101，而 103 因为既没命中也没有命中的后代
    // 被剪掉。也就是说祖先命中并不豁免后代 —— 好处是搜索结果永远只有命中链，
    // 坏处是搜父级看不到子级（前端要展开得再搜一次）。
    const departments = [
      row('100', '水处理厂', '0'),
      row('101', '深圳总公司', '100'),
      row('103', '研发部门', '101'),
    ]
    const pruned = buildDeptTree(departments, '总公司')
    expect(pruned.map((node) => node.id)).toEqual(['100'])
    expect(pruned[0]?.children.map((node) => node.id)).toEqual(['101'])
    // 103 不在结果里 —— 与「搜『研发』得到 100 → 101 → 103」是同一条规则的两个方向。
    expect(pruned[0]?.children[0]?.children).toEqual([])
  })

  test('keyword 只比 name，大小写不敏感，未命中回空数组', () => {
    const departments = [row('1', 'Devices'), row('2', '设备台账')]
    expect(buildDeptTree(departments, 'dev')).toHaveLength(1)
    expect(buildDeptTree(departments, 'DEV')[0]?.name).toBe('Devices')
    expect(buildDeptTree(departments, '台账')[0]?.name).toBe('设备台账')
    // 没有命中就整棵剪空 —— 不是「全量返回」。
    expect(buildDeptTree(departments, '不存在')).toEqual([])
    // 182 实测：`?keyword=部_` 回 0 行（`_` 不参与，走的是 `String.contains` 不是 LIKE）。
    expect(buildDeptTree([row('1', '部门A')], '部_')).toEqual([])
  })

  test('name 为 null 的行不参与 keyword 匹配，但它挂着的命中子孙能把祖先链拉回来', () => {
    // 部门名可空（真库 12 行都有名字，但表结构允许 null）。Kotlin 是
    // `department.name?.contains(keyword, ignoreCase = true) == true` —— null 算不命中，
    // 但**只要后代命中，它作为必经的祖先仍然出现**。
    const departments = [row('1', null), row('2', '研发部门', '1')]
    expect(buildDeptTree(departments, '研发').map((node) => node.id)).toEqual(['1'])
    expect(buildDeptTree(departments, '研发')[0]?.name).toBeNull()
    // 名字为 null 的行自己永远不会被搜到：搜什么都不会只因为它而留下。
    expect(buildDeptTree([row('1', null), row('2', '别的')], '研发')).toEqual([])
  })

  test('keyword 为 null 时不剪枝（空串由服务层 trim 成 null，这一层只管 null）', () => {
    const departments = [row('1', '甲'), row('2', '乙')]
    expect(buildDeptTree(departments, null)).toHaveLength(2)
    expect(buildDeptTree(departments).map((node) => node.id)).toEqual(['1', '2'])
  })

  test('深链与负数/超长编号都按字符串比较，不进 Number', () => {
    // `system_dept.id` 是 bigint；182 真库是三位数，但表结构与菜单共用同一套
    // 编号来源（雪花/负数历史值）。一旦某处走了 Number，父级判断就会因为丢精度
    // 认错亲，而这一层是唯一的判据。
    const departments = [
      row('-277030977315324', '负号根', null),
      row('9000000000021', '超长编号子', '-277030977315324'),
      row('9000000000022', '超长编号孙', '9000000000021'),
    ]
    const tree = buildDeptTree(departments)
    expect(tree).toHaveLength(1)
    expect(tree[0]?.id).toBe('-277030977315324')
    expect(tree[0]?.children[0]?.children[0]?.id).toBe('9000000000022')
  })

  test('成环的历史数据不会死循环：环上的节点按「父级不在可达集合里」落到顶层', () => {
    // 写路径会拦成环，但 `parent_id` 没有外键约束，历史数据不受写路径约束。
    // 两个节点互指时，`ids.has(parentId)` 恒真 → 谁都不是根 → 两者都从树里消失。
    // 这是 Kotlin 的行为（`filter` 的条件完全相同），此用例把「消失」固定下来，
    // 免得将来有人「修好」成「随便挑一个当根」而与线上分叉。
    const cyclic = [row('1', '环甲', '2'), row('2', '环乙', '1')]
    expect(buildDeptTree(cyclic)).toEqual([])
  })
})

describe('部门面包屑', () => {
  test('从根到叶，children 一律清空', () => {
    const departments = [
      row('100', '水处理厂', '0'),
      row('101', '深圳总公司', '100'),
      row('103', '研发部门', '101'),
    ]
    const nodes = buildDeptBreadcrumb(departments, '103')
    expect(nodes.map((node) => node.id)).toEqual(['100', '101', '103'])
    // 面包屑不需要子树；带上会让前端多渲染一层。
    expect(nodes.map((node) => node.children)).toEqual([[], [], []])
    // 182 实测的 `breadcrumbText` 就是这几段用 ` / ` 拼起来的。
    expect(nodes.map((node) => node.name).join(' / ')).toBe('水处理厂 / 深圳总公司 / 研发部门')
  })

  test('叶子与根各自都是合法输入：根只回它自己', () => {
    const departments = [row('100', '水处理厂', '0'), row('101', '深圳总公司', '100')]
    // 182 实测 `breadcrumb?nodeId=100` 只有 1 个节点。
    expect(buildDeptBreadcrumb(departments, '100').map((node) => node.id)).toEqual(['100'])
  })

  test('parent_id = 0 是「到根为止」，不是「去找 0 号节点」', () => {
    const departments = [row('100', '水处理厂', '0'), row('101', '深圳总公司', '100')]
    expect(buildDeptBreadcrumb(departments, '101').map((node) => node.id)).toEqual(['100', '101'])
  })

  test('父级不在表里时把它当根：链到孤儿就停', () => {
    // 孤儿自己的 `parent_id` 指向已删除的行 —— 面包屑不能再往上走，
    // 也不该报「树节点不存在」（那个节点自己是存在的）。
    const departments = [row('300', '孤儿', '404'), row('301', '孤儿的子', '300')]
    expect(buildDeptBreadcrumb(departments, '301').map((node) => node.id)).toEqual(['300', '301'])
  })

  test('成环时不死循环，长度由 visited 收住', () => {
    // `visited.has` 必须显式判，`Set.add` 返回 Set 本身（恒真）——
    // 写进 `while` 条件等于没有防护，线上表现是请求卡死。
    const cyclic = [row('1', '环甲', '2'), row('2', '环乙', '1')]
    // 1 → 2（2 的父级 1 已访问）→ 停；reverse 后是 2 → 1。
    expect(buildDeptBreadcrumb(cyclic, '1').map((node) => node.id)).toEqual(['2', '1'])
  })

  test('找不到节点是「树节点不存在: <id>」，不是空数组', () => {
    const departments = [row('100', '水处理厂', '0')]
    // 182 实测 `breadcrumb?nodeId=1` / `?nodeId=0` 都是 400 这句。
    expectValidationError(() => buildDeptBreadcrumb(departments, '1'), '树节点不存在: 1')
    expectValidationError(() => buildDeptBreadcrumb(departments, '0'), '树节点不存在: 0')
    // 空表也一样，而不是返回空数组让前端画出空面包屑。
    expectValidationError(() => buildDeptBreadcrumb([], '100'), '树节点不存在: 100')
  })
})

describe('部门父子关系校验', () => {
  const departments = [
    row('100', '水处理厂', '0'),
    row('101', '深圳总公司', '100'),
    row('103', '研发部门', '101'),
  ]

  test('挂到根一律放行（null 与「0」都是根）', () => {
    // 这行现在挂在 101 下，改挂到根不需要爬链。
    expect(() => validateDeptParentChange(departments, '103', null)).not.toThrow()
    expect(() => validateDeptParentChange(departments, '103', '0')).not.toThrow()
  })

  test('nodeId 不存在优先报，文案带它的编号', () => {
    // 顺序是契约：先判 nodeId 存在，再判 parentId。换顺序会换文案 ——
    // 比如「节点不存在」与「父节点不存在」两条都成立时，得先报前者。
    expectValidationError(
      () => validateDeptParentChange(departments, '424242', '101'),
      '树节点不存在: 424242',
    )
    // 连挂到根也一样 —— 那一句 return 在存在性判断**之后**。
    expectValidationError(
      () => validateDeptParentChange(departments, '424242', null),
      '树节点不存在: 424242',
    )
  })

  test('不能设置自己为父节点', () => {
    expectValidationError(
      () => validateDeptParentChange(departments, '101', '101'),
      '不能设置自己为父节点',
    )
  })

  test('parentId 不存在报「树节点不存在: <parentId>」', () => {
    expectValidationError(
      () => validateDeptParentChange(departments, '100', '424242'),
      '树节点不存在: 424242',
    )
  })

  test('不能把自己的子孙设为父节点，否则成环', () => {
    // 把「水处理厂」挂到它的孙子「研发部门」下面 → 100 → 101 → 103 → 100。
    expectValidationError(
      () => validateDeptParentChange(departments, '100', '103'),
      '不能设置自己的子节点为父节点',
    )
    // 挂到直接子节点下面同样是环，文案一致。
    expectValidationError(
      () => validateDeptParentChange(departments, '100', '101'),
      '不能设置自己的子节点为父节点',
    )
    // 合法的兄弟互挂不受影响。
    const siblings = [row('1', '甲'), row('2', '乙'), row('3', '丙')]
    expect(() => validateDeptParentChange(siblings, '3', '1')).not.toThrow()
  })

  test('历史数据已带成环时也能跳出：visited 收住爬链', () => {
    // 脏数据 1 → 2 → 1，再拿 3 去挂到 2 下面。爬链会经过 1、2 然后回到 1，
    // 不能因此卡死；结果是「没有找到 3」→ 放行。
    const cyclic = [row('1', '环甲', '2'), row('2', '环乙', '1'), row('3', '丙')]
    expect(() => validateDeptParentChange(cyclic, '3', '2')).not.toThrow()
    // 但真要成环的那一步仍然拦得住：把 1 挂到 2 下面（2 的父级就是 1）。
    expectValidationError(
      () => validateDeptParentChange(cyclic, '1', '2'),
      '不能设置自己的子节点为父节点',
    )
  })
})
