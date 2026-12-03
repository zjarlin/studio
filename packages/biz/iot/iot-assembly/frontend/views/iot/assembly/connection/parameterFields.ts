/**
 * 连接参数在界面上的**分块**与**进制**读法。
 *
 * 这两件事都由驱动契约回答，不由页面回答：
 *
 * - 分块（`scope`）：库声明里 `connectionParameters` 是协议自己的参数，
 *   `transportParametersOf()` 是传输参数，`CONNECTION_PARAMETERS` 是通用项。
 *   `driver-catalog.ts` 把它们分别标成 `protocol` / `transport` / `common`，
 *   页面按标签分块渲染 —— 早先页面靠两张「排掉哪些名字」的清单
 *   （`runtimeOptions` / `serialDefaults`）间接分区，任何一块专属面板上线都要改清单，
 *   漏改的症状是同一个参数在两张表单里各有一个控件、改一处另一处不生效。
 * - 进制（`base`）：三菱的 `pc-no` / `module-io` / `monitor-timer` 在库里声明成
 *   `kind: "hex"`，`parsePlcUri()` 按十六进制解析。页面若按十进制显示与回写，
 *   界面上写着 255、后端实际收到 597 —— 差一个进制，且没有任何报错。
 */
import type { DriverOption, DriverOptionScope } from '../shared/types.ts'

/** 老目录项（MQTT / OPC UA 的手写 `options`）没有 `scope`：它们本来就是协议上下文。 */
export function scopeOf(option: DriverOption): DriverOptionScope {
  return option.scope ?? 'protocol'
}

export function optionsOfScope(
  options: readonly DriverOption[],
  scope: DriverOptionScope
): readonly DriverOption[] {
  return options.filter((option) => scopeOf(option) === scope)
}

/**
 * 连接串里的文本 → 界面上的数。
 *
 * 十六进制按 `parseInt(text, 16)` 解释（与库的 `coerceParameter()` 同一口径，
 * 也认 `0x` 前缀）。这一条不是「顺手宽容」：库里 `kind: "hex"` 的参数**就是**
 * 按十六进制读的，`parsePlcUri("…?pc-no=255")` 得到的是 597。
 *
 * 所以界面必须显示驱动真正收到的那个数（597），而不是「用户当年填的 255」——
 * 否则用户打开一条老连接、改别的字段、顺手保存，连接串从 `pc-no=255`
 * 被改写为 `pc-no=0xff`，驱动收到的值从 597 悄悄变成 255，界面上没有任何提示。
 * 显示 597 会让人当场看出「这个数不对」并重填，这才是修数据而不是掩盖数据。
 *
 * 认不出来（`zz`）返回 `undefined`：宁可让控件空着，也不猜一个值写进连接串。
 */
export function optionNumber(option: DriverOption, text: string | null | undefined): number | undefined {
  const raw = (text ?? '').trim()
  if (raw === '') return undefined
  const value =
    option.base === 16 ? Number.parseInt(raw.replace(/^0x/i, ''), 16) : Number(raw)
  return Number.isFinite(value) ? value : undefined
}

/**
 * 数值 → 写回连接串的文本。
 *
 * 十六进制一律带 `0x` 前缀：不带的话 `3ff` 与 `255` 这类写法在「谁来解析」上
 * 就有歧义（URL 里看不出这是几进制），而驱动会按 hex 读。
 */
export function optionText(option: DriverOption, value: number | undefined): string | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  return option.base === 16 ? `0x${value.toString(16)}` : String(value)
}

/**
 * 这个参数在界面上是不是一个**整数字段**。
 *
 * `hex` 类型的参数（三菱的 `pc-no` / `module-io` / `monitor-timer`）在契约里是
 * `INTEGER` 且带 `base: 16` —— 它们必须是数字框，而不是自由文本。早先页面只把
 * `INTEGER` 当数字，`hex` 被 `optionTypeOf()` 也映射成 `INTEGER` 是后来的事；
 * 写成两个判据（类型 + 进制）会让「有 base 但类型不是 INTEGER」这种错配变成
 * 一个能填任意字符串的框，值在保存时才被库拒。
 */
export function isNumericOption(option: DriverOption): boolean {
  return option.type === 'INTEGER' || option.type === 'LONG' || option.base === 16
}

/** 数值参数的占位提示：默认值也按同一套进制念。 */
export function optionPlaceholder(option: DriverOption): string | undefined {
  if (option.defaultValue === undefined) return undefined
  if (option.base !== 16) return option.defaultValue
  const parsed = optionNumber(option, option.defaultValue)
  return parsed === undefined ? option.defaultValue : `0x${parsed.toString(16)}`
}
