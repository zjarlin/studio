// 接口取值的字段读取：只用点号与下标访问（data.trend[0].value），不执行任何表达式。
// 语法与保存侧校验同一套；取值路径在浏览器与 JVM 之间只有这一份实现。
//
// `$` 是「整个响应体」：设备物模型点位接口直接返回裸标量（777 / true），
// 根就是值的时候没有字段可写，用 `$` 表示原样取回，不必为此写一行取值脚本。

const SEGMENT = /([A-Za-z_$][A-Za-z0-9_$]*)|\[([0-9]{1,4})\]/g
/** 根取值路径：整个响应体就是读数（裸标量或裸数组）。 */
export const API_ROOT_PATH = '$'

/**
 * 去掉可选的根前缀：`$.data` → `data`（连点一起去掉），`$[0]` → `[0]`（保留方括号）。
 * 单独抽出来是因为两种前缀要剥掉的字符数不同，写在一行里很容易漏掉一个点。
 */
function stripRootPrefix(text) {
  if (text.startsWith(API_ROOT_PATH + '.')) return text.slice(API_ROOT_PATH.length + 1)
  if (text.startsWith(API_ROOT_PATH + '[')) return text.slice(API_ROOT_PATH.length)
  return text
}

/** 路径 → 段列表；非法路径返回 null，调用方据此提示配置错误。 */
export function parseValuePath(path) {
  if (typeof path !== 'string') return null
  const text = path.trim()
  if (!text || text.length > 200) return null
  // 根路径没有段，单独用一个空段列表表示，读值时原样返回响应体；
  // `$.data` 与 `data` 等价，两种写法都能读同一份响应，避免用户在根路径上写错层级。
  //
  // `$[0]` 必须与 `[0]` 等价：`$` 已经是「根」,再让 `$[0]` 去查一个字面叫 `$` 的键，
  // 就会变成「通过校验、运行时永远读不到」——正是最难查的那类配置错。
  if (text === API_ROOT_PATH) return []
  const body = stripRootPrefix(text)
  if (!body) return null
  const segments = []
  let index = 0
  while (index < body.length) {
    SEGMENT.lastIndex = index
    const match = SEGMENT.exec(body)
    if (!match || match.index !== index) return null
    segments.push(match[1] !== undefined ? match[1] : Number(match[2]))
    index += match[0].length
    if (index < body.length) {
      if (body[index] !== '.' && body[index] !== '[') return null
      if (body[index] === '.') index += 1
    }
  }
  return segments.length ? segments : null
}

/** 按路径读取；任何一段不存在都返回 undefined，不抛错也不伪造 0。 */
export function readValuePath(value, path) {
  const segments = parseValuePath(path)
  if (!segments) return undefined
  if (!segments.length) return value
  let current = value
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined
    if (typeof segment === 'number') {
      if (!Array.isArray(current) || segment >= current.length) return undefined
    } else if (typeof current !== 'object' || Array.isArray(current) || !(segment in current)) {
      return undefined
    }
    current = current[segment]
  }
  return current
}

/** 图表数据归一：接口返回的 {label,value} 列表或数组直接交给图表图元。 */
export function chartValueFrom(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') {
    for (const key of ['data', 'list', 'series', 'points', 'rows']) {
      if (Array.isArray(value[key])) return value[key]
    }
  }
  return value
}

/* --------------------------- 接口取值脚本 --------------------------- */

/**
 * 接口返回体 → 脚本作用域。`data` 是解析后的 JSON，`body` 是原始文本，
 * 两者都只读；脚本只产出变量，不做任何请求、DOM 或定时器操作。
 */
export function apiScriptScope(data, text) {
  return {
    data: data === undefined ? null : data,
    body: typeof text === 'string' ? text : ''
  }
}

/**
 * 跑一次接口取值脚本。返回扁平变量表，调用方把它并进图元读数。
 * 语法/运行错误原样抛出，由轮询侧记成该节点的错误，不静默变成空值。
 */
export function runApiScript(run, script, data, text, options = {}) {
  const source = typeof script === 'string' ? script.trim() : ''
  if (!source) return {}
  const output = run(source, { variables: {}, objects: apiScriptScope(data, text) }, options)
  const variables = output?.variables ?? {}
  // 保留标识符不得覆盖读数语义：脚本写 value 可以，写 __proto__ 之类早已被引擎挡掉。
  return { ...variables }
}

/** 脚本产出的展示值：优先 `value`，其次 `text`，再次第一项标量。 */
export function apiScriptValue(variables) {
  if (!variables || typeof variables !== 'object') return undefined
  if (Object.hasOwn(variables, 'value')) return variables.value
  if (Object.hasOwn(variables, 'text')) return variables.text
  for (const value of Object.values(variables)) {
    if (value === null || ['number', 'string', 'boolean'].includes(typeof value)) return value
  }
  return undefined
}

/**
 * 接口资产的调用逻辑（TypeScript 源码）→ 取值作用域的数据。
 *
 * 逻辑在沙箱里跑，产出的是变量表而不是响应体；因此它替换掉「响应体」这一层：
 * 节点上的 `path` 从变量表读（`total` / `rows[0].value`），`script` 的 `data` 也是变量表。
 * 这样「接口加工」与「节点取数」各管一层，不用为逻辑另造一套取值语法。
 * @param {Record<string, unknown>} variables
 */
export function logicBindingData(variables) {
  return variables && typeof variables === 'object' ? variables : {}
}

/**
 * 单条接口取值配置 → 读数主值。与网络无关，轮询侧只负责请求与错误兜底，
 * 这样「脚本优先 / 路径兜底 / 缺配置报错」三条规则只有一份实现、可以直接跑测试。
 * 接口资产声明了调用逻辑时，`data` 由调用方换成逻辑产出的变量表（见 logicBindingData），
 * 本函数不区分两者：它只认「一份数据 + 取值方式」。
 * @param {{ code: string, path?: string, script?: string }} binding
 * @param {unknown} data 解析后的响应体
 * @param {string} text 原始响应文本（脚本里以 body 引用）
 * @param {(source: string, sandbox?: unknown, options?: unknown) => { variables?: Record<string, unknown> }} run 解释器
 * @returns {{ value: unknown, variables?: Record<string, unknown> }}
 */
export function evaluateApiBinding(binding, data, text, run, options = {}) {
  const script = typeof binding?.script === 'string' ? binding.script.trim() : ''
  if (script) {
    const variables = runApiScript(run, script, data, text, options)
    return { value: apiScriptValue(variables), variables }
  }
  if (!binding?.path) throw new Error('接口取值缺少字段路径或取值脚本')
  return { value: chartValueFrom(readValuePath(data, binding.path)) }
}

/**
 * 响应体 → 可绑定字段清单：把嵌套对象/数组摊平成 `data.rows[0].value` 这样的路径，
 * 供属性面板直接点选，不用让用户手写点号语法。只读，不执行任何表达式。
 * 根是标量（设备点位接口返回 777 / true）时 path 是 `$`，可直接绑到图元。
 */
export function flattenPaths(value, options = {}) {
  const maxEntries = Number.isInteger(options.maxEntries) ? options.maxEntries : 200
  const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : 8
  if (value === undefined) return []

  const entries = []
  const visit = (current, path, depth) => {
    if (entries.length >= maxEntries) return
    const isObject = current !== null && typeof current === 'object'
    if (!isObject || depth > maxDepth) {
      const type = current === null ? 'null' : typeof current
      let preview = ''
      try {
        preview = typeof current === 'object' ? JSON.stringify(current) : String(current)
      } catch {
        preview = ''
      }
      entries.push({
        path: path === '' ? API_ROOT_PATH : path,
        type: typeof current === 'object' ? (current === null ? 'null' : 'object') : type,
        preview: preview.length > 60 ? preview.slice(0, 57) + '…' : preview
      })
      return
    }
    if (Array.isArray(current)) {
      current.forEach((item, index) => visit(item, `${path}[${index}]`, depth + 1))
      return
    }
    for (const [key, item] of Object.entries(current)) {
      visit(item, path ? `${path}.${key}` : key, depth + 1)
    }
  }

  visit(value, '', 0)
  return entries.slice(0, maxEntries)
}
