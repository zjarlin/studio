import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EQUIPMENT_TYPE_LABELS,
  SYMBOL_CATEGORY_LABELS,
  SYMBOL_CATEGORY_ORDER,
  categoryLabel,
  equipmentLabel,
  flattenGroups,
  groupSymbols,
  hasSubgroups
} from '../frontend/graphics/symbol-taxonomy.mjs'

const symbol = (code, category, equipmentType = '') => ({ code, category, equipmentType })

test('分类中文名：词典键翻译，未收录原样返回，空串退回 fallback', () => {
  assert.equal(categoryLabel('treatment'), '处理设备')
  assert.equal(categoryLabel('valves'), '阀门')
  // 历史自定义分类没有词典可查，显示原始名称。
  assert.equal(categoryLabel('工艺一区'), '工艺一区')
  // 库里现存一条 `category: '页面'`：中文键原样透传，不会被当成未收录再包一层。
  assert.equal(categoryLabel('页面'), '页面')
  assert.equal(categoryLabel('  treatment  '), '处理设备')
  assert.equal(categoryLabel(''), '')
  assert.equal(categoryLabel(undefined, '未分类'), '未分类')
})

test('设备族中文名：同一族在不同分类下取各自的组合名', () => {
  assert.equal(equipmentLabel('tank', 'vessels'), '储罐')
  // 同样是 tank，treatment 下是加药撬/反渗透撬这类成套装置，machines 下是热工与液压设备。
  assert.equal(equipmentLabel('tank', 'treatment'), '罐与成套装置')
  assert.equal(equipmentLabel('tank', 'machines'), '热工与液压')
  assert.equal(equipmentLabel('filter', 'vessels'), '过滤罐')
  assert.equal(equipmentLabel('pump'), '泵')
  assert.equal(equipmentLabel('unknown-family'), 'unknown-family')
  assert.equal(equipmentLabel('', 'treatment', '其他'), '其他')
})

test('词典键集合与 canvas-kernel 的分类/设备族名单一致', () => {
  // 两边漂移的后果是「新分类在工坊里显示成英文键」，而类型检查不会报。
  for (const category of ['machines', 'valves', 'vessels', 'treatment', 'instruments', 'pipes']) {
    assert.ok(SYMBOL_CATEGORY_LABELS[category], `缺少分类词条 ${category}`)
    assert.ok(SYMBOL_CATEGORY_ORDER.includes(category), `缺少分类顺序 ${category}`)
  }
  for (const equipment of [
    'basin', 'circular-basin', 'tank', 'pump', 'blower', 'mixer', 'scraper',
    'motor', 'valve', 'filter', 'heat-exchanger', 'cooling-tower'
  ]) {
    assert.ok(EQUIPMENT_TYPE_LABELS[equipment], `缺少设备族词条 ${equipment}`)
  }
})

test('groupSymbols：只有真的能分（≥2 个设备族）才给第二层', () => {
  const groups = groupSymbols([
    symbol('s1', 'treatment', 'basin'),
    symbol('s2', 'treatment', 'basin'),
    symbol('s3', 'treatment', 'filter'),
    // 阀门 92 条全是一个设备族：多插一层「阀门 › 阀门」纯属噪音。
    symbol('v1', 'valves', 'valve'),
    symbol('v2', 'valves', 'valve')
  ])
  assert.deepEqual(groups.map((group) => group.key), ['treatment', 'valves'])
  assert.deepEqual(groups[0].groups.map((group) => group.key), ['basin', 'filter'])
  assert.deepEqual(groups[0].groups.map((group) => group.count), [2, 1])
  assert.equal(groups[0].count, 3)
  assert.deepEqual(groups[1].groups, [])
  assert.deepEqual(groups[1].items.map((item) => item.code), ['v1', 'v2'])
  assert.equal(hasSubgroups(groups), true)
  assert.equal(hasSubgroups([{ groups: [] }]), false)
})

test('groupSymbols：没有设备族的条目在能分时落进「其他」，不会被丢掉', () => {
  const groups = groupSymbols([
    symbol('a', 'treatment', 'basin'),
    symbol('b', 'treatment', 'filter'),
    symbol('c', 'treatment')
  ])
  assert.deepEqual(
    groups[0].groups.map((group) => [group.key, group.label, group.count]),
    [
      ['basin', '池体', 1],
      ['filter', '过滤与生化', 1],
      // 空设备族永远排在最后：它是兜底，不是一族。
      ['', '其他', 1]
    ]
  )
  assert.equal(flattenGroups(groups).length, 3)
})

test('分类选择器可回显单个设备族，列表默认仍保持平铺', () => {
  const assets = [symbol('v1', 'valves', 'valve'), symbol('p1', '页面')]
  const [valves, pages] = groupSymbols(assets, { includeSingleFamily: true })
  assert.deepEqual(valves.groups.map(({ key, label }) => [key, label]), [['valve', '阀门']])
  assert.deepEqual(pages.groups, [])
  assert.deepEqual(groupSymbols(assets)[0].groups, [])
})

test('groupSymbols：分类顺序固定，未收录分类排在后面', () => {
  const groups = groupSymbols([
    symbol('x', 'zeta'),
    symbol('y', 'pipes'),
    symbol('z', 'treatment')
  ])
  assert.deepEqual(groups.map((group) => group.key), ['treatment', 'pipes', 'zeta'])
  // 纯函数：输入数组不被排序改写。
  assert.deepEqual(groups[0].items.map((item) => item.code), ['z'])
})

test('groupSymbols：子族按条数从多到少，同数按声明顺序', () => {
  const groups = groupSymbols([
    symbol('a', 'machines', 'pump'),
    symbol('b', 'machines', 'blower'),
    symbol('c', 'machines', 'blower'),
    symbol('d', 'machines', 'pump'),
    symbol('e', 'machines', 'pump'),
    symbol('f', 'machines', 'tank'),
    symbol('g', 'machines', 'heat-exchanger')
  ])
  // pump 3 > blower 2（同数 1 的按 EQUIPMENT_TYPE_LABELS 声明顺序：tank 在 heat-exchanger 之前）。
  assert.deepEqual(groups[0].groups.map((group) => group.key), [
    'pump', 'blower', 'tank', 'heat-exchanger'
  ])
})

test('flattenGroups：平铺补空 group，分组补两段标签，条数守恒', () => {
  const items = [
    symbol('s1', 'treatment', 'basin'),
    symbol('s2', 'treatment', 'filter'),
    symbol('s3', 'valves', 'valve'),
    symbol('s4', 'instruments')
  ]
  const flat = flattenGroups(groupSymbols(items))
  assert.equal(flat.length, items.length)
  assert.deepEqual(
    flat.map((item) => [item.code, item.categoryLabel, item.group, item.groupLabel]),
    [
      ['s1', '处理设备', 'basin', '池体'],
      ['s2', '处理设备', 'filter', '过滤与生化'],
      ['s3', '阀门', '', ''],
      ['s4', '仪表', '', '']
    ]
  )
  // 原条目字段原样带回，调用方不必再自己拼一次。
  assert.equal(flat[0].equipmentType, 'basin')
})
