import { describe, expect, test } from 'bun:test'
import { jsonTokenText } from '../../shared/json-integers.ts'
import { readingOf, type MessageFrame } from '../../shared/mqtt/message-inbox.ts'
import { parseTopicAddress } from '../../shared/mqtt/topic-address.ts'

/**
 * 点位读取的报文语义：坏字节、缺字段与合法多字节文本必须按同一套质量码分流。
 *
 * 事件订阅和点位读取消费同一批 MQTT 字节。如果一处严格、一处宽松，非法 UTF-8
 * 会在事件通道被丢弃，却在点位通道被替换成 U+FFFD 后当成有效值落库。
 */

const encoder = new TextEncoder()

function frame(payload: Uint8Array): MessageFrame {
  return {
    topic: 'plant/state',
    payload,
    receivedAt: Date.now(),
    retained: false,
  }
}

function malformedJsonPayload(): Uint8Array {
  return new Uint8Array([
    ...encoder.encode('{"code":"'),
    0xff,
    ...encoder.encode('"}'),
  ])
}

describe('MQTT 点位读取质量', () => {
  test('合法多字节 UTF-8 仍按原文读取', () => {
    const address = parseTopicAddress('plant/state#/code')
    const reading = readingOf(address, frame(encoder.encode('{"code":"运行中"}')), 60_000)
    expect(reading).toEqual({
      value: '运行中',
      rawValue: '运行中',
      quality: 'OK',
      sourceTimeMillis: expect.any(Number),
    })
  })

  test('JSON 外壳内夹非法 UTF-8 时返回 INVALID_VALUE，不替换后当成有效值', () => {
    const address = parseTopicAddress('plant/state#/code')
    const reading = readingOf(address, frame(malformedJsonPayload()), 60_000)
    expect(reading.quality).toBe('INVALID_VALUE')
    expect(reading.value).toBeNull()
    expect(reading.error).toBe('MQTT 报文不是有效 JSON')
  })

  test('19 位整数读取保留原文，不以双精度近似值冒充设备值', () => {
    const address = parseTopicAddress('plant/state#/counter')
    const reading = readingOf(
      address,
      frame(encoder.encode('{"counter":9007199254740993}')),
      60_000,
    )
    expect(reading.quality).toBe('OK')
    expect(jsonTokenText(reading.value)).toBe('9007199254740993')
    expect(reading.rawValue).toBe(reading.value)
    expect(JSON.stringify(reading.value)).toBe('9007199254740993')
  })

  test('缺字段与空报文仍按既有质量码返回', () => {
    const address = parseTopicAddress('plant/state#/missing')
    const missing = readingOf(address, frame(encoder.encode('{"code":"RUN"}')), 60_000)
    expect(missing.quality).toBe('INVALID_VALUE')
    expect(missing.error).toBe('报文缺少配置的字段')

    const empty = readingOf(address, frame(new Uint8Array()), 60_000)
    expect(empty.quality).toBe('INVALID_VALUE')
    expect(empty.error).toBe('MQTT 空报文')
  })
})
