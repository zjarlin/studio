import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeRootOf,
  columnItemsOf,
  isLeafMenu,
  menuModeForViewport,
  MENU_MODES
} from '../../frontend/plugins/layout/menuMode.ts'

const leaf = (id) => ({ id, label: id })
const root = (id, children) => ({ id, label: id, children })

test('菜单形态只认三个值，移动端一律回到单列侧栏', () => {
  assert.deepEqual([...MENU_MODES], ['side', 'columns', 'top'])
  assert.equal(menuModeForViewport('top', false), 'top')
  assert.equal(menuModeForViewport('columns', false), 'columns')
  assert.equal(menuModeForViewport('top', true), 'side')
  assert.equal(menuModeForViewport('columns', true), 'side')
})

test('一级命中按路径段比较，不让前缀相同的兄弟菜单误命中', () => {
  const roots = [root('/iot', [leaf('/iot/device')]), leaf('/iot-edge'), leaf('/home')]
  assert.equal(activeRootOf(roots, '/iot/device')?.id, '/iot')
  // `/iot-edge` 与 `/iot` 共享前缀，但不是它的子项。
  assert.equal(activeRootOf(roots, '/iot-edge')?.id, '/iot-edge')
  assert.equal(activeRootOf(roots, '/iot-edge/config')?.id, '/iot-edge')
  assert.equal(activeRootOf(roots, '/elsewhere'), undefined)
})

test('目录 ID 不必等于路由，子项命中也能定位一级目录', () => {
  const roots = [
    root('dir:/系统管理', [root('dir:/消息中心', [leaf('/system/notices')])]),
    leaf('/account')
  ]
  assert.equal(activeRootOf(roots, '/system/notices')?.id, 'dir:/系统管理')
})

test('多个一级项都能命中时取最长的一支', () => {
  const roots = [leaf('/system'), leaf('/system/menu')]
  assert.equal(activeRootOf(roots, '/system/menu')?.id, '/system/menu')
  assert.equal(activeRootOf(roots, '/system/role')?.id, '/system')
})

test('双栏右列显示子项；叶级一级项退化成它自己，右列不会空着', () => {
  assert.deepEqual(columnItemsOf(root('/system', [leaf('/system/user')])).map((i) => i.id), [
    '/system/user'
  ])
  assert.deepEqual(columnItemsOf(leaf('/home')).map((i) => i.id), ['/home'])
  assert.deepEqual(columnItemsOf(undefined), [])
})

test('目录与叶子只在「点它要不要跳转」上有区别', () => {
  assert.equal(isLeafMenu(root('/iot', [leaf('/iot/device')])), false)
  assert.equal(isLeafMenu(root('/empty', [])), true)
  assert.equal(isLeafMenu(leaf('/home')), true)
})
