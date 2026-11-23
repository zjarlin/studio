// 分类树的行为契约：建树与剪枝交给 tree-kit 之后，业务侧只该剩下「同级怎么排」。
// 用 bun:test 与本包其余用例一致（`bun test tests`）。
import { describe, expect, test } from 'bun:test'
import { buildCategoryTree } from '../standalone/store.ts'
import type { CategoryRecord } from '../shared/index.ts'

/** 建树结果摊成「id@层级」清单，便于按顺序断言。 */
function shape(nodes: readonly CategoryRecord[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${String(node.id)}@${depth}${node.sort === undefined ? '' : `#${node.sort}`}`,
    ...shape(node.children ?? [], depth + 1)
  ])
}

const rows = (): CategoryRecord[] => [
  { id: '2', name: '泵类', parentId: null, sort: 2 },
  { id: '1', name: '阀门', parentId: null, sort: 1 },
  { id: '3', name: '离心泵', parentId: '2', sort: 2 },
  { id: '4', name: '螺杆泵', parentId: '2', sort: 1 },
  { id: '5', name: '闸阀', parentId: '1', sort: 1 }
]

describe('buildCategoryTree：建树', () => {
  test('同级按 sort 升序，子节点挂在正确父级下', () => {
    expect(shape(buildCategoryTree(rows()))).toEqual([
      '1@0#1', '5@1#1',
      '2@0#2', '4@1#1', '3@1#2'
    ])
  })

  test('同 sort 时按名称拼音排：换入参顺序不影响结果', () => {
    const tie = (): CategoryRecord[] => [
      { id: 'b', name: '乙', parentId: null, sort: 1 },
      { id: 'a', name: '甲', parentId: null, sort: 1 }
    ]
    expect(buildCategoryTree(tie()).map((node) => node.id)).toEqual(
      buildCategoryTree([...tie()].reverse()).map((node) => node.id)
    )
  })

  test('空 children 不写：调用方据此把叶子当叶子', () => {
    const tree = buildCategoryTree(rows())
    const leaf = tree[0]?.children?.[0]
    expect(leaf?.id).toBe('5')
    expect('children' in (leaf ?? {})).toBe(false)
  })

  test('孤儿（父级不在集合里）仍是根，不会整条消失', () => {
    const tree = buildCategoryTree([{ id: '9', name: '孤儿', parentId: '404', sort: 1 }])
    expect(tree.map((node) => node.id)).toEqual(['9'])
  })

  test('不修改入参', () => {
    const source = rows()
    const before = JSON.stringify(source)
    buildCategoryTree(source)
    expect(JSON.stringify(source)).toBe(before)
  })
})

describe('buildCategoryTree：关键词是剪枝', () => {
  test('命中子节点时祖先保留，兄弟子树不带上', () => {
    // 只有「离心泵」命中 → 保留「泵类 → 离心泵」这条链，螺杆泵与阀门整支不要。
    expect(shape(buildCategoryTree(rows(), '离心'))).toEqual(['2@0#2', '3@1#2'])
  })

  test('命中父节点时子节点逐条判定：未命中的子不要，兄弟整支也不要', () => {
    // 旧实现（迁移前）这里会保留「闸阀」——但只是因为 `{ ...node }` 展开时把没被
    // filter 递归清掉的 children 一起带了出来；一旦某个子节点恰好也命中，其余未命中的
    // 子就会被丢掉。同一个搜索两种结果，取决于「有没有子节点碰巧命中」。
    // 换成 tree-kit 的 `filterTree` 后口径统一：父命中只保住父，子仍然逐条判定。
    expect(shape(buildCategoryTree(rows(), '阀门'))).toEqual(['1@0#1'])
  })

  test('大小写不敏感；空白关键词等于不剪枝', () => {
    const mixed = (): CategoryRecord[] => [{ id: '1', name: 'PumpStation', parentId: null, sort: 1 }]
    expect(buildCategoryTree(mixed(), 'pump')).toHaveLength(1)
    expect(buildCategoryTree(mixed(), 'PUMP')).toHaveLength(1)
    expect(buildCategoryTree(rows(), '   ')).toHaveLength(2)
  })

  test('父命中而子全不命中时不带子（旧实现在这里与「有子命中」自相矛盾）', () => {
    // 这是迁移修掉的真 bug：旧实现
    //   搜「阀门」（父命中、两子都不命中）→ 父 + 两个未命中的子
    //   搜「闸」  （父命中、只有一个子命中）→ 父 + 那个命中的子（另一个未命中的丢了）
    // 同一个语义两种输出，取决于「有没有子节点碰巧命中」。现在两条路径一致：子都逐条判定。
    const tree = buildCategoryTree(rows(), '阀门')
    expect(shape(tree)).toEqual(['1@0#1'])
    expect('children' in (tree[0] ?? {})).toBe(false)
  })

  test('一条都不命中时得到空树', () => {
    expect(buildCategoryTree(rows(), '不存在的名字')).toEqual([])
  })

  test('剪枝结果里的空 children 同样不写', () => {
    const tree = buildCategoryTree(rows(), '离心')
    expect('children' in (tree[0]?.children?.[0] ?? {})).toBe(false)
  })
})
