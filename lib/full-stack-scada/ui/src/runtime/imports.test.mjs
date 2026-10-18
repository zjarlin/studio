import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planAssetImport } from '../../../src/main/resources/scada-runtime/imports.mjs'
import { evaluateAssets } from './assets.mjs'

const asset = (id, kind, code, content) => ({ id, kind, code, name: code, revision: '1', content })
const variable = (id, code, content = {}) => asset(id, 'VARIABLE', code, { type: 'number', source: 'INTERNAL', value: 10, ...content })
const state = (assets, layout = {}) => ({ assets, layout })
const source = () => state([
  variable('1', 'base'),
  asset('2', 'FUNCTION', 'Scale', { params: ['x'], body: 'Scale = x * 2 + base', returns: 'number' }),
  variable('3', 'scaled', { source: 'EXPRESSION', expression: 'Scale(4)' }),
  asset('4', 'SCREEN', 'screen', { id: 'screen', name: 'screen', scadaDrawing: { nodes: [{ binding: { variableId: '3' } }] } }),
  variable('5', 'unrelated', { source: 'EXPRESSION', expression: 'missing + 1' })
])

test('画面递归携带实际依赖，不执行脚本，不受无关坏表达式影响，来源保持不变', () => {
  const original = source()
  const before = structuredClone(original)
  const plan = planAssetImport(original, state([]), { modules: ['views'] }, [])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((item) => item.code)), new Set(['base', 'Scale', 'scaled', 'screen']))
  assert.deepEqual(plan.accepted, { views: 1, variables: 2, functions: 1, scripts: 0, flows: 0, dashboards: 0, symbols: 0, controls: 0 })
  assert.equal(evaluateAssets(plan.assets).find((reading) => reading.code === 'scaled').value, 18)
  assert.equal(plan.layout.start, 'screen')
  assert.equal(plan.layout.navigation.items[0].view, 'screen')
  assert.deepEqual(original, before)
})

test('必须明确复用同标识兼容资产，复用函数截断来源依赖并使用目标定义', () => {
  const target = state([asset('20', 'FUNCTION', 'Scale', { params: ['n'], body: 'Scale = n * 3', returns: 'number' })])
  const blocked = planAssetImport(source(), target, { modules: ['views'] }, [])
  assert.ok(blocked.conflicts.some((item) => item.key === 'Scale'))
  const plan = planAssetImport(source(), target, { modules: ['views'], reuseIds: ['2'] }, [])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((item) => item.code)), new Set(['screen', 'scaled']))
  assert.equal(plan.items.find((item) => item.id === '2').targetId, '20')
  assert.equal(evaluateAssets([...target.assets, ...plan.assets]).find((reading) => reading.code === 'scaled').value, 12)
  assert.equal(target.assets[0].content.body, 'Scale = n * 3')
  const incompatible = state([variable('20', 'Scale')])
  assert.ok(planAssetImport(source(), incompatible, { modules: ['views'], reuseIds: ['2'] }, []).conflicts.length)
})

test('设备变量与直接画面绑定共用显式点位映射，不携带来源设备身份', () => {
  const sourceAssets = state([
    variable('1', 'pressure', { source: 'DEVICE', deviceId: '99', key: 'pressure' }),
    asset('2', 'SCREEN', 'screen', { id: 'screen', name: 'screen', scadaDrawing: { nodes: [
      { binding: { variableId: '1' } }, { binding: { deviceId: '99', key: 'pressure', precision: 2 } }
    ] } })
  ])
  const before = structuredClone(sourceAssets)
  const missing = planAssetImport(sourceAssets, state([]), { modules: ['views'] }, ['88'])
  assert.equal(missing.bindings.length, 1)
  assert.ok(missing.conflicts.length)
  const bindings = [{ sourceDeviceId: '99', sourceKey: 'pressure', deviceId: '88', key: 'sensor.p' }]
  const plan = planAssetImport(sourceAssets, state([]), { modules: ['views'], bindings }, ['88'])
  assert.deepEqual(plan.conflicts, [])
  assert.equal(plan.assets.find((item) => item.kind === 'VARIABLE').content.deviceId, '88')
  const direct = plan.assets.find((item) => item.kind === 'SCREEN').content.scadaDrawing.nodes[1].binding
  assert.deepEqual(direct, { deviceId: '88', key: 'sensor.p', precision: 2 })
  assert.ok(planAssetImport(sourceAssets, state([]), { modules: ['views'], bindings }, []).conflicts.length)
  assert.deepEqual(sourceAssets, before)
})

test('变量复用保留目标身份，函数局部参数不带入同名项目变量，缺失依赖和画面冲突显式报告', () => {
  const input = source()
  const target = state([variable('30', 'scaled')], { start: 'kept', custom: true })
  const plan = planAssetImport(input, target, { modules: ['views'], reuseIds: ['3'] }, [])
  assert.deepEqual(plan.assets.map((item) => item.kind), ['SCREEN'])
  assert.equal(plan.items.find((item) => item.id === '3').targetId, '30')
  const locals = state([variable('1', 'x'), asset('2', 'FUNCTION', 'Local', { params: ['x'], body: 'Local = x', returns: 'number' })])
  const functionPlan = planAssetImport(locals, state([], { custom: 7 }), { modules: ['functions'] }, [])
  assert.deepEqual(functionPlan.accepted, { views: 0, variables: 0, functions: 1, scripts: 0, flows: 0, dashboards: 0, symbols: 0, controls: 0 })
  assert.deepEqual(functionPlan.layout, { custom: 7 })
  input.assets = input.assets.filter((item) => item.id !== '3')
  assert.ok(planAssetImport(input, state([]), { modules: ['views'] }, []).conflicts.some((item) => /不存在/.test(item.reason)))
  const collision = state([asset('40', 'SCREEN', 'different', { id: 'different' })])
  collision.assets[0].name = 'screen'
  assert.ok(planAssetImport(source(), collision, { modules: ['views'] }, []).conflicts.some((item) => item.key === 'screen'))
})

test('循环依赖只收集一次，分析不运行循环函数，非法请求和容量限制不会静默放行', () => {
  const recursive = state([asset('1', 'FUNCTION', 'Loop', { params: [], body: 'Loop = Loop()', returns: 'number' })])
  const plan = planAssetImport(recursive, state([]), { modules: ['functions'] }, [])
  assert.equal(plan.assets.length, 1)
  assert.throws(() => planAssetImport(recursive, state([]), { modules: ['devices'] }, []))
  const full = state(Array.from({ length: 1000 }, (_, index) => variable('target-' + index, 'v' + index)))
  assert.ok(planAssetImport(recursive, full, { modules: ['functions'] }, []).conflicts.some((item) => /1000/.test(item.reason)))
})

test('流程引入携带脚本及位号函数依赖，设备读写节点必须显式映射', () => {
  const original = state([
    variable('1', 'temperature'),
    asset('2', 'FUNCTION', 'Scale', { params: ['x'], body: 'Scale = x * temperature', returns: 'number' }),
    asset('3', 'SCRIPT', 'calculate', { source: '__result = Scale(2)' }),
    asset('4', 'FLOW', 'run_calculate', { version: 1, nodes: [
      { nodeId: 'script', type: 'SCRIPT', config: { scriptCode: 'calculate', output: 'answer' } },
      { nodeId: 'read', type: 'DEVICE_READ', config: { deviceId: '99', propertyKey: 'power' } },
      { nodeId: 'write', type: 'DEVICE_WRITE', config: { deviceId: '99', propertyKey: 'power' } }
    ], connections: [] })
  ])
  const before = structuredClone(original)
  const missing = planAssetImport(original, state([]), { modules: ['flows'] }, ['88'])
  assert.equal(missing.bindings.length, 1)
  assert.ok(missing.conflicts.some((item) => item.key === 'run_calculate'))
  const bindings = [{ sourceDeviceId: '99', sourceKey: 'power', deviceId: '88', key: 'sensor.power' }]
  const plan = planAssetImport(original, state([]), { modules: ['flows'], bindings }, ['88'])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((item) => item.code)), new Set(['temperature', 'Scale', 'calculate', 'run_calculate']))
  assert.deepEqual(plan.accepted, { views: 0, variables: 1, functions: 1, scripts: 1, flows: 1, dashboards: 0, symbols: 0, controls: 0 })
  const nodes = plan.assets.find((item) => item.kind === 'FLOW').content.nodes
  assert.deepEqual(nodes.slice(1).map((node) => node.config), [
    { deviceId: '88', propertyKey: 'sensor.power' }, { deviceId: '88', propertyKey: 'sensor.power' }
  ])
  assert.deepEqual(original, before)
  assert.ok(planAssetImport(original, state([]), { modules: ['flows'], bindings }, []).conflicts.length)
})

test('引入项目图库图元时，画面依赖一并引入且不允许静默复用不同定义', () => {
  const symbol = asset('1', 'SYMBOL', 'custom_pump', {
    category: '项目图库', width: 128, height: 128,
    parts: [{ id: 'icon', image: 'data:image/png;base64,iVBORw0KGgo=', x: 0, y: 0, width: 128, height: 128 }],
    ports: [], signals: []
  })
  const screen = asset('2', 'SCREEN', 'process', {
    id: 'process', name: '工艺画面', scadaDrawing: { nodes: [{ id: 'pump', symbol: symbol.code }] }
  })
  const plan = planAssetImport(state([symbol, screen]), state([]), { modules: ['views'] }, [])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((item) => item.kind)), new Set(['SCREEN', 'SYMBOL']))
  assert.equal(plan.accepted.symbols, 1)

  const incompatible = asset('3', 'SYMBOL', symbol.code, { ...symbol.content, category: '其他' })
  const blocked = planAssetImport(state([symbol]), state([incompatible]), { modules: ['symbols'] }, [])
  assert.ok(blocked.conflicts.some((item) => item.key === symbol.code))
})

test('大屏引入带入画面与变量依赖，保留画面代码并要求直接设备绑定映射', () => {
  const original = state([
    variable('1', 'temperature'),
    asset('2', 'SCREEN', 'process', { id: 'process', name: '工艺画面', scadaDrawing: { nodes: [{ binding: { variableId: '1' } }] } }),
    asset('3', 'DASHBOARD', 'overview', { version: 1, title: '总览', canvas: { width: 1920, height: 1080 }, widgets: [
      { id: 'symbol', type: 'SYMBOL', rect: [0, 0, 200, 200], symbol: 'pump', binding: { variableId: '1' } },
      { id: 'chart', type: 'CHART', rect: [220, 0, 300, 200], chart: 'LINE', sources: [{ variableId: '1' }] },
      { id: 'screen', type: 'SCREEN_REF', rect: [0, 220, 300, 200], viewId: 'process' },
      { id: 'device', type: 'METRIC', rect: [320, 220, 200, 120], binding: { deviceId: '99', key: 'power' } }
    ] })
  ])
  const before = structuredClone(original)
  const missing = planAssetImport(original, state([]), { modules: ['dashboards'] }, ['88'])
  assert.equal(missing.bindings.length, 1)
  assert.ok(missing.conflicts.some((item) => item.key === 'overview'))
  const bindings = [{ sourceDeviceId: '99', sourceKey: 'power', deviceId: '88', key: 'sensor.power' }]
  const plan = planAssetImport(original, state([]), { modules: ['dashboards'], bindings }, ['88'])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((item) => item.code)), new Set(['temperature', 'process', 'overview']))
  assert.deepEqual(plan.accepted, { views: 1, variables: 1, functions: 0, scripts: 0, flows: 0, dashboards: 1, symbols: 0, controls: 0 })
  const widgets = plan.assets.find((item) => item.kind === 'DASHBOARD').content.widgets
  assert.equal(widgets[2].viewId, 'process')
  assert.deepEqual(widgets[3].binding, { deviceId: '88', key: 'sensor.power' })
  assert.deepEqual(original, before)
  assert.ok(planAssetImport(original, state([]), { modules: ['dashboards'], bindings }, []).conflicts.length)
  const full = state(Array.from({ length: 200 }, (_, index) => asset(String(index + 100), 'DASHBOARD', `dash_${index}`, {})))
  assert.ok(planAssetImport(original, full, { modules: ['dashboards'], bindings }, ['88']).conflicts.some((item) => /200/.test(item.reason)))
  const missingScreen = state(original.assets.filter((item) => item.kind !== 'SCREEN'))
  assert.ok(planAssetImport(missingScreen, state([]), { modules: ['dashboards'], bindings }, ['88']).conflicts.some((item) => /画面不存在/.test(item.reason)))
})
