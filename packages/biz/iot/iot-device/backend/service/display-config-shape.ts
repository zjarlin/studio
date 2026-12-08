/**
 * 设备 `display_config` 的用户输入 → **复合对象**（`IotDeviceDisplayConfig` 的形状）。
 *
 * ## 为什么要单独一层
 *
 * 写侧有两个入口会碰到这一列：
 *
 * - {@link readAssetBody}（`asset-body-rules.ts`）把请求体翻成入库文本；
 * - {@link normalizeDisplayConfig}（`grm-asset-read.ts`）把库里的文本翻成视图。
 *
 * JVM 在**反序列化的那一刻**就完成了 tagged 展开（`IotDeviceDisplayConfigDeserializer`），
 * 所以落库的是复合对象；读回时只会看到 `twoDimensional` / `threeDimensional`。
 * TS 若只在读侧展开，库里的 `{"type":"2d",...}` 会一直留着，写回包与 `get`
 * 就会看到两套形状。这里把「tagged → 复合」做成一个纯函数，两处共用。
 *
 * ## 判据（`:48099` 实测，2026-12-08）
 *
 * | 输入 | 结果 |
 * --- | --- |
 * | `{"type":"2d","x":1,"y":2,"width":3,"height":4}` | `twoDimensional` 取自身四键，`threeDimensional: null` |
 * | `{"type":"3d","x":1,"z":3,"angle":4,"moduleName":"cab"}` | `threeDimensional` 取自身五键，`twoDimensional: null` |
 * | `{"type":" 2d ","x":1}` | 同上（`trim()` 后比较，大小写敏感） |
 * | `{"type":"2D"}` / `{"type":"4d"}` / `{"type":2}` / `{"type":true}` | 400 `不支持的设备展示配置类型: <原文>` |
 * | `{"type":"  "}` | 复合分支（空串降级），**原样保留** `type` 键 |
 * | `{"type":null}` | 复合分支（`asString()` 给 `"null"`，即 `null` 也当「没有 type」） |
 * | `{"type":{}}` / `{"type":[]}` | 400（Jackson `asString()` 不能强转容器） |
 * | 无 `type` 的复合对象 | 原行为：`twoDimensional` / `threeDimensional` 缺省为 `null`，未知键保留 |
 *
 * 复合分支里两个已知键必须是**对象或 null**，否则 400
 * `设备展示配置字段 <name> 必须是 JSON 对象`。
 *
 * ## 数值字段的宽口径（照 Jackson `toDouble()`）
 *
 * `x` / `y` / `z` / `width` / `height` / `angle` 接受 JSON 数字与字符串数字；
 * 字符串走 Java 的 `Double.parseDouble` 口径 —— `"1d"` / `"1f"` / `"+1"` / `".5"`
 * / `"1e3"` / `"NaN"` / `"Infinity"` 都收，`"0x10"` / `"1,5"` / `"--1"` 400。
 * 空串 / 纯空白 / `null` / 缺键都给 `null`。布尔与数组 400。
 *
 * 非有限数（`NaN` / `±Infinity`）**不能**直接 `JSON.stringify`：那会写成 `null` 而不是
 * JVM 的 `"NaN"` 字符串。所以输入侧把它们排成字符串，输出侧（{@link normalizeDisplayConfig}）
 * 再把这种字符串读成同形字符串，与 JVM 的 `jsonb → Double → String` 往返一致。
 */
import { copyIntegerText } from '@zjarlin/json-kit/shared'
import { platformError } from '@zjarlin/platform-http-contract/shared'

/** 复合对象的展开结果；`twoDimensional` / `threeDimensional` 两个键**恒在**。 */
export interface DisplayConfigShape {
  readonly twoDimensional: Record<string, unknown> | null
  readonly threeDimensional: Record<string, unknown> | null
  readonly [extra: string]: unknown
}

/** 两个已知子对象；键序照 DTO 的字段声明序。 */
const TWO_DIMENSIONAL_KEYS = ['x', 'y', 'height', 'width'] as const
const THREE_DIMENSIONAL_KEYS = ['x', 'y', 'z', 'angle'] as const

/**
 * 输入 → 复合对象；形状不合法时抛 400。
 *
 * 只接受「已经是对象」的输入：字符串解包在调用方完成（`asset-body-rules.ts` 的
 * legacy 字符串分支负责 trim / 空串报错，`grm-asset-read.ts` 的 `jsonObjectOf`
 * 负责库内文本解析）。
 */
export function displayConfigShapeOf(input: Readonly<Record<string, unknown>>): DisplayConfigShape {
  const type = displayConfigTypeOf(input)
  if (type === null) return compositeOf(input)
  if (type === '2d') {
    return {
      twoDimensional: twoDimensionalOf(input),
      threeDimensional: null,
    }
  }
  if (type === '3d') {
    return {
      twoDimensional: null,
      threeDimensional: threeDimensionalOf(input),
    }
  }
  throw platformError('validation', `不支持的设备展示配置类型: ${type}`)
}

/**
 * `type` 的判定，三种结果：
 *
 * - `null`：没有 `type`、`null`、空串/纯空白 → 走复合分支；
 * - `'2d'` / `'3d'`：tagged 分支；
 * - 其它字符串：原样交给调用方报 `不支持的设备展示配置类型: <它>`。
 *
 * 容器（对象 / 数组）在 JVM 上炸在 `asString()`，这里同样 400，但文案取不出原文，
 * 统一给「不支持」那句 —— 状态码与行为一致，文案不比 JVM 更细。
 */
function displayConfigTypeOf(input: Readonly<Record<string, unknown>>): string | null {
  const raw = input.type
  if (raw === null || raw === undefined) return null
  // 保真数字标记（`JSON.rawJSON`）在 JVM 侧只是一个数字 token，`asString()` 给出原文。
  const token = isRawJsonToken(raw as object) ? (raw as { rawJSON: string }).rawJSON : undefined
  if (token !== undefined) return token
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed.length === 0 ? null : trimmed
  }
  // Jackson 对布尔 / 数字的 `asString()` 会给出 `true` / `2`，落到默认分支报不支持；
  // 对容器则是 `asString()` 直接抛。两者都是 400。
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
  throw platformError('validation', '不支持的设备展示配置类型: [object]')
}

/** 复合分支：只认两个已知键，其余原样保留（键序：两个已知键在前）。 */
function compositeOf(input: Readonly<Record<string, unknown>>): DisplayConfigShape {
  const two = optionalObjectOf(input, 'twoDimensional')
  const three = optionalObjectOf(input, 'threeDimensional')
  const result: Record<string, unknown> = {
    twoDimensional: two === null ? null : twoDimensionalOf(two),
    threeDimensional: three === null ? null : threeDimensionalOf(three),
  }
  // 扩展字段原样保留；19 位整数的原文要跟着搬到**最终容器**上 —— 保真序列化按
  // 「父容器 + 槽位」查旁表，搬到中间对象上等于没搬。
  for (const [key, value] of Object.entries(input)) {
    if (key === 'twoDimensional' || key === 'threeDimensional') continue
    result[key] = value
    copyIntegerText(input, result, key)
  }
  return result as DisplayConfigShape
}

/** `optionalObject`：缺键 / `null` → `null`；对象 → 自身；其余 400。 */
function optionalObjectOf(
  input: Readonly<Record<string, unknown>>,
  name: 'twoDimensional' | 'threeDimensional',
): Readonly<Record<string, unknown>> | null {
  if (!Object.hasOwn(input, name)) return null
  const value = input[name]
  if (value === null || value === undefined) return null
  if (typeof value === 'object' && !Array.isArray(value) && !isRawJsonToken(value)) {
    return value as Readonly<Record<string, unknown>>
  }
  throw platformError('validation', `设备展示配置字段 ${name} 必须是 JSON 对象`)
}

function twoDimensionalOf(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of TWO_DIMENSIONAL_KEYS) result[key] = optionalDoubleOf(input, key)
  return result
}

function threeDimensionalOf(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of THREE_DIMENSIONAL_KEYS) result[key] = optionalDoubleOf(input, key)
  result.moduleName = optionalStringOf(input, 'moduleName')
  return result
}

/** 数值字段：数字 / 字符串数字 / `null` / 缺键；其余 400。 */
function optionalDoubleOf(input: Readonly<Record<string, unknown>>, name: string): unknown {
  if (!Object.hasOwn(input, name)) return null
  const value = input[name]
  if (value === null || value === undefined) return null
  // 保真数字标记（`JSON.rawJSON`）是数字 token：按原文走 `Double.parseDouble` 口径。
  if (typeof value === 'object' && isRawJsonToken(value)) {
    return javaDoubleOfString((value as { rawJSON: string }).rawJSON, name)
  }
  if (typeof value === 'number') return javaDoubleOfNumber(value)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    return javaDoubleOfString(trimmed, name)
  }
  throw platformError('validation', `设备展示配置字段 ${name} 必须是数字`)
}

/** `moduleName`：字符串 / `null` / 缺键；其余 400（空串是合法值）。 */
function optionalStringOf(input: Readonly<Record<string, unknown>>, name: string): string | null {
  if (!Object.hasOwn(input, name)) return null
  const value = input[name]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw platformError('validation', `设备展示配置字段 ${name} 必须是字符串`)
}

/** JSON 数字：有限值留 `number`，非有限值转成 JVM 读回时的字符串形状。 */
function javaDoubleOfNumber(value: number): number | string {
  if (Number.isFinite(value)) return value
  return value === Infinity ? 'Infinity' : value === -Infinity ? '-Infinity' : 'NaN'
}

/**
 * 字符串数字：`Double.parseDouble` 的宽口径。
 *
 * 先排除 `0x` 前缀（JS 的 `Number()` 会把 `"0x10"` 读成 16，Java 不认），
 * 再按 JS 数值解析；`"1d"` / `"1f"` 是 Java 的 float 后缀，单独剥掉。
 * `Number()` 还认 `"Infinity"` / `"-Infinity"`，与 Java 一致。
 *
 * `1e400` 在 Java 里是 `Infinity`（溢出到无穷），JS 的 `Number()` 也是 `Infinity`，
 * 所以直接归一成字符串 `"Infinity"`。
 */
function javaDoubleOfString(text: string, name: string): number | string {
  const invalid = (): never => {
    throw platformError('validation', `设备展示配置字段 ${name} 必须是数字`)
  }
  if (/^[+-]?0[xX]/.test(text)) return invalid()
  const withoutSuffix = /[dDfF]$/.test(text) ? text.slice(0, -1) : text
  const parsed = Number(withoutSuffix)
  if (Number.isNaN(parsed)) {
    // Java 的 `Double.parseDouble("NaN")` 是合法值；JS 的 `Number("NaN")` 同样是 NaN，
    // 两者在这里必须分开：前者进库后读回是字符串，后者是 400。
    if (withoutSuffix === 'NaN') return 'NaN'
    return invalid()
  }
  if (parsed === Infinity) return 'Infinity'
  if (parsed === -Infinity) return '-Infinity'
  return parsed
}

/**
 * `JSON.rawJSON` 标记（原型为 `null` 且带 `rawJSON` 字符串）。
 *
 * 这类标记序列化时是**数字字面量**，不是容器；读侧 `jsonObjectOf` 已把它排除，
 * 这里同样不能把它当成 `twoDimensional` 的对象。
 */
function isRawJsonToken(value: object): boolean {
  if (Object.getPrototypeOf(value) !== null) return false
  const raw = (value as { rawJSON?: unknown }).rawJSON
  return typeof raw === 'string'
}
