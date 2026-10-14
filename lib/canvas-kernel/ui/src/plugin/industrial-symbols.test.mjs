import assert from 'node:assert/strict'
import test from 'node:test'
import { INDUSTRIAL_SYMBOLS } from '../catalog/catalog.mjs'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from './industrial-symbols.mjs'
import { validateCanvasPlugin } from './validate.mjs'

test('工业图元插件覆盖完整 catalog 并通过契约校验', () => {
  assert.equal(INDUSTRIAL_SYMBOLS_PLUGIN.id, 'industrial-symbols')
  assert.equal(INDUSTRIAL_SYMBOLS_PLUGIN.symbols.length, INDUSTRIAL_SYMBOLS.length)
  assert.deepEqual(validateCanvasPlugin(INDUSTRIAL_SYMBOLS_PLUGIN), [])
})

test('工业插件提供属性与事件贡献样板', () => {
  const pump = INDUSTRIAL_SYMBOLS_PLUGIN.symbols.find((symbol) => symbol.id === 'centrifugal-pump')
  const tank = INDUSTRIAL_SYMBOLS_PLUGIN.symbols.find((symbol) => symbol.id === 'vertical-tank')
  assert.equal(pump.properties[0].key, 'speed')
  assert.equal(pump.events[0].kind, 'CLICK')
  assert.equal(tank.properties[0].key, 'capacity')
  assert.equal(tank.events[0].kind, 'DOUBLE_CLICK')
  assert.equal(pump.events[0].onEvent({}, { id: 'pump-1', state: 'running' })[0].type, 'SHOW_MESSAGE')
})
