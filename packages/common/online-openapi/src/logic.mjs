// 接口「调用逻辑」：作者在接口编辑器里直接写 TypeScript，运行期在沙箱里跑。
// 本文件只放与 DOM 无关的规则（形状校验、作用域、返回值归一、消息协议常量）；
// 浏览器侧执行器在 ./logic-sandbox.mjs，去类型编译由宿主注入（本包不依赖 typescript）。
//
// 为什么要沙箱：字段路径与取值脚本表达不了「先取列表再拼一次请求」这类逻辑，
// 一旦允许写代码就只能执行它；主线程 `new Function` 会把作者代码放进宿主窗口，
// 所以统一进 `sandbox="allow-scripts"`（**不带** allow-same-origin）的 iframe：
// 文档是 opaque origin，网络被文档 CSP 关掉，与宿主只通过有界 postMessage 通信。

export const LOGIC_LANGUAGE = 'ts'
/** 源码上限：每次取值都要编译并执行，源码越长越容易把轮询拖垮。 */
export const LOGIC_SOURCE_MAX = 16384
/** 单次执行时限：轮询周期通常是秒级，超时就没有意义。 */
export const LOGIC_TIMEOUT = 5000
/** 一次取值里逻辑最多发起几次接口调用，防止链式调用打爆网关。 */
export const LOGIC_MAX_CALLS = 8
export const LOGIC_RESULT_MAX_BYTES = 65536
export const LOGIC_RESULT_MAX_ENTRIES = 200
export const LOGIC_RESULT_MAX_DEPTH = 8
export const LOGIC_LOG_MAX = 20
/** postMessage 通道名：父页面只认自己这个通道的消息。 */
export const LOGIC_CHANNEL = 'zjarlin-api-logic'

const LOGIC_ID = /^[A-Za-z0-9_-]{1,64}$/
const LOGIC_KEY = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/
const API_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/
const RESERVED = new Set(['__proto__', 'prototype', 'constructor'])

/** 请求/调用标识只允许 ASCII 短串；父页面据此把回复配回等待中的取值。 */
export function isLogicId(value) {
  return typeof value === 'string' && LOGIC_ID.test(value)
}

/** 逻辑里 `api(code)` 的接口标识与宿主端口同一套规则。 */
export function isApiCode(value) {
  return typeof value === 'string' && API_CODE.test(value)
}

/** 接口资产声明 → 归一化逻辑；没有声明返回 null，形状不对直接报错。 */
export function parseApiLogic(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('调用逻辑应为对象')
  if (Object.keys(value).some((key) => !['language', 'source'].includes(key))) {
    throw new Error('调用逻辑包含未支持字段')
  }
  if (value.language !== LOGIC_LANGUAGE) throw new Error('调用逻辑只支持 TypeScript')
  const source = typeof value.source === 'string' ? value.source.trim() : ''
  if (!source) throw new Error('调用逻辑源码不能为空')
  if (source.length > LOGIC_SOURCE_MAX) {
    throw new Error(`调用逻辑不能超过 ${LOGIC_SOURCE_MAX} 个字符`)
  }
  return { language: LOGIC_LANGUAGE, source }
}

/**
 * 逻辑作用域：`data` 是解析后的响应体，`body` 是原始文本，`vars` 是本次调用的占位符变量。
 * 三者都只读副本；逻辑只产出变量，不发请求（要发请求用作用域里的 `api`）。
 */
export function logicScope(data, text, variables) {
  return {
    data: data === undefined ? null : data,
    body: typeof text === 'string' ? text : '',
    vars: variables && typeof variables === 'object' && !Array.isArray(variables) ? variables : {}
  }
}

/**
 * 逻辑返回值 → 变量表。对象当变量表，标量/数组当成主值 `value`：
 * 后者是「接口就返回一个数」的常见写法，不必为了取一个值写 `return { value: x }`。
 */
export function logicVariables(raw) {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) return { value: raw }
  const variables = {}
  for (const [key, value] of Object.entries(raw)) {
    if (RESERVED.has(key)) throw new Error(`调用逻辑的返回值包含保留字段：${key}`)
    if (!LOGIC_KEY.test(key)) throw new Error(`调用逻辑的返回值字段名不合法：${key}`)
    variables[key] = value
  }
  return variables
}

/**
 * 沙箱回传的 JSON 文本 → 变量表。文本是边界：先按字节数拒绝，再解析、再查层级，
 * 任何一步失败都抛中文原因，由轮询侧记成该节点的错误。
 */
export function logicResultVariables(text) {
  if (typeof text !== 'string') throw new Error('调用逻辑没有返回结果')
  if (text.length > LOGIC_RESULT_MAX_BYTES) {
    throw new Error(`调用逻辑的返回值不能超过 ${LOGIC_RESULT_MAX_BYTES} 字节`)
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('调用逻辑的返回值不是合法 JSON')
  }
  const variables = logicVariables(raw)
  logicDepthCheck(variables, 0, new Set())
  return variables
}

/** 返回值层级与条目上限：模板图元会把变量摊成字段，过深过宽只会卡住渲染。 */
function logicDepthCheck(value, depth, seen) {
  if (value === null || typeof value !== 'object') return
  if (seen.has(value)) return
  seen.add(value)
  if (depth > LOGIC_RESULT_MAX_DEPTH) throw new Error('调用逻辑的返回值层级过深')
  const entries = Array.isArray(value) ? value : Object.entries(value)
  if (!Array.isArray(value) && entries.length > LOGIC_RESULT_MAX_ENTRIES) {
    throw new Error(`调用逻辑的返回字段不能超过 ${LOGIC_RESULT_MAX_ENTRIES} 项`)
  }
  for (const item of entries) logicDepthCheck(Array.isArray(value) ? item : item[1], depth + 1, seen)
}

/** 沙箱里的 `api(code, variables)` 参数归一：只接受标识 + 可 JSON 化的变量对象。 */
export function logicCallArguments(code, variables) {
  if (!isApiCode(code)) throw new Error('api 的第一个参数需要接口标识')
  if (variables === undefined || variables === null) return {}
  if (typeof variables !== 'object' || Array.isArray(variables)) {
    throw new Error('api 的第二个参数需要是对象')
  }
  let text
  try {
    text = JSON.stringify(variables)
  } catch {
    throw new Error('api 的变量必须是可序列化为 JSON 的对象')
  }
  if (typeof text !== 'string' || text.length > LOGIC_RESULT_MAX_BYTES) {
    throw new Error('api 的变量不能超过 64 KiB')
  }
  return JSON.parse(text)
}
