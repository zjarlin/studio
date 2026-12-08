/**
 * 驱动报文预览的纯计算实现。
 *
 * 冻结 Kotlin 的两组同名端点共用 `DriverCatalog.decode()` 与
 * `DriverCatalog.encode().toPreview()`：
 *
 * - `/iot/ingestion/decode-preview`、`/iot/ingestion/encode-preview` 是协议接入面板；
 * - `/iot/driver/decode-preview`、`/iot/driver/encode-preview` 是驱动面板。
 *
 * 两条前缀在 JVM 上只是同一个 Controller 家族的两处挂载，判据完全一致。
 * TS 把这份判据放在驱动包（能力目录与通用映射的所在地），接入包再从
 * `@zjarlin/iot-driver-ui/backend` 复用，避免两份「预览能过、入站不能解」的实现。
 *
 * 能力键为空（或缺省 / 全空白）时走通用 JSON 映射与模板编码。非空时分发到
 * 能力目录：不存在与不支持该操作是用户输入错误（400）；能力存在且声明支持，
 * 但 TS 侧还没有专有编解码器注册表时是迁移缺口（500），不能伪装成空结果。
 *
 * 这里不碰数据库、不建立真实连接。预览只回答「按当前配置，这一帧会解出什么」
 * 与「按当前模板，会生成什么报文」。
 */
import {
  decodeJsonTelemetry,
  decodePayloadText,
  TelemetryInputError,
  toJsonTelemetryConfig,
} from './mapping/json-telemetry.ts'
import { listCapabilities } from './catalog/capability-catalog.ts'
import { LEGACY_BODY_SHAPE_ERROR, receiveJsonBody } from '@zjarlin/platform-http/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt, parseJsonWithNumberSources, type NumberSources } from '@zjarlin/json-kit/shared'

/** 预览方向；与前端 `IngestionPreviewMode` 逐字一致。 */
export type DriverPreviewMode = 'decode' | 'encode'

/** 解析后的请求体与同一棵树的数字原文索引。 */
export interface DriverPreviewBody {
  readonly body: Readonly<Record<string, unknown>>
  readonly sources: NumberSources
}

/** 一条已渲染的模板值；`original` 是待写回目标槽位的 19 位整数原文。 */
interface RenderedValue {
  readonly value: unknown
  readonly original?: string | undefined
}

/** 模板求值上下文；`parameters` 的父容器用于复制 19 位整数原文。 */
class TemplateContext {
  constructor(
    private readonly parameters: unknown,
    private readonly parametersParent: object,
    private readonly thingIdentifier: string,
    private readonly sourceNodeKey: string,
    private readonly attributes: Readonly<Record<string, string>>,
  ) {}

  resolve(path: string): RenderedValue {
    if (path === 'parameters') {
      return {
        value: this.parameters,
        ...(typeof this.parameters === 'number'
          ? { original: exactIntegerTextAt(this.parametersParent, 'parameters') }
          : {}),
      }
    }
    if (path === 'thingIdentifier') return { value: this.thingIdentifier }
    if (path === 'sourceNodeKey') return { value: this.sourceNodeKey }
    if (path.startsWith('parameters.')) {
      const key = path.slice('parameters.'.length)
      if (!isObject(this.parameters)) {
        throw new TelemetryInputError(`命令参数不存在: ${path}`)
      }
      if (!Object.prototype.hasOwnProperty.call(this.parameters, key)) {
        throw new TelemetryInputError(`命令参数不存在: ${path}`)
      }
      const value = this.parameters[key]
      return {
        value,
        ...(typeof value === 'number'
          ? { original: exactIntegerTextAt(this.parameters, key) }
          : {}),
      }
    }
    if (path.startsWith('attributes.')) {
      const key = path.slice('attributes.'.length)
      if (!Object.prototype.hasOwnProperty.call(this.attributes, key)) {
        throw new TelemetryInputError(`命令属性不存在: ${path}`)
      }
      return { value: this.attributes[key] }
    }
    throw new TelemetryInputError(`不支持的命令模板变量: ${path}`)
  }
}

/**
 * 协议预览服务。
 *
 * `sources` 来自请求体解析层的同一次 `JSON.parse`：`qos` 这类位置要区分
 * `1` 与 `1.0`（Jackson 的 `intValue()` 只接受整数节点），参数的 19 位原文
 * 也靠同一棵树的旁表写回。
 */
export function previewDriverPayload(mode: DriverPreviewMode, parsed: DriverPreviewBody): unknown {
  try {
    return mode === 'decode'
      ? decodePreview(parsed.body)
      : encodePreview(parsed.body, parsed.sources)
  } catch (error) {
    if (error instanceof TelemetryInputError) {
      throw platformError('validation', error.message)
    }
    throw error
  }
}

/** 解码预览：能力键为空时按通用 JSON 映射解出属性事件。 */
function decodePreview(body: Readonly<Record<string, unknown>>): unknown {
  // 按 Kotlin 数据类反序列化的顺序判形状：缺键、类型不对都是同一句 body-shape 400。
  const capabilityKey = capabilityKeyOf(body.capabilityKey)
  requiredTextOf(body, 'channel')
  const payload = requiredTextOf(body, 'payload')
  const payloadEncoding = payloadEncodingOf(body.payloadEncoding)
  const config = requiredObjectOf(body, 'config')
  attributesOf(body.attributes)
  optionalObjectOf(body.context)

  // 与 Kotlin 同序：先把载荷解成文本（坏 HEX / BASE64 是输入错误 400），
  // 再按能力键分发。
  const text = decodePayloadText(payload, payloadEncoding)
  requireCodec(capabilityKey, 'DECODE')
  return decodeJsonTelemetry(text, toJsonTelemetryConfig(config))
}

/** 编码预览：按 `outbound` 模板渲染频道、载荷与 MQTT 属性。 */
function encodePreview(body: Readonly<Record<string, unknown>>, sources: NumberSources): unknown {
  const capabilityKey = capabilityKeyOf(body.capabilityKey)
  const sourceNodeKey = optionalTextOf(body, 'sourceNodeKey') ?? ''
  const thingIdentifier = requiredTextOf(body, 'thingIdentifier')
  if (!Object.prototype.hasOwnProperty.call(body, 'parameters') || body.parameters === null) {
    throw bodyShapeError()
  }
  const parameters = body.parameters
  const config = requiredObjectOf(body, 'config')
  const attributes = attributesOf(body.attributes)

  requireCodec(capabilityKey, 'ENCODE')
  return encodeGeneric(body, sources, config, {
    sourceNodeKey,
    thingIdentifier,
    parameters,
    attributes,
  })
}

/**
 * 四条预览端点共用的请求入口。
 *
 * `receiveJsonBody()` 先按 `call.receive<T>()` 的判据判 Content-Type、空体与
 * 顶层形状；随后 `parseJsonWithNumberSources()` 再解一次原文，并同时交回
 * 「值」与「数字原文索引」。后者必须来自**同一棵树** —— 拿首次解析的值去查
 * 第二次解析的 `WeakMap` 永远查不到，`qos: 1.0` 与 19 位整数都会退回旧值。
 */
export function receiveDriverPreviewBody(
  rawBody: string,
  contentType: string | null,
): DriverPreviewBody {
  receiveJsonBody(rawBody, contentType)
  const parsed = parseJsonWithNumberSources(rawBody)
  return {
    body: parsed.value as Readonly<Record<string, unknown>>,
    sources: parsed.sources,
  }
}

/** 能力键为空或全空白时走通用 JSON 映射；与 Kotlin `takeIf(String::isNotBlank)` 一致。 */
function capabilityKeyOf(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw bodyShapeError()
  return value.trim() === '' ? null : value
}

/**
 * 能力分发。
 *
 * - 不存在：旧 `requireBinding()` 的 `IllegalArgumentException`，业务 400；
 * - 存在但不支持该操作：`require(...)` 的 400；
 * - 存在且支持：TS 还没有对应编解码器，普通错误 → 500，明确暴露迁移缺口。
 */
function requireCodec(capabilityKey: string | null, operation: 'DECODE' | 'ENCODE'): void {
  if (capabilityKey === null) return
  const capability = listCapabilities().find((item) => item.capabilityKey === capabilityKey)
  if (capability === undefined) {
    throw new TelemetryInputError(`专有编解码能力不存在: ${capabilityKey}`)
  }
  if (!capability.operations.includes(operation)) {
    throw new TelemetryInputError(
      `专有编解码能力不支持${operation === 'DECODE' ? '解码' : '编码'}: ${capabilityKey}`,
    )
  }
  throw new Error(`专有编解码能力未迁移: ${capabilityKey}`)
}

/** 编码：`ThingModelIngestionRuntime.encode()` 的模板语义。 */
function encodeGeneric(
  body: Readonly<Record<string, unknown>>,
  sources: NumberSources,
  config: Readonly<Record<string, unknown>>,
  command: {
    readonly sourceNodeKey: string
    readonly thingIdentifier: string
    readonly parameters: unknown
    readonly attributes: Readonly<Record<string, string>>
  },
): unknown {
  if (!Object.prototype.hasOwnProperty.call(config, 'outbound')) {
    throw new TelemetryInputError('物模型接入配置缺少 outbound')
  }
  const outboundObject = isObject(config.outbound) ? config.outbound : null
  const channelTemplate = outboundObject?.channelTemplate
  if (typeof channelTemplate !== 'string') {
    throw new TelemetryInputError('物模型接入配置缺少 outbound.channelTemplate')
  }
  if (outboundObject === null || !Object.prototype.hasOwnProperty.call(outboundObject, 'payloadTemplate')) {
    throw new TelemetryInputError('物模型接入配置缺少 outbound.payloadTemplate')
  }
  const context = new TemplateContext(
    command.parameters,
    body,
    command.thingIdentifier,
    command.sourceNodeKey,
    command.attributes,
  )
  const integerSlots: WeakMap<object, Map<string, string>> = new WeakMap()
  const rendered = renderNode(
    outboundObject.payloadTemplate,
    context,
    outboundObject,
    'payloadTemplate',
    integerSlots,
  )
  const payload = serializeRendered(rendered, integerSlots)
  const qos = qosOf(outboundObject, sources)
  return {
    channel: renderText(channelTemplate, context),
    payload,
    payloadEncoding: 'TEXT',
    attributes: qos === null ? {} : { qos },
  }
}

/**
 * 递归渲染模板。
 *
 * 字符串整串命中 `{path}` 时保留替换值的 JSON 类型；否则按内嵌占位符替换成文本。
 * 模板自己带 19 位整数时从原父容器取原文；参数被搬到新键或数组下标时由
 * `integerSlots` 记录目标槽位。
 */
function renderNode(
  node: unknown,
  context: TemplateContext,
  parent: object,
  slot: string | number,
  integerSlots: WeakMap<object, Map<string, string>>,
): RenderedValue {
  if (Array.isArray(node)) {
    const result: unknown[] = []
    for (const [index, item] of node.entries()) {
      const rendered = renderNode(item, context, node, index, integerSlots)
      result.push(rendered.value)
      recordInteger(integerSlots, result, index, rendered.original)
    }
    return { value: result }
  }
  if (isObject(node)) {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(node)) {
      const rendered = renderNode(item, context, node, key, integerSlots)
      result[key] = rendered.value
      recordInteger(integerSlots, result, key, rendered.original)
    }
    return { value: result }
  }
  if (typeof node === 'string') {
    const exact = exactPlaceholderOf(node)
    if (exact !== null) return context.resolve(exact)
    return { value: renderText(node, context) }
  }
  if (typeof node === 'number') {
    const original = exactIntegerTextAt(parent, slot)
    return original === undefined ? { value: node } : { value: node, original }
  }
  return { value: node }
}

/** 整串占位符；`{parameters}` / `{thingIdentifier}` / `{attributes.qos}` 等。 */
function exactPlaceholderOf(template: string): string | null {
  const match = /^\{([^{}]+)\}$/.exec(template)
  return match === null ? null : match[1] ?? null
}

/**
 * 内嵌占位符只接受文本值。
 *
 * Kotlin 的 `JsonNode.stringValue()` 对数字、布尔、对象、数组都抛错，只有字符串
 * 节点返回文本；这里同样不静默 `String()`，否则预览会显示一份从未生成成功的报文。
 */
function renderText(template: string, context: TemplateContext): string {
  return template.replace(/\{([^{}]+)\}/g, (_match, path: string) => {
    const resolved = context.resolve(path).value
    if (typeof resolved !== 'string') {
      throw new TelemetryInputError(`命令模板变量不是文本: ${path}`)
    }
    return resolved
  })
}

/** 新容器的整数旁表；按容器懒建，避免给没有 19 位整数的模板付分配成本。 */
function recordInteger(
  slots: WeakMap<object, Map<string, string>>,
  container: object,
  slot: string | number,
  original: string | undefined,
): void {
  if (original === undefined) return
  let entries = slots.get(container)
  if (entries === undefined) {
    entries = new Map()
    slots.set(container, entries)
  }
  entries.set(String(slot), original)
}

/**
 * 序列化渲染结果，同时保住两种原文：
 *
 * - 直接搬运的原容器仍在 json-kit 的旁表里，查 {@link exactIntegerTextAt}；
 * - 搬到新键或新数组下标的整数，查本次渲染的 `integerSlots`。
 */
function serializeRendered(
  rendered: RenderedValue,
  slots: WeakMap<object, Map<string, string>>,
): string {
  const rawJson = (JSON as unknown as { rawJSON?: (text: string) => unknown }).rawJSON
  if (rawJson === undefined) return JSON.stringify(rendered.value) ?? 'null'
  if (typeof rendered.value === 'number' && rendered.original !== undefined) {
    return JSON.stringify(rawJson(rendered.original))
  }
  if (rendered.value !== null && typeof rendered.value === 'object') {
    return JSON.stringify(rendered.value, replacerOf(slots, rawJson)) ?? 'null'
  }
  return JSON.stringify(rendered.value) ?? 'null'
}

function replacerOf(
  slots: WeakMap<object, Map<string, string>>,
  rawJson: (text: string) => unknown,
): (this: unknown, key: string, value: unknown) => unknown {
  return function replacer(this: unknown, key: string, value: unknown): unknown {
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value
    if (this === null || typeof this !== 'object') return value
    const original = slots.get(this)?.get(key) ?? exactIntegerTextAt(this, key)
    if (original === undefined || JSON.stringify(value) === original) return value
    return rawJson(original)
  }
}

/**
 * `qos` 只在存在时输出；按 Jackson 3 的 `JsonNode.intValue()` 取整。
 *
 * 实测（Jackson 3.1.5）：整数字面量和「小数部分为零」的小数都接受，例如
 * `1.0` / `1e2` / `2.9999999999999999999`；`1.5` / 布尔 / 字符串 / `null`
 * / 对象 / 数组抛 `JsonNodeException`；超出 int32 范围的整数也抛。这里按
 * 原文 token 还原这组判据，不做 `Math.trunc()`，避免把 `1.5` 静默截成 `1`。
 */
function qosOf(
  outbound: Readonly<Record<string, unknown>>,
  sources: NumberSources,
): string | null {
  if (!Object.prototype.hasOwnProperty.call(outbound, 'qos')) return null
  const token = sources.slots.get(outbound as object)?.get('qos')
  const decimal = token === undefined ? null : decimalOf(token)
  const value = decimal === null ? null : boundedIntegerOf(decimal)
  if (value === null) {
    throw new TelemetryInputError('物模型接入配置的 outbound.qos 必须是整数')
  }
  return value.toString()
}

/**
 * JSON 数字 token → 十进制整数展开的系数与指数。
 *
 * `1e2` → `{coefficient: 1n, exponent: 2n}`，`1.0` → `{coefficient: 10n, exponent: -1n}`。
 * 只接受 RFC 8259 的数字写法；越界的指数不展开，避免构造巨大 `BigInt`。
 */
function decimalOf(token: string): { readonly coefficient: bigint; readonly exponent: bigint } | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(token)
  if (match === null) return null
  const sign = match[1] ?? ''
  const whole = match[2] ?? ''
  const fraction = match[3] ?? ''
  const exponent = BigInt(match[4] ?? '0')
  if (exponent > 1000n || exponent < -1000n) return null
  const digits = `${whole}${fraction}`
  const coefficient = BigInt(`${sign}${digits}`)
  return { coefficient, exponent: exponent - BigInt(fraction.length) }
}

/**
 * 展开 `coefficient * 10^exponent`，只接受可以写整数的底数，且结果落在 int32 内。
 *
 * 指数超过 12 位时直接拒绝：int32 最多 10 位十进制数，继续构造 `10n ** 1000n`
 * 没有意义；负指数超过 12 位也不可能得到非零整数。
 */
function boundedIntegerOf(decimal: { readonly coefficient: bigint; readonly exponent: bigint }): bigint | null {
  if (decimal.exponent > 12n || decimal.exponent < -12n) return null
  return integerOf(decimal)
}

/** 展开系数与指数，非整数返回 `null`。 */
function integerOf(decimal: { readonly coefficient: bigint; readonly exponent: bigint }): bigint | null {
  if (decimal.exponent >= 0n) {
    return decimal.coefficient * (10n ** decimal.exponent)
  }
  const divisor = 10n ** -decimal.exponent
  return decimal.coefficient % divisor === 0n ? decimal.coefficient / divisor : null
}

function requiredTextOf(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string') throw bodyShapeError()
  return value
}

function optionalTextOf(body: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = body[key]
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw bodyShapeError()
  return value
}

function payloadEncodingOf(value: unknown): string {
  if (value === undefined) return 'TEXT'
  if (value === 'TEXT' || value === 'HEX' || value === 'BASE64') return value
  throw bodyShapeError()
}

function requiredObjectOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, unknown>> {
  const value = body[key]
  if (!isObject(value)) throw bodyShapeError()
  return value
}

function optionalObjectOf(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value === undefined || value === null) return null
  if (!isObject(value)) throw bodyShapeError()
  return value
}

function attributesOf(value: unknown): Readonly<Record<string, string>> {
  if (value === undefined) return {}
  if (!isObject(value)) throw bodyShapeError()
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') throw bodyShapeError()
    result[key] = item
  }
  return result
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function bodyShapeError(): Error {
  return platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}
