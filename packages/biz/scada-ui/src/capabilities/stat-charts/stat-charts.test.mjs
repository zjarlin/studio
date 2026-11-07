import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHART_KINDS,
  DEFAULT_STYLE,
  chartCatalog,
  gauge,
  histogram,
  pie,
  radar,
  render,
  resolveStyle
} from './stat-charts.mjs'

// 白皮书 §5.7.1 统计控件：直方图、饼图、圆形仪表、雷达图等，实时绘制并提供样式表。

test('统计控件目录覆盖直方图/饼图/圆形仪表/雷达图', () => {
  const kinds = chartCatalog().map((item) => item.kind)
  assert.deepEqual(kinds.sort(), ['GAUGE', 'HISTOGRAM', 'PIE', 'RADAR'])
  assert.ok(chartCatalog().every((item) => item.realtime))
})

test('直方图按分箱统计频数', () => {
  const result = histogram([1, 2, 2, 3, 3, 3], { bins: 3 })
  assert.equal(result.min, 1)
  assert.equal(result.max, 3)
  assert.equal(result.bins.reduce((sum, bin) => sum + bin.count, 0), 6)
  assert.deepEqual(result.bins.map((bin) => bin.count), [1, 2, 3])
})

test('直方图对恒定值用单箱避免除零', () => {
  const result = histogram([5, 5, 5])
  assert.equal(result.bins.length, 1)
  assert.equal(result.bins[0].count, 3)
})

test('直方图无有效值时错', () => {
  assert.throws(() => histogram([]), /至少需要一个数值/)
  assert.throws(() => histogram([Number.NaN]), /至少需要一个数值/)
})

test('饼图换算角度与百分比并配色', () => {
  const slices = pie([{ label: 'a', value: 1 }, { label: 'b', value: 3 }])
  assert.equal(slices[0].percent, 25)
  assert.equal(slices[1].percent, 75)
  assert.equal(slices[0].startAngle, 0)
  assert.equal(slices[0].endAngle, 90)
  assert.equal(slices[1].endAngle, 360)
  assert.equal(slices[0].color, DEFAULT_STYLE.palette[0])
  assert.equal(slices[1].color, DEFAULT_STYLE.palette[1])
})

test('饼图校验分段值与总和', () => {
  assert.throws(() => pie([]), /至少需要一个分段/)
  assert.throws(() => pie([{ label: 'a', value: -1 }]), /必须为非负数/)
  assert.throws(() => pie([{ label: 'a', value: 0 }]), /之和必须为正/)
  assert.throws(() => pie([{ value: 1 }]), /缺少标签/)
})

test('圆形仪表按量程换算角度并超量程夹取', () => {
  const mid = gauge({ min: 0, max: 100, value: 50 })
  assert.equal(mid.ratio, 0.5)
  assert.equal(mid.angle, 90)
  assert.equal(mid.clamped, false)
  const over = gauge({ min: 0, max: 100, value: 150 })
  assert.equal(over.value, 100)
  assert.equal(over.clamped, true)
})

test('圆形仪表按阈值分级配色', () => {
  const low = gauge({ min: 0, max: 100, value: 50, thresholds: [80, 90] })
  assert.equal(low.level, 0)
  const high = gauge({ min: 0, max: 100, value: 85, thresholds: [80, 90] })
  assert.equal(high.level, 1)
  const critical = gauge({ min: 0, max: 100, value: 95, thresholds: [80, 90] })
  assert.equal(critical.level, 2)
  assert.throws(() => gauge({ min: 100, max: 0 }), /max > min/)
})

test('雷达图归一化各维度并计算顶点', () => {
  const result = radar([
    { label: 'a', min: 0, max: 10, value: 5 },
    { label: 'b', min: 0, max: 10, value: 10 },
    { label: 'c', min: 0, max: 10, value: 0 }
  ], { radius: 100 })
  assert.equal(result.points.length, 3)
  assert.equal(result.points[0].ratio, 0.5)
  assert.equal(result.points[1].ratio, 1)
  assert.equal(result.points[2].ratio, 0)
  // 顶点从正上方开始
  assert.ok(Math.abs(result.points[0].x) < 1e-9)
  assert.ok(result.points[0].y < 0)
})

test('雷达图至少需要三个维度', () => {
  assert.throws(() => radar([{ label: 'a' }, { label: 'b' }]), /至少需要三个维度/)
  assert.throws(() => radar([{ label: 'a' }, { label: 'b' }, { label: 'c', min: 10, max: 0 }]), /量程非法/)
})

test('样式表以默认主题为底并可覆盖', () => {
  const style = resolveStyle({ palette: ['#111'], fontSize: 14 })
  assert.deepEqual(style.palette, ['#111'])
  assert.equal(style.fontSize, 14)
  assert.equal(style.background, DEFAULT_STYLE.background)
  assert.throws(() => resolveStyle({ palette: [] }), /调色板必须是非空数组/)
  assert.throws(() => resolveStyle({ background: '' }), /样式字段非法/)
  assert.throws(() => resolveStyle({ fontSize: 0 }), /字号必须为正数/)
})

test('实时绘制：用整段历史画直方图、用最新值画仪表', () => {
  const hist = render('histogram', { points: [{ v: 1 }, { v: 2 }, { v: 2 }, { v: 3 }] }, { bins: 2 })
  assert.equal(hist.kind, CHART_KINDS.HISTOGRAM)
  assert.ok(hist.data.bins.length === 2)
  // 仪表取最新值
  const instrument = render('gauge', { points: [{ v: 10 }, { v: 55 }] }, { min: 0, max: 100 })
  assert.equal(instrument.data.value, 55)
})

test('实时绘制校验控件类型', () => {
  assert.throws(() => render('NOPE', { points: [] }), /未知统计控件/)
})

test('综合场景：关联变量实时绘制四种统计控件', () => {
  const series = { key: 'temp', points: [{ v: 20 }, { v: 22 }, { v: 25 }, { v: 25 }, { v: 30 }] }
  const style = resolveStyle({ palette: ['#0af', '#0c0', '#f90'] })
  assert.equal(render('histogram', series, { bins: 3, style }).data.bins.length, 3)
  assert.equal(render('gauge', series, { min: 0, max: 50, thresholds: [28], style }).data.level, 1)
  assert.equal(render('pie', series, { slices: [{ label: 'ok', value: 8 }, { label: 'bad', value: 2 }], style }).data.length, 2)
  assert.equal(render('radar', series, { axes: [{ label: 'a', value: 5 }, { label: 'b', value: 8 }, { label: 'c', value: 2 }], style }).data.points.length, 3)
})
