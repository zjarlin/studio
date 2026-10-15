import assert from 'node:assert/strict'
import test from 'node:test'
import { validateEventBindings } from './events.mjs'
import { createDrawingInteractionEvents } from './interaction-events.mjs'
import { normalizeEquivalentKey } from './keyboard.mjs'

const scene = {
  version: 1,
  width: 100,
  height: 100,
  nodes: [],
  connections: [],
  shapes: [
    {
      id: 'button',
      eventBindings: [
        { event: 'POINTER_DOWN', equivalentKey: 'Ctrl+KeyA', actions: [] },
        { event: 'POINTER_UP', equivalentKey: 'Ctrl+KeyA', actions: [] },
        { event: 'POINTER_HOLD', reactionMillis: 250, equivalentKey: 'Ctrl+KeyA', actions: [] },
        { event: 'CLICK', equivalentKey: 'Space', actions: [] }
      ]
    }
  ]
}

function keyboard(code, overrides = {}) {
  return {
    code,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...overrides
  }
}

test('等价键规范化并拒绝布局字符、重复修饰键和生命周期事件', () => {
  assert.equal(normalizeEquivalentKey('Shift+Ctrl+KeyA'), 'Ctrl+Shift+KeyA')
  assert.equal(normalizeEquivalentKey('Space'), 'Space')
  for (const value of ['a', 'Control+A', 'Ctrl+Ctrl+KeyA', 'KeyAA', 1]) {
    assert.throws(() => normalizeEquivalentKey(value), /invalidEventBindings/)
  }
  assert.throws(
    () => validateEventBindings([{ event: 'LOAD', equivalentKey: 'KeyA', actions: [] }]),
    /invalidEventBindings/
  )
})

test('指针按住达到反应时间后派发一次，抬起、切图和退出会取消', () => {
  const timers = new Map()
  const cancelled = []
  const dispatched = []
  let nextTimer = 1
  const interactions = createDrawingInteractionEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback, delay) => {
      const id = nextTimer++
      timers.set(id, { callback, delay })
      return id
    },
    cancel: (timer) => {
      cancelled.push(timer)
      timers.delete(timer)
    }
  })
  interactions.configure(true, scene)
  interactions.pointer({ type: 'POINTER_DOWN', nodeId: 'button', value: 7 })
  assert.equal([...timers.values()][0].delay, 250)
  interactions.pointer({ type: 'POINTER_UP', nodeId: 'button' })
  assert.deepEqual(dispatched, [])
  assert.deepEqual(cancelled, [1])

  interactions.pointer({ type: 'POINTER_DOWN', nodeId: 'button', value: 8 })
  const [holdId, holdTimer] = [...timers.entries()][0]
  timers.delete(holdId)
  holdTimer.callback()
  holdTimer.callback()
  assert.deepEqual(dispatched, [['POINTER_HOLD', 'button', 8]])

  interactions.pointer({ type: 'POINTER_DOWN', nodeId: 'button' })
  const stale = [...timers.values()][0].callback
  interactions.configure(true, { ...scene, shapes: [] })
  stale()
  interactions.configure(false, scene)
  interactions.pointer({ type: 'POINTER_DOWN', nodeId: 'button' })
  assert.equal(timers.size, 0)
  assert.deepEqual(dispatched, [['POINTER_HOLD', 'button', 8]])
})

test('等价键按下、按住与抬起复用同一对象事件且忽略自动重复', () => {
  const timers = []
  const dispatched = []
  const interactions = createDrawingInteractionEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback, delay) => {
      timers.push({ callback, delay })
      return timers.length
    },
    cancel: () => {}
  })
  interactions.configure(true, scene)
  assert.equal(interactions.keydown(keyboard('KeyA', { ctrlKey: true })), true)
  assert.deepEqual(dispatched, [['POINTER_DOWN', 'button']])
  assert.equal(timers[0].delay, 250)
  timers[0].callback()
  assert.deepEqual(dispatched.at(-1), ['POINTER_HOLD', 'button', undefined])
  assert.equal(interactions.keyup(keyboard('KeyA')), true)
  assert.deepEqual(dispatched.at(-1), ['POINTER_UP', 'button'])
  assert.equal(interactions.keydown(keyboard('Space')), true)
  assert.deepEqual(dispatched.at(-1), ['CLICK', 'button'])
  assert.equal(interactions.keydown(keyboard('Space', { repeat: true })), false)
  assert.equal(interactions.keydown(keyboard('KeyB')), false)
  interactions.dispose()
})

test('反应时间范围为 0 至 9999 毫秒且仅按住事件可用', () => {
  for (const reactionMillis of [0, 9999]) {
    assert.equal(
      validateEventBindings([{ event: 'POINTER_HOLD', reactionMillis, actions: [] }])[0]
        .reactionMillis,
      reactionMillis
    )
  }
  for (const binding of [
    { event: 'POINTER_HOLD', reactionMillis: -1, actions: [] },
    { event: 'POINTER_HOLD', reactionMillis: 10000, actions: [] },
    { event: 'CLICK', reactionMillis: 10, actions: [] }
  ]) {
    assert.throws(() => validateEventBindings([binding]), /invalidEventBindings/)
  }
})
