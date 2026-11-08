import { CANVAS_EVENT_TYPES } from '../../../../common/canvas-kernel/src/events/event-map.mjs'
import { normalizeEquivalentKey } from './keyboard.mjs'

export const SCADA_ACTION_TYPES = [
  'WRITE_DEVICE',
  'SET_VARIABLE',
  'SET_STATE',
  'RUN_FLOW',
  'RUN_SCRIPT',
  'OPEN_SCREEN',
  'SHOW_MESSAGE',
  'SHOW_DIALOG',
  'HTTP_REQUEST',
  'DELAY'
]

/** SET_STATE 的两种写法：直接赋值，或取反（弹窗/切换类最常用）。 */
const STATE_OPERATORS = ['set', 'toggle']

const stringField = (value, limit = 2000) =>
  value == null ? undefined : typeof value === 'string' && value.length <= limit ? value : null

function jsonValue(value, depth = 0, budget = { count: 0 }) {
  if (++budget.count > 1000 || depth > 12) throw new Error('invalidEventBindings')
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length <= 10000) return value
  if (Array.isArray(value)) return value.map((item) => jsonValue(item, depth + 1, budget))
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        if (['__proto__', 'constructor', 'prototype'].includes(key))
          throw new Error('invalidEventBindings')
        return [key, jsonValue(item, depth + 1, budget)]
      })
    )
  }
  throw new Error('invalidEventBindings')
}

function validateAction(value) {
  if (!value || typeof value !== 'object' || !SCADA_ACTION_TYPES.includes(value.type))
    throw new Error('invalidEventBindings')
  const action = { type: value.type }
  for (const [key, limit] of [
    ['target', 500],
    ['stateKey', 64],
    ['expression', 2000],
    ['flowKey', 160],
    ['scriptCode', 160],
    ['title', 200],
    ['screenKey', 160],
    ['message', 2000],
    ['apiKey', 80]
  ]) {
    const field = stringField(value[key], limit)
    if (field === null) throw new Error('invalidEventBindings')
    if (field !== undefined) action[key] = field
  }
  if (value.operator != null) {
    if (!STATE_OPERATORS.includes(value.operator)) throw new Error('invalidEventBindings')
    action.operator = value.operator
  }
  if (value.source != null) action.source = jsonValue(value.source)
  if (value.value !== undefined) action.value = jsonValue(value.value)
  if (value.delayMillis != null) {
    if (
      !Number.isInteger(value.delayMillis) ||
      value.delayMillis < 0 ||
      value.delayMillis > 86400000
    )
      throw new Error('invalidEventBindings')
    action.delayMillis = value.delayMillis
  }
  if (action.type === 'SET_STATE') {
    // 省略 operator 等价于 set；落盘时补全，避免同一语义有两种文档写法。
    action.operator = action.operator ?? 'set'
    const key = action.stateKey
    if (!key || !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(key)) {
      throw new Error('invalidEventBindings')
    }
    if (action.operator === 'set' && action.value === undefined) {
      throw new Error('invalidEventBindings')
    }
    if (action.operator === 'toggle' && action.value !== undefined) {
      throw new Error('invalidEventBindings')
    }
  } else if (action.stateKey !== undefined || action.operator !== undefined) {
    throw new Error('invalidEventBindings')
  }
  if (action.type === 'HTTP_REQUEST') {
    // 接口资产与直接地址二选一：同一个动作不允许出现两份地址来源。
    if ((action.apiKey === undefined) === (action.target === undefined)) {
      throw new Error('invalidEventBindings')
    }
    if (action.apiKey !== undefined && !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(action.apiKey)) {
      throw new Error('invalidEventBindings')
    }
  } else if (action.apiKey !== undefined) {
    throw new Error('invalidEventBindings')
  }
  return action
}

export function validateEventBindings(value) {
  if (value == null) return []
  if (!Array.isArray(value) || value.length > 20) throw new Error('invalidEventBindings')
  let timerInterval
  return value.map((binding) => {
    if (
      !binding ||
      typeof binding !== 'object' ||
      !CANVAS_EVENT_TYPES.includes(binding.event) ||
      !Array.isArray(binding.actions) ||
      binding.actions.length > 20
    )
      throw new Error('invalidEventBindings')
    const result = {
      event: binding.event,
      actions: binding.actions.map(validateAction)
    }
    if (binding.event === 'POINTER_HOLD') {
      const reactionMillis = binding.reactionMillis ?? 500
      if (!Number.isInteger(reactionMillis) || reactionMillis < 0 || reactionMillis > 9999) {
        throw new Error('invalidEventBindings')
      }
      result.reactionMillis = reactionMillis
    } else if (binding.reactionMillis != null) {
      throw new Error('invalidEventBindings')
    }
    if (binding.equivalentKey != null) {
      if (
        !['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(
          binding.event
        )
      ) {
        throw new Error('invalidEventBindings')
      }
      result.equivalentKey = normalizeEquivalentKey(binding.equivalentKey)
    }
    if (binding.event === 'TIMER') {
      const interval = binding.intervalMillis ?? 1000
      if (!Number.isInteger(interval) || interval < 100 || interval > 86400000) {
        throw new Error('invalidEventBindings')
      }
      // 同一节点的周期事件合并派发，多个绑定必须使用相同周期。
      if (timerInterval !== undefined && timerInterval !== interval) {
        throw new Error('invalidEventBindings')
      }
      timerInterval = interval
      result.intervalMillis = interval
    }
    return result
  })
}

export function resolveDocumentActions(node, eventType) {
  return validateEventBindings(node?.eventBindings)
    .filter((binding) => binding.event === eventType)
    .flatMap((binding) => binding.actions)
}
