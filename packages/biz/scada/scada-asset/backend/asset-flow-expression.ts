/**
 * 流程表达式的安全求值（Kotlin `ScadaFlowExpression.kt` 的逐行移植）。
 *
 * 只支持变量引用、字面量与四则运算、比较。不执行任意脚本，也不访问反射、
 * 类加载器或文件系统 —— 这一句是 Kotlin 文件头的原话，也是这份代码唯一的存在理由：
 * 流程文档是**用户数据**，而它里面写着「条件」与「函数」两类节点要算的表达式。
 * 拿 `eval()` 或 `Function()` 去算等于把整台宿主的进程交给一份 JSON。
 *
 * ## 为什么单独成文件，而不复用 `scada-evaluator/script.mjs`
 *
 * 两份文法**不同**，而且差得不是一点：
 *
 * | | `script.mjs`（脚本资产） | 这里（流程表达式） |
 * | --- | --- | --- |
 * | 形态 | 语句式（赋值、`If`、`For`、函数定义） | **单表达式**，没有语句 |
 * | 标识符 | 字母数字下划线 | 再加 `.`（`a.b` 是**一个** token，不拆属性访问） |
 * | 未知变量 | 得 `null` | **抛错** `表达式引用了未知变量：X` |
 * | 结果 | `{ variables, trace }` | 一个标量 |
 *
 * 拿 `script.mjs` 去算表达式可以「差不多」跑对，但两处关键差异会立刻露出来：
 * 它容错（未知变量给 `null`）而 Kotlin 这一侧不容错 —— 那正是「流程里写错一个
 * 位号标识」唯一能被发现的地方。所以这里按 Kotlin 重写，两边可以逐行对读。
 *
 * ## 三处 Kotlin 怪癖，**照抄不修**
 *
 * 1. **值为 `null` 的变量等同「未知变量」**：Kotlin 是 `values[token] ?: throw`，
 *    而 `?:` 对 `null` 值同样触发。所以 `null` 走不通「引用一个已存在的空变量」
 *    这条路 —— 要判空得直接写 `null` 字面量。
 * 2. **比较只有一级**：`a > b > c` 在 `parseComparison()` 之后留下 `> c` 未消费，
 *    `requireEnd()` 抛 `表达式包含不支持的语法：> c`。不是「链式比较」，是语法错误。
 * 3. **`toNumber` 不认布尔**：`true + 1` 得到 `运算需要数值`，不是 `2`。而
 *    `evaluateBoolean()` 又**认**布尔（真值判据里 `is Boolean -> value`）。
 *    两处口径不同是 Kotlin 的原样。
 *
 * 文案逐字对齐，一处不改：前端把这些句子直接弹给用户，改了就是两套提示。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'

/** 比较运算符，长的在前（`>=` 必须优先于 `>`，否则 `a >= b` 会被读成 `a > (= b)`）。 */
const COMPARISON_OPERATORS = ['>=', '<=', '==', '!=', '>', '<'] as const

/** 一次求值会读到的变量表（Kotlin `Map<String, Any?>`）。 */
export type FlowValues = Readonly<Record<string, unknown>>

/**
 * 一个表达式 → 一个标量（Kotlin `evaluate()`）。
 *
 * 语法错误、未知变量、除零都抛 `platformError('validation', …)`，与 Kotlin 的
 * `ValidationException` 同一个信封（`code: 400`）。
 */
export function evaluateFlowExpression(expression: string, values: FlowValues): unknown {
  const parser = new FlowExpressionParser(expression, values)
  const result = parser.parseExpression()
  parser.requireEnd()
  return result
}

/**
 * 一个表达式 → 布尔（Kotlin `evaluateBoolean()`）。
 *
 * 四支判据照抄，包括最后那一条有点绕的：
 *
 * | 求值结果 | 判成 |
 * | --- | --- |
 * | `null` | `false` |
 * | 布尔 | 原样 |
 * | 数值 | `!== 0` |
 * | 其余 | `"true"` → `true`、`"false"` → `false`、**其他任何非空白文本 → `true`** |
 *
 * 最后那一支是「`'RUN'` 算真」的来源：Kotlin 的 `toBooleanStrictOrNull()` 只认
 * 全小写的 `true` / `false`，其余落到 `isNotBlank()`。所以 `'yes'`、`'1'`、`'TRUE'`
 * 全是真 —— 这不是疏漏，是「非空字符串即可」这条业务约定的实现方式。
 */
export function evaluateFlowBoolean(expression: string, values: FlowValues): boolean {
  const value = evaluateFlowExpression(expression, values)
  if (value === null || value === undefined) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = String(value)
  if (text === 'true') return true
  if (text === 'false') return false
  return text.trim().length > 0
}

/**
 * 递归下降解析器（Kotlin `ScadaFlowExpression.Parser`）。
 *
 * 六层，优先级从低到高：`parseOr` → `parseAnd` → `parseComparison` →
 * `parseAdditive` → `parseMultiplicative` → `parseUnary` → `parsePrimary`。
 * 与 Kotlin 一样写成**方法**而不是一组纯函数：`index` 是唯一的状态，
 * 传参会把它变成七个参数。
 */
class FlowExpressionParser {
  private index = 0

  constructor(
    private readonly text: string,
    private readonly values: FlowValues,
  ) {}

  /** 入口：`||` 是优先级最低的那一层。 */
  parseExpression(): unknown {
    return this.parseOr()
  }

  /** 末尾只允许空白（Kotlin `requireEnd()`）。剩下的原文进错误文案，方便定位。 */
  requireEnd(): void {
    this.skipSpace()
    if (this.index < this.text.length) {
      throw platformError('validation', `表达式包含不支持的语法：${this.text.slice(this.index)}`)
    }
  }

  private parseOr(): unknown {
    let left = this.parseAnd()
    for (;;) {
      this.skipSpace()
      if (!this.text.startsWith('||', this.index)) {
        return left
      }
      this.index += 2
      const right = this.parseAnd()
      // 不是短路求值：Kotlin 这里两边都算完了再 `truthy(left) || truthy(right)`，
      // 所以 `a || (1/0)` 在 `a` 为真时**仍然**抛「除数不能为零」。照抄。
      left = truthyOf(left) || truthyOf(right)
    }
  }

  private parseAnd(): unknown {
    let left = this.parseComparison()
    for (;;) {
      this.skipSpace()
      if (!this.text.startsWith('&&', this.index)) {
        return left
      }
      this.index += 2
      const right = this.parseComparison()
      left = truthyOf(left) && truthyOf(right)
    }
  }

  /** 比较**只有一级**（见文件头第 2 条怪癖）。 */
  private parseComparison(): unknown {
    const left = this.parseAdditive()
    this.skipSpace()
    const operator = this.peekOperator()
    if (operator === null) {
      return left
    }
    this.index += operator.length
    const right = this.parseAdditive()
    return compareOf(left, operator, right)
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative()
    for (;;) {
      this.skipSpace()
      const current = this.text[this.index]
      if (this.index >= this.text.length || (current !== '+' && current !== '-')) {
        return left
      }
      this.index += 1
      const right = this.parseMultiplicative()
      left = arithmeticOf(left, right, current)
    }
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary()
    for (;;) {
      this.skipSpace()
      const current = this.text[this.index]
      if (this.index >= this.text.length || (current !== '*' && current !== '/' && current !== '%')) {
        return left
      }
      this.index += 1
      const right = this.parseUnary()
      left = arithmeticOf(left, right, current)
    }
  }

  private parseUnary(): unknown {
    this.skipSpace()
    if (this.index < this.text.length && this.text[this.index] === '-') {
      this.index += 1
      // 递归而不是「读一个 primary 再取负」：`--1` 在 Kotlin 上是合法的（`1`）。
      const value = this.parseUnary()
      const number = numberOf(value)
      if (number === null) {
        throw platformError('validation', '负号只能作用于数值')
      }
      return -number
    }
    return this.parsePrimary()
  }

  private parsePrimary(): unknown {
    this.skipSpace()
    if (this.index >= this.text.length) {
      throw platformError('validation', '表达式意外结束')
    }
    const current = this.text[this.index]!
    if (current === '(') {
      this.index += 1
      const value = this.parseExpression()
      this.skipSpace()
      if (this.index >= this.text.length || this.text[this.index] !== ')') {
        throw platformError('validation', '表达式括号不匹配')
      }
      this.index += 1
      return value
    }
    if (current === "'" || current === '"') {
      return this.parseString(current)
    }
    if (isDigit(current) || current === '.') {
      return this.parseNumber()
    }
    if (isLetter(current) || current === '_') {
      return this.parseIdentifier()
    }
    throw platformError('validation', `表达式包含无法识别的字符：${current}`)
  }

  /**
   * 一段字符串字面量：`'…'` 或 `"…"`，**唯一的转义是反斜杠**。
   *
   * 没有 `\n` / `\t` 这些：`\` 后面的字符原样进结果（`'\n'` 得到两个字符 `\` 与 `n`
   * 里的后一个，也就是 `n`）。这是 Kotlin 的三行循环，照抄。
   */
  private parseString(quote: string): string {
    this.index += 1
    let out = ''
    while (this.index < this.text.length && this.text[this.index] !== quote) {
      const character = this.text[this.index]!
      if (character === '\\' && this.index + 1 < this.text.length) {
        this.index += 1
        out += this.text[this.index]!
      } else {
        out += character
      }
      this.index += 1
    }
    if (this.index >= this.text.length) {
      throw platformError('validation', '表达式字符串缺少结束引号')
    }
    this.index += 1
    return out
  }

  /** 数字：连续数字 + 至多一个小数点（没有指数、没有符号 —— 符号是 `parseUnary` 的事）。 */
  private parseNumber(): number {
    const start = this.index
    let seenDot = false
    while (this.index < this.text.length) {
      const character = this.text[this.index]!
      if (isDigit(character)) {
        this.index += 1
        continue
      }
      if (character === '.' && !seenDot) {
        seenDot = true
        this.index += 1
        continue
      }
      break
    }
    const text = this.text.slice(start, this.index)
    const parsed = Number(text)
    if (!Number.isFinite(parsed)) {
      throw platformError('validation', `无效数值：${text}`)
    }
    return parsed
  }

  /**
   * 标识符：字母 / 数字 / `_` / `.`。三个字面量，其余从变量表取。
   *
   * `values[token] ?: throw` 那条怪癖在这里显形：**值为 `null` 的变量也算未知**。
   * 用 `Object.hasOwn` 判存在会让「引用一个空的布尔变量」在 TS 上返回 `null`
   * 而在 JVM 上 400 —— 二者对用户是两种完全不同的提示。
   */
  private parseIdentifier(): unknown {
    const start = this.index
    while (this.index < this.text.length) {
      const character = this.text[this.index]!
      if (isLetterOrDigit(character) || character === '_' || character === '.') {
        this.index += 1
        continue
      }
      break
    }
    const token = this.text.slice(start, this.index)
    if (token === 'true') return true
    if (token === 'false') return false
    if (token === 'null') return null
    const value = Object.hasOwn(this.values, token) ? this.values[token] : undefined
    if (value === null || value === undefined) {
      throw platformError('validation', `表达式引用了未知变量：${token}`)
    }
    return value
  }

  private peekOperator(): string | null {
    for (const operator of COMPARISON_OPERATORS) {
      if (this.text.startsWith(operator, this.index)) {
        return operator
      }
    }
    return null
  }

  private skipSpace(): void {
    while (this.index < this.text.length && isWhitespace(this.text[this.index]!)) {
      this.index += 1
    }
  }
}

/**
 * 真值判据（Kotlin `truthy()`）：`null` 假、布尔原样、数值非零、其余非空白。
 *
 * 与 {@link evaluateFlowBoolean} 的**同一个**口径，但两者不能合并调用：
 * Kotlin 那边分别是 `Parser.truthy()`（内部，`&&`/`||` 用）与
 * `ScadaFlowExpression.evaluateBoolean()`（外部入口）。合并会让顶层入口多一次
 * 表达式解析。
 */
function truthyOf(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  return String(value).trim().length > 0
}

/**
 * 数值化（Kotlin `toNumber()`）：数值、可解析的字符串，其余 `null`。
 *
 * **布尔不认**（`true` → `null`）：见文件头第 3 条怪癖。
 */
function numberOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * 比较（Kotlin `compare()`）：两边都能数值化就按数值，否则按文本。
 *
 * 文本分支的三处细节照抄：
 * - `==` / `!=` 用 `leftText === rightText`，而 `leftText` 可能是 `null`（`null == null` 为真）；
 * - `> < >= <=` 把 `null` 当空串（`(leftText ?: "")`）；
 * - 比较是**区分大小写**的字典序（Kotlin `String.compareTo` 与 JS `<` 在 BMP 上同序）。
 */
function compareOf(left: unknown, operator: string, right: unknown): boolean {
  const leftNumber = numberOf(left)
  const rightNumber = numberOf(right)
  if (leftNumber !== null && rightNumber !== null) {
    switch (operator) {
      case '>': return leftNumber > rightNumber
      case '<': return leftNumber < rightNumber
      case '>=': return leftNumber >= rightNumber
      case '<=': return leftNumber <= rightNumber
      case '==': return leftNumber === rightNumber
      case '!=': return leftNumber !== rightNumber
      default: throw platformError('validation', `不支持的操作符：${operator}`)
    }
  }
  const leftText = left === null || left === undefined ? null : String(left)
  const rightText = right === null || right === undefined ? null : String(right)
  switch (operator) {
    case '==': return leftText === rightText
    case '!=': return leftText !== rightText
    case '>': return (leftText ?? '') > (rightText ?? '')
    case '<': return (leftText ?? '') < (rightText ?? '')
    case '>=': return (leftText ?? '') >= (rightText ?? '')
    case '<=': return (leftText ?? '') <= (rightText ?? '')
    default: throw platformError('validation', `不支持的操作符：${operator}`)
  }
}

/**
 * 四则运算（Kotlin `arithmetic()`）：两边都必须是数值，结果是 `number`。
 *
 * 三种失败各一句，**除零单独一句**：`除数不能为零` 与 `取模的除数不能为零`
 * 分开是 Kotlin 的原样（`%` 的提示里带「取模」二字，用户在流程编辑器里
 * 一眼能看出是哪个运算符）。
 *
 * 结果永远是 `number`（不是 `bigint`，也不做整数/小数分叉）：Kotlin 是 `Double`，
 * 所以 `1 / 3` 得 `0.333…` 而 `10 / 2` 得 `5`（`Double` 的 `5.0` 经 JSON 是 `5`）。
 */
function arithmeticOf(left: unknown, right: unknown, operator: string): number {
  const leftNumber = numberOf(left)
  if (leftNumber === null) {
    throw platformError('validation', '运算需要数值')
  }
  const rightNumber = numberOf(right)
  if (rightNumber === null) {
    throw platformError('validation', '运算需要数值')
  }
  switch (operator) {
    case '+': return leftNumber + rightNumber
    case '-': return leftNumber - rightNumber
    case '*': return leftNumber * rightNumber
    case '/':
      if (rightNumber === 0) throw platformError('validation', '除数不能为零')
      return leftNumber / rightNumber
    case '%':
      if (rightNumber === 0) throw platformError('validation', '取模的除数不能为零')
      return leftNumber % rightNumber
    default: throw platformError('validation', `不支持的运算符：${operator}`)
  }
}

/** Kotlin `Char.isWhitespace()`。用**白名单**而不是 `/\s/`：后者在 JS 里还含 `\uFEFF`。 */
function isWhitespace(character: string): boolean {
  return character === ' ' || character === '\t' || character === '\n'
    || character === '\r' || character === '\f' || character === '\v'
    || character === '\u00a0' || character === '\u2028' || character === '\u2029'
    || character === '\u3000'
}

/**
 * Kotlin `Char.isDigit()`（Unicode 十进制数字）。
 *
 * 用 `\p{Nd}` 而不是 `0-9`：Kotlin 的 `isDigit` 认全角与阿拉伯-印度数字，
 * 而 `Number('١')` 在 JS 里是 `NaN` —— 那是**唯一**一处「两端都收但结果不同」的
 * 入口。选「与 Kotlin 同一个字符集」，再让 `Number()` 的 `NaN` 落到
 * `无效数值：X` 那句上：至少错误是响亮的。
 */
function isDigit(character: string): boolean {
  return /\p{Nd}/u.test(character)
}

/** Kotlin `Char.isLetter()`（Unicode 字母）。 */
function isLetter(character: string): boolean {
  return /\p{L}/u.test(character)
}

/** Kotlin `Char.isLetterOrDigit()`。 */
function isLetterOrDigit(character: string): boolean {
  return isLetter(character) || isDigit(character)
}
