import assert from 'node:assert/strict'
import test from 'node:test'
import { delegateContextMenu } from '../../frontend/shell/contextMenu.ts'

class RightClick {
  defaultPrevented = false
  preventDefault() {
    this.defaultPrevented = true
  }
}

test('管理扩展真正接住右键后才取消浏览器原生菜单', () => {
  const handled = new RightClick()
  assert.equal(delegateContextMenu(handled, () => true), true)
  assert.equal(handled.defaultPrevented, true)

  const fallback = new RightClick()
  assert.equal(delegateContextMenu(fallback, () => false), false)
  assert.equal(fallback.defaultPrevented, false)

  const missing = new RightClick()
  assert.equal(delegateContextMenu(missing, () => undefined), false)
  assert.equal(missing.defaultPrevented, false)
})
