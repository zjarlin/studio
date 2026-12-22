import test from 'node:test'
import assert from 'node:assert/strict'
import { createHtmlPermissionBridge } from '../frontend/core/html-permission-bridge.ts'

function targetFor(messages: Array<Record<string, unknown>>) {
  return { closed: false, postMessage: (message: Record<string, unknown>) => messages.push(message) }
}

function onlyMessage(messages: Array<Record<string, unknown>>): Record<string, unknown> {
  assert.equal(messages.length, 1)
  const [message] = messages
  assert.ok(message)
  return message
}

function bridgeFor(target: unknown, permission: (codes: string[]) => boolean, enabled = true) {
  const asked: string[][] = []
  const bridge = createHtmlPermissionBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    permission: () => (codes: string[]) => { asked.push(codes); return permission(codes) },
    enabled: () => enabled
  })
  return { bridge, asked }
}

test('命中任一权限码放行，判定函数只收到去重后的码', () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const { bridge, asked } = bridgeFor(target, codes => codes.includes('asset:delete'))
  bridge.handle('node-1', target as unknown as Window, {
    kind: 'permission-request', requestId: 'p-1', codes: ['asset:update', 'asset:delete', 'asset:update']
  })
  assert.deepEqual(asked, [['asset:update', 'asset:delete']])
  assert.deepEqual(onlyMessage(messages), {
    channel: 'scada:html-symbol', kind: 'permission-result', requestId: 'p-1', allowed: true
  })
})

test('错来源、空码、越界码、非法码都被拒绝且不调用宿主判定', () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const { bridge, asked } = bridgeFor(target, () => true)
  bridge.handle('node', {} as unknown as Window, { kind: 'permission-request', requestId: 'foreign', codes: ['a'] })
  bridge.handle('node', target as unknown as Window, { kind: 'permission-request', requestId: 'none', codes: [] })
  bridge.handle('node', target as unknown as Window, {
    kind: 'permission-request', requestId: 'many', codes: Array.from({ length: 33 }, (_, index) => `p${index}`)
  })
  bridge.handle('node', target as unknown as Window, { kind: 'permission-request', requestId: 'bad', codes: ['has space'] })
  // 错来源静默丢弃（不回答敌对方）；格式错误的请求来自本 iframe，必须回一条可诊断的拒绝。
  assert.deepEqual(messages.map(message => message.requestId), ['none', 'many', 'bad'])
  assert.deepEqual(messages.map(message => message.allowed), [false, false, false])
  assert.deepEqual(asked, [])
})

test('格式错误回答 allowed:false 并带原因', () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const { bridge, asked } = bridgeFor(target, () => true)
  bridge.handle('node', target as unknown as Window, { kind: 'permission-request', requestId: 'bad', codes: ['<script>'] })
  const message = onlyMessage(messages)
  assert.equal(message.allowed, false)
  assert.match(String(message.error), /权限码/)
  assert.deepEqual(asked, [])
})

test('设计态与缺端口都只回 allowed:false，不抛错', () => {
  const editing: Array<Record<string, unknown>> = []
  const editTarget = targetFor(editing)
  bridgeFor(editTarget, () => true, false).bridge.handle('node', editTarget as unknown as Window, {
    kind: 'permission-request', requestId: 'edit', codes: ['asset:update']
  })
  assert.deepEqual(editing, [{ channel: 'scada:html-symbol', kind: 'permission-result', requestId: 'edit', allowed: false }])

  const missing: Array<Record<string, unknown>> = []
  const missingTarget = targetFor(missing)
  createHtmlPermissionBridge({
    frame: () => ({ contentWindow: missingTarget }) as unknown as HTMLIFrameElement,
    permission: () => undefined,
    enabled: () => true
  }).handle('node', missingTarget as unknown as Window, {
    kind: 'permission-request', requestId: 'noport', codes: ['asset:update']
  })
  assert.deepEqual(missing, [{ channel: 'scada:html-symbol', kind: 'permission-result', requestId: 'noport', allowed: false }])
})

test('非权限消息不接管', () => {
  const messages: Array<Record<string, unknown>> = []
  const target = targetFor(messages)
  const { bridge, asked } = bridgeFor(target, () => true)
  assert.equal(bridge.handle('node', target as unknown as Window, { kind: 'host-auth-request', requestId: 'x' }), false)
  assert.deepEqual(asked, [])
  assert.deepEqual(messages, [])
})