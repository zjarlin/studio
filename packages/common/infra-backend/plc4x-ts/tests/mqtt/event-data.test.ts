import { describe, expect, test } from 'bun:test'
import { stringifyJsonPreservingIntegers } from '../../shared/json-integers.ts'
import {
  mqttEventDataOf,
  mqttEventSelectionOf,
  retainedFrameOf,
} from '../../shared/mqtt/event-data.ts'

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

  test('通配符必须独占层级，非法过滤器在保存前拒绝', () => {
    for (const topic of ['plant/#/alarm', 'plant/##', 'room+', 'plant/+suffix']) {
      expect(() => mqttEventSelectionOf(topic, []))
        .toThrow('MQTT 事件主题过滤器非法')
    }
    expect(mqttEventSelectionOf('/', [])).toEqual({ topic: '/', fields: [] })
    expect(mqttEventSelectionOf('plant//alarm', [])).toEqual({ topic: 'plant//alarm', fields: [] })
    expect(mqttEventSelectionOf('#', [])).toEqual({ topic: '#', fields: [] })
    expect(mqttEventSelectionOf('+/alarm/#', [])).toEqual({ topic: '+/alarm/#', fields: [] })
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
    const selection = mqttEventSelectionOf('plant/alarm', ['code', 'missing', 'toString'])
    const data = mqttEventDataOf(payloadOf({ code: 'E1', nested: { code: 'E2' }, other: 1 }), selection)
    // `toString` 不是报文自有字段，不能把原型链上的函数投影进来。
    expect(data).toEqual({ code: 'E1', missing: undefined, toString: undefined })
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

  test('选择父对象、父数组与数组元素时 19 位整数原文仍保真', () => {
    const big = '2080523674778288136'
    const nested = '2080523674778288137'
    const payload = encoder.encode(`{"detail":{"id":${big},"nested":{"id":${nested}}},"items":[{"id":${big}}],"ids":[${big}]}`)
    const detail = mqttEventDataOf(payload, mqttEventSelectionOf('plant/alarm', ['/detail']))
    const items = mqttEventDataOf(payload, mqttEventSelectionOf('plant/alarm', ['/items']))
    const element = mqttEventDataOf(payload, mqttEventSelectionOf('plant/alarm', ['/items/0/id']))
    const scalarElement = mqttEventDataOf(payload, mqttEventSelectionOf('plant/alarm', ['/ids/0']))
    // 选择父对象/父数组时复用解析子树，内部旁表仍指向同一批容器。
    expect(stringifyJsonPreservingIntegers(detail)).toBe(`{"detail":{"id":${big},"nested":{"id":${nested}}}}`)
    expect(stringifyJsonPreservingIntegers(items)).toBe(`{"items":[{"id":${big}}]}`)
    // 标量槽位必须显式复制旁表：新的父对象/父数组不在解析树的表里。
    expect(stringifyJsonPreservingIntegers(element)).toBe(`{"items":[{"id":${big}}]}`)
    expect(stringifyJsonPreservingIntegers(scalarElement)).toBe(`{"ids":[${big}]}`)
  })

  test('__proto__ 路径只创建自有字段，不污染原型', () => {
    const payload = encoder.encode('{"__proto__":{"polluted":1}}')
    const data = mqttEventDataOf(payload, mqttEventSelectionOf('plant/alarm', ['/__proto__/polluted']))
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
    expect(Object.hasOwn(data!, '__proto__')).toBe(true)
    expect(stringifyJsonPreservingIntegers(data)).toBe('{"__proto__":{"polluted":1}}')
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

describe('MQTT 事件 JSON Pointer 投影', () => {
  test('嵌套路径按报文形状投影', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/detail/pressure'])
    const data = mqttEventDataOf(payloadOf({ detail: { pressure: 123, other: 1 }, code: 'E1' }), selection)
    expect(data).toEqual({ detail: { pressure: 123 } })
  })

  test('缺失中间对象保留 undefined 叶子，序列化为空对象', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/missing/leaf'])
    const data = mqttEventDataOf(payloadOf({ code: 'E1' }), selection)
    expect(data).toEqual({ missing: { leaf: undefined } })
    expect(stringifyJsonPreservingIntegers(data)).toBe('{"missing":{}}')
  })

  test('顶层字段与等价指针按首次出现去重，父路径与子路径冲突明确拒绝', () => {
    expect(mqttEventSelectionOf('plant/alarm', ['a', '/a', '/b'])).toEqual({
      topic: 'plant/alarm',
      fields: ['a', '/b'],
    })
    expect(() => mqttEventSelectionOf('plant/alarm', ['detail', '/detail/pressure']))
      .toThrow('MQTT 事件字段路径不能同时选择父路径与子路径')
    expect(() => mqttEventSelectionOf('plant/alarm', ['/detail/pressure', 'detail']))
      .toThrow('MQTT 事件字段路径不能同时选择父路径与子路径')
  })

  test('转义 token 按 RFC 6901 解码，非法转义拒绝', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/a~1b/x~0y'])
    const data = mqttEventDataOf(payloadOf({ 'a/b': { 'x~y': 7 } }), selection)
    expect(data).toEqual({ 'a/b': { 'x~y': 7 } })
    expect(() => mqttEventSelectionOf('plant/alarm', ['/bad~2escape']))
      .toThrow('JSON Pointer 转义无效')
  })

  test('数组索引路径保持数组形状，稀疏下标保留位置', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/items/0/id', '/items/0/name', '/items/2/id'])
    const data = mqttEventDataOf(
      payloadOf({ items: [{ id: 1, name: 'a' }, { id: 2 }, { id: 3 }] }),
      selection,
    )
    expect(Array.isArray((data as { items: unknown }).items)).toBe(true)
    expect(stringifyJsonPreservingIntegers(data)).toBe('{"items":[{"id":1,"name":"a"},null,{"id":3}]}')
  })

  test('数字键在源对象中仍按对象投影', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/map/0/v'])
    const data = mqttEventDataOf(payloadOf({ map: { '0': { v: 1 } } }), selection)
    expect(data).toEqual({ map: { '0': { v: 1 } } })
  })

  test('数组上的非下标 token 与越界下标都不生成对象键', () => {
    const selection = mqttEventSelectionOf('plant/alarm', ['/items/length', '/items/9/id'])
    const data = mqttEventDataOf(payloadOf({ items: [1, 2] }), selection)
    expect(data).toEqual({ items: [] })
    expect(stringifyJsonPreservingIntegers(data)).toBe('{"items":[]}')
  })
})
