import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHART_TYPES,
  RECHART_COMMANDS,
  RECHART_RESET_TYPE,
  limitBands,
  limitGradientStops,
  normalizeRechartCommand,
  parseLimitConf,
  rechartCommandName
} from './rechart.mjs'

// 白皮书 §5.7.3/§5.7.4：3D 内折线图的命令号与越限阈值色带。
// 命令号与阈值串格式对齐 RealSCADA（见 /opt/realscada-target/refs/3d-contract.md §4）。

test('ReChart 命令号与原实现枚举一致', () => {
  assert.equal(RECHART_COMMANDS.SET_LABELS, 0)
  assert.equal(RECHART_COMMANDS.SET_REALTIME_DATA, 5)
  assert.equal(RECHART_COMMANDS.SET_CHART_TYPE, 10)
  assert.equal(RECHART_COMMANDS.SET_ALL_OPTIONS, 14)
  assert.equal(RECHART_COMMANDS.SET_SCALES, 15)
  assert.equal(RECHART_RESET_TYPE, 14)
  assert.equal(rechartCommandName(1), 'SET_SERIES')
  assert.equal(rechartCommandName(99), null)
})

test('可用图型覆盖折线/柱状/饼图/环形/三维曲面', () => {
  assert.deepEqual(Object.values(CHART_TYPES).map((item) => item.module).sort(), ['My3dSurface', 'MyBar', 'MyDoughnut', 'MyLine', 'MyPie'])
})

test('越限阈值串解析：下划线表示不设限', () => {
  assert.deepEqual(parseLimitConf('0;#f00;100;#00f'), { min: 0, minColor: '#f00', max: 100, maxColor: '#00f' })
  assert.deepEqual(parseLimitConf('_;_;90;#00f'), { min: null, minColor: null, max: 90, maxColor: '#00f' })
  assert.deepEqual(parseLimitConf(''), { min: null, minColor: null, max: null, maxColor: null })
  assert.deepEqual(parseLimitConf(null), { min: null, minColor: null, max: null, maxColor: null })
  // 阈值与颜色必须成对，单独给阈值不生效。
  assert.equal(parseLimitConf('0;_;100;#00f').minColor, null)
  assert.throws(() => parseLimitConf('abc;#f00;100;#00f'), /不是数值/)
})

test('值空间色带：低于下限、区间内、高于上限', () => {
  assert.deepEqual(limitBands('0;#f00;100;#00f', 'gray'), [
    { from: null, to: 0, color: '#f00' },
    { from: 0, to: 100, color: 'gray' },
    { from: 100, to: null, color: '#00f' }
  ])
  assert.deepEqual(limitBands('_;_;90;#00f', 'gray'), [
    { from: null, to: 90, color: 'gray' },
    { from: 90, to: null, color: '#00f' }
  ])
  assert.throws(() => limitBands('100;#f00;0;#00f'), /下限不能大于上限/)
})

test('渐变偏移按值域换算，越限侧用对应颜色', () => {
  const stops = limitGradientStops('0;#f00;100;#00f', { min: -50, max: 150 }, 'gray', 2)
  // 顶部（高值）为上限色，底部（低值）为下限色，中间为线色；偏移单调不减。
  assert.equal(stops[0].offset, 0)
  assert.equal(stops[0].color, '#00f')
  assert.equal(stops[stops.length - 1].color, '#f00')
  let previous = -1
  for (const stop of stops) {
    assert.ok(stop.offset >= previous, '偏移必须单调不减')
    assert.ok(stop.offset >= 0 && stop.offset <= 1)
    previous = stop.offset
  }
  const gray = stops.find((stop) => stop.color === 'gray')
  assert.ok(gray.offset > 0.2 && gray.offset < 0.3)
})

test('无越限时渐变退化为单一线色', () => {
  assert.deepEqual(limitGradientStops('', { min: 0, max: 10 }, 'gray'), [{ offset: 0, color: 'gray' }])
  assert.throws(() => limitGradientStops('', { min: 5, max: 5 }, 'gray'), /不能相同/)
  assert.throws(() => limitGradientStops('', {}), /值域必须是/)
})

test('ReChart 命令校验：图型、载荷与未实现命令号', () => {
  const chart = normalizeRechartCommand({ type: 10, chartType: 'surface_3d' })
  assert.equal(chart.chartType, 'SURFACE_3D')
  assert.equal(chart.module, 'My3dSurface')
  assert.throws(() => normalizeRechartCommand({ type: 10, chartType: 'radar' }), /未知图型/)
  assert.equal(normalizeRechartCommand({ type: 5, datasets: [] }).datasets.length, 0)
  assert.throws(() => normalizeRechartCommand({ type: 5 }), /必须是数组/)
  assert.throws(() => normalizeRechartCommand({ type: 77 }), /未知 ReChart 命令/)
  // 原实现 switch 未处理的命令号显式标记为不支持。
  assert.equal(normalizeRechartCommand({ type: 9 }).supported, false)
})

test('SET_ALL_OPTIONS 无 options 即为复位', () => {
  const reset = normalizeRechartCommand({ type: 14 })
  assert.equal(reset.reset, true)
  assert.equal(reset.options, null)
  const options = normalizeRechartCommand({ type: 14, options: { scales: {} } })
  assert.equal(options.reset, false)
  assert.deepEqual(options.options, { scales: {} })
})
