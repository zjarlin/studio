import { isJsonObject, jsonTokenText } from '@zjarlin/json-kit/shared'
import { TelemetryInputError } from './json-telemetry.ts'

/** 两种上报解码都按 Jackson 节点取值，保真数字标记仍是数字节点。 */
export function field(record: unknown, key: string): unknown {
  return isJsonObject(record) && jsonTokenText(record) === undefined && Object.hasOwn(record, key) ? record[key] : undefined
}

export function stringValue(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== 'string') throw new TypeError('网关字段不是文本')
  return value
}

export function configText(config: unknown, key: string, vendor: string): string {
  const value = stringValue(field(config, key))
  if (value === null) throw new TelemetryInputError(`${vendor}配置缺少 ${key}`)
  return value
}

export function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
}

export function intValue(value: unknown): number {
  if (typeof value !== 'number' || !isInt32(value)) throw new TypeError('网关配置项不是 32 位整数')
  return value
}

export function optionalInt(config: unknown, key: string): number | undefined {
  const value = field(config, key)
  return value === undefined ? undefined : intValue(value)
}
