import assert from 'node:assert/strict'
import test from 'node:test'
import { matchedRouteKey } from 'vue-router'
import { installSourceRouteProvider } from '../frontend/host/source-route.mjs'

function routeSnapshot(path, query = {}, overrides = {}) {
  const fullPath = path + (Object.keys(query).length ? `?${new URLSearchParams(query)}` : '')
  return {
    version: 1,
    name: overrides.name ?? null,
    path,
    fullPath,
    hash: '',
    params: overrides.params ?? {},
    query,
    routeNames: overrides.routeNames ?? { Home: '/', Settings: '/settings' }
  }
}

function createHarness(initial = routeSnapshot('/')) {
  const provides = new Map()
  const listeners = new Set()
  let confirmListener
  let navigationBlocked = false
  const navigateCalls = []
  const app = {
    provide(key, value) { provides.set(key, value) },
    component() {},
    config: { globalProperties: {} }
  }
  const scada = {
    latest: { sourceRoute: initial },
    onMessage(listener) { listeners.add(listener) },
    onRouteConfirm(listener) {
      confirmListener = listener
      return () => { confirmListener = undefined }
    },
    async navigate(method, to) {
      if (navigationBlocked) throw new Error('守卫拒绝')
      navigateCalls.push({ method, to })
      return routeSnapshot('/next', {}, { name: 'Settings' })
    }
  }
  const provider = installSourceRouteProvider(app, scada)
  return {
    provider,
    navigateCalls,
    activeRecord: provides.get(matchedRouteKey).value,
    receive(message) { for (const listener of listeners) listener(message) },
    confirm(route) {
      assert.equal(typeof confirmListener, 'function')
      return confirmListener(route)
    },
    blockNavigation(value = true) { navigationBlocked = value }
  }
}

test('isReady 等待首个有效宿主快照，dispose 会拒绝未决等待', async () => {
  const harness = createHarness(null)
  const ready = harness.provider.router.isReady()
  let settled = false
  ready.then(() => { settled = true })
  await Promise.resolve()
  assert.equal(settled, false)
  harness.receive({ sourceRoute: routeSnapshot('/') })
  await ready
  assert.equal(harness.provider.ready.value, true)

  const pendingHarness = createHarness(null)
  const pending = pendingHarness.provider.router.isReady()
  pendingHarness.provider.dispose()
  await assert.rejects(pending, /已卸载/)
})

test('官方路由守卫注入键只暴露 URL 快照活动记录', () => {
  const harness = createHarness()
  assert.deepEqual([...harness.activeRecord.leaveGuards], [])
  assert.deepEqual([...harness.activeRecord.updateGuards], [])
  assert.equal('meta' in harness.activeRecord, false)
  assert.equal('component' in harness.activeRecord, false)
})

test('外部预检在身份变化时执行 leave，在 query 更新时执行 update', async () => {
  const harness = createHarness()
  const calls = []
  harness.activeRecord.leaveGuards.add((to, from) => {
    calls.push(['leave', to.path, from.path])
    return true
  })
  harness.activeRecord.updateGuards.add((to, from) => {
    calls.push(['update', to.query.tab, from.query.tab])
    return true
  })
  assert.equal(await harness.confirm(routeSnapshot('/next')), true)
  assert.equal(await harness.confirm(routeSnapshot('/', { tab: 'two' })), true)
  assert.deepEqual(calls, [
    ['leave', '/next', '/'],
    ['update', 'two', undefined]
  ])
})

test('守卫返回 false 会阻止外部与内部导航，放行后由宿主统一执行', async () => {
  const harness = createHarness()
  harness.activeRecord.leaveGuards.add(() => false)
  assert.equal(await harness.confirm(routeSnapshot('/blocked')), false)
  harness.blockNavigation()
  await assert.rejects(harness.provider.router.push('/blocked'), /守卫拒绝/)
  assert.equal(harness.navigateCalls.length, 0)

  harness.blockNavigation(false)
  harness.activeRecord.leaveGuards.clear()
  harness.activeRecord.leaveGuards.add(() => Promise.resolve(true))
  await harness.provider.router.push('/next')
  assert.equal(harness.navigateCalls.length, 1)
  assert.deepEqual(harness.navigateCalls[0], {
    method: 'push',
    to: { path: '/next', query: {}, hash: '' }
  })
})

test('旧式 next 回调可用，其他返回类型明确失败', async () => {
  const harness = createHarness()
  harness.activeRecord.leaveGuards.add((_to, _from, next) => next(false))
  assert.equal(await harness.confirm(routeSnapshot('/blocked')), false)

  harness.activeRecord.leaveGuards.clear()
  harness.activeRecord.leaveGuards.add(() => ({ path: '/redirect' }))
  await assert.rejects(harness.confirm(routeSnapshot('/blocked')), /只支持返回布尔值/)
})

