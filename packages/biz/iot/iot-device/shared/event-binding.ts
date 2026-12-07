import type { EventBinding } from './assembly.ts'

/**
 * 事件条件支持的比较操作符。
 *
 * 前端下拉、保存期校验与采集运行时共用这一份。单独在某一层再抄一组字符串，
 * 症状会是「页面能选、保存成功、运行期却把绑定停掉」。
 */
export const EVENT_CONDITION_OPERATORS = [
  'EQUAL',
  'NOT_EQUAL',
  'GREATER',
  'GREATER_EQUAL',
  'LESS',
  'LESS_EQUAL',
] as const

export type EventConditionOperator = (typeof EVENT_CONDITION_OPERATORS)[number]

const EVENT_CONDITION_OPERATOR_SET: ReadonlySet<string> = new Set(EVENT_CONDITION_OPERATORS)
const ORDERED_EVENT_CONDITION_OPERATORS: ReadonlySet<string> = new Set([
  'GREATER',
  'GREATER_EQUAL',
  'LESS',
  'LESS_EQUAL',
])

/** 保存期与运行期都按同一组操作符判断；未知值不能进入条件判定。 */
export function isEventConditionOperator(value: unknown): value is EventConditionOperator {
  return typeof value === 'string' && EVENT_CONDITION_OPERATOR_SET.has(value)
}

/** 大小比较只接受有限数值；其余操作符允许标量或结构化相等比较。 */
export function isOrderedEventConditionOperator(value: string): boolean {
  return ORDERED_EVENT_CONDITION_OPERATORS.has(value)
}

/**
 * 事件绑定的原生订阅；旧 JVM 数据可能把可空字段写成 `null`，或者写成缺地址的
 * 非对象值。统一收敛成「没有原生订阅」，让调用方按条件事件或坏数据分支处理，
 * 而不是在读取 `.address.trim()` 时抛错并终止整台设备的采集任务。
 */
export function eventSubscriptionOf(event: EventBinding): EventBinding['subscription'] {
  const subscription = event.subscription
  if (subscription === null || typeof subscription !== 'object' || Array.isArray(subscription)) {
    return undefined
  }
  if (typeof (subscription as { address?: unknown }).address !== 'string') return undefined
  return subscription
}

/** 条件事件声明；与订阅相同，存量 JSON 里的 `null` / 数组按「没有条件」处理。 */
export function eventConditionOf(event: EventBinding): EventBinding['condition'] {
  const condition = event.condition
  if (condition === null || typeof condition !== 'object' || Array.isArray(condition)) {
    return undefined
  }
  return condition
}
