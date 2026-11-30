// 变量 / 函数标识派生契约。钉住四件事：
//   1. 中文名 → 拼音 camelCase（与产品 / 设备 / 物模型同一套规则）；
//   2. 画面之外的一切**共用**一张命名空间（与后端 `validateIdentity()` 同判据）；
//   3. 重名依次加序号（`wenDu2`），不编 `untitled`；
//   4. 名称里没有可转写的字母数字时返回空串，由调用方报「请填写名称」。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assetCodeFromName, sharedAssetCodes } from '../frontend/project-assets/asset-key.mjs'

test('中文名称拼成 camelCase', () => {
  assert.equal(assetCodeFromName('温度', []), 'wenDu')
  assert.equal(assetCodeFromName('出水压力', []), 'chuShuiYaLi')
  assert.equal(assetCodeFromName('1号泵', []), '_1HaoBeng')
})

test('画面之外的一切共用一张命名空间，画面不占名额', () => {
  // 与后端 `validateIdentity()` 的判定逐条对齐：撞名判据是 `kind !== 'SCREEN'`。
  const codes = sharedAssetCodes([
    { kind: 'VARIABLE', code: 'wenDu' },
    { kind: 'FUNCTION', code: 'suanFa' },
    { kind: 'SYMBOL', code: 'custom_beng' },
    { kind: 'API', code: 'api_1' },
    { kind: 'SCREEN', code: 'shot' }
  ])
  assert.deepEqual([...codes].sort(), ['api_1', 'custom_beng', 'suanFa', 'wenDu'])
  assert.equal(assetCodeFromName('温度', codes), 'wenDu2')
})

test('派生的标识不超过后端 80 位上限', () => {
  // 物模型键的上限是 128，这里必须收紧到 80：多一位就在保存时被判非法。
  const code = assetCodeFromName('超长测试'.repeat(12), [])
  assert.equal(code.length, 80)
  assert.match(code, /^[A-Za-z_][A-Za-z0-9_]{0,79}$/)
})

test('重名依次加序号，而不是覆盖', () => {
  assert.equal(assetCodeFromName('温度', ['wenDu', 'wenDu2']), 'wenDu3')
})

test('转写不出字母数字时返回空串，代码里不编回退名', () => {
  assert.equal(assetCodeFromName('—— / ——', []), '')
  assert.equal(assetCodeFromName('   ', []), '')
  assert.equal(assetCodeFromName(undefined, []), '')
})
