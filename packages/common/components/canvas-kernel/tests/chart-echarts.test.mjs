import test from 'node:test'
import assert from 'node:assert/strict'
import { chartEchartsOption } from '../frontend/template/chart-echarts.mjs'

const SERIES = [12, 18, 15, 24, 21, 30]
const CATEGORIES = [
  { label: 'A', value: 12 },
  { label: 'B', value: 20 },
  { label: 'C', value: 8 }
]
const CONTEXT = { width: 320, height: 180, state: 'idle', theme: 'dark' }

test('五种图表都生成对应的 ECharts series 类型', () => {
  const cases = [
    ['LINE', SERIES, 'line'],
    ['BAR', CATEGORIES, 'bar'],
    ['PIE', CATEGORIES, 'pie'],
    ['GAUGE', [42], 'gauge'],
    ['RADAR', CATEGORIES, 'radar']
  ]
  for (const [kind, data, type] of cases) {
    const option = chartEchartsOption({ kind, label: '趋势', decimals: 1 }, data, CONTEXT)
    assert.equal(option.series[0].type, type, `${kind} 系列类型`)
    // 导出源码包时要求骨架里不出现画布协议字段 kind（见 symbol-sfc-recipe 用例）。
    assert.equal('kind' in option, false, `${kind} 不应带 kind 字段`)
  }
})

test('未知类型与不足数据回退空态，绝不抛错', () => {
  const cases = [
    chartEchartsOption({ kind: 'UNKNOWN' }, SERIES, CONTEXT),
    chartEchartsOption({ kind: 'LINE' }, ['x', null, undefined], CONTEXT),
    chartEchartsOption({ kind: 'PIE' }, [], CONTEXT),
    chartEchartsOption({ kind: 'RADAR' }, [{ label: 'A', value: 1 }, { label: 'B', value: 2 }], CONTEXT),
    chartEchartsOption({ kind: 'GAUGE', min: 10, max: 0 }, [42], CONTEXT),
    chartEchartsOption(undefined, undefined, CONTEXT)
  ]
  for (const option of cases) {
    assert.equal(option.graphic[0].style.text, '--')
    assert.equal(option.series, undefined)
  }
})

test('运行数据覆盖示例数据，同一份声明换数据就重画', () => {
  const spec = { kind: 'LINE', label: '趋势', decimals: 1, data: [1, 2, 3] }
  const fallback = chartEchartsOption(spec, undefined, CONTEXT)
  const runtime = chartEchartsOption(spec, [9, 9], CONTEXT)
  assert.deepEqual(fallback.series[0].data, [1, 2, 3])
  assert.deepEqual(runtime.series[0].data, [9, 9])
})

test('状态色与主题映射到 ECharts 配色', () => {
  const idle = chartEchartsOption({ kind: 'LINE' }, SERIES, CONTEXT)
  const alarm = chartEchartsOption({ kind: 'LINE' }, SERIES, { ...CONTEXT, state: 'alarm' })
  assert.notEqual(idle.series[0].lineStyle.color, alarm.series[0].lineStyle.color)
  const light = chartEchartsOption({ kind: 'LINE' }, SERIES, { ...CONTEXT, theme: 'light' })
  assert.notEqual(light.xAxis.axisLabel.color, idle.xAxis.axisLabel.color)
  // 未知状态不能抛错，按默认态取色。
  assert.equal(chartEchartsOption({ kind: 'LINE' }, SERIES, { ...CONTEXT, state: 'bogus' }).series[0].type, 'line')
})

test('多序列折线按同一横轴对齐，并带图例', () => {
  const option = chartEchartsOption(
    {
      kind: 'LINE',
      decimals: 1,
      series: [
        { label: 'A', points: [{ x: 1, y: 2 }, { x: 2, y: 4 }] },
        { label: 'B', points: [{ x: 2, y: 5 }] }
      ]
    },
    undefined,
    CONTEXT
  )
  assert.deepEqual(option.xAxis.data, ['1', '2'])
  assert.deepEqual(option.series[0].data, [2, 4])
  assert.deepEqual(option.series[1].data, [null, 5])
  assert.equal(option.legend.show, true)
})

test('仪表盘夹取量程，小数位与单位进入显示', () => {
  const option = chartEchartsOption({ kind: 'GAUGE', min: 0, max: 100, decimals: 1, unit: 'MPa' }, [142], CONTEXT)
  const series = option.series[0]
  assert.equal(series.data[0].value, 100)
  assert.equal(series.data[0].name, 'MPa')
  assert.equal(series.detail.formatter(42.345), '42.3')
  assert.equal(option.tooltip.valueFormatter(12.345), '12.3MPa')
})

test('饼图过滤非正数并把合计放进环心', () => {
  const option = chartEchartsOption(
    { kind: 'PIE', decimals: 1 },
    [
      { label: '运行', value: 60 },
      { label: '停机', value: 25 },
      { label: '坏值', value: -5 }
    ],
    CONTEXT
  )
  assert.deepEqual(
    option.series[0].data.map((item) => item.name),
    ['运行', '停机']
  )
  assert.equal(option.graphic[0].style.text, '85.0')
})

test('雷达图未配最大值时按数据最大值定标，并带面积填充', () => {
  const option = chartEchartsOption({ kind: 'RADAR', decimals: 1 }, CATEGORIES, CONTEXT)
  assert.deepEqual(
    option.radar.indicator.map((item) => item.max),
    [20, 20, 20]
  )
  assert.ok(option.series[0].areaStyle.color)
})
