import assert from 'node:assert/strict'
import test from 'node:test'
import { CANVAS_EVENT_TYPES, NATIVE_EVENT_TYPES, toCanvasEvent } from './event-map.mjs'

test('原生事件映射到统一枚举', () => {
  assert.equal(toCanvasEvent('tap'), 'CLICK')
  assert.equal(toCanvasEvent('double_tap'), 'DOUBLE_CLICK')
  assert.equal(toCanvasEvent('dbltap'), 'DOUBLE_CLICK')
  assert.equal(toCanvasEvent('pointer.down'), 'POINTER_DOWN')
  assert.equal(toCanvasEvent('pointer.up'), 'POINTER_UP')
  assert.equal(toCanvasEvent('pointer.enter'), 'ENTER')
  assert.equal(toCanvasEvent('pointer.leave'), 'LEAVE')
  assert.equal(toCanvasEvent('pointerdown'), 'POINTER_DOWN')
  assert.equal(toCanvasEvent('pointerup'), 'POINTER_UP')
  assert.equal(toCanvasEvent('pointerenter'), 'ENTER')
  assert.equal(toCanvasEvent('pointerleave'), 'LEAVE')
})

test('宿主主动派发的事件不在原生映射内', () => {
  assert.equal(toCanvasEvent('change'), null)
  assert.equal(toCanvasEvent('load'), null)
  assert.equal(toCanvasEvent('timer'), null)
  assert.equal(toCanvasEvent('unknown'), null)
})

test('原生事件列表全部能映射，统一枚举与协议一致', () => {
  for (const native of NATIVE_EVENT_TYPES) {
    assert.ok(toCanvasEvent(native), `${native} 应能映射`)
  }
  assert.deepEqual(CANVAS_EVENT_TYPES, [
    'LOAD',
    'CLICK',
    'DOUBLE_CLICK',
    'POINTER_DOWN',
    'POINTER_UP',
    'POINTER_HOLD',
    'CHANGE',
    'ENTER',
    'LEAVE',
    'TIMER'
  ])
})
