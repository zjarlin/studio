import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers
} from '@zjarlin/json-kit/shared'

import {
  assemblySaveDraft,
  snapshotAssembly
} from '../frontend/views/iot/assembly/shared/assemblyDraft.ts'

const BIG = '9007199254740993'
const ROUNDED = '9007199254740992'

function configurationOf(eventValue) {
  return {
    expectedRevision: 'rev-1',
    modelId: null,
    productId: null,
    components: [],
    connections: [],
    properties: [{ key: 'level', connectionId: 'c1', scale: 1, offset: 0, quadratic: 0 }],
    actions: [{
      key: 'reset',
      argumentKeys: [],
      steps: [{ kind: 'DELAY', timeoutMillis: 1000, delayMillis: 1000 }]
    }],
    events: [{
      key: 'overflow',
      condition: { propertyKey: 'level', operator: 'GREATER', value: eventValue },
      intervalMillis: 1000
    }],
    enabled: false
  }
}

/** 模拟后端响应：阈值以 19 位数字字面量出现，传输层做保真解析。 */
function responseOf() {
  const text = JSON.stringify({ configuration: configurationOf(null) })
    .replace('"value":null', `"value":${BIG}`)
  return parseJsonPreservingIntegers(text).configuration
}

test('读回→快照→保存整理仍把 19 位阈值写回数字原文', () => {
  const draft = snapshotAssembly(responseOf())
  const saved = assemblySaveDraft(draft, true)
  const text = stringifyJsonPreservingIntegers(saved)
  assert.match(text, new RegExp(`"value":${BIG}([},])`))
  assert.equal(text.includes(ROUNDED), false)
  assert.equal(saved.enabled, true)
})

test('快照不移走父容器：阈值所在的 condition 仍是旁表可查身份', () => {
  const received = responseOf()
  const draft = snapshotAssembly(received)
  assert.equal(String(draft.events[0].condition.value), ROUNDED)
  assert.match(
    stringifyJsonPreservingIntegers(draft.events[0].condition),
    new RegExp(`"value":${BIG}}$`)
  )
})

test('保存整理会清空地址与参数键，但不影响事件阈值原文', () => {
  const received = responseOf()
  received.properties[0].readAddress = '  '
  received.actions[0].steps[0].inputKey = ' '
  const saved = assemblySaveDraft(received, false)
  assert.equal(saved.properties[0].readAddress, undefined)
  assert.equal(saved.actions[0].steps[0].inputKey, undefined)
  assert.match(
    stringifyJsonPreservingIntegers(saved),
    new RegExp(`"value":${BIG}([},])`)
  )
})

test('回归：字符串中转的快照会让 19 位阈值退回舍入值', () => {
  const received = responseOf()
  const stringCopied = JSON.parse(JSON.stringify(received))
  const text = stringifyJsonPreservingIntegers(stringCopied)
  assert.match(text, new RegExp(`"value":${ROUNDED}([},])`))
  assert.equal(text.includes(BIG), false)
})
