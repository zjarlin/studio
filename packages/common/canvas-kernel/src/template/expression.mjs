// 模板表达式的白名单求值器：字面量、成员访问、算术/比较/逻辑/三元。
// 不支持函数调用，也不允许穿透 constructor/__proto__/prototype。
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

/** 列出表达式里引用的自由变量（跳过属性名与字面量），供模板自动生成参数。 */
export function identifiers(source) {
  const names = []
  let index = 0
  const tokens = lex(String(source))
  while (index < tokens.length) {
    const token = tokens[index]
    if (typeof token !== 'string' && token.type === 'ident' && tokens[index - 1] !== '.' && !(token.value in LITERALS)) {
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
    if (state.tokens[state.index] === '(') throw new Error('图元表达式不支持函数调用')
    if (token.value in LITERALS) return LITERALS[token.value]
    if (!(token.value in scope)) throw new Error(`未定义的变量：${token.value}`)
    return scope[token.value]
  }
  throw new Error(`表达式无法解析：${token.value ?? token}`)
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
    if (/[A-Za-z_$]/.test(ch)) {
      const match = /^[A-Za-z_$][\w$]*/.exec(source.slice(i))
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
