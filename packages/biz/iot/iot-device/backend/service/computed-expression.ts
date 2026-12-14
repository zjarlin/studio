/**
 * 计算点位表达式的求值器：纯函数、无 `eval`、无副作用。
 *
 * 为什么不用一个字符串 + `new Function`：表达式来自页面配置，服务端一执行就等于
 * 开放任意代码。仓库里 SCADA 的脚本与流程表达式各有一套文法，这里**不引入第三套
 * 可执行字符串**——AST 在共享契约里已经定型（`shared/computed-point.ts`），
 * 服务端只做一次树遍历。
 *
 * 失败语义统一为「`value: null` + `error` 文本」而不是抛异常：
 *
 * - 采集线程上，一个坏点不该打断整台设备的采集任务；
 * - 页面上的 `/test` 要能把「为什么没出数」原样displayed给配置者。
 *
 * 除零、负数开方、非有限结果都归到这一类——它们是**数据问题**，不是程序缺陷。
 */
import {
  COMPUTED_FUNCTIONS,
  COMPUTED_MAX_DEPTH,
  COMPUTED_MAX_NODES,
  expressionNodeCount,
  type ComputedExpression,
  type ComputedFunction,
} from '../../shared/computed-point.ts'

/** 求值结果。`error` 非空时 `value` 一定是 `null`。 */
export interface ComputedExpressionResult {
  readonly value: number | null
  readonly error: string | null
}

/** `Min` / `Max` 的变参上限：现场公式最多几个点取极值，上百个参数是配置错误的信号。 */
export const MAX_CALL_ARGUMENTS = 8

/**
 * 对一棵表达式树求值。
 *
 * `values` 键是点位键，值是「已经取到的数」；`null` 表示这个点没有可用值。
 * 缺失键与 `null` 同义——调用方不必先把所有键补齐。
 */
export function evaluateComputedExpression(
  expression: ComputedExpression,
  values: ReadonlyMap<string, number | null>,
): ComputedExpressionResult {
  if (expressionNodeCount(expression) > COMPUTED_MAX_NODES) {
    return { value: null, error: `表达式节点过多（上限 ${COMPUTED_MAX_NODES}）` }
  }
  return evaluateNode(expression, values)
}

function evaluateNode(
  node: ComputedExpression,
  values: ReadonlyMap<string, number | null>,
): ComputedExpressionResult {
  switch (node.op) {
    case 'POINT': {
      const value = values.get(node.key)
      if (value === null || value === undefined) return { value: null, error: `点位 ${node.key} 没有可用值` }
      if (!Number.isFinite(value)) return { value: null, error: `点位 ${node.key} 的值不是有限数` }
      return { value, error: null }
    }
    case 'NUMBER':
      if (!Number.isFinite(node.value)) return { value: null, error: '表达式里存在非有限数常量' }
      return { value: node.value, error: null }
    case 'NULL':
      return { value: null, error: null }
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV': {
      const left = evaluateNode(node.left, values)
      if (left.value === null) return { value: null, error: left.error ?? '左操作数没有可用值' }
      const right = evaluateNode(node.right, values)
      if (right.value === null) return { value: null, error: right.error ?? '右操作数没有可用值' }
      switch (node.op) {
        case 'ADD':
          return finite(left.value + right.value)
        case 'SUB':
          return finite(left.value - right.value)
        case 'MUL':
          return finite(left.value * right.value)
        default:
          // 除零是**数据**问题：流量计停走时「吨水能耗」的分母就是 0。
          // 这类窗口按「不产点」处理（见 computed-evaluation.ts），不要写出 Infinity。
          if (right.value === 0) return { value: null, error: '除数为 0' }
          return finite(left.value / right.value)
      }
    }
    case 'NEG': {
      const value = evaluateNode(node.value, values)
      if (value.value === null) return value
      return finite(-value.value)
    }
    case 'CALL':
      return evaluateCall(node.fn, node.args, values)
  }
}

function evaluateCall(
  fn: ComputedFunction,
  args: readonly ComputedExpression[],
  values: ReadonlyMap<string, number | null>,
): ComputedExpressionResult {
  const resolved: number[] = []
  for (const argument of args) {
    const result = evaluateNode(argument, values)
    if (result.value === null) return { value: null, error: result.error ?? `${fn} 的参数没有可用值` }
    resolved.push(result.value)
  }
  switch (fn) {
    case 'Abs':
      if (resolved.length !== 1) return arityError(fn, '1 个参数')
      return finite(Math.abs(resolved[0] as number))
    case 'Sqrt': {
      if (resolved.length !== 1) return arityError(fn, '1 个参数')
      const value = resolved[0] as number
      if (value < 0) return { value: null, error: 'Sqrt 的参数为负数' }
      return finite(Math.sqrt(value))
    }
    case 'Min':
    case 'Max': {
      if (resolved.length < 2 || resolved.length > MAX_CALL_ARGUMENTS) {
        return arityError(fn, `2 到 ${MAX_CALL_ARGUMENTS} 个参数`)
      }
      return finite(fn === 'Min' ? Math.min(...resolved) : Math.max(...resolved))
    }
    case 'Round': {
      if (resolved.length < 1 || resolved.length > 2) return arityError(fn, '1 到 2 个参数')
      const digits = resolved.length === 2 ? resolved[1] as number : 0
      if (!Number.isInteger(digits) || digits < 0 || digits > 6) {
        return { value: null, error: 'Round 的小数位须为 0 到 6 的整数' }
      }
      const factor = 10 ** digits
      return finite(Math.round((resolved[0] as number) * factor) / factor)
    }
    case 'If': {
      if (resolved.length !== 3) return arityError(fn, '3 个参数')
      // 条件非零为真。返回的是**已经算出来的分支值**，两个分支都会被求值——
      // 惰性求值能让 `If(x != 0, 1 / x, 0)` 成立，但那需要在 AST 里引入比较运算，
      // 现场公式用不到「靠条件挡除零」；挡除零的正确做法是让窗口不产点。
      return finite((resolved[0] as number) !== 0 ? resolved[1] as number : resolved[2] as number)
    }
  }
}

function finite(value: number): ComputedExpressionResult {
  if (!Number.isFinite(value)) return { value: null, error: '计算结果不是有限数' }
  return { value, error: null }
}

function arityError(fn: string, expected: string): ComputedExpressionResult {
  return { value: null, error: `${fn} 需要 ${expected}` }
}

/**
 * 按精度把结果收口。`precision` 是小数位数，`null` 表示不收口。
 *
 * 只在**产出样本前**做一次：积分累计必须用未收口的原值，否则每 5 秒截断一次，
 * 一天下来累计流量会偏出可观的一块。
 */
export function roundToPrecision(value: number, precision: number | null): number {
  if (precision === null || !Number.isInteger(precision) || precision < 0 || precision > 6) return value
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

/**
 * 把请求体里的 JSON 校验成一棵**可信的** AST。
 *
 * 为什么不能直接 `as ComputedExpression`：类型只在编译期存在，而表达式来自 HTTP
 * 请求体。一个 `{"op":"CALL","fn":"Exec"}` 或 `{"op":"ADD","left":5}` 会一路穿过
 * 类型断言，在采集线程上按 `undefined` 求值——要么静默出空值，要么让整台设备的
 * 采集任务抛错。这里逐层核对 `op` / 元数 / 深度 / 节点数，任何一处不符都抛中文文案，
 * 由调用方翻成 400。
 *
 * 抛普通 `Error` 而不是业务错：本文件是纯函数，不依赖平台的错误类型。
 */
export function parseComputedExpression(value: unknown): ComputedExpression {
  const parsed = parseNode(value, 1)
  if (expressionNodeCount(parsed) > COMPUTED_MAX_NODES) {
    throw new Error(`表达式节点过多（上限 ${COMPUTED_MAX_NODES}）`)
  }
  return parsed
}

function parseNode(value: unknown, depth: number): ComputedExpression {
  if (depth > COMPUTED_MAX_DEPTH) throw new Error(`表达式嵌套过深（上限 ${COMPUTED_MAX_DEPTH} 层）`)
  if (value === null || typeof value !== 'object') throw new Error('表达式节点必须是对象')
  const node = value as Record<string, unknown>
  const op = node.op
  switch (op) {
    case 'POINT': {
      const key = node.key
      if (typeof key !== 'string' || key.trim() === '') throw new Error('POINT 节点缺少点位键')
      return { op: 'POINT', key }
    }
    case 'NUMBER': {
      const raw = node.value
      if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error('NUMBER 节点的值必须是有限数')
      return { op: 'NUMBER', value: raw }
    }
    case 'NULL':
      return { op: 'NULL' }
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
      return {
        op,
        left: parseNode(node.left, depth + 1),
        right: parseNode(node.right, depth + 1),
      }
    case 'NEG':
      return { op: 'NEG', value: parseNode(node.value, depth + 1) }
    case 'CALL': {
      const fn = node.fn
      if (typeof fn !== 'string' || !(COMPUTED_FUNCTIONS as readonly string[]).includes(fn)) {
        throw new Error(`不支持的函数：${String(fn)}；可用 ${COMPUTED_FUNCTIONS.join('、')}`)
      }
      const args = node.args
      if (!Array.isArray(args)) throw new Error(`${fn} 缺少参数列表`)
      if (args.length > MAX_CALL_ARGUMENTS) throw new Error(`${fn} 的参数不能超过 ${MAX_CALL_ARGUMENTS} 个`)
      const expected = ARITY[fn as ComputedFunction]
      if (expected === undefined || !arityMatches(args.length, expected)) {
        throw new Error(`${fn} 需要 ${ARITY_TEXT[fn as ComputedFunction] ?? '合法的参数个数'}`)
      }
      return {
        op: 'CALL',
        fn: fn as ComputedFunction,
        args: args.map((argument) => parseNode(argument, depth + 1)),
      }
    }
    default:
      throw new Error(`不支持的表达式节点：${String(op)}`)
  }
}

/** 函数元数：`[最小, 最大]`。 */
const ARITY: Readonly<Record<ComputedFunction, readonly [number, number]>> = {
  Abs: [1, 1],
  Sqrt: [1, 1],
  Min: [2, MAX_CALL_ARGUMENTS],
  Max: [2, MAX_CALL_ARGUMENTS],
  Round: [1, 2],
  If: [3, 3],
}

const ARITY_TEXT: Readonly<Record<ComputedFunction, string>> = {
  Abs: '1 个参数',
  Sqrt: '1 个参数',
  Min: `2 到 ${MAX_CALL_ARGUMENTS} 个参数`,
  Max: `2 到 ${MAX_CALL_ARGUMENTS} 个参数`,
  Round: '1 到 2 个参数',
  If: '3 个参数',
}

function arityMatches(count: number, expected: readonly [number, number]): boolean {
  return count >= expected[0] && count <= expected[1]
}

