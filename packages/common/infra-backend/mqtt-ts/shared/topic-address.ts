/**
 * MQTT 点位地址：精确主题 + 可选 RFC 6901 JSON Pointer，如 `device/state#/temperature`。
 * 翻译 Kotlin `protocol-mqtt/TopicAddress.kt`，与前端 `protocolAddress.ts` 的
 * `parseMqtt/validateMqtt` 保持同一套语法：主题不许带 `+`/`#` 通配符，指针必须以 `/` 开头。
 */
import { parseJsonPreservingUnsafeIntegers } from '@zjarlin/json-kit/shared'
import { jsonPointerTokensOf } from './json-pointer.ts'

export interface TopicAddress {
  readonly raw: string
  readonly topic: string
  /** 空串表示整个报文；否则以 `/` 开头的 RFC 6901 路径。 */
  readonly pointer: string
}

const MAX_PAYLOAD_BYTES = 1_048_576
const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true })

export function parseTopicAddress(raw: string): TopicAddress {
  const text = raw.trim()
  const hash = text.indexOf('#')
  const topic = hash < 0 ? text : text.slice(0, hash)
  if (topic === '' || topic.length > 1000 || /[+#\u0000]/.test(topic)) {
    throw new Error(`MQTT 点位必须使用具体主题，不能包含通配符：${text}`)
  }
  if (text.includes('#', hash + 1)) throw new Error(`MQTT 地址只能有一个 #：${text}`)
  const pointer = hash < 0 ? '' : text.slice(hash + 1)
  if (hash >= 0 && !pointer.startsWith('/')) {
    throw new Error(`JSON Pointer 必须以 / 开头：${text}`)
  }
  if (pointer !== '') jsonPointerTokensOf(pointer)
  return { raw: text, topic, pointer }
}

/** 从报文里取指针指向的值；缺字段返回 undefined。 */
export function valueAt(payload: Uint8Array, address: TopicAddress): unknown {
  if (payload.byteLength > MAX_PAYLOAD_BYTES) throw new Error('MQTT 报文超过 1 MiB')
  if (payload.byteLength === 0) throw new Error('MQTT 空报文')
  let root: unknown
  try {
    // 单个点位值要穿过工程换算与落库，必须让不安全的整数 token 继续携带原文；
    // 事件投影使用旁表版本，两者都基于同一次严格 UTF-8 解码。
    root = parseJsonPreservingUnsafeIntegers(strictUtf8Decoder.decode(payload))
  } catch {
    throw new Error('MQTT 报文不是有效 JSON')
  }
  const tokens = address.pointer === '' ? [] : jsonPointerTokensOf(address.pointer)
  let current: unknown = root
  for (const token of tokens) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[token]
    if (current === undefined) return undefined
  }
  if (current === null) return undefined
  return current
}

/** 把数值写回报文；指针为空时整个报文就是值，否则构造只含该路径的 JSON 树。 */
export function payloadOf(value: unknown, address: TopicAddress): Uint8Array {
  const tokens = address.pointer === '' ? [] : jsonPointerTokensOf(address.pointer)
  if (tokens.length === 0) return encode(value)
  const root: Record<string, unknown> = {}
  let cursor = root
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const token = tokens[index]
    if (token === undefined) throw new Error('MQTT 地址的 JSON Pointer 不合法')
    const next: Record<string, unknown> = {}
    cursor[token] = next
    cursor = next
  }
  const last = tokens[tokens.length - 1]
  if (last === undefined) throw new Error('MQTT 地址的 JSON Pointer 不合法')
  cursor[last] = value
  return encode(root)
}

function encode(value: unknown): Uint8Array {
  const text = JSON.stringify(value)
  if (text === undefined) throw new Error('MQTT 写入值不能序列化为 JSON')
  return new TextEncoder().encode(text)
}
