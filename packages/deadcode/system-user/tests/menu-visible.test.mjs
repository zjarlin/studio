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

test('视图表单的「导航栏显示」仍由契约字段驱动，而不是从表单模型里消失', () => {
  const source = readFileSync(
    new URL('../frontend/views/system/menu/MenuForm.vue', import.meta.url),
    'utf8'
  )
  assert.match(source, /'visible'/)
  assert.match(source, /visible:\s*true/)
  assert.match(source, /menuVisibleOf\(detail\)/)
})

test('视图表单模型包含 visible（不是 Omit 掉的可选字段）', () => {
  const types = readFileSync(
    new URL('../shared/menu.ts', import.meta.url),
    'utf8'
  )
  assert.match(types, /type MenuWriteForm = Omit<Partial<MenuVO>,\s*'createTime'>/)
  assert.match(types, /type MenuFormModel = MenuWriteForm/)
  assert.doesNotMatch(types, /Omit<[\s\S]*'visible'/)
})
