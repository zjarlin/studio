import { jacksonNumberText } from '@zjarlin/platform-wire/backend'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/platform-http/backend'
import { isJsonObject, type NumberSources } from '@zjarlin/json-kit/shared'
import { parseTree, type Node } from 'jsonc-parser'
import type { DriverPreviewBody } from '../preview.ts'
import { configText, optionalInt } from './gateway-fields.ts'
import { TelemetryInputError } from './json-telemetry.ts'

/** 返回冻结驱动生成的 UTF-8 JSON 文本，保留 ObjectNode 的字段顺序与数值类型。 */
export function encodeGatewayCommandPreview(
  capabilityKey: 'SIXIN_WG_DIANLI' | 'XUNRAO_WG1_KK',
  { rawBody, body, sources }: DriverPreviewBody,
) {
  // 冻结的 DriverEncodeRequest 接收 JsonNode（包括 NullNode），可空 String 缺省为 null。
  const sourceNodeKey = dtoString(body, 'sourceNodeKey', sources)
  const thingIdentifier = dtoString(body, 'thingIdentifier', sources)
  if (thingIdentifier === null || !Object.hasOwn(body, 'parameters') || !Object.hasOwn(body, 'config')) {
    throw new TelemetryInputError(LEGACY_BODY_SHAPE_ERROR)
  }
  const config = body.config
  const attributes = body.attributes === undefined ? {} : body.attributes
  if (!isJsonObject(attributes)) throw new TelemetryInputError(LEGACY_BODY_SHAPE_ERROR)
  let gateway: string | null = null
  for (const key of Object.keys(attributes)) {
    const value = dtoString(attributes, key, sources)
    if (value === null) throw new TelemetryInputError(LEGACY_BODY_SHAPE_ERROR)
    if (key === 'gatewayDeviceKey') gateway = value
  }
  const sixin = capabilityKey === 'SIXIN_WG_DIANLI'
  const vendor = sixin ? '四信' : '讯饶'
  if (gateway === null) throw new TelemetryInputError(vendor + '命令缺少 gatewayDeviceKey')
  const text = (key: string) => configText(config, key, vendor)
  // DTO 校验已经保证 parameters 存在。这里取有序节点，Object.keys 会把 "2"/"1" 重新排序。
  const source = rawBody ?? JSON.stringify(body, function (key, value: unknown) {
    const token = typeof value === 'number' ? sources.slots.get(this)?.get(key) : undefined
    const json = JSON as JSON & { rawJSON?: (token: string) => unknown }
    return token === undefined ? value : json.rawJSON?.(token) ?? value
  })
  const parameters = member(parseTree(source), 'parameters')
  if (parameters === undefined) throw new Error('预览请求缺少已校验的 parameters 节点')
  let payload: string
  if (sixin) {
    const dataKey = text('commandDataField')
    const deviceKey = text('commandDeviceField')
    const data = jsonObject([[dataKey, writeNode(parameters, source)]])
    payload = jsonObject([[deviceKey, data]])
  } else {
    const valueKey = text('commandValueField')
    const value = member(parameters, valueKey)
    if (value === undefined) throw new TelemetryInputError('讯饶命令缺少配置的值字段')
    const data = new Map<string, string>()
    data.set(text('commandSourceNodeField'), sourceNodeKey === null ? 'null' : quote(sourceNodeKey))
    data.set(text('commandIdentifierField'), quote(thingIdentifier))
    data.set(valueKey, writeNode(value, source))
    payload = jsonObject([[text('commandRootField'), jsonObject(data)]])
  }
  return {
    channel: text('commandTopicTemplate').replaceAll('{gatewayDeviceKey}', () => gateway),
    payload,
    payloadEncoding: 'TEXT',
    attributes: { qos: String(optionalInt(config, 'commandQos') ?? 1) },
  }
}

/** Jackson 的 String 反序列化会读取数字的词法原文（包括小数点和指数）及布尔值。 */
function dtoString(parent: Readonly<Record<string, unknown>>, key: string, sources: NumberSources): string | null {
  const value = parent[key]
  if (value == null) return null
  if (typeof value === 'string' || typeof value === 'boolean') return String(value)
  if (typeof value === 'number') return sources.slots.get(parent)?.get(key) ?? String(value)
  throw new TelemetryInputError(LEGACY_BODY_SHAPE_ERROR)
}

/** Jackson 对重复字段保留第一次的位置，取最后一次的值。 */
function member(object: Node | undefined, name: string): Node | undefined {
  if (object?.type !== 'object') return undefined
  return object.children?.findLast((entry) => entry.children?.[0]?.value === name)?.children?.[1]
}

function writeNode(node: Node, source: string): string {
  switch (node.type) {
    case 'object': {
      const fields = new Map<string, string>()
      for (const property of node.children ?? []) {
        const name = property.children?.[0]?.value
        const value = property.children?.[1]
        if (typeof name !== 'string' || value === undefined) throw new Error('JSON 属性节点不完整')
        fields.set(name, writeNode(value, source))
      }
      return jsonObject(fields)
    }
    case 'array':
      return '[' + (node.children ?? []).map((child) => writeNode(child, source)).join(',') + ']'
    case 'number':
      return jacksonNumberText(source.slice(node.offset, node.offset + node.length)) ?? quote(String(node.value))
    case 'string':
      return quote(node.value)
    case 'null':
    case 'boolean':
      return JSON.stringify(node.value)
    default:
      throw new Error('JSON 属性不能用作命令参数')
  }
}

function jsonObject(fields: Iterable<readonly [string, string]>): string {
  return '{' + Array.from(fields, ([key, value]) => quote(key) + ':' + value).join(',') + '}'
}

/** Jackson 的 Unicode 转义使用大写十六进制，双反斜线后面的 u 是普通文本。 */
function quote(value: string): string {
  return JSON.stringify(value).replace(/\\\\|\\u[0-9a-f]{4}/g, (escape) => escape.slice(0, 2) + escape.slice(2).toUpperCase())
}
