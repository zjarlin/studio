import test from 'node:test'
import assert from 'node:assert/strict'
import { createDataflow } from './engine.mjs'
import { validateDataGraph } from './model.mjs'
import { dataflowPresentation } from './presentation.mjs'
import { FBD_PLUGIN, FBD_SYMBOLS } from './plugin.mjs'
import { acquirePlugins } from '../../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { INDUSTRIAL_SYMBOLS } from '../catalog.mjs'
import { applyDrawingCommands, validateScene } from '../scene.mjs'

const node = (id, type, config = {}) => ({
  id,
  symbol: type,
  label: id,
  x: 40,
  y: 40,
  scale: 1,
  rotation: 0,
  state: 'idle',
  config
})
const wire = (id, from, to, port) => ({
  id,
  kind: 'data',
  from: { node: from, port: 'out' },
  to: { node: to, port }
})
const fixture = () => ({
  version: 1,
  width: 1000,
  height: 700,
  shapes: [],
  nodes: [
    node('source', 'fbd-source'),
    node('constant', 'fbd-constant', { value: 2 }),
    node('multiply', 'fbd-multiply'),
    node('tank', 'vertical-tank')
  ],
  connections: [
    wire('a', 'source', 'multiply', 'a'),
    wire('b', 'constant', 'multiply', 'b'),
    wire('c', 'multiply', 'tank', 'data:value')
  ]
})

test('真实 BaklavaJS 按依赖计算、扇出并保留最早采样时间', async () => {
  const graph = fixture()
  graph.connections.push(wire('d', 'multiply', 'tank', 'data:fillFraction'))
  const engine = createDataflow(graph)
  const result = await engine.run({ source: { status: 'good', value: 0.2, sampledAt: 100 } }, 200)
  assert.equal(result.blocks.multiply.value, 0.4)
  assert.equal(result.outputs.tank.value.value, 0.4)
  assert.equal(result.outputs.tank.fillFraction.sampledAt, 100)
  const original = JSON.stringify(graph)
  const display = dataflowPresentation(graph, result, (status) => status)
  assert.deepEqual(
    display.nodes.map((entry) => entry.id),
    ['tank']
  )
  assert.equal(display.connections.length, 0)
  assert.equal(display.nodes[0].fillFraction, 0.4)
  assert.equal(JSON.stringify(graph), original)
})

test('坏质量、过期和缺失值覆盖上一次有效输出，不能变成零', async () => {
  const engine = createDataflow(fixture())
  await engine.run({ source: { status: 'good', value: 12, sampledAt: 100 } })
  for (const status of ['bad', 'stale', 'missing']) {
    const result = await engine.run({
      source: { status, value: 12, sampledAt: 100 }
    })
    assert.equal(result.outputs.tank.value.status, status)
    assert.equal(result.outputs.tank.value.value, undefined)
  }
})

test('动态类型错误、除零和未连接输入明确失效', async () => {
  const graph = fixture()
  assert.equal(
    (
      await createDataflow(graph).run({
        source: { status: 'good', value: '12' }
      })
    ).blocks.multiply.status,
    'bad'
  )
  graph.nodes[2].symbol = 'fbd-divide'
  graph.nodes[1].config.value = 0
  assert.equal(
    (await createDataflow(graph).run({ source: { status: 'good', value: 12 } })).blocks.multiply
      .quality,
    'fbd.invalidResult'
  )
  graph.connections = graph.connections.filter((line) => line.id !== 'b')
  assert.equal(
    (await createDataflow(graph).run({ source: { status: 'good', value: 12 } })).blocks.multiply
      .status,
    'missing'
  )
})

test('拒绝循环、多重驱动、静态类型错误及已有数据绑定', () => {
  const graph = fixture()
  graph.nodes.push(node('other', 'fbd-add'))
  graph.connections.push(wire('d', 'multiply', 'other', 'a'), wire('e', 'other', 'multiply', 'b'))
  graph.connections = graph.connections.filter((line) => line.id !== 'b')
  assert.throws(() => validateDataGraph(graph), /cycle/)
  const duplicate = fixture()
  duplicate.connections.push(wire('d', 'constant', 'multiply', 'a'))
  assert.throws(() => validateDataGraph(duplicate), /duplicateInput/)
  const wrong = fixture()
  wrong.nodes[1].symbol = 'fbd-boolean'
  wrong.nodes[1].config.value = true
  assert.throws(() => validateDataGraph(wrong), /typeMismatch/)
  const bound = fixture()
  bound.nodes[3].binding = { variableId: '1' }
  assert.throws(() => validateDataGraph(bound), /bindingConflict/)
})

test('保存重载、删节点清理连线、旧工艺线保持兼容', () => {
  const release = acquirePlugins([FBD_PLUGIN])
  try {
    const catalog = [...INDUSTRIAL_SYMBOLS, ...FBD_SYMBOLS]
    const graph = validateScene(fixture(), catalog)
    assert.deepEqual(validateScene(JSON.parse(JSON.stringify(graph)), catalog), graph)
    const removed = applyDrawingCommands(graph, [{ op: 'remove', id: 'multiply' }], catalog)
    assert.equal(removed.connections.length, 0)
    const legacy = {
      ...fixture(),
      nodes: [node('left', 'vertical-tank'), node('right', 'vertical-tank')],
      connections: [
        {
          id: 'pipe',
          from: { node: 'left', port: 'out' },
          to: { node: 'right', port: 'in' }
        }
      ]
    }
    assert.equal(validateScene(legacy, catalog).connections[0].kind, undefined)
    assert.equal(
      dataflowPresentation(legacy, { blocks: {}, outputs: {} }, String).connections.length,
      1
    )
  } finally {
    release()
  }
})

test('每个实例独立、运行投影失效后清掉填充和旧值', async () => {
  const graph = fixture()
  graph.connections.push(wire('d', 'multiply', 'tank', 'data:fillFraction'))
  const first = await createDataflow(graph).run({
    source: { status: 'good', value: 0.25 }
  })
  const second = await createDataflow(graph).run({
    source: { status: 'good', value: 0.4 }
  })
  assert.equal(first.outputs.tank.value.value, 0.5)
  assert.equal(second.outputs.tank.value.value, 0.8)
  const display = dataflowPresentation(graph, { blocks: {}, outputs: {} }, String)
  assert.equal(display.nodes[0].value, undefined)
  assert.equal(display.nodes[0].fillFraction, undefined)
  assert.equal(display.nodes[0].state, 'offline')
})
