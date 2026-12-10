/**
 * 工程值换算：`EU = q·raw² + scale·raw + offset`。
 *
 * ## 为什么必须只有一份
 *
 * 这条公式在本仓被写过两份（采集落库与「立即读取」各一份），注释都写着「两者必须
 * 同一口径」，而两份实现一旦漂移，症状是**同一台设备在页面上和在历史里读数不同**——
 * 用户会以为设备跳变，实际是换算不一致。所以它是协议层能力（属于「一次采样怎么解释」），
 * 与协议实现同包，业务侧只调用。
 *
 * 与 `PlcTag.scale/bias` 的关系：那是**协议封装自带的线性换算**（`raw*scale+bias`），
 * 在连接层读写时已经生效；本文件的 `quadratic/scale/offset` 是**平台点位的工程换算**，
 * 两层不能混做一次（会重复换算），所以 `pointToPlcTag()` 刻意不把 scale 传给 tag。
 *
 * 系数口径与 Kotlin 白皮书 §5.7.7 一致：
 * - 缺省 `q=0, scale=1, offset=0`（恒等，直接返回原值，不做浮点运算）；
 * - 任何一项非有限值时**不**静默改成 0，而是判为「没配」——脏数据不该把读数变成 0。
 */
import { jsonTokenText, rawJsonNumber } from "@zjarlin/json-kit/shared"
import { PlcError } from "./errors.ts"


/** 工程换算系数。三个都可缺省，缺省即恒等。 */
export interface EngineeringTransform {
  readonly quadratic?: number | null | undefined
  readonly scale?: number | null | undefined
  readonly offset?: number | null | undefined
}

/** 归一后的系数：恒等为 `{ quadratic: 0, scale: 1, offset: 0 }`。 */
export interface EngineeringCoefficients {
  readonly quadratic: number
  readonly scale: number
  readonly offset: number
}

/** 恒等换算。 */
export const IDENTITY_ENGINEERING: EngineeringCoefficients = { quadratic: 0, scale: 1, offset: 0 }

/**
 * 系数归一到数值。
 *
 * 非有限值（`NaN` / `Infinity` / 非数值）按**缺省**处理而不是按 0：一个 `NaN` 的
 * `scale` 若被当成 0，整条点位的读数会变成常数 offset，且质量仍是 good。
 */
export function engineeringOf(transform: EngineeringTransform = {}): EngineeringCoefficients {
  return {
    quadratic: finiteOr(transform.quadratic, 0),
    scale: finiteOr(transform.scale, 1),
    offset: finiteOr(transform.offset, 0),
  }
}

/** 是否恒等（读侧可以跳过浮点运算，写侧可以跳过逆运算）。 */
export function isIdentityEngineering(coefficients: EngineeringCoefficients): boolean {
  return (
    coefficients.quadratic === 0 && coefficients.scale === 1 && coefficients.offset === 0
  )
}

/**
 * 原始值 → 工程值。
 *
 * 只处理有限数值；其它类型（布尔、字符串、数组、`null`）原样返回 —— 换算对它们没有
 * 定义，编一个 0 会让「读到一个字符串」变成「读到一个 0，质量良好」。
 * 结果非有限（例如 `raw` 极大导致溢出）时也返回原值，宁可显示原始值也不要 `Infinity`。
 */
export function applyEngineering(raw: unknown, transform: EngineeringTransform = {}): unknown {
  const token = jsonTokenText(raw)
  const coefficients = engineeringOf(transform)
  if (isIdentityEngineering(coefficients)) return raw
  if (token !== undefined) return applyEngineeringToIntegerText(token, coefficients)
  if (typeof raw === "bigint") return applyEngineeringToIntegerText(raw.toString(), coefficients)
  if (typeof raw !== "number" || !Number.isFinite(raw)) return raw
  const value =
    coefficients.quadratic * raw * raw + coefficients.scale * raw + coefficients.offset
  return Number.isFinite(value) ? value : raw
}

/**
 * 19 位整数原文 → 工程值。
 *
 * 系数在平台点位里本来就是十进制配置，按 `String(number)` 的规范十进制文本
 * 建有理数，能避免把已经舍入的 `number` 再参与乘法。结果若仍不安全，必须交回
 * 一个带原文的标记，否则下一次 `JSON.stringify` 又会静默舍入。
 */
function applyEngineeringToIntegerText(text: string, coefficients: EngineeringCoefficients): unknown | null {
  const raw = rationalOf(text)
  if (raw === undefined) return null
  const left = multiply(rationalOf(coefficients.scale), raw)
  const quadratic = rationalOf(coefficients.quadratic)
  if (quadratic === undefined) return null
  const squared = multiply(multiply(quadratic, raw), raw)
  const right = rationalOf(coefficients.offset)
  if (right === undefined) return null
  const value = add(add(squared, left), right)
  const decimal = decimalTextOf(value)
  if (decimal === undefined) return null
  if (Number.isSafeInteger(Number(decimal))) return Number(decimal)
  return rawJsonNumber(decimal)
}

interface Rational {
  readonly numerator: bigint
  readonly denominator: bigint
}

/** 规范十进制文本（含科学计数法）→ 约分后的有理数。 */
function rationalOf(value: number | string): Rational | undefined {
  const text = typeof value === "number" ? decimalTextOfNumber(value) : value
  const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (match === null) return undefined
  const sign = match[1] === "-" ? -1n : 1n
  const integer = match[2] ?? "0"
  const fraction = match[3] ?? ""
  const exponent = Number(match[4] ?? "0")
  if (!Number.isSafeInteger(exponent)) return undefined
  const digits = BigInt(`${integer}${fraction}`) * sign
  const scale = fraction.length - exponent
  const numerator = scale >= 0 ? digits : digits * 10n ** BigInt(-scale)
  const denominator = scale >= 0 ? 10n ** BigInt(scale) : 1n
  return reduce({ numerator, denominator })
}

function decimalTextOfNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const text = String(value)
  if (!/[eE]/.test(text)) return text
  const [mantissa = "", exponentText = "0"] = text.toLowerCase().split("e")
  const exponent = Number(exponentText)
  const negative = mantissa.startsWith("-")
  const unsigned = negative ? mantissa.slice(1) : mantissa
  const [whole = "0", fraction = ""] = unsigned.split(".")
  const digits = `${whole}${fraction}`
  const point = whole.length + exponent
  if (point <= 0) {
    return `${negative ? "-" : ""}0.${"0".repeat(-point)}${digits}`
  }
  if (point >= digits.length) {
    return `${negative ? "-" : ""}${digits}${"0".repeat(point - digits.length)}`
  }
  return `${negative ? "-" : ""}${digits.slice(0, point)}.${digits.slice(point)}`
}

function reduce(value: Rational): Rational {
  if (value.denominator === 0n) return { numerator: 0n, denominator: 1n }
  const sign = value.denominator < 0n ? -1n : 1n
  const numerator = value.numerator * sign
  const denominator = value.denominator * sign
  const divisor = gcd(absBigInt(numerator), denominator)
  return { numerator: numerator / divisor, denominator: denominator / divisor }
}

function multiply(left: Rational | undefined, right: Rational | undefined): Rational {
  if (left === undefined || right === undefined) return { numerator: 0n, denominator: 1n }
  return reduce({
    numerator: left.numerator * right.numerator,
    denominator: left.denominator * right.denominator,
  })
}

function add(left: Rational, right: Rational): Rational {
  return reduce({
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  })
}

function decimalTextOf(value: Rational): string | undefined {
  if (value.denominator === 0n) return undefined
  const sign = value.numerator < 0n ? "-" : ""
  const numerator = absBigInt(value.numerator)
  let denominator = value.denominator
  let twos = 0
  while (denominator % 2n === 0n) {
    denominator /= 2n
    twos += 1
  }
  let fives = 0
  while (denominator % 5n === 0n) {
    denominator /= 5n
    fives += 1
  }
  if (denominator !== 1n) return undefined
  const places = Math.max(twos, fives)
  const scaled = numerator * 10n ** BigInt(places)
  const digits = (scaled / value.denominator).toString().padStart(places + 1, "0")
  if (places === 0) return `${sign}${digits}`
  const whole = digits.slice(0, -places)
  const fraction = digits.slice(-places).replace(/0+$/u, "")
  return fraction === "" ? `${sign}${whole}` : `${sign}${whole}.${fraction}`
}

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value
}

function gcd(left: bigint, right: bigint): bigint {
  let a = left
  let b = right
  while (b !== 0n) {
    const remainder = a % b
    a = b
    b = remainder
  }
  return a === 0n ? 1n : a
}

/**
 * 工程值 → 原始值（写入用）。
 *
 * 二次项**不可逆**（`±` 两支），所以带 `quadratic` 的点位拒绝写入，而不是猜一支：
 * 猜错就是把设备设到另一个值。`scale === 0` 同样拒绝 —— 除以 0 得到 `Infinity`，
 * 发到现场就是一条静默的错误报文。
 *
 * 两条拒绝都抛 `PlcError('INVALID_VALUE')`：这是**用法错误**（点位配置与写入值不匹配），
 * 不是设备故障，不能变成 `quality: 'bad'` 让运维去查现场。
 */
export function removeEngineering(value: unknown, transform: EngineeringTransform = {}): number | bigint {
  const token = jsonTokenText(value)
  const coefficients = engineeringOf(transform)
  if (typeof value === "bigint" || token !== undefined) {
    return removeEngineeringExact(token ?? (value as bigint).toString(), coefficients, value)
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `写入值必须是有限数值：${String(value)}`,
    })
  }
  if (coefficients.quadratic !== 0) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: "带二次项补偿的点位暂不支持写入",
    })
  }
  if (coefficients.scale === 0) {
    throw new PlcError({ code: "INVALID_VALUE", message: "点位倍率不能为零" })
  }
  const raw = (value - coefficients.offset) / coefficients.scale
  if (!Number.isFinite(raw)) {
    throw new PlcError({ code: "INVALID_VALUE", message: "逆换算结果不是有限数值" })
  }
  return raw
}

/** 大整数写入值的精确逆换算：结果仍不安全时交回 `bigint`。 */
function removeEngineeringExact(
  text: string,
  coefficients: EngineeringCoefficients,
  original: unknown,
): number | bigint {
  if (coefficients.quadratic !== 0) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: "带二次项补偿的点位暂不支持写入",
    })
  }
  if (coefficients.scale === 0) {
    throw new PlcError({ code: "INVALID_VALUE", message: "点位倍率不能为零" })
  }
  const value = rationalOf(text)
  const scale = rationalOf(coefficients.scale)
  const offset = rationalOf(coefficients.offset)
  if (value === undefined || scale === undefined || offset === undefined || scale.numerator === 0n) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `写入值必须是有限数值：${String(original)}`,
    })
  }
  const difference = value.numerator * offset.denominator - offset.numerator * value.denominator
  const numerator = difference * scale.denominator
  const denominator = value.denominator * offset.denominator * scale.numerator
  const decimal = decimalTextOf(reduce({ numerator, denominator }))
  if (decimal === undefined) {
    throw new PlcError({ code: "INVALID_VALUE", message: "逆换算结果不是有限数值" })
  }
  if (!decimal.includes(".")) {
    const integer = BigInt(decimal)
    const safe = Number(integer)
    if (Number.isSafeInteger(safe)) return safe
    return integer
  }
  const numeric = Number(decimal)
  if (!Number.isFinite(numeric)) {
    throw new PlcError({ code: "INVALID_VALUE", message: "逆换算结果不是有限数值" })
  }
  return numeric
}

function finiteOr(value: number | null | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}
