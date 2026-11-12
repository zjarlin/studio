import test from 'node:test'
import assert from 'node:assert/strict'
import { INDUSTRIAL_SYMBOLS } from '../../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import { drawingToIndustrial } from './bridge.mjs'
const node = (id, symbol, x = 0, y = 0) => ({ id, symbol, x, y, scale: 1, rotation: 0, label: id, state: 'idle' })
const scene = (nodes, connections = [], shapes = []) => ({ version: 1, width: 1000, height: 800, nodes, connections, shapes })
const connected = () => scene([node('pumpA', 'centrifugal-pump'), node('tankA', 'vertical-tank', 400)], [{ id: 'lineA', from: { node: 'pumpA', port: 'out' }, to: { node: 'tankA', port: 'in' } }])
test('real catalog preserves topology, identifiers and source without changing input', () => {
  const drawing = connected()
  const before = structuredClone(drawing)
  const result = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
  assert.deepEqual(drawing, before)
  assert.equal(result.document.pipelines.length, 1)
  assert.deepEqual(result.document.pipelines[0].from, { equipment: 'pumpA', port: 'out' })
  assert.equal(result.document.equipment[1].type, 'tank')
  assert.equal(result.sources.lineA, 'lineA')
  assert.ok(result.warnings.some(value => value.includes('no process medium')))
})
test('plan center differences honor explicit scale, schematic ignores pixel distances', () => {
  const drawing = connected()
  const plan = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS, { layout: 'plan', metersPerUnit: 0.02 }).document
  assert.ok(Math.abs(plan.equipment[1].position[0] - plan.equipment[0].position[0] - 8) < 1e-10)
  const first = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document
  drawing.nodes[1].x = 9000
  const second = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document
  assert.deepEqual(first.equipment.map(item => item.position), second.equipment.map(item => item.position))
})
test('unknown symbols and geometry are reported, explicit CAD shape overrides work', () => {
  const drawing = scene([node('pumpA', 'gear-pump'), node('unknownA', 'made-up')], [], [{ id: 'shapeA', kind: 'rectangle', x: 20, y: 30, width: 80, height: 50, text: 'CAD basin' }])
  const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
  assert.equal(report.document.equipment.length, 1)
  assert.ok(report.warnings.some(value => value.includes('unknownA: unsupported')))
  assert.ok(report.warnings.some(value => value.includes('shapeA: unsupported')))
  const converted = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS, { equipmentOverrides: { shapeA: { type: 'basin', size: [8, 3, 5] } } })
  assert.equal(converted.document.equipment[1].label, 'CAD basin')
  assert.equal(converted.document.equipment[1].type, 'basin')
})
test('unsupported connections and media/direction conflicts are never silently lost', () => {
  const drawing = connected()
  drawing.nodes[0].symbol = 'fan'
  const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
  assert.equal(report.document.pipelines.length, 0)
  assert.ok(report.warnings.some(value => value.startsWith('lineA: connection not converted')))
  drawing.nodes[0].symbol = 'gear-pump'
  drawing.connections[0].from.port = 'in'
  assert.equal(drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document.pipelines.length, 0)
})
test('invalid options, duplicate IDs, empty and wholly unsupported input fail', () => {
  for (const options of [{ metersPerUnit: 0 }, { metersPerUnit: NaN }, { layout: 'pixels' }, { spacing: -1 }, { rack: Infinity }, { equipmentOverrides: { absent: { type: 'pump' } } }]) {
    assert.throws(() => drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, options), /drawing-conversion/)
  }
  assert.throws(() => drawingToIndustrial(scene([]), INDUSTRIAL_SYMBOLS), /no supported equipment/)
  assert.throws(() => drawingToIndustrial(scene([node('x', 'made-up')]), INDUSTRIAL_SYMBOLS), /no supported equipment/)
  assert.throws(() => drawingToIndustrial(scene([node('x', 'gear-pump'), node('x', 'fan')]), INDUSTRIAL_SYMBOLS), /duplicate id/)
})
test('binding maps only explicit variable and unambiguous signal', () => {
  const drawing = connected()
  drawing.nodes[0].binding = { variableId: 'pump.running' }
  drawing.nodes[1].binding = { deviceId: 'deviceA', key: 'level' }
  const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
  assert.deepEqual(report.document.equipment[0].binding, { running: 'pump.running' })
  assert.deepEqual(report.document.equipment[1].binding, {})
  assert.ok(report.warnings.some(value => value.includes('tankA: binding cannot')))
})
