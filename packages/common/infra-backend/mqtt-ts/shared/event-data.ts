/**
 * MQTT 原生结构化事件解码：一条 PUBLISH 报文 → `DeviceEvent.data`。
 *
 * MQTT 没有 OPC UA 那样的 EventFilter，事件边界完全由主题定义。这里把
 * `DeviceEventSubscription` 解释成：
 *
 * - `address` 是 MQTT 主题过滤器，允许 `+` / `#` 通配符；
 * - `fields` 是 JSON 顶层字段名或以 `/` 开头的 RFC 6901 路径，空数组表示整条报文都是事件数据；
 *   路径经过数组时按规范十进制下标投影，目标结构跟随源报文的对象/数组形状。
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
import { jsonPointerTokensOf } from './json-pointer.ts'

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
 * 字段名必须是非空字符串。字段以 `/` 开头时按 RFC 6901 路径选择，否则按顶层
 * 字面字段名选择。路径相当于一个 token 列表，`a` 与 `/a` 是同一字段，按声明
 * 顺序只保留第一次出现的写法。父路径与子路径不能同时选择，避免运行期对返回
 * 对象做不确定的覆盖或深合并。空字段列表表示整条 JSON 对象。
 */
export function mqttEventSelectionOf(address: string, fields: readonly string[]): MqttEventSelection {
  const topic = validateMqttTopicFilter(address, 'MQTT 事件主题')
  const normalized: string[] = []
  const selectedPaths: string[][] = []
  for (const raw of fields) {
    const field = raw.trim()
    if (field === '') throw new Error('MQTT 事件字段名不能为空')
    const path = field.startsWith('/') ? [...jsonPointerTokensOf(field)] : [field]
    const duplicate = selectedPaths.some((selected) => sameTokens(selected, path))
    if (duplicate) continue
    const overlapping = selectedPaths.find(
      (selected) => isStrictPrefix(selected, path) || isStrictPrefix(path, selected),
    )
    if (overlapping !== undefined) {
      throw new Error(`MQTT 事件字段路径不能同时选择父路径与子路径：${displayPath(overlapping)} 与 ${field}`)
    }
    normalized.push(field)
    selectedPaths.push(path)
  }
  return { topic, fields: normalized }
}

/**
 * 校验并归一化一条 MQTT 主题过滤器。
 *
 * 这套语法不能等到 Broker SUBSCRIBE 才判断。`plant/#/alarm`、`room+`、`a/##`
 * 在本地看似合法字符串，保存后每轮重连都只会得到建订失败。空层（`a//b` 与末尾
 * `/`）是合法主题的一部分，不能用 `split('/').filter(Boolean)` 把它们吃掉。
 *
 * 事件订阅与原始帧订阅共用这一份判据。`label` 只改诊断文案，不改变语法。
 */
export function validateMqttTopicFilter(address: string, label = 'MQTT 主题'): string {
  const topic = address.trim()
  if (topic === '' || topic.length > 1000 || topic.includes('\u0000')) {
    throw new Error(`${label}不能为空、超过 1000 字符或包含空字符`)
  }
  const levels = topic.split('/')
  for (let index = 0; index < levels.length; index += 1) {
    const level = levels[index]!
    if (level.includes('#') && level !== '#') {
      throw new Error(`${label}过滤器非法：# 必须独占一层（${topic}）`)
    }
    if (level === '#' && index !== levels.length - 1) {
      throw new Error(`${label}过滤器非法：# 只能位于最后一层（${topic}）`)
    }
    if (level.includes('+') && level !== '+') {
      throw new Error(`${label}过滤器非法：+ 必须独占一层（${topic}）`)
    }
  }
  return topic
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
    if (!field.startsWith('/')) {
      const found = Object.hasOwn(root, field)
      // 顶层字段也走自有字段写入：报文里的 `__proto__` 键不能改写目标原型。
      setOwnValue(projected, field, found ? root[field] : undefined)
      // 投影会换掉父容器；不显式复制旁表，19 位整数字段就会退回舍入值。
      if (found) copyIntegerText(root, projected, field)
      continue
    }
    projectPointerPath(root, projected, jsonPointerTokensOf(field))
  }
  return projected
}

/**
 * 把 JSON Pointer 选中的值写回新对象，保留原路径的形状与 19 位整数原文。
 *
 * 目标容器按**源值**的形状创建：源是数组时目标也是数组，源是对象或缺失时目标是
 * 对象。数组只接受 RFC 6901 的规范下标（`0` 或非零开头的十进制数字），遇到
 * `length` 这类非下标 token 时整条路径不写入——在数组上造一个对象键会得到与报文
 * 不一致的结构。越界下标同样不写入：把 `undefined` 放到很远的下标会制造一个超长
 * 稀疏数组。已存在的稀疏下标保留位置，缺口经 JSON 序列化后是 `null`。
 */
function projectPointerPath(
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  tokens: readonly string[],
): void {
  let sourceCursor: unknown = source
  let targetCursor: JsonContainer = target
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === undefined) return
    const last = index === tokens.length - 1
    if (Array.isArray(sourceCursor)) {
      const element = arrayIndexToken(token)
      if (element === undefined || !Array.isArray(targetCursor)) return
      if (!Object.hasOwn(sourceCursor, element)) return
      const value = ownValueAt(sourceCursor, element)
      if (last) {
        setOwnValue(targetCursor, element, value)
        copyIntegerText(sourceCursor, targetCursor, element)
        return
      }
      const nextTarget = nextTargetContainer(targetCursor, element, value)
      targetCursor = nextTarget
      sourceCursor = value
      continue
    }
    if (!isObjectRecord(targetCursor)) return
    const sourceParent = isObjectRecord(sourceCursor) ? sourceCursor : undefined
    const found = sourceParent !== undefined && Object.hasOwn(sourceParent, token)
    const value = found ? ownValueAt(sourceParent, token) : undefined
    if (last) {
      setOwnValue(targetCursor, token, value)
      if (found) copyIntegerText(sourceParent, targetCursor, token)
      return
    }
    const nextTarget = nextTargetContainer(targetCursor, token, value)
    targetCursor = nextTarget
    sourceCursor = value
  }
}

type JsonContainer = Record<string, unknown> | unknown[]

const MAX_ARRAY_INDEX = 4_294_967_294

/** RFC 6901 数组下标：`0` 或非零开头的十进制数字，且不超过 JS 数组长度上限。 */
function arrayIndexToken(token: string): number | undefined {
  if (!/^(?:0|[1-9][0-9]*)$/.test(token)) return undefined
  // 这里只解析数组下标，不是业务 bigint：上限已限定在 2^32-2，不存在精度问题。
  const index = Number(token)
  return index <= MAX_ARRAY_INDEX ? index : undefined
}

/** 取自有字段，不读取原型链——报文里的 `__proto__` 不能把目标原型当成中间容器。 */
function ownValueAt(container: JsonContainer, token: string | number): unknown {
  return (container as unknown as Record<string | number, unknown>)[token]
}

/** 中间目标不存在（或形状不对）时按源值建新容器；源值缺失时按对象处理。 */
function nextTargetContainer(container: JsonContainer, token: string | number, sourceValue: unknown): JsonContainer {
  if (Object.hasOwn(container, token)) {
    const existing = ownValueAt(container, token)
    if (isJsonContainer(existing)) return existing
  }
  const created: JsonContainer = Array.isArray(sourceValue) ? [] : {}
  setOwnValue(container, token, created)
  return created
}

/**
 * 写自有字段。
 *
 * 不能用 `container[token] = value`：`{"__proto__":{"polluted":1}}` 是合法报文，
 * 对普通对象执行该赋值会改掉原型而不是创建字段，随后递归还会污染 `Object.prototype`。
 */
function setOwnValue(container: JsonContainer, token: string | number, value: unknown): void {
  Object.defineProperty(container, token, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  })
}

function isJsonContainer(value: unknown): value is JsonContainer {
  return isObjectRecord(value) || Array.isArray(value)
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sameTokens(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((token, index) => token === right[index])
}

function isStrictPrefix(left: readonly string[], right: readonly string[]): boolean {
  if (left.length >= right.length) return false
  return left.every((token, index) => token === right[index])
}

function displayPath(tokens: readonly string[]): string {
  if (tokens.length === 1) return tokens[0] ?? ''
  return `/${tokens.map((token) => token.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`
}

/** 报文是否带 retained 标志；属性由通用帧流以字符串给出。 */
export function retainedFrameOf(attributes: Readonly<Record<string, string>> | undefined): boolean {
  return attributes?.['retained'] === 'true'
}
