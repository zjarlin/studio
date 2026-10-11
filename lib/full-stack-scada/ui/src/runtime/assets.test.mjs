import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeAssetReferences, evaluateAssets, traceAssetReferences, validateResource } from './assets.mjs'
import { run } from './script.mjs'
import { drawingReadings } from '../graphics/runtime.mjs'
import { validateBinding } from '../graphics/scene.mjs'

const variable = (id, code, content) => ({ id, code, name: code, revision: '1', kind: 'VARIABLE', content: { type: 'number', ...content } })
const fn = { id: '3', code: 'Scale', name: '标定', revision: '1', kind: 'FUNCTION', content: { params: ['x'], body: 'Scale = x * 2', returns: 'number' } }

test('持久化的函数和变量被画面控件实际消费，身份不依赖名称', () => {
  const assets = [variable('1', 'temperature', { source: 'INTERNAL', value: 12 }), fn,
    variable('2', 'scaled', { source: 'EXPRESSION', expression: 'Scale(temperature) + 1' })]
  assert.equal(validateResource(assets[2], assets), true)
  const readings = evaluateAssets(JSON.parse(JSON.stringify(assets)), {}, 10000)
  assert.equal(readings[1].value, 25)
  const binding = validateBinding({ variableId: '2', decimals: 1, unit: '℃', runningValue: '25', alarmValue: '', maxAgeMillis: 30000 })
  assert.equal(binding.deviceId, undefined)
  assert.deepEqual(drawingReadings({ nodes: [{ id: 'gauge', binding }] }, {}, 10001, readings).gauge,
    { state: 'running', status: 'good', text: '25.0 ℃', sampledAt: 10000 })
})

test('设备质量与过期状态传播至计算变量，不转换成零', () => {
  const assets = [variable('1', 'sensor', { source: 'DEVICE', deviceId: '10', key: 'temperature', maxAgeMillis: 1000 }),
    variable('2', 'computed', { source: 'EXPRESSION', expression: 'sensor * 2' })]
  const observation = (quality, at = 10000) => ({ '10': [{ sample: { key: 'temperature', value: 4, quality, sourceTimeMillis: at } }] })
  assert.equal(evaluateAssets(assets, observation('OK'), 10000)[1].value, 8)
  for (const [rows, quality] of [[observation('BAD'), 'BAD'], [observation('OK', 5000), 'STALE'], [{}, 'MISSING']]) {
    const values = evaluateAssets(assets, rows, 10000)
    assert.equal(values[1].quality, quality)
    assert.equal(values[1].value, null)
  }
})

test('函数可以使用项目变量，变量循环与函数无限递归被有界拒绝', () => {
  const offset = variable('4', 'offset', { source: 'INTERNAL', value: 3 })
  const adjusted = { ...fn, content: { ...fn.content, body: 'Scale = x * 2 + offset' } }
  const calculated = variable('2', 'result', { source: 'EXPRESSION', expression: 'Scale(2)' })
  assert.equal(evaluateAssets([offset, adjusted, calculated])[1].value, 7)
  const cycle = [variable('1', 'a', { source: 'EXPRESSION', expression: 'b+1' }), variable('2', 'b', { source: 'EXPRESSION', expression: 'a+1' })]
  assert.ok(evaluateAssets(cycle).every(value => value.quality === 'BAD' && value.message.includes('循环依赖')))
  const recursive = { ...fn, content: { ...fn.content, body: 'Scale = Scale(x)' } }
  assert.match(evaluateAssets([recursive, calculated])[0].message, /层数/)
})

test('表达式不能追加语句、访问原型或引用不存在的资源', () => {
  for (const expression of ['1 x = 2', 'missing+1', 'process.exit()', 'x.constructor']) {
    assert.throws(() => validateResource(variable('1', 'result', { source: 'EXPRESSION', expression })))
  }
  assert.throws(() => run('x = obj.constructor', { objects: { obj: {} } }), /保留成员/)
  assert.throws(() => run('obj.__proto__ = 1', { objects: { obj: {} } }), /保留成员/)
  assert.equal(run('x = Round(1.6)').variables.x, 2)
  assert.equal(run('x = "a\\\"b"').variables.x, 'a"b')
})

test('数值非有限、返回类型错误与执行超限保留错误状态', () => {
  assert.equal(evaluateAssets([variable('1', 'x', { source: 'EXPRESSION', expression: '1 / 0' })])[0].quality, 'BAD')
  assert.equal(evaluateAssets([variable('1', 'x', { source: 'INTERNAL', value: '1' })])[0].quality, 'BAD')
  const loop = { ...fn, content: { ...fn.content, body: 'while true Scale = 1 end' } }
  assert.match(evaluateAssets([loop, variable('1', 'x', { source: 'EXPRESSION', expression: 'Scale(1)' })])[0].message, /步数/)
})

test('画面、计算变量和函数形成同一稳定身份的引用链，重复绑定只算一个引用', () => {
  const assets = [variable('1', 'temperature', { source: 'INTERNAL', value: 12 }), fn,
    variable('2', 'scaled', { source: 'EXPRESSION', expression: 'Scale(temperature) + temperature' }),
    { id: '4', code: 'overview', name: '总览', kind: 'SCREEN', content: { scadaDrawing: { nodes: [
      { binding: { variableId: '2' } }, { binding: { variableId: '2' } }, { binding: { deviceId: '1', key: 'temperature' } }
    ] } } }]
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(analysis.issues, [])
  assert.deepEqual(traceAssetReferences(analysis, '1'), { dependencies: [], dependents: ['2'], indirectDependents: ['4'] })
  assert.deepEqual(traceAssetReferences(analysis, '2'), { dependencies: ['1', '3'], dependents: ['4'], indirectDependents: [] })
  assert.deepEqual(traceAssetReferences(analysis, '4').dependencies, ['2'])
  const renamed = assets.map(asset => ({ ...asset, name: '新名称' }))
  assert.deepEqual(analyzeAssetReferences(renamed), analysis)
})

test('引用分析排除参数、局部赋值、循环变量、字符串、注释和内置函数', () => {
  const assets = ['x', 'gain', 'index', 'unused', 'offset'].map((code, id) => variable(String(id), code, { source: 'INTERNAL', value: 1 }))
  const scoped = { ...fn, id: 'function', content: { ...fn.content,
    body: 'dim gain\ngain = 2\nfor index = 1 to 2\ngain = gain + index\nnext\n\' unused + x\nScale = Round(x * gain + offset) + Len("unused")'
  } }
  const analysis = analyzeAssetReferences([...assets, scoped])
  assert.deepEqual(analysis.issues, [])
  assert.deepEqual(traceAssetReferences(analysis, 'function').dependencies, ['4'])
})

test('函数嵌套与多条反向路径合并，循环依赖有界终止且不执行函数体', () => {
  const assets = [
    variable('1', 'source', { source: 'EXPRESSION', expression: 'derived + 1' }),
    variable('2', 'derived', { source: 'EXPRESSION', expression: 'Scale(source)' }),
    { ...fn, content: { ...fn.content, body: 'while true Scale = source end' } },
    variable('4', 'consumer', { source: 'EXPRESSION', expression: 'source + derived' })
  ]
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(analysis.issues, [])
  const impact = traceAssetReferences(analysis, '1')
  assert.deepEqual(impact.dependencies, ['2'])
  assert.deepEqual(impact.dependents, ['2', '3', '4'])
  assert.deepEqual(impact.indirectDependents, [])
  const recursive = analyzeAssetReferences([{ ...fn, content: { ...fn.content, body: 'Scale = Scale(x)' } }])
  assert.deepEqual(traceAssetReferences(recursive, '3'), { dependencies: ['3'], dependents: [], indirectDependents: [] })
})

test('缺失绑定、标识类型不符及无法解析的资产报告错误，其他资产仍可追溯', () => {
  const assets = [variable('1', 'input', { source: 'INTERNAL', value: 2, expression: 'ignored' }), fn,
    variable('2', 'broken', { source: 'EXPRESSION', expression: 'input + absent + Missing(1)' }),
    variable('4', 'invalid', { source: 'EXPRESSION', expression: '1 +' }),
    { id: '5', kind: 'SCREEN', content: { scadaDrawing: { nodes: [
      { binding: { variableId: '3' } }, { binding: { variableId: '99' } }
    ] } } }]
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(traceAssetReferences(analysis, '2').dependencies, ['1'])
  assert.deepEqual(analysis.issues.filter(issue => issue.assetId === '2').map(issue => issue.message),
    ['变量不存在：absent', '函数不存在：Missing'])
  assert.equal(analysis.issues.filter(issue => issue.assetId === '4').length, 1)
  assert.deepEqual(analysis.issues.filter(issue => issue.assetId === '5').map(issue => issue.message),
    ['画面变量不存在：3', '画面变量不存在：99'])
  assert.equal(analysis.issues.some(issue => issue.assetId === '1'), false)
})

test('千项依赖链通过迭代追踪间接画面影响，不依赖递归栈', () => {
  const assets = Array.from({ length: 1000 }, (_, index) => variable(String(index), 'v' + index,
    index === 0 ? { source: 'INTERNAL', value: 1 } : { source: 'EXPRESSION', expression: 'v' + (index - 1) }))
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(analysis.issues, [])
  const impact = traceAssetReferences(analysis, '0')
  assert.deepEqual(impact.dependents, ['1'])
  assert.equal(impact.indirectDependents.length, 998)
  assert.equal(impact.indirectDependents.at(-1), '999')
})
