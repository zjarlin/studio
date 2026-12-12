import { Decimal } from 'decimal.js'
import { jsonTokenText } from '@zjarlin/json-kit/shared'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { configText, field, isInt32, optionalInt, stringValue } from './gateway-fields.ts'
import { TelemetryInputError, type JsonTelemetryEvent } from './json-telemetry.ts'

/** 讯饶上报将每台子设备的测量数组展开为属性事件。 */
export function decodeXunraoTelemetry(
  payload: string,
  config: Readonly<Record<string, unknown>>,
  receivedAtMillis = Date.now(),
): readonly JsonTelemetryEvent<unknown>[] {
  const root = parseJsonPreservingNumbers(payload)
  const devices = requiredArray(root, configText(config, 'devicesField', '讯饶'))
  const timestamp = field(root, configText(config, 'timestampField', '讯饶'))
  const occurredAtEpochMillis = timestamp === undefined ? receivedAtMillis : reportedTime(timestamp, config)
  const sourceField = configText(config, 'sourceNodeField', '讯饶')
  const dataField = configText(config, 'dataField', '讯饶')
  const identifierField = configText(config, 'identifierField', '讯饶')
  const valueField = configText(config, 'valueField', '讯饶')
  const scale = optionalInt(config, 'decimalScale') ?? 3
  return devices.flatMap((device) => {
    const sourceNodeKey = stringValue(field(device, sourceField))
    if (sourceNodeKey === null) throw new TelemetryInputError(`讯饶报文缺少设备字段: ${sourceField}`)
    return requiredArray(device, dataField).map((measurement) => {
      const thingIdentifier = stringValue(field(measurement, identifierField))
      if (thingIdentifier === null) throw new TelemetryInputError(`讯饶报文缺少标识字段: ${identifierField}`)
      const value = roundedValue(field(measurement, valueField) ?? null, scale)
      return { eventType: 'PROPERTY_REPORTED', sourceNodeKey, thingIdentifier, value, occurredAtEpochMillis, attributes: {} }
    })
  })
}

function requiredArray(record: unknown, key: string): readonly unknown[] {
  const value = field(record, key)
  if (value === undefined) throw new TelemetryInputError(`讯饶报文缺少数组字段: ${key}`)
  if (!Array.isArray(value)) throw new TelemetryInputError(`讯饶字段必须是数组: ${key}`)
  return value
}

function reportedTime(timestamp: unknown, config: Readonly<Record<string, unknown>>): unknown {
  const raw = typeof timestamp === 'number' ? String(timestamp) : jsonTokenText(timestamp)
  if (raw === undefined) throw new TypeError('讯饶时间字段不是整数')
  const value = new Decimal(raw)
  if (!value.isInteger() || value.lt('-9223372036854775808') || value.gt('9223372036854775807')) {
    throw new RangeError('讯饶时间字段超出 Long 范围')
  }
  const unit = configText(config, 'timestampUnit', '讯饶')
  if (unit !== 'SECONDS' && unit !== 'MILLIS') {
    throw new TelemetryInputError(`讯饶时间单位不支持: ${unit}`)
  }
  // Kotlin 的 Long 运算按 64 位补码溢出；交回 JSON 保真层输出精确毫秒整数。
  const millis = BigInt.asIntN(64, BigInt(value.toFixed(0)) * (unit === 'SECONDS' ? 1000n : 1n))
  return parseJsonPreservingNumbers(millis.toString())
}

/** BigDecimal.setScale(HALF_UP) 保留指定位数，极小数和负 scale 用 Java 科学计数法。 */
function roundedValue(value: unknown, scale: number): unknown {
  const raw = typeof value === 'string' || typeof value === 'number' ? String(value) : jsonTokenText(value)
  const match = raw?.match(/^[+-]?(?:\d+(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/)
  if (raw === undefined || !match) return value
  const exponent = Number(match[3] ?? 0)
  const inputScale = (match[1] ?? match[2] ?? '').length - exponent
  if (!isInt32(exponent) || !isInt32(inputScale)) return value
  const decimal = new Decimal(raw)
  // 配置位数和指数都来自请求。限制单个测值的文本展开，避免短指数耗尽整个宿主的内存。
  if (!decimal.isZero() && decimal.e + scale > 1_000_000) throw new RangeError('讯饶测值展开过长')
  const rounded = scale >= 0
    ? decimal.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP)
    : decimal.toNearest(`1e${-scale}`, Decimal.ROUND_HALF_UP)
  if (rounded.isZero()) {
    if (scale < 0) return `0E+${-scale}`
    if (scale > 6) return `0E-${scale}`
    return new Decimal(0).toFixed(scale)
  }
  if (scale >= 0 && rounded.e >= -6) return rounded.toFixed(scale)
  return rounded.toExponential(rounded.e + scale).replace('e', 'E')
}
