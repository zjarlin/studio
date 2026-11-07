import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COMM_TYPES,
  CONNECTIONS,
  SCRIPT_SCOPES,
  TRIGGER_KINDS,
  buildConnection,
  buildQuery,
  evaluateTrigger,
  evaluateTriggers,
  validateCommType
} from './rdb-access.mjs'

// 白皮书 §5.5.4 关系库交互：连接方式、通讯类型、作用域与作用时机。

test('连接方式覆盖 ODBC 与五种专有连接', () => {
  assert.deepEqual(
    CONNECTIONS.map((item) => item.code).sort(),
    ['MYSQL', 'ODBC', 'ORACLE', 'POSTGRESQL', 'SQLITE', 'SQLSERVER']
  )
  assert.equal(CONNECTIONS.find((item) => item.code === 'MYSQL').defaultPort, 3306)
})

test('buildConnection 按数据库类型构建连接 URL', () => {
  assert.equal(buildConnection({ connection: 'mysql', database: 'monitor' }).url, 'jdbc:mysql://localhost:3306/monitor')
  assert.equal(buildConnection({ connection: 'postgresql', database: 'monitor', host: 'db' }).url, 'jdbc:postgresql://db:5432/monitor')
  assert.equal(buildConnection({ connection: 'sqlserver', database: 'monitor', host: 'db' }).url, 'jdbc:sqlserver://db:1433;databaseName=monitor')
  assert.equal(buildConnection({ connection: 'oracle', database: 'ORCL', host: 'db' }).url, 'jdbc:oracle:thin:@db:1521:ORCL')
  assert.equal(buildConnection({ connection: 'sqlite', database: '/data/monitor.db' }).url, 'jdbc:sqlite:/data/monitor.db')
  assert.equal(buildConnection({ connection: 'odbc', database: 'MonitorDSN' }).url, 'jdbc:odbc:MonitorDSN')
})

test('buildConnection 附加连接选项并校验参数', () => {
  const url = buildConnection({ connection: 'mysql', database: 'm', options: { useSSL: 'true', serverTimezone: 'UTC' } }).url
  assert.match(url, /useSSL=true/)
  assert.match(url, /serverTimezone=UTC/)
  assert.throws(() => buildConnection({ connection: 'mysql', database: '' }), /缺少数据库名/)
  assert.throws(() => buildConnection({ connection: 'nope', database: 'm' }), /未知连接方式/)
  assert.throws(() => buildConnection({ connection: 'mysql', database: 'm', port: 0 }), /端口不合法/)
})

test('通讯类型支持同步与异步', () => {
  assert.equal(validateCommType('sync'), COMM_TYPES.SYNC)
  assert.equal(validateCommType('ASYNC'), COMM_TYPES.ASYNC)
  assert.throws(() => validateCommType('nope'), /未知通讯类型/)
  assert.throws(() => validateCommType(''), /通讯类型缺失/)
})

test('buildQuery 组装交互请求，默认同步与数据库作用域', () => {
  const query = buildQuery({ sql: 'SELECT * FROM t' }, { connection: 'postgresql', database: 'monitor' })
  assert.equal(query.commType, COMM_TYPES.SYNC)
  assert.equal(query.scope, SCRIPT_SCOPES.DATABASE)
  assert.equal(query.sql, 'SELECT * FROM t')
})

test('buildQuery 在任意脚本作用域均可用', () => {
  for (const scope of Object.values(SCRIPT_SCOPES)) {
    const query = buildQuery({ sql: 'SELECT 1', scope }, { connection: 'sqlite', database: ':memory:' })
    assert.equal(query.scope, scope)
  }
  assert.throws(() => buildQuery({ sql: 'SELECT 1', scope: 'NOPE' }, { connection: 'sqlite', database: 'x' }), /未知脚本作用域/)
  assert.throws(() => buildQuery({ sql: '' }, { connection: 'sqlite', database: 'x' }), /缺少 SQL 语句/)
})

test('作用时机 once 只触发一次', () => {
  let state = {}
  const first = evaluateTrigger({ kind: 'once' }, state, { now: 10 })
  assert.equal(first.fire, true)
  state = first.state
  assert.equal(evaluateTrigger({ kind: 'once' }, state, { now: 20 }).fire, false)
})

test('作用时机 periodic 按周期触发', () => {
  const outcome = evaluateTrigger({ kind: 'periodic', intervalMillis: 100 }, {}, { now: 0 })
  assert.equal(outcome.fire, true)
  assert.equal(evaluateTrigger({ kind: 'periodic', intervalMillis: 100 }, outcome.state, { now: 50 }).fire, false)
  assert.equal(evaluateTrigger({ kind: 'periodic', intervalMillis: 100 }, outcome.state, { now: 100 }).fire, true)
  assert.throws(() => evaluateTrigger({ kind: 'periodic' }, {}), /周期触发需要正的周期毫秒/)
})

test('作用时机 conditional 仅在条件上升沿触发', () => {
  const rising = evaluateTrigger({ kind: 'conditional' }, {}, { conditionResult: true })
  assert.equal(rising.fire, true)
  // 条件持续为真不再触发
  assert.equal(evaluateTrigger({ kind: 'conditional' }, rising.state, { conditionResult: true }).fire, false)
  // 条件回落后再次上升 → 触发
  const fallen = evaluateTrigger({ kind: 'conditional' }, rising.state, { conditionResult: false })
  assert.equal(evaluateTrigger({ kind: 'conditional' }, fallen.state, { conditionResult: true }).fire, true)
})

test('作用时机 scheduled 按计划时间触发并推进下一次', () => {
  const at = 1000
  const due = evaluateTrigger({ kind: 'scheduled', atMillis: at }, {}, { now: 1000 })
  assert.equal(due.fire, true)
  // 下一次在 24 小时后
  assert.equal(evaluateTrigger({ kind: 'scheduled', atMillis: at }, due.state, { now: 1000 + 60 * 60 * 1000 }).fire, false)
  assert.equal(evaluateTrigger({ kind: 'scheduled', atMillis: at }, due.state, { now: at + 24 * 60 * 60 * 1000 }).fire, true)
  assert.throws(() => evaluateTrigger({ kind: 'scheduled' }, {}), /时间调度需要目标时间毫秒/)
})

test('未知作用时机报错', () => {
  assert.throws(() => evaluateTrigger({ kind: 'NOPE' }, {}), /未知作用时机/)
  assert.throws(() => evaluateTrigger({}, {}), /作用时机缺失/)
})

test('evaluateTriggers 批量评估并回传状态', () => {
  const triggers = [
    { kind: 'once' },
    { kind: 'periodic', intervalMillis: 100 },
    { kind: 'scheduled', atMillis: 5000 }
  ]
  const first = evaluateTriggers(triggers, {}, { now: 0 })
  assert.deepEqual(first.fired.map((item) => item.index), [0, 1]) // scheduled 未到
  const second = evaluateTriggers(triggers, first.states, { now: 100 })
  assert.deepEqual(second.fired.map((item) => item.index), [1]) // once 已触发
})

test('综合场景：连接 + 异步查询 + 条件触发时机', () => {
  const connection = buildConnection({ connection: 'oracle', database: 'ORCL', host: 'orcl' })
  const query = buildQuery({ sql: 'SELECT count(*) FROM alarms', commType: 'ASYNC', scope: SCRIPT_SCOPES.WINDOW }, { connection: 'oracle', database: 'ORCL', host: 'orcl' })
  assert.equal(query.commType, COMM_TYPES.ASYNC)
  assert.equal(connection.url, 'jdbc:oracle:thin:@orcl:1521:ORCL')
  // 越限时写关系库：条件上升沿触发一次
  const fired = evaluateTrigger({ kind: 'conditional', condition: 'level > 80' }, {}, { conditionResult: true })
  assert.equal(fired.fire, true)
})
