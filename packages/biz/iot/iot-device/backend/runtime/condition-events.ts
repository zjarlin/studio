/**
 * 条件触发型事件的条件判定与上升沿状态机。
 *
 * 对齐 Kotlin `EventObservation.kt` / `ActionExecution.kt`：
 * - `EQUAL` / `NOT_EQUAL` 只在两侧都是 Kotlin 数值时使用十进制精确比较；
 *   字符串、布尔、数组与对象按类型和结构比较；
 * - 大小比较只接受数值，非法值明确抛错；
 * - 条件事件只在 `false → true` 的上升沿触发。首次样本为 `true` 只建立基准，
 *   不产生事件；质量失败把基准重置为「未知」，恢复后的首个 `true` 同样只建立基准。
 *
 * 数值比较不能先转成 JavaScript `number`：19 位整数会越过安全整数边界，浮点
 * 小数也会让 `0.1 + 0.2` 这类值出现误差。这里按十进制词法拆出系数与小数点位置，
 * 再用 `bigint` 比较，整数与小数走同一套路径。
 */

import { jsonTokenText } from '../../shared/json-token.ts'

export interface ConditionEventLatch {
  /** 本次是否应触发事件；`false → true` 才返回 true。 */
  observe(matches: boolean | null): boolean
}

/**
 * 条件事件的边沿状态。
 *
 * `null` 表示读数不可用或质量失败。重置为未知后，下一次 `true` 不会触发事件，
 * 必须先观察到一个明确的 `false`，这与旧 Kotlin 实现一致。
 */
export class ConditionEventLatchImpl implements ConditionEventLatch {
  private previous: boolean | null = null

  observe(matches: boolean | null): boolean {
    if (matches === null) {
      this.previous = null
      return false
    }
    const triggered = this.previous === false && matches
    this.previous = matches
    return triggered
  }
}

export interface EventConditionValue {
  readonly propertyKey: string
  readonly operator: string
  readonly value: unknown
}

/** 判定一条条件是否满足；非法的大小比较值直接抛错，不静默返回 false。 */
export function conditionMatches(condition: EventConditionValue, actual: unknown): boolean {
  switch (condition.operator) {
    case 'EQUAL': {
      const comparison = numericComparison(actual, condition.value)
      return comparison === undefined ? equivalent(actual, condition.value) : comparison === 0
    }
    case 'NOT_EQUAL': {
      const comparison = numericComparison(actual, condition.value)
      return comparison === undefined ? !equivalent(actual, condition.value) : comparison !== 0
    }
    case 'GREATER':
      return compareOrdered(actual, condition.value) > 0
    case 'GREATER_EQUAL':
      return compareOrdered(actual, condition.value) >= 0
    case 'LESS':
      return compareOrdered(actual, condition.value) < 0
    case 'LESS_EQUAL':
      return compareOrdered(actual, condition.value) <= 0
    default:
      throw new TypeError(`未知的事件比较操作符：${condition.operator}`)
  }
}

/**
 * 条件阈值是否能参与精确十进制比较。
 *
 * 保存期复用与运行时同一个词法解析：十进制字符串、`bigint`、有限 `number` 通过，
 * `NaN` / `Infinity` / 非数值文本拒绝。只暴露布尔结果，避免把内部十进制结构
 * 带到调用方。
 */
export function isFiniteDecimalValue(value: unknown): boolean {
  return decimalOf(exactOf(value)) !== undefined
}

/**
 * 事件阈值可能是保真标记（`JSON.rawJSON`）：请求体里的 19 位裸数字在反序列化时
 * 被舍入，标记承载的是原文；从库里 JSON 列读回时保真解析同样会重建它。标记对象
 * 不是 `number` 也不是 `string`，直接比较会当成非数值 —— 先取原文 token 再按十进制比较。
 *
 * 只在标记上生效：普通业务对象即使恰好带 `rawJSON` 键也不会被误认
 * （`jsonTokenText()` 判原型与唯一键）。
 */
function exactOf(value: unknown): unknown {
  return jsonTokenText(value) ?? value
}

/** 两侧都能表示为十进制数值时返回比较结果，否则返回 undefined（交给普通相等判定）。 */
export function decimalComparison(left: unknown, right: unknown): number | undefined {
  const leftDecimal = decimalOf(exactOf(left))
  const rightDecimal = decimalOf(exactOf(right))
  if (leftDecimal === undefined || rightDecimal === undefined) return undefined
  return compareDecimal(leftDecimal, rightDecimal)
}

/**
 * Kotlin `equivalent()` 的数值分支只在两侧都是 `Number` 时走精确数值比较。
 * JSON 数字保真标记也算数字 token；字符串即使长得像数字，仍与 number 按不同类型
 * 比较，不能把现场上报的 `"2"` 误判成阈值 `2`。
 */
function numericComparison(left: unknown, right: unknown): number | undefined {
  if (!isNumericValue(left) || !isNumericValue(right)) return undefined
  return decimalComparison(left, right)
}

/** Kotlin `Number` 在本运行时的三种承载形状。 */
function isNumericValue(value: unknown): boolean {
  return typeof value === 'number' || typeof value === 'bigint' || jsonTokenText(value) !== undefined
}

function compareOrdered(left: unknown, right: unknown): number {
  const comparison = decimalComparison(left, right)
  if (comparison === undefined) {
    throw new TypeError('大小比较条件仅适用于有限数值')
  }
  return comparison
}

interface Decimal {
  readonly sign: -1 | 0 | 1
  /** 去掉前导零后的有效数字；零为 "0"。 */
  readonly digits: string
  /** 小数点相对有效数字起点的位置，可为负或大于数字长度。 */
  readonly point: bigint
}

const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/

/** number / bigint / 十进制字符串 → 精确十进制；非数值或非有限数返回 undefined。 */
function decimalOf(value: unknown): Decimal | undefined {
  let text: string
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    text = String(value)
  } else if (typeof value === 'bigint') {
    text = value.toString()
  } else if (typeof value === 'string') {
    text = value
  } else {
    return undefined
  }
  const match = DECIMAL_PATTERN.exec(text)
  if (match === null) return undefined
  const negative = match[1] === '-'
  const integerPart = match[2] ?? ''
  const fractionPart = match[3] ?? match[4] ?? ''
  const exponent = BigInt(match[5] ?? '0')
  const rawDigits = integerPart + fractionPart
  const leadingZeros = rawDigits.match(/^0*/)?.[0].length ?? 0
  const digits = rawDigits.slice(leadingZeros).replace(/0+$/, '')
  if (digits.length === 0) return { sign: 0, digits: '0', point: 0n }
  return {
    sign: negative ? -1 : 1,
    digits,
    point: BigInt(integerPart.length) + exponent - BigInt(leadingZeros),
  }
}

function compareDecimal(left: Decimal, right: Decimal): number {
  if (left.sign !== right.sign) return left.sign < right.sign ? -1 : 1
  if (left.sign === 0) return 0
  const magnitude = compareMagnitude(left, right)
  return left.sign === 1 ? magnitude : -magnitude
}

function compareMagnitude(left: Decimal, right: Decimal): number {
  if (left.point !== right.point) return left.point < right.point ? -1 : 1
  const length = Math.max(left.digits.length, right.digits.length)
  const leftPadded = left.digits.padEnd(length, '0')
  const rightPadded = right.digits.padEnd(length, '0')
  if (leftPadded === rightPadded) return 0
  return leftPadded < rightPadded ? -1 : 1
}

/** Kotlin `Any? ==` 的近似语义：标量严格相等，数组与普通对象递归比较。 */
function equivalent(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((value, index) => equivalent(value, right[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) return false
    return leftKeys.every((key) => Object.hasOwn(right, key) && equivalent(left[key], right[key]))
  }
  return false
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
