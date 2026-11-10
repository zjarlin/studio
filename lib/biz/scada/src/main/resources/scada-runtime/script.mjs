// 脚本语言（白皮书 §5.7.10）：语法类似 VB、兼顾 C 的简洁表述，面向对象，支持赋值、
// 条件、多分支、循环、跳转语句与内置函数库；并提供名称过滤、名称提示、函数原型提示
// 三种智能辅助。这里只做安全的解释执行（不使用 eval），不接触 DOM 与后端。

/* ------------------------------ 内置函数库 ------------------------------ */

/** 内置函数：按白皮书列出的安全管理、数学、字符串、时间与对象函数分类。 */
export const BUILTIN_FUNCTIONS = {
  // 安全管理函数
  HasPermission: { category: 'security', params: [{ name: 'name', type: 'string' }], returns: 'boolean', fn: (name, ctx) => (ctx?.permissions ?? []).includes(String(name)) },
  CurrentUser: { category: 'security', params: [], returns: 'string', fn: (ctx) => ctx?.user ?? '' },
  // 数学函数
  Abs: { category: 'math', params: [{ name: 'x', type: 'number' }], returns: 'number', fn: (x) => Math.abs(Number(x)) },
  Sqrt: { category: 'math', params: [{ name: 'x', type: 'number' }], returns: 'number', fn: (x) => Math.sqrt(Number(x)) },
  Min: { category: 'math', params: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], returns: 'number', fn: (a, b) => Math.min(Number(a), Number(b)) },
  Max: { category: 'math', params: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], returns: 'number', fn: (a, b) => Math.max(Number(a), Number(b)) },
  Round: { category: 'math', params: [{ name: 'x', type: 'number' }, { name: 'digits', type: 'number', optional: true }], returns: 'number', fn: (x, digits = 0) => Number(Number(x).toFixed(Number(digits))) },
  // 字符串操作函数
  Len: { category: 'string', params: [{ name: 'text', type: 'string' }], returns: 'number', fn: (text) => String(text).length },
  Mid: { category: 'string', params: [{ name: 'text', type: 'string' }, { name: 'start', type: 'number' }, { name: 'count', type: 'number' }], returns: 'string', fn: (text, start, count) => String(text).substr(Number(start) - 1, Number(count)) },
  Left: { category: 'string', params: [{ name: 'text', type: 'string' }, { name: 'count', type: 'number' }], returns: 'string', fn: (text, count) => String(text).slice(0, Number(count)) },
  Right: { category: 'string', params: [{ name: 'text', type: 'string' }, { name: 'count', type: 'number' }], returns: 'string', fn: (text, count) => String(text).slice(-Number(count)) },
  Trim: { category: 'string', params: [{ name: 'text', type: 'string' }], returns: 'string', fn: (text) => String(text).trim() },
  UCase: { category: 'string', params: [{ name: 'text', type: 'string' }], returns: 'string', fn: (text) => String(text).toUpperCase() },
  LCase: { category: 'string', params: [{ name: 'text', type: 'string' }], returns: 'string', fn: (text) => String(text).toLowerCase() },
  InStr: { category: 'string', params: [{ name: 'text', type: 'string' }, { name: 'find', type: 'string' }], returns: 'number', fn: (text, find) => String(text).indexOf(String(find)) + 1 },
  // 时间转换函数
  Now: { category: 'time', params: [], returns: 'number', fn: (ctx) => ctx?.now ?? Date.now() },
  Year: { category: 'time', params: [{ name: 'timestamp', type: 'number' }], returns: 'number', fn: (ts) => new Date(Number(ts)).getFullYear() },
  FormatTime: { category: 'time', params: [{ name: 'timestamp', type: 'number' }, { name: 'pattern', type: 'string', optional: true }], returns: 'string', fn: (ts, pattern = 'YYYY-MM-DD HH:mm:ss') => formatTime(Number(ts), pattern) },
  // 对象函数
  TypeName: { category: 'object', params: [{ name: 'value', type: 'any' }], returns: 'string', fn: (value) => typeName(value) },
  IsNull: { category: 'object', params: [{ name: 'value', type: 'any' }], returns: 'boolean', fn: (value) => value === null || value === undefined },
  // 集合函数：遍历接口返回的数组/对象。下标写 a[i]，下面这组负责长度、安全取值与聚合。
  Count: { category: 'collection', params: [{ name: 'value', type: 'any' }], returns: 'number', fn: (value) => (Array.isArray(value) ? value.length : value && typeof value === 'object' ? Object.keys(value).length : 0) },
  At: { category: 'collection', params: [{ name: 'value', type: 'any' }, { name: 'index', type: 'number' }], returns: 'any', fn: (value, index) => (Array.isArray(value) ? value[Number(index)] : undefined) },
  KeyAt: { category: 'collection', params: [{ name: 'value', type: 'any' }, { name: 'index', type: 'number' }], returns: 'string', fn: (value, index) => (value && typeof value === 'object' ? String(Object.keys(value)[Number(index)] ?? '') : '') },
  Join: { category: 'collection', params: [{ name: 'value', type: 'any' }, { name: 'separator', type: 'string', optional: true }], returns: 'string', fn: (value, separator = ',') => (Array.isArray(value) ? value.join(String(separator)) : '') },
  Sum: { category: 'collection', params: [{ name: 'value', type: 'any' }, { name: 'field', type: 'string', optional: true }], returns: 'number', fn: (value, field) => sumOf(value, field) }
}

/** 数值合计：数组元素可以是数字，也可以是带同一字段名的对象列表。 */
function sumOf(value, field) {
  if (!Array.isArray(value)) return 0
  return value.reduce((total, item) => {
    const picked = field && item && typeof item === 'object' ? item[field] : item
    const numeric = Number(picked)
    return Number.isFinite(numeric) ? total + numeric : total
  }, 0)
}

/** 内置常量：True/False/Null 与数学常量。 */
export const BUILTIN_CONSTANTS = { True: true, False: false, Null: null, Pi: Math.PI }

function typeName(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'string') return 'string'
  if (typeof value === 'boolean') return 'boolean'
  return 'object'
}

function pad(value, width) {
  return String(value).padStart(width, '0')
}

function formatTime(timestamp, pattern) {
  const date = new Date(timestamp)
  return String(pattern)
    .replace(/YYYY/g, date.getFullYear())
    .replace(/MM/g, pad(date.getMonth() + 1, 2))
    .replace(/DD/g, pad(date.getDate(), 2))
    .replace(/HH/g, pad(date.getHours(), 2))
    .replace(/mm/g, pad(date.getMinutes(), 2))
    .replace(/ss/g, pad(date.getSeconds(), 2))
}

/* ------------------------------ 词法与语法 ------------------------------ */

const KEYWORDS = new Set(['if', 'then', 'elseif', 'else', 'end', 'select', 'case', 'while', 'do', 'until', 'for', 'to', 'step', 'next', 'exit', 'goto', 'dim', 'and', 'or', 'not', 'mod', 'true', 'false', 'null'])

const TOKEN_PATTERN = /\s*(?:(\d+\.\d*|\.\d+|\d+)|("(?:[^"\\]|\\.)*")|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|<>|[-+*/()\[\]=<>.,&:])|('.*))/y

/** 词法分析：返回词元序列；无法识别的字符直接报错，不静默跳过。 */
export function tokenize(source) {
  const tokens = []
  const text = String(source ?? '')
  TOKEN_PATTERN.lastIndex = 0
  let index = 0
  while (index < text.length) {
    const rest = text.slice(index)
    if (/^\s*$/.test(rest)) break
    TOKEN_PATTERN.lastIndex = index
    const match = TOKEN_PATTERN.exec(text)
    if (!match || match.index !== index) throw new ScriptSyntaxError(`无法识别的脚本符号：${text.slice(index)[0]}`, text, index)
    index = TOKEN_PATTERN.lastIndex
    if (match[5]) continue // 注释
    // 词元记录起始偏移：报错时据此换算出稳定的行列位置（编辑器用来定位光标）。
    const at = match.index
    if (match[1]) tokens.push({ type: 'number', value: Number(match[1]), at })
    else if (match[2]) tokens.push({ type: 'string', value: unquote(match[2]), at })
    else if (match[3]) {
      const lower = match[3].toLowerCase()
      tokens.push(KEYWORDS.has(lower) ? { type: 'keyword', value: lower, at } : { type: 'ident', value: match[3], at })
    } else if (match[4]) tokens.push({ type: 'op', value: match[4], at })
  }
  return tokens
}

function unquote(text) {
  return JSON.parse(text)
}

/** 偏移 → 行列（一行一列起算）；供编辑器把错误定位到具体行列。 */
export function positionOf(source, offset) {
  const text = String(source ?? '')
  const at = Math.max(0, Math.min(text.length, Number.isFinite(offset) ? offset : 0))
  let line = 1
  let lineStart = 0
  for (let index = 0; index < at; index += 1) {
    if (text[index] === '\n') {
      line += 1
      lineStart = index + 1
    }
  }
  return { line, column: at - lineStart + 1 }
}

/** 解析错误：保留原有中文消息，附带行列与偏移，编辑器据此高亮出错位置。 */
class ScriptSyntaxError extends Error {
  constructor(message, source, offset) {
    const { line, column } = positionOf(source, offset)
    super(`第 ${line} 行第 ${column} 列：${message}`)
    this.name = 'ScriptSyntaxError'
    this.line = line
    this.column = column
    this.offset = offset
    this.detail = message
  }
}

/**
 * 解析脚本为语句树。支持的语句覆盖白皮书要求：
 * 赋值、条件（if/elseif/else）、多分支（select case）、循环（while/do-until/for）、跳转（exit/goto）。
 */
export function parse(source) {
  const text = String(source ?? '')
  const tokens = tokenize(source)
  let position = 0
  const peek = () => tokens[position]
  const next = () => tokens[position++]
  const expectKeyword = (value) => {
    const token = peek()
    if (!token || token.type !== 'keyword' || token.value !== value) fail(`缺少关键字 ${value}`)
    return next()
  }
  const isKeyword = (value) => peek()?.type === 'keyword' && peek().value === value

  // 解析期统一用 fail 报错：带上当前位置的行列，保留原始中文消息。
  const currentOffset = () => peek()?.at ?? tokens[tokens.length - 1]?.at ?? text.length
  const fail = (message) => {
    throw new ScriptSyntaxError(message, text, currentOffset())
  }

  const parseExpression = () => parseOr()

  function parseOr() {
    let left = parseAnd()
    while (isKeyword('or')) {
      next()
      left = { type: 'binary', op: 'or', left, right: parseAnd() }
    }
    return left
  }
  function parseAnd() {
    let left = parseComparison()
    while (isKeyword('and')) {
      next()
      left = { type: 'binary', op: 'and', left, right: parseComparison() }
    }
    return left
  }
  function parseComparison() {
    let left = parseAdditive()
    while (peek()?.type === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().value)) {
      const op = next().value
      left = { type: 'binary', op, left, right: parseAdditive() }
    }
    return left
  }
  function parseAdditive() {
    let left = parseTerm()
    while (peek()?.type === 'op' && ['+', '-', '&'].includes(peek().value)) {
      const op = next().value
      left = { type: 'binary', op, left, right: parseTerm() }
    }
    return left
  }
  function parseTerm() {
    let left = parseUnary()
    while ((peek()?.type === 'op' && ['*', '/'].includes(peek().value)) || isKeyword('mod')) {
      const op = next().value
      left = { type: 'binary', op, left, right: parseUnary() }
    }
    return left
  }
  function parseUnary() {
    if (isKeyword('not')) {
      next()
      return { type: 'unary', op: 'not', operand: parseUnary() }
    }
    if (peek()?.type === 'op' && peek().value === '-') {
      next()
      return { type: 'unary', op: '-', operand: parseUnary() }
    }
    return parsePostfix()
  }
  function parsePostfix() {
    let node = parsePrimary()
    for (;;) {
      if (peek()?.type === 'op' && peek().value === '.') {
        next()
        const member = next()
        if (!member || member.type !== 'ident') fail('点号后必须是对象成员')
        node = { type: 'member', object: node, property: member.value }
        continue
      }
      // 下标访问：接口返回的数组用 rows[i] 遍历；下标可以是任意表达式。
      if (peek()?.type === 'op' && peek().value === '[') {
        const at = peek().at
        next()
        const index = parseExpression()
        if (!(peek()?.type === 'op' && peek().value === ']')) fail('下标缺少右方括号')
        next()
        node = { type: 'index', object: node, index, at }
        continue
      }
      return node
    }
  }
  function parsePrimary() {
    const token = peek()
    if (!token) fail('表达式意外结束')
    if (token.type === 'number') {
      next()
      return { type: 'literal', value: token.value }
    }
    if (token.type === 'string') {
      next()
      return { type: 'literal', value: token.value }
    }
    if (token.type === 'keyword' && ['true', 'false', 'null'].includes(token.value)) {
      next()
      return { type: 'literal', value: token.value === 'true' ? true : token.value === 'false' ? false : null }
    }
    if (token.type === 'ident') {
      next()
      if (peek()?.type === 'op' && peek().value === '(') {
        next()
        const args = []
        if (!(peek()?.type === 'op' && peek().value === ')')) {
          for (;;) {
            args.push(parseExpression())
            if (peek()?.type === 'op' && peek().value === ',') {
              next()
              continue
            }
            break
          }
        }
        if (!(peek()?.type === 'op' && peek().value === ')')) fail('函数调用缺少右括号')
        next()
        return { type: 'call', callee: token.value, args }
      }
      return { type: 'ident', name: token.value }
    }
    if (token.type === 'op' && token.value === '(') {
      next()
      const inner = parseExpression()
      if (!(peek()?.type === 'op' && peek().value === ')')) fail('括号不匹配')
      next()
      return inner
    }
    fail(`意外的词元：${token.value}`)
  }

  const statements = []
  while (position < tokens.length) {
    statements.push(parseStatement())
  }
  return { type: 'program', body: statements }

  function parseStatement() {
    const token = peek()
    if (!token) fail('语句意外结束')
    // 标签：标识符后紧跟冒号（用“:”书写），供 goto 跳转。
    if (token.type === 'ident' && tokens[position + 1]?.type === 'op' && tokens[position + 1].value === ':') {
      next()
      next()
      return { type: 'label', name: token.value }
    }
    if (token.type === 'keyword') {
      switch (token.value) {
        case 'dim': {
          next()
          const name = next()
          if (!name || name.type !== 'ident') fail('dim 后必须是变量名')
          return { type: 'dim', name: name.value }
        }
        case 'if':
          return parseIf()
        case 'select':
          return parseSelect()
        case 'while':
          return parseWhile()
        case 'do':
          return parseDo()
        case 'for':
          return parseFor()
        case 'exit':
          next()
          if (!isKeyword('for') && !isKeyword('while') && !isKeyword('do')) fail('exit 只支持退出循环')
          next()
          return { type: 'exit' }
        case 'goto': {
          next()
          const target = next()
          if (!target || target.type !== 'ident') fail('goto 需要标签名')
          return { type: 'goto', label: target.value }
        }
        default:
          fail(`不支持的语句关键字：${token.value}`)
      }
    }
    // 赋值或调用（对象方法调用）语句：先取赋值目标（标识符/成员链），
    // 若紧随 “=” 即为赋值，否则回退为普通表达式，避免把 “=” 误当作比较。
    const start = position
    const target = parsePostfix()
    if (peek()?.type === 'op' && peek().value === '=') {
      next()
      const value = parseExpression()
      return { type: 'assign', target, value }
    }
    position = start
    const expression = parseExpression()
    return { type: 'expression', expression }
  }

  function parseIf() {
    expectKeyword('if')
    const branches = []
    let condition = parseExpression()
    expectKeyword('then')
    let body = parseBlock(['elseif', 'else', 'end'])
    branches.push({ condition, body })
    while (isKeyword('elseif')) {
      next()
      condition = parseExpression()
      expectKeyword('then')
      body = parseBlock(['elseif', 'else', 'end'])
      branches.push({ condition, body })
    }
    let otherwise = []
    if (isKeyword('else')) {
      next()
      otherwise = parseBlock(['end'])
    }
    expectKeyword('end')
    return { type: 'if', branches, otherwise }
  }

  function parseSelect() {
    expectKeyword('select')
    expectKeyword('case')
    const subject = parseExpression()
    const cases = []
    let otherwise = []
    while (!isKeyword('end')) {
      if (isKeyword('case')) {
        next()
        if (isKeyword('else')) {
          next()
          otherwise = parseBlock(['case', 'end'])
        } else {
          const match = parseExpression()
          cases.push({ match, body: parseBlock(['case', 'end']) })
        }
      } else {
        fail('select 内只允许 case 或 end')
      }
    }
    expectKeyword('end')
    return { type: 'select', subject, cases, otherwise }
  }

  function parseWhile() {
    expectKeyword('while')
    const condition = parseExpression()
    const body = parseBlock(['end'])
    expectKeyword('end')
    return { type: 'while', condition, body }
  }

  function parseDo() {
    expectKeyword('do')
    const body = parseBlock(['until'])
    expectKeyword('until')
    const condition = parseExpression()
    return { type: 'do', condition, body }
  }

  function parseFor() {
    expectKeyword('for')
    const variable = next()
    if (!variable || variable.type !== 'ident') fail('for 后必须是循环变量')
    if (!(peek()?.type === 'op' && peek().value === '=')) fail('for 缺少初值')
    next()
    const from = parseExpression()
    expectKeyword('to')
    const to = parseExpression()
    let step = { type: 'literal', value: 1 }
    if (isKeyword('step')) {
      next()
      step = parseExpression()
    }
    const body = parseBlock(['next'])
    expectKeyword('next')
    return { type: 'for', variable: variable.value, from, to, step, body }
  }

  function parseBlock(stoppers) {
    const body = []
    while (position < tokens.length) {
      const token = peek()
      if (token.type === 'keyword' && stoppers.includes(token.value)) break
      body.push(parseStatement())
    }
    return body
  }
}

/* ------------------------------ 解释执行 ------------------------------ */

/** 跳转信号：退出循环或 goto。解释器内部使用，不对外暴露。 */
const EXIT = Symbol('exit')
class GotoSignal {
  constructor(label) {
    this.label = label
  }
}

/**
 * 执行脚本。sandbox 提供对象、函数与上下文：
 * @param variables 可读写的变量表（对象/数组按引用访问，支持点号取成员）
 * @param context   安全/时间/权限上下文（permissions、user、now）
 * @param options   maxSteps 限制循环步数，防止死循环；默认为 100000。
 */
export function run(source, sandbox = {}, options = {}) {
  const program = typeof source === 'string' ? parse(source) : source
  const variables = { ...(sandbox.variables ?? {}) }
  const objects = sandbox.objects ?? {}
  const context = sandbox.context ?? {}
  const functions = { ...BUILTIN_FUNCTIONS, ...(sandbox.functions ?? {}) }
  const maxSteps = options.maxSteps ?? 100000
  let steps = 0
  let depth = 0
  const trace = []
  // 当前变量表：顶层为脚本变量，自定义函数调用时切换到本次调用的局部参数作用域。
  let currentVariables = variables

  const valueOf = (node) => {
    switch (node.type) {
      case 'literal':
        return node.value
      case 'ident':
        if (Object.hasOwn(currentVariables, node.name)) return currentVariables[node.name]
        if (Object.hasOwn(objects, node.name)) return objects[node.name]
        if (Object.hasOwn(BUILTIN_CONSTANTS, node.name)) return BUILTIN_CONSTANTS[node.name]
        throw new Error(`未定义的标识符：${node.name}`)
      case 'member': {
        const object = valueOf(node.object)
        return memberValue(object, node.property)
      }
      case 'index': {
        const object = valueOf(node.object)
        return indexValue(object, valueOf(node.index), node)
      }
      case 'unary': {
        const value = valueOf(node.operand)
        return node.op === 'not' ? !truthy(value) : -Number(value)
      }
      case 'binary':
        return evalBinary(node)
      case 'call':
        return evalCall(node)
      default:
        throw new Error(`未知表达式节点：${node.type}`)
    }
  }

  function evalBinary(node) {
    if (node.op === 'and') return truthy(valueOf(node.left)) && truthy(valueOf(node.right))
    if (node.op === 'or') return truthy(valueOf(node.left)) || truthy(valueOf(node.right))
    const left = valueOf(node.left)
    const right = valueOf(node.right)
    switch (node.op) {
      case '+': return left === null || right === null ? String(left) + String(right) : Number(left) + Number(right)
      case '-': return Number(left) - Number(right)
      case '*': return Number(left) * Number(right)
      case '/': return Number(left) / Number(right)
      case 'mod': return Number(left) % Number(right)
      case '&': return String(left) + String(right)
      case '=': return looseEqual(left, right)
      case '<>': return !looseEqual(left, right)
      case '<': return Number(left) < Number(right)
      case '>': return Number(left) > Number(right)
      case '<=': return Number(left) <= Number(right)
      case '>=': return Number(left) >= Number(right)
      default: throw new Error(`未知运算符：${node.op}`)
    }
  }

  function evalCall(node) {
    const definition = Object.hasOwn(functions, node.callee) ? functions[node.callee] : undefined
    if (!definition) throw new Error(`未定义的函数：${node.callee}`)
    const args = node.args.map(valueOf)
    const declared = definition.params ?? []
    const required = declared.filter((p) => !p.optional).length
    if (args.length < required || args.length > declared.length) {
      throw new Error(`函数 ${node.callee} 需要 ${required}~${declared.length} 个参数`)
    }
    // 声明了参数类型就按契约校验实参：类型不符立即失败，不做隐式转换。
    // 未声明（或声明 any）的参数保持不检查，与旧函数的调用行为一致。
    declared.forEach((param, index) => {
      const expected = param.type
      if (index >= args.length || !expected || expected === 'any') return
      if (typeof args[index] !== expected || (expected === 'number' && !Number.isFinite(args[index]))) {
        throw new Error(`函数 ${node.callee} 的第 ${index + 1} 个参数 ${param.name} 应为 ${expected}`)
      }
    })
    // 内置函数：参数后追加调用上下文，供安全/时间等函数读取。
    if (definition.fn) return definition.fn(...declared.map((_, index) => args[index]), context)
    // 自定义函数：参数只在该次调用的局部作用域可见，返回值按 VB 约定取自函数名。
    const local = { ...variables }
    declared.forEach((param, index) => {
      local[param.name] = args[index]
    })
    local[node.callee] = null
    depth += 1
    if (depth > 32) throw new Error('函数调用层数超过 32')
    try {
      execute(parse(definition.body), { ...sandbox, variables: local })
    } finally {
      depth -= 1
    }
    const result = local[node.callee]
    if (definition.returns && definition.returns !== 'any' && typeof result !== definition.returns) {
      throw new Error(`函数 ${node.callee} 返回类型与 ${definition.returns} 不一致`)
    }
    return result
  }

  const assign = (target, value) => {
    if (typeof value === 'string' && value.length > 16384) throw new Error('脚本字符串超过 16384 字符')
    if (target.type === 'ident') {
      if (['__proto__', 'prototype', 'constructor'].includes(target.name)) throw new Error('禁止修改保留标识符')
      currentVariables[target.name] = value
      return
    }
    if (target.type === 'member') {
      if (['__proto__', 'prototype', 'constructor'].includes(target.property)) throw new Error('禁止修改保留成员')
      const parent = valueOf(target.object)
      if (parent === null || typeof parent !== 'object') throw new Error(`无法给非对象成员赋值：${target.property}`)
      parent[target.property] = value
      return
    }
    if (target.type === 'index') {
      const parent = valueOf(target.object)
      if (!Array.isArray(parent)) throw new Error('只能给数组下标赋值')
      const index = Number(valueOf(target.index))
      if (!Number.isInteger(index) || index < 0) throw new Error('数组下标必须是非负整数')
      // 与 JS 一致：允许在末尾追加一项，不允许写出空洞以外的越界。
      if (index > parent.length) throw new Error(`数组下标越界：${index}`)
      parent[index] = value
      return
    }
    throw new Error('赋值目标不合法')
  }

  function execute(block, scope, labelScope) {
    const statements = block.body ?? block
    // 自定义函数在独立的变量作用域中执行（参数只在该次调用内可见）；
    // 通过保存/恢复当前变量表实现作用域切换，解释器为同步单线程，安全。
    const previous = currentVariables
    if (scope?.variables) currentVariables = scope.variables
    let index = 0
    // 标签只在本层块内生效；嵌套块复用外层标签表，使 goto 能跳到外层标签。
    const labels = new Map()
    statements.forEach((statement, position) => {
      if (statement.type === 'label') labels.set(statement.name, position)
    })
    const outerLabels = new Map([...(labelScope ?? []), ...labels])
    while (index < statements.length) {
      steps += 1
      if (steps > maxSteps) throw new Error(`脚本执行步数超过 ${maxSteps}，可能是死循环`)
      const statement = statements[index]
      try {
        const jumped = runStatement(statement, { scope, labels })
        index = jumped === undefined ? index + 1 : jumped
      } catch (signal) {
        if (signal instanceof GotoSignal) {
          // 只跳到本块内的标签；本块没有就交给外层块处理（或最终报错）。
          if (!labels.has(signal.label)) {
            currentVariables = previous
            throw signal
          }
          trace.push('goto')
          index = labels.get(signal.label)
          continue
        }
        // EXIT 由最内层循环捕获；其余异常向上抛出，并恢复作用域。
        currentVariables = previous
        throw signal
      }
    }
    currentVariables = previous
  }

  function runStatement(statement, runtime) {
    const { scope, labels } = runtime
    trace.push(statement.type)
    switch (statement.type) {
      case 'label':
        return
      case 'dim':
        if (!(statement.name in currentVariables)) currentVariables[statement.name] = null
        return
      case 'assign':
        assign(statement.target, valueOf(statement.value))
        return
      case 'expression':
        valueOf(statement.expression)
        return
      case 'if':
        for (const branch of statement.branches) {
          if (truthy(valueOf(branch.condition))) {
            execute({ body: branch.body }, scope, labels)
            return
          }
        }
        execute({ body: statement.otherwise }, scope, labels)
        return
      case 'select': {
        const subject = valueOf(statement.subject)
        for (const item of statement.cases) {
          if (looseEqual(subject, valueOf(item.match))) {
            execute({ body: item.body }, scope, labels)
            return
          }
        }
        execute({ body: statement.otherwise }, scope, labels)
        return
      }
      case 'while': {
        while (truthy(valueOf(statement.condition))) {
          steps += 1
          if (steps > maxSteps) throw new Error(`脚本执行步数超过 ${maxSteps}，可能是死循环`)
          try {
            execute({ body: statement.body }, scope, labels)
          } catch (signal) {
            if (signal === EXIT) break
            throw signal
          }
        }
        return
      }
      case 'do': {
        for (;;) {
          steps += 1
          if (steps > maxSteps) throw new Error(`脚本执行步数超过 ${maxSteps}，可能是死循环`)
          try {
            execute({ body: statement.body }, scope, labels)
          } catch (signal) {
            if (signal === EXIT) break
            throw signal
          }
          if (truthy(valueOf(statement.condition))) break
        }
        return
      }
      case 'for': {
        const from = Number(valueOf(statement.from))
        const to = Number(valueOf(statement.to))
        const step = Number(valueOf(statement.step)) || 1
        for (let value = from; step > 0 ? value <= to : value >= to; value += step) {
          steps += 1
          if (steps > maxSteps) throw new Error(`脚本执行步数超过 ${maxSteps}，可能是死循环`)
          currentVariables[statement.variable] = value
          try {
            execute({ body: statement.body }, scope, labels)
          } catch (signal) {
            if (signal === EXIT) break
            throw signal
          }
        }
        return
      }
      case 'exit':
        throw EXIT
      case 'goto':
        throw new GotoSignal(statement.label)
      default:
        throw new Error(`不支持的语句：${statement.type}`)
    }
  }

  try {
    execute(program)
  } catch (signal) {
    if (signal instanceof GotoSignal) throw new Error(`goto 目标不存在：${signal.label}`)
    throw signal
  }
  return { variables, trace }
}

function truthy(value) {
  if (value === null || value === undefined) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return value.length > 0
  return true
}

function looseEqual(left, right) {
  if (left === null || left === undefined) return right === null || right === undefined
  if (typeof left === 'number' || typeof right === 'number') return Number(left) === Number(right)
  return left === right
}

/** 下标读取：数组按下标、字符串按字符；越界返回 null 而不是抛错，便于脚本判空。 */
function indexValue(object, index, node) {
  if (object === null || object === undefined) throw new Error('无法读取下标：对象为空')
  if (Array.isArray(object)) {
    const numeric = Number(index)
    if (!Number.isInteger(numeric) || numeric < 0) throw new Error(`数组下标必须是自然数：${index}`)
    return numeric < object.length ? object[numeric] : null
  }
  if (typeof object === 'string') {
    const numeric = Number(index)
    if (!Number.isInteger(numeric) || numeric < 0) throw new Error(`字符串下标必须是自然数：${index}`)
    return numeric < object.length ? object[numeric] : null
  }
  if (typeof object === 'object') return memberValue(object, String(index))
  throw new Error(`不支持下标读取：${typeName(object)}`)
}

function memberValue(object, property) {
  if (['__proto__', 'prototype', 'constructor'].includes(property)) throw new Error('禁止访问保留成员')
  if (object === null || object === undefined) throw new Error(`无法读取 ${property}：对象为空`)
  if (typeof object !== 'object' && typeof object !== 'string') throw new Error(`无法读取成员：${property}`)
  const value = object[property]
  if (!Object.hasOwn(Object(object), property)) throw new Error(`对象没有成员：${property}`)
  return value
}

/* ------------------------------ 智能辅助 ------------------------------ */

/** 名称过滤：输入任意字符时，列出以该字符（串）开头的对象、函数与变量。 */
export function filterNames(prefix, sandbox = {}) {
  const text = String(prefix ?? '').toLowerCase()
  const names = [
    ...Object.keys(sandbox.variables ?? {}).map((name) => ({ name, kind: 'variable' })),
    ...Object.keys(sandbox.objects ?? {}).map((name) => ({ name, kind: 'object' })),
    ...Object.keys(BUILTIN_FUNCTIONS).map((name) => ({ name, kind: 'function' })),
    ...Object.keys(sandbox.functions ?? {}).map((name) => ({ name, kind: 'function' })),
    ...Object.keys(BUILTIN_CONSTANTS).map((name) => ({ name, kind: 'constant' }))
  ]
  const seen = new Set()
  return names.filter((item) => {
    if (!item.name.toLowerCase().startsWith(text) || seen.has(item.name)) return false
    seen.add(item.name)
    return true
  })
}

/** 名称提示：在对象名后输入「.」时，列出该对象的全部成员（对象、函数与属性）。 */
export function completeMembers(objectName, sandbox = {}) {
  const object = (sandbox.objects ?? {})[objectName] ?? (sandbox.variables ?? {})[objectName]
  if (object === null || object === undefined) return []
  if (typeof object !== 'object') return []
  return Object.keys(object).map((name) => {
    const value = object[name]
    return { name, kind: typeof value === 'function' ? 'function' : 'property', type: typeName(value) }
  })
}

/** 函数原型提示：给出参数类型与数量，可选参数单独标注。 */
export function functionPrototype(name, sandbox = {}) {
  const definition = (sandbox.functions ?? {})[name] ?? BUILTIN_FUNCTIONS[name]
  if (!definition) return null
  return {
    name,
    category: definition.category ?? 'custom',
    returns: definition.returns ?? 'any',
    params: (definition.params ?? []).map((param) => ({
      name: param.name,
      type: param.type ?? 'any',
      optional: Boolean(param.optional)
    }))
  }
}
