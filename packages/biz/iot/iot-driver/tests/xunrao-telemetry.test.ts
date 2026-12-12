import { describe, expect, test } from 'bun:test'
import { listCapabilities } from '../backend/catalog/capability-catalog.ts'
import { decodeXunraoTelemetry } from '../backend/mapping/xunrao-telemetry.ts'
import { TelemetryInputError } from '../backend/mapping/json-telemetry.ts'

const config = listCapabilities().find((item) => item.capabilityKey === 'XUNRAO_WG1')!.defaultConfig!

describe('讯饶网关只读上报解码', () => {
  test('HALF_UP 按十进制舍入并保留位数，非十进制文本和复合测值原样透传', () => {
    const payload = '{"devs":[{"dev":"A","d":[{"m":"a","v":-1.2345},{"m":"b","v":2121000000000000009},{"m":"c","v":"1e2"},{"m":"d","v":"0x10"},{"m":"e","v":true},{"m":"f","v":[12]},{"m":"g"}]}]}'
    const events = decodeXunraoTelemetry(payload, config, 123)
    expect(events.map(({ value }) => value)).toEqual(['-1.235', '2121000000000000009.000', '100.000', '0x10', true, [12], null])
    expect(events.every((event) => event.occurredAtEpochMillis === 123)).toBe(true)
  })

  test('负 scale 和极小值使用 BigDecimal 的科学计数与零值表示', () => {
    const values = (value: string, decimalScale: number) => {
      const payload = JSON.stringify({ devs: [{ dev: 'K1', d: [{ m: 'UA', v: value }] }] })
      return decodeXunraoTelemetry(payload, { ...config, decimalScale })[0]?.value
    }
    expect(values('-150', -2)).toBe('-2E+2')
    expect(values('149', -2)).toBe('1E+2')
    expect(values('-0.1', -2)).toBe('0E+2')
    expect(values('0.000000715', 8)).toBe('7.2E-7')
    expect(values('0', 8)).toBe('0E-8')
    expect(values('-0.00001', 3)).toBe('0.000')
  })

  test('毫秒时间不经 double 舍入，设备和测量字段名可重配', () => {
    const payload = '{"t":2121000000000000009,"devices":[{"id":"A","values":[{"i":"a","x":12}]},{"id":"B","values":[{"i":"b","x":"-1.2536"}]}]}'
    const events = decodeXunraoTelemetry(payload, {
      ...config, devicesField: 'devices', timestampField: 't', timestampUnit: 'MILLIS',
      sourceNodeField: 'id', dataField: 'values', identifierField: 'i', valueField: 'x',
    })
    expect(events.map(({ sourceNodeKey, thingIdentifier, value }) => [sourceNodeKey, thingIdentifier, value]))
      .toEqual([['A', 'a', '12.000'], ['B', 'b', '-1.254']])
    expect(JSON.stringify(events[0]?.occurredAtEpochMillis)).toBe('2121000000000000009')
  })

  test('显式 null 或非整数时间是 500；缺少数组、设备键、标识与不支持的单位是 400', () => {
    expect(() => decodeXunraoTelemetry('{"ts":null,"devs":[]}', config)).toThrow(TypeError)
    expect(() => decodeXunraoTelemetry('{"ts":1.5,"devs":[]}', config)).toThrow(RangeError)
    expect(() => decodeXunraoTelemetry('{"devs":null}', config)).toThrow('讯饶字段必须是数组: devs')
    expect(() => decodeXunraoTelemetry('{"devs":[{}]}', config)).toThrow('讯饶报文缺少设备字段: dev')
    expect(() => decodeXunraoTelemetry('{"devs":[{"dev":"A","d":[{}]}]}', config)).toThrow('讯饶报文缺少标识字段: m')
    expect(() => decodeXunraoTelemetry('{"ts":100,"devs":[]}', { ...config, timestampUnit: 'x' })).toThrow(TelemetryInputError)
  })
})
