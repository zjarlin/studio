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
  nodeChain,
  normalizeExplorerTree,
  normalizeFolderName,
  placeItem,
  removeFolder,
  renameFolder,
  renameSymbolCategory
} from '../frontend/workspace/explorer-tree.mjs'

const codes = (nodes) => nodes.map((node) => node.id)

test('目录只保留画面、图元和接口三个根', () => {
  const tree = emptyExplorerTree()
  assert.deepEqual(EXPLORER_ROOTS, ['views', 'symbols', 'apis'])
  assert.deepEqual(Object.keys(tree.folders).sort(), [...EXPLORER_ROOTS].sort())
  for (const root of EXPLORER_ROOTS) {
    assert.deepEqual(tree.folders[root], [])
    assert.deepEqual(tree.placement[root], {})
  }
})

test('旧布局忽略只读模型根，保留原有图元目录和归属', () => {
  const { tree, folder } = createFolder(emptyExplorerTree(), 'symbols', { id: 'f_pump', name: '泵' })
  const original = placeItem(tree, 'symbols', 'pump', folder.id)
  const legacy = {
    ...original,
    folders: { ...original.folders, models: [] },
    placement: { ...original.placement, models: {} }
  }
  assert.deepEqual(normalizeExplorerTree(legacy), original)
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

test('移动目标以完整路径区分不同分支下的同名目录', () => {
  const a = createFolder(emptyExplorerTree(), 'views', { name: 'A', id: 'f_a' })
  const b = createFolder(a.tree, 'views', { name: 'B', id: 'f_b' })
  const c = createFolder(b.tree, 'views', { name: '归档', parentId: 'f_a', id: 'f_c' })
  const d = createFolder(c.tree, 'views', { name: '归档', parentId: 'f_b', id: 'f_d' })
  assert.deepEqual(folderOptions(d.tree, 'views', '未分类'), [
    { id: '', label: '未分类' },
    { id: 'f_a', label: 'A' },
    { id: 'f_c', label: 'A / 归档' },
    { id: 'f_b', label: 'B' },
    { id: 'f_d', label: 'B / 归档' }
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
    category: '',
    group: ''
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
  assert.deepEqual(codes(nodes), ['folder:f_a', 'category:泵类', 'category:'])
  assert.equal(nodes[2].label, '未分类')
  assert.deepEqual(codes(nodes[0].children), ['symbols:s_4'])
  assert.deepEqual(codes(nodes[1].children), ['symbols:s_1', 'symbols:s_2'])
  assert.equal(nodes[1].data.kind, 'category')
  assert.deepEqual(
    tree.folders.symbols.map((folder) => folder.name),
    ['自定义']
  )
})

test('buildExplorerNodes：分类目录的 id 用原始键、label 用宿主给的展示名', () => {
  const nodes = buildExplorerNodes({
    root: 'symbols',
    items: [
      { code: 's_1', label: '离心泵', category: 'machines', categoryLabel: '泵与传动', group: 'pump', groupLabel: '泵' },
      { code: 's_2', label: '闸阀', category: 'valves', categoryLabel: '阀门', group: 'valve', groupLabel: '阀门' }
    ],
    tree: emptyExplorerTree()
  })
  // 身份不跟着翻译走：`category:valves` 与用户点分类、落 URL 的那一刻逐字对齐。
  // 顺序也由调用方（条目顺序）决定，本函数不重排。
  assert.deepEqual(codes(nodes), ['category:machines', 'category:valves'])
  assert.deepEqual(nodes.map((node) => node.label), ['泵与传动', '阀门'])
  assert.equal(nodes[0].data.category, 'machines')
  // 每个分类只有一个设备族：不插「泵与传动 › 泵」这一层。
  assert.deepEqual(codes(nodes[0].children), ['symbols:s_1'])
  assert.equal(nodes[0].children[0].data.group, 'pump')
})

test('buildExplorerNodes：同一分类 ≥2 个设备族时插一层子族目录', () => {
  const nodes = buildExplorerNodes({
    root: 'symbols',
    items: [
      { code: 's_1', label: '矩形池', category: 'treatment', categoryLabel: '处理设备', group: 'basin', groupLabel: '池体' },
      { code: 's_2', label: '曝气池', category: 'treatment', categoryLabel: '处理设备', group: 'basin', groupLabel: '池体' },
      { code: 's_3', label: '砂滤罐', category: 'treatment', categoryLabel: '处理设备', group: 'filter', groupLabel: '过滤与生化' },
      // 没有设备族的那一条不能因为分了子族就消失。
      { code: 's_4', label: '自定义装置', category: 'treatment', categoryLabel: '处理设备' }
    ],
    tree: emptyExplorerTree()
  })
  assert.deepEqual(codes(nodes), ['category:treatment'])
  assert.deepEqual(codes(nodes[0].children), [
    'category:treatment/basin',
    'category:treatment/filter',
    'symbols:s_4'
  ])
  assert.deepEqual(nodes[0].children.map((node) => node.label), ['池体', '过滤与生化', '自定义装置'])
  assert.equal(nodes[0].children[0].expandable, true)
  assert.deepEqual(codes(nodes[0].children[0].children), ['symbols:s_1', 'symbols:s_2'])
  assert.deepEqual(nodes[0].children[1].data, {
    root: 'symbols',
    kind: 'category',
    category: 'treatment',
    group: 'filter'
  })
})

test('buildExplorerNodes：分类展示名缺省时用原始键', () => {
  const nodes = buildExplorerNodes({
    root: 'symbols',
    items: [{ code: 's_1', label: '图元', category: '工艺一区' }],
    tree: emptyExplorerTree()
  })
  assert.deepEqual(nodes.map((node) => [node.id, node.label]), [['category:工艺一区', '工艺一区']])
})

test('分类与设备族改名随布局往返，保留图元路径且不串到含斜杠的分类', () => {
  const items = [
    { code: 's_1', label: '矩形池', category: 'custom', group: 'basin', groupLabel: '池体' },
    { code: 's_2', label: '砂滤罐', category: 'custom', group: 'filter', groupLabel: '过滤' },
    { code: 's_3', label: '独立图元', category: 'custom/basin' }
  ]
  const base = emptyExplorerTree()
  const renamed = renameSymbolCategory(base, 'category:custom', '  项目图元  ')
  const withFamily = renameSymbolCategory(renamed, 'category:custom/basin', '项目池体')
  const withFolder = createFolder(withFamily, 'symbols', { name: '图元档案', id: 'f_archive' }).tree
  const restored = normalizeExplorerTree(JSON.parse(JSON.stringify(withFolder)))
  const nodes = buildExplorerNodes({ root: 'symbols', items, tree: restored })

  assert.deepEqual(base.symbolCategoryNames, {})
  assert.deepEqual(nodes.map((node) => node.label), ['图元档案', '项目图元', 'custom/basin'])
  assert.deepEqual(nodes[1].children.map((node) => node.label), ['项目池体', '过滤'])
  assert.deepEqual(nodeChain(nodes, 'symbols:s_1'), ['category:custom', 'category:custom/basin', 'symbols:s_1'])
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

test('nodeChain 按已渲染的树反查祖先链（目录 / 分类 / 设备族一视同仁）', () => {
  const tree = placeItem(
    createFolder(emptyExplorerTree(), 'symbols', { name: '项目图库', id: 'f_lib' }).tree,
    'symbols',
    'custom-1',
    'f_lib'
  )
  // 图元根：一个目录 + 一个分类，分类下再分一层设备族。
  const nodes = buildExplorerNodes({
    root: 'symbols',
    tree,
    items: [
      { code: 'library', label: '库图元', category: 'library' },
      { code: 'basin', label: '池体', category: 'treatment', categoryLabel: '处理设备', group: 'basin', groupLabel: '池体' },
      { code: 'filter', label: '过滤', category: 'treatment', categoryLabel: '处理设备', group: 'filter', groupLabel: '过滤设备' }
    ]
  })
  assert.deepEqual(nodeChain(nodes, 'symbols:basin'), [
    'category:treatment',
    'category:treatment/basin',
    'symbols:basin'
  ])
  // 只有一个设备族时不插中间层：分类下直接就是条目。
  assert.deepEqual(nodeChain(nodes, 'symbols:library'), ['category:library', 'symbols:library'])
  // 目录里的条目按目录链还原。
  assert.deepEqual(nodeChain(nodes, 'folder:f_lib'), ['folder:f_lib'])
  assert.deepEqual(nodeChain(nodes, 'symbols:missing'), [])
  assert.deepEqual(nodeChain(nodes, ''), [])
})
