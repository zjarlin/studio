/**
 * S7 轮询结果的解码预览。
 *
 * 冻结 Kotlin `S7DriverImpl.decode()` 只做一件事：把载荷当 JSON 读成对象，
 * 每个「键 → 值」就是一条属性上报。因此：
 *
 * - `{}` 是合法的空对象 → **空事件列表**（不是错误）；
 * - `[]` / 标量 / 坏 JSON 不是对象 → `require(values.isObject)` 失败 → 业务 400。
 *
 * 时间用接收时刻：S7 轮询帧没有设备时间字段。`sourceNodeKey` 只来自请求的
 * `attributes`，没有时与 Kotlin 的 `String?` 一样输出 `null`。
 */
import { isJsonObject, jsonTokenText } from '@zjarlin/json-kit/shared'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { TelemetryInputError, type JsonTelemetryEvent } from './json-telemetry.ts'

export function decodeS7Telemetry(
  payload: string,
  _config: Readonly<Record<string, unknown>>,
  receivedAtMillis = Date.now(),
  attributes: Readonly<Record<string, string>> = {},
): readonly JsonTelemetryEvent[] {
  const values = parseJsonPreservingNumbers(payload)
  if (!isJsonObject(values) || jsonTokenText(values) !== undefined) {
    throw new TelemetryInputError('S7 轮询结果必须是标识到值的对象')
  }
  const sourceNodeKey = attributes.sourceNodeKey ?? null
  return Object.entries(values).map(([thingIdentifier, value]) => ({
    eventType: 'PROPERTY_REPORTED' as const,
    sourceNodeKey,
    thingIdentifier,
    value,
    occurredAtEpochMillis: receivedAtMillis,
    attributes: {},
  }))
}
