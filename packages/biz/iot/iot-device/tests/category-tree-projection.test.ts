// 分类树的服务端投影契约（`backend/service/category-tree.ts`）。
//
// 对拍对象是 Kotlin 的 `PersistentGraphOperations.findGraph()` →
// `Graph.toTree()` → `filterTree()` 那三段。每条断言都对应 Kotlin 里一句可指名的
// 语句，改了那边这里就该红；反过来这里绿了也不代表前端页面好看 —— 那归浏览器验收。
import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_GRAPH_VERSION,
  filterCategoryTree,
  projectCategoryTree,
  type CategoryEdgeRow,
  type CategoryNodeRow,
  type CategoryTreeNodeView,
} from '../backend/service/category-tree.ts'

/** 「id@层级」清单，便于逐条断言层级与顺序。 */
function shape(nodes: readonly CategoryTreeNodeView[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${node.id}@${depth}${node.sort === undefined ? '' : `#${node.sort}`}`,
    ...shape(node.children, depth + 1)
  ])
}

const rows = (): CategoryNodeRow[] => [
  { id: '2', name: '泵类', namespace: 'iot', nodeType: 'PRODUCT_CATEGORY', sort: 2 },
  { id: '1', name: '阀门', namespace: 'iot', nodeType: 'PRODUCT_CATEGORY', sort: 1 },
  { id: '3', name: '离心泵', namespace: 'iot', nodeType: 'PRODUCT_CATEGORY', sort: 2 },
  { id: '4', name: '螺杆泵', namespace: 'iot', nodeType: 'PRODUCT_CATEGORY', sort: 1 },
  { id: '5', name: '闸阀', namespace: 'iot', nodeType: 'PRODUCT_CATEGORY', sort: 1 }
]

const edges = (): CategoryEdgeRow[] => [
  { fromNodeId: '2', toNodeId: '3', graphVersion: 1 },
  { fromNodeId: '2', toNodeId: '4', graphVersion: 1 },
  { fromNodeId: '1', toNodeId: '5', graphVersion: 1 }
]

describe('projectCategoryTree：完整树', () => {
  test('同级先按 sort 再按 id；children 恒为数组', () => {
    expect(shape(projectCategoryTree(rows(), edges()))).toEqual([
      '1@0#1', '5@1#1',
      '2@0#2', '4@1#1', '3@1#2'
    ])
  })

  test('叶子也带 children: []（el-tree 的对接约定）', () => {
    const tree = projectCategoryTree(rows(), edges())
    const leaf = tree[0]?.children[0]
    expect(leaf?.id).toBe('5')
    expect(leaf?.children).toEqual([])
  })

  test('sort 缺省排在末尾：设备分类没有 sort 列时纯按 id', () => {
    const list: CategoryNodeRow[] = [
      { id: '10', name: 'b', namespace: 'iot', nodeType: 'DEVICE_CATEGORY' },
      { id: '9', name: 'a', namespace: 'iot', nodeType: 'DEVICE_CATEGORY' }
    ]
    expect(shape(projectCategoryTree(list, []))).toEqual(['9@0', '10@0'])
  })

  test('19 位雪花号按数值序，不是字典序；负数 id 排在正数前', () => {
    const list: CategoryNodeRow[] = [
      { id: '9', name: 'n9', namespace: 'iot', nodeType: 'X' },
      { id: '10', name: 'n10', namespace: 'iot', nodeType: 'X' },
      { id: '2080523674778288146', name: 'big', namespace: 'iot', nodeType: 'X' },
      { id: '-3', name: 'neg', namespace: 'iot', nodeType: 'X' }
    ]
    expect(projectCategoryTree(list, []).map((node) => node.id)).toEqual([
      '-3', '9', '10', '2080523674778288146'
    ])
  })

  test('孤儿（父级不在集合里）的边被忽略，节点本身仍作为根出现', () => {
    const list: CategoryNodeRow[] = [{ id: '9', name: '孤儿', namespace: 'iot', nodeType: 'X' }]
    const orphan: CategoryEdgeRow[] = [{ fromNodeId: '404', toNodeId: '9', graphVersion: 1 }]
    expect(shape(projectCategoryTree(list, orphan))).toEqual(['9@0'])
  })

  test('自环（a → a）不会把节点藏掉，也不会无限递归', () => {
    const list: CategoryNodeRow[] = [{ id: '7', name: '自己', namespace: 'iot', nodeType: 'X' }]
    const self: CategoryEdgeRow[] = [{ fromNodeId: '7', toNodeId: '7', graphVersion: 1 }]
    expect(shape(projectCategoryTree(list, self))).toEqual(['7@0'])
  })

  test('整圈成环（a → b → a）不会无限递归，且两个节点都在树里', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: 'a', namespace: 'iot', nodeType: 'X' },
      { id: '2', name: 'b', namespace: 'iot', nodeType: 'X' }
    ]
    const cycle: CategoryEdgeRow[] = [
      { fromNodeId: '1', toNodeId: '2', graphVersion: 1 },
      { fromNodeId: '2', toNodeId: '1', graphVersion: 1 }
    ]
    const tree = projectCategoryTree(list, cycle)
    // Kotlin 的候选是「无入边节点 + 全部节点」，两条都指认成环时以先出现的为根，
    // 另一个作为子节点挂上（它的回边在 `path` 检查里被截断）。
    expect(shape(tree)).toEqual(['1@0', '2@1'])
  })

  test('同一节点被两个父级引用时，每个父级下都出现（Kotlin 没有唯一父级约束）', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: 'p1', namespace: 'iot', nodeType: 'X', sort: 1 },
      { id: '2', name: 'p2', namespace: 'iot', nodeType: 'X', sort: 2 },
      { id: '3', name: 'child', namespace: 'iot', nodeType: 'X', sort: 1 }
    ]
    const multi: CategoryEdgeRow[] = [
      { fromNodeId: '1', toNodeId: '3', graphVersion: 1 },
      { fromNodeId: '2', toNodeId: '3', graphVersion: 1 }
    ]
    expect(shape(projectCategoryTree(list, multi))).toEqual([
      '1@0#1', '3@1#1',
      '2@0#2', '3@1#1'
    ])
  })

  test('同一条边重复登记只挂一次子节点', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: 'p', namespace: 'iot', nodeType: 'X', sort: 1 },
      { id: '2', name: 'c', namespace: 'iot', nodeType: 'X', sort: 1 }
    ]
    const duplicated: CategoryEdgeRow[] = [
      { fromNodeId: '1', toNodeId: '2', graphVersion: 1 },
      { fromNodeId: '1', toNodeId: '2', graphVersion: 1 }
    ]
    expect(shape(projectCategoryTree(list, duplicated))).toEqual(['1@0#1', '2@1#1'])
  })

  test('同 id 的重复行只算一个节点（Kotlin associateBy 覆盖语义）', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: '旧名', namespace: 'iot', nodeType: 'X' },
      { id: '1', name: '新名', namespace: 'iot', nodeType: 'X' }
    ]
    const tree = projectCategoryTree(list, [])
    expect(tree).toHaveLength(1)
    expect(tree[0]?.name).toBe('新名')
  })

  test('版本收敛：只保留最大 graph_version 的边', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: 'p', namespace: 'iot', nodeType: 'X', sort: 1 },
      { id: '2', name: 'c', namespace: 'iot', nodeType: 'X', sort: 1 }
    ]
    const versions: CategoryEdgeRow[] = [
      { fromNodeId: '1', toNodeId: '2', graphVersion: 1 },
      { fromNodeId: '1', toNodeId: '2', graphVersion: 3 }
    ]
    // 版本 1 与 3 都指向同一条父子关系，去重后仍是一层。
    expect(shape(projectCategoryTree(list, versions))).toEqual(['1@0#1', '2@1#1'])
  })

  test('没有边时版本回落到默认值 1（不抛错、不返回空树）', () => {
    expect(DEFAULT_GRAPH_VERSION).toBe(1)
    expect(projectCategoryTree(rows(), []).length).toBeGreaterThan(0)
  })

  test('namespace 先筛节点再建图：父在别的命名空间时子节点各自成根', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: 'p', namespace: 'other', nodeType: 'X', sort: 1 },
      { id: '2', name: 'c', namespace: 'iot', nodeType: 'X', sort: 1 }
    ]
    const linked: CategoryEdgeRow[] = [{ fromNodeId: '1', toNodeId: '2', graphVersion: 1 }]
    expect(shape(projectCategoryTree(list, linked, { namespace: 'iot' }))).toEqual(['2@0#1'])
  })

  test('空集合与全是别的 namespace 都回空数组，不是 undefined', () => {
    expect(projectCategoryTree([], [])).toEqual([])
    expect(projectCategoryTree(rows(), edges(), { namespace: 'nope' })).toEqual([])
  })

  test('不修改入参', () => {
    const source = rows()
    const before = JSON.stringify(source)
    projectCategoryTree(source, edges())
    expect(JSON.stringify(source)).toBe(before)
  })
})

describe('projectCategoryTree：类型流（nodeTypeFlow）', () => {
  const typed = (): CategoryNodeRow[] => [
    { id: '1', name: '站点', namespace: 'iot', nodeType: 'SITE', sort: 1 },
    { id: '2', name: '区域', namespace: 'iot', nodeType: 'AREA', sort: 1 },
    { id: '3', name: '设备', namespace: 'iot', nodeType: 'DEVICE', sort: 1 },
    { id: '4', name: '游离设备', namespace: 'iot', nodeType: 'DEVICE', sort: 2 }
  ]
  const typedEdges = (): CategoryEdgeRow[] => [
    { fromNodeId: '1', toNodeId: '2', graphVersion: 1 },
    { fromNodeId: '2', toNodeId: '3', graphVersion: 1 }
  ]

  test('三段流只挂到流里声明的下一层，最后一段不再展开', () => {
    expect(shape(projectCategoryTree(typed(), typedEdges(), { nodeTypeFlow: ['SITE', 'AREA', 'DEVICE'] })))
      .toEqual(['1@0#1', '2@1#1', '3@2#1'])
  })

  test('中间一段的类型在流里跳过时，子节点不出现（不是「直连到底」）', () => {
    expect(shape(projectCategoryTree(typed(), typedEdges(), { nodeTypeFlow: ['SITE', 'DEVICE'] })))
      .toEqual(['1@0#1'])
  })

  test('流里没出现的类型整支不出现在结果里', () => {
    expect(shape(projectCategoryTree(typed(), typedEdges(), { nodeTypeFlow: ['AREA'] }))).toEqual(['2@0#1'])
  })

  test('逗号与重复参数两种形状等价（Kotlin 的 flatMap { split(",") }）', () => {
    const joined = projectCategoryTree(typed(), typedEdges(), { nodeTypeFlow: ['SITE,AREA'] })
    const repeated = projectCategoryTree(typed(), typedEdges(), { nodeTypeFlow: ['SITE', 'AREA'] })
    expect(shape(joined)).toEqual(shape(repeated))
    expect(shape(joined)).toEqual(['1@0#1', '2@1#1'])
  })

  test('首两段同类型时，被同类型父节点引用的节点不算根', () => {
    const list: CategoryNodeRow[] = [
      { id: '1', name: '根', namespace: 'iot', nodeType: 'DEVICE_CATEGORY', sort: 1 },
      { id: '2', name: '子', namespace: 'iot', nodeType: 'DEVICE_CATEGORY', sort: 1 }
    ]
    const linked: CategoryEdgeRow[] = [{ fromNodeId: '1', toNodeId: '2', graphVersion: 1 }]
    expect(shape(projectCategoryTree(list, linked, { nodeTypeFlow: ['DEVICE_CATEGORY', 'DEVICE_CATEGORY'] })))
      .toEqual(['1@0#1', '2@1#1'])
  })

  test('空白流等于完整树', () => {
    expect(shape(projectCategoryTree(rows(), edges(), { nodeTypeFlow: ['', '  '] })))
      .toEqual(shape(projectCategoryTree(rows(), edges())))
  })
})

describe('filterCategoryTree：关键词是自底向上剪枝', () => {
  test('命中子节点时保留祖先路径，兄弟子树整支不要', () => {
    const tree = projectCategoryTree(rows(), edges())
    expect(shape(filterCategoryTree(tree, '离心'))).toEqual(['2@0#2', '3@1#2'])
  })

  test('命中父节点时子节点仍逐条判定（父命中不整支保留）', () => {
    const tree = projectCategoryTree(rows(), edges())
    expect(shape(filterCategoryTree(tree, '阀门'))).toEqual(['1@0#1'])
  })

  test('大小写不敏感；空白与缺省等价于不裁剪', () => {
    const mixed: CategoryNodeRow[] = [{ id: '1', name: 'PumpStation', namespace: 'iot', nodeType: 'X' }]
    const tree = projectCategoryTree(mixed, [])
    expect(filterCategoryTree(tree, 'pump')).toHaveLength(1)
    expect(filterCategoryTree(tree, 'PUMP')).toHaveLength(1)
    for (const blank of [undefined, null, '', '   ']) {
      expect(filterCategoryTree(tree, blank)).toHaveLength(1)
    }
  })

  test('一个都不命中时回空数组', () => {
    expect(filterCategoryTree(projectCategoryTree(rows(), edges()), '不存在的分类')).toEqual([])
  })

  test('只裁副本：入参树的 children 不被改', () => {
    const tree = projectCategoryTree(rows(), edges())
    const before = JSON.stringify(tree)
    filterCategoryTree(tree, '离心')
    expect(JSON.stringify(tree)).toBe(before)
  })
})
