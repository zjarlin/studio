import { DateTimeFormatter, IllegalArgumentException, LocalDateTime, ZoneOffset } from '@js-joda/core'
import { isJsonObject, jsonTokenText } from '@zjarlin/json-kit/shared'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { configText, field, intValue, isInt32, optionalInt, stringValue } from './gateway-fields.ts'
import { TelemetryInputError, type JsonTelemetryEvent } from './json-telemetry.ts'

/** 四信上报从每个子设备的数据对象中提取属性，按属性编号映射来源设备。 */
export function decodeSixinTelemetry(
  payload: string,
  config: Readonly<Record<string, unknown>>,
  receivedAtMillis = Date.now(),
): readonly JsonTelemetryEvent[] {
  const root = parseJsonPreservingNumbers(payload)
  const subdevices = requiredObject(root, configText(config, 'subdevicesField', '四信'))
  const timestamp = field(root, configText(config, 'timestampField', '四信'))
  const occurredAtEpochMillis = timestamp == null ? receivedAtMillis : reportedTime(timestamp, config)
  const dataField = configText(config, 'dataField', '四信')
  const pattern = configText(config, 'identifierNumberPattern', '四信')
  const mappings = field(config, 'nodeMappings')
  if (mappings === undefined) {
    throw new TelemetryInputError('四信配置缺少 nodeMappings')
  }

  let numberPattern: RegExp | undefined
  const events: JsonTelemetryEvent[] = []
  for (const subdevice of Object.values(subdevices)) {
    const data = requiredObject(subdevice, dataField)
    for (const [thingIdentifier, value] of Object.entries(data)) {
      if (!Array.isArray(mappings)) {
        throw new TelemetryInputError('节点区间映射必须是数组')
      }
      // Kotlin 的 matchEntire 要求整串匹配；末尾的否定断言也排除换行。
      numberPattern ??= entirePattern(pattern)
      const captured = numberPattern.exec(thingIdentifier)?.[1]
      if (captured === undefined || !/^[+-]?\d+$/.test(captured)) continue
      const number = Number(captured)
      if (!isInt32(number)) continue
      const sourceNodeKey = sourceByNumber(number, mappings)
      if (sourceNodeKey !== null) {
        events.push({ eventType: 'PROPERTY_REPORTED', sourceNodeKey, thingIdentifier, value, occurredAtEpochMillis, attributes: {} })
      }
    }
  }
  return events
}

function entirePattern(pattern: string): RegExp {
  try {
    return new RegExp(`^(?:${pattern})(?![\\s\\S])`, 'u')
  } catch (error) {
    if (error instanceof SyntaxError) throw new TelemetryInputError(error.message)
    throw error
  }
}

function sourceByNumber(number: number, mappings: readonly unknown[]): string | null {
  for (const mapping of mappings) {
    const exactValues = field(mapping, 'exactValues')
    const exact = Array.isArray(exactValues) && exactValues.some((value) => intValue(value) === number)
    const min = optionalInt(mapping, 'indexMin')
    const max = optionalInt(mapping, 'indexMax')
    const source = stringValue(field(mapping, 'sourceNodeKey'))
    if (source !== null && (exact || (min !== undefined && max !== undefined && number >= min && number <= max))) {
      return source
    }
  }
  return null
}

function reportedTime(timestamp: unknown, config: Readonly<Record<string, unknown>>): number {
  const pattern = configText(config, 'timestampPattern', '四信')
  let formatter: DateTimeFormatter
  try {
    formatter = DateTimeFormatter.ofPattern(pattern)
  } catch (error) {
    if (error instanceof IllegalArgumentException) throw new TelemetryInputError(error.message)
    throw error
  }
  const offset = ZoneOffset.ofHours(optionalInt(config, 'zoneOffsetHours') ?? 0)
  const time = stringValue(timestamp)
  if (time === null) throw new TypeError('四信时间字段缺少文本值')
  return LocalDateTime.parse(time, formatter).toInstant(offset).toEpochMilli()
}

function requiredObject(record: unknown, key: string): Record<string, unknown> {
  const value = field(record, key)
  if (value === undefined) throw new TelemetryInputError(`四信报文缺少对象字段: ${key}`)
  if (!isJsonObject(value) || jsonTokenText(value) !== undefined) throw new TelemetryInputError(`四信字段必须是对象: ${key}`)
  return value
}
