import test from 'node:test'
import assert from 'node:assert/strict'
import { INDUSTRIAL_SYMBOLS, SYMBOL_STATES, validateSymbolDefinition } from './catalog.mjs'
import { drawingReadings, mergeEngineering } from './runtime.mjs'
import {
  DrawingError,
  applyDrawingCommands,
  connectionPath,
  emptyScene,
  exportSceneSvg,
  exportSymbolSvg,
  galleryScene,
  portPosition,
  treatmentExample,
  validateScene
} from './scene.mjs'

const add = (id, symbol = 'centrifugal-pump', x = 20, y = 40) => ({
  op: 'add',
  node: { id, symbol, x, y }
})
const connect = {
  op: 'connect',
  id: 'pipe',
  from: { node: 'pump', port: 'out' },
  to: { node: 'tank', port: 'in' }
}
const linkedScene = () =>
  applyDrawingCommands(emptyScene(), [add('pump'), add('tank', 'vertical-tank', 300), connect])
const errorCode = (code) => (error) => error instanceof DrawingError && error.code === code

const binding = {
  deviceId: '42',
  key: 'motor',
  unit: 'Hz',
  decimals: 2,
  maxAgeMillis: 15000,
  runningValue: '1',
  alarmValue: '2'
}

test('绑定可通过绘图指令和图纸往返；未知字段不会进入设备或渲染协议', () => {
  const scene = applyDrawingCommands(emptyScene(), [
    add('pump'),
    { op: 'update', id: 'pump', patch: { binding: { ...binding, script: 'bad' } } }
  ])
  assert.deepEqual(scene.nodes[0].binding, binding)
  assert.deepEqual(validateScene(JSON.parse(JSON.stringify(scene))), scene)
  const neutralId = '6a40847a-5a2f-4e73-8aa5-1d93d0d2d42a'
  const neutralScene = applyDrawingCommands(scene, [
    { op: 'update', id: 'pump', patch: { binding: { ...binding, deviceId: neutralId } } }
  ])
  assert.equal(validateScene(neutralScene).nodes[0].binding.deviceId, neutralId)
  const original = structuredClone(scene)
  for (const invalid of [
    { ...binding, deviceId: '../42' },
    { ...binding, maxAgeMillis: 0 },
    { ...binding, decimals: 7 }
  ]) {
    assert.throws(
      () =>
        applyDrawingCommands(scene, [{ op: 'update', id: 'pump', patch: { binding: invalid } }]),
      errorCode('invalidBinding')
    )
    assert.deepEqual(scene, original)
  }
  assert.equal(
    applyDrawingCommands(scene, [{ op: 'update', id: 'pump', patch: { binding: null } }]).nodes[0]
      .binding,
    undefined
  )
})

test('运行色和数值只来自健康新鲜的真实点位，断线与过期不能保留运行色', () => {
  const scene = applyDrawingCommands(emptyScene(), [
    add('pump'),
    { op: 'update', id: 'pump', patch: { state: 'running', binding } }
  ])
  const now = Date.parse('2026-10-11T01:00:00Z')
  const sample = (value, quality = 'GOOD', sourceTimeMillis = now) => ({
    42: [
      {
        sampledAt: new Date(now).toISOString(),
        sample: { key: 'motor', value, quality, sourceTimeMillis }
      }
    ]
  })
  assert.equal(drawingReadings(scene, sample(1), now).pump.state, 'running')
  assert.equal(drawingReadings(scene, sample(2), now).pump.state, 'alarm')
  assert.equal(drawingReadings(scene, sample(0), now).pump.text, '0.00 Hz')
  for (const [values, status] of [
    [{}, 'missing'],
    [sample(1, 'BAD'), 'bad'],
    [sample(1, 'GOOD', now - 15001), 'stale'],
    [sample(1, 'GOOD', now + 60000), 'stale']
  ]) {
    const reading = drawingReadings(scene, values, now).pump
    assert.equal(reading.status, status)
    assert.equal(reading.state, 'offline')
    assert.equal(reading.text, undefined)
  }
  assert.equal(
    drawingReadings(
      applyDrawingCommands(scene, [{ op: 'update', id: 'pump', patch: { binding: null } }]),
      {},
      now
    ).pump.status,
    'unbound'
  )
  assert.equal(scene.nodes[0].state, 'running')
})

test('运行态填充比例是只读视图字段，保存文档时被剥离', () => {
  const scene = applyDrawingCommands(emptyScene(), [add('tank')])
  const runtimeScene = {
    ...scene,
    nodes: scene.nodes.map((node) => ({ ...node, fillFraction: 0.42 }))
  }
  const saved = validateScene(runtimeScene)
  assert.equal(saved.nodes[0].fillFraction, undefined)
  // 其余几何与状态照常保留。
  assert.equal(saved.nodes[0].symbol, scene.nodes[0].symbol)
  assert.equal(saved.nodes[0].state, scene.nodes[0].state)
})

test('工程属性从资产内容补到运行期读数，只补空缺', () => {
  const assets = [
    {
      id: '1',
      kind: 'VARIABLE',
      content: { engineering: { rangeMin: 0, rangeMax: 100, unit: 'm' } }
    },
    { id: '2', kind: 'VARIABLE', content: {} },
    { id: '3', kind: 'FUNCTION', content: { engineering: { rangeMin: 0, rangeMax: 1 } } }
  ]
  const merged = mergeEngineering(
    [
      { id: '1', code: 'a', name: '甲', value: 25, quality: 'GOOD', sampledAt: 1 },
      { id: '2', code: 'b', name: '乙', value: 7, quality: 'GOOD', sampledAt: 1 },
      { id: '3', code: 'Scale', name: '函数', value: 1, quality: 'GOOD', sampledAt: 1 }
    ],
    assets
  )
  assert.equal(merged[0].rangeMin, 0)
  assert.equal(merged[0].rangeMax, 100)
  // 资产没有工程属性时不补字段；函数不参与。
  assert.equal(merged[1].rangeMin, undefined)
  assert.equal(merged[2].rangeMin, undefined)
  // 读数已经带量程时以读数为准（宿主可覆盖）。
  const kept = mergeEngineering(
    [
      {
        id: '1',
        code: 'a',
        name: '甲',
        value: 1,
        quality: 'GOOD',
        sampledAt: 1,
        rangeMin: -10,
        rangeMax: 10
      }
    ],
    assets
  )
  assert.equal(kept[0].rangeMin, -10)
  assert.equal(kept[0].rangeMax, 10)
  // 空输入不报错。
  assert.deepEqual(mergeEngineering(undefined, undefined), [])
})

test('位号量程驱动图元填充比例，无量程或非数值时不伪造刻度', () => {
  const variableId = '1234567890123456789'
  const binding = {
    unit: 'm',
    decimals: 1,
    maxAgeMillis: 15000,
    runningValue: '',
    alarmValue: '',
    variableId
  }
  const scene = applyDrawingCommands(emptyScene(), [
    add('tank'),
    { op: 'update', id: 'tank', patch: { binding } }
  ])
  const now = Date.parse('2026-10-11T01:00:00Z')
  const reading = (value, quality = 'GOOD', engineering) => [
    {
      id: variableId,
      code: 'level',
      name: '液位',
      value,
      quality,
      sampledAt: now,
      alarm: 'NORMAL',
      engineering
    }
  ]

  // 量程 0~100、读到 25 → 填充 1/4，并带出所用量程供界面标注。
  const quarter = drawingReadings(
    scene,
    {},
    now,
    reading(25, 'GOOD', { rangeMin: 0, rangeMax: 100 })
  ).tank
  assert.equal(quarter.fillFraction, 0.25)
  assert.equal(quarter.rangeMin, 0)
  assert.equal(quarter.rangeMax, 100)
  // 超量程夹取到 0..1，不越界。
  assert.equal(
    drawingReadings(scene, {}, now, reading(150, 'GOOD', { rangeMin: 0, rangeMax: 100 })).tank
      .fillFraction,
    1
  )
  assert.equal(
    drawingReadings(scene, {}, now, reading(-5, 'GOOD', { rangeMin: 0, rangeMax: 100 })).tank
      .fillFraction,
    0
  )
  // 没有量程：不出现填充比例，图元退回纯状态着色。
  assert.equal(drawingReadings(scene, {}, now, reading(25)).tank.fillFraction, undefined)
  // 量程只有一边或上下限相等：同样不给比例，避免假装有刻度。
  assert.equal(
    drawingReadings(scene, {}, now, reading(25, 'GOOD', { rangeMin: 0 })).tank.fillFraction,
    undefined
  )
  assert.equal(
    drawingReadings(scene, {}, now, reading(25, 'GOOD', { rangeMin: 5, rangeMax: 5 })).tank
      .fillFraction,
    undefined
  )
  // 非数值读数与坏质量：不伪造刻度。
  assert.equal(
    drawingReadings(scene, {}, now, reading('abc', 'GOOD', { rangeMin: 0, rangeMax: 100 })).tank
      .fillFraction,
    undefined
  )
  const bad = drawingReadings(
    scene,
    {},
    now,
    reading(25, 'BAD', { rangeMin: 0, rangeMax: 100 })
  ).tank
  assert.equal(bad.status, 'bad')
  assert.equal(bad.fillFraction, undefined)
})

test('绑定项目变量时以位号报警状态为准，画面报警值只在直接绑点位时生效', () => {
  const variableId = '1234567890123456789'
  const variableBinding = {
    deviceId: undefined,
    key: undefined,
    unit: 'MPa',
    decimals: 1,
    maxAgeMillis: 15000,
    runningValue: '1',
    alarmValue: '',
    variableId
  }
  const scene = applyDrawingCommands(emptyScene(), [
    add('pump'),
    { op: 'update', id: 'pump', patch: { binding: variableBinding } }
  ])
  const now = Date.parse('2026-10-11T01:00:00Z')
  const reading = (value, alarm) => [
    {
      id: variableId,
      code: 'pressure',
      name: '出口压力',
      value,
      quality: 'GOOD',
      sampledAt: now,
      alarm
    }
  ]

  // 位号报警：即便画面没配 alarmValue，也要按位号状态着色并带上报警信息。
  const raised = drawingReadings(scene, {}, now, reading(95, 'HI')).pump
  assert.equal(raised.state, 'alarm')
  assert.equal(raised.text, '95.0 MPa')
  assert.equal(raised.alarm, 'HI')

  // 位号正常时回到画面自身的运行值判定（此处 runningValue 为 1，读到 1 即 running）。
  const normal = drawingReadings(scene, {}, now, reading(1, 'NORMAL')).pump
  assert.equal(normal.state, 'running')
  assert.equal(normal.alarm, undefined)

  // 位号状态非 NORMAL 时不会被画面 alarmValue 的缺失冲淡，也优先于 runningValue。
  const running = drawingReadings(
    applyDrawingCommands(scene, [
      { op: 'update', id: 'pump', patch: { binding: { ...variableBinding, runningValue: '95' } } }
    ]),
    {},
    now,
    reading(95, 'NORMAL')
  ).pump
  assert.equal(running.state, 'running')
  const alarmWins = drawingReadings(
    applyDrawingCommands(scene, [
      { op: 'update', id: 'pump', patch: { binding: { ...variableBinding, runningValue: '95' } } }
    ]),
    {},
    now,
    reading(95, 'HIHI')
  ).pump
  assert.equal(alarmWins.state, 'alarm')
  assert.equal(alarmWins.alarm, 'HIHI')

  // 直接绑设备点位（不带 variableId）时仍沿用画面上的报警值比对。
  const deviceScene = applyDrawingCommands(emptyScene(), [
    add('pump'),
    { op: 'update', id: 'pump', patch: { binding } }
  ])
  const deviceNow = now
  const deviceSample = {
    42: [
      {
        sampledAt: new Date(deviceNow).toISOString(),
        sample: { key: 'motor', value: 2, quality: 'GOOD', sourceTimeMillis: deviceNow }
      }
    ]
  }
  assert.equal(drawingReadings(deviceScene, deviceSample, deviceNow).pump.state, 'alarm')
})

test('内置图库每个图元和每个状态都能独立导出，元素身份唯一', () => {
  assert.equal(INDUSTRIAL_SYMBOLS.length, 24)
  assert.equal(new Set(INDUSTRIAL_SYMBOLS.map((symbol) => symbol.code)).size, 24)
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(new Set(symbol.ports.map((port) => port.id)).size, symbol.ports.length)
    for (const state of SYMBOL_STATES) {
      const svg = exportSymbolSvg(symbol.code, state)
      const ids = Array.from(svg.matchAll(/data-scada-id="([^"]+)"/g), (match) => match[1])
      assert.equal(ids.length, symbol.parts.length)
      assert.equal(new Set(ids).size, ids.length)
      assert.doesNotMatch(svg, /undefined|NaN/)
    }
  }
  assert.equal(galleryScene((code) => code).nodes.length, 24)
})

test('项目图片图元严格校验并在画面与单图元 SVG 中保持内嵌图片', () => {
  const image = 'data:image/png;base64,iVBORw0KGgo='
  const symbol = validateSymbolDefinition({
    code: 'custom_pump',
    name: '自定义泵',
    category: '项目图库',
    width: 128,
    height: 128,
    parts: [{ id: 'icon', image, x: 8, y: 8, width: 112, height: 112 }],
    ports: [
      { id: 'in', x: 0, y: 64 },
      { id: 'out', x: 128, y: 64 }
    ],
    signals: ['running']
  })
  const catalog = [...INDUSTRIAL_SYMBOLS, symbol]
  const scene = applyDrawingCommands(emptyScene(), [add('custom', symbol.code)], catalog)
  assert.match(exportSymbolSvg(symbol.code, 'idle', catalog), /<image[^>]+data:image\/png/)
  assert.match(exportSceneSvg(scene, catalog), /<image[^>]+data:image\/png/)
  assert.throws(
    () =>
      validateSymbolDefinition({
        ...symbol,
        parts: [{ id: 'icon', image: 'https://example.com/a.png', x: 0, y: 0, width: 1, height: 1 }]
      }),
    /内嵌 PNG/
  )
})

test('批量操作中途失败时不改变原图或调用方的操作对象', () => {
  const scene = linkedScene()
  const original = structuredClone(scene)
  const commands = [{ op: 'update', id: 'pump', patch: { x: 100 } }, add('pump')]
  const originalCommands = structuredClone(commands)
  assert.throws(() => applyDrawingCommands(scene, commands), errorCode('invalidId'))
  assert.deepEqual(scene, original)
  assert.deepEqual(commands, originalCommands)
})

test('端点跟随节点平移、旋转和等比缩放，连线使用变换后的端点', () => {
  const original = linkedScene()
  const scene = applyDrawingCommands(original, [
    { op: 'update', id: 'pump', patch: { x: 200, y: 100, rotation: 90, scale: 2 } }
  ])
  const end = portPosition(scene, connect.from)
  assert.ok(Math.abs(end.x - 72) < 1e-9)
  assert.ok(Math.abs(end.y - 340) < 1e-9)
  const path = connectionPath(scene, scene.connections[0])
  assert.notEqual(path, connectionPath(original, original.connections[0]))
  assert.ok(path.startsWith(`M ${end.x} ${end.y}`))
  assert.ok(path.endsWith('L 308 104'))
})

test('删除设备会删除附属连线，删除连线保留设备', () => {
  const scene = linkedScene()
  const removed = applyDrawingCommands(scene, [{ op: 'remove', id: 'pump' }])
  assert.deepEqual(
    removed.nodes.map((node) => node.id),
    ['tank']
  )
  assert.deepEqual(removed.connections, [])
  const disconnected = applyDrawingCommands(scene, [{ op: 'remove', id: 'pipe' }])
  assert.equal(disconnected.nodes.length, 2)
  assert.equal(disconnected.connections.length, 0)
})

test('导入拒绝未知版本、重复 ID、非法几何和失效端口', () => {
  const scene = linkedScene()
  const cases = [
    [{ ...scene, version: 2 }, 'invalidDocument'],
    [{ ...scene, nodes: [scene.nodes[0], scene.nodes[0]] }, 'invalidId'],
    [{ ...scene, nodes: [{ ...scene.nodes[0], symbol: 'unknown' }] }, 'unknownSymbol'],
    [{ ...scene, nodes: [{ ...scene.nodes[0], scale: -1 }] }, 'invalidGeometry'],
    [{ ...scene, nodes: [{ ...scene.nodes[0], x: Infinity }] }, 'invalidGeometry'],
    [
      {
        ...scene,
        connections: [{ ...scene.connections[0], from: { node: 'pump', port: 'missing' } }]
      },
      'missingPort'
    ],
    [
      { ...scene, connections: [{ ...scene.connections[0], to: { node: 'unknown', port: 'in' } }] },
      'missingNode'
    ],
    [
      { ...scene, connections: [{ ...scene.connections[0], to: { node: 'pump', port: 'in' } }] },
      'selfConnection'
    ],
    [{ ...scene, connections: [{ ...scene.connections[0], id: 'pump' }] }, 'invalidId'],
    [{ ...scene, nodes: Array(501).fill(scene.nodes[0]) }, 'tooManyObjects']
  ]
  for (const [input, code] of cases) {
    assert.throws(() => validateScene(input), errorCode(code))
  }
})

test('只允许公开绘图操作与字段，不执行或透传脚本', () => {
  const scene = applyDrawingCommands(emptyScene(), [
    {
      ...add('pump'),
      node: { ...add('pump').node, onClick: 'alert(1)', url: 'javascript:alert(1)' }
    }
  ])
  assert.equal(Object.hasOwn(scene.nodes[0], 'onClick'), false)
  assert.equal(Object.hasOwn(scene.nodes[0], 'url'), false)
  for (const input of [
    null,
    {},
    [{ op: 'eval', code: 'alert(1)' }],
    [{ op: 'update', id: 'pump', patch: { symbol: 'fan' } }]
  ]) {
    assert.throws(() => applyDrawingCommands(scene, input), errorCode('invalidCommands'))
  }
  const untrusted = { ...scene, script: 'alert(1)', nodes: [{ ...scene.nodes[0], editable: true }] }
  assert.deepEqual(validateScene(untrusted), scene)
})

test('图纸往返保留完整场景，SVG 文本安全转义且可以追踪对象身份', () => {
  const example = treatmentExample((id) => id)
  assert.equal(example.nodes.length, 10)
  assert.equal(example.connections.length, 8)
  assert.deepEqual(validateScene(JSON.parse(JSON.stringify(example))), example)
  const scene = applyDrawingCommands(example, [
    { op: 'update', id: 'pump-a', patch: { label: '<script>&"\'</script>' } }
  ])
  const svg = exportSceneSvg(scene)
  assert.doesNotMatch(svg, /<script>/)
  assert.match(svg, /&lt;script&gt;&amp;&quot;&apos;&lt;\/script&gt;/)
  assert.match(svg, /data-scada-id="pump-a"/)
  const ids = Array.from(svg.matchAll(/data-scada-id="([^"]+)"/g), (match) => match[1])
  assert.equal(new Set(ids).size, ids.length)
})

test('基本形状与旧图纸兼容，命令修改保持事务性及统一对象身份', () => {
  const legacy = {
    version: 1,
    width: 800,
    height: 600,
    nodes: [],
    connections: []
  }
  assert.deepEqual(validateScene(legacy).shapes, [])
  const kinds = ['rectangle', 'roundedRectangle', 'ellipse', 'line', 'text']
  const drawing = applyDrawingCommands(
    legacy,
    kinds.map((kind, index) => ({
      op: 'addShape',
      shape: {
        id: `shape-${index}`,
        kind,
        x: index * 50,
        y: 100,
        text: '<script>&标题'
      }
    }))
  )
  assert.equal(drawing.shapes.length, 5)
  assert.deepEqual(validateScene(JSON.parse(JSON.stringify(drawing))), drawing)
  const changed = applyDrawingCommands(drawing, [
    { op: 'updateShape', id: 'shape-0', patch: { width: 220, rotation: 30 } }
  ])
  assert.equal(changed.shapes[0].width, 220)
  assert.equal(drawing.shapes[0].width, 160)
  assert.throws(
    () =>
      applyDrawingCommands(drawing, [
        { op: 'remove', id: 'shape-0' },
        {
          op: 'updateShape',
          id: 'shape-1',
          patch: { fill: 'url(https://example.test)' }
        }
      ]),
    { code: 'invalidShape' }
  )
  assert.equal(drawing.shapes.length, 5)
  assert.throws(
    () =>
      applyDrawingCommands(drawing, [
        {
          op: 'add',
          node: { id: 'shape-0', symbol: 'centrifugal-pump', x: 10, y: 10 }
        }
      ]),
    { code: 'invalidId' }
  )
  assert.throws(
    () =>
      applyDrawingCommands(drawing, [
        { op: 'updateShape', id: 'shape-0', patch: { kind: 'text' } }
      ]),
    { code: 'invalidCommands' }
  )
  assert.equal(applyDrawingCommands(drawing, [{ op: 'remove', id: 'shape-0' }]).shapes.length, 4)
})

test('基本形状导出 SVG 保留几何和安全文本，非法格式与超限输入不能进入场景', () => {
  const drawing = applyDrawingCommands(emptyScene(), [
    {
      op: 'addShape',
      shape: {
        id: 'note',
        kind: 'text',
        x: 20,
        y: 30,
        text: '<script>&标题',
        fill: '#ffffff'
      }
    },
    {
      op: 'addShape',
      shape: {
        id: 'oval',
        kind: 'ellipse',
        x: 40,
        y: 80,
        width: 200,
        height: 60
      }
    }
  ])
  const svg = exportSceneSvg(drawing)
  assert.match(svg, /data-scada-id="note" transform="translate\(20 30\) rotate\(0\) scale\(1\)"/)
  assert.match(svg, /&lt;script&gt;&amp;标题/)
  assert.match(svg, /<ellipse cx="100" cy="30" rx="100" ry="30"/)
  assert.doesNotMatch(svg, /<script>/)
  for (const patch of [{ width: 0 }, { x: Infinity }, { scale: 0 }, { fontSize: 300 }]) {
    assert.throws(() => applyDrawingCommands(drawing, [{ op: 'updateShape', id: 'note', patch }]))
  }
  assert.throws(() => validateScene({ ...drawing, shapes: {} }), {
    code: 'invalidDocument'
  })
  assert.throws(
    () =>
      validateScene({
        ...drawing,
        shapes: Array.from({ length: 501 }, (_, i) => ({
          ...drawing.shapes[0],
          id: `shape-${i}`
        }))
      }),
    { code: 'tooManyObjects' }
  )
  const stripped = validateScene({
    ...drawing,
    shapes: [{ ...drawing.shapes[0], onClick: 'alert(1)' }]
  })
  assert.equal('onClick' in stripped.shapes[0], false)
})

test('直线支持水平和竖直零跨度，但不能退化成一个点', () => {
  const drawing = applyDrawingCommands(emptyScene(), [
    { op: 'addShape', shape: { id: 'horizontal', kind: 'line', x: 10, y: 20, height: 0 } },
    { op: 'addShape', shape: { id: 'vertical', kind: 'line', x: 20, y: 30, width: 0 } }
  ])
  assert.match(exportSceneSvg(drawing), /M 0 0 L 160 0/)
  assert.match(exportSceneSvg(drawing), /M 0 0 L 0 80/)
  assert.throws(
    () =>
      applyDrawingCommands(drawing, [{ op: 'updateShape', id: 'horizontal', patch: { width: 0 } }]),
    { code: 'invalidGeometry' }
  )
})

test('复杂图形生成受限路径并在 Leafer 与 SVG 间共享同一几何', () => {
  const drawing = applyDrawingCommands(emptyScene(), [
    {
      op: 'addShape',
      shape: { id: 'sector', kind: 'sector', x: 10, y: 20, startAngle: 0, endAngle: 270 }
    },
    {
      op: 'addShape',
      shape: {
        id: 'polygon',
        kind: 'polygon',
        x: 20,
        y: 30,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 50, y: 80 }
        ]
      }
    },
    {
      op: 'addShape',
      shape: {
        id: 'polyline',
        kind: 'polyline',
        x: 30,
        y: 40,
        points: [
          { x: 0, y: 0 },
          { x: 30, y: 40 },
          { x: 80, y: 10 }
        ]
      }
    },
    {
      op: 'addShape',
      shape: {
        id: 'bezier',
        kind: 'bezier',
        x: 40,
        y: 50,
        points: [
          { x: 0, y: 80 },
          { x: 40, y: 0 },
          { x: 120, y: 0 },
          { x: 160, y: 80 }
        ]
      }
    }
  ])
  const svg = exportSceneSvg(drawing)
  assert.match(svg, /A 80 80 0 1 1/)
  assert.match(svg, /M 0 0 L 100 0 L 50 80 Z/)
  assert.match(svg, /M 0 0 L 30 40 L 80 10/)
  assert.match(svg, /M 0 80 C 40 0 120 0 160 80/)
  assert.deepEqual(validateScene(JSON.parse(JSON.stringify(drawing))), drawing)
})

test('复杂图形拒绝退化、超限和非数值点集，更新失败不修改旧图纸', () => {
  const drawing = applyDrawingCommands(emptyScene(), [
    { op: 'addShape', shape: { id: 'polygon', kind: 'polygon', x: 10, y: 20 } },
    { op: 'addShape', shape: { id: 'sector', kind: 'sector', x: 30, y: 40 } }
  ])
  const original = structuredClone(drawing)
  for (const patch of [
    {
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 }
      ]
    },
    { points: Array.from({ length: 65 }, (_, index) => ({ x: index, y: index })) },
    {
      points: [
        { x: 0, y: 0 },
        { x: Number.NaN, y: 1 },
        { x: 2, y: 2 }
      ]
    }
  ]) {
    assert.throws(
      () => applyDrawingCommands(drawing, [{ op: 'updateShape', id: 'polygon', patch }]),
      { code: 'invalidShape' }
    )
    assert.deepEqual(drawing, original)
  }
  for (const patch of [{ endAngle: -45 }, { startAngle: -360, endAngle: 360 }]) {
    assert.throws(
      () => applyDrawingCommands(drawing, [{ op: 'updateShape', id: 'sector', patch }]),
      { code: 'invalidShape' }
    )
  }
  assert.throws(
    () =>
      applyDrawingCommands(emptyScene(), [
        {
          op: 'addShape',
          shape: {
            id: 'bezier',
            kind: 'bezier',
            x: 0,
            y: 0,
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
              { x: 2, y: 2 }
            ]
          }
        }
      ]),
    { code: 'invalidShape' }
  )
})

test('基本形状事件随新增、更新、JSON 往返与复制保留，非法动作保持原图', () => {
  const bindings = [
    {
      event: 'POINTER_DOWN',
      actions: [{ type: 'SHOW_MESSAGE', message: '按下' }]
    },
    {
      event: 'POINTER_UP',
      actions: [{ type: 'OPEN_SCREEN', screenKey: 'overview' }]
    },
    {
      event: 'TIMER',
      intervalMillis: 500,
      actions: [{ type: 'RUN_FLOW', flowKey: 'main' }]
    }
  ]
  const first = applyDrawingCommands(emptyScene(), [
    {
      op: 'addShape',
      shape: {
        id: 'button',
        kind: 'rectangle',
        x: 10,
        y: 20,
        eventBindings: bindings
      }
    }
  ])
  assert.deepEqual(
    validateScene(JSON.parse(JSON.stringify(first))).shapes[0].eventBindings,
    bindings
  )
  const copy = applyDrawingCommands(first, [
    { op: 'addShape', shape: { ...first.shapes[0], id: 'copy' } }
  ])
  assert.deepEqual(copy.shapes[1].eventBindings, bindings)
  const changed = applyDrawingCommands(first, [
    {
      op: 'updateShape',
      id: 'button',
      patch: { eventBindings: [bindings[1]] }
    }
  ])
  assert.deepEqual(changed.shapes[0].eventBindings, [bindings[1]])
  assert.deepEqual(first.shapes[0].eventBindings, bindings)
  for (const eventBindings of [
    {},
    false,
    [{ event: 'EVAL', actions: [] }],
    [{ event: 'CLICK', actions: [{ type: 'EVAL', value: 'code' }] }],
    [{ event: 'TIMER', intervalMillis: 0, actions: [] }]
  ]) {
    assert.throws(
      () =>
        applyDrawingCommands(first, [
          { op: 'updateShape', id: 'button', patch: { eventBindings } }
        ]),
      errorCode('invalidEventBindings')
    )
  }
  assert.deepEqual(first.shapes[0].eventBindings, bindings)
  const cleared = applyDrawingCommands(first, [
    { op: 'updateShape', id: 'button', patch: { eventBindings: [] } }
  ])
  assert.equal(cleared.shapes[0].eventBindings, undefined)
})

test('显示条件随节点与形状保存、更新，非法条件保持原图', () => {
  const first = applyDrawingCommands(emptyScene(), [
    {
      op: 'add',
      node: { id: 'dialog', symbol: 'centrifugal-pump', x: 10, y: 10, visibleWhen: { key: 'popup', operator: 'truthy' } }
    },
    {
      op: 'addShape',
      shape: {
        id: 'panel',
        kind: 'rectangle',
        x: 0,
        y: 0,
        visibleWhen: { key: 'panelVisible', value: true }
      }
    }
  ])
  assert.deepEqual(first.nodes[0].visibleWhen, { key: 'popup', operator: 'truthy' })
  assert.deepEqual(first.shapes[0].visibleWhen, { key: 'panelVisible', operator: 'eq', value: true })
  // JSON 往返后仍是同一条条件。
  assert.deepEqual(validateScene(JSON.parse(JSON.stringify(first))).nodes[0].visibleWhen, {
    key: 'popup',
    operator: 'truthy'
  })
  const changed = applyDrawingCommands(first, [
    { op: 'update', id: 'dialog', patch: { visibleWhen: { key: 'level', operator: 'gte', value: 5 } } },
    { op: 'updateShape', id: 'panel', patch: { visibleWhen: undefined } }
  ])
  assert.deepEqual(changed.nodes[0].visibleWhen, { key: 'level', operator: 'gte', value: 5 })
  assert.equal(changed.shapes[0].visibleWhen, undefined)
  assert.deepEqual(first.nodes[0].visibleWhen, { key: 'popup', operator: 'truthy' })
  for (const visibleWhen of [
    'popup',
    [],
    { key: '1bad' },
    { key: 'ok', operator: 'between', value: 1 },
    { key: 'ok', operator: 'truthy', value: true }
  ]) {
    assert.throws(
      () => applyDrawingCommands(first, [{ op: 'update', id: 'dialog', patch: { visibleWhen } }]),
      errorCode('invalidVisibleWhen')
    )
  }
  assert.deepEqual(first.nodes[0].visibleWhen, { key: 'popup', operator: 'truthy' })
})

test('图元与形状只能落在页面内，导入和命令更新都会收敛越界坐标', () => {
  const drawing = applyDrawingCommands(emptyScene(), [
    { op: 'add', node: { id: 'left-top', symbol: 'centrifugal-pump', x: -200, y: -300 } },
    { op: 'add', node: { id: 'right-bottom', symbol: 'centrifugal-pump', x: 5000, y: 5000 } },
    {
      op: 'add',
      node: { id: 'scaled', symbol: 'centrifugal-pump', x: 1400, y: 900, scale: 2 }
    },
    { op: 'addShape', shape: { id: 'shape', kind: 'rectangle', x: -50, y: 2000 } }
  ])
  const leftTop = drawing.nodes.find((node) => node.id === 'left-top')
  const rightBottom = drawing.nodes.find((node) => node.id === 'right-bottom')
  assert.equal(leftTop.x, 16)
  assert.equal(leftTop.y, 0)
  assert.equal(rightBottom.x, 1296)
  assert.equal(rightBottom.y, 746)
  const scaled = drawing.nodes.find((node) => node.id === 'scaled')
  assert.equal(scaled.x, 1152)
  assert.equal(scaled.y, 592)
  assert.equal(drawing.shapes[0].x, 0)
  assert.equal(drawing.shapes[0].y, 820)

  const moved = applyDrawingCommands(drawing, [
    { op: 'update', id: 'left-top', patch: { x: -100, y: 1000 } }
  ])
  assert.equal(moved.nodes.find((node) => node.id === 'left-top').x, 16)
  assert.equal(moved.nodes.find((node) => node.id === 'left-top').y, 746)

  const imported = validateScene({
    version: 1,
    width: 1440,
    height: 900,
    nodes: [
      {
        id: 'legacy',
        symbol: 'centrifugal-pump',
        x: -100,
        y: 1000,
        scale: 1,
        rotation: 0,
        label: '',
        state: 'idle'
      }
    ],
    connections: []
  })
  assert.equal(imported.nodes[0].x, 16)
  assert.equal(imported.nodes[0].y, 746)
})
