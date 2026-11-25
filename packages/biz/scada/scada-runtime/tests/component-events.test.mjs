import assert from 'node:assert/strict'
import test from 'node:test'
import { componentEvent, homeOpenTarget, homeOverviewRoutes } from '../frontend/published-pages/component-events.mjs'

const payload = (target, overrides = {}) => ({
  type: 'CHANGE',
  nodeId: 'home_0',
  value: { source: 'component', event: 'open', args: [target] },
  ...overrides
})
const normalized = (target, overrides = {}) => ({
  nodeId: 'home_0',
  event: 'open',
  args: [target],
  ...overrides
})

test('组件事件只保留可序列化的数据事件', () => {
  assert.deepEqual(componentEvent(payload('/system/user')), {
    nodeId: 'home_0',
    event: 'open',
    args: ['/system/user']
  })
  assert.equal(componentEvent({ ...payload('/system/user'), type: 'CLICK' }), undefined)
  assert.equal(
    componentEvent({ ...payload('/system/user'), value: { source: 'form', values: {} } }),
    undefined
  )
  assert.equal(componentEvent({ ...payload('/system/user'), value: { source: 'component', event: 'open', args: 'x' } }), undefined)
  assert.deepEqual(componentEvent(normalized('/system/user')), {
    nodeId: 'home_0',
    event: 'open',
    args: ['/system/user']
  })
  assert.deepEqual(componentEvent({ ...normalized('/system/user'), type: 'component-event' }), {
    nodeId: 'home_0',
    event: 'open',
    args: ['/system/user']
  })
  assert.equal(componentEvent({ ...normalized('/system/user'), type: 'CLICK' }), undefined)
  assert.equal(componentEvent(normalized('/system/user', { args: [undefined] })), undefined)
  assert.equal(componentEvent(normalized('/system/user', { args: [() => '/system/user'] })), undefined)
  assert.equal(componentEvent(normalized('/system/user', { args: Array(17).fill('x') })), undefined)
})

test('首页只打开受控入口', () => {
  for (const target of ['/system/user', '/infra/config', 'settings']) {
    assert.equal(homeOpenTarget(payload(target)), target)
    assert.equal(homeOpenTarget(normalized(target)), target)
  }
  assert.deepEqual(homeOverviewRoutes, ['/system/user', '/infra/config'])
  for (const target of ['/system/role', '/../../etc', 'javascript:alert(1)', 'https://example.com', '']) {
    assert.equal(homeOpenTarget(payload(target)), undefined)
    assert.equal(homeOpenTarget(normalized(target)), undefined)
  }
  assert.equal(homeOpenTarget(payload('/system/user', { nodeId: 'other' })), undefined)
  assert.equal(homeOpenTarget(normalized('/system/user', { nodeId: 'other' })), undefined)
  assert.equal(
    homeOpenTarget({ ...payload('/system/user'), value: { source: 'component', event: 'delete', args: ['/system/user'] } }),
    undefined
  )
  assert.equal(homeOpenTarget(normalized('/system/user', { event: 'delete' })), undefined)
})
