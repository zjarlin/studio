import assert from 'node:assert/strict'
import test from 'node:test'
import { NODE_ROLES, REPLICATION_STREAMS, createHotStandby } from './hot-standby.mjs'

// 白皮书 §5.4.1 系统冗余：双机热备，主库同步到热备，主库宕机热备立即接管，恢复后补齐断线数据。

/** 建一对主备，主库提交后热备应用，模拟实时同步。 */
function pair(options = {}) {
  const primary = createHotStandby({ nodeId: 'p', role: NODE_ROLES.PRIMARY, heartbeatTimeout: 1000 })
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000, ...options })
  return { primary, standby }
}

test('数据流覆盖实时、历史、统计、报警与操作事件', () => {
  assert.deepEqual([...REPLICATION_STREAMS].sort(), ['alarm', 'event', 'history', 'realtime', 'statistics'])
})

test('创建时校验节点标识与心跳超时', () => {
  assert.throws(() => createHotStandby({ nodeId: '' }), /缺少标识/)
  assert.throws(() => createHotStandby({ nodeId: 'x', heartbeatTimeout: 0 }), /心跳超时/)
})

test('只有主库能提交、只有热备能应用，且水位单调不回退', () => {
  const { primary, standby } = pair()
  assert.equal(primary.commit('history', 1), 1)
  assert.equal(primary.commit('history', 3), 3)
  assert.equal(primary.commit('history', 2), 3) // 不回退
  assert.throws(() => standby.commit('history', 1), /只有主库/)
  assert.equal(standby.apply('history', 1), 1)
  assert.throws(() => primary.apply('history', 1), /只有热备/)
  assert.throws(() => primary.commit('nope', 1), /未知复制数据流/)
})

test('实时同步：主库提交后热备应用，各流追平', () => {
  const { primary, standby } = pair()
  for (const stream of REPLICATION_STREAMS) {
    const seq = primary.commit(stream, 10)
    standby.apply(stream, seq)
  }
  assert.equal(standby.inSync(), true)
  assert.deepEqual(standby.status().lag, [0, 0, 0, 0, 0])
})

test('主库心跳正常时不接管', () => {
  const { standby } = pair()
  standby.heartbeat(NODE_ROLES.PRIMARY, 1000)
  const result = standby.takeover(1500)
  assert.equal(result.elected, false)
  assert.equal(standby.role(), NODE_ROLES.STANDBY)
})

test('主库失联超过心跳超时，热备立即接管', () => {
  const { standby } = pair()
  standby.heartbeat(NODE_ROLES.PRIMARY, 1000)
  const health = standby.primaryHealthy(2500)
  assert.equal(health.offline, true)
  const result = standby.takeover(2500)
  assert.equal(result.elected, true)
  assert.equal(standby.role(), NODE_ROLES.PRIMARY)
  assert.equal(result.since, 1000)
})

test('主库从未心跳也视为失联，可接管', () => {
  const { standby } = pair()
  assert.equal(standby.primaryHealthy(100).offline, true)
  assert.equal(standby.takeover(100).elected, true)
})

test('主库失联后热备有滞后时，补齐计划列出缺口数据流', () => {
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000 })
  // 复制到 history=6，但只应用了 3，形成滞后 3。
  standby.apply('history', 3)
  standby.apply('history', 6)
  // 回退应用水位以模拟滞后：重新构造一个只应用 3 的热备。
  const lagged = createHotStandby({ nodeId: 's2', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000 })
  lagged.apply('history', 3)
  // 主库失联 → 接管 → 形成断线窗口
  lagged.heartbeat(NODE_ROLES.PRIMARY, 1000)
  assert.equal(lagged.takeover(2500).elected, true)
  const plan = lagged.catchUpPlan(3000)
  assert.equal(plan.window, 2000)
  lagged.completeCatchUp()
  assert.equal(lagged.status().disconnectedSince, null)
  assert.equal(standby.inSync(), true)
})

test('catchUpPlan 列出有缺口的数据流及缺失条数', () => {
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000 })
  // 主库通告历史流已提交到 10，但热备只应用到 7（滞后 3）；实时流通告并应用 4，无滞后。
  standby.notice('history', 10)
  standby.apply('history', 7)
  standby.notice('realtime', 4)
  standby.apply('realtime', 4)
  assert.equal(standby.inSync(), false)
  assert.deepEqual(standby.status().lag.slice(0, 2), [0, 3])
  standby.heartbeat(NODE_ROLES.PRIMARY, 100)
  assert.equal(standby.takeover(2000).elected, true)
  const plan = standby.catchUpPlan(1200)
  assert.equal(plan.window, 1100)
  assert.deepEqual(plan.streams, [{ stream: 'history', applied: 7, committed: 10, missing: 3 }])
})

test('catchUpPlan 无断开时为空', () => {
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY })
  assert.deepEqual(standby.catchUpPlan(1000), { streams: [], window: 0 })
})

test('补齐窗口受 catchUpWindow 上限约束', () => {
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000, catchUpWindow: 5000 })
  standby.heartbeat(NODE_ROLES.PRIMARY, 1000)
  standby.takeover(2500)
  const plan = standby.catchUpPlan(100000)
  assert.equal(plan.window, 5000)
})

test('综合场景：主库宕机 → 热备接管 → 主库恢复补齐', () => {
  const primary = createHotStandby({ nodeId: 'p', role: NODE_ROLES.PRIMARY })
  const standby = createHotStandby({ nodeId: 's', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000 })
  // 正常运行，五个数据流全部追平。
  for (const stream of REPLICATION_STREAMS) {
    const seq = primary.commit(stream, 7)
    standby.apply(stream, seq)
  }
  assert.equal(standby.inSync(), true)
  // 主库心跳停止，达到超时即接管（1 秒边界）。
  standby.heartbeat(NODE_ROLES.PRIMARY, 5000)
  assert.equal(standby.takeover(6000).elected, true)
  assert.equal(standby.role(), NODE_ROLES.PRIMARY)
  // 主库恢复，补齐断线期间数据后重归同步；断线窗口自主库最后一次心跳起算。
  const plan = standby.catchUpPlan(7000)
  assert.equal(plan.window, 2000)
  standby.completeCatchUp()
  assert.equal(standby.inSync(), true)
})
