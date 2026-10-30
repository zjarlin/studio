import assert from 'node:assert/strict'
import test from 'node:test'
import { createDrawingRuntimeEvents } from './runtime-events.mjs'

const scene = {
  version: 1,
  width: 100,
  height: 100,
  nodes: [
    {
      id: 'pump',
      symbol: 'centrifugal-pump',
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      label: '泵',
      state: 'idle',
      eventBindings: [{ event: 'TIMER', intervalMillis: 250, actions: [] }]
    }
  ],
  connections: []
}

const reading = (value, status = 'good', sampledAt = 1) => ({
  state: status === 'good' ? 'running' : 'offline',
  status,
  value,
  quality: status === 'good' ? 'GOOD' : 'BAD',
  sampledAt
})

test('设计态静默，运行态按值语义派发 CHANGE/TIMER，离线值不透传', () => {
  const scheduled = new Map()
  const cancelled = []
  const dispatched = []
  let nextTimer = 1
  const runtime = createDrawingRuntimeEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback, interval) => {
      const id = nextTimer++
      scheduled.set(id, { callback, interval })
      return id
    },
    cancel: (id) => {
      cancelled.push(id)
      scheduled.delete(id)
    }
  })

  runtime.configure(false, scene)
  runtime.updateReadings(false, { pump: reading(1) })
  assert.equal(scheduled.size, 0)
  assert.deepEqual(dispatched, [])

  runtime.configure(true, scene)
  assert.equal(scheduled.size, 1)
  assert.equal([...scheduled.values()][0].interval, 250)
  runtime.updateReadings(true, { pump: reading(1) })
  runtime.updateReadings(true, { pump: reading(1, 'good', 2) })
  assert.deepEqual(dispatched, [])

  runtime.updateReadings(true, { pump: reading(2) })
  assert.deepEqual(dispatched.shift(), ['CHANGE', 'pump', 2])
  runtime.updateReadings(true, { pump: reading(2, 'bad') })
  assert.deepEqual(dispatched.shift(), ['CHANGE', 'pump', undefined])
  ;[...scheduled.values()][0].callback()
  assert.deepEqual(dispatched.shift(), ['TIMER', 'pump', undefined])

  runtime.updateReadings(true, { pump: reading(3) })
  assert.deepEqual(dispatched.shift(), ['CHANGE', 'pump', 3])
  ;[...scheduled.values()][0].callback()
  assert.deepEqual(dispatched.shift(), ['TIMER', 'pump', 3])

  runtime.dispose()
  assert.deepEqual(cancelled, [1])
  assert.equal(scheduled.size, 0)
  assert.deepEqual(dispatched, [])
})

test('切换图纸和销毁后已经排队的旧周期回调不能继续派发', () => {
  const callbacks = []
  const cancelled = []
  const dispatched = []
  const runtime = createDrawingRuntimeEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback) => {
      callbacks.push(callback)
      return callbacks.length
    },
    cancel: (timer) => cancelled.push(timer)
  })
  runtime.configure(true, scene)
  runtime.updateReadings(true, { pump: reading(1) })
  runtime.configure(true, {
    ...scene,
    nodes: scene.nodes.map((node) => ({ ...node, id: 'next-pump' }))
  })
  callbacks[0]()
  assert.deepEqual(dispatched, [])
  callbacks[1]()
  assert.deepEqual(dispatched.shift(), ['TIMER', 'next-pump', undefined])
  runtime.updateReadings(true, { 'next-pump': reading(2) })
  assert.deepEqual(dispatched, [])
  callbacks[1]()
  assert.deepEqual(dispatched.shift(), ['TIMER', 'next-pump', 2])
  runtime.dispose()
  callbacks[1]()
  assert.deepEqual(dispatched, [])
  assert.deepEqual(cancelled, [1, 2])
})

test('配置运行事件时 TIMER 直接使用当前图纸读数', () => {
  const dispatched = []
  let tick
  const runtime = createDrawingRuntimeEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback) => {
      tick = callback
      return 1
    },
    cancel: () => {}
  })
  runtime.configure(true, scene, { pump: reading(7) })
  tick()
  assert.deepEqual(dispatched, [['TIMER', 'pump', 7]])
  runtime.configure(false, scene)
  tick()
  assert.equal(dispatched.length, 1)
  runtime.dispose()
})

test('基本形状与工业符号共用周期、值变化及图纸切换清理', () => {
  const callbacks = []
  const cancelled = []
  const dispatched = []
  const runtime = createDrawingRuntimeEvents({
    dispatch: (...event) => dispatched.push(event),
    schedule: (callback, interval) => {
      callbacks.push({ callback, interval })
      return callbacks.length
    },
    cancel: (timer) => cancelled.push(timer)
  })
  const drawing = {
    ...scene,
    shapes: [
      {
        id: 'button',
        eventBindings: [{ event: 'TIMER', intervalMillis: 1000, actions: [] }]
      }
    ]
  }
  runtime.configure(true, drawing, { button: reading(10) })
  assert.deepEqual(
    callbacks.map((item) => item.interval),
    [250, 1000]
  )
  callbacks[1].callback()
  assert.deepEqual(dispatched.pop(), ['TIMER', 'button', 10])
  runtime.updateReadings(true, { button: reading(10) })
  runtime.updateReadings(true, { button: reading(11) })
  assert.deepEqual(dispatched.pop(), ['CHANGE', 'button', 11])
  runtime.updateReadings(true, { button: reading(11, 'bad') })
  assert.deepEqual(dispatched.pop(), ['CHANGE', 'button', undefined])
  runtime.configure(true, { ...scene, nodes: [] })
  callbacks[1].callback()
  assert.deepEqual(dispatched, [])
  assert.deepEqual(cancelled, [1, 2])
  runtime.dispose()
})
