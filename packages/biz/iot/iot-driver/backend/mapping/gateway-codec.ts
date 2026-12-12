import { listCapabilities } from '../catalog/capability-catalog.ts'
import { TelemetryInputError, type JsonTelemetryEvent } from './json-telemetry.ts'
import { decodeModbusTelemetry } from './modbus-telemetry.ts'
import { decodeS7Telemetry } from './s7-telemetry.ts'
import { decodeSixinTelemetry } from './sixin-telemetry.ts'
import { decodeXunraoTelemetry } from './xunrao-telemetry.ts'

/**
 * 协议预览和被动入站按连接配置解码同一帧。
 *
 * `payload` 同时接受文本与原始字节：推送入站先按编码解成文本再进来（四信/讯饶
 * 都读 JSON 文本），而 S7 / Modbus 预览与 Kotlin 一样读 `ByteArray` —— Modbus
 * 是二进制帧，先过 UTF-8 会丢字节。`attributes` / `context` 是请求帧的另外两段：
 * S7 从 `attributes.sourceNodeKey` 取来源键，Modbus 的点位绑定上下文优先于连接配置。
 */
export function decodeGatewayTelemetry(
  capabilityKey: string,
  payload: string | Uint8Array,
  config: Readonly<Record<string, unknown>>,
  receivedAtMillis = Date.now(),
  attributes: Readonly<Record<string, string>> = {},
  context: Readonly<Record<string, unknown>> | null = null,
): readonly JsonTelemetryEvent<unknown>[] {
  switch (capabilityKey) {
    case 'S7':
      return decodeS7Telemetry(textOf(payload), config, receivedAtMillis, attributes)
    case 'MODBUS_TCP':
      return decodeModbusTelemetry(bytesOf(payload), config, receivedAtMillis, attributes, context)
    case 'SIXIN_WG':
      return decodeSixinTelemetry(textOf(payload), config, receivedAtMillis)
    case 'XUNRAO_WG1':
      return decodeXunraoTelemetry(textOf(payload), config, receivedAtMillis)
    default:
      return rejectUnavailableCodec(capabilityKey, 'DECODE')
  }
}

/** 目录缺键和操作不匹配是输入错误；已声明但缺少实现的能力是服务端迁移缺口。 */
export function rejectUnavailableCodec(capabilityKey: string, operation: 'DECODE' | 'ENCODE'): never {
  const capability = listCapabilities().find((item) => item.capabilityKey === capabilityKey)
  if (capability === undefined) {
    throw new TelemetryInputError(`专有编解码能力不存在: ${capabilityKey}`)
  }
  if (!capability.operations.includes(operation)) {
    throw new TelemetryInputError(`专有编解码能力不支持${operation === 'DECODE' ? '解码' : '编码'}: ${capabilityKey}`)
  }
  throw new Error(`专有编解码能力未迁移: ${capabilityKey}`)
}

function textOf(payload: string | Uint8Array): string {
  return typeof payload === 'string' ? payload : new TextDecoder().decode(payload)
}

function bytesOf(payload: string | Uint8Array): Uint8Array {
  return typeof payload === 'string' ? new TextEncoder().encode(payload) : payload
}
