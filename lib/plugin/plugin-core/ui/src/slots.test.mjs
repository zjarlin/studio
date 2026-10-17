import assert from 'node:assert/strict'
import test from 'node:test'
import { clearKernel, registerPlugin } from './registry.mjs'
import { declaredSlots, slotContributions } from './slots.mjs'

const panel = (id, key, payload) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets: [{ kind: 'panel', key, revision: 'r1', payload }]
})

test('按槽位收集贡献并稳定排序', () => {
  clearKernel()
  registerPlugin(panel('b', 'panel.b', { slot: 'tags-view.tools', component: 'B', order: 20 }))
  registerPlugin(panel('a', 'panel.a', { slot: 'tags-view.tools', component: 'A', order: 10 }))

  const items = slotContributions('tags-view.tools')

  assert.deepEqual(items.map((item) => item.key), ['panel.a', 'panel.b'])
  assert.deepEqual(items.map((item) => item.component), ['A', 'B'])
})

test('同序按面板 key 升序，结果与注册顺序无关', () => {
  clearKernel()
  registerPlugin(panel('z', 'panel.z', { slot: 'tags-view.tools', component: 'Z' }))
  registerPlugin(panel('a', 'panel.a', { slot: 'tags-view.tools', component: 'A' }))

  assert.deepEqual(slotContributions('tags-view.tools').map((item) => item.key), ['panel.a', 'panel.z'])
})

test('只返回该槽位的贡献，其它槽位与空槽位不计入', () => {
  clearKernel()
  registerPlugin(panel('a', 'panel.a', { slot: 'tags-view.tools', component: 'A' }))
  registerPlugin(panel('b', 'panel.b', { slot: 'sidebar.footer', component: 'B' }))

  assert.deepEqual(slotContributions('tags-view.tools').map((item) => item.key), ['panel.a'])
  assert.deepEqual(slotContributions('sidebar.footer').map((item) => item.key), ['panel.b'])
  assert.deepEqual(slotContributions('missing.slot'), [])
  assert.deepEqual(slotContributions(''), [])
})

test('缺少 component 的面板不计入槽位', () => {
  clearKernel()
  registerPlugin(panel('a', 'panel.a', { slot: 'tags-view.tools' }))

  assert.deepEqual(slotContributions('tags-view.tools'), [])
})

test('停用插件不贡献槽位', () => {
  clearKernel()
  registerPlugin({ ...panel('a', 'panel.a', { slot: 'tags-view.tools', component: 'A' }), enabled: false })

  assert.deepEqual(slotContributions('tags-view.tools'), [])
})

test('declaredSlots 列出全部已声明槽位', () => {
  clearKernel()
  registerPlugin(panel('a', 'panel.a', { slot: 'tags-view.tools', component: 'A' }))
  registerPlugin(panel('b', 'panel.b', { slot: 'sidebar.footer', component: 'B' }))

  assert.deepEqual(declaredSlots(), ['sidebar.footer', 'tags-view.tools'])
})
