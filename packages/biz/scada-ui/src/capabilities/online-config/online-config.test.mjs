import assert from 'node:assert/strict'
import test from 'node:test'
import { CHANGE_OPERATIONS, CONFIG_ENTITIES, createOnlineConfig, validateBatch } from './online-config.mjs'

// 白皮书 §5.2.1 不间断运行：点/设备/脚本的增删改在线生效，秒级完成，服务不中断。

/** 用可控时钟创建管理器，便于精确断言生效窗口。 */
function withClock(options = {}) {
  let now = 0
  const manager = createOnlineConfig({ effectiveWindowMillis: 1000, clock: () => now, ...options })
  return { manager, tick: (delta) => (now += delta), setNow: (value) => (now = value) }
}

test('配置实体覆盖点、设备、脚本，操作覆盖增删改', () => {
  assert.deepEqual([...CONFIG_ENTITIES].sort(), ['device', 'point', 'script'])
  assert.deepEqual([...CHANGE_OPERATIONS].sort(), ['create', 'delete', 'update'])
})

test('提交变更在生效窗口内不立即生效，到达截止时间才应用', () => {
  const { manager, setNow } = withClock()
  manager.submit('point', 'P101', 'create', { scale: 1 })
  setNow(999)
  assert.deepEqual(manager.applyDue(999), [])
  assert.equal(manager.hasPending(), true)
  setNow(1000)
  const applied = manager.applyDue(1000)
  assert.equal(applied.length, 1)
  assert.equal(applied[0].operation, 'create')
  assert.equal(manager.hasPending(), false)
})

test('在线变更无需重启主服务：服务可用性始终为真', () => {
  const { manager, setNow } = withClock()
  manager.submit('device', 'D1', 'create', { product: 1 })
  setNow(1000)
  manager.applyDue(1000)
  const availability = manager.availability()
  assert.equal(availability.collection, true)
  assert.equal(availability.client, true)
  assert.equal(availability.external, true)
  assert.equal(availability.serviceRestarts, 0)
})

test('修订随变更递增，运行时组件据修订判断是否重载', () => {
  const { manager, setNow } = withClock()
  manager.submit('point', 'P101', 'create', { scale: 1 })
  setNow(1000)
  manager.applyDue(1000)
  const watched = manager.revisions()
  assert.equal(watched['point:P101'], 1)
  // 无新变更时不需重载。
  assert.equal(manager.changedSince(watched).changed, false)
  // 修改该点 → 修订变化 → 需重载。
  manager.submit('point', 'P101', 'update', { scale: 2 })
  setNow(2000)
  manager.applyDue(2000)
  const after = manager.changedSince(watched)
  assert.equal(after.changed, true)
  assert.equal(after.revisions['point:P101'], 2)
})

test('删除实体推进修订并标记 deleted', () => {
  const { manager, setNow } = withClock()
  manager.submit('script', 'S1', 'create', 'code v1')
  setNow(1000)
  manager.applyDue(1000)
  manager.submit('script', 'S1', 'delete')
  setNow(2000)
  manager.applyDue(2000)
  const view = manager.config('script', 'S1')
  assert.equal(view.deleted, true)
  assert.equal(view.revision, 2)
})

test('未注册配置返回不存在的视图', () => {
  const { manager } = withClock()
  const view = manager.config('point', 'none')
  assert.equal(view.exists, false)
  assert.equal(view.revision, 0)
})

test('逾期检查：超过截止时间仍未生效的变更被列出', () => {
  const { manager, setNow } = withClock()
  manager.submit('point', 'P1', 'create')
  // 人为制造逾期：不应用就检查。
  assert.equal(manager.overdue(1001).length, 1)
  manager.applyDue(1001)
  assert.equal(manager.overdue(5000).length, 0)
})

test('提交与批校验拒绝未知实体、未知操作与重复项', () => {
  const { manager } = withClock()
  assert.throws(() => manager.submit('nope', 'x', 'create'), /未知配置实体/)
  assert.throws(() => manager.submit('point', 'x', 'nope'), /未知变更操作/)
  assert.throws(() => manager.submit('point', '', 'create'), /缺少配置标识/)
  assert.equal(
    validateBatch([
      { entity: 'point', id: 'P1', operation: 'create' },
      { entity: 'device', id: 'D1', operation: 'update' }
    ]),
    true
  )
  assert.throws(
    () =>
      validateBatch([
        { entity: 'point', id: 'P1', operation: 'create' },
        { entity: 'point', id: 'P1', operation: 'create' }
      ]),
    /同一批内重复变更/
  )
})

test('创建时校验生效时限', () => {
  assert.throws(() => createOnlineConfig({ effectiveWindowMillis: 0 }), /生效时限/)
})

test('综合场景：一批点/设备/脚本的增改在线生效且全程无重启', () => {
  const { manager, setNow } = withClock()
  validateBatch([
    { entity: 'point', id: 'P101', operation: 'create' },
    { entity: 'device', id: 'D1', operation: 'create' },
    { entity: 'script', id: 'S1', operation: 'update' }
  ])
  manager.submit('point', 'P101', 'create', 1)
  manager.submit('device', 'D1', 'create', 2)
  manager.submit('script', 'S1', 'update', 3)
  // 秒级窗口内全部生效。
  setNow(1000)
  const applied = manager.applyDue(1000)
  assert.equal(applied.length, 3)
  assert.equal(manager.status().applied, 3)
  // 采集/客户端/对外服务不中断，主服务未重启。
  const availability = manager.availability()
  assert.ok(availability.collection && availability.client && availability.external)
  assert.equal(availability.serviceRestarts, 0)
})
