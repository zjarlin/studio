import { describe, expect, test } from 'bun:test'
import {
  decodeJsonTelemetry,
  decodePayloadText,
  pathAt,
  type JsonTelemetryConfig,
} from '../backend/mapping/json-telemetry.ts'

/**
 * 通用 JSON 遥测映射：逐条钉住旧 `JsonTelemetryMapper` 的静默跳过与时间换算。
 *
 * 这些分支在真实接入里都是「看着像正常、实际少点/丢点」的形状：来源编号不匹配
 * 不会报错、时间单位差 1000 倍不会报错、区间映射漏一段只会让某个属性永远没有数据。
 */

const BASE: JsonTelemetryConfig = {
  recordsPath: '$.points[*]',
  timestampPath: '$.timestamp',
  timestampUnit: 'SECONDS',
  sourcePath: '$.address',
  sourceNumberPattern: '\\D*(\\d+)',
  mappings: [
    {
      indexMin: 1,
      indexMax: 9,
      sourceNodeKey: 'meter-1',
      identifierPrefix: 'property-',
      identifierWidth: 2,
      valuePath: '$.value',
    },
  ],
}

const PAYLOAD = JSON.stringify({
  timestamp: '1724428800',
  points: [
    { address: 'point005', value: '12.5' },
    { address: 'quality', value: 'good' },
  ],
})

describe('decodeJsonTelemetry', () => {
  test('按点号路径取记录，编号补零成属性标识', () => {
    const events = decodeJsonTelemetry(PAYLOAD, BASE)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: 'meter-1',
      thingIdentifier: 'property-05',
      value: '12.5',
      occurredAtEpochMillis: 1_724_428_800_000,
    })
    expect(events[0]?.attributes).toEqual({ source: 'point005' })
  })

  test('SECONDS / MILLIS / ISO_LOCAL 三种时间单位', () => {
    const seconds = decodeJsonTelemetry(JSON.stringify({ timestamp: '1724428800', points: [{ address: 'p1', value: 1 }] }), BASE)
    expect(seconds[0]?.occurredAtEpochMillis).toBe(1_724_428_800_000)

    const millis = decodeJsonTelemetry(
      JSON.stringify({ timestamp: '1724428800000', points: [{ address: 'p1', value: 1 }] }),
      { ...BASE, timestampUnit: 'MILLIS' },
    )
    expect(millis[0]?.occurredAtEpochMillis).toBe(1_724_428_800_000)

    // 2024-08-23T16:00:00+08:00 = 2024-08-23T08:00:00Z
    const iso = decodeJsonTelemetry(
      JSON.stringify({ timestamp: '2024-08-23T16:00:00', points: [{ address: 'p1', value: 1 }] }),
      { ...BASE, timestampUnit: 'ISO_LOCAL', zoneOffsetHours: 8 },
    )
    expect(iso[0]?.occurredAtEpochMillis).toBe(Date.UTC(2024, 7, 23, 8, 0, 0))
  })

  test('时间字段缺失时用接收时刻', () => {
    const now = 1_900_000_000_000
    const events = decodeJsonTelemetry(
      JSON.stringify({ points: [{ address: 'p1', value: 1 }] }),
      BASE,
      now,
    )
    expect(events[0]?.occurredAtEpochMillis).toBe(now)
  })

  test('ignoredSources、编号不匹配、区间外都静默跳过', () => {
    const payload = JSON.stringify({
      points: [
        { address: 'good', value: 1 },
        { address: 'point020', value: 2 },
        { address: 'no-index', value: 3 },
      ],
    })
    const events = decodeJsonTelemetry(payload, BASE)
    expect(events).toHaveLength(0)

    const withIgnored = decodeJsonTelemetry(
      JSON.stringify({ points: [{ address: 'point005', value: 1 }] }),
      { ...BASE, ignoredSources: ['point005'] },
    )
    expect(withIgnored).toHaveLength(0)
  })

  test('indexSubtract 与 identifierWidth=0', () => {
    const events = decodeJsonTelemetry(
      JSON.stringify({ points: [{ address: 'point005', value: 1 }] }),
      {
        ...BASE,
        mappings: [{
          indexMin: 0,
          indexMax: 9,
          indexSubtract: 1,
          sourceNodeKey: 'meter-1',
          identifierPrefix: 'p-',
          valuePath: '$.value',
        }],
      },
    )
    expect(events[0]?.thingIdentifier).toBe('p-4')
  })

  test('精确 identifier 覆盖前缀规则', () => {
    const events = decodeJsonTelemetry(
      JSON.stringify({ points: [{ address: 'point005', value: 1 }] }),
      {
        ...BASE,
        mappings: [{
          indexMin: 1,
          indexMax: 9,
          sourceNodeKey: 'meter-1',
          identifierPrefix: 'ignored-',
          identifier: 'temperature',
          valuePath: '$.value',
        }],
      },
    )
    expect(events[0]?.thingIdentifier).toBe('temperature')
  })

  test('值里超出安全整数范围的数字保留 JSON 原文（Jackson 精确整数口径）', () => {
    const payload = '{"timestamp":"1724428800","points":[{"address":"point005","value":2080523674778288136}]}'
    const events = decodeJsonTelemetry(payload, BASE)
    expect(events).toHaveLength(1)
    expect(JSON.stringify(events[0]?.value)).toBe('2080523674778288136')

    const nested = '{"timestamp":"1724428800","points":[{"address":"point005","value":{"serial":2080523674778288136,"samples":[2080523674778288136]}}]}'
    const nestedEvents = decodeJsonTelemetry(nested, BASE)
    expect(JSON.stringify(nestedEvents[0]?.value))
      .toBe('{"serial":2080523674778288136,"samples":[2080523674778288136]}')
  })

  test('浮点写法按 Jackson 的 Double 口径归一（20.0 不丢小数位）', () => {
    const payload = '{"timestamp":"1724428800","points":[{"address":"point005","value":20.0}]}'
    const events = decodeJsonTelemetry(payload, BASE)
    expect(JSON.stringify(events[0]?.value)).toBe('20.0')
  })

  test('数字时间戳溢出时仍按验证错误拒绝，不因为保真标记抛 TypeError', () => {
    const payload = '{"timestamp":99999999999999999999,"points":[]}'
    expect(() => decodeJsonTelemetry(payload, BASE, 0))
      .toThrow('时间字段超出安全整数范围: 99999999999999999999')
  })

  test('记录路径不是数组时明确报错', () => {
    expect(() => decodeJsonTelemetry(JSON.stringify({ points: {} }), BASE))
      .toThrow('遥测记录路径不是数组')
  })

  test('缺少来源字段的记录被跳过，值缺失落 null', () => {
    const events = decodeJsonTelemetry(
      JSON.stringify({ points: [{ value: 1 }, { address: 'point001' }] }),
      BASE,
    )
    expect(events).toHaveLength(1)
    expect(events[0]?.thingIdentifier).toBe('property-01')
    expect(events[0]?.value).toBeNull()
  })

  test('pathAt 支持 $./前缀与末尾 [*]，不支持数组下标语法', () => {
    // 路径语法与旧 `JsonTelemetryMapper.atPath()` 一致：按 `.` 切段、去掉末尾 `[*]`。
    // `b[0]` 不是受支持的写法（旧实现同样不解析数组下标），写成下标的配置在
    // 解码时只会得到 undefined，所以这里把它钉住，避免有人以为「多写点更灵活」。
    const root = { a: { b: [{ c: 1 }] } }
    expect(pathAt(root, '$.a.b[*]')).toEqual([{ c: 1 }])
    expect(pathAt(root, 'a.b')).toEqual([{ c: 1 }])
    expect(pathAt(root, '')).toBe(root)
    expect(pathAt(root, '$.a.b[0].c')).toBeUndefined()
    expect(pathAt(root, 'a.missing.c')).toBeUndefined()
  })
})

describe('decodePayloadText', () => {
  test('TEXT / HEX / BASE64', () => {
    expect(decodePayloadText('{"a":1}', 'TEXT')).toBe('{"a":1}')
    expect(decodePayloadText('7B2261223A317D', 'HEX')).toBe('{"a":1}')
    expect(decodePayloadText(Buffer.from('{"a":1}').toString('base64'), 'BASE64')).toBe('{"a":1}')
  })

  test('HEX 长度或字符非法时报错', () => {
    expect(() => decodePayloadText('abc', 'HEX')).toThrow('HEX 报文长度必须为偶数')
    expect(() => decodePayloadText('zz', 'HEX')).toThrow('HEX 报文包含非法字符')
  })

  test('未知编码明确报错', () => {
    expect(() => decodePayloadText('x', 'BINARY')).toThrow('不支持的报文编码')
  })
})
