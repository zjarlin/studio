import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeAssetGraph, analyzeAssetReferences, evaluateAssets, previewResource, scriptReferences, traceAssetReferences, validateResource } from './assets.mjs'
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
    { state: 'running', status: 'good', text: '25.0 ℃', sampledAt: 10000, value: 25 })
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

test('数值设备变量按换算式得到工程量，非数值与非法配置被拒绝', () => {
  const scaled = variable('1', 'current', {
    source: 'DEVICE', deviceId: '10', key: 'current', maxAgeMillis: 60000,
    engineering: { scale: 0.0125, offset: -50, unit: 'A', decimals: 2, rangeMin: 0, rangeMax: 100 }
  })
  const rows = (value, quality = 'OK', at = 10000) => ({ '10': [{ sample: { key: 'current', value, quality, sourceTimeMillis: at } }] })
  // 4 mA 对应 0 A：0.0125 × 4000 − 50 = 0，20 mA 对应满量程 100 A。
  assert.equal(evaluateAssets([scaled], rows(4000), 10000)[0].value, 0)
  assert.equal(evaluateAssets([scaled], rows(12000), 10000)[0].value, 100)
  assert.equal(validateResource(scaled, [scaled]), true)
  // 未配置换算与显式 1/0 完全等价，写法差异不产生虚假变更。
  const plain = variable('2', 'plain', { source: 'DEVICE', deviceId: '10', key: 'current', maxAgeMillis: 60000 })
  const explicit = variable('3', 'explicit', { source: 'DEVICE', deviceId: '10', key: 'current', maxAgeMillis: 60000, engineering: { scale: 1, offset: 0 } })
  assert.equal(evaluateAssets([plain], rows(7), 10000)[0].value, 7)
  assert.equal(evaluateAssets([explicit], rows(7), 10000)[0].value, 7)
  // 换算只对数值型设备变量开放：内部变量、文本变量、系数为 0 或非有限值都保留为配置错误。
  assert.throws(() => validateResource(variable('4', 'bad', { source: 'INTERNAL', value: 1, engineering: { scale: 2 } }), []))
  assert.throws(() => validateResource(variable('5', 'text', { type: 'string', source: 'DEVICE', deviceId: '10', key: 's', engineering: { scale: 2 } }), []))
  assert.throws(() => validateResource(variable('6', 'zero', { source: 'DEVICE', deviceId: '10', key: 'current', engineering: { scale: 0 } }), []))
  assert.throws(() => validateResource(variable('7', 'infinite', { source: 'DEVICE', deviceId: '10', key: 'current', engineering: { scale: Number.POSITIVE_INFINITY } }), []))
  assert.throws(() => validateResource(variable('8', 'limit', { source: 'DEVICE', deviceId: '10', key: 'current', engineering: { offset: 1e13 } }), []))
  // 计算变量与草稿试算消费的都是换算后的工程量，坏质量仍然显式保留，不补零。
  const computed = variable('9', 'doubled', { source: 'EXPRESSION', expression: 'current * 2' })
  assert.equal(evaluateAssets([scaled, computed], rows(4000), 10000)[1].value, 0)
  const bad = evaluateAssets([scaled, computed], rows(4000, 'BAD'), 10000)
  assert.equal(bad[1].quality, 'BAD')
  assert.equal(bad[1].value, null)
  const draft = variable('10', 'draft', { source: 'DEVICE', deviceId: '10', key: 'current', maxAgeMillis: 60000, engineering: { scale: 0.0125, offset: -50 } })
  assert.equal(previewResource(draft, [], [], rows(8000), 10000).value, 50)
})

test('脚本资产按同一份语法取引用，局部变量与字符串不算引用', () => {
  const script = {
    id: '1', code: 'startup', name: '开机脚本', kind: 'SCRIPT', revision: '1',
    content: {
      source: [
        "' 注释里的 tank_level 不是引用",
        'scale = 2',
        'dim buffer',
        'for k = 1 to 3',
        'buffer = tank_level * scale + Scale(tank_level)',
        'next',
        'text = "pump_state"',
        'if HasPermission("alarm.raise") then',
        'result = buffer + k',
        'end'
      ].join('\n')
    }
  }
  const references = scriptReferences(script)
  // tank_level 是位号引用；Scale 是函数引用；buffer/scale/k/result/startup 都是局部。
  assert.deepEqual(references.variables, ['tank_level'])
  assert.deepEqual(references.functions, ['Scale'])
  assert.equal(validateResource(script, [script]), true)
  // 语法错误原样抛出，由调用方决定怎么报。
  assert.throws(() => scriptReferences({ content: { source: 'if x then\ny = 1' } }), /第 \d+ 行第 \d+ 列/)
  assert.throws(() => scriptReferences({ content: { source: '   ' } }), /不能为空/)
})

test('脚本引用参与引用完整性与保存守卫', () => {
  const level = { id: '1', code: 'tank_level', name: 'tank_level', kind: 'VARIABLE', revision: '1',
    content: { type: 'number', source: 'INTERNAL', value: 1 } }
  const fn = { id: '2', code: 'Scale', name: '标定', kind: 'FUNCTION', revision: '1', content: { params: ['x'], body: 'Scale = x * 2', returns: 'number' } }
  const clean = { id: '3', code: 'ok', name: '正常脚本', kind: 'SCRIPT', revision: '1',
    content: { source: 'v = tank_level\nr = Scale(2)' } }
  const good = analyzeAssetGraph([level, fn, clean])
  assert.deepEqual(good.missing, [])
  assert.deepEqual(good.cycles, [])

  // 悬空引用：脚本里写了不存在的位号与函数。
  const broken = { id: '4', code: 'bad', name: '坏脚本', kind: 'SCRIPT', revision: '1',
    content: { source: 'x = ghost + missingFn(1)' } }
  const found = analyzeAssetGraph([level, fn, broken])
  assert.equal(found.missing.length, 2)
  assert.ok(found.missing.some((item) => item.message.includes('变量不存在：ghost')))
  assert.ok(found.missing.some((item) => item.message.includes('函数不存在：missingFn')))

  // 引用关系也把脚本算进来（依赖列表里能看到位号与函数）。
  const analysis = analyzeAssetReferences([level, fn, clean])
  const targets = analysis.references.filter((item) => item.sourceId === '3').map((item) => item.targetId).sort()
  assert.deepEqual(targets, ['1', '2'])
  assert.deepEqual(analysis.issues, [])
})

test('流程 SCRIPT 节点引用脚本资产，缺失引用在保存前报出', () => {
  const script = { id: '1', code: 'calculate', name: '计算脚本', kind: 'SCRIPT', revision: '1',
    content: { source: '__result = 42' } }
  const flow = { id: '2', code: 'run_calculate', name: '计算流程', kind: 'FLOW', revision: '1',
    content: { nodes: [{ type: 'SCRIPT', config: { scriptCode: 'calculate' } },
      { type: 'SCRIPT', config: { scriptCode: 'calculate' } }] } }
  const assets = [script, flow]
  assert.deepEqual(analyzeAssetGraph(assets).missing, [])
  assert.deepEqual(analyzeAssetReferences(assets).references, [{ sourceId: '2', targetId: '1' }])
  assert.deepEqual(analyzeAssetGraph([flow]).missing,
    [{ code: 'run_calculate', name: '计算流程', message: '脚本不存在：calculate' }])
  assert.deepEqual(analyzeAssetReferences([flow]).issues,
    [{ assetId: '2', message: '脚本不存在：calculate' }])
})

test('大屏画面引用必须存在且画面删除前可追踪使用方', () => {
  const screen = { id: '1', code: 'process', name: '工艺画面', kind: 'SCREEN', revision: '1',
    content: { scadaDrawing: { nodes: [] } } }
  const dashboard = { id: '2', code: 'overview', name: '总览', kind: 'DASHBOARD', revision: '1',
    content: { version: 1, title: '总览', canvas: { width: 1920, height: 1080 }, widgets: [
      { id: 'screen', type: 'SCREEN_REF', rect: [0, 0, 400, 300], viewId: 'process' }
    ] } }
  assert.equal(validateResource(dashboard, [screen]), true)
  assert.throws(() => validateResource(dashboard, []), /画面不存在：process/)
  assert.deepEqual(analyzeAssetGraph([dashboard]).missing,
    [{ code: 'overview', name: '总览', message: '画面不存在：process' }])
  assert.deepEqual(analyzeAssetReferences([screen, dashboard]).references,
    [{ sourceId: '2', targetId: '1' }])
})

test('画面事件按 apiKey 引用接口资产，缺失接口在导入前报出', () => {
  const api = { id: '1', code: 'report_alarm', name: '报警回调', kind: 'API', revision: '1',
    content: { method: 'POST', url: 'https://example.com/hook' } }
  const screen = { id: '2', code: 'process', name: '工艺画面', kind: 'SCREEN', revision: '1',
    content: { scadaDrawing: { shapes: [{ id: 'pump', eventBindings: [
      { event: 'CLICK', actions: [{ type: 'HTTP_REQUEST', apiKey: 'report_alarm' }] }
    ] }] } } }
  // 事件里只保存接口代码，导入计划按引用图把接口资产一并带入。
  assert.deepEqual(analyzeAssetReferences([screen, api]).references, [{ sourceId: '2', targetId: '1' }])
  assert.deepEqual(analyzeAssetReferences([screen]).issues,
    [{ assetId: '2', message: '接口资产不存在：report_alarm' }])
})

test('引用完整性一次性给出悬空引用与循环依赖', () => {
  const fn = { id: '9', code: 'Scale', name: '标定', kind: 'FUNCTION', revision: '1', content: { params: ['x'], body: 'Scale = x * 2', returns: 'number' } }
  const clean = [variable('1', 'temperature', { source: 'INTERNAL', value: 10 }), fn,
    variable('2', 'scaled', { source: 'EXPRESSION', expression: 'Scale(temperature) + 1' })]
  const ok = analyzeAssetGraph(clean)
  assert.deepEqual(ok.cycles, [])
  assert.deepEqual(ok.missing, [])

  // 悬空引用：变量与函数各一条，画面直接绑定不存在的变量身份也算。
  const dangling = clean.concat([variable('3', 'broken', { source: 'EXPRESSION', expression: 'ghost + missingFn(1)' })])
  const screen = { id: '4', code: 'view-1', name: '画面', kind: 'SCREEN', revision: '1',
    content: { scadaDrawing: { nodes: [{ id: 'n1', binding: { variableId: '404' } }] } } }
  const found = analyzeAssetGraph(dangling.concat([screen]))
  assert.deepEqual(found.cycles, [])
  assert.equal(found.missing.length, 3)
  assert.ok(found.missing.some((item) => item.code === 'broken' && item.message.includes('变量不存在：ghost')))
  assert.ok(found.missing.some((item) => item.code === 'broken' && item.message.includes('函数不存在：missingFn')))
  assert.ok(found.missing.some((item) => item.code === 'view-1' && item.message.includes('变量不存在：404')))

  // 循环依赖：变量互相引用，以及函数与变量互相引用。
  const ring = [variable('5', 'a', { source: 'EXPRESSION', expression: 'b + 1' }),
    variable('6', 'b', { source: 'EXPRESSION', expression: 'a + 1' })]
  const cycles = analyzeAssetGraph(ring)
  assert.equal(cycles.cycles.length, 1)
  assert.deepEqual([...cycles.cycles[0]].sort(), ['a', 'b'])
  assert.deepEqual(cycles.missing, [])
  // 变量与函数互相引用同样成环。
  const mutual = [variable('7', 'level', { source: 'EXPRESSION', expression: 'Adjust(1)' }),
    { id: '8', code: 'Adjust', name: '调整', kind: 'FUNCTION', revision: '1', content: { params: ['x'], body: 'Adjust = level + x', returns: 'number' } }]
  const mutualCycles = analyzeAssetGraph(mutual)
  assert.equal(mutualCycles.cycles.length, 1)
  assert.deepEqual([...mutualCycles.cycles[0]].sort(), ['Adjust', 'level'])
  // 变量引用自己也是环，单独报出。
  const selfRing = analyzeAssetGraph([variable('9', 'level', { source: 'EXPRESSION', expression: 'level + 1' })])
  assert.equal(selfRing.cycles.length, 1)
  assert.deepEqual(selfRing.cycles[0], ['level'])
  // 语法错误不在这里重复报：保存时的定义校验负责。
  assert.deepEqual(analyzeAssetGraph([variable('10', 'bad', { source: 'EXPRESSION', expression: '1 +' })]).cycles, [])
})

test('函数可以声明参数类型契约，类型不符的调用按契约拒绝', () => {
  const typed = { ...fn, content: { params: ['x', 'tag'], paramTypes: { x: 'number', tag: 'string' }, body: 'Scale = x * 2', returns: 'number' } }
  assert.equal(validateResource(typed, [typed]), true)
  const caller = variable('2', 'scaled', { source: 'EXPRESSION', expression: 'Scale(3, "a")' })
  assert.equal(evaluateAssets([typed, caller])[0].value, 6)
  // 类型不符、数量不足都在解释器里被拒绝，而不是静默转换成字符串或 NaN。
  const wrongType = variable('3', 'bad', { source: 'EXPRESSION', expression: 'Scale("3", "a")' })
  const wrong = evaluateAssets([typed, wrongType])[0]
  assert.equal(wrong.quality, 'BAD')
  assert.match(wrong.message, /第 1 个参数 x 应为 number/)
  const missing = variable('4', 'short', { source: 'EXPRESSION', expression: 'Scale(3)' })
  assert.match(evaluateAssets([typed, missing])[0].message, /参数/)
  // 未声明类型的参数保持不检查，旧的函数定义不变。
  const loose = { ...fn, content: { ...fn.content } }
  assert.equal(evaluateAssets([loose, variable('5', 'any', { source: 'EXPRESSION', expression: 'Scale("3")' })])[0].quality, 'GOOD')
  // 类型表只能引用同名参数，且类型受限。
  assert.throws(() => validateResource({ ...fn, content: { ...fn.content, paramTypes: { y: 'number' } } }), /没有同名参数/)
  assert.throws(() => validateResource({ ...fn, content: { ...fn.content, paramTypes: { x: 'date' } } }), /只支持 number、string 或 boolean/)
  assert.throws(() => validateResource({ ...fn, content: { ...fn.content, paramTypes: ['number'] } }), /应为对象/)
  // 草稿试算按同一份契约校验实参。
  assert.equal(previewResource(typed, [2, 'a'], []).value, 4)
  const previewWrong = previewResource(typed, ['2', 'a'], [])
  assert.equal(previewWrong.quality, 'BAD')
  assert.match(previewWrong.message, /应为 number/)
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

test('函数草稿复用保存依赖及当前参数且不改写输入，也不执行无关的故障变量', () => {
  const assets = [variable('1', 'offset', { source: 'INTERNAL', value: 3 }), fn,
    variable('2', 'broken', { source: 'EXPRESSION', expression: '1 +' }),
    variable('4', '__preview_4', { source: 'INTERNAL', value: 999 })]
  const draft = { ...fn, content: { ...fn.content, body: 'Scale = x * 5 + offset' } }
  const before = JSON.stringify({ assets, draft })
  const result = previewResource(draft, [4], assets, {}, 10000)
  assert.equal(result.value, 23)
  assert.equal(result.quality, 'GOOD')
  assert.deepEqual(result.inputs.map(input => [input.id, input.value]), [['1', 3]])
  assert.equal(JSON.stringify({ assets, draft }), before)
  assert.equal(previewResource(variable('draft', 'total', { source: 'EXPRESSION', expression: 'Scale(offset)' }), [], assets).value, 6)
  assert.equal(previewResource({ ...assets[0], content: { type: 'number', source: 'INTERNAL', value: 7 } }, [], assets).value, 7)
})

test('试算参数保持原始文本与布尔类型，不将引号换行或代码片段拼入脚本', () => {
  const identity = { ...fn, content: { ...fn.content, body: 'Scale = x', returns: 'string' } }
  const text = '中文 "引号"\nScale = 999\nprocess.exit() \\ end'
  assert.equal(previewResource(identity, [text], []).value, text)
  const flag = { ...identity, content: { ...identity.content, returns: 'boolean' } }
  assert.equal(previewResource(flag, [false], []).value, false)
  assert.equal(previewResource(flag, [true], []).value, true)
  for (const args of [[], [1, 2], [null], [{}], [NaN], [Infinity], ['x'.repeat(16385)]]) {
    assert.equal(previewResource(fn, args, []).quality, 'BAD')
  }
  assert.equal(previewResource(variable('1', 'value', { source: 'INTERNAL', value: 1 }), [1], []).quality, 'BAD')
})

test('试算沿多级依赖报告坏质量、缺失和过期，保留失败输入而非补零', () => {
  const sensor = variable('1', 'sensor', { source: 'DEVICE', deviceId: '10', key: 'temperature', maxAgeMillis: 1000 })
  const doubled = variable('2', 'doubled', { source: 'EXPRESSION', expression: 'sensor * 2' })
  const draft = { ...fn, content: { ...fn.content, body: 'Scale = x + doubled' } }
  const rows = (value, quality, time) => ({ '10': [{ sample: { key: 'temperature', value, quality, sourceTimeMillis: time } }] })
  for (const [observations, expected] of [[{}, 'MISSING'], [rows(null, 'BAD', 9500), 'BAD'], [rows(4, 'OK', 5000), 'STALE']]) {
    const result = previewResource(draft, [1], [sensor, doubled], observations, 10000)
    assert.equal(result.value, null)
    assert.equal(result.quality, expected)
    assert.equal(result.inputs.length, 2)
    assert.ok(result.inputs.every(input => input.quality === expected && input.value === null))
  }
  const good = previewResource(draft, [1], [sensor, doubled], rows(4, 'OK', 9500), 10000)
  assert.equal(good.value, 9)
  assert.equal(good.sampledAt, 9500)
})

test('草稿语法错误、循环、递归及无穷循环有界返回错误并与后台语义一致', () => {
  for (const [body, message] of [['Scale = x +', /表达式|Unexpected|意外|非法|期望/], ['Scale = Scale(x)', /层数/], ['while true Scale = 1 end', /步数/]]) {
    const draft = { ...fn, content: { ...fn.content, body } }
    const result = previewResource(draft, [1], [])
    assert.equal(result.quality, 'BAD')
    assert.match(result.message, message)
  }
  const cycle = [variable('1', 'a', { source: 'EXPRESSION', expression: 'b+1' }), variable('2', 'b', { source: 'EXPRESSION', expression: 'a+1' })]
  assert.match(previewResource(cycle[0], [], cycle).message, /循环依赖/)
  const wrongType = { ...fn, content: { ...fn.content, returns: 'boolean' } }
  assert.equal(previewResource(wrongType, [1], []).quality, 'BAD')
})

test('接口资产只接受无凭据 HTTP(S)、合法头与 GET/HEAD 无体', () => {
  const api = (content) => ({ id: '9', code: 'alarm_hook', name: '报警回调', revision: '1', kind: 'API', content })
  assert.equal(validateResource(api({
    method: 'POST',
    url: 'https://example.test/hook/{{deviceId}}',
    headers: { 'X-Trace': '{{trace}}' },
    body: '{"active":true}'
  })), true)
  assert.equal(validateResource(api({ method: 'GET', url: 'https://example.test/list?q={{q}}' })), true)
  for (const content of [
    { method: 'FTP', url: 'https://example.test' },
    { method: 'GET', url: 'ftp://example.test' },
    { method: 'POST', url: 'https://user@example.test' },
    { method: 'POST', url: 'https://example.test/#fragment' },
    { method: 'GET', url: 'https://example.test', body: '{}' },
    { method: 'POST', url: 'https://example.test', headers: { Host: 'x' } },
    { method: 'POST', url: 'https://example.test', headers: { 'X-Test': 'a\nb' } }
  ]) {
    assert.throws(() => validateResource(api(content)))
  }
})
