import assert from 'node:assert/strict'
import test from 'node:test'
import { CONNECTION_METHODS, defineEndpoint, planConnection, selectMethod, validatePlan } from './cross-network.mjs'

// 白皮书 §5.4.2 跨网连接：无固定 IP、IP 不可见与强隔离环境下的连通手段。

test('defineEndpoint 校验标识并给出默认值', () => {
  const endpoint = defineEndpoint({ id: 'cloud' })
  assert.equal(endpoint.id, 'cloud')
  assert.equal(endpoint.fixedIp, false)
  assert.equal(endpoint.canListen, true)
  assert.throws(() => defineEndpoint({ id: '' }), /缺少标识/)
})

test('双方地址可见且可监听 → 直连', () => {
  const provider = { id: 'p', fixedIp: true }
  const consumer = { id: 'c', fixedIp: true }
  assert.equal(selectMethod(provider, consumer).method, CONNECTION_METHODS.DIRECT)
})

test('一端无固定 IP → 逆向连接', () => {
  assert.equal(
    selectMethod({ id: 'p', fixedIp: true }, { id: 'c', fixedIp: false }).method,
    CONNECTION_METHODS.REVERSE
  )
  assert.equal(
    selectMethod({ id: 'p', fixedIp: false }, { id: 'c', fixedIp: true }).method,
    CONNECTION_METHODS.REVERSE
  )
})

test('任一端处于强隔离环境 → 隔离穿透', () => {
  assert.equal(
    selectMethod({ id: 'p', fixedIp: true }, { id: 'c', isolated: true }).method,
    CONNECTION_METHODS.PASSTHROUGH
  )
})

test('直连：提供端监听，采集端拨号', () => {
  const plan = planConnection({ id: 'p', fixedIp: true }, { id: 'c', fixedIp: true })
  assert.equal(plan.method, CONNECTION_METHODS.DIRECT)
  assert.equal(plan.listener, 'p')
  assert.deepEqual(plan.dialer, ['c'])
  assert.equal(plan.channel, 'direct:p')
  assert.equal(validatePlan(plan), true)
})

test('逆向连接（只有采集端有 IP）：提供端外联到采集端', () => {
  const plan = planConnection({ id: 'p', fixedIp: false }, { id: 'c', fixedIp: true })
  assert.equal(plan.method, CONNECTION_METHODS.REVERSE)
  assert.equal(plan.listener, 'c')
  assert.deepEqual(plan.dialer, ['p'])
  assert.equal(validatePlan(plan), true)
})

test('逆向连接（只有提供端有 IP）：采集端外联到提供端', () => {
  const plan = planConnection({ id: 'p', fixedIp: true }, { id: 'c', fixedIp: false, behindNat: true })
  assert.equal(plan.method, CONNECTION_METHODS.REVERSE)
  assert.equal(plan.listener, 'p')
  assert.deepEqual(plan.dialer, ['c'])
})

test('双方都无固定 IP：各自外联到会合点，缺失会合点报错', () => {
  assert.throws(() => planConnection({ id: 'p', fixedIp: false }, { id: 'c', fixedIp: false }), /会合点/)
  const plan = planConnection({ id: 'p', fixedIp: false }, { id: 'c', fixedIp: false }, {
    rendezvous: { id: 'rendezvous' }
  })
  assert.equal(plan.method, CONNECTION_METHODS.REVERSE)
  assert.equal(plan.listener, 'rendezvous')
  assert.deepEqual(plan.dialer, ['p', 'c'])
  assert.equal(plan.relay, 'rendezvous')
  assert.equal(validatePlan(plan), true)
})

test('隔离穿透：双方均外联到中继，缺失中继报错', () => {
  assert.throws(() => planConnection({ id: 'p', isolated: true }, { id: 'c' }), /中继/)
  const plan = planConnection({ id: 'p', isolated: true }, { id: 'c', fixedIp: true }, {
    relay: { id: 'gateway' }
  })
  assert.equal(plan.method, CONNECTION_METHODS.PASSTHROUGH)
  assert.equal(plan.listener, null)
  assert.deepEqual(plan.dialer, ['p', 'c'])
  assert.equal(plan.relay, 'gateway')
  assert.equal(plan.channel, 'relay:gateway')
  assert.equal(validatePlan(plan), true)
})

test('validatePlan 拒绝自相矛盾的计划', () => {
  assert.throws(
    () => validatePlan({ method: CONNECTION_METHODS.DIRECT, listener: 'p', dialer: ['p'], relay: null }),
    /监听端不能同时是拨号端/
  )
  assert.throws(
    () => validatePlan({ method: CONNECTION_METHODS.PASSTHROUGH, listener: null, dialer: ['p'], relay: null }),
    /隔离穿透必须经中继/
  )
  assert.throws(
    () => validatePlan({ method: CONNECTION_METHODS.DIRECT, listener: null, dialer: ['c'], relay: null }),
    /直连必须一端监听/
  )
  assert.throws(
    () => validatePlan({ method: CONNECTION_METHODS.REVERSE, listener: 'p', dialer: ['c', 'c'], relay: null }),
    /拨号端存在重复/
  )
})

test('综合场景：三种场景选择正确的连接方式与通道', () => {
  // 现场：采集端无固定 IP，提供端在云上有固定 IP。
  const cloud = planConnection({ id: 'cloud', fixedIp: true }, { id: 'edge', behindNat: true })
  assert.equal(cloud.method, CONNECTION_METHODS.REVERSE)
  // 厂区：提供端处于网闸后，采集端在私有云。
  const gated = planConnection({ id: 'plant', isolated: true }, { id: 'cloud' }, { relay: { id: 'gateway' } })
  assert.equal(gated.method, CONNECTION_METHODS.PASSTHROUGH)
  // 内网：双方都有固定 IP，直接互通。
  const lan = planConnection({ id: 'a', fixedIp: true }, { id: 'b', fixedIp: true })
  assert.equal(lan.method, CONNECTION_METHODS.DIRECT)
})
