import assert from 'node:assert/strict'
import test from 'node:test'
import { INDUSTRIAL_SYMBOLS, validateSymbolDefinition } from './catalog.mjs'

const base = {
  code: 'custom_component',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }],
  ports: [],
  signals: []
}

test('组件图元只保存组件键，不保存源码', () => {
  const validated = validateSymbolDefinition({ ...base, component: { key: 'process-value-display' } })
  assert.deepEqual(validated.component, { key: 'process-value-display' })
  assert.equal(validated.html, undefined)
  assert.equal(validated.template, undefined)
})

test('组件键必须是字母开头的标识符', () => {
  for (const key of ['', '1abc', 'has space', 'a'.repeat(65), '-lead']) {
    assert.throws(() => validateSymbolDefinition({ ...base, component: { key } }), /组件键无效/)
  }
  assert.throws(() => validateSymbolDefinition({ ...base, component: { key: 'ok', src: 'x' } }), /未支持字段/)
  assert.throws(() => validateSymbolDefinition({ ...base, component: 'process-value-display' }), /组件声明无效/)
})

test('组件图元与模板 / HTML / SVG / 图表互斥', () => {
  const component = { key: 'process-value-display' }
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, html: { source: '<b>x</b>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, template: { source: '<rect/>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, svg: { source: '<svg/>' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, chart: { kind: 'LINE' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
})

test('内置工业图元都不带组件键', () => {
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(symbol.component, undefined, symbol.code)
  }
})

test('多文件源码包随图元归一化保留且与输入隔离，非法文件不能进入图库', () => {
  const sourcePackage = {
    version: 1,
    entry: 'Main.vue',
    dependencies: ['vue'],
    files: [{ path: 'Main.vue', content: '<template><p>示例</p></template>' }]
  }
  const html = {
    source: '<div id="symbol-vue-root"></div><script>window.example = true</script>',
    parameters: [],
    sourcePackage
  }
  const normalized = validateSymbolDefinition({ ...base, html })
  assert.deepEqual(normalized.html.sourcePackage, sourcePackage)
  sourcePackage.files[0].content = '改坏原对象'
  assert.equal(normalized.html.sourcePackage.files[0].content, '<template><p>示例</p></template>')
  assert.throws(() => validateSymbolDefinition({
    ...base,
    html: { ...html, sourcePackage: { ...sourcePackage, entry: '../Main.vue' } }
  }), /入口/)
  assert.throws(() => validateSymbolDefinition({
    ...base,
    html: { ...html, sourcePackage: { ...sourcePackage, dependencies: ['vue', 'axios'] } }
  }), /依赖/)
})

// 端口语义是「图元自己的声明」：3D 转换层不许再按设备类型猜介质，
// 所以这些断言同时锁住「声明被保留」与「内置图元不缺口」。
test('内置图元的端口声明了介质与方向，转换层无需推断', () => {
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    for (const port of symbol.ports) {
      if (port.mechanical) {
        assert.equal(port.medium, undefined, `${symbol.code}.${port.id}`)
        assert.equal(port.direction, undefined, `${symbol.code}.${port.id}`)
        continue
      }
      // 仪表与管段没有 3D 设备族，只给锚点；其余图元必须声明介质与方向。
      if (!symbol.equipmentType) continue
      assert.ok(port.medium, `${symbol.code}.${port.id} 缺少 medium`)
      assert.ok(port.direction, `${symbol.code}.${port.id} 缺少 direction`)
    }
  }
})

test('离心泵的介质与流向与工艺一致，风机走气路', () => {
  const pump = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'centrifugal-pump')
  assert.deepEqual(pump.ports.map((port) => [port.id, port.medium, port.direction]), [
    ['in', 'process', 'in'],
    ['out', 'process', 'out']
  ])
  const fan = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'fan')
  assert.deepEqual([...new Set(fan.ports.map((port) => port.medium))], ['air'])
  // 电机只有机械出轴：它不能带 medium，否则会凭空生成一个工艺口。
  const motor = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'motor')
  assert.deepEqual(motor.ports, [{ id: 'shaft', x: 120, y: 64, mechanical: true }])
})

test('只有真实存在 3D 设备族的图元才声明 equipmentType', () => {
  const expected = {
    'centrifugal-pump': 'pump', 'gear-pump': 'pump', motor: 'motor', fan: 'blower', compressor: 'blower',
    'gate-valve': 'valve', 'control-valve': 'valve', 'check-valve': 'valve', 'solenoid-valve': 'valve',
    'vertical-tank': 'tank', 'horizontal-tank': 'tank', 'pressure-vessel': 'tank', reactor: 'tank',
    filter: 'filter', 'heat-exchanger': 'heat-exchanger', 'cooling-tower': 'cooling-tower'
  }
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(symbol.equipmentType, expected[symbol.code], symbol.code)
  }
})

test('端口语义字段被校验并保留，非法值直接拒绝', () => {
  const valid = validateSymbolDefinition({
    ...base,
    ports: [
      { id: 'in', x: 8, y: 64, medium: 'process', direction: 'in' },
      { id: 'out', x: 120, y: 64, medium: 'process', direction: 'out' },
      { id: 'shaft', x: 64, y: 64, mechanical: true }
    ],
    equipmentType: 'pump'
  })
  assert.deepEqual(valid.ports[0], { id: 'in', x: 8, y: 64, medium: 'process', direction: 'in' })
  assert.deepEqual(valid.ports[2], { id: 'shaft', x: 64, y: 64, mechanical: true })
  assert.equal(valid.equipmentType, 'pump')

  // 未声明的端口不能被塞进一个默认 medium（那样推断会从「没数据」变成「假数据」）。
  const plain = validateSymbolDefinition({ ...base, ports: [{ id: 'tap', x: 64, y: 120 }] })
  assert.deepEqual(plain.ports[0], { id: 'tap', x: 64, y: 120 })
  assert.equal(plain.equipmentType, undefined)

  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, medium: 'has space' }] }), /介质无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, direction: 'inout' }] }), /方向无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, mechanical: 'yes' }] }), /机械标记无效/)
  // 机械连接与工艺介质互斥：两个都写说明作者没想清楚它到底是哪种口。
  assert.throws(
    () => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, mechanical: true, medium: 'process' }] }),
    /机械连接端口不能同时声明介质或方向/
  )
  assert.throws(() => validateSymbolDefinition({ ...base, equipmentType: 'pipe' }), /设备族无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, equipmentType: 42 }), /设备族无效/)
})
