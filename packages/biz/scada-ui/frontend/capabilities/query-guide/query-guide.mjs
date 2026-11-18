// 内置 SQL 查询向导的纯逻辑：把可视化选择映射为 SQL 片段。
// 白皮书 §5.7.11「提供查询向导，通过可视化的配置画面，辅助生成所需 SQL 语句」。
// 只生成只读 SELECT，且表/列来自本仓库已实现的查询能力，不接受任意标识符。

/** 可查询的数据类别：每一项对应一个真实的聚合表/端点。 */
export const QUERY_CATEGORIES = [
  { value: 'latest', table: 'iot_aggregate_latest', label: '实时数据', timeColumn: null },
  {
    value: 'history',
    table: 'iot_aggregate_telemetry',
    label: '历史数据',
    timeColumn: 'sampled_at'
  },
  {
    value: 'statistics',
    table: 'iot_aggregate_telemetry',
    label: '统计数据',
    timeColumn: 'sampled_at'
  },
  {
    value: 'buckets',
    table: 'iot_aggregate_telemetry',
    label: '分桶统计',
    timeColumn: 'sampled_at'
  },
  { value: 'alarms', table: 'iot_fault_alarm', label: '告警记录', timeColumn: 'alarm_time' },
  { value: 'events', table: 'iot_observed_event', label: '事件记录', timeColumn: 'received_at' }
]

const METRIC_COLUMNS = ['identifier', 'property_id', 'value', 'quality', 'sampled_at']
const EVENT_COLUMNS = [
  'id',
  'received_at',
  'source_time',
  'interaction_key',
  'source',
  'configuration_revision',
  'data'
]
const ALARM_COLUMNS = [
  'id',
  'alarm_time',
  'recover_time',
  'metric_code',
  'metric_name',
  'alarm_level',
  'alarm_type',
  'alarm_content',
  'process_status',
  'device_id'
]

export function categoryOf(value) {
  return QUERY_CATEGORIES.find((item) => item.value === value) ?? QUERY_CATEGORIES[0]
}

/** 标识符仅允许安全字符，防止把用户输入拼成 SQL 关键字。 */
export function safeIdentifier(value) {
  const text = String(value ?? '').trim()
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(text) ? text : ''
}

/** 数值 ID：仅允许纯数字，用于设备/属性这类整数主键。 */
export function numericId(value) {
  const text = String(value ?? '').trim()
  return /^[0-9]+$/.test(text) ? text : ''
}

function quoteLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

function timeRange(from, to) {
  const clauses = []
  if (from) clauses.push(`sampled_at >= ${quoteLiteral(from)}`)
  if (to) clauses.push(`sampled_at < ${quoteLiteral(to)}`)
  return clauses
}

/**
 * 生成预览 SQL。参数为可视化选择项；无法安全表达的部分直接省略，不猜测。
 * 返回的 SQL 可直接在支持这些表的只读库上执行。
 */
export function buildQuerySql(options = {}) {
  const category = categoryOf(options.category)
  const table = category.table
  const isAlarm = category.value === 'alarms'
  const isEvent = category.value === 'events'
  const columns = isAlarm ? ALARM_COLUMNS : isEvent ? EVENT_COLUMNS : METRIC_COLUMNS
  const timeColumn = category.timeColumn
  const where = []

  const property = numericId(options.propertyId)
  if (!isAlarm && property) where.push(`property_id = ${property}`)
  if (isEvent) {
    const after = numericId(options.after)
    if (after) where.push(`id > ${after}`)
  }
  if (isAlarm) {
    const level = safeIdentifier(options.level)
    if (level) where.push(`alarm_level = ${quoteLiteral(level)}`)
    const metric = String(options.metric ?? '').trim()
    if (metric)
      where.push(
        `(metric_code LIKE ${quoteLiteral('%' + metric + '%')} OR metric_name LIKE ${quoteLiteral('%' + metric + '%')})`
      )
  }
  if (timeColumn && options.from) where.push(`${timeColumn} >= ${quoteLiteral(options.from)}`)
  if (timeColumn && options.to) where.push(`${timeColumn} < ${quoteLiteral(options.to)}`)

  const select = [...columns]
  if (category.value === 'statistics') {
    const numeric =
      "CASE WHEN jsonb_typeof(value)='number' THEN (value #>> '{}')::double precision END"
    return `SELECT identifier,\n       count(${numeric}) AS counted,\n       min(${numeric}) AS min_value,\n       max(${numeric}) AS max_value,\n       avg(${numeric}) AS avg_value\n  FROM ${table}${whereSql(where)}\n GROUP BY identifier\n ORDER BY identifier`
  }
  if (category.value === 'buckets') {
    const step = Math.max(1, Math.floor(Number(options.bucketSeconds) || 60)) * 1000
    const start = quoteLiteral(options.from ?? new Date().toISOString())
    const numeric =
      "CASE WHEN jsonb_typeof(value)='number' THEN (value #>> '{}')::double precision END"
    return `SELECT identifier,\n       ((extract(epoch from sampled_at) * 1000 - extract(epoch from ${start}) * 1000) / ${step}) * ${step}\n         + extract(epoch from ${start}) * 1000 AS bucket_at,\n       count(${numeric}) AS counted,\n       min(${numeric}) AS min_value,\n       max(${numeric}) AS max_value,\n       avg(${numeric}) AS avg_value\n  FROM ${table}${whereSql(where)}\n GROUP BY identifier, bucket_at\n ORDER BY bucket_at`
  }
  const order = timeColumn ? `\n ORDER BY ${timeColumn} DESC` : '\n ORDER BY identifier'
  const limit = Math.min(Math.max(Math.floor(Number(options.limit) || 200), 1), 1000)
  return `SELECT ${select.join(', ')}\n  FROM ${table}${whereSql(where)}${order}\n LIMIT ${limit}`
}

function whereSql(clauses) {
  return clauses.length ? `\n WHERE ${clauses.join('\n   AND ')}` : ''
}

/** 校验时间范围：非空且不超过 31 天（与后端一致）。 */
export function validateRange(from, to) {
  if (!from || !to) return null
  const start = new Date(from).getTime()
  const end = new Date(to).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return '时间范围无效'
  if (end - start > 31 * 24 * 3600 * 1000) return '查询范围须大于零且不超过 31 天'
  return null
}

/**
 * 生成可执行的请求（真实端点），这是向导的主产物；SQL 仅为等价预览。
 * 端点与后端 AlarmRecordController / IotAssemblyController 一致。
 */
export function buildQueryRequest(options = {}) {
  const category = categoryOf(options.category)
  const from = options.from || ''
  const to = options.to || ''
  const deviceId = numericId(options.deviceId)
  switch (category.value) {
    case 'latest':
      return { method: 'GET', path: '/iot/device/assembly/latest', query: { id: deviceId } }
    case 'history':
      return {
        method: 'GET',
        path: '/iot/device/assembly/history',
        query: { id: deviceId, from, to, limit: String(clamp(options.limit, 1, 1000, 200)) }
      }
    case 'statistics':
      return {
        method: 'GET',
        path: '/iot/device/assembly/statistics',
        query: { id: deviceId, from, to }
      }
    case 'buckets':
      return {
        method: 'GET',
        path: '/iot/device/assembly/statistics/buckets',
        query: {
          id: deviceId,
          propertyId: numericId(options.propertyId),
          from,
          to,
          bucketMillis: String(clamp(options.bucketSeconds, 1, 86400, 60) * 1000)
        }
      }
    case 'events':
      return {
        method: 'GET',
        path: '/iot/device/assembly/events',
        query: { id: deviceId, after: numericId(options.after) }
      }
    case 'alarms':
    default: {
      const query = { from, to }
      if (deviceId) query.deviceId = deviceId
      if (safeIdentifier(options.level)) query.level = safeIdentifier(options.level)
      if (String(options.metric ?? '').trim()) query.metric = String(options.metric).trim()
      query.pageNo = '1'
      query.pageSize = String(clamp(options.limit, 1, 200, 20))
      return { method: 'GET', path: '/iot/fault-alarm/report/records', query }
    }
  }
}

function clamp(value, min, max, fallback) {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(n, min), max)
}
