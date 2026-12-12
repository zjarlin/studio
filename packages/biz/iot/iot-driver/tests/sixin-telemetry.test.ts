import { describe, expect, test } from 'bun:test'
import { decodeSixinTelemetry } from '../backend/mapping/sixin-telemetry.ts'
import { TelemetryInputError } from '../backend/mapping/json-telemetry.ts'
import { listCapabilities } from '../backend/catalog/capability-catalog.ts'

const config = listCapabilities().find((item) => item.capabilityKey === 'SIXIN_WG')!.defaultConfig!

describe('四信网关只读上报解码', () => {
  test('完整标识、区间与额外编号按配置首个匹配项决定归属，同帧沿用接收时间', () => {
    const payload = '{"subdev":{"A":{"data":{"YX36":1,"YC2":12.5,"YX16385":3,"X2X":4,"X2147483648":5}},"B":{"data":{"YX35":null}}}}'
    const events = decodeSixinTelemetry(payload, {
      ...config,
      nodeMappings: [
        { sourceNodeKey: 'range', indexMin: 2, indexMax: 35 },
        { sourceNodeKey: 'extra', exactValues: [16385, 2, 36] },
      ],
    }, 123)
    expect(events.map((event) => [event.sourceNodeKey, event.thingIdentifier, event.value])).toEqual([
      ['extra', 'YX36', 1], ['range', 'YC2', 12.5], ['extra', 'YX16385', 3], ['range', 'YX35', null],
    ])
    expect(events.every((event) => event.occurredAtEpochMillis === 123)).toBe(true)
  })

  test('支持自定义字段、Java 数字时间格式与负时区，值中保留 19 位整数和小数原文', () => {
    const payload = '{"time":"2026-08-24T16:00:00.125","devices":{"x":{"values":{"YC2":{"v":2080523674778288136,"rate":20.0}}}}}'
    const [event] = decodeSixinTelemetry(payload, {
      ...config, timestampField: 'time', subdevicesField: 'devices', dataField: 'values',
      timestampPattern: "uuuu-MM-dd'T'HH:mm:ss[.SSS]", zoneOffsetHours: -3,
    })
    expect(event?.occurredAtEpochMillis).toBe(Date.UTC(2026, 7, 24, 19, 0, 0, 125))
    expect(JSON.stringify(event?.value)).toBe('{"v":2080523674778288136,"rate":20.0}')
  })

  test('配置与报文字段保留 Kotlin 错误顺序，时间解析失败不返回空结果', () => {
    expect(() => decodeSixinTelemetry('{}', {})).toThrow('四信配置缺少 subdevicesField')
    expect(() => decodeSixinTelemetry('{}', config)).toThrow('四信报文缺少对象字段: subdev')
    expect(() => decodeSixinTelemetry('{"subdev":null}', config)).toThrow('四信字段必须是对象: subdev')
    expect(() => decodeSixinTelemetry('{"subdev":{"a":{"data":3}}}', config)).toThrow('四信字段必须是对象: data')
    expect(() => decodeSixinTelemetry('{"subdev":{"a":{"data":{"YX1":1}}}}', { ...config, nodeMappings: null })).toThrow('节点区间映射必须是数组')
    expect(() => decodeSixinTelemetry('{"subdev":{},"ctime":"invalid"}', config)).toThrow()
    expect(() => decodeSixinTelemetry('{"subdev":{},"ctime":"invalid"}', config)).not.toThrow(TelemetryInputError)
  })
})
