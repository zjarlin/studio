// 画面级运行态总线：图元事件写入具名状态，其他图元按状态决定显示/隐藏。
// 纯函数 + 内存仓库，不含 DOM、不发网络；宿主只负责在切换画面时清空。

const KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
const OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'truthy', 'falsy']
const VALUE_LIMIT = 2000

/** 状态键与比较值必须是有界的 JSON 标量，避免把任意对象写进图纸或状态表。 */
function assertKey(key) {
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw new Error('状态键需使用字母、数字与下划线，最长 64 位')
  }
  return key
}

function scalar(value) {
  if (value === null) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length <= VALUE_LIMIT) return value
  throw new Error('状态值只接受布尔、数值、文本或 null')
}

/** 校验并归一化「显示条件」；没有条件时返回 undefined，表示始终参与渲染。 */
export function normalizeVisibleWhen(value) {
  if (value == null) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('显示条件必须是对象')
  }
  const allowed = ['key', 'operator', 'value']
  if (Object.keys(value).some((field) => !allowed.includes(field))) {
    throw new Error('显示条件包含未支持字段')
  }
  const operator = value.operator ?? 'eq'
  if (!OPERATORS.includes(operator)) throw new Error('显示条件的比较方式不支持')
  const result = { key: assertKey(value.key), operator }
  if (operator !== 'truthy' && operator !== 'falsy') {
    if (value.value === undefined) throw new Error('显示条件缺少比较值')
    result.value = scalar(value.value)
  } else if (value.value !== undefined) {
    throw new Error('真值判断不接受比较值')
  }
  return result
}

// 大小比较要求两侧都是数值：JS 会把 '8' 隐式转成数字，跨类型比较会给出意外结果。
const ordered = (test) => (left, right) =>
  typeof left === 'number' && typeof right === 'number' && test(left, right)

const compare = {
  eq: (left, right) => left === right,
  ne: (left, right) => left !== right,
  gt: ordered((left, right) => left > right),
  gte: ordered((left, right) => left >= right),
  lt: ordered((left, right) => left < right),
  lte: ordered((left, right) => left <= right),
  truthy: (left) => Boolean(left),
  falsy: (left) => !left
}

/** 条件成立 = 显示。状态未出现的键按「未设置」处理，不做隐式默认值猜测。 */
export function matchesVisibleWhen(condition, state) {
  if (!condition) return true
  const current = state?.[condition.key]
  return compare[condition.operator]?.(current, condition.value) ?? false
}

/** 运行态状态表：画面实例各自一份，事件写入后立即被渲染层读到。 */
export function createRuntimeState() {
  let values = {}
  const listeners = new Set()
  const notify = () => {
    for (const listener of listeners) listener(values)
  }
  function set(key, value) {
    const name = assertKey(key)
    const next = scalar(value)
    if (values[name] === next) return false
    values = { ...values, [name]: next }
    notify()
    return true
  }
  return {
    get: () => values,
    /** 写入一个状态；返回是否真的变化，方便宿主跳过无意义的重画。 */
    set,
    /** 取反：未设置按 false 处理，因此第一次点击总是置为 true。 */
    toggle(key) {
      const name = assertKey(key)
      return set(name, !values[name])
    },
    merge(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error('状态批量写入需要对象')
      }
      let changed = false
      const next = { ...values }
      for (const [key, value] of Object.entries(patch)) {
        const name = assertKey(key)
        const entry = scalar(value)
        if (next[name] !== entry) {
          next[name] = entry
          changed = true
        }
      }
      if (changed) {
        values = next
        notify()
      }
      return changed
    },
    clear() {
      if (Object.keys(values).length === 0) return
      values = {}
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
