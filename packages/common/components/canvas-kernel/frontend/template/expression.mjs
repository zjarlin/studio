// 模板表达式的白名单求值器：字面量、成员访问、算术/比较/逻辑/三元，
// 以及一组固定的取值函数（Round/Fixed/FormatTime 等）。
// 只允许调用下面这张表里的具名函数，不能调用任意函数或成员方法，
// 也不允许穿透 constructor/__proto__/prototype。
// 独立成文件：解析器与渲染器只依赖 evaluate(source, scope) 这一件事。

const LITERALS = { true: true, false: false, null: null, undefined }
const BLOCKED = new Set(['__proto__', 'prototype', 'constructor'])
const BINARY = {
  '??': 1, '||': 2, '&&': 3,
  '==': 4, '!=': 4, '===': 4, '!==': 4,
  '<': 5, '<=': 5, '>': 5, '>=': 5,
  '+': 6, '-': 6,
  '*': 7, '/': 7, '%': 7
}

/**
 * 取值逻辑可用的内置函数。只暴露纯函数，避免表达式变成任意代码执行；
 * 需要新的格式化能力时在这里加，编辑器与文档的提示同步更新。
 */
export const EXPRESSION_FUNCTIONS = {
  Abs: (x) => Math.abs(Number(x)),
  Round: (x, digits = 0) => {
    const places = clampDigits(digits)
    return Number(Number(x).toFixed(places))
  },
  Fixed: (x, digits = 2) => Number(x).toFixed(clampDigits(digits)),
  Int: (x) => Math.trunc(Number(x)),
  Min: (a, b) => Math.min(Number(a), Number(b)),
  Max: (a, b) => Math.max(Number(a), Number(b)),
  Len: (text) => String(text ?? '').length,
  Upper: (text) => String(text ?? '').toUpperCase(),
  Lower: (text) => String(text ?? '').toLowerCase(),
  Trim: (text) => String(text ?? '').trim(),
  FormatTime: (timestamp, pattern = 'YYYY-MM-DD HH:mm:ss') =>
    formatTime(Number(timestamp), String(pattern))
}

function clampDigits(value) {
  const digits = Number(value)
  return Number.isFinite(digits) ? Math.max(0, Math.min(10, Math.trunc(digits))) : 0
}

function formatTime(timestamp, pattern) {
  const date = new Date(timestamp)
  if (!Number.isFinite(timestamp)) return ''
  const pad = (value, width) => String(value).padStart(width, '0')
  return pattern
    .replace(/YYYY/g, date.getFullYear())
    .replace(/MM/g, pad(date.getMonth() + 1, 2))
    .replace(/DD/g, pad(date.getDate(), 2))
    .replace(/HH/g, pad(date.getHours(), 2))
    .replace(/mm/g, pad(date.getMinutes(), 2))
    .replace(/ss/g, pad(date.getSeconds(), 2))
}

/** 列出表达式里引用的自由变量（跳过属性名、字面量与函数名），供模板自动生成参数。 */
export function identifiers(source) {
  const names = []
  let index = 0
  const tokens = lex(String(source))
  while (index < tokens.length) {
    const token = tokens[index]
    if (typeof token !== 'string' && token.type === 'ident' && tokens[index - 1] !== '.' && !(token.value in LITERALS)) {
      // 后面紧跟括号的是函数调用名，不是需要用户填值的自由变量。
      if (tokens[index + 1] === '(') {
        index++
        continue
      }
      names.push(token.value)
    }
    index++
  }
  return names
}

export function evaluate(source, scope) {
  const state = { tokens: lex(String(source)), index: 0 }
  const value = ternary(state, scope)
  if (state.index < state.tokens.length) throw new Error(`表达式无法解析：${source}`)
  return value
}

function ternary(state, scope) {
  const cond = binary(state, scope, 0)
  if (peek(state) !== '?') return cond
  state.index++
  const yes = ternary(state, scope)
  expect(state, ':')
  const no = ternary(state, scope)
  return cond ? yes : no
}

function binary(state, scope, minPrec) {
  let left = unary(state, scope)
  for (;;) {
    const op = peek(state)
    const prec = BINARY[op]
    if (!prec || prec <= minPrec - 1) return left
    state.index++
    left = apply(op, left, binary(state, scope, prec + 1))
  }
}

function apply(op, a, b) {
  switch (op) {
    case '??': return a ?? b
    case '||': return a || b
    case '&&': return a && b
    case '==': return a == b
    case '!=': return a != b
    case '===': return a === b
    case '!==': return a !== b
    case '<': return a < b
    case '<=': return a <= b
    case '>': return a > b
    case '>=': return a >= b
    case '+': return typeof a === 'number' && typeof b === 'number' ? a + b : `${a ?? ''}${b ?? ''}`
    case '-': return a - b
    case '*': return a * b
    case '/': return a / b
    case '%': return a % b
    default: throw new Error(`未知运算符：${op}`)
  }
}

function unary(state, scope) {
  const token = peek(state)
  if (token === '!' || token === '-' || token === '+') {
    state.index++
    const value = unary(state, scope)
    return token === '!' ? !value : token === '-' ? -value : +value
  }
  return postfix(state, scope)
}

function postfix(state, scope) {
  let value = primary(state, scope)
  for (;;) {
    const token = peek(state)
    if (token === '.') {
      state.index++
      const name = expectIdent(state)
      if (BLOCKED.has(name)) throw new Error(`图元表达式禁止访问 ${name}`)
      value = value == null ? undefined : value[name]
      continue
    }
    if (token === '[') {
      state.index++
      const key = ternary(state, scope)
      expect(state, ']')
      if (BLOCKED.has(String(key))) throw new Error(`图元表达式禁止访问 ${key}`)
      value = value == null ? undefined : value[key]
      continue
    }
    return value
  }
}

function primary(state, scope) {
  const token = state.tokens[state.index]
  if (token === undefined) throw new Error('表达式意外结束')
  if (typeof token === 'number') {
    state.index++
    return token
  }
  if (token.type === 'string') {
    state.index++
    return token.value
  }
  if (token === '(') {
    state.index++
    const value = ternary(state, scope)
    expect(state, ')')
    return value
  }
  if (token.type === 'ident') {
    state.index++
    if (state.tokens[state.index] === '(') {
      const fn = EXPRESSION_FUNCTIONS[token.value]
      if (!fn) throw new Error(`图元表达式不支持函数：${token.value}`)
      state.index++
      const args = []
      if (peek(state) !== ')') {
        for (;;) {
          args.push(ternary(state, scope))
          if (peek(state) === ',') {
            state.index++
            continue
          }
          break
        }
      }
      expect(state, ')')
      return fn(...args)
    }
    if (token.value in LITERALS) return LITERALS[token.value]
    if (!(token.value in scope)) throw new Error(`未定义的变量：${token.value}`)
    return scope[token.value]
  }
  throw new Error(`表达式无法解析：${token.value ?? token}`)
}

/**
 * 模板表达式里 `ctx.标识` 引用的运行态名字（`ctx.温度` / `ctx.标签`）。
 * 只做静态扫描：按出现的顺序去重返回，不改表达式求值。
 */
export function contextIdentifiers(source) {
  const names = new Set()
  const re = /ctx\.([\p{L}_$][\p{L}\p{N}_$]*)/gu
  for (const match of String(source).matchAll(re)) names.add(match[1])
  return [...names]
}

function lex(source) {
  const tokens = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) { i++; continue }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i))
      tokens.push(Number(match[0]))
      i += match[0].length
      continue
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1
      let value = ''
      while (j < source.length && source[j] !== ch) {
        value += source[j] === '\\' ? source[++j] : source[j]
        j++
      }
      if (j >= source.length) throw new Error('字符串没有闭合')
      tokens.push({ type: 'string', value })
      i = j + 1
      continue
    }
    // 标识符允许中文：变量/函数标识就是 `ctx.温度` 这样写的，词法不认中文会整段求值失败。
    if (/[\p{L}_$]/u.test(ch)) {
      const match = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(source.slice(i))
      tokens.push({ type: 'ident', value: match[0] })
      i += match[0].length
      continue
    }
    const op = ['===', '!==', '??', '==', '!=', '<=', '>=', '&&', '||'].find((item) => source.startsWith(item, i))
    if (op) { tokens.push(op); i += op.length; continue }
    if ('+-*/%<>!?:()[],.'.includes(ch)) { tokens.push(ch); i++; continue }
    throw new Error(`无法识别的字符：${ch}`)
  }
  return tokens
}

function peek(state) {
  const token = state.tokens[state.index]
  return typeof token === 'string' ? token : undefined
}

function expect(state, token) {
  if (peek(state) !== token) throw new Error(`缺少 ${token}`)
  state.index++
}

function expectIdent(state) {
  const token = state.tokens[state.index]
  if (!token || token.type !== 'ident') throw new Error('缺少属性名')
  state.index++
  return token.value
}
