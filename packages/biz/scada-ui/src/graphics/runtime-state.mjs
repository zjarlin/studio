// 画面级运行态总线：图元事件写入具名状态，其他图元按状态决定显示/隐藏。
// 纯函数 + 内存仓库，不含 DOM、不发网络；宿主只负责在切换画面时清空。

const KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
// 表单来源的键是「图元 id + 井号 + 字段名」：节点 id 允许连字符与中文，
// 用点号拆分会在真实资产上撞上节点 id 自带的点号，所以分隔符只能是井号。
const FORM_KEY = /^([^#\u0000-\u001f]{1,120})#([A-Za-z_][A-Za-z0-9_.-]{0,63})$/
// 只允许两种取值来源：画面状态总线（默认）与运行态表单值。
const SOURCES = ['state', 'form']
const OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'truthy', 'falsy']
const VALUE_LIMIT = 2000

// 表单字段名：与状态键同一套字符集，首字符不能是数字，避免与数组下标混淆。
const FIELD = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
// 单个表单字段值的大小上限：与图元配置单串上限一致，防止把整份文件塞进运行态。
const FORM_VALUE_LIMIT = 10000

/**
 * 判定某个键是否满足指定来源的写法。属性面板切换来源时用它决定要不要重写键：
 * state 键进不了 `id#字段`，form 键也不是合法的状态键。
 */
export function isVisibleKey(source, key) {
  if (source === 'form') return typeof key === 'string' && FORM_KEY.test(key)
  return typeof key === 'string' && KEY.test(key)
}

/**
 * 表单来源的键前缀：`<图元 id>#`。
 * 图元 id 不合法时退回 `form#`，保证刚生成的键本身仍能被保存，错误留给后续编辑提示。
 */
export function formKeyPrefix(nodeId) {
  try {
    return `${assertNodeId(nodeId)}#`
  } catch {
    return 'form#'
  }
}

/** 状态键与比较值必须是有界的 JSON 标量，避免把任意对象写进图纸或状态表。 */
function assertKey(key) {
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw new Error('状态键需使用字母、数字与下划线，最长 64 位')
  }
  return key
}

/** 表单来源的键：<图元 id>#<字段名>。两侧都校验，避免把半截路径写进图纸。 */
function assertFormKey(key) {
  if (typeof key !== 'string' || !FORM_KEY.test(key)) {
    throw new Error('表单取值键需写成「图元 id#字段名」，字段名用字母、数字、下划线、点号或连字符')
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
  const allowed = ['source', 'key', 'operator', 'value']
  if (Object.keys(value).some((field) => !allowed.includes(field))) {
    throw new Error('显示条件包含未支持字段')
  }
  // 缺省来源是画面状态总线：旧文档一个字节都不变，只有显式写 form 才切换取值处。
  const source = value.source ?? 'state'
  if (!SOURCES.includes(source)) throw new Error('显示条件的取值来源不支持')
  const operator = value.operator ?? 'eq'
  if (!OPERATORS.includes(operator)) throw new Error('显示条件的比较方式不支持')
  const result = source === 'form' ? { source: 'form' } : {}
  result.key = source === 'form' ? assertFormKey(value.key) : assertKey(value.key)
  result.operator = operator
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

/**
 * 从运行态表单快照里取一个字段。
 *
 * 快照允许两种写法：`{ form1: { status: 'ONLINE' } }`（直接给值表），
 * 或 `{ form1: { values: {...}, errors, dirty } }`（表单条目原样）。宿主两种都传得进来，
 * 这里不强制归一化，避免渲染层为了一个取值再复制一遍整棵对象树。
 */
function formValue(forms, key) {
  const match = FORM_KEY.exec(key)
  if (!match) return undefined
  const entry = forms?.[match[1]]
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined
  const values = entry.values && typeof entry.values === 'object' ? entry.values : entry
  return values[match[2]]
}

/**
 * 条件成立 = 显示。状态未出现的键按「未设置」处理，不做隐式默认值猜测；
 * 表单来源同理：图元不在快照里、字段没填，都按 undefined 参与比较。
 */
export function matchesVisibleWhen(condition, state, forms) {
  if (!condition) return true
  const current =
    condition.source === 'form' ? formValue(forms, condition.key) : state?.[condition.key]
  return compare[condition.operator]?.(current, condition.value) ?? false
}

/** 表单字段名与状态键同一套字符集，两侧都校验，避免写出半截路径。 */
function assertField(field) {
  if (typeof field !== 'string' || !FIELD.test(field)) {
    throw new Error('表单字段名需使用字母、数字、下划线与连字符，最长 64 位')
  }
  return field
}

/**
 * 表单值的深拷贝与限额：表单控件会回传数组（多选、日期区间）与嵌套对象，
 * 这里只要求「可序列化的 JSON」并有大小上限，不按标量裁剪，否则多选直接坏掉。
 */
function boundedFormValue(value, label) {
  let text
  try {
    text = JSON.stringify(value ?? null)
  } catch {
    throw new Error(`${label}需要是可序列化的 JSON`)
  }
  if (text === undefined) throw new Error(`${label}需要是可序列化的 JSON`)
  if (text.length > FORM_VALUE_LIMIT) {
    throw new Error(`${label}超过 ${FORM_VALUE_LIMIT} 字符`)
  }
  return JSON.parse(text)
}

function assertNodeId(nodeId) {
  if (typeof nodeId !== 'string' || !nodeId || nodeId.length > 120 || /[\u0000-\u001f]/.test(nodeId)) {
    throw new Error('表单图元 id 不合法')
  }
  return nodeId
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

/**
 * 运行态表单仓库：按图元 id 保存「填了什么」，只在运行态存在。
 *
 * 值不进发布快照（发布的是画面文档，不含用户输入），切画面时由宿主清空。
 * 每次写入都整体替换条目对象，宿主用 `ref` 承接快照即可拿到变更通知。
 */
export function createFormStore() {
  let entries = {}
  const listeners = new Set()
  const notify = () => {
    for (const listener of listeners) listener(entries)
  }
  function current(nodeId) {
    return entries[nodeId] ?? { values: {}, errors: [], dirty: false, revision: 0 }
  }
  function write(nodeId, next, changed) {
    if (!changed) return false
    const entry = current(nodeId)
    entries = {
      ...entries,
      [nodeId]: { ...entry, ...next, revision: entry.revision + 1 }
    }
    notify()
    return true
  }
  return {
    get: () => entries,
    /** 写一个字段；值没变化时返回 false，宿主据此跳过无意义的重画。 */
    setField(nodeId, field, value) {
      const id = assertNodeId(nodeId)
      const name = assertField(field)
      const next = boundedFormValue(value, '表单字段值')
      const entry = current(id)
      const before = JSON.stringify(entry.values[name])
      const after = JSON.stringify(next)
      return write(id, { values: { ...entry.values, [name]: next }, dirty: true }, before !== after)
    },
    /** 批量写入一整份值表：组件每次回传整份表单时走这里，只更新有变化的字段。 */
    merge(nodeId, patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error('表单值批量写入需要对象')
      }
      const id = assertNodeId(nodeId)
      const entry = current(id)
      const values = { ...entry.values }
      let changed = false
      for (const [field, value] of Object.entries(patch)) {
        const name = assertField(field)
        const next = boundedFormValue(value, '表单字段值')
        if (JSON.stringify(values[name]) !== JSON.stringify(next)) {
          values[name] = next
          changed = true
        }
      }
      return write(id, { values, dirty: true }, changed)
    },
    /** 校验反馈：只存给界面看的文案，不参与显隐求值。 */
    setErrors(nodeId, errors) {
      const id = assertNodeId(nodeId)
      const list = Array.isArray(errors) ? errors.map((item) => String(item).slice(0, 500)).slice(0, 20) : []
      const entry = current(id)
      return write(id, { errors: list }, JSON.stringify(entry.errors) !== JSON.stringify(list))
    },
    /** 重置单个图元：清空值并把 dirty 归位，revision 继续递增以触发重画。 */
    reset(nodeId) {
      const id = assertNodeId(nodeId)
      if (!entries[id]) return false
      const next = { ...entries }
      delete next[id]
      entries = next
      notify()
      return true
    },
    clear() {
      if (Object.keys(entries).length === 0) return
      entries = {}
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
