import assert from 'node:assert/strict'
import test from 'node:test'
import { NATIVE_EVENT_TYPES, SCADA_EVENT_TYPES, toScadaEvent } from './event-map.mjs'

test('原生事件映射到统一枚举', () => {
  assert.equal(toScadaEvent('tap'), 'CLICK')
  assert.equal(toScadaEvent('double_tap'), 'DOUBLE_CLICK')
  assert.equal(toScadaEvent('dbltap'), 'DOUBLE_CLICK')
  assert.equal(toScadaEvent('pointer.down'), 'POINTER_DOWN')
  assert.equal(toScadaEvent('pointer.up'), 'POINTER_UP')
  assert.equal(toScadaEvent('pointer.enter'), 'ENTER')
  assert.equal(toScadaEvent('pointer.leave'), 'LEAVE')
  assert.equal(toScadaEvent('pointerdown'), 'POINTER_DOWN')
  assert.equal(toScadaEvent('pointerup'), 'POINTER_UP')
  assert.equal(toScadaEvent('pointerenter'), 'ENTER')
  assert.equal(toScadaEvent('pointerleave'), 'LEAVE')
})

test('宿主主动派发的事件不在原生映射内', () => {
  assert.equal(toScadaEvent('change'), null)
  assert.equal(toScadaEvent('load'), null)
  assert.equal(toScadaEvent('timer'), null)
  assert.equal(toScadaEvent('unknown'), null)
})

test('原生事件列表全部能映射，统一枚举与协议一致', () => {
  for (const native of NATIVE_EVENT_TYPES) {
    assert.ok(toScadaEvent(native), `${native} 应能映射`)
  }
  assert.deepEqual(SCADA_EVENT_TYPES, [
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
