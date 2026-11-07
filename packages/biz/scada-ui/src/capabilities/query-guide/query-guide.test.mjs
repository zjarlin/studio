import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildQueryRequest,
  buildQuerySql,
  categoryOf,
  QUERY_CATEGORIES,
  safeIdentifier,
  numericId,
  validateRange
} from './query-guide.mjs'

test('safeIdentifier 只接受安全标识符', () => {
  assert.equal(safeIdentifier('property_1'), 'property_1')
  assert.equal(safeIdentifier('  a.b  '), 'a.b')
  assert.equal(safeIdentifier('1abc'), '')
  assert.equal(safeIdentifier('a;drop table x'), '')
  assert.equal(safeIdentifier(''), '')
  assert.equal(safeIdentifier(null), '')
})

test('numericId 只接受纯数字主键', () => {
  assert.equal(numericId('1001'), '1001')
  assert.equal(numericId(' 42 '), '42')
  assert.equal(numericId('1abc'), '')
  assert.equal(numericId('a'), '')
  assert.equal(numericId(null), '')
})

test('buildQueryRequest 生成可执行请求，类别映射到真实端点', () => {
  const latest = buildQueryRequest({ category: 'latest', deviceId: '1001' })
  assert.equal(latest.path, '/iot/device/assembly/latest')
  assert.equal(latest.query.id, '1001')

  const history = buildQueryRequest({
    category: 'history',
    deviceId: '1001',
    from: 'A',
    to: 'B',
    limit: 50
  })
  assert.equal(history.path, '/iot/device/assembly/history')
  assert.equal(history.query.limit, '50')

  const buckets = buildQueryRequest({
    category: 'buckets',
    deviceId: '1',
    propertyId: 'p1',
    from: 'A',
    to: 'B',
    bucketSeconds: 300
  })
  assert.equal(buckets.path, '/iot/device/assembly/statistics/buckets')
  assert.equal(buckets.query.bucketMillis, '300000')

  const alarms = buildQueryRequest({
    category: 'alarms',
    from: 'A',
    to: 'B',
    level: 'SERIOUS',
    metric: '温度',
    limit: 10
  })
  assert.equal(alarms.path, '/iot/fault-alarm/report/records')
  assert.equal(alarms.query.level, 'SERIOUS')
  assert.equal(alarms.query.metric, '温度')
  assert.equal(alarms.query.pageSize, '10')
})

test('buildQueryRequest 夹取分页与分桶边界', () => {
  const big = buildQueryRequest({ category: 'alarms', limit: 9999 })
  assert.equal(big.query.pageSize, '200')
  const zero = buildQueryRequest({ category: 'history', limit: 0 })
  assert.equal(zero.query.limit, '1')
  const tiny = buildQueryRequest({ category: 'buckets', bucketSeconds: 0 })
  assert.equal(tiny.query.bucketMillis, '1000')
})

test('buildQueryRequest 支持事件记录类别（游标分页）', () => {
  const events = buildQueryRequest({ category: 'events', deviceId: '1001', after: '42' })
  assert.equal(events.path, '/iot/device/assembly/events')
  assert.equal(events.query.id, '1001')
  assert.equal(events.query.after, '42')
  // 非数字游标被忽略。
  assert.equal(buildQueryRequest({ category: 'events', after: 'x; drop' }).query.after, '')
})

test('buildQuerySql 对事件记录生成事件表查询（按时间倒序、游标过滤）', () => {
  const sql = buildQuerySql({ category: 'events', after: '42' })
  assert.match(sql, /FROM iot_observed_event/)
  assert.match(sql, /id > 42/)
  assert.match(sql, /ORDER BY received_at DESC/)
})

test('buildQuerySql 生成只读 SELECT 并转义引号', () => {
  const sql = buildQuerySql({
    category: 'alarms',
    from: '2026-01-01',
    to: '2026-01-02',
    metric: "O'Brien"
  })
  assert.match(sql, /^SELECT [\s\S]*?FROM iot_fault_alarm/)
  assert.match(sql, /alarm_time >= '2026-01-01'/)
  assert.match(sql, /metric_code LIKE '%O''Brien%'/)
  assert.ok(!/;\s*drop/i.test(sql))
})

test('buildQuerySql 统计与分桶生成聚合查询', () => {
  const stat = buildQuerySql({ category: 'statistics', from: 'A', to: 'B' })
  assert.match(stat, /GROUP BY identifier/)
  assert.match(stat, /avg_value/)
  const bucket = buildQuerySql({ category: 'buckets', from: 'A', to: 'B', bucketSeconds: 60 })
  assert.match(bucket, /bucket_at/)
  assert.match(bucket, /GROUP BY identifier, bucket_at/)
})

test('buildQuerySql 忽略不安全的 level 标识符', () => {
  const sql = buildQuerySql({ category: 'alarms', level: 'x; drop table y' })
  assert.ok(!/drop table/i.test(sql))
})

test('validateRange 校验范围与 31 天上限', () => {
  assert.equal(validateRange('', 'B'), null)
  assert.equal(validateRange('2026-01-02', '2026-01-01'), '时间范围无效')
  assert.match(validateRange('2026-01-01', '2026-03-15'), /31 天/)
  assert.equal(validateRange('2026-01-01', '2026-01-10'), null)
})

test('categoryOf 与类别清单稳定', () => {
  assert.equal(categoryOf('alarms').table, 'iot_fault_alarm')
  assert.equal(categoryOf('unknown').value, 'latest')
  assert.deepEqual(
    QUERY_CATEGORIES.map((c) => c.value),
    ['latest', 'history', 'statistics', 'buckets', 'alarms', 'events']
  )
  assert.equal(categoryOf('events').table, 'iot_observed_event')
})
