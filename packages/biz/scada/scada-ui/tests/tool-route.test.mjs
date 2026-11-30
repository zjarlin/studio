import test from 'node:test'
import assert from 'node:assert/strict'
import { isWorkshopTab, resolveTool, resolveWorkshopTab } from '../frontend/workspace/tool-route.mjs'

test('旧工具名落到工作台入口，其它工具原样返回', () => {
  assert.deepEqual(resolveTool('symbols'), { tool: 'workshop', tab: 'symbols' })
  assert.deepEqual(resolveTool('apis'), { tool: 'workshop', tab: 'apis' })
  assert.deepEqual(resolveTool('models'), { tool: 'workshop', tab: 'models' })
  assert.deepEqual(resolveTool('dashboards'), { tool: 'drawing' })
  assert.deepEqual(resolveTool('drawing'), { tool: 'drawing' })
  assert.deepEqual(resolveTool(undefined), {})
})

test('工作台页签按旧深链接、查询参数、页面默认值依次回落', () => {
  assert.equal(resolveWorkshopTab('apis', '', 'symbols'), 'apis')
  assert.equal(resolveWorkshopTab('workshop', 'apis', 'symbols'), 'apis')
  assert.equal(resolveWorkshopTab('workshop', 'models', 'symbols'), 'models')
  assert.equal(resolveWorkshopTab('workshop', 'bogus', 'symbols'), 'symbols')
  assert.equal(resolveWorkshopTab(undefined, undefined, 'apis'), 'apis')
})

test('页签只接受图元工坊、接口库与模型素材', () => {
  assert.equal(isWorkshopTab('symbols'), true)
  assert.equal(isWorkshopTab('apis'), true)
  assert.equal(isWorkshopTab('models'), true)
  assert.equal(isWorkshopTab('drawing'), false)
  assert.equal(isWorkshopTab(undefined), false)
})
