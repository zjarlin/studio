import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEventBindings } from './events.mjs'

const bind = (actions) => [{ event: 'CLICK', actions }]

test('SET_STATE 支持赋值与取反，字段随手势收敛', () => {
  assert.deepEqual(
    validateEventBindings(bind([{ type: 'SET_STATE', stateKey: 'popup', operator: 'toggle' }])),
    [{ event: 'CLICK', actions: [{ type: 'SET_STATE', stateKey: 'popup', operator: 'toggle' }] }]
  )
  assert.deepEqual(
    validateEventBindings(bind([{ type: 'SET_STATE', stateKey: 'dialog.open', value: true }])),
    [
      {
        event: 'CLICK',
        actions: [{ type: 'SET_STATE', stateKey: 'dialog.open', operator: 'set', value: true }]
      }
    ]
  )
})

test('SET_STATE 拒绝非法状态键、缺值赋值、取反带值与其他动作误带状态字段', () => {
  for (const actions of [
    [{ type: 'SET_STATE' }],
    [{ type: 'SET_STATE', stateKey: '1bad' }],
    [{ type: 'SET_STATE', stateKey: 'ok' }],
    [{ type: 'SET_STATE', stateKey: 'ok', operator: 'add', value: 1 }],
    [{ type: 'SET_STATE', stateKey: 'ok', operator: 'toggle', value: true }],
    [{ type: 'SET_STATE', stateKey: 'k'.repeat(65), value: 1 }],
    [{ type: 'SHOW_MESSAGE', message: 'x', stateKey: 'popup' }],
    [{ type: 'DELAY', delayMillis: 100, operator: 'toggle' }]
  ]) {
    assert.throws(() => validateEventBindings(bind(actions)), /invalidEventBindings/)
  }
})

test('HTTP_REQUEST 只能引用接口资产或直接地址之一', () => {
  assert.deepEqual(
    validateEventBindings(
      bind([{ type: 'HTTP_REQUEST', apiKey: 'alarm_hook', value: { device: 'd1' } }])
    ),
    [
      {
        event: 'CLICK',
        actions: [{ type: 'HTTP_REQUEST', apiKey: 'alarm_hook', value: { device: 'd1' } }]
      }
    ]
  )
  assert.deepEqual(
    validateEventBindings(bind([{ type: 'HTTP_REQUEST', target: 'https://example.test/hook' }])),
    [{ event: 'CLICK', actions: [{ type: 'HTTP_REQUEST', target: 'https://example.test/hook' }] }]
  )
})

test('HTTP_REQUEST 拒绝双地址、非法接口标识与其他动作误带接口字段', () => {
  for (const actions of [
    [{ type: 'HTTP_REQUEST' }],
    [{ type: 'HTTP_REQUEST', apiKey: 'hook', target: 'https://example.test' }],
    [{ type: 'HTTP_REQUEST', apiKey: '1bad' }],
    [{ type: 'HTTP_REQUEST', apiKey: 'k'.repeat(81) }],
    [{ type: 'SHOW_MESSAGE', message: 'x', apiKey: 'hook' }]
  ]) {
    assert.throws(() => validateEventBindings(bind(actions)), /invalidEventBindings/)
  }
})
