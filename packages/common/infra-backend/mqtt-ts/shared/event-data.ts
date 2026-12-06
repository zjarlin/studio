/**
 * MQTT 原生结构化事件解码：一条 PUBLISH 报文 → `DeviceEvent.data`。
 *
 * MQTT 没有 OPC UA 那样的 EventFilter，事件边界完全由主题定义。这里把
 * `DeviceEventSubscription` 解释成：
 *
 * - `address` 是 MQTT 主题过滤器，允许 `+` / `#` 通配符；
 * - `fields` 是从 JSON 对象顶层挑选的字段名，空数组表示整条报文都是事件数据。
 *
 * 三条边界写在这里而不是订阅循环里，是为了让它们可被单独测试：
 *
 * 1. retained 报文跳过。保留消息是 Broker 在订阅时立即重放的旧值，不是新事件；
 *    把它当事件会让每次重连都补写一条「历史上发生过」的事件。
 * 2. 非 JSON、非对象、空报文都视为坏数据。订阅继续消费后续报文，不因单条坏帧
 *    把整条事件通道停掉。非法 UTF-8 同样只丢当前帧：先用严格解码拒绝坏字节，
 *    避免替换字符把坏报文洗成「合法」事件。
 * 3. `sourceTimeMillis` 只来自协议显式时间。普通 MQTT 报文没有时间戳，接收时间
 *    不能冒充设备事件时间；缺失时保持 undefined，让落库侧保留 `source_time=NULL`。
 */

import { copyIntegerText, parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'

const MAX_PAYLOAD_BYTES = 1_048_576
const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true })

/** MQTT 事件订阅的归一化结果；`topic` 已 trim，`fields` 已去重且保序。 */
export interface MqttEventSelection {
  readonly topic: string
  readonly fields: readonly string[]
}

/**
 * 校验并归一化事件订阅。
 *
 * 主题允许 MQTT 的 `+` / `#`，但仍要求非空、不含空字符、不超过 1000 字符；
 * 字段名必须是非空字符串，按声明顺序去重。空字段列表表示整条 JSON 对象。
 */
export function mqttEventSelectionOf(address: string, fields: readonly string[]): MqttEventSelection {
  const topic = address.trim()
  if (topic === '' || topic.length > 1000 || topic.includes('\u0000')) {
    throw new Error('MQTT 事件主题不能为空、超过 1000 字符或包含空字符')
  }
  const normalized: string[] = []
  for (const raw of fields) {
    const field = raw.trim()
    if (field === '') throw new Error('MQTT 事件字段名不能为空')
    if (!normalized.includes(field)) normalized.push(field)
  }
  return { topic, fields: normalized }
}

/**
 * 把一条报文解码成事件 data；返回 undefined 表示这条报文不应产生事件。
 *
 * 返回值只包含 `data` 本身，`sourceTimeMillis` 由调用方按协议能力决定。这里刻意
 * 不返回错误对象：坏帧是现场数据问题，调用方只需记一条诊断，不改变订阅状态。
 */
export function mqttEventDataOf(payload: Uint8Array, selection: MqttEventSelection): Record<string, unknown> | undefined {
  if (payload.byteLength === 0 || payload.byteLength > MAX_PAYLOAD_BYTES) return undefined
  let decoded: unknown
  try {
    // 19 位整数在普通 `JSON.parse` 后会被舍到附近另一个数。旁表方案保持解析结果
    // 与朴素解析同形，原文由落库序列化在「父容器 + 槽位」上取回。
    decoded = parseJsonPreservingIntegers(strictUtf8Decoder.decode(payload))
  } catch {
    return undefined
  }
  if (decoded === null || typeof decoded !== 'object' || Array.isArray(decoded)) return undefined
  const root = decoded as Record<string, unknown>
  if (selection.fields.length === 0) return root
  const projected: Record<string, unknown> = {}
  for (const field of selection.fields) {
    projected[field] = root[field]
    // 投影会换掉父容器；不显式复制旁表，19 位整数字段就会退回舍入值。
    copyIntegerText(root, projected, field)
  }
  return projected
}

/** 报文是否带 retained 标志；属性由通用帧流以字符串给出。 */
export function retainedFrameOf(attributes: Readonly<Record<string, string>> | undefined): boolean {
  return attributes?.['retained'] === 'true'
}
