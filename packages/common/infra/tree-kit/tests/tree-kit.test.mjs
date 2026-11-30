// tree-kit 的行为契约：迁移等价，外加明确修掉旧实现的三个坑（改入参、空 children、静默丢节点）。
// 用 node:test 而不是 bun:test：本包被 Vue 页面直接 import，宿主 `bun run test` 用 node 跑，
// 断言必须能在同一个运行时下复现。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  defaultTreeProps,
  dropUnreachable,
  eachTree,
  filterTree,
  findNode,
  findNodeAll,
  findPath,
  findPathAll,
  findParentId,
  listToTree,
  removeNode,
  treeMap,
  treeToList,
  withoutSubtree
} from '../shared/index.ts'

/** 后台最常见的形状：`id` / `parentId` / `children`，且父节点排在子节点后面（不保证顺序）。 */
const flatMenu = () => [
  { id: 4, parentId: 3, name: '角色授权' },
  { id: 1, parentId: 0, name: '系统管理' },
  { id: 3, parentId: 1, name: '角色管理' },
  { id: 2, parentId: 1, name: '用户管理' },
  { id: 5, parentId: 0, name: '业务中心' }
]

const tree = () => listToTree(flatMenu())

const ids = (nodes) => (nodes ?? []).flatMap((node) => [String(node.id), ...ids(node.children)])

test('listToTree：默认字段 id / parentId / children', () => {
  const roots = listToTree([
    { id: 1, parentId: null, name: 'A' },
    { id: 2, parentId: 1, name: 'A-1' },
    { id: 3, parentId: 2, name: 'A-1-1' }
  ])
  assert.deepEqual(roots.map((node) => node.name), ['A'])
  assert.deepEqual(roots[0].children.map((node) => node.name), ['A-1'])
  assert.deepEqual(roots[0].children[0].children.map((node) => node.name), ['A-1-1'])
})

test('listToTree：父节点缺失时该条成为根，不丢数据', () => {
  const roots = listToTree([
    { id: 1, parentId: 0, name: '根' },
    { id: 9, parentId: 404, name: '孤儿' }
  ])
  assert.deepEqual(roots.map((node) => node.name), ['根', '孤儿'])
})

test('listToTree：不修改入参，也不把上一轮的 children 带进来', () => {
  const list = flatMenu()
  const snapshot = JSON.parse(JSON.stringify(list))
  const first = listToTree(list)
  listToTree(list)
  assert.deepEqual(list, snapshot, '入参必须原样')
  assert.notStrictEqual(first[0], list[1], '返回的是浅拷贝，不是原对象')
})

test('listToTree：入参自带 children 会被丢弃并重建', () => {
  const roots = listToTree([
    { id: 1, parentId: 0, name: '根', children: [{ id: 99, name: '脏数据' }] },
    { id: 2, parentId: 1, name: '子' }
  ])
  assert.deepEqual(ids(roots), ['1', '2'])
})

test('listToTree：叶子不挂空 children（避免表格画出展开箭头）', () => {
  const roots = listToTree([
    { id: 1, parentId: 0, name: '根' },
    { id: 2, parentId: 1, name: '子' }
  ])
  assert.deepEqual(Object.keys(roots[0].children[0]), ['id', 'parentId', 'name'])
})

test('listToTree：id 数字与字符串混用也能挂上父节点', () => {
  const roots = listToTree([
    { id: '1', parentId: 0, name: '根' },
    { id: 2, parentId: '1', name: '子' }
  ])
  assert.deepEqual(ids(roots), ['1', '2'])
})

test('listToTree：成环与自引用不会无限递归，也不丢节点', () => {
  const cyclic = listToTree([
    { id: 1, parentId: 3, name: 'A' },
    { id: 2, parentId: 1, name: 'B' },
    { id: 3, parentId: 2, name: 'C' },
    { id: 4, parentId: 4, name: '自引用' }
  ])
  // 环上的节点连成一条链（每个节点只挂一次），自引用的单独成为根。
  assert.deepEqual(ids(cyclic).sort(), ['1', '2', '3', '4'])
})

test('listToTree：同级顺序与入参一致', () => {
  const roots = listToTree([
    { id: 1, parentId: 0, name: '根' },
    { id: 3, parentId: 1, name: '第二' },
    { id: 2, parentId: 1, name: '第一' }
  ])
  assert.deepEqual(roots[0].children.map((node) => node.name), ['第二', '第一'])
})

test('listToTree：自定义字段映射', () => {
  const roots = listToTree(
    [
      { key: 'a', up: null, title: 'A' },
      { key: 'b', up: 'a', title: 'B' }
    ],
    { id: 'key', parentId: 'up' }
  )
  assert.deepEqual(roots.map((node) => node.title), ['A'])
  assert.deepEqual(roots[0].children.map((node) => node.title), ['B'])
})

test('treeToList 是 listToTree 的逆操作（层序、父先于子）', () => {
  // 层序 = 广度优先：先两条根，再根的孩子们（保持入参相对顺序 3 在 2 前），最后孙子。
  const flat = treeToList(tree())
  assert.deepEqual(flat.map((node) => node.id), [1, 5, 3, 2, 4])
  assert.ok(flat.every((node) => node.children === undefined), '摊平结果不应再带子节点')
})

test('eachTree：深度优先且可用 true 提前结束', () => {
  const visited = []
  eachTree(tree(), (node) => {
    visited.push(node.name)
    return node.name === '角色管理'
  })
  assert.deepEqual(visited, ['系统管理', '角色管理'])
})

test('findNode / findNodeAll：找不到返回 undefined / 空数组', () => {
  assert.equal(findNode(tree(), (node) => node.name === '角色授权').id, 4)
  assert.equal(findNode(tree(), (node) => node.name === '没有'), undefined)
  assert.deepEqual(
    findNodeAll(tree(), (node) => node.parentId === 1).map((node) => node.id),
    [3, 2]
  )
  assert.deepEqual(findNodeAll(tree(), () => false), [])
})

test('findPath：返回根到目标的完整路径', () => {
  assert.deepEqual(
    findPath(tree(), (node) => node.id === 4).map((node) => node.name),
    ['系统管理', '角色管理', '角色授权']
  )
  assert.equal(findPath(tree(), (node) => node.id === 404), undefined)
})

test('findPathAll：父子同时命中时每条路径都返回', () => {
  const paths = findPathAll(tree(), (node) => node.id === 1 || node.id === 3)
  assert.deepEqual(paths.map((path) => path.map((node) => node.id)), [[1], [1, 3]])
})

test('filterTree：保留命中节点的祖先链，子节点仍逐个判定', () => {
  const kept = filterTree(tree(), (node) => node.name === '角色管理')
  assert.deepEqual(kept.map((node) => node.name), ['系统管理'])
  assert.deepEqual(kept[0].children.map((node) => node.name), ['角色管理'])
  // 命中节点下没有命中项的子节点照样被裁掉：「筛出一支」不等于「整支保留」。
  assert.deepEqual(ids(kept).sort(), ['1', '3'])

  assert.deepEqual(ids(filterTree(tree(), () => true)).sort(), ['1', '2', '3', '4', '5'])
  assert.deepEqual(filterTree(tree(), () => false), [])
})

test('filterTree：谓词拿到的是副本，改它不会污染入参', () => {
  const source = tree()
  filterTree(source, (node) => {
    node.name = '被改过'
    return true
  })
  assert.equal(source[0].name, '系统管理')
})

test('treeMap：转换结果挂回同名字段，返回 undefined 的节点连子树一起丢弃', () => {
  const mapped = treeMap(tree(), {
    conversion: (node) => (node.name === '业务中心' ? undefined : { label: node.name })
  })
  assert.deepEqual(mapped.map((item) => item.label), ['系统管理'])
  assert.deepEqual(mapped[0].children.map((item) => item.label), ['角色管理', '用户管理'])
  assert.deepEqual(mapped[0].children[0].children.map((item) => item.label), ['角色授权'])
})

test('treeMap：自定义子节点字段同时作用于读取与写回', () => {
  const source = [{ id: 1, items: [{ id: 2, items: [] }, { id: 3 }] }]
  const mapped = treeMap(source, { children: 'items', conversion: (node) => ({ id: node.id }) })
  assert.deepEqual(mapped[0].items.map((item) => item.id), [2, 3])
  assert.ok(!('children' in mapped[0]))
  // 没有子节点时不挂空数组，避免被树组件判成可展开。
  assert.ok(!('items' in mapped[0].items[1]))
})

test('treeMap：子节点全被丢弃时不挂空 children', () => {
  const mapped = treeMap(tree(), {
    conversion: (node) => (node.parentId === 0 ? { label: node.name } : undefined)
  })
  // 两条根的子节点全部被丢弃，结果里不该留下 `children: []`（会被表格判成可展开）。
  assert.deepEqual(mapped.map((item) => item.label), ['系统管理', '业务中心'])
  assert.ok(mapped.every((item) => !('children' in item)))
})

test('withoutSubtree：编辑时排除自身与整棵子树，兄弟与父级仍是候选', () => {
  const result = withoutSubtree(tree(), 3)
  assert.deepEqual(ids(result).sort(), ['1', '2', '5'])
  assert.deepEqual(withoutSubtree(tree(), 1).map((node) => node.id), [5])
})

test('withoutSubtree：id 混用数字与字符串', () => {
  assert.deepEqual(withoutSubtree([{ id: '7', name: 'X', children: [] }], 7), [])
})

test('withoutSubtree：没有 id（新建）时原样返回同一个数组', () => {
  const source = tree()
  assert.equal(withoutSubtree(source, undefined), source)
  assert.equal(withoutSubtree(source, null), source)
})

test('defaultTreeProps 与 el-tree / el-cascader 的默认约定一致', () => {
  assert.deepEqual(defaultTreeProps, {
    children: 'children',
    label: 'name',
    value: 'id',
    isLeaf: 'leaf',
    emitPath: false
  })
})

test('findParentId：返回直接上级，不是整条路径', () => {
  // 1(系统管理) → 3(角色管理) → 4(角色授权)
  assert.equal(findParentId(tree(), 4), 3)
  assert.equal(findParentId(tree(), 3), 1)
  // 根没有上级。
  assert.equal(findParentId(tree(), 1), undefined)
  // 找不到与「根」共用同一种空值：调用方都不回填。
  assert.equal(findParentId(tree(), 999), undefined)
})

test('findParentId：id 混用数字与字符串都能对上', () => {
  // 菜单主键是 BIGINT，前端拿到 number、后端给 string 的情况都有。
  assert.equal(findParentId(tree(), '4'), 3)
  const stringIds = listToTree(flatMenu().map((row) => ({ ...row, id: String(row.id), parentId: String(row.parentId) })))
  assert.equal(String(findParentId(stringIds, 4)), '3')
})

test('findParentId：能配 fields 换字段名', () => {
  const custom = listToTree(
    [{ key: 'a', up: null, name: 'A' }, { key: 'b', up: 'a', name: 'B' }],
    { id: 'key', parentId: 'up' }
  )
  assert.equal(findParentId(custom, 'b', { id: 'key', parentId: 'up' }), 'a')
})

test('removeNode：摘掉节点与子树，其余节点保持原引用', () => {
  const source = tree()
  const result = removeNode(source, 3)
  assert.deepEqual(ids(result).sort(), ['1', '2', '5'])
  // 「系统管理」被复制了一份（它的 children 变了），但「业务中心」连引用都没换。
  const business = source.find((node) => node.id === 5)
  assert.equal(result.find((node) => node.id === 5), business)
})

test('removeNode：摘空 children 时删掉这个键（空数组会被判成「有子节点」）', () => {
  const result = removeNode(tree(), 3)
  const root = result.find((node) => node.id === 1)
  assert.ok(!('children' in root) || root.children.length > 0)
})

test('removeNode：找不到时返回入参同一个引用，不做无意义深拷贝', () => {
  const source = tree()
  assert.equal(removeNode(source, 999), source)
  assert.equal(removeNode(source, undefined), source)
  assert.equal(removeNode(source, null), source)
})

test('removeNode：id 混用数字与字符串', () => {
  assert.deepEqual(removeNode([{ id: '7', name: 'X', children: [] }], 7), [])
})

test('dropUnreachable：孤儿留下（升为根），环上的节点整组丢弃', () => {
  const rows = [
    { id: '1', parentId: '2', name: '环甲' },
    { id: '2', parentId: '1', name: '环乙' },
    { id: '3', parentId: '1', name: '挂在环上' },
    { id: '9', parentId: null, name: '正常根' },
    { id: '8', parentId: '404', name: '孤儿' }
  ]
  // 1/2/3 谁都不指向根 → 整组丢弃；9 是根、8 的父级不在集合里 → 都留下。
  assert.deepEqual(dropUnreachable(rows).map((row) => row.id), ['9', '8'])
})

test('dropUnreachable：parentId 为 0 / null / undefined 都算根', () => {
  const rows = [
    { id: '1', parentId: '0', name: '零点根' },
    { id: '2', parentId: null, name: '空根' },
    { id: '3', name: '缺字段根' }
  ]
  assert.deepEqual(dropUnreachable(rows).map((row) => row.id), ['1', '2', '3'])
})

test('dropUnreachable：自指算环', () => {
  assert.deepEqual(dropUnreachable([{ id: '1', parentId: '1' }]), [])
})

test('dropUnreachable：长链可达，不被「遍历次数上限」误杀', () => {
  const chain = Array.from({ length: 50 }, (_, index) => ({
    id: String(index + 1),
    parentId: index === 0 ? null : String(index)
  }))
  assert.equal(dropUnreachable(chain).length, 50)
})

test('dropUnreachable：不改入参，返回原引用', () => {
  const rows = [{ id: '1', parentId: null, name: 'A' }]
  const kept = dropUnreachable(rows)
  assert.equal(kept[0], rows[0])
  assert.equal(rows.length, 1)
})

test('eachTree：回调拿得到父节点与层深', () => {
  const seen = []
  // 1(系统管理) → 3(角色管理) → 4(角色授权)；2(用户管理) 与 3 同级；5 是另一个根。
  eachTree(tree(), (node, { parent, depth }) => {
    seen.push(`${node.id}:${parent === undefined ? '-' : parent.id}@${depth}`)
  })
  assert.deepEqual(seen, ['1:-@0', '3:1@1', '4:3@2', '2:1@1', '5:-@0'])
})

test('eachTree：根节点的 parent 是 undefined，不是自己', () => {
  const parents = []
  eachTree([{ id: 'a', children: [{ id: 'b', children: [] }] }], (node, { parent }) => {
    parents.push([node.id, parent?.id])
  })
  assert.deepEqual(parents, [['a', undefined], ['b', 'a']])
})

test('eachTree：返回 true 提前结束，之后的节点不再访问', () => {
  const seen = []
  eachTree(tree(), (node) => {
    seen.push(node.id)
    return node.id === 3
  })
  assert.deepEqual(seen, [1, 3])
})
