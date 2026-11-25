import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createHtmlRouterBridge,
  normalizeHtmlRouteConfirmation,
  normalizeHtmlRouteNavigation,
  type HtmlRouteNavigationResult
} from '../frontend/core/html-router-bridge.ts'

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

test('导航目标只接受命名路由或有界应用内绝对路径', () => {
  assert.deepEqual(normalizeHtmlRouteNavigation('push', {
    name: 'DictionaryData',
    params: { dictType: 'alpha' },
    query: { sample: 'one', tags: ['a', 'b'], empty: null },
    hash: '#start'
  }), {
    method: 'push',
    to: {
      name: 'DictionaryData',
      params: { dictType: 'alpha' },
      query: { sample: 'one', tags: ['a', 'b'], empty: null },
      hash: '#start'
    }
  })
  assert.deepEqual(normalizeHtmlRouteNavigation('replace', '/dict/alpha?sample=one#top'), {
    method: 'replace',
    to: { path: '/dict/alpha', query: { sample: 'one' }, hash: '#top' }
  })
  for (const value of [
    'https://example.test/path',
    '//example.test/path',
    '/a/../b',
    '/a/%2e%2e/b',
    '/a/%252e%252e/b',
    '/bad\\path',
    '/bad\npath',
    { path: '/a', component: {} },
    { path: '/a', params: Object.fromEntries([['__proto__', 'x']]) },
    { name: '', path: '/' },
    { path: '/' , query: { constructor: 'x' } }
  ]) {
    assert.throws(() => normalizeHtmlRouteNavigation('push', value))
  }
  assert.throws(() => normalizeHtmlRouteNavigation('go', '-1'))
  assert.throws(() => normalizeHtmlRouteNavigation('push', { path: '/x', query: { large: 'x'.repeat(65536) } }))
})

test('外部导航确认快照只保留URL可见字段', () => {
  assert.deepEqual(normalizeHtmlRouteConfirmation({
    name: 'DictionaryData',
    path: '/dict/alpha',
    fullPath: '/dict/alpha?tab=one#top',
    hash: '#top',
    params: { dictType: 'alpha' },
    query: { tab: 'one' }
  }), {
    name: 'DictionaryData',
    path: '/dict/alpha',
    fullPath: '/dict/alpha?tab=one#top',
    hash: '#top',
    params: { dictType: 'alpha' },
    query: { tab: 'one' }
  })
  assert.throws(() => normalizeHtmlRouteConfirmation({
    name: null,
    path: '/dict',
    fullPath: '/dict',
    hash: '',
    params: {},
    query: {},
    meta: { privateFixture: true }
  }), /未授权字段/)
})

test('桥严格校验iframe身份并把宿主守卫拒绝原样回传', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
  const forged = {}
  let result: HtmlRouteNavigationResult = { accepted: false, error: '宿主路由守卫拒绝导航' }
  let signal: AbortSignal | undefined
  const bridge = createHtmlRouterBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    navigate: () => async (_navigation, input) => { signal = input; return result }
  })
  const request = { kind: 'source-navigate', requestId: 'route_1', method: 'push', to: { path: '/blocked' } }
  assert.equal(bridge.handle('node', forged as unknown as Window, request), false)
  assert.equal(bridge.handle('node', target as unknown as Window, request), true)
  await tick()
  assert.equal(messages.length, 1)
  assert.equal(messages[0].kind, 'source-route-result')
  assert.equal(messages[0].accepted, false)
  assert.match(String(messages[0].error), /守卫/)
  assert.equal(signal?.aborted, false)
  assert.equal(bridge.pendingCount(), 0)
})

test('取消与卸载会abort导航且迟到成功不发送', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
  let complete: (value: HtmlRouteNavigationResult) => void = () => {}
  let signal: AbortSignal | undefined
  const bridge = createHtmlRouterBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    navigate: () => (_navigation, input) => {
      signal = input
      return new Promise(resolve => { complete = resolve })
    }
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'source-navigate', requestId: 'route_cancel', method: 'push', to: { path: '/next' }
  })
  await tick()
  assert.equal(bridge.pendingCount(), 1)
  bridge.cancelNode('node', '图元已卸载')
  assert.equal(signal?.aborted, true)
  assert.equal(bridge.pendingCount(), 0)
  complete({ accepted: true, route: { path: '/next' } })
  await tick()
  assert.equal(messages.length, 1)
  assert.equal(messages[0].accepted, false)
})

test('格式错误、并发上限、超时与身份变化均不能调用宿主导航', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
  let enabled = true
  let currentWindow: unknown = target
  let calls = 0
  const completions: Array<(value: HtmlRouteNavigationResult) => void> = []
  const bridge = createHtmlRouterBridge({
    frame: () => ({ contentWindow: currentWindow }) as unknown as HTMLIFrameElement,
    enabled: () => enabled,
    timeout: 25,
    navigate: () => () => {
      calls += 1
      return new Promise(resolve => { completions.push(resolve) })
    }
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'source-navigate', requestId: 'bad', method: 'push', to: 'https://example.test'
  })
  assert.equal(calls, 0)
  for (let index = 0; index < 4; index += 1) {
    bridge.handle('node', target as unknown as Window, {
      kind: 'source-navigate', requestId: `route_${index}`, method: 'push', to: { path: `/page/${index}` }
    })
  }
  bridge.handle('node', target as unknown as Window, {
    kind: 'source-navigate', requestId: 'route_full', method: 'push', to: { path: '/full' }
  })
  await tick()
  assert.equal(calls, 4)
  assert.match(String(messages.find(message => message.requestId === 'route_full')?.error), /并发/)
  bridge.cancelNode('node', '身份改变')
  assert.equal(messages.filter(message => String(message.error).includes('身份改变')).length, 4)
  assert.equal(bridge.pendingCount(), 0)
  completions.forEach(complete => complete({ accepted: true, route: { path: '/late' } }))
  await tick()
  assert.equal(messages.filter(message => message.accepted === true).length, 0)
  currentWindow = target
  enabled = false
  bridge.handle('node', target as unknown as Window, {
    kind: 'source-navigate', requestId: 'disabled', method: 'replace', to: { path: '/x' }
  })
  assert.match(String(messages.find(message => message.requestId === 'disabled')?.error), /不可执行/)
})

test('外部导航确认严格绑定iframe，可放行、拒绝、取消和拦截迟到结果', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
  const forged = {}
  const bridge = createHtmlRouterBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    navigate: () => undefined,
    confirmTimeout: 25
  })
  const route = {
    name: null,
    path: '/next',
    fullPath: '/next?tab=one#top',
    hash: '#top',
    params: {},
    query: { tab: 'one' }
  }
  const accepted = bridge.confirmNode('node', route)
  await tick()
  const acceptedRequest = messages.find(message => message.kind === 'source-route-confirm-request')!
  assert.equal(bridge.handle('node', forged as unknown as Window, {
    kind: 'source-route-confirm-result', requestId: acceptedRequest.requestId, confirmed: true
  }), false)
  assert.equal(bridge.handle('node', target as unknown as Window, {
    kind: 'source-route-confirm-result', requestId: acceptedRequest.requestId, confirmed: true
  }), true)
  assert.equal(await accepted, true)
  assert.equal(bridge.confirmationPendingCount(), 0)

  const rejected = bridge.confirmNode('node', route)
  await tick()
  const rejectedRequest = messages.filter(message => message.kind === 'source-route-confirm-request').at(-1)!
  bridge.handle('node', target as unknown as Window, {
    kind: 'source-route-confirm-result', requestId: rejectedRequest.requestId, confirmed: false
  })
  assert.equal(await rejected, false)

  const cancelled = bridge.confirmNode('node', route)
  await tick()
  assert.equal(bridge.confirmationPendingCount(), 1)
  bridge.cancelNode('node', '图元文档已改变')
  assert.equal(await cancelled, false)
  assert.equal(bridge.confirmationPendingCount(), 0)

  const timedOut = bridge.confirmNode('node', route)
  assert.equal(await timedOut, false)
  assert.equal(bridge.confirmationPendingCount(), 0)
})
