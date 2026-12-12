/**
 * 通用 JSON 遥测解码：翻译 Kotlin `spi-iot-driver/mapping/JsonTelemetryMapper.kt`。
 *
 * 用于「没有专有编解码能力」的推送接入绑定（`capabilityKey` 为空）：设备把一包
 * JSON 发到某个主题，绑定配置里用路径从报文里取记录数组、来源编号与值，再按编号
 * 区间映射成物模型属性标识。它只产出归一后的属性事件，不碰数据库；落库、租户与
 * revision 守卫在 `iot-device` 的入站服务里。
 *
 * 路径语法与旧实现一致：去掉开头的 `$`、`.`，去掉末尾的 `[*]`，再按 `.` 切段。
 * 这不是 RFC 6901（`#` 指针）那套——绑定表单的路径选择器产出的是这种点号路径。
 *
 * 值里的数字按旧实现的 Jackson 口径保真：整数是 `Long` / `BigInteger`（精确），
 * 小数按 `Double` 写出。这里复用平台唯一的保真解析，避免在功能包里再造一套
 * 「哪些 token 要保留原文」的判据。
 */

import { jsonTokenText, parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'

/**
 * 「输入不合法」而非「服务端故障」的解码错误。
 *
 * 旧实现里这一类都走 Kotlin 的 `require(...)` / `IllegalArgumentException`，
 * Ktor 的 `StatusPages` 把它们统一映射成业务码 400。调用方据此区分 400 与 500
 * （报文本身不是合法 JSON、绑定配置不是合法 JSON 属于配置/数据故障，仍是 500）。
 */
export class TelemetryInputError extends Error {}

/** 时间字段的解释方式；缺省 `SECONDS` 与旧 Kotlin 配置默认值一致。 */
export type JsonTimestampUnit = 'SECONDS' | 'MILLIS' | 'ISO_LOCAL'

/** 一条编号区间映射。 */
export interface JsonTelemetryMapping {
  readonly indexMin: number
  readonly indexMax: number
  readonly indexSubtract?: number | undefined
  readonly sourceNodeKey: string
  readonly identifierPrefix: string
  readonly identifierWidth?: number | undefined
  /** 填了就覆盖「前缀 + 补零编号」，用于单个属性名不规则的通道。 */
  readonly identifier?: string | undefined
  readonly valuePath: string
}

/** 绑定/连接里通用 JSON 映射的配置形状。 */
export interface JsonTelemetryConfig {
  readonly recordsPath: string
  readonly timestampPath?: string | undefined
  readonly timestampUnit?: JsonTimestampUnit | undefined
  readonly zoneOffsetHours?: number | undefined
  readonly sourcePath: string
  readonly sourceNumberPattern: string
  readonly ignoredSources?: readonly string[] | undefined
  readonly mappings?: readonly JsonTelemetryMapping[] | undefined
}

/** 解码出的一条属性上报。 */
export interface JsonTelemetryEvent<EpochMillis = number> {
  readonly eventType: 'PROPERTY_REPORTED'
  /** 上报帧里的来源设备键；S7 这类不携带来源的帧与 Kotlin 一样是 `null`。 */
  readonly sourceNodeKey: string | null
  readonly thingIdentifier: string
  readonly value: unknown
  readonly occurredAtEpochMillis: EpochMillis
  readonly attributes: Readonly<Record<string, string>>
}

/**
 * 按配置解码一包 JSON 报文。
 *
 * 与旧实现同口径的几处「静默跳过」：
 * - 记录里没有来源字段 → 跳过；
 * - 来源在 `ignoredSources` → 跳过；
 * - 来源字符串不匹配 `sourceNumberPattern` 或第一个捕获组不是整数 → 跳过；
 * - 编号不落在任何 `indexMin..indexMax` 区间 → 跳过。
 *
 * 只有「记录路径不是数组」会抛错（旧实现的 `require`）：那是整包配置错位，
 * 继续静默产出 0 条会让接入看起来正常但永远没有数据。
 */
export function decodeJsonTelemetry(
  payload: Uint8Array | string,
  config: JsonTelemetryConfig,
  nowMillis: number = Date.now(),
  options: { preserveMissingValue?: boolean } = {},
): readonly JsonTelemetryEvent[] {
  const root = parseRoot(payload)
  const records = pathAt(root, config.recordsPath)
  if (!Array.isArray(records)) {
    // 空报文也落在这里：Kotlin 的 `readTree(empty)` 给出 MissingNode，
    // `atPath(...).isArray` 同样为假，最终是同一句 require 失败。
    throw new TelemetryInputError(`遥测记录路径不是数组: ${config.recordsPath}`)
  }
  const occurredAt = resolveTimestamp(root, config, nowMillis)
  const sourcePattern = new RegExp(config.sourceNumberPattern)
  const ignored = new Set(config.ignoredSources ?? [])
  const mappings = config.mappings ?? []
  const events: JsonTelemetryEvent[] = []
  for (const record of records) {
    if (record === null || typeof record !== 'object') continue
    const source = pathAt(record, config.sourcePath)
    if (typeof source !== 'string' || source === '') continue
    if (ignored.has(source)) continue
    const captured = sourcePattern.exec(source)?.[1]
    if (captured === undefined || !/^-?\d+$/.test(captured)) continue
    const index = Number(captured)
    if (!Number.isSafeInteger(index)) continue
    const mapping = mappings.find((entry) => index >= entry.indexMin && index <= entry.indexMax)
    if (mapping === undefined) continue
    const normalized = index - (mapping.indexSubtract ?? 0)
    const suffix = String(normalized).padStart(mapping.identifierWidth ?? 0, '0')
    const identifier = mapping.identifier !== undefined && mapping.identifier !== ''
      ? mapping.identifier
      : `${mapping.identifierPrefix}${suffix}`
    const value = pathAt(record, mapping.valuePath)
    events.push({
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: mapping.sourceNodeKey,
      thingIdentifier: identifier,
      // 预览信封把缺值显示为 null；入站聚合写侧要区分 SQL NULL 与显式上报的 JSON null。
      value: options.preserveMissingValue ? value : (value ?? null),
      occurredAtEpochMillis: occurredAt,
      attributes: { source },
    })
  }
  return events
}

/**
 * 把入站请求的载荷编码解码成文本。
 *
 * 与旧 `DriverCatalog` 的 `decode(encoding)` 同口径：HEX 先去掉全部空白再两两
 * 转字节，BASE64 用标准解码器，最后都按 UTF-8 解成文本。
 *
 * 这里**不用 `Buffer`**：本文件经 `iot-driver/backend/index.ts` 导出，而那个入口
 * 的注释承诺可以进浏览器产物（前端预览面板直接复用它）。`Buffer` 只在 Bun/Node
 * 存在，引入它会让浏览器侧在打包期报「node:buffer 解析失败」—— 而症状出现在
 * 前端构建上，离这行代码很远。
 *
 * 解码后的字节按 UTF-8 宽松解码（非法字节替换成 U+FFFD），与 Kotlin
 * `ByteArray.decodeToString()` 的默认行为一致。
 */

/**
 * 把绑定配置收窄成 {@link JsonTelemetryConfig}。
 *
 * 入站与两条预览前缀共用这一份解析，避免「预览能解、运行时不能解」这种只有上线后
 * 才发现的第二套判据。缺字段属于配置错误，不能用默认值掩盖：静默补默认值会让接入
 * 看起来成功却永远解出 0 条。
 *
 * 本函数住在驱动包而不是接入包：连接配置与通用映射的 schema 都由驱动包生产，
 * 预览端点也在驱动包，三者读同一份判据。`iot-device` 的推送入站从这里复用。
 *
 * 缺必填字段抛 {@link TelemetryInputError}：冻结 Kotlin 的 `readConfig()` 对同一批
 * 缺失抛 `IllegalArgumentException`，框架映射成业务 400。这里若抛普通错误会变成 500，
 * 让用户看到「服务器故障」而不是「配置没填完」。
 */
export function toJsonTelemetryConfig(config: Record<string, unknown>): JsonTelemetryConfig {
  const recordsPath = stringOrNull(config.recordsPath)
  const sourcePath = stringOrNull(config.sourcePath)
  const sourceNumberPattern = stringOrNull(config.sourceNumberPattern)
  if (recordsPath === null) throw new TelemetryInputError('物模型接入配置缺少 recordsPath')
  if (sourcePath === null) throw new TelemetryInputError('物模型接入配置缺少 sourcePath')
  if (sourceNumberPattern === null) throw new TelemetryInputError('物模型接入配置缺少 sourceNumberPattern')
  const mappings = Array.isArray(config.mappings)
    ? config.mappings.filter(isMapping).map(mappingOf)
    : []
  const singleMapping = singleMappingOf(config)
  /**
   * 两种模式都给不出映射时，解码必然产出 0 条事件。继续「成功返回空数组」会让
   * 面板显示「解析正常」，而现场永远收不到数据；冻结 Kotlin 在 `readConfig()`
   * 里就把空 `mappings` 列为缺失。单属性模式（`sourceIndex` + `valuePath`）是
   * 本仓保留的第二条入口，满足它时同样不算缺。
   */
  if (mappings.length === 0 && singleMapping === null) {
    throw new TelemetryInputError('物模型接入配置缺少 mappings')
  }
  const timestampPath = stringOrNull(config.timestampPath)
  const timestampUnit = stringOrNull(config.timestampUnit)
  return {
    recordsPath,
    sourcePath,
    sourceNumberPattern,
    ...(timestampPath === null ? {} : { timestampPath }),
    ...(timestampUnit === null ? {} : { timestampUnit: timestampUnit as JsonTelemetryConfig['timestampUnit'] }),
    ...(typeof config.zoneOffsetHours === 'number' ? { zoneOffsetHours: config.zoneOffsetHours } : {}),
    ...(Array.isArray(config.ignoredSources)
      ? { ignoredSources: config.ignoredSources.filter((item): item is string => typeof item === 'string') }
      : {}),
    // 单属性模式由面板写 `sourceIndex` + `valuePath`；旧配置只有这两项没有
    // `mappings` 时按同一编号合成一条区间，等价于旧前端 `syncGenericMapping()`。
    ...(mappings.length > 0
      ? { mappings }
      : singleMapping === null ? {} : { mappings: [singleMapping] }),
  }
}

/** 单属性模式的存量配置：`sourceIndex` + `valuePath`，没有 `mappings`。 */
function singleMappingOf(config: Record<string, unknown>): JsonTelemetryMapping | null {
  const sourceIndex = safeIntegerOf(config.sourceIndex)
  const valuePath = stringOrNull(config.valuePath)
  if (sourceIndex === null || valuePath === null) return null
  const thingIdentifier = stringOrNull(config.thingIdentifier)
  return {
    indexMin: sourceIndex,
    indexMax: sourceIndex,
    sourceNodeKey: stringOrNull(config.sourceNodeKey) ?? '',
    identifierPrefix: '',
    ...(thingIdentifier === null ? {} : { identifier: thingIdentifier }),
    valuePath,
  }
}

/**
 * 单属性模式里的编号：只接受安全整数 `number` 或十进制整数文本。
 *
 * 不用 `Number(value)`：它会把 `''` / `'  '` 变成 `0`、把 `true` 变成 `1`、
 * 把 `'12.0'` 变成 `12`，于是配置写错时预览与入站都仍「成功」，只是解到了
 * 另一个属性。布尔、空串、小数、对象一律当作「没有可用单属性映射」。
 */
function safeIntegerOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

type RawMapping = Record<string, unknown>

function isMapping(value: unknown): value is RawMapping {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function mappingOf(value: RawMapping): NonNullable<JsonTelemetryConfig['mappings']>[number] {
  const identifier = stringOrNull(value.identifier)
  return {
    indexMin: Number(value.indexMin ?? 0),
    indexMax: Number(value.indexMax ?? 0),
    ...(typeof value.indexSubtract === 'number' ? { indexSubtract: value.indexSubtract } : {}),
    sourceNodeKey: stringOrNull(value.sourceNodeKey) ?? '',
    identifierPrefix: stringOrNull(value.identifierPrefix) ?? '',
    ...(typeof value.identifierWidth === 'number' ? { identifierWidth: value.identifierWidth } : {}),
    ...(identifier === null ? {} : { identifier }),
    valuePath: stringOrNull(value.valuePath) ?? '',
  }
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * 报文编码 → 原始字节。
 *
 * S7 / Modbus 的解码器与 Kotlin 一样读 `ByteArray`（Modbus 是二进制帧，
 * 不能先过 UTF-8 文本），所以编码这一层必须同时提供文本与字节两个视图。
 * TEXT 按 UTF-8 编码 —— 与 Kotlin `String.encodeToByteArray()` 同口径。
 */
export function decodePayloadBytes(payload: string, encoding: string): Uint8Array {
  switch (encoding.toUpperCase()) {
    case 'TEXT':
      return new TextEncoder().encode(payload)
    case 'HEX':
      return parseHex(payload)
    case 'BASE64':
      return parseBase64(payload)
    default:
      throw new Error(`不支持的报文编码: ${encoding}`)
  }
}

export function decodePayloadText(payload: string, encoding: string): string {
  // TEXT 保持原文（不经过 UTF-8 往返），其余编码先解字节再宽松解码成文本。
  if (encoding.toUpperCase() === 'TEXT') return payload
  return new TextDecoder().decode(decodePayloadBytes(payload, encoding))
}

function parseHex(payload: string): Uint8Array {
  const normalized = payload.replace(/\s+/g, '')
  if (normalized.length % 2 !== 0) throw new TelemetryInputError('HEX 报文长度必须为偶数')
  if (!/^[0-9a-fA-F]*$/.test(normalized)) throw new TelemetryInputError('HEX 报文包含非法字符')
  const bytes = new Uint8Array(normalized.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(normalized.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

/**
 * 标准 BASE64（RFC 4648 字母表，允许换行与缺省填充）。
 *
 * `atob` 是浏览器与 Bun 共有的全局函数，但它只接受「无空白」的输入，并且缺省
 * 填充会抛错；旧实现的 `java.util.Base64.getDecoder()` 允许缺省填充、不接受
 * 空白。这里按后者归一：去空白、按 4 的倍数补 `=`。
 */
function parseBase64(payload: string): Uint8Array {
  const compact = payload.replace(/\s+/g, '')
  const padded = compact + '='.repeat((4 - (compact.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(padded)
  } catch {
    throw new TelemetryInputError('BASE64 报文不是合法编码')
  }
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/** 读取 JSON 点号路径；路径为空或 `$` 时返回根节点。 */
export function pathAt(root: unknown, path: string): unknown {
  const segments = path
    .replace(/^\$/, '')
    .replace(/^\./, '')
    .replace(/\[[*]\]$/, '')
    .split('.')
    .filter((segment) => segment !== '')
  let current: unknown = root
  for (const segment of segments) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[segment]
    if (current === undefined) return undefined
  }
  return current
}

function parseRoot(payload: Uint8Array | string): unknown {
  const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload)
  // 空文本交给上面的「记录路径不是数组」判定，与 Kotlin 的 MissingNode 同结果；
  // 非法 JSON 则保持普通错误（JacksonException 在旧实现里落到 500）。
  if (text.trim() === '') return undefined
  try {
    // 旧实现用 Jackson `readTree`，整数是 `Long` / `BigInteger`，不经 double。
    // 普通 `JSON.parse` 会把 19 位整数舍成附近另一个数，落库后就是值错；
    // 这里用平台唯一的保真解析（普通数字仍是 `number`，只有两种写法不同的 token
    // 才换成 `JSON.rawJSON` 标记），后续 `JSON.stringify` 会按原文写回。
    return parseJsonPreservingNumbers(text)
  } catch {
    throw new Error('遥测报文不是有效 JSON')
  }
}

function resolveTimestamp(root: unknown, config: JsonTelemetryConfig, nowMillis: number): number {
  const raw = config.timestampPath === undefined ? undefined : pathAt(root, config.timestampPath)
  // 保真标记（`JSON.rawJSON`）的原型是 `null`，`String()` 会抛 `TypeError`；
  // 旧实现从 Jackson 节点取的是 token 原文，所以这里先取原文再转文本。
  const text = raw === undefined || raw === null ? '' : (jsonTokenText(raw) ?? String(raw)).trim()
  if (text === '') return nowMillis
  switch (config.timestampUnit ?? 'SECONDS') {
    case 'SECONDS':
      return integerMillis(text) * 1_000
    case 'MILLIS':
      return integerMillis(text)
    case 'ISO_LOCAL':
      return isoLocalMillis(text, config.zoneOffsetHours ?? 0)
    default:
      throw new Error(`不支持的时间单位: ${String(config.timestampUnit)}`)
  }
}

function integerMillis(text: string): number {
  // 对应 Kotlin `String.toLong()`：格式错或溢出都是 NumberFormatException，
  // 继承 IllegalArgumentException，于是映射成 400。
  if (!/^-?\d+$/.test(text)) throw new TelemetryInputError(`时间字段不是整数: ${text}`)
  const value = Number(text)
  if (!Number.isSafeInteger(value)) throw new TelemetryInputError(`时间字段超出安全整数范围: ${text}`)
  return value
}

/**
 * 解析不带时区的本地时间（`2024-08-23T16:00:00`），按配置的小时偏移换算。
 *
 * 旧实现用 `LocalDateTime.parse(...).toInstant(ZoneOffset.ofHours(...))`：
 * 没有偏移后缀的时间原本就表示「设备本地墙上时间」，用固定小时偏移换算成 UTC。
 * 带 `Z` 或 `+08:00` 后缀的字符串在这里也接受，`Date.parse` 会优先采用它自带的偏移。
 */
function isoLocalMillis(text: string, zoneOffsetHours: number): number {
  const withOffset = /(?:Z|[+-]\d{2}:?\d{2})$/.test(text)
  const parsed = withOffset
    ? Date.parse(text)
    : Date.parse(appendOffset(text, zoneOffsetHours))
  if (Number.isNaN(parsed)) throw new Error(`时间字段不是合法的 ISO 本地时间: ${text}`)
  return parsed
}

function appendOffset(text: string, zoneOffsetHours: number): string {
  const sign = zoneOffsetHours < 0 ? '-' : '+'
  const absolute = Math.abs(zoneOffsetHours)
  const hours = String(Math.trunc(absolute)).padStart(2, '0')
  const minutes = String(Math.round((absolute - Math.trunc(absolute)) * 60)).padStart(2, '0')
  return `${text}${sign}${hours}:${minutes}`
}
