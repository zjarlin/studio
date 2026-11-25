import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EXPLORER_ROOTS,
  buildExplorerNodes,
  createFolder,
  emptyExplorerTree,
  folderChain,
  folderCodes,
  folderOfItem,
  folderNameTaken,
  folderOptions,
  itemChain,
  itemPath,
  normalizeExplorerTree,
  normalizeFolderName,
  placeItem,
  removeFolder,
  renameFolder
} from '../frontend/workspace/explorer-tree.mjs'

const codes = (nodes) => nodes.map((node) => node.id)

test('空树三个根都有 folders 与 placement', () => {
  const tree = emptyExplorerTree()
  assert.deepEqual(Object.keys(tree.folders).sort(), [...EXPLORER_ROOTS].sort())
  for (const root of EXPLORER_ROOTS) {
    assert.deepEqual(tree.folders[root], [])
    assert.deepEqual(tree.placement[root], {})
  }
})

test('目录名收敛空白并截到 40 字', () => {
  assert.equal(normalizeFolderName('  一级   目录  '), '一级 目录')
  assert.equal(normalizeFolderName('x'.repeat(80)).length, 40)
  assert.equal(normalizeFolderName(undefined), '')
})

test('建目录：根层与嵌套，id 可注入', () => {
  const base = emptyExplorerTree()
  const first = createFolder(base, 'views', { name: '工艺', id: 'f_a' })
  const second = createFolder(first.tree, 'views', { name: '子目录', parentId: 'f_a', id: 'f_b' })
  assert.deepEqual(codes(second.tree.folders.views), ['f_a'])
  assert.deepEqual(codes(second.tree.folders.views[0].children), ['f_b'])
  // 纯函数：原树不被改动
  assert.deepEqual(base.folders.views, [])
})

test('同级重名拒绝，不同级可同名；改名排除自身', () => {
  const a = createFolder(emptyExplorerTree(), 'apis', { name: '环保', id: 'f_a' })
  assert.throws(() => createFolder(a.tree, 'apis', { name: ' 环保 ', id: 'f_x' }), /duplicate/)
  const nested = createFolder(a.tree, 'apis', { name: '环保', parentId: 'f_a', id: 'f_b' })
  assert.deepEqual(codes(nested.tree.folders.apis[0].children), ['f_b'])
  assert.equal(folderNameTaken(nested.tree.folders.apis, '', '环保', 'f_a'), false)
  assert.equal(folderNameTaken(nested.tree.folders.apis, '', '环保', 'f_b'), true)
})

test('空名与不存在的父目录报错', () => {
  assert.throws(
    () => createFolder(emptyExplorerTree(), 'views', { name: '   ' }),
    /empty-folder-name/
  )
  assert.throws(
    () => createFolder(emptyExplorerTree(), 'views', { name: '孤儿', parentId: 'f_missing' }),
    /missing-parent/
  )
  assert.throws(
    () => renameFolder(emptyExplorerTree(), 'views', 'f_missing', '新名'),
    /missing-folder/
  )
})

test('改名后子目录与引用保留', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: '旧名', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: '子', parentId: 'f_a', id: 'f_b' })
  const placed = placeItem(b.tree, 'views', 'v_1', 'f_b')
  const renamed = renameFolder(placed, 'views', 'f_a', '  新名 ')
  assert.equal(renamed.folders.views[0].name, '新名')
  assert.deepEqual(codes(renamed.folders.views[0].children), ['f_b'])
  assert.equal(renamed.placement.views.v_1, 'f_b')
})

test('删目录把子目录与条目提升到上一级', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: 'B', parentId: 'f_a', id: 'f_b' })
  const c = createFolder(b.tree, 'views', { name: 'C', parentId: 'f_b', id: 'f_c' })
  const placed = placeItem(placeItem(c.tree, 'views', 'v_a', 'f_a'), 'views', 'v_b', 'f_b')
  const removed = removeFolder(placed, 'views', 'f_a')
  assert.deepEqual(codes(removed.folders.views), ['f_b'])
  assert.deepEqual(codes(removed.folders.views[0].children), ['f_c'])
  // 直接挂在被删目录下的条目回到根层（删键，不留空串），子目录里的保持原样
  assert.equal('v_a' in removed.placement.views, false)
  assert.equal(removed.placement.views.v_b, 'f_b')
  assert.deepEqual(
    codes(
      buildExplorerNodes({
        root: 'views',
        items: [
          { code: 'v_a', label: 'A' },
          { code: 'v_b', label: 'B' }
        ],
        tree: removed
      })
    ),
    ['folder:f_b', 'views:v_a']
  )
})

test('删不存在的目录是空操作', () => {
  const tree = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' }).tree
  const same = removeFolder(tree, 'views', 'f_missing')
  assert.deepEqual(same.folders.views, tree.folders.views)
})

test('placeItem 遇到不存在的目录回到根层', () => {
  const tree = createFolder(emptyExplorerTree(), 'apis', { name: 'A', id: 'f_a' }).tree
  const placed = placeItem(tree, 'apis', 'api_1', 'f_a')
  assert.equal(placed.placement.apis.api_1, 'f_a')
  const orphan = placeItem(placed, 'apis', 'api_1', 'f_missing')
  assert.equal(orphan.placement.apis.api_1, undefined)
  assert.equal(placeItem(placed, 'apis', '', 'f_a').placement.apis.api_1, 'f_a')
})

test('folderOptions 按树的深度给出缩进', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: 'B', parentId: 'f_a', id: 'f_b' })
  assert.deepEqual(folderOptions(b.tree, 'views', '未分类'), [
    { id: '', label: '未分类', depth: 0 },
    { id: 'f_a', label: 'A', depth: 0 },
    { id: 'f_b', label: 'B', depth: 1 }
  ])
})

test('buildExplorerNodes：目录、条目与空目录可展开', () => {
  const tree = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' }).tree
  const placed = placeItem(tree, 'views', 'v_1', 'f_a')
  const nodes = buildExplorerNodes({
    root: 'views',
    items: [
      { code: 'v_1', label: '一号画面' },
      { code: 'v_2', label: '二号画面' }
    ],
    tree: placed
  })
  assert.deepEqual(codes(nodes), ['folder:f_a', 'views:v_2'])
  assert.equal(nodes[0].expandable, true)
  assert.deepEqual(codes(nodes[0].children), ['views:v_1'])
  assert.deepEqual(nodes[0].children[0].data, {
    root: 'views',
    kind: 'item',
    code: 'v_1',
    category: ''
  })
})

test('buildExplorerNodes：图元根下游离条目按分类分组，分类目录不落库', () => {
  const tree = createFolder(emptyExplorerTree(), 'symbols', { name: '自定义', id: 'f_a' }).tree
  const nodes = buildExplorerNodes({
    root: 'symbols',
    items: [
      { code: 's_1', label: '泵', category: '泵类' },
      { code: 's_2', label: '阀', category: '泵类' },
      { code: 's_3', label: '无分类图元' },
      { code: 's_4', label: '已归档', category: '泵类' }
    ],
    tree: placeItem(tree, 'symbols', 's_4', 'f_a'),
    uncategorizedLabel: '未分类'
  })
  assert.deepEqual(codes(nodes), ['folder:f_a', 'category:泵类', 'category:未分类'])
  assert.deepEqual(codes(nodes[0].children), ['symbols:s_4'])
  assert.deepEqual(codes(nodes[1].children), ['symbols:s_1', 'symbols:s_2'])
  assert.equal(nodes[1].data.kind, 'category')
  assert.deepEqual(
    tree.folders.symbols.map((folder) => folder.name),
    ['自定义']
  )
})

test('buildExplorerNodes：引用指向已删目录时条目回到根层', () => {
  const tree = placeItem(emptyExplorerTree(), 'apis', 'api_1', 'f_gone')
  const nodes = buildExplorerNodes({
    root: 'apis',
    items: [{ code: 'api_1', label: '接口' }],
    tree
  })
  assert.deepEqual(codes(nodes), ['apis:api_1'])
})

test('folderCodes 含子目录，未知目录为空', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: 'B', parentId: 'f_a', id: 'f_b' })
  const tree = placeItem(placeItem(b.tree, 'views', 'v_b', 'f_b'), 'views', 'v_a', 'f_a')
  assert.deepEqual(folderCodes(tree, 'views', 'f_a').sort(), ['v_a', 'v_b'])
  assert.deepEqual(folderCodes(tree, 'views', 'f_b'), ['v_b'])
  assert.deepEqual(folderCodes(tree, 'views', 'f_missing'), [])
})

test('normalizeExplorerTree：脏数据回默认、重复 id 丢弃、空引用剔除', () => {
  const tree = normalizeExplorerTree({
    version: 99,
    folders: {
      views: [
        { id: 'f_a', name: '  A  ', children: [{ id: 'f_a', name: '重复' }, { name: '没 id' }] },
        { id: 'f_b', name: '   ' },
        'not-an-object'
      ]
    },
    placement: { views: { v_1: 'f_a', v_2: '', '': 'f_a' }, symbols: 'oops' }
  })
  assert.equal(tree.version, 1)
  assert.deepEqual(codes(tree.folders.views), ['f_a'])
  assert.equal(tree.folders.views[0].name, 'A')
  assert.deepEqual(tree.folders.views[0].children, [])
  assert.deepEqual(tree.placement.views, { v_1: 'f_a' })
  assert.deepEqual(tree.placement.symbols, {})
  assert.deepEqual(normalizeExplorerTree(null).folders, emptyExplorerTree().folders)
})

test('folderChain / itemPath 还原分栏选中路径', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: 'B', parentId: 'f_a', id: 'f_b' })
  const tree = placeItem(b.tree, 'views', 'v_1', 'f_b')
  assert.deepEqual(folderChain(tree, 'views', 'f_b'), ['f_a', 'f_b'])
  assert.deepEqual(folderChain(tree, 'views', 'f_missing'), [])
  assert.deepEqual(itemChain(tree, 'views', 'v_1'), ['f_a', 'f_b'])
  assert.deepEqual(itemChain(tree, 'views', 'v_2'), [])
  assert.deepEqual(itemPath(tree, 'views', 'v_1'), ['folder:f_a', 'folder:f_b', 'views:v_1'])
  assert.deepEqual(itemPath(tree, 'views', 'v_2'), ['views:v_2'])
  assert.deepEqual(itemPath(tree, 'views', ''), [])
  assert.equal(folderOfItem(tree, 'views', 'v_1'), 'f_b')
  assert.equal(folderOfItem(tree, 'views', 'v_2'), '')
})
