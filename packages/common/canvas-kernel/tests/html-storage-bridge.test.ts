import test from 'node:test'
import assert from 'node:assert/strict'
import { createHtmlStorageBridge } from '../frontend/core/html-storage-bridge.ts'
import type { HtmlHostStoragePort, HtmlStorageArea, HtmlStorageScope } from '../frontend/core/html-storage.ts'

function targetFor(messages: Array<Record<string, unknown>>) {
  return { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
}

async function tick() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function storageFor(calls: string[]): HtmlHostStoragePort {
  return {
    snapshot: () => ({ local: {}, session: {} }),
    set: (area, scope, key, value) => { calls.push(`${area}:${scope.tenantId}:${scope.documentKey}:${scope.symbolId}:${key}:${value}`) },
    remove: (area, scope, key) => { calls.push(`${area}:${scope.tenantId}:${scope.documentKey}:${scope.symbolId}:${key}:`) },
    clear: (area, scope) => { calls.push(`${area}:${scope.tenantId}:${scope.documentKey}:${scope.symbolId}:*:`) }
  }
}

test('父桥忽略沙箱命名空间，用宿主当前范围执行有界写请求', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const calls: string[] = []
  const scope: HtmlStorageScope = { tenantId: 'tenant-1', documentKey: 'view-1', symbolId: 'node-1' }
  const bridge = createHtmlStorageBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    storage: () => storageFor(calls),
    scope: () => scope,
    enabled: () => true
  })
  bridge.handle('node-1', target as unknown as Window, {
    kind: 'storage-request', requestId: 'write-1', method: 'set', area: 'local', key: 'draft', value: 'A',
    namespace: 'forged/by/sandbox', tenantId: 'tenant-2', documentKey: 'forged'
  })
  await tick()
  assert.deepEqual(calls, ['local:tenant-1:view-1:node-1:draft:A'])
  assert.equal((messages[0] as { ok: boolean }).ok, true)
  assert.equal(JSON.stringify(messages).includes('tenant-2'), false)
})

test('错来源、未知方法、超长值和并发上限都被拒绝', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const calls: string[] = []
  const bridge = createHtmlStorageBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    storage: () => storageFor(calls),
    scope: () => ({ tenantId: '1', documentKey: 'view', symbolId: 'node' }),
    enabled: () => true
  })
  bridge.handle('node', {} as unknown as Window, { kind: 'storage-request', requestId: 'foreign', method: 'set', area: 'local', key: 'x', value: '1' })
  bridge.handle('node', target as unknown as Window, { kind: 'storage-request', requestId: 'method', method: 'readAll', area: 'local' })
  bridge.handle('node', target as unknown as Window, { kind: 'storage-request', requestId: 'large', method: 'set', area: 'local', key: 'x', value: 'x'.repeat(1024 * 1024 + 1) })
  await tick()
  assert.equal(calls.length, 0)
  assert.match(String((messages[0] as { error: string }).error), /不支持|无效/)
  assert.match(String((messages[1] as { error: string }).error), /1 MiB/)

  for (let index = 0; index < 9; index++) {
    bridge.handle('node', target as unknown as Window, { kind: 'storage-request', requestId: `burst-${index}`, method: 'set', area: 'local', key: `k${index}`, value: 'v' })
  }
  assert.match(String(messages.find((message) => message.requestId === 'burst-8')?.error), /过多/)
  bridge.cancelNode('node', '身份已改变')
  await tick()
  assert.equal(bridge.pendingCount(), 0)
})

test('异步写入期间租户变化时取消结果且迟到数据不落入新范围', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  let current: HtmlStorageScope = { tenantId: '1', documentKey: 'view', symbolId: 'node' }
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let writes = 0
  const host = storageFor([])
  host.set = async () => { writes++; await gate }
  const bridge = createHtmlStorageBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    storage: () => host,
    scope: () => current,
    enabled: () => true
  })
  bridge.handle('node', target as unknown as Window, { kind: 'storage-request', requestId: 'late', method: 'set', area: 'local', key: 'x', value: '1' })
  await tick()
  assert.equal(writes, 1)
  current = { ...current, tenantId: '2' }
  bridge.cancelNode('node', '身份已改变')
  assert.match(String(messages[0].error), /身份已改变/)
  release()
  await tick()
  assert.equal(bridge.pendingCount(), 0)
  assert.equal(messages.length, 1)
})

test('浏览器 quota 错误被桥原样返回给图元', async () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const host = storageFor([])
  host.set = () => { throw new DOMException('quota exceeded', 'QuotaExceededError') }
  const bridge = createHtmlStorageBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    storage: () => host,
    scope: () => ({ tenantId: '1', documentKey: 'view', symbolId: 'node' }),
    enabled: () => true
  })
  bridge.handle('node', target as unknown as Window, { kind: 'storage-request', requestId: 'quota', method: 'set', area: 'local', key: 'x', value: '1' })
  await tick()
  assert.equal(messages[0].ok, false)
  assert.match(String(messages[0].error), /quota exceeded/)
})
