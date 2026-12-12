/**
 * Modbus TCP 响应帧的解码预览。
 *
 * 逐条对应冻结 Kotlin `ModbusDriverImpl.decode()`：长度/协议标识/异常码都是
 * `require(...)`（业务 400），未知功能码也是 `IllegalArgumentException`（400）。
 * 帧是二进制 —— 必须先拿到原始字节，不能按 UTF-8 文本读。
 *
 * 点位绑定上下文（`context`）优先于连接配置：前缀、起始偏移、从站与字节序都按
 * 「绑定 → 配置 → 默认值」取值。与 Kotlin 一样，`byteOrder` 只进事件属性，
 * 不在这里做端序换算（读取侧已按地址声明处理）。
 */
import { field, intValue, stringValue } from './gateway-fields.ts'
import { TelemetryInputError, type JsonTelemetryEvent } from './json-telemetry.ts'

export function decodeModbusTelemetry(
  payload: Uint8Array,
  config: Readonly<Record<string, unknown>>,
  receivedAtMillis = Date.now(),
  attributes: Readonly<Record<string, string>> = {},
  context: Readonly<Record<string, unknown>> | null = null,
): readonly JsonTelemetryEvent[] {
  if (payload.length < 9) throw new TelemetryInputError('Modbus TCP 响应长度不足')
  if (unsigned(payload, 2) !== 0 || unsigned(payload, 3) !== 0) {
    throw new TelemetryInputError('Modbus 协议标识必须为 0')
  }
  const functionCode = unsigned(payload, 7)
  if ((functionCode & 0x80) !== 0) {
    throw new TelemetryInputError(`Modbus 设备返回异常码: ${unsigned(payload, 8)}`)
  }

  const prefix = optionalText(context, 'identifierPrefix')
    ?? optionalText(config, 'identifierPrefix')
    ?? defaultPrefix(functionCode)
  const startAddress = optionalInt(context, 'startAddress')
    ?? optionalInt(context, 'address')
    ?? optionalInt(config, 'startAddress')
    ?? 0
  const unitId = optionalInt(context, 'unitId')
    ?? optionalInt(context, 'unit-id')
    ?? optionalInt(config, 'unitId')
    ?? optionalInt(config, 'default-unit-identifier')
  const byteOrder = optionalText(context, 'byteOrder')
    ?? optionalText(config, 'byteOrder')
    ?? optionalText(config, 'default-payload-byte-order')

  const values = decodeValues(payload, functionCode)
  const sourceNodeKey = attributes.sourceNodeKey ?? null
  return values.map((value, index) => ({
    eventType: 'PROPERTY_REPORTED' as const,
    sourceNodeKey,
    thingIdentifier: `${prefix}${startAddress + index}`,
    value,
    occurredAtEpochMillis: receivedAtMillis,
    attributes: {
      functionCode: functionCode.toString(),
      ...(unitId === undefined ? {} : { unitId: unitId.toString() }),
      ...(byteOrder === null ? {} : { byteOrder }),
    },
  }))
}

function decodeValues(payload: Uint8Array, functionCode: number): readonly number[] {
  switch (functionCode) {
    case 1:
    case 2:
      return decodeBits(payload)
    case 3:
    case 4:
      return decodeRegisters(payload)
    case 5:
    case 6:
      // Kotlin 越界读取会抛 IndexOutOfBoundsException（500），这里保持普通错误。
      return [((byteAt(payload, 10)) << 8) | byteAt(payload, 11)]
    default:
      throw new TelemetryInputError(`暂不支持 Modbus 功能码: ${functionCode}`)
  }
}

function decodeRegisters(payload: Uint8Array): readonly number[] {
  const byteCount = unsigned(payload, 8)
  if (byteCount % 2 !== 0 || payload.length < 9 + byteCount) {
    throw new TelemetryInputError('Modbus 寄存器响应长度不合法')
  }
  const values: number[] = []
  for (let offset = 0; offset < byteCount; offset += 2) {
    values.push((byteAt(payload, 9 + offset) << 8) | byteAt(payload, 10 + offset))
  }
  return values
}

function decodeBits(payload: Uint8Array): readonly number[] {
  const byteCount = unsigned(payload, 8)
  if (payload.length < 9 + byteCount) {
    throw new TelemetryInputError('Modbus 位响应长度不合法')
  }
  const values: number[] = []
  for (let index = 0; index < byteCount * 8; index += 1) {
    values.push((byteAt(payload, 9 + Math.floor(index / 8)) >> (index % 8)) & 1)
  }
  return values
}

/** Kotlin 的 `ByteArray[index]`：越界是 500，不是业务 400。 */
function byteAt(payload: Uint8Array, index: number): number {
  const value = payload[index]
  if (value === undefined) throw new RangeError('Modbus 响应帧长度不足')
  return value
}

function unsigned(payload: Uint8Array, index: number): number {
  return byteAt(payload, index) & 0xff
}

/** 「绑定 → 配置」的文本字段；缺键是 `null`，显式 null 与 Kotlin `stringValue()` 一样给 `null`。 */
function optionalText(record: Readonly<Record<string, unknown>> | null, key: string): string | null {
  const value = field(record, key)
  return value === undefined ? null : stringValue(value)
}

/** 「绑定 → 配置」的 int32 字段；缺键是 `undefined`，显式 null 与 Kotlin `intValue()` 一样是故障。 */
function optionalInt(record: Readonly<Record<string, unknown>> | null, key: string): number | undefined {
  const value = field(record, key)
  return value === undefined ? undefined : intValue(value)
}

function defaultPrefix(functionCode: number): string {
  return functionCode === 1 || functionCode === 2 ? 'coil_' : 'register_'
}
