import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_DATA_KINDS,
  PAGE_FILTER_CATEGORY_SOURCES,
  PAGE_FILTER_KEYWORD_FIELDS,
  PAGE_LAYOUT_PARTS,
  PAGE_WIDGET_CODES,
  PAGE_WIDGET_DEFINITIONS,
  PAGE_WIDGET_SYMBOLS,
  normalizeCategoryTreeOptions,
  resolveFilterBarConfig
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

// 筛选栏（page-filter-bar）只做纯计算的部分：分类树归一化与配置归一化。
// 组件的渲染与交互由 ui/scripts/verify-page-filter-bar.mjs 在真实浏览器里验收。

test('筛选栏是独立图元，且已进入图元码表与布局区域表', () => {
  assert.equal(PAGE_WIDGET_SYMBOLS.filterBar, 'page-filter-bar')
  assert.ok(PAGE_WIDGET_CODES.includes('page-filter-bar'))
  // 布局里的「筛选」区域与查询区域是两块，不能复用 query。
  assert.ok(PAGE_LAYOUT_PARTS.includes('filter'))
  assert.ok(PAGE_LAYOUT_PARTS.includes('query'))
  // 重新取分类树用独立的请求种类：select 在设备来源下是「选中的产品」。
  assert.ok(PAGE_DATA_KINDS.includes('category'))
  assert.ok(PAGE_DATA_KINDS.includes('select'))
})

test('筛选栏几何：一行三段（分类/关键词/维护），高度容得下 Element 输入框', () => {
  const definition = PAGE_WIDGET_DEFINITIONS.find(
    (item) => item.code === PAGE_WIDGET_SYMBOLS.filterBar
  )
  assert.ok(definition, '缺少筛选栏几何定义')
  assert.equal(definition.category, '页面')
  assert.deepEqual(
    definition.parts.map((part) => part.id),
    ['frame', 'category', 'keyword', 'manage']
  )
  // 44 会把 32px 输入框 + 面板内边距裁成半行，这条高度是显式约束，不是随手写的数值。
  assert.ok(definition.height >= 48, '高度不足会把输入框裁掉')
  assert.ok(definition.width > definition.height)
  assert.deepEqual(definition.ports, [])
})

test('分类树归一化：id/name → value/label，children 递归', () => {
  const options = normalizeCategoryTreeOptions([
    {
      id: 1,
      name: '远程IO',
      children: [
        { id: 11, name: 'DI', children: [] },
        { id: 12, name: 'AO' }
      ]
    },
    { id: 2, name: '就地仪表' }
  ])
  assert.deepEqual(options, [
    {
      value: '1',
      label: '远程IO',
      // 空 children 不输出：Element Plus 会把 [] 当成「可展开但没内容」，出现死箭头。
      children: [
        { value: '11', label: 'DI' },
        { value: '12', label: 'AO' }
      ]
    },
    { value: '2', label: '就地仪表' }
  ])
  assert.equal('children' in options[1], false)
})

test('分类树归一化：兼容 value/key 字段与 childList 子键', () => {
  const options = normalizeCategoryTreeOptions([
    { value: 'a', label: '甲', childList: [{ key: 'a-1', label: '甲一' }] }
  ])
  assert.deepEqual(options, [
    { value: 'a', label: '甲', children: [{ value: 'a-1', label: '甲一' }] }
  ])
})

test('分类树归一化：跳过空编号与脏节点，非数组回落空', () => {
  const options = normalizeCategoryTreeOptions([
    null,
    'x',
    { id: '', name: '没有编号' },
    { id: '   ', name: '空白编号' },
    { id: 0, name: '零也合法' },
    { id: '3' }
  ])
  // id=0 是合法编号（不能被 falsy 判断吞掉）；没有 name 时用编号当标签。
  assert.deepEqual(options, [
    { value: '0', label: '零也合法' },
    { value: '3', label: '3' }
  ])
  assert.deepEqual(normalizeCategoryTreeOptions(undefined), [])
  assert.deepEqual(normalizeCategoryTreeOptions({ id: 1 }), [])
})

test('筛选栏配置：默认按来源决定关键词字段与分类来源', () => {
  const device = resolveFilterBarConfig({ source: 'device' })
  assert.equal(device.keywordField, PAGE_FILTER_KEYWORD_FIELDS.device)
  assert.equal(device.keywordField, 'deviceName')
  assert.equal(device.categorySource, 'device')
  assert.equal(device.keywordPlaceholder, '搜索设备名称')
  assert.equal(device.debounce, 300)
  assert.equal(device.manageAction, 'category-manage')
  assert.equal(device.showCategory, true)
  assert.equal(device.showKeyword, true)
  assert.equal(device.showManage, true)

  const product = resolveFilterBarConfig({ source: 'product' })
  assert.equal(product.keywordField, 'name')
  assert.equal(product.categorySource, 'product')
  assert.equal(product.keywordPlaceholder, '搜索产品名称')
})

test('筛选栏配置：分类来源与数据来源解耦，「搜设备按产品分类收窄」合法', () => {
  const config = resolveFilterBarConfig({ source: 'device', categorySource: 'product' })
  assert.equal(config.source, 'device')
  assert.equal(config.categorySource, 'product')
  assert.equal(config.keywordField, 'deviceName')
})

test('筛选栏配置：categorySource=none 时不渲染分类与维护入口', () => {
  const config = resolveFilterBarConfig({ source: 'device', categorySource: 'none' })
  assert.equal(config.categorySource, 'none')
  assert.equal(config.showCategory, false)
  // 没有分类维度就没有「管理分类」的对象，齿轮一起消失，不能留一个点不动的图标。
  assert.equal(config.showManage, false)
  assert.equal(config.showKeyword, true)
})

test('筛选栏配置：非法分类来源回落数据来源，不产生第三种取值', () => {
  const config = resolveFilterBarConfig({ source: 'device', categorySource: 'warehouse' })
  assert.equal(config.categorySource, 'device')
  assert.ok(PAGE_FILTER_CATEGORY_SOURCES.includes(config.categorySource))
})

test('筛选栏配置：关键词字段可覆盖，占位与维护入口可关', () => {
  const config = resolveFilterBarConfig({
    source: 'device',
    keywordField: 'code',
    keywordPlaceholder: '搜索设备编号',
    manageLabel: '维护设备分类',
    manageAction: 'open-device-category'
  })
  assert.equal(config.keywordField, 'code')
  assert.equal(config.keywordPlaceholder, '搜索设备编号')
  assert.equal(config.manageLabel, '维护设备分类')
  assert.equal(config.manageAction, 'open-device-category')
})

test('筛选栏配置：防抖夹在 0–2000，脏值回落默认', () => {
  assert.equal(resolveFilterBarConfig({ debounce: -50 }).debounce, 0)
  assert.equal(resolveFilterBarConfig({ debounce: 0 }).debounce, 0)
  assert.equal(resolveFilterBarConfig({ debounce: 9000 }).debounce, 2000)
  assert.equal(resolveFilterBarConfig({ debounce: 'abc' }).debounce, 300)
  assert.equal(resolveFilterBarConfig({ debounce: undefined }).debounce, 300)
  assert.equal(resolveFilterBarConfig({ debounce: 450.7 }).debounce, 450)
})

test('筛选栏配置：三个显隐开关各自独立，false 才算关', () => {
  const config = resolveFilterBarConfig({
    source: 'device',
    showCategory: false,
    showManage: false
  })
  assert.equal(config.showCategory, false)
  assert.equal(config.showManage, false)
  assert.equal(config.showKeyword, true)
  // 布尔开关只认 === false：缺省与 'false' 字符串都不能关掉控件（配置层不做隐式转换）。
  assert.equal(resolveFilterBarConfig({ showKeyword: 'false' }).showKeyword, true)
  assert.equal(resolveFilterBarConfig({}).showKeyword, true)
})
