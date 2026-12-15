import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTION_BUTTON_TYPES,
  resolveActionButtonType
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

// 画布「按钮」图元（page-action-button）渲染的是真 ElButton，视觉类型走契约层白名单：
// 已存画面（如租户页种子里的「新增」）配置里没有 buttonType，不能因为缺这一项就
// 回落成原生按钮外观或把任意字符串当类型传给 Element Plus。

test('按钮类型：缺配置时回落 primary，与布局内置「新增」一致', () => {
  assert.equal(resolveActionButtonType({}), 'primary')
  assert.equal(resolveActionButtonType(), 'primary')
  assert.equal(resolveActionButtonType({ buttonType: undefined }), 'primary')
  assert.equal(resolveActionButtonType({ buttonType: null }), 'primary')
})

test('按钮类型：白名单内的值原样保留（含空串＝默认按钮）', () => {
  for (const value of ACTION_BUTTON_TYPES) {
    assert.equal(resolveActionButtonType({ buttonType: value }), value)
  }
})

test('按钮类型：白名单外的脏值回落 primary，不透传给 Element Plus', () => {
  assert.equal(resolveActionButtonType({ buttonType: 'button' }), 'primary')
  assert.equal(resolveActionButtonType({ buttonType: 'PRIMARY' }), 'primary')
  assert.equal(resolveActionButtonType({ buttonType: 123 }), 'primary')
})
