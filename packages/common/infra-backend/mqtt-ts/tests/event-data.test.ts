import { describe, expect, test } from 'bun:test'
import { stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import {
  mqttEventDataOf,
  mqttEventSelectionOf,
  retainedFrameOf,
} from '../shared/event-data.ts'

const encoder = new TextEncoder()

function payloadOf(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value))
}

describe('MQTT 事件订阅校验', () => {
  test('主题保留通配符，字段 trim、保序、去重', () => {
    expect(mqttEventSelectionOf('  plant/+/alarm  ', ['severity', ' message ', 'severity']))
      .toEqual({ topic: 'plant/+/alarm', fields: ['severity', 'message'] })
    expect(mqttEventSelectionOf('plant/#', [])).toEqual({ topic: 'plant/#', fields: [] })
  })

  test('空主题、超长主题、空字符和空字段明确拒绝', () => {
    expect(() => mqttEventSelectionOf('  ', [])).toThrow('MQTT 事件主题不能为空')
    expect(() => mqttEventSelectionOf('a'.repeat(1001), [])).toThrow('MQTT 事件主题不能为空')
    expect(() => mqttEventSelectionOf('a\u0000b', [])).toThrow('MQTT 事件主题不能为空')
    expect(() => mqttEventSelectionOf('a/b', [''])).toThrow('MQTT 事件字段名不能为空')
  })
})

describe('MQTT 事件报文解码', () => {
  test('空字段返回整条 JSON 对象', () => {
    const selection = mqttEventSelectionOf('plant/alarm', [])
    expect(mqttEventDataOf(payloadOf({ code: 'E1', detail: { pressure: 3 } }), selection))
      .toEqual({ code: 'E1', detail: { pressure: 3 } })
  })

  test('指定字段只投影顶层，缺失字段保留为 undefined', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['code', 'missing'])
    const data = mqttEventDataOf(payloadOf({ code: 'E1', nested: { code: 'E2' }, other: 1 }), selection)
    expect(data).toEqual({ code: 'E1', missing: undefined })
    expect(Object.hasOwn(data!, 'other')).toBe(false)
  })

  test('整报文与字段投影都保留 19 位整数原文', () => {
    const big = '2080523674778288136'
    const whole = mqttEventSelectionOf('plant/alarm', [])
    const projected = mqttEventSelectionOf('plant/alarm', ['id'])
    const payload = encoder.encode(`{"id":${big},"nested":{"id":${big}}}`)
    expect(stringifyJsonPreservingIntegers(mqttEventDataOf(payload, whole))).toBe(
      `{"id":${big},"nested":{"id":${big}}}`,
    )
    // 投影换了父容器；旁表若没有随字段复制，这里会退回舍入值。
    expect(stringifyJsonPreservingIntegers(mqttEventDataOf(payload, projected))).toBe(`{"id":${big}}`)
  })

  test('非 JSON、非对象与空报文都返回 undefined', () => {
    const selection = mqttEventSelectionOf('plant/alarm', [])
    expect(mqttEventDataOf(encoder.encode('not json'), selection)).toBeUndefined()
    expect(mqttEventDataOf(encoder.encode('[1,2,3]'), selection)).toBeUndefined()
    expect(mqttEventDataOf(encoder.encode('"text"'), selection)).toBeUndefined()
    expect(mqttEventDataOf(encoder.encode('null'), selection)).toBeUndefined()
    expect(mqttEventDataOf(new Uint8Array(), selection)).toBeUndefined()
  })

  test('坏 UTF-8 不会被当成有效事件', () => {
    const selection = mqttEventSelectionOf('plant/alarm', [])
    // 单个 0xFF 不是合法 UTF-8 起始字节，必须直接拒绝。
    expect(mqttEventDataOf(new Uint8Array([0xff]), selection)).toBeUndefined()
    // 这条报文有合法 JSON 外壳，只有字符串里含非法字节。若解码器宽松替换，
    // 它会变成 `{"code":"�"}` 并被当成完整事件；严格解码必须丢弃整帧。
    const malformed = new Uint8Array([
      ...encoder.encode('{"code":"'),
      0xff,
      ...encoder.encode('"}'),
    ])
    expect(mqttEventDataOf(malformed, selection)).toBeUndefined()
  })

  test('retained 属性只认字符串 true', () => {
    expect(retainedFrameOf({ retained: 'true' })).toBe(true)
    expect(retainedFrameOf({ retained: 'false' })).toBe(false)
    expect(retainedFrameOf({})).toBe(false)
    expect(retainedFrameOf(undefined)).toBe(false)
  })
})
