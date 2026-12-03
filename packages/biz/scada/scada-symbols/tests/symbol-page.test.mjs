// 图元矩阵的搜索与分页：只测纯函数，不需要 Vue 运行时。
//
// 这里锁的是三条会直接变成「用户看到错的东西」的规则：
//   1. 分页边界必须落在**渲染顺序**（分类 → 设备族 → 条目）上，不能落在输入顺序上；
//   2. 本页只保留真的有卡片的小节，不能给空分类留一个「只剩标题」的格子；
//   3. 关键词按词拆开、逐词命中，`处理设备 池体` 要能搜到 pool 类图元。
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  SYMBOL_MATRIX_PAGE_SIZE,
  SYMBOL_MATRIX_PAGE_SIZES,
  filterSymbolItems,
  flattenSections,
  matchesSymbolKeyword,
  pageSections
} from '../frontend/graphics/symbol-library/symbol-page.mjs'

const item = (code, name, category, equipmentType, label, groupLabel) => ({
  asset: { id: 'id-' + code, code, name, kind: 'SYMBOL', revision: '1', content: {} },
  category,
  categoryLabel: label,
  equipmentType,
  group: equipmentType,
  groupLabel
})

// 三分类：treatment 能分两个设备族（basin 3 条 / filter 2 条），valves 只有一个族（平铺）。
const basinA = item('a1', 'SBR 序批池', 'treatment', 'basin', '处理设备', '池体')
const basinB = item('b1', '中和池', 'treatment', 'basin', '处理设备', '池体')
const basinC = item('c1', '事故池', 'treatment', 'basin', '处理设备', '池体')
const filterA = item('d1', 'DTRO 撬装装置', 'treatment', 'filter', '处理设备', '过滤与生化')
const filterB = item('e1', 'MBR 膜箱', 'treatment', 'filter', '处理设备', '过滤与生化')
const valveA = item('f1', '三偏心蝶阀', 'valves', 'valve', '阀门', '阀门')

const section = (key, label, items, groups = []) => ({
  key,
  label,
  count: items.length,
  items,
  groups
})
const treatmentSection = section(
  'treatment',
  '处理设备',
  [basinA, basinB, basinC, filterA, filterB],
  [
    section('basin', '池体', [basinA, basinB, basinC]),
    section('filter', '过滤与生化', [filterA, filterB])
  ]
)
const valvesSection = section('valves', '阀门', [valveA])
const sections = [treatmentSection, valvesSection]

test('拍平顺序是「分类 → 设备族 → 条目」，不是输入的平铺顺序', () => {
  // 输入里 valves 在最后，但它的条目和 treatment 的族内顺序都要按渲染顺序排。
  const flat = flattenSections([
    section(
      'treatment',
      '处理设备',
      [filterA, basinA, basinB],
      [section('filter', '过滤与生化', [filterA]), section('basin', '池体', [basinA, basinB])]
    ),
    valvesSection
  ])
  assert.deepEqual(
    flat.map((entry) => entry.asset.code),
    ['d1', 'a1', 'b1', 'f1']
  )
})

test('第一页按渲染顺序切片，并给出 1 起的区间', () => {
  const page = pageSections(sections, 1, 2)
  assert.deepEqual(
    page.items.map((entry) => entry.asset.code),
    ['a1', 'b1']
  )
  assert.deepEqual(
    page.sections.map((part) => part.key),
    ['treatment']
  )
  // 本页只出现真正有卡片的那一族：过滤与生化这一页一张都没有，不该留空标题。
  assert.deepEqual(
    page.sections[0].groups.map((family) => family.key),
    ['basin']
  )
  assert.equal(page.total, 6)
  assert.equal(page.pageCount, 3)
  assert.equal(page.start, 1)
  assert.equal(page.end, 2)
})

test('跨分类的一页保留两边的小节，各自的 count 仍是筛选后的总数', () => {
  // 第 3 页：'e1' 与 'f1' —— 一个来自 treatment.filter，一个来自 valves（平铺）。
  const page = pageSections(sections, 3, 2)
  assert.deepEqual(
    page.items.map((entry) => entry.asset.code),
    ['e1', 'f1']
  )
  assert.deepEqual(
    page.sections.map((part) => part.key),
    ['treatment', 'valves']
  )
  const treatment = page.sections[0]
  assert.equal(treatment.count, 5, '小节头写的是该分类筛选后的总数，不是本页条数')
  assert.deepEqual(
    treatment.groups.map((family) => family.key),
    ['filter']
  )
  // 平铺分类没有二级：`groups` 为空时列表直接画 `items`。
  assert.deepEqual(page.sections[1].groups, [])
  assert.deepEqual(
    page.sections[1].items.map((entry) => entry.asset.code),
    ['f1']
  )
})

test('页码越界收敛到末页，负数/非数字/小数收敛到第一页', () => {
  assert.equal(pageSections(sections, 99, 2).page, 3)
  assert.deepEqual(
    pageSections(sections, 99, 2).items.map((entry) => entry.asset.code),
    ['e1', 'f1']
  )
  for (const page of [0, -3, Number.NaN, undefined, 'x']) {
    assert.equal(pageSections(sections, page, 2).page, 1, String(page))
  }
  assert.equal(pageSections(sections, 1.9, 2).page, 1)
})

test('空列表仍是一页，区间为 0，没有小节', () => {
  const page = pageSections([], 4, 12)
  assert.deepEqual(page.items, [])
  assert.deepEqual(page.sections, [])
  assert.equal(page.pageCount, 1)
  assert.equal(page.page, 1)
  assert.equal(page.total, 0)
  assert.equal(page.start, 0)
  assert.equal(page.end, 0)
})

test('每页条数非法时回落到默认档', () => {
  // 夹具只有 6 条，比默认档 24 少：所以断言「一页装得下全部」而不是「正好 24 条」。
  for (const size of [0, -1, 1.5, Number.NaN, undefined]) {
    const page = pageSections(sections, 1, size)
    assert.equal(page.items.length, 6, String(size))
    assert.equal(page.pageCount, 1, String(size))
  }
  assert.deepEqual(SYMBOL_MATRIX_PAGE_SIZES, [12, 24, 48])
  assert.equal(pageSections(sections, 1).pageCount, 1)
})

test('关键词命中名称、标识、分类与设备族的中文名和原始键', () => {
  const needle = (keyword) =>
    filterSymbolItems([basinA, filterA, valveA], keyword).map((x) => x.asset.code)
  assert.deepEqual(needle(''), ['a1', 'd1', 'f1'])
  assert.deepEqual(needle('   '), ['a1', 'd1', 'f1'])
  assert.deepEqual(needle('sbr'), ['a1'])
  assert.deepEqual(needle('A1'), ['a1'])
  assert.deepEqual(needle('池体'), ['a1'])
  assert.deepEqual(needle('basin'), ['a1'])
  assert.deepEqual(needle('阀门'), ['f1'])
  assert.deepEqual(needle('处理设备'), ['a1', 'd1'])
})

test('多个词逐词命中、允许命中不同字段', () => {
  // 名称里没有「处理设备 池体」这串连续的字，但分类与设备族合起来能命中。
  assert.equal(matchesSymbolKeyword(basinA, '处理设备 池体'), true)
  assert.equal(matchesSymbolKeyword(basinA, '处理设备 阀门'), false)
  assert.deepEqual(
    filterSymbolItems([basinA, filterA, valveA], '处理设备 过滤').map((x) => x.asset.code),
    ['d1']
  )
  // 全角空格与多余空白不该让查询落空。
  assert.equal(matchesSymbolKeyword(basinA, '  处理设备\u3000池体 '), true)
})

test('关键词筛完再分组再切页：命中 3 条时只有一页', () => {
  const filtered = filterSymbolItems([basinA, basinB, basinC, filterA, filterB, valveA], '池')
  assert.deepEqual(
    filtered.map((entry) => entry.asset.code),
    ['a1', 'b1', 'c1']
  )
  const page = pageSections([section('treatment', '处理设备', filtered)], 1, 12)
  assert.equal(page.pageCount, 1)
  assert.equal(page.total, 3)
})
