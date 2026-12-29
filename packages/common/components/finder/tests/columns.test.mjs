// 分栏浏览的纯逻辑单测（零依赖）：栏位推导、路径裁剪、方向键移动。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FINDER_PAGE_SIZE,
  buildColumns,
  descendSelection,
  edgeSelection,
  isDeleteShortcut,
  isExpandable,
  moveSelection,
  pageOf,
  pageSlice,
  resolvePath,
  selectAt,
  selectedNodes,
  upPath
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

test('upPath 回到上一级目录：截掉路径末段，根栏返回空路径', () => {
  // 深路径：逐级回退，叶子消失、父目录成为选中项。
  assert.deepEqual(upPath(tree(), ['symbols', 'valve', 'ball']), ['symbols', 'valve'])
  assert.deepEqual(upPath(tree(), ['symbols', 'valve']), ['symbols'])
  // 已在根栏（只有根 / 空路径）就停在原地，不再上翻。
  assert.deepEqual(upPath(tree(), ['symbols']), [])
  assert.deepEqual(upPath(tree(), []), [])
  // 脏路径按解析后的前缀回退，不会把解析不出的尾段带回来。
  assert.deepEqual(upPath(tree(), ['symbols', 'valve', 'missing']), ['symbols'])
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

// 分栏分页：图元一栏 579 条，不分页就是几万像素高、分页条永远在视口外。
const many = (count) => Array.from({ length: count }, (_, index) => leaf(`n${index + 1}`))

test('pageSlice 默认每页 16 条，末页只给余数', () => {
  const items = many(40)
  const first = pageSlice(items, 1)
  assert.equal(first.page, 1)
  assert.equal(first.pageCount, 3)
  assert.equal(first.total, 40)
  assert.equal(first.start, 1)
  assert.equal(first.end, 16)
  assert.deepEqual(
    first.items.map((item) => item.id),
    many(16).map((item) => item.id)
  )
  const last = pageSlice(items, 3)
  assert.equal(last.start, 33)
  assert.equal(last.end, 40)
  assert.equal(last.items.length, 8)
})

test('pageSlice 页码越界收敛，非法页与非法条数回落到合法值', () => {
  const items = many(20)
  // 只有 2 页：第 9 页落到第 2 页，第 0/-3 页落到第 1 页。
  assert.equal(pageSlice(items, 9).page, 2)
  assert.equal(pageSlice(items, 0).page, 1)
  assert.equal(pageSlice(items, -3).page, 1)
  assert.equal(pageSlice(items, Number.NaN).page, 1)
  assert.equal(pageSlice(items, 1.8).page, 1)
  // 0 / 负数 / 小数条数都不是「每页 0 条」，回落默认值而不是把列表切空。
  assert.equal(pageSlice(items, 1, 0).items.length, FINDER_PAGE_SIZE)
  assert.equal(pageSlice(items, 1, -4).items.length, FINDER_PAGE_SIZE)
  assert.equal(pageSlice(items, 1, 3.5).items.length, FINDER_PAGE_SIZE)
  assert.equal(pageSlice(items, 1, 5).items.length, 5)
})

test('pageSlice 空列表仍是一页，区间显示 0–0', () => {
  const slice = pageSlice([], 4)
  assert.deepEqual(slice.items, [])
  assert.equal(slice.page, 1)
  assert.equal(slice.pageCount, 1)
  assert.equal(slice.total, 0)
  assert.equal(slice.start, 0)
  assert.equal(slice.end, 0)
})

test('pageSlice 不接受非数组输入', () => {
  assert.deepEqual(pageSlice(null, 1).items, [])
  assert.deepEqual(pageSlice(undefined, 1).items, [])
})

test('pageOf 给出条目所在页；不在本栏返回 0', () => {
  const items = many(33)
  assert.equal(pageOf(items, 'n1'), 1)
  assert.equal(pageOf(items, 'n16'), 1)
  assert.equal(pageOf(items, 'n17'), 2)
  assert.equal(pageOf(items, 'n33'), 3)
  assert.equal(pageOf(items, 'missing'), 0)
  assert.equal(pageOf(items, 'n20', 5), 4)
  assert.equal(pageOf([], 'n1'), 0)
})

test('Finder 提供「向上」按钮与 Backspace 快捷键回到上一级', async () => {
  const { readFile } = await import('node:fs/promises')
  const source = await readFile(new URL('../frontend/Finder.vue', import.meta.url), 'utf8')
  assert.match(source, /data-finder-up/)
  assert.match(source, /function goUp\(\)/)
  assert.match(source, /upPath\(props\.items, innerPath\.value\)/)
  assert.match(source, /case 'Backspace'/)
  assert.match(source, /upLabel: '返回上级'/)
  // 「向上」放进宿主栏头时，Finder 不能再自画一行工具栏（避免多出一行、挤乱分栏布局）。
  assert.match(source, /showUp: false/)
  assert.match(source, /v-if="showUp && !\$slots\['column-header'\]"/)
  // 纵向栈（可选工具栏 + 横向分栏滚动区）里，栏容器必须保持 row，否则列被压成一列。
  assert.match(source, /\.finder__scroller \{[^}]*flex-direction: row;/)
})

test('删除快捷键区分 macOS 的 Cmd+Delete 与 Windows 的 Delete', () => {
  const key = (key, modifiers = {}) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...modifiers
  })

  // macOS 的删除键在浏览器里上报 Backspace，Finder 的约定是 Cmd+Delete。
  assert.equal(isDeleteShortcut(key('Backspace', { metaKey: true })), true)
  // 也接受扩展键盘/外接键盘上报的 Delete + Cmd。
  assert.equal(isDeleteShortcut(key('Delete', { metaKey: true })), true)
  // Windows / Linux 直接按 Delete。
  assert.equal(isDeleteShortcut(key('Delete')), true)

  // 单选 Backspace 是编辑文本，不能删条目；带其它修饰键也不触发。
  assert.equal(isDeleteShortcut(key('Backspace')), false)
  assert.equal(isDeleteShortcut(key('Delete', { ctrlKey: true })), false)
  assert.equal(isDeleteShortcut(key('Delete', { altKey: true })), false)
  assert.equal(isDeleteShortcut(key('Delete', { shiftKey: true })), false)
  assert.equal(isDeleteShortcut(key('Backspace', { metaKey: true, shiftKey: true })), false)
  // 长按产生的重复 keydown 不能连续弹确认框。
  assert.equal(isDeleteShortcut(key('Backspace', { metaKey: true, repeat: true })), false)
  assert.equal(isDeleteShortcut(null), false)
})
