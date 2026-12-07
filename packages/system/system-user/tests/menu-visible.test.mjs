import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { menuVisibleOf, menuVisiblePatch } from '../frontend/views/system/menu/menu-visible.mjs'

// —— 读值 / 写入补丁 ——

test('导航栏显示的读值：四个"假"形态都算隐藏，null/缺省算可见', () => {
  // 与 `@zjarlin/ui-kit` 的 `isMenuVisible` 同一份实现：列表、表单、侧栏对同一行
  // 给同一个答案。库里 `visible` 有 boolean / smallint / text 三种历史形态。
  for (const hidden of [false, 0, 'false', '0']) {
    assert.equal(menuVisibleOf({ visible: hidden }), false, String(hidden))
  }
  for (const shown of [true, 1, 'true', '1', null, undefined]) {
    assert.equal(menuVisibleOf({ visible: shown }), true, String(shown))
  }
  // 早期种子没写这一列（NULL）时按可见处理，与后端 `menuRowValues` 的 `?: true` 一致；
  // 读接口对这种行**不返回这个键**，所以表单回填也要走这里。
  assert.equal(menuVisibleOf({}), true)
  assert.equal(menuVisibleOf(null), true)
})

test('导航栏显示的写入补丁只带 id + visible，编号保持字符串', () => {
  // 表单提交会带整份可编辑字段；列表开关只该改这一列。
  assert.deepEqual(menuVisiblePatch('-26908571709179', false), {
    id: '-26908571709179',
    visible: false
  })
  // 归一走同一份判据，不走 `Boolean()`：`Boolean('false')` 是 `true`，
  // 那样会把「关」写成「开」。
  assert.equal(menuVisiblePatch('5029', 'false').visible, false)
  assert.equal(menuVisiblePatch('5029', '0').visible, false)
  assert.equal(menuVisiblePatch('5029', 0).visible, false)
  assert.equal(menuVisiblePatch('5029', 'true').visible, true)
  assert.equal(menuVisiblePatch('5029', true).visible, true)
})

// —— 回归守卫：视图表单必须真的能改，而不只是列表能改 ——

test('视图表单的「导航栏显示」是绑定 formData.visible 的开关，不是只读说明', () => {
  // 8a4a0033 曾把这一项从 `el-radio-group` 删成一段只读文字（理由写的是「v-meta 是唯一
  // 开关」），f7950a8e 又把列表开关加回来 —— 结果就是「列表能改、表单改不了」。
  // 类型检查拦不住「整项被删」，所以这里钉住控件本身：改了文案可以，控件必须在。
  const source = readFileSync(
    new URL('../frontend/views/system/menu/MenuForm.vue', import.meta.url),
    'utf8'
  )
  const start = source.indexOf('label="导航栏显示"')
  assert.ok(start > 0, '视图表单里必须有「导航栏显示」这一项')
  const block = source.slice(start, source.indexOf('</el-form-item>', start))
  assert.match(block, /<el-switch[^>]*v-model="formData\.visible"/)
})

test('视图表单模型包含 visible（不是 Omit 掉的可选字段）', () => {
  // 只改模板、把字段从模型里 Omit 掉，`v-model` 会退化成「改了不提交」；
  // 这条与上一条配对：控件在 && 模型在，才叫「能改」。
  const types = readFileSync(
    new URL('../shared/index.ts', import.meta.url),
    'utf8'
  )
  const declaration = types.slice(types.indexOf('export type MenuFormModel'))
  assert.match(declaration.slice(0, 200), /Omit<[\s\S]*Partial<[^>]*MenuVO[^>]*>,[\s\S]*'createTime'/)
  assert.doesNotMatch(declaration.slice(0, 200), /'visible'/)
})
