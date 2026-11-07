import assert from 'node:assert/strict'
import test from 'node:test'
import { levelPieOptions, metricBarOptions, trendLineOptions } from './alarm-charts.mjs'

test('metricBarOptions 按条数降序，用位号名称作为类目', () => {
  const opt = metricBarOptions([
    { metricCode: 'temp', metricName: '温度', total: 2 },
    { metricCode: 'flow', metricName: '流量', total: 5 },
    { metricCode: 'idle', metricName: '空闲', total: 0 }
  ])
  assert.deepEqual(opt.xAxis.data, ['流量', '温度'])
  assert.deepEqual(
    opt.series[0].data.map((d) => d.value),
    [5, 2]
  )
  assert.equal(opt.series[0].type, 'bar')
})

test('metricBarOptions 无名称时退回编码，空入参不报错', () => {
  const opt = metricBarOptions([{ metricCode: 'p1', total: 1 }])
  assert.deepEqual(opt.xAxis.data, ['p1'])
  assert.deepEqual(metricBarOptions([]).xAxis.data, [])
  assert.deepEqual(metricBarOptions(undefined).series[0].data, [])
})

test('levelPieOptions 统计级别占比并按标签本地化', () => {
  const rows = [{ level: 'SERIOUS' }, { level: 'SERIOUS' }, { level: 'NORMAL' }]
  const opt = levelPieOptions(rows, (lv) => (lv === 'SERIOUS' ? '严重' : '一般'))
  const data = opt.series[0].data
  assert.equal(data.length, 2)
  assert.deepEqual(data[0], {
    name: '严重',
    value: 2,
    itemStyle: { color: undefined }
  })
  assert.equal(opt.series[0].type, 'pie')
})

test('levelPieOptions 缺失级别归为 UNKNOWN', () => {
  const opt = levelPieOptions([{ level: null }], (lv) => lv)
  assert.equal(opt.series[0].data[0].name, 'UNKNOWN')
})

test('trendLineOptions 按时间升序并格式化刻度', () => {
  const opt = trendLineOptions(
    [
      { bucketAt: 2000, count: 3 },
      { bucketAt: 1000, count: 1 }
    ],
    (ms) => `T${ms}`
  )
  assert.deepEqual(opt.xAxis.data, ['T1000', 'T2000'])
  assert.deepEqual(opt.series[0].data, [1, 3])
  assert.equal(opt.series[0].type, 'line')
})
