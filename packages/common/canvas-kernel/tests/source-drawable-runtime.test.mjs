import test from 'node:test'
import assert from 'node:assert/strict'
import { installSourceDrawable } from '../frontend/core/source-drawable-runtime.mjs'

test('DOMContentLoaded迟到不能覆盖最新禁用意图或启动旧文档代数', () => {
  const saved = new Map(['parent', 'document', 'addEventListener', 'cancelAnimationFrame'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  const handlers = new Map()
  const messages = []
  const parent = { postMessage(message) { messages.push(message) } }
  let created = 0
  const documentHandlers = new Map()
  const document = { readyState: 'loading', body: { childNodes: [] }, addEventListener(type, handler) { documentHandlers.set(type, handler) }, createElement() { created++; return { getContext: () => ({}) } } }
  Object.assign(globalThis, { parent, document, cancelAnimationFrame() {}, addEventListener(type, handler) {
    handlers.set(type, [...(handlers.get(type) || []), handler])
  } })
  try {
    installSourceDrawable('request', 'reply')
    documentHandlers.get('scada:source-body-ready')()
    const configure = (generation, enabled) => handlers.get('message')[0]({ source: parent, data: { channel: 'request', kind: 'source-config', generation, enabled } })
    configure(1, true)
    configure(1, false)
    handlers.get('DOMContentLoaded')[0]()
    assert.equal(created, 0, '禁用后的旧加载回调不得创建canvas')
    configure(2, true)
    configure(3, true)
    const callbacks = handlers.get('DOMContentLoaded')
    callbacks[1]()
    assert.equal(created, 0, '换代后的旧加载回调不得创建canvas')
    callbacks[2]()
    assert.equal(created, 1, '只有当前代数且仍启用的回调可启动')
    document.body.childNodes.push({ nodeName: '#text' })
    configure(4, true)
    handlers.get('DOMContentLoaded')[3]()
    assert.equal(created, 1, '作者启动后已有Teleport锚点时不搬body')
    assert.equal(messages.at(-1).reason, 'body-teleport')
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
})
