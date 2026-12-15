import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTool } from '../frontend/workspace/tool-route.mjs'

test('旧工具名落到工作台入口，其它工具原样返回', () => {
  assert.deepEqual(resolveTool('symbols'), { tool: 'workshop', tab: 'symbols' })
  assert.deepEqual(resolveTool('apis'), { tool: 'workshop', tab: 'apis' })
  assert.deepEqual(resolveTool('dashboards'), { tool: 'drawing' })
  assert.deepEqual(resolveTool('drawing'), { tool: 'drawing' })
  assert.deepEqual(resolveTool(undefined), {})
})

test('工坊只识别图元和接口页签，旧工具名优先，其他工具不读取页签', () => {
  assert.equal(resolveTool('apis', 'symbols').tab, 'apis')
  assert.equal(resolveTool('workshop', 'apis').tab, 'apis')
  assert.equal(resolveTool('workshop', 'symbols').tab, 'symbols')
  assert.equal(resolveTool('workshop', 'bogus').tab, undefined)
  assert.deepEqual(resolveTool('drawing', 'models'), { tool: 'drawing' })
})

test('两种旧模型深链接都定位三维图元，不再产生独立页签', () => {
  const target = { tool: 'workshop', tab: 'symbols', symbolView: '3d' }
  assert.deepEqual(resolveTool('models'), target)
  assert.deepEqual(resolveTool('workshop', 'models'), target)
  assert.deepEqual(resolveTool('apis', 'models'), { tool: 'workshop', tab: 'apis' })
})
