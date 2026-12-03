// 资产引用下拉的候选项契约。钉住四件事：
//   1. 宿主没注入清单时返回空数组；有残留值时补一条 `missing`，字段始终保持下拉；
//   2. 有清单时按显示名排序，同名按标识，没有名称的用标识参与排序；
//   3. 清单非空时，当前值不在清单里要补一条 `missing` 项，否则 `<select>` 会静默显示第一项，
//      保存时把用户没动过的引用改掉；
//   4. 当前值已在清单里、或为空时不补项。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assetReferenceOptions } from '../frontend/graphics/asset-choices.mjs'

test('没有资产清单且没有残留值时返回空数组（下拉里只剩「手填标识」）', () => {
  assert.deepEqual(assetReferenceOptions(undefined, undefined), [])
  assert.deepEqual(assetReferenceOptions([], ''), [])
  assert.deepEqual(assetReferenceOptions([], '  '), [])
})

test('没有资产清单但文档里有残留值时，补成失效项让作者看见', () => {
  assert.deepEqual(assetReferenceOptions([], 'ss'), [{ code: 'ss', name: '', missing: true }])
  assert.deepEqual(assetReferenceOptions(undefined, 'ss'), [{ code: 'ss', name: '', missing: true }])
})

test('按显示名排序，同名再按标识', () => {
  const options = assetReferenceOptions(
    [
      { code: 'tank', name: 'Tank' },
      { code: 'b_pump', name: 'Pump' },
      { code: 'a_pump', name: 'Pump' }
    ],
    undefined
  )
  assert.deepEqual(
    options.map((option) => option.code),
    ['a_pump', 'b_pump', 'tank']
  )
  assert.ok(options.every((option) => option.missing === false))
})

test('当前值不在清单里时补一条已失效候选项', () => {
  const options = assetReferenceOptions([{ code: 'main', name: 'Main' }], 'ss')
  assert.deepEqual(options.at(-1), { code: 'ss', name: '', missing: true })
  assert.equal(options.filter((option) => option.missing).length, 1)
})

test('当前值已在清单里或为空时不补项', () => {
  const choices = [{ code: 'main', name: 'Main' }]
  assert.deepEqual(assetReferenceOptions(choices, 'main'), [
    { code: 'main', name: 'Main', missing: false }
  ])
  assert.deepEqual(assetReferenceOptions(choices, undefined), [
    { code: 'main', name: 'Main', missing: false }
  ])
  assert.deepEqual(assetReferenceOptions(choices, '  '), [
    { code: 'main', name: 'Main', missing: false }
  ])
})

test('重复标识只保留一条，名称缺失时回落为空串并按标识排序', () => {
  const options = assetReferenceOptions(
    [
      { code: 'main', name: 'Main' },
      { code: 'main', name: '重复' },
      { code: '', name: '空标识' },
      { code: 'unspecified' }
    ],
    undefined
  )
  assert.deepEqual(options, [
    { code: 'main', name: 'Main', missing: false },
    { code: 'unspecified', name: '', missing: false }
  ])
})
