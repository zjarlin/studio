import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHART_STYLE,
  chartMarkup,
  formatValue,
  gaugeChart,
  lineChart,
  normalizePoints,
  pieChart,
  radarChart,
  seriesColor
} from './charts.mjs'

test('点数归一化丢弃非数值点并限制上限', () => {
  const points = normalizePoints([
    { x: 2, y: '3' },
    { x: 'bad', y: 1 },
    { x: 1, y: 2 },
    { x: 3, y: Number.NaN }
  ])
  assert.deepEqual(points, [
    { x: 1, y: 2 },
    { x: 2, y: 3 }
  ])
  const many = normalizePoints(Array.from({ length: 500 }, (_, index) => ({ x: index, y: index })), 100)
  assert.equal(many.length, 100)
  assert.equal(many[0].x, 0)
  assert.equal(many[99].x, 499)
})

test('折线图无数据时返回空态而不是零值曲线', () => {
  const empty = lineChart({ series: [] })
  assert.ok(empty.markup.includes('--'))
  assert.ok(!empty.markup.includes('<path data-series'))
  const drawn = lineChart({ series: [{ label: '液位', points: [{ x: 0, y: 1 }, { x: 10, y: 5 }] }] })
  assert.ok(drawn.markup.includes('data-series="液位"'))
  assert.ok(drawn.markup.includes('M '))
})

test('仪表未知值显示空态，已知值按量程投影', () => {
  assert.ok(gaugeChart({ value: undefined }).markup.includes('--'))
  const drawn = gaugeChart({ value: 42, min: 0, max: 100, unit: '%', label: '负荷' })
  assert.ok(drawn.markup.includes('42.0'))
  assert.ok(drawn.markup.includes('%'))
  assert.ok(gaugeChart({ value: 10, min: 5, max: 5 }).markup.includes('--'))
})

test('饼图全零或负值视为不可绘制', () => {
  assert.ok(pieChart({ slices: [] }).markup.includes('--'))
  assert.ok(pieChart({ slices: [{ label: 'a', value: 0 }] }).markup.includes('--'))
  const drawn = pieChart({ slices: [{ label: 'a', value: 3 }, { label: 'b', value: 7 }] })
  assert.ok(drawn.markup.includes('30%'))
  assert.ok(drawn.markup.includes('70%'))
})

test('雷达图少于三个轴时不绘制', () => {
  assert.ok(radarChart({ axes: [{ label: 'a', value: 1 }, { label: 'b', value: 1 }] }).markup.includes('--'))
  const drawn = radarChart({ axes: [{ label: 'a', value: 0.5 }, { label: 'b', value: 0.8 }, { label: 'c', value: 0.2 }] })
  assert.ok(drawn.markup.includes('<polygon'))
  assert.ok(drawn.markup.includes('a'))
})

test('未知图表类型与调色板边界保持稳定', () => {
  const unknown = chartMarkup('TREE', {})
  assert.equal(unknown.viewBox, '0 0 600 300')
  assert.equal(seriesColor(0), CHART_STYLE.palette[0])
  assert.equal(seriesColor(CHART_STYLE.palette.length), CHART_STYLE.palette[0])
  assert.equal(seriesColor(7, { palette: ['#fff'] }), '#fff')
  assert.equal(formatValue(Number.NaN), '--')
  assert.equal(formatValue(1.239, 2), '1.24')
})
