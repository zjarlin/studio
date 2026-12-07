/**
 * 装配工作台的**请求体**判据：复刻 `call.receive<T>()` 的 Jackson + Kotlin 默认值。
 *
 * `?id=` 的分档与判定顺序不在这里 —— 它被 controller 与 service 两侧共用
 * （数值判据必须发生在 service 里），所以放在 `backend/assembly-id.ts`。
 *
 * ## 请求体：Jackson + Kotlin 默认值的真实规则
 *
 * 这一层**不是**「必填字段检查」，是复刻 `call.receive<AssemblyConfiguration>()`。
 * 逐字段消融实测（`:48099`，`/tmp/ablate*.py`，每组只改一个键）得到的规则：
 *
 * | 形状 | 结果 |
 * | --- | --- |
 * | **非空属性缺失** | 400 `请求体缺失…`（`checkNotNullParameter` 那一层） |
 * | **可空/有默认值属性缺失** | 用 Kotlin 的默认值（`null` / `""` / `0` / `false` / `emptyList()`） |
 * | `String` 位置给数字/布尔 | **接受**，按 `String.valueOf` 转（`key: 1` → `"1"`） |
 * | `String` 位置给 `null` / 数组 / 对象 | 400 |
 * | `Long`/`Int` 位置给数字字符串 | 接受（`"1000"`）；小数**截断**（`1.9` → `1`） |
 * | `Long`/`Int` 位置给 `null` / 非数字 | 400 |
 * | `Boolean` 位置给 `null` | 400（`Object` → `false` 那条只对默认值成立） |
 * | `Boolean` 位置给 `""` / `"1"` / 小数 | 400 |
 * | `List` 位置给非数组 | 400；**缺失不是错**（默认 `emptyList()`） |
 * | 嵌套 `data class` 位置给非对象 / `null` | 400 |
 *
 * 三个「缺失不是错」必须记牢，否则会造出比 JVM 更严的接口：`components` /
 * `connections` / `properties` / `actions` / `events` / `protocol.properties`
 * **全都有 `emptyList()` 默认值**，`enabled` 有 `false`，`modelId` / `productId` /
 * `connectionId` / `protocol` 有 `null`。所以只有下面这八处是非空的：
 *
 * ```
 * AssemblyConfiguration          expectedRevision
 * ComponentConfiguration         key, instanceKey, title, modelId
 * ConnectionConfiguration        name, driverId, protocolCode, connectionString
 * PropertyConfiguration          key, connectionId
 * ActionBinding                  key
 * EventBinding                   key, subscription.address
 * AssemblyProtocolConfiguration  driverId, protocolCode
 * ProtocolPointConfiguration     key
 * ```
 *
 * `PropertyConfiguration` 的 `pointType` / `parameters` 与静态读字节码的结论
 * （那里的 `checkNotNullParameter` 确实在）**不一致**：实测缺这两个键是 200 路径。
 * 记在台账：`checkNotNullParameter` 只证明「传进去的值不能是 null」，不能证明
 * 「JSON 里必须有这个键」—— 有默认值时 Jackson 走的是另一个构造器。
 */

import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
export { assemblyOwnerAssetId, assemblyOwnerText, assemblyOwnerTextOf } from '../assembly-id.ts'

/** `PlatformWeb.kt` 的 `respondRequestBodyError()` 文案，逐字（与 `legacy-body.ts` 同源）。 */
export const ASSEMBLY_BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

// ------------------------------------------------------------------- 请求体

/** 请求体形状错误（Jackson 反序列化阶段失败的那一句）。 */
export function assemblyBodyShapeError(): Error {
  return platformError('validation', ASSEMBLY_BODY_SHAPE_ERROR)
}

function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Kotlin **非空** `String` 属性。
 *
 * 缺键或 `null` → 400；数字/布尔**接受**并转文本（`key: 1` → `"1"`，Jackson 的
 * `StringDeserializer` 行为）；数组/对象 → 400。
 */
export function requiredBodyText(
  body: Readonly<Record<string, unknown>>,
  field: string,
  exactText?: string | undefined,
): string {
  const value = body[field]
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    // Jackson 的 `StringDeserializer` 收数字时用的是 **JSON 原始 token 文本**：
    // `{"modelId":2120767884497321984}` 读到的是那串 19 位，而 `String(number)`
    // 会给 `2120767884497322000` —— 一个指不回任何模型的主键。原文由调用点提供
    // （旁表 / 原文索引），拿不到时才退回 `String(value)`（`1.0` → `"1"` 那条已知偏离）。
    return exactText ?? exactIntegerTextAt(body, field) ?? String(value)
  }
  throw assemblyBodyShapeError()
}

/**
 * Kotlin **可空** `String?` 属性。
 *
 * 缺键与 `null` 都回 `null`（Kotlin 默认值就是 `null`）；其余同
 * {@link requiredBodyText}（数字/布尔转文本，容器 400）。
 */
export function optionalBodyText(
  body: Readonly<Record<string, unknown>>,
  field: string,
  exactText?: string | undefined,
): string | null {
  const value = body[field]
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    // 同 {@link requiredBodyText}：19 位主键必须用原文。
    return exactText ?? exactIntegerTextAt(body, field) ?? String(value)
  }
  throw assemblyBodyShapeError()
}

/**
 * Kotlin **可空** `String?` 属性，但**只在有值时带上这个键**。
 *
 * `shared` 里是 `readAddress?: string`（不是 `readAddress?: string | undefined`），
 * 而仓库开着 `exactOptionalPropertyTypes`：`{ readAddress: undefined }` 编译不过。
 * 语义上也等价 —— 「JSON 里没这个键」与「给了 `null`」在 JVM 侧都落到 Kotlin 的
 * `null` 默认值，序列化回来的形状一致，所以缺席即可。
 */
export function optionalTextField<F extends string>(
  body: Readonly<Record<string, unknown>>,
  field: F,
): { [K in F]?: string } {
  const text = optionalBodyText(body, field)
  return (text === null ? {} : { [field]: text }) as { [K in F]?: string }
}

/**
 * Kotlin **非空** `List<T>` 属性，逐元素交给 `element` 收窄。
 *
 * 缺键 → `[]`（`emptyList()` 默认值，**不是** 400）；`null` / 非数组 → 400。
 */
export function bodyArrayOf<T>(
  body: Readonly<Record<string, unknown>>,
  field: string,
  element: (value: unknown, index: number) => T,
): readonly T[] {
  const value = body[field]
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value)) {
    throw assemblyBodyShapeError()
  }
  return value.map((item, index) => element(item, index))
}

/** Kotlin **可空**嵌套 `data class` 属性：缺键与 `null` 都回 `null`，非对象 400。 */
export function optionalBodyObject(
  body: Readonly<Record<string, unknown>>,
  field: string,
): Readonly<Record<string, unknown>> | null {
  const value = body[field]
  if (value === undefined || value === null) {
    return null
  }
  if (!isPlainObject(value)) {
    throw assemblyBodyShapeError()
  }
  return value
}

/** Kotlin **非空**嵌套 `data class` 属性（`ElementBinding.subscription` 那种）。 */
export function requiredBodyObject(
  body: Readonly<Record<string, unknown>>,
  field: string,
): Readonly<Record<string, unknown>> {
  const value = body[field]
  if (!isPlainObject(value)) {
    throw assemblyBodyShapeError()
  }
  return value
}

/** 数组元素的通用入口：非对象（含 `null`）一律 400，与 Jackson 读 `data class` 同。 */
export function bodyElement(value: unknown): Readonly<Record<string, unknown>> {
  if (!isPlainObject(value)) {
    throw assemblyBodyShapeError()
  }
  return value
}

/**
 * Kotlin `long` / `int`（Java 基本类型）属性。
 *
 * 数字直接收（小数**向零截断**，`1.9` → `1`）；数字字符串收（`"1000"` → `1000`，
 * `" 5 "` / `"+5"` 也收，Jackson 自己 trim）；`null` / 非数字串 / 越界 → 400。
 *
 * 返回 `number`：这些是毫秒、间隔、倍率，业务上不可能超过 `2^53`。
 */
export function bodyInteger(
  body: Readonly<Record<string, unknown>>,
  field: string,
  fallback: number,
): number {
  const value = body[field]
  if (value === undefined) {
    return fallback
  }
  const text = integerTextOf(value, field)
  const parsed = Number(text)
  if (!Number.isSafeInteger(parsed)) {
    throw assemblyBodyShapeError()
  }
  return parsed
}

/** Kotlin `double` 属性（`scale` / `offset` / `quadratic`）：小数原样，字符串收。 */
export function bodyDouble(
  body: Readonly<Record<string, unknown>>,
  field: string,
  fallback: number,
): number {
  const value = body[field]
  if (value === undefined) {
    return fallback
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length === 0) {
      throw assemblyBodyShapeError()
    }
    const parsed = Number(trimmed)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  throw assemblyBodyShapeError()
}

/**
 * Kotlin `Boolean` **非空**属性（`enabled: Boolean`，有默认值 `false`）。
 *
 * Jackson 的 `BooleanDeserializer`：真布尔、`"true"`/`"false"`（大小写不敏感、
 * 允许前后空白）、任意整数值（`0` → false，非零 → true）。`null` / `""` / `"1"` /
 * `1.5` 都是 400 —— 与 `legacyBodyBool` 的「`""` → `null`」那条**不同**：
 * 那边属性本身可空（`Boolean?`），这边是非空 `Boolean`，没有「空」这一档。
 */
export function bodyBool(
  body: Readonly<Record<string, unknown>>,
  field: string,
  fallback: boolean,
): boolean {
  const value = body[field]
  if (value === undefined) {
    return fallback
  }
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw assemblyBodyShapeError()
    }
    return value !== 0
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^true$/i.test(trimmed)) return true
    if (/^false$/i.test(trimmed)) return false
  }
  throw assemblyBodyShapeError()
}

/** `bodyInteger` 的文本抽取：只在这里做「截断 / trim / 符号」这一套。 */
function integerTextOf(value: unknown, field: string): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw assemblyBodyShapeError()
    }
    return String(Math.trunc(value))
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^[+-]?\d+$/.test(trimmed)) {
      throw assemblyBodyShapeError()
    }
    return trimmed
  }
  // `null`、布尔、数组、对象：Jackson 对基本类型 `long` 都拒（`null` 撞
  // `checkNotNullParameter`，其余撞类型不匹配）。
  throw assemblyBodyShapeError()
}

