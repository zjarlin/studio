import test from 'node:test'
import assert from 'node:assert/strict'
import { createHtmlAuthBridge, type HtmlHostAuthPort } from '../frontend/core/html-auth-bridge.ts'

function targetFor(messages: Array<Record<string, unknown>>) {
  return { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
}

async function tick() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('鉴权快照只返回租户元数据并拒绝外部 source 和未知方法', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const auth: HtmlHostAuthPort & { accessToken: string } = {
    accessToken: 'secret-token',
    getTenantId: () => 'tenant-1',
    getVisitTenantId: () => 'tenant-2',
    hasSession: () => true,
    revision: () => 3,
    canSetVisitTenant: () => false
  }
  const bridge = createHtmlAuthBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    auth: () => auth,
    enabled: () => true
  })
  assert.equal(bridge.handle('node', {} as Window, { kind: 'host-auth-request', requestId: 'forged', method: 'snapshot' }), false)
  bridge.handle('node', target as unknown as Window, { kind: 'host-auth-request', requestId: 'snapshot', method: 'snapshot' })
  await tick()
  const snapshot = messages[0] as { ok: boolean; value: Record<string, unknown> }
  assert.equal(snapshot.ok, true)
  assert.deepEqual(snapshot.value, {
    tenantId: 'tenant-1',
    visitTenantId: 'tenant-2',
    hasSession: true,
    sessionRevision: 3,
    canSetVisitTenant: false
  })
  assert.equal(JSON.stringify(messages).includes('secret-token'), false)
  bridge.handle('node', target as unknown as Window, { kind: 'host-auth-request', requestId: 'token', method: 'getAccessToken' })
  await tick()
  assert.match(String((messages[1] as { error: string }).error), /不支持/)
})

test('无角色权限时不会调用租户 setter', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  let writes = 0
  const bridge = createHtmlAuthBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    auth: () => ({
      getTenantId: () => '1',
      setVisitTenantId: () => { writes++ },
      hasSession: () => true,
      revision: () => 0,
      canSetVisitTenant: () => false
    })
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'host-auth-request', requestId: 'write', method: 'setVisitTenantId', tenantId: '2'
  })
  await tick()
  assert.equal(writes, 0)
  assert.match(String((messages[0] as { error: string }).error), /无权/)
})

test('授权后租户 setter 生效、修订号进入快照且字段边界受控', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  let visitTenantId = '1'
  let currentRevision = 0
  let writes = 0
  const bridge = createHtmlAuthBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    auth: () => ({
      getTenantId: () => '1',
      getVisitTenantId: () => visitTenantId,
      setVisitTenantId: (id) => { writes++; visitTenantId = String(id); currentRevision++ },
      hasSession: () => true,
      revision: () => currentRevision,
      canSetVisitTenant: () => true
    })
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'host-auth-request', requestId: 'valid', method: 'setVisitTenantId', tenantId: 'tenant-2'
  })
  await tick()
  assert.equal(writes, 1)
  assert.deepEqual((messages[0] as { value: Record<string, unknown> }).value, {
    tenantId: '1',
    visitTenantId: 'tenant-2',
    hasSession: true,
    sessionRevision: 1,
    canSetVisitTenant: true
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'host-auth-request', requestId: 'invalid', method: 'setVisitTenantId', tenantId: '../other'
  })
  await tick()
  assert.equal(writes, 1)
  assert.match(String((messages[1] as { error: string }).error), /标识无效/)
})

test('并发请求有上限，取消后的请求不会再写入租户', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  let writes = 0
  const bridge = createHtmlAuthBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    auth: () => ({
      getTenantId: () => '1',
      setVisitTenantId: () => { writes++ },
      hasSession: () => true,
      revision: () => 0,
      canSetVisitTenant: () => true
    })
  })
  for (let index = 0; index < 9; index++) {
    bridge.handle('node', target as unknown as Window, {
      kind: 'host-auth-request', requestId: `request-${index}`, method: 'snapshot'
    })
  }
  assert.match(String(messages.find((message) => message.requestId === 'request-8')?.error), /过多/)
  bridge.cancelNode('node', '身份已改变')
  await tick()
  assert.equal(writes, 0)
  assert.equal(bridge.pendingCount(), 0)
})

test('鉴权请求超时后清理 pending，迟到任务不会写入租户', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  let writes = 0
  const bridge = createHtmlAuthBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true,
    timeout: 25,
    auth: () => ({
      getTenantId: () => '1',
      setVisitTenantId: () => { writes++ },
      hasSession: () => true,
      revision: () => 0,
      canSetVisitTenant: () => true
    })
  })
  bridge.handle('node', target as unknown as Window, {
    kind: 'host-auth-request', requestId: 'late', method: 'setVisitTenantId', tenantId: '2'
  })
  assert.equal(bridge.pendingCount(), 1)
  context.mock.timers.tick(25)
  assert.equal(bridge.pendingCount(), 0)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].ok, false)
  assert.match(String(messages[0].error), /超时/)
  await Promise.resolve()
  assert.equal(writes, 0)
  assert.equal(messages.length, 1)
  assert.equal(bridge.pendingCount(), 0)
})
