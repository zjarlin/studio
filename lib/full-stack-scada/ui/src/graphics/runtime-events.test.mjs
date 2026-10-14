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
