import assert from 'node:assert/strict'
import test from 'node:test'
import { offerContextMenu } from '../frontend/components/navigation-menu/context-menu.ts'

test('公共菜单只隔离父子节点，是否接管右键由消费方决定', () => {
  const calls = []
  const event = {
    stopPropagation: () => calls.push('stopPropagation'),
    preventDefault: () => calls.push('preventDefault')
  }
  offerContextMenu(event, () => calls.push('deliver'))
  assert.deepEqual(calls, ['stopPropagation', 'deliver'])
  assert.equal(event.defaultPrevented, undefined)
})
