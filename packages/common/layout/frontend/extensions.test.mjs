import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { computed, effectScope } from 'vue'
import { LAYOUT_HEADER_SLOT, LAYOUT_SETTINGS_SLOT, LayoutRegistry, useLayoutSlot } from './extensions.ts'

test('布局先挂载，插件后装载：两个插槽随同一 Fiber 更新，Vue 销毁后不再订阅', async () => {
  const root = new Context()
  const registryFiber = await root.plugin(LayoutRegistry)
  const scope = effectScope()
  const slots = scope.run(() => {
    const headers = useLayoutSlot(root.get('layout'), LAYOUT_HEADER_SLOT)
    const tabs = useLayoutSlot(root.get('layout'), LAYOUT_SETTINGS_SLOT)
    return computed(() => [...headers.value, ...tabs.value].map(item => item.id))
  })
  const plugin = { name: 'test/database', inject: ['layout'], apply(ctx) {
    ctx.layout.register(LAYOUT_HEADER_SLOT, { id: 'shortcut', component: {} })
    ctx.layout.register(LAYOUT_SETTINGS_SLOT, { id: 'connection', title: '数据库', component: {} })
  } }
  try {
    assert.deepEqual(slots.value, [])
    const fiber = await root.plugin(plugin)
    assert.deepEqual(slots.value, ['shortcut', 'connection'])
    await fiber.dispose()
    assert.deepEqual(slots.value, [])
    scope.stop()
    const again = await root.plugin(plugin)
    assert.deepEqual(slots.value, [])
    await again.dispose()
  } finally {
    scope.stop()
    await registryFiber.dispose()
  }
})
