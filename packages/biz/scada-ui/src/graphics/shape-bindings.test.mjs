import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDrawingCommands, emptyScene, validateScene } from './scene.mjs'
import {
  drawingReadings,
  evaluateAppearance,
  evaluateShapeAnimations,
  formatShapeOutput
} from './runtime.mjs'
import {
  analyzeAssetGraph,
  analyzeAssetReferences,
  traceAssetReferences
} from '../runtime/assets.mjs'
import { planAssetImport } from '../../../../../lib/biz/scada/src/main/resources/scada-runtime/imports.mjs'

const binding = {
  variableId: '1',
  decimals: 1,
  unit: '℃',
  maxAgeMillis: 1000,
  runningValue: '1',
  alarmValue: ''
}
const scene = () =>
  applyDrawingCommands(emptyScene(), [
    {
      op: 'addShape',
      shape: {
        id: 'temperature',
        kind: 'text',
        x: 10,
        y: 20,
        text: '温度',
        binding
      }
    },
    { op: 'addShape', shape: { id: 'frame', kind: 'rectangle', x: 0, y: 0 } }
  ])
const variable = {
  id: '1',
  code: 'temperature',
  name: '温度',
  kind: 'VARIABLE',
  revision: '1',
  content: { source: 'INTERNAL', type: 'number', value: 21 }
}
const screen = () => ({
  id: '2',
  code: 'screen',
  name: '画面',
  kind: 'SCREEN',
  revision: '1',
  content: { scadaDrawing: scene() }
})

test('基本形状绑定通过指令和图纸往返，解除后不保留运行值，非法绑定保持原图', () => {
  const original = scene()
  const restored = validateScene(JSON.parse(JSON.stringify(original)))
  assert.equal(restored.shapes[0].binding.variableId, '1')
  const next = applyDrawingCommands(restored, [
    {
      op: 'updateShape',
      id: 'temperature',
      patch: {
        binding: {
          ...binding,
          variableId: undefined,
          deviceId: 'd1',
          key: 't'
        }
      }
    }
  ])
  assert.equal(next.shapes[0].binding.deviceId, 'd1')
  const unbound = applyDrawingCommands(next, [
    { op: 'updateShape', id: 'temperature', patch: { binding: undefined } }
  ])
  assert.equal(unbound.shapes[0].binding, undefined)
  assert.equal(unbound.shapes[0].text, '温度')
  assert.throws(() =>
    applyDrawingCommands(original, [
      {
        op: 'updateShape',
        id: 'temperature',
        patch: { binding: { variableId: '' } }
      }
    ])
  )
  assert.equal(original.shapes[0].binding.variableId, '1')
})

test('形状读数沿用变量质量与新鲜度，不把断线、过期、未来采样变成零', () => {
  const reading = { id: '1', value: 21.25, quality: 'GOOD', sampledAt: 10000 }
  const read = (value = reading, now = 10001) =>
    drawingReadings(scene(), {}, now, [value]).temperature
  assert.equal(read().text, '21.3 ℃')
  assert.equal(read().value, 21.25)
  assert.equal(read({ ...reading, quality: 'BAD' }).status, 'bad')
  assert.equal(read(reading, 12000).status, 'stale')
  assert.equal(read({ ...reading, sampledAt: 13000 }).status, 'stale')
  assert.equal(read({ ...reading, value: null }).status, 'missing')
  assert.equal(drawingReadings(scene(), {}, 10001, []).temperature.status, 'missing')
  assert.equal(drawingReadings(scene(), {}, 10001, [reading]).frame.status, 'unbound')
  assert.equal(scene().shapes[0].text, '温度')
})

test('形状变量进入使用方、悬空引用与跨项目依赖引入计划', () => {
  const assets = [variable, screen()]
  const analysis = analyzeAssetReferences(assets)
  assert.deepEqual(analysis.issues, [])
  assert.ok(analysis.references.some((ref) => ref.sourceId === '2' && ref.targetId === '1'))
  assert.ok(traceAssetReferences(analysis, '1').dependents.length)
  assert.ok(analyzeAssetReferences([screen()]).issues.length)
  assert.ok(analyzeAssetGraph([screen()]).missing.length)
  const plan = planAssetImport(
    { assets, layout: {} },
    { assets: [], layout: {} },
    { modules: ['views'] },
    []
  )
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(new Set(plan.assets.map((asset) => asset.id)), new Set(['2', '1']))
})

test('直接绑定设备的形状必须显式映射目标点位，来源图纸保持不变', () => {
  const source = screen()
  source.content.scadaDrawing.shapes[0].binding = { deviceId: '99', key: 't' }
  const before = structuredClone(source)
  const plan = (bindings = []) =>
    planAssetImport(
      { assets: [source], layout: {} },
      { assets: [], layout: {} },
      { modules: ['views'], bindings },
      ['88']
    )
  assert.ok(plan().conflicts.length)
  const mapped = plan([{ sourceDeviceId: '99', sourceKey: 't', deviceId: '88', key: 'sensor.t' }])
  assert.deepEqual(mapped.conflicts, [])
  assert.equal(mapped.assets[0].content.scadaDrawing.shapes[0].binding.deviceId, '88')
  assert.deepEqual(source, before)
})

test('属性变化规则按顺序驱动颜色和隐藏，异常质量不产生假动画', () => {
  const rules = [
    { operator: 'gte', value: 80, fill: '#ef4444', stroke: '#ffffff' },
    { operator: 'gte', value: 50, fill: '#f59e0b' },
    { operator: 'between', value: 10, value2: 20, hidden: true }
  ]
  assert.deepEqual(evaluateAppearance(90, rules), { fill: '#ef4444', stroke: '#ffffff' })
  assert.deepEqual(evaluateAppearance(60, rules), { fill: '#f59e0b' })
  assert.deepEqual(evaluateAppearance(15, rules), { hidden: true })
  assert.equal(evaluateAppearance('90', rules), undefined)
  const document = scene()
  document.shapes[0].appearanceRules = rules
  const good = drawingReadings(document, {}, 10001, [
    { id: '1', value: 90, quality: 'GOOD', sampledAt: 10000 }
  ])
  assert.deepEqual(good.temperature.appearance, { fill: '#ef4444', stroke: '#ffffff' })
  const bad = drawingReadings(document, {}, 10001, [
    { id: '1', value: 90, quality: 'BAD', sampledAt: 10000 }
  ])
  assert.equal(bad.temperature.appearance, undefined)
  const stale = drawingReadings(document, {}, 12001, [
    { id: '1', value: 90, quality: 'GOOD', sampledAt: 10000 }
  ])
  assert.equal(stale.temperature.appearance, undefined)
})

test('属性变化规则必须绑定点位并拒绝超限、非法颜色和非法区间', () => {
  const valid = scene()
  valid.shapes[0].appearanceRules = [{ operator: 'gte', value: 80, fill: '#ef4444' }]
  assert.equal(validateScene(valid).shapes[0].appearanceRules[0].fill, '#ef4444')
  const invalid = (rule, bind = true) => {
    const document = scene()
    if (!bind) delete document.shapes[0].binding
    document.shapes[0].appearanceRules = Array.isArray(rule) ? rule : [rule]
    assert.throws(() => validateScene(document))
  }
  invalid({ operator: 'gte', value: 80, fill: '#ef4444' }, false)
  invalid({ operator: 'gte', value: 80, fill: 'red' })
  invalid({ operator: 'between', value: 20, value2: 10, hidden: true })
  invalid(Array.from({ length: 17 }, () => ({ operator: 'gte', value: 1, hidden: true })))
})

test('文本输出覆盖数值格式、科学计数、离散标签、字符串和对齐', () => {
  assert.deepEqual(
    formatShapeOutput(12.5, { mode: 'numeric', decimals: 1, integerDigits: 3, alignment: 'right' }),
    {
      text: '012.5',
      alignment: 'right',
      appendUnit: true,
      mismatch: false
    }
  )
  assert.equal(
    formatShapeOutput(1250, { mode: 'numeric', decimals: 2, numberFormat: 'scientific' }).text,
    '1.25e+3'
  )
  assert.equal(formatShapeOutput(255, { mode: 'numeric', numberFormat: 'hex' }).text, 'FF')
  assert.equal(
    formatShapeOutput(true, { mode: 'discrete', trueText: '运行', falseText: '停止' }).text,
    '运行'
  )
  assert.equal(
    formatShapeOutput(0, { mode: 'discrete', trueText: '运行', falseText: '停止' }).text,
    '停止'
  )
  assert.equal(formatShapeOutput('泵已启动', { mode: 'string' }).text, '泵已启动')
  assert.equal(formatShapeOutput({ state: 'running' }).text, '{"state":"running"}')
  const document = scene()
  document.shapes[0].output = { mode: 'numeric', decimals: 1, integerDigits: 3, alignment: 'right' }
  const reading = drawingReadings(document, {}, 10001, [
    { id: '1', value: 7.5, quality: 'GOOD', sampledAt: 10000 }
  ]).temperature
  assert.equal(reading.text, '007.5 ℃')
  assert.equal(reading.textAlignment, 'right')
  assert.deepEqual(validateScene(document).shapes[0].output, {
    mode: 'numeric',
    alignment: 'right',
    decimals: 1,
    integerDigits: 3,
    numberFormat: 'decimal',
    trueText: '1',
    falseText: '0',
    overflow: 'show',
    wrap: 'normal',
    autoFit: false,
    minFontSize: 8
  })
})

test('文本输出类型不匹配时退回标量并标记，不伪造离散状态', () => {
  const text = { mode: 'discrete', trueText: '运行', falseText: '停止' }
  assert.equal(formatShapeOutput(1, text).text, '运行')
  assert.equal(formatShapeOutput(1, text).mismatch, false)
  // 位号实际是字符串时离散输出无法判定真假：原样显示并标记类型不匹配，同时不再拼单位。
  const mismatched = formatShapeOutput('running', text)
  assert.equal(mismatched.text, 'running')
  assert.equal(mismatched.mismatch, true)
  assert.equal(mismatched.appendUnit, false)
  const numeric = formatShapeOutput('21.5', { mode: 'numeric' })
  assert.equal(numeric.text, '21.5')
  assert.equal(numeric.mismatch, true)
  // 自动模式是透传语义，字符串读数不算配置错误。
  assert.equal(formatShapeOutput('running', { mode: 'auto' }).mismatch, false)
  assert.equal(formatShapeOutput('running', {}).mismatch, false)
  const document = scene()
  document.shapes[0].output = { mode: 'numeric', decimals: 1 }
  const reading = drawingReadings(document, {}, 10001, [
    { id: '1', value: 'offline', quality: 'GOOD', sampledAt: 10000 }
  ]).temperature
  assert.equal(reading.outputMismatch, 'numeric')
  assert.equal(reading.text, 'offline')
})

test('文本形状按图元框排版并标记截断，字号适配只影响运行结果', () => {
  const document = scene()
  document.shapes[0].width = 60
  document.shapes[0].height = 40
  document.shapes[0].fontSize = 20
  document.shapes[0].output = { mode: 'numeric', decimals: 2, overflow: 'ellipsis', wrap: 'none' }
  const reading = drawingReadings(document, {}, 10001, [
    { id: '1', value: 21.25, quality: 'GOOD', sampledAt: 10000 }
  ]).temperature
  assert.ok(reading.text.length > 0)
  assert.equal(typeof reading.textTruncated, 'boolean')
  // 设计文档不被运行期排版改写：宽度、字号与输出配置保持原值。
  assert.equal(document.shapes[0].fontSize, 20)
  assert.equal(document.shapes[0].output.autoFit, undefined)
  assert.equal(validateScene(document).shapes[0].fontSize, 20)
  const auto = scene()
  auto.shapes[0].width = 40
  auto.shapes[0].height = 40
  auto.shapes[0].fontSize = 20
  auto.shapes[0].output = { mode: 'string', autoFit: true, minFontSize: 8, wrap: 'break' }
  const fitted = drawingReadings(auto, {}, 10001, [
    { id: '1', value: '液位高高报警', quality: 'GOOD', sampledAt: 10000 }
  ]).temperature
  assert.ok(fitted.textFontSize <= 20 && fitted.textFontSize >= 8)
  assert.equal(validateScene(auto).shapes[0].output.autoFit, true)
})

test('文本排版配置只接受白名单且下限不得高于设计字号', () => {
  const withOutput = (output) => {
    const document = scene()
    document.shapes[0].output = output
    return document
  }
  const valid = validateScene(
    withOutput({ mode: 'string', overflow: 'ellipsis', wrap: 'break', autoFit: true, minFontSize: 12 })
  ).shapes[0].output
  assert.equal(valid.overflow, 'ellipsis')
  assert.equal(valid.wrap, 'break')
  assert.equal(valid.minFontSize, 12)
  for (const output of [
    { mode: 'string', overflow: 'scroll' },
    { mode: 'string', wrap: 'justify' },
    { mode: 'string', autoFit: 'yes' },
    { mode: 'string', minFontSize: 4 },
    { mode: 'string', minFontSize: 2.5 },
    { mode: 'string', minFontSize: 999 },
    { mode: 'string', overflow: 'hide', css: 'clip' }
  ]) {
    assert.throws(() => validateScene(withOutput(output)))
  }
  // 下限高于设计字号没有意义，拒绝保存而不是悄悄抬到字号。
  const raised = scene()
  raised.shapes[0].fontSize = 24
  raised.shapes[0].output = { mode: 'string', autoFit: true, minFontSize: 40 }
  assert.throws(() => validateScene(raised))
})

test('几何动画按输入区间线性映射、钳位越界值并支持反向输出', () => {
  const animations = {
    scale: { inputMin: 0, inputMax: 100, outputMin: 0.5, outputMax: 2 },
    rotation: { inputMin: 0, inputMax: 100, outputMin: 90, outputMax: 0 },
    x: { inputMin: 20, inputMax: 60, outputMin: -40, outputMax: 40 },
    y: { inputMin: 0, inputMax: 100, outputMin: 0, outputMax: 100 }
  }
  assert.deepEqual(evaluateShapeAnimations(50, animations), {
    scale: 1.25,
    rotation: 45,
    x: 20,
    y: 50
  })
  assert.deepEqual(evaluateShapeAnimations(200, animations), {
    scale: 2,
    rotation: 0,
    x: 40,
    y: 100
  })
  assert.deepEqual(evaluateShapeAnimations(-10, animations), {
    scale: 0.5,
    rotation: 90,
    x: -40,
    y: 0
  })
  assert.equal(evaluateShapeAnimations(Number.NaN, animations), undefined)
  assert.deepEqual(
    evaluateShapeAnimations(50, {
      scale: {
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 2,
        axis: 'x'
      }
    }),
    { scaleX: 1.5, scaleY: 1 }
  )
  assert.deepEqual(
    evaluateShapeAnimations(50, {
      scale: {
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 2,
        axis: 'y'
      }
    }),
    { scaleX: 1, scaleY: 1.5 }
  )
  const document = scene()
  document.shapes[0].animations = animations
  const good = drawingReadings(document, {}, 10001, [
    { id: '1', value: 50, quality: 'GOOD', sampledAt: 10000 }
  ])
  assert.deepEqual(good.temperature.animation, { scale: 1.25, rotation: 45, x: 20, y: 50 })
  assert.equal(
    drawingReadings(document, {}, 10001, [{ id: '1', value: 50, quality: 'BAD', sampledAt: 10000 }])
      .temperature.animation,
    undefined
  )
  assert.equal(
    drawingReadings(document, {}, 12001, [
      { id: '1', value: 50, quality: 'GOOD', sampledAt: 10000 }
    ]).temperature.animation,
    undefined
  )
})

test('几何动画与阈值规则必须受安全映射协议约束', () => {
  const document = scene()
  document.shapes[0].animations = {
    scale: {
      inputMin: 0,
      inputMax: 100,
      outputMin: 1,
      outputMax: 2,
      axis: 'x'
    },
    x: { inputMin: 0, inputMax: 100, outputMin: 40, outputMax: -40 }
  }
  document.shapes[0].animationOrigin = { x: 0.5, y: 0.25 }
  const validated = validateScene(document).shapes[0]
  assert.equal(validated.animations.x.outputMin, 40)
  assert.equal(validated.animations.scale.axis, 'x')
  assert.deepEqual(validated.animationOrigin, { x: 0.5, y: 0.25 })
  for (const animations of [
    { script: '1+1' },
    { scale: { inputMin: 10, inputMax: 10, outputMin: 1, outputMax: 2 } },
    { scale: { inputMin: 0, inputMax: 10, outputMin: 0, outputMax: 2 } },
    { x: { inputMin: 0, inputMax: 10, outputMin: -9000, outputMax: 10 } },
    {
      scale: {
        inputMin: 0,
        inputMax: 10,
        outputMin: 1,
        outputMax: 2,
        axis: 'z'
      }
    }
  ]) {
    const invalid = scene()
    invalid.shapes[0].animations = animations
    assert.throws(() => validateScene(invalid))
  }
  const invalidOutput = scene()
  invalidOutput.shapes[0].output = { mode: 'numeric', numberFormat: 'html' }
  assert.throws(() => validateScene(invalidOutput))
  invalidOutput.shapes[0].output = { mode: 'discrete', trueText: '<script>', alignment: 'justify' }
  assert.throws(() => validateScene(invalidOutput))
  const invalidOrigin = scene()
  invalidOrigin.shapes[0].animations = {
    x: { inputMin: 0, inputMax: 10, outputMin: 0, outputMax: 10 }
  }
  invalidOrigin.shapes[0].animationOrigin = { x: 0.5, y: 0.5 }
  assert.throws(() => validateScene(invalidOrigin))
  invalidOrigin.shapes[0].animations.scale = {
    inputMin: 0,
    inputMax: 10,
    outputMin: 1,
    outputMax: 2
  }
  invalidOrigin.shapes[0].animationOrigin = { x: 2, y: 0.5 }
  assert.throws(() => validateScene(invalidOrigin))
})
