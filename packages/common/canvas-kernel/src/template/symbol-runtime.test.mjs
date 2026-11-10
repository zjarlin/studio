import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSymbolHtml, resolveSymbolParts, templateScope } from './symbol-runtime.mjs'

const symbol = {
  code: 'custom_demo',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M0 0H128V128H0Z', fill: 'none', stroke: 'outline', strokeWidth: 0 }],
  ports: [],
  signals: [],
  html: { source: '<b>{{ total }} {{ title }}</b>', parameters: [{ name: 'title', type: 'string', value: '合计' }] }
}

test('接口取值脚本产出的变量进入图元作用域，节点配置不被覆盖', () => {
  const resolved = resolveSymbolHtml(symbol, { title: '小计' }, { value: 1, variables: { total: 3, title: '不应覆盖' } })
  assert.equal(resolved.failed, false)
  assert.equal(resolved.html, '<b>3 小计</b>')
})

test('没有派生变量时不伪造变量；缺变量按失败回退，不输出半成品', () => {
  // `total` 只有接口取值脚本才会产出：没有它时整段回退，而不是留下 `{{ total }}` 或空白片段。
  assert.deepEqual(resolveSymbolHtml(symbol, {}, { value: 1 }), { html: '', failed: true })
  assert.equal(resolveSymbolParts(symbol, {}, {}).failed, false)
})

test('模板作用域：参数默认值 → 节点配置，未定义不写入', () => {
  assert.deepEqual(templateScope(symbol, { title: undefined, x: 1 }), { title: '合计', x: 1 })
})
