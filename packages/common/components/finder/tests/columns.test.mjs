// 分栏浏览的纯逻辑单测（零依赖）：栏位推导、路径裁剪、方向键移动。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildColumns,
  descendSelection,
  edgeSelection,
  isExpandable,
  moveSelection,
  resolvePath,
  selectAt,
  selectedNodes
} from '../frontend/columns.mjs'

const leaf = (id, extra = {}) => ({ id, label: id, ...extra })
const tree = () => [
  {
    id: 'canvas',
    label: '画面',
    children: [leaf('main'), leaf('popup')]
  },
  {
    id: 'symbols',
    label: '图元工坊',
    children: [
      {
        id: 'valve',
        label: '阀门',
        children: [leaf('ball'), leaf('gate')]
      },
      { id: 'pump', label: '泵', children: [] },
      leaf('sensor', { disabled: true })
    ]
  },
  { id: 'api', label: '接口' }
]

test('resolvePath 只保留能逐层解析到的前缀', () => {
  assert.deepEqual(resolvePath(tree(), ['symbols', 'valve', 'ball']), ['symbols', 'valve', 'ball'])
  // 第三段不存在 → 从这一段起全部丢掉
  assert.deepEqual(resolvePath(tree(), ['symbols', 'valve', 'missing']), ['symbols', 'valve'])
  // 第一段就不存在
  assert.deepEqual(resolvePath(tree(), ['nope', 'valve']), [])
})

test('resolvePath 容忍空路径与非数组输入', () => {
  assert.deepEqual(resolvePath(tree(), []), [])
  assert.deepEqual(resolvePath(tree(), undefined), [])
  assert.deepEqual(resolvePath(undefined, ['api']), [])
})

test('buildColumns 未选中时只有根栏', () => {
  const columns = buildColumns(tree(), [])
  assert.equal(columns.length, 1)
  assert.equal(columns[0].depth, 0)
  assert.equal(columns[0].parentId, null)
  assert.equal(columns[0].selectedId, null)
  assert.equal(columns[0].items.length, 3)
})

test('buildColumns 选中目录时逐层展开，父栏保留选中态', () => {
  const columns = buildColumns(tree(), ['symbols', 'valve'])
  assert.deepEqual(
    columns.map((column) => column.depth),
    [0, 1, 2]
  )
  assert.equal(columns[0].selectedId, 'symbols')
  assert.equal(columns[1].parentId, 'symbols')
  assert.equal(columns[1].selectedId, 'valve')
  assert.deepEqual(
    columns[2].items.map((item) => item.id),
    ['ball', 'gate']
  )
})

test('buildColumns 选中的是叶子或空目录时不追加空栏', () => {
  assert.equal(buildColumns(tree(), ['api']).length, 1)
  assert.equal(buildColumns(tree(), ['symbols', 'pump']).length, 2)
})

test('isExpandable 默认按子节点推断，可显式覆盖', () => {
  assert.equal(isExpandable({ id: 'a', label: 'a', children: [leaf('x')] }), true)
  assert.equal(isExpandable({ id: 'b', label: 'b', children: [] }), false)
  assert.equal(isExpandable({ id: 'c', label: 'c' }), false)
  // 用户新建的空目录：没有子节点也要能点进去继续建
  assert.equal(isExpandable({ id: 'd', label: 'd', expandable: true }), true)
  // 显式 false 压过有子节点的情况（只读节点仍按目录展示由宿主决定，这里只测判定）
  assert.equal(
    isExpandable({ id: 'e', label: 'e', children: [leaf('y')], expandable: false }),
    false
  )
  assert.equal(isExpandable(null), false)
})

test('buildColumns 对 expandable 空目录追加空栏', () => {
  const withEmptyFolder = [{ id: 'fresh', label: '新建目录', children: [], expandable: true }]
  const columns = buildColumns(withEmptyFolder, ['fresh'])
  assert.equal(columns.length, 2)
  assert.equal(columns[1].parentId, 'fresh')
  assert.equal(columns[1].selectedId, null)
  assert.deepEqual(columns[1].items, [])
})

test('selectAt 丢弃更深层的旧选择', () => {
  assert.deepEqual(selectAt(tree(), ['symbols', 'valve', 'ball'], 1, 'pump'), ['symbols', 'pump'])
  // 换根节点
  assert.deepEqual(selectAt(tree(), ['symbols', 'valve'], 0, 'canvas'), ['canvas'])
})

test('selectAt 对不存在的 id 不制造假路径', () => {
  assert.deepEqual(selectAt(tree(), ['api'], 0, 'missing'), [])
})

test('moveSelection 跳过禁用项并在两端停住', () => {
  const level = [leaf('a'), leaf('b', { disabled: true }), leaf('c')]
  assert.equal(moveSelection(level, 'a', 1), 'c')
  assert.equal(moveSelection(level, 'c', 1), 'c')
  assert.equal(moveSelection(level, 'a', -1), 'a')
  assert.equal(moveSelection(level, 'c', -1), 'a')
})

test('moveSelection 没有选中项时从端头进入', () => {
  const level = [leaf('a', { disabled: true }), leaf('b')]
  assert.equal(moveSelection(level, null, 1), 'b')
  assert.equal(moveSelection(level, null, -1), 'b')
  assert.equal(moveSelection([], null, 1), null)
})

test('edgeSelection 取首尾可选项', () => {
  const level = [leaf('a', { disabled: true }), leaf('b'), leaf('c')]
  assert.equal(edgeSelection(level, 'first'), 'b')
  assert.equal(edgeSelection(level, 'last'), 'c')
  assert.equal(edgeSelection([leaf('x', { disabled: true })], 'first'), null)
})

test('descendSelection 取第一个可用子节点', () => {
  const level = [
    { id: 'folder', label: 'folder', children: [leaf('x', { disabled: true }), leaf('y')] },
    leaf('empty', { children: [] })
  ]
  assert.equal(descendSelection(level, 'folder'), 'y')
  assert.equal(descendSelection(level, 'empty'), null)
  assert.equal(descendSelection(level, 'missing'), null)
})

test('selectedNodes 给出从根到当前的节点链', () => {
  const nodes = selectedNodes(tree(), ['symbols', 'valve', 'gate'])
  assert.deepEqual(
    nodes.map((node) => node.id),
    ['symbols', 'valve', 'gate']
  )
})

test('id 只需同级唯一：不同分支可以复用同一个 id', () => {
  const shared = [
    { id: 'a', label: 'a', children: [{ id: 'dup', label: 'dup-a', children: [leaf('x')] }] },
    { id: 'b', label: 'b', children: [{ id: 'dup', label: 'dup-b', children: [leaf('y')] }] }
  ]
  assert.deepEqual(resolvePath(shared, ['b', 'dup', 'y']), ['b', 'dup', 'y'])
  assert.deepEqual(resolvePath(shared, ['b', 'dup', 'x']), ['b', 'dup'])
})
