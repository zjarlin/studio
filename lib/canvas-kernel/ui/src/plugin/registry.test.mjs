import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acquirePlugins,
  clearRegistry,
  registerPlugins,
  registeredSymbolCodes,
  resolveEvents,
  resolveProperties,
  resolveSlots,
  resolveSymbol,
  unregisterPlugin
} from './registry.mjs'

const symbol = (id, extra = {}) => ({
  id,
  name: id,
  category: 'machines',
  width: 128,
  height: 128,
  parts: [{ id: 'body', d: 'M0 0 L10 10 Z', fill: 'body' }],
  ports: [{ id: 'in', x: 8, y: 64 }],
  ...extra
})

const plugin = (id, symbols) => ({ id, symbols })

test('注册与解析图元/属性/事件贡献', () => {
  clearRegistry()
  const property = { key: 'speed', label: '转速', kind: 'number' }
  const event = {
    id: 'click',
    kind: 'CLICK',
    label: '点击',
    onEvent: () => [{ type: 'SHOW_MESSAGE' }]
  }
  const count = registerPlugins(
    plugin('p1', [symbol('pump', { properties: [property], events: [event] })])
  )
  assert.equal(count, 1)
  assert.equal(resolveSymbol('pump').name, 'pump')
  assert.deepEqual(resolveProperties('pump'), [property])
  assert.equal(resolveEvents('pump').length, 1)
  assert.deepEqual(registeredSymbolCodes(), ['pump'])
})

test('重复插件 id 与重复图元 code fail fast', () => {
  clearRegistry()
  registerPlugins(plugin('p1', [symbol('pump')]))
  assert.throws(() => registerPlugins(plugin('p1', [symbol('other')])), /插件标识已注册/)
  assert.throws(() => registerPlugins(plugin('p2', [symbol('pump')])), /图元标识已注册/)
})

test('非法插件在注册时抛错', () => {
  clearRegistry()
  assert.throws(
    () => registerPlugins(plugin('bad', [symbol('x', { ports: [{ id: 'in', x: 999, y: 0 }] })])),
    /校验失败/
  )
})

test('注销插件清理其图元与贡献', () => {
  clearRegistry()
  registerPlugins(
    plugin('p1', [symbol('pump', { events: [{ id: 'e', kind: 'CLICK', label: 'c' }] })])
  )
  assert.equal(unregisterPlugin('p1'), true)
  assert.equal(resolveSymbol('pump'), undefined)
  assert.deepEqual(resolveEvents('pump'), [])
  assert.equal(unregisterPlugin('p1'), false)
})

test('支持一次注册多个插件', () => {
  clearRegistry()
  const count = registerPlugins([plugin('p1', [symbol('a')]), plugin('p2', [symbol('b')])])
  assert.equal(count, 2)
  assert.deepEqual(registeredSymbolCodes().sort(), ['a', 'b'])
})

test('调用插件生命周期并汇总界面插槽', () => {
  clearRegistry()
  const calls = []
  const toolbar = { name: 'ToolbarContribution' }
  registerPlugins({
    ...plugin('p1', [symbol('a')]),
    slots: { toolbar: [toolbar] },
    setup: () => calls.push('setup'),
    dispose: () => calls.push('dispose')
  })
  assert.deepEqual(resolveSlots('toolbar'), [toolbar])
  unregisterPlugin('p1')
  assert.deepEqual(calls, ['setup', 'dispose'])
})

test('setup 失败时回滚本批注册', () => {
  clearRegistry()
  assert.throws(
    () =>
      registerPlugins({
        ...plugin('bad', [symbol('bad-symbol')]),
        setup: () => {
          throw new Error('setup failed')
        }
      }),
    /setup failed/
  )
  assert.equal(resolveSymbol('bad-symbol'), undefined)
  assert.deepEqual(registeredSymbolCodes(), [])
})

test('插件租约在多个宿主之间引用计数且释放幂等', () => {
  clearRegistry()
  const instance = plugin('leased', [symbol('leased-symbol')])
  const releaseFirst = acquirePlugins([instance])
  const releaseSecond = acquirePlugins([instance])
  releaseFirst()
  releaseFirst()
  assert.equal(resolveSymbol('leased-symbol')?.id, 'leased-symbol')
  releaseSecond()
  assert.equal(resolveSymbol('leased-symbol'), undefined)
})

test('外部注册插件不因租约释放而注销，清空后的旧租约不影响重注册', () => {
  clearRegistry()
  const instance = plugin('external', [symbol('external-symbol')])
  registerPlugins(instance)
  acquirePlugins([instance])()
  assert.equal(resolveSymbol('external-symbol')?.id, 'external-symbol')
  const releaseOld = acquirePlugins([instance])
  clearRegistry()
  const releaseNew = acquirePlugins([instance])
  releaseOld()
  assert.equal(resolveSymbol('external-symbol')?.id, 'external-symbol')
  releaseNew()
  assert.equal(resolveSymbol('external-symbol'), undefined)
})

test('clearRegistry 在 dispose 抛错时仍清理其余插件和租约', () => {
  clearRegistry()
  const first = plugin('first', [symbol('first-symbol')])
  let failDispose = true
  const second = {
    ...plugin('second', [symbol('second-symbol')]),
    dispose: () => {
      if (failDispose) {
        failDispose = false
        throw new Error('dispose failed')
      }
    }
  }
  acquirePlugins([first, second])
  assert.throws(() => clearRegistry(), AggregateError)
  assert.deepEqual(registeredSymbolCodes(), [])
  const release = acquirePlugins([second])
  assert.equal(resolveSymbol('second-symbol')?.id, 'second-symbol')
  release()
  assert.equal(resolveSymbol('second-symbol'), undefined)
})
