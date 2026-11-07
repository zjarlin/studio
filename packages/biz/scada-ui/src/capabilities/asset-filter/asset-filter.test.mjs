import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ASSET_SORTS, filterAssets, queryTokens, sortAssets, visibleAssets } from './asset-filter.mjs'

const variable = (id, code, name, content = {}) => ({ id, code, name, kind: 'VARIABLE', revision: '1', content })

test('检索按空格分词、全部词元命中才保留', () => {
  const assets = [
    variable('1', 'tank_level', '高位水箱液位', { engineering: { description: '消防水箱', unit: 'm' } }),
    variable('2', 'tank_temp', '高位水箱温度', { engineering: { unit: '℃' } }),
    variable('3', 'pump_state', '泵状态', { alarm: { level: 'CRITICAL' } }),
  ]
  assert.deepEqual(queryTokens('  高位   水箱 '), ['高位', '水箱'])
  assert.deepEqual(filterAssets(assets, '').map((a) => a.code), ['tank_level', 'tank_temp', 'pump_state'])
  assert.deepEqual(filterAssets(assets, '水箱').map((a) => a.code), ['tank_level', 'tank_temp'])
  // 多词元是与关系，能同时按名称与标识收窄。
  assert.deepEqual(filterAssets(assets, '水箱 level').map((a) => a.code), ['tank_level'])
  // 大小写不敏感，说明、单位与报警等级都可检索。
  assert.deepEqual(filterAssets(assets, 'TANK').map((a) => a.code), ['tank_level', 'tank_temp'])
  assert.deepEqual(filterAssets(assets, '消防').map((a) => a.code), ['tank_level'])
  // 命中是子串匹配（有意为之：单位、说明片段都能搜到），因此 'temp' 只命中温度位号。
  assert.deepEqual(filterAssets(assets, 'temp').map((a) => a.code), ['tank_temp'])
  assert.deepEqual(filterAssets(assets, 'critical').map((a) => a.code), ['pump_state'])
  assert.deepEqual(filterAssets(assets, '不存在'), [])
  // 过滤不修改原数组。
  const before = assets.map((a) => a.code)
  filterAssets(assets, '水箱')
  assert.deepEqual(assets.map((a) => a.code), before)
})

test('排序支持标识、名称与读数，缺失读数排最后且结果稳定', () => {
  const assets = [
    variable('1', 'b_tag', '乙位号'),
    variable('2', 'a_tag', '甲位号'),
    variable('3', 'c_tag', '丙位号'),
  ]
  assert.deepEqual(sortAssets(assets, 'code').map((a) => a.code), ['a_tag', 'b_tag', 'c_tag'])
  assert.deepEqual(sortAssets(assets, 'name').map((a) => a.name), ['丙位号', '甲位号', '乙位号'])
  // 数字字符串按数值参与排序，不是按字典序。
  const readings = [{ id: '1', value: 5 }, { id: '2', value: '3' }, { id: '3', value: null }]
  assert.deepEqual(sortAssets(assets, 'value', readings).map((a) => a.code), ['a_tag', 'b_tag', 'c_tag'])
  // 非数值与缺失读数统一排最后，且彼此之间按标识兜底，不会插在数值中间。
  assert.deepEqual(
    sortAssets(assets, 'value', [{ id: '1', value: 'bad' }, { id: '3', value: 1 }]).map((a) => a.code),
    ['c_tag', 'a_tag', 'b_tag']
  )
  // 同一输入永远同一顺序（重复调用结果一致）。
  assert.deepEqual(
    sortAssets(assets, 'value', readings).map((a) => a.code),
    sortAssets(assets, 'value', readings).map((a) => a.code)
  )
  assert.ok(ASSET_SORTS.includes('code') && ASSET_SORTS.includes('value'))
})

test('组合入口先过滤再排序', () => {
  const assets = [
    variable('1', 'tank_b', '水箱乙'),
    variable('2', 'tank_a', '水箱甲'),
    variable('3', 'pump', '泵'),
  ]
  assert.deepEqual(
    visibleAssets(assets, { query: '水箱', sort: 'code' }).map((a) => a.code),
    ['tank_a', 'tank_b']
  )
  assert.deepEqual(visibleAssets(assets).map((a) => a.code), ['pump', 'tank_a', 'tank_b'])
  assert.deepEqual(visibleAssets(undefined, { query: 'x' }), [])
})
