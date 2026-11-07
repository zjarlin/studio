import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alarmThresholds,
  buildSeries,
  buildSeriesMap,
  combinedValueDomain,
  cursorPoint,
  downsample,
  formatTime,
  linePath,
  lineStyleDash,
  nextFrame,
  numericValue,
  playbackInterval,
  playbackTimeline,
  resolveEngineeringDomain,
  resolveValueDomain,
  seriesColor,
  seriesKeys,
  statistics,
  timeDomain,
  toCsv,
  toWideCsv,
  valueDomain, pointAlarmLines, pointEngineeringDomain, pointVariable, pointVariables } from './trend.mjs'

const observation = (id, key, value, iso, quality = 'GOOD') => ({
  id,
  sampledAt: iso,
  sample: { key, value, quality }
})

test('数值转换只接受有限数值、布尔与纯数字字符串', () => {
  assert.equal(numericValue(12.5), 12.5)
  assert.equal(numericValue('12.5'), 12.5)
  assert.equal(numericValue(true), 1)
  assert.equal(numericValue(false), 0)
  assert.equal(numericValue('  '), null)
  assert.equal(numericValue('运行'), null)
  assert.equal(numericValue(Number.POSITIVE_INFINITY), null)
  assert.equal(numericValue({ v: 1 }), null)
  assert.equal(numericValue(null), null)
})

test('buildSeries 只取目标属性并按时间升序，保留空值断点', () => {
  const observations = [
    observation('b', 'pressure', 0.4, '2026-10-08T10:00:02Z'),
    observation('x', 'temperature', 30, '2026-10-08T10:00:01Z'),
    observation('a', 'pressure', 0.2, '2026-10-08T10:00:01Z'),
    observation('c', 'pressure', '异常', '2026-10-08T10:00:03Z')
  ]
  const series = buildSeries(observations, 'pressure')
  assert.deepEqual(
    series.map((point) => point.id),
    ['a', 'b', 'c']
  )
  assert.deepEqual(
    series.map((point) => point.v),
    [0.2, 0.4, null]
  )
  // 其它属性不进入目标序列。
  assert.equal(
    series.some((point) => point.id === 'x'),
    false
  )
})

test('seriesKeys 保持首次出现顺序并去重', () => {
  const keys = seriesKeys([
    observation('a', 'temperature', 1, '2026-10-08T10:00:01Z'),
    observation('b', 'pressure', 2, '2026-10-08T10:00:02Z'),
    observation('c', 'temperature', 3, '2026-10-08T10:00:03Z')
  ])
  assert.deepEqual(keys, ['temperature', 'pressure'])
  assert.deepEqual(seriesKeys([]), [])
})

test('timeDomain 优先使用请求区间，其次数据范围，单点区间自动展开', () => {
  const points = buildSeries(
    [
      observation('a', 'p', 1, '2026-10-08T10:00:00Z'),
      observation('b', 'p', 2, '2026-10-08T11:00:00Z')
    ],
    'p'
  )
  assert.deepEqual(timeDomain(points, { from: 5, to: 10 }), { from: 5, to: 10 })
  const domain = timeDomain(points)
  assert.equal(domain.to - domain.from, 3600_000)
  const single = buildSeries([observation('a', 'p', 1, '2026-10-08T10:00:00Z')], 'p')
  const singleDomain = timeDomain(single)
  assert.equal(singleDomain.to - singleDomain.from, 1000)
})

test('valueDomain 忽略空值，常量自动加边距，空数据回退', () => {
  const points = [
    { t: 1, v: 5 },
    { t: 2, v: null },
    { t: 3, v: 9 }
  ]
  assert.deepEqual(valueDomain(points), { min: 5, max: 9 })
  assert.deepEqual(
    valueDomain([
      { t: 1, v: 5 },
      { t: 2, v: 5 }
    ]),
    { min: 4, max: 6 }
  )
  assert.deepEqual(valueDomain([{ t: 1, v: null }], { min: -1, max: 1 }), { min: -1, max: 1 })
})

test('downsample 保留极值且控制输出规模', () => {
  const points = []
  for (let i = 0; i < 1000; i += 1) {
    // 在中段制造一个尖峰，验证降采样不丢极值。
    points.push({ id: String(i), t: i, v: i === 500 ? 999 : Math.sin(i / 20) })
  }
  const sampled = downsample(points, 200)
  assert.ok(sampled.length <= 210, `expected <= 210, got ${sampled.length}`)
  assert.ok(
    sampled.some((point) => point.v === 999),
    '尖峰应被保留'
  )
  assert.deepEqual(downsample(points.slice(0, 5), 200).length, 5)
})

test('linePath 在空值处断开并生成多段路径', () => {
  const points = [
    { t: 0, v: 1 },
    { t: 1, v: 2 },
    { t: 2, v: null },
    { t: 3, v: 3 },
    { t: 4, v: 4 }
  ]
  const path = linePath(points, {
    domain: { from: 0, to: 4 },
    values: { min: 1, max: 4 },
    width: 100,
    height: 100
  })
  assert.equal(path.split('M').length - 1, 2)
  assert.match(path, /^M/)
})

test('cursorPoint 返回时间上最近的观测', () => {
  const points = [
    { t: 100, v: 1 },
    { t: 200, v: 2 },
    { t: 300, v: 3 }
  ]
  assert.equal(cursorPoint(points, 190).v, 2)
  assert.equal(cursorPoint(points, 260).v, 3)
  assert.equal(cursorPoint([], 190), null)
})

test('playbackTimeline 覆盖窗口且含末端，playbackInterval 限制最小值', () => {
  const timeline = playbackTimeline({ from: 0, to: 5000 }, 1000)
  assert.deepEqual(timeline, [0, 1000, 2000, 3000, 4000, 5000])
  assert.equal(playbackInterval(1), 1000)
  assert.equal(playbackInterval(2), 500)
  assert.equal(playbackInterval(100), 50)
  assert.equal(playbackInterval(0), 1000)
})

test('nextFrame 推进并在末端结束，反向不小于零', () => {
  assert.deepEqual(nextFrame(0, 5), { index: 1, ended: false })
  assert.deepEqual(nextFrame(3, 5), { index: 4, ended: true })
  assert.deepEqual(nextFrame(4, 5), { index: 4, ended: true })
  assert.deepEqual(nextFrame(0, 5, -1), { index: 0, ended: false })
  assert.deepEqual(nextFrame(0, 0), { index: 0, ended: true })
})

test('formatTime 使用 24 小时制并处理非法时间', () => {
  const t = new Date('2026-10-08T09:05:07').getTime()
  assert.equal(formatTime(t), '09:05')
  assert.equal(formatTime(t, true), '09:05:07')
  assert.equal(formatTime(Number.NaN), '—')
})

test('statistics 忽略空值并给出末值，空序列返回空结果', () => {
  const points = [
    { t: 100, v: 5, sampledAt: '2026-10-08T10:00:00Z' },
    { t: 200, v: null, sampledAt: '2026-10-08T10:00:01Z' },
    { t: 300, v: 1, sampledAt: '2026-10-08T10:00:02Z' },
    { t: 400, v: 9, sampledAt: '2026-10-08T10:00:03Z' }
  ]
  const stats = statistics(points)
  assert.equal(stats.count, 3)
  assert.equal(stats.min, 1)
  assert.equal(stats.max, 9)
  assert.equal(stats.average, 5)
  assert.equal(stats.last.v, 9)
  assert.equal(stats.last.t, 400)
  assert.deepEqual(statistics([]), {
    count: 0,
    min: null,
    max: null,
    average: null,
    last: null
  })
})

test('toCsv 跳过空值并转义含逗号的品质', () => {
  const points = [
    { t: 100, v: 1.5, quality: 'OK', sampledAt: '2026-10-08T10:00:00Z' },
    { t: 200, v: null, quality: 'BAD', sampledAt: '2026-10-08T10:00:01Z' },
    { t: 300, v: 2, quality: 'A,B', sampledAt: '2026-10-08T10:00:02Z' }
  ]
  const csv = toCsv(points, 'pressure')
  const lines = csv.split('\n')
  assert.equal(lines[0], 'sampledAt,epochMillis,pressure,quality')
  assert.equal(lines[1], '2026-10-08T10:00:00Z,100,1.5,OK')
  assert.equal(lines.length, 3)
  assert.match(lines[2], /"A,B"/)
})

test('buildSeriesMap 为每个属性构建独立序列', () => {
  const observations = [
    observation('a', 'temperature', 30, '2026-10-08T10:00:01Z'),
    observation('b', 'pressure', 0.4, '2026-10-08T10:00:02Z'),
    observation('c', 'temperature', 31, '2026-10-08T10:00:03Z')
  ]
  const map = buildSeriesMap(observations, ['temperature', 'pressure'])
  assert.equal(map.temperature.length, 2)
  assert.equal(map.pressure.length, 1)
  assert.deepEqual(
    map.temperature.map((p) => p.v),
    [30, 31]
  )
})

test('combinedValueDomain 跨序列取共同量程，seriesColor 稳定循环', () => {
  const map = {
    a: [
      { t: 1, v: -5 },
      { t: 2, v: 3 }
    ],
    b: [
      { t: 1, v: 10 },
      { t: 2, v: null }
    ]
  }
  assert.deepEqual(combinedValueDomain(map), { min: -5, max: 10 })
  assert.deepEqual(combinedValueDomain({}, { min: 0, max: 1 }), { min: 0, max: 1 })
  assert.equal(seriesColor(0), seriesColor(0))
  assert.notEqual(seriesColor(0), seriesColor(1))
  assert.equal(seriesColor(0), seriesColor(SERIES_COLORS_LEN()))
})

function SERIES_COLORS_LEN() {
  // 调色板长度由实现决定；这里取一个足够大的索引验证循环，避免耦合具体颜色数量。
  return 8
}

test('toWideCsv 按采样时刻对齐多属性并留空缺测', () => {
  const observations = [
    observation('a', 'temp', 30, '2026-10-08T10:00:01Z'),
    observation('b', 'pressure', 0.4, '2026-10-08T10:00:01Z'),
    observation('c', 'temp', 31, '2026-10-08T10:00:02Z')
  ]
  const csv = toWideCsv(observations, ['temp', 'pressure'])
  const lines = csv.split('\n')
  assert.equal(lines[0], 'sampledAt,epochMillis,temp,pressure')
  assert.equal(lines[1].split(',').slice(2).join(','), '30,0.4')
  // 第二个时刻缺 pressure，应为空。
  assert.equal(lines[2].split(',').slice(2).join(','), '31,')
})

test('lineStyleDash 返回对应线型，未知线型退化为实线', () => {
  assert.deepEqual(lineStyleDash('solid'), [])
  assert.deepEqual(lineStyleDash('dashed'), [8, 4])
  assert.deepEqual(lineStyleDash('dotted'), [2, 4])
  assert.deepEqual(lineStyleDash('unknown'), [])
})

test('位号量程优先作为固定 y 轴，未配置时沿用自动量程', () => {
  const auto = { min: 3, max: 7 }
  assert.deepEqual(resolveEngineeringDomain(auto, { rangeMin: 0, rangeMax: 100 }), { min: 0, max: 100 })
  // 只配一端、反向或非数值都不生效，避免把错误配置画成空图。
  assert.deepEqual(resolveEngineeringDomain(auto, { rangeMin: 0 }), auto)
  assert.deepEqual(resolveEngineeringDomain(auto, { rangeMax: 100 }), auto)
  assert.deepEqual(resolveEngineeringDomain(auto, { rangeMin: 100, rangeMax: 0 }), auto)
  assert.deepEqual(resolveEngineeringDomain(auto, { rangeMin: Number.NaN, rangeMax: 100 }), auto)
  assert.deepEqual(resolveEngineeringDomain(auto, null), auto)
})

test('报警限阈值线只保留已配置的有限数值并保持高低顺序', () => {
  assert.deepEqual(alarmThresholds({ hihi: 100, hi: 90, lo: 10, lolo: 0 }), [
    { key: 'hihi', label: '高高限', value: 100 },
    { key: 'hi', label: '高限', value: 90 },
    { key: 'lo', label: '低限', value: 10 },
    { key: 'lolo', label: '低低限', value: 0 }
  ])
  assert.deepEqual(alarmThresholds({ hi: 90 }), [{ key: 'hi', label: '高限', value: 90 }])
  assert.deepEqual(alarmThresholds(null), [])
  assert.deepEqual(alarmThresholds({ hi: '很高', lo: null }), [])
})

test('resolveValueDomain 仅接受有效的用手动量程', () => {
  const auto = { min: 0, max: 10 }
  assert.deepEqual(resolveValueDomain(auto, { min: 2, max: 8 }), { min: 2, max: 8 })
  assert.deepEqual(resolveValueDomain(auto, { min: 8, max: 2 }), auto)
  assert.deepEqual(resolveValueDomain(auto, { min: null, max: 8 }), auto)
  assert.deepEqual(resolveValueDomain(auto, null), auto)
})

test('设备点位按设备与点位关联到项目位号，非设备来源不参与', () => {
  const index = pointVariables([
    { id: '1', code: 'tank_level', name: '水箱液位', kind: 'VARIABLE',
      content: { source: 'DEVICE', deviceId: 10, key: 'level', engineering: { rangeMin: 0, rangeMax: 100 }, alarm: { hi: 80 } } },
    { id: '2', code: 'internal', name: '内部位号', kind: 'VARIABLE', content: { source: 'INTERNAL', value: 1 } },
    { id: '3', code: 'noKey', name: '缺点位', kind: 'VARIABLE', content: { source: 'DEVICE', deviceId: 10 } },
    { id: '4', code: 'Scale', name: '函数', kind: 'FUNCTION', content: {} }
  ])
  assert.deepEqual(Object.keys(index), ['10\u0000level'])
  assert.equal(pointVariable(index, 10, 'level').code, 'tank_level')
  assert.equal(pointVariable(index, 10, 'other'), null)
  assert.equal(pointVariable(index, 11, 'level'), null)
  assert.equal(pointVariable(index, '', 'level'), null)
  assert.equal(pointVariable(undefined, 10, 'level'), null)
})

test('报警限阈值线只来自绑定位号的曲线', () => {
  const index = pointVariables([
    { id: '1', code: 'tank_level', name: '水箱液位', kind: 'VARIABLE',
      content: { source: 'DEVICE', deviceId: 10, key: 'level', alarm: { hi: 80, lo: 20 } } },
    { id: '2', code: 'pump', name: '泵', kind: 'VARIABLE', content: { source: 'DEVICE', deviceId: 10, key: 'state' } }
  ])
  const lines = pointAlarmLines(['level', 'state'], index, 10)
  assert.deepEqual(lines.map((line) => [line.key, line.label, line.value, line.variable]), [
    ['level', '高限', 80, 'tank_level'],
    ['level', '低限', 20, 'tank_level']
  ])
  // 没有位号或没有报警限时一条线都不画。
  assert.deepEqual(pointAlarmLines(['state'], index, 10), [])
  assert.deepEqual(pointAlarmLines(['level'], index, 99), [])
})

test('位号量程只在单曲线时固定纵轴，多曲线叠加仍自动缩放', () => {
  const index = pointVariables([
    { id: '1', code: 'tank_level', name: '水箱液位', kind: 'VARIABLE',
      content: { source: 'DEVICE', deviceId: 10, key: 'level', engineering: { rangeMin: 0, rangeMax: 100 } } }
  ])
  const auto = { min: 55, max: 62 }
  assert.deepEqual(pointEngineeringDomain(['level'], index, 10, auto), { min: 0, max: 100 })
  // 多曲线叠加时各自量程不同，固定其中一条会误导比较。
  assert.deepEqual(pointEngineeringDomain(['level', 'state'], index, 10, auto), auto)
  // 未配置量程、或曲线没有对应位号时沿用自动量程。
  assert.deepEqual(pointEngineeringDomain(['level'], pointVariables([]), 10, auto), auto)
  assert.deepEqual(pointEngineeringDomain([], index, 10, auto), auto)
})
