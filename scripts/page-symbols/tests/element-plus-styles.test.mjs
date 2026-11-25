import assert from 'node:assert/strict'
import test from 'node:test'
import { withElementPlusStyleDependencies } from '../element-plus-styles.mjs'

test('Element Plus 模态组件补齐 overlay 样式依赖且不修改输入', () => {
  for (const component of ['el-dialog', 'el-drawer', 'el-message-box']) {
    const input = new Set(['base', component])
    const styles = withElementPlusStyleDependencies(input)
    assert.deepEqual([...styles].sort(), ['base', component, 'el-overlay'].sort())
    assert.deepEqual([...input], ['base', component])
  }
})

test('普通组件和重复闭包保持稳定', () => {
  const styles = withElementPlusStyleDependencies(new Set(['base', 'el-button', 'el-overlay']))
  assert.deepEqual([...styles], ['base', 'el-button', 'el-overlay'])
})
