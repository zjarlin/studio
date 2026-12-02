/**
 * 切入点表达式：把 AspectJ 的语法翻译成 TypeScript 里**可判**的那一部分。
 *
 * ## 为什么要有表达式，而不是直接写谓词函数
 *
 * 谓词函数（`(member) => member.name.startsWith('list')`）能表达一切，但读的人
 * 看不出「这条切面命中了哪些成员」—— 那正是切面最贵的缺陷形态：
 * 织错一个包，症状是「某个端点凭空多了一次鉴权」或「某条查询慢了一倍」，
 * 而代码里那一行 `@Around` 看起来完全正常。表达式可以**被解释**：
 * {@link explainPointcut} 会把一个成员为什么命中/不命中逐条列出来，
 * 织入诊断因此能回答「谁被织了、为什么」。
 *
 * ## 支持的是 AspectJ 的一个子集，缺的部分**报错**而不是静默忽略
 *
 * | AspectJ 写法 | 本包 | 说明 |
 * | --- | --- | --- |
 * | `execution(* com.acme.service.*Service.*(..))` | ✅ | 包名用 `:` 分隔，见下 |
 * | `execution(* Controller.list(..))` | ✅ | 省略包名 = 任意包 |
 * | `execution(* **.save(..))` | ✅ | `**` 是任意段（含零段） |
 * | `execution(* *(..))` | ✅ | 全部方法 |
 * | `within(@Transactional *)` | ➜ `marked('Transactional')` | TS 没有类注解反射，用标记名 |
 * | `args(..)` / `args()` / `args(2)` | ✅ | 类型被擦除，只剩个数 |
 * | `@annotation(x)` / `this(x)` / `target(x)` | ❌ 报错 | 无对应运行时事实，给一个「永假」会静默失效 |
 * | `&&` / `||` / `!` | ✅ | 与 AspectJ 同优先级（`!` > `&&` > `||`） |
 *
 * 少了 `bean()` / `@within()` / `cflow()` 这类：它们要么依赖 Spring 容器，
 * 要么依赖调用栈，而本包是**织入点驱动**的（谁织入谁提供签名），不猜。
 *
 * ## 包分隔符为什么不是 `.`
 *
 * AspectJ 用 `.` 分隔包（`com.acme.service.ComponentController`）。TS 世界里
 * 包名本身就是一个标识（`@zjarlin/iot-assembly-ui`），里面带 `/` 与 `-`，
 * 用 `.` 当分隔符会与「类名.成员名」的写法撞在一起。所以本包定：
 * **`包名:类名.成员名`**，`:` 之前是包、之后是类；不带 `:` 就是只看类名。
 * 这是与 AspectJ **唯一**的语法差别，且它带来一个好处：`explainPointcut`
 * 输出的名字与 `package.json` 里的 `name` 逐字一致，抄进 grep 就能定位。
 */

import type { AspectMember } from './signature.ts'

/** 切入点表达式解析后的形状。 */
export type PointcutExpression =
  | { readonly kind: 'all' }
  | { readonly kind: 'execution'; readonly pattern: ExecutionPattern }
  | { readonly kind: 'within'; readonly pattern: ClassPattern }
  | { readonly kind: 'marked'; readonly marks: readonly string[] }
  | { readonly kind: 'args'; readonly count: number | undefined }
  | { readonly kind: 'and'; readonly left: PointcutExpression; readonly right: PointcutExpression }
  | { readonly kind: 'or'; readonly left: PointcutExpression; readonly right: PointcutExpression }
  | { readonly kind: 'not'; readonly inner: PointcutExpression }

/** `execution(<返回类型> <包:类>.方法(参数))` 里被保留的三段。 */
export interface ExecutionPattern {
  /** 包名（含通配）。`undefined` = 任意包。 */
  readonly packageName: string | undefined
  /** 类名（含通配）。 */
  readonly className: string
  /** 成员名（含通配）。 */
  readonly name: string
  /** 参数个数；`undefined` = `..`（任意，含未知）。 */
  readonly parameterCount: number | undefined
  /** `execution` 天然只谈方法。 */
  readonly kind: 'method'
}

/** `within(...)` 的类模式。 */
export interface ClassPattern {
  readonly packageName: string | undefined
  readonly className: string
}

/** 解析失败时抛的错误：带原文位置，因为表达式通常写在一个字符串里。 */
export class PointcutSyntaxError extends Error {
  constructor(
    message: string,
    readonly source: string,
    readonly position: number,
  ) {
    super(`${message}（表达式 \`${source}\` 第 ${position} 个字符）`)
    this.name = 'PointcutSyntaxError'
  }
}

/**
 * 解析切入点表达式。
 *
 * ```ts
 * parsePointcut("execution(* @zjarlin/iot-assembly-ui:*Controller.save(..)) && !marked('Audited')")
 * ```
 * 包名里可以有 `/` `-` `.`，所以类名段必须一直读到 `(`、`)`、空白、`&&`、`||`
 * 或末尾，再按「最后一个 `:` 之前是包」切。
 */
export function parsePointcut(source: string): PointcutExpression {
  const parser = new Parser(source)
  const expression = parser.parseOr()
  parser.expectEnd()
  return expression
}

/** `true` 表示这条表达式命中了这个成员。 */
export function matchesPointcut(expression: PointcutExpression, member: AspectMember): boolean {
  switch (expression.kind) {
    case 'all':
      return true
    case 'execution':
      return matchExecution(expression.pattern, member)
    case 'within':
      return matchClass(expression.pattern, member)
    case 'marked':
      return matchMarks(expression.marks, member)
    case 'args':
      return matchArgs(expression.count, member)
    case 'and':
      return matchesPointcut(expression.left, member) && matchesPointcut(expression.right, member)
    case 'or':
      return matchesPointcut(expression.left, member) || matchesPointcut(expression.right, member)
    case 'not':
      return !matchesPointcut(expression.inner, member)
  }
}

/** 判定过程的逐步结论：诊断面板与用例读它，而不是读一个 `true`/`false`。 */
export interface PointcutExplanation {
  /** 最终结论。 */
  readonly matched: boolean
  /** 每个子表达式的结论与说明，顺序与表达式的求值顺序一致。 */
  readonly steps: readonly { readonly label: string; readonly matched: boolean; readonly reason: string }[]
}

/**
 * 解释一条表达式为什么不命中。
 *
 * 这是本包与「一个谓词函数」的主要区别：切面失效在生产环境里通常**没有症状之外的证据**，
 * 而这里能把「没命中」变成一句可读的话（`成员名 list 不匹配 list*`）。
 */
export function explainPointcut(expression: PointcutExpression, member: AspectMember): PointcutExplanation {
  const steps: { label: string; matched: boolean; reason: string }[] = []
  const matched = explain(expression, member, steps)
  return { matched, steps }
}

function explain(
  expression: PointcutExpression,
  member: AspectMember,
  steps: { label: string; matched: boolean; reason: string }[],
): boolean {
  switch (expression.kind) {
    case 'all': {
      steps.push({ label: 'all', matched: true, reason: '无条件命中' })
      return true
    }
    case 'execution': {
      const value = matchExecution(expression.pattern, member)
      steps.push({ label: `execution(${describeExecution(expression.pattern)})`, matched: value, reason: executionReason(expression.pattern, member) })
      return value
    }
    case 'within': {
      const value = matchClass(expression.pattern, member)
      steps.push({ label: `within(${describeClass(expression.pattern)})`, matched: value, reason: classReason(expression.pattern, member) })
      return value
    }
    case 'marked': {
      const value = matchMarks(expression.marks, member)
      steps.push({ label: `marked(${expression.marks.join(', ')})`, matched: value, reason: `类上的标记是 [${(member.marks ?? []).join(', ')}]` })
      return value
    }
    case 'args': {
      const value = matchArgs(expression.count, member)
      steps.push({ label: `args(${expression.count ?? '..'})`, matched: value, reason: `参数个数是 ${member.parameterCount ?? '未知'}` })
      return value
    }
    case 'and': {
      const left = explain(expression.left, member, steps)
      const right = explain(expression.right, member, steps)
      return left && right
    }
    case 'or': {
      const left = explain(expression.left, member, steps)
      const right = explain(expression.right, member, steps)
      return left || right
    }
    case 'not': {
      const inner = explain(expression.inner, member, steps)
      return !inner
    }
  }
}

/** 通配匹配：`*` 匹配除分隔符外的任意字符，`**` 匹配含分隔符的任意字符。 */
function matchGlob(pattern: string, value: string, separator: string): boolean {
  if (pattern === '*' || pattern === '**') return true
  // 把 `**` 与 `*` 翻成正则：`**` → `.*`，单个 `*` → `[^sep]*`。
  let regex = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const ch = pattern[index] ?? ''
    if (ch === '*') {
      if (pattern[index + 1] === '*') {
        regex += '.*'
        index += 1
      } else {
        regex += separator === '' ? '.*' : `[^${escapeRegex(separator)}]*`
      }
      continue
    }
    regex += escapeRegex(ch)
  }
  return new RegExp(`^${regex}$`).test(value)
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

function matchExecution(pattern: ExecutionPattern, member: AspectMember): boolean {
  if (member.kind !== 'method') return false
  if (!matchName(pattern.name, member.name, '.')) return false
  if (!matchName(pattern.className, member.className, ':')) return false
  if (pattern.packageName !== undefined) {
    if (member.packageName === undefined) return false
    if (!matchGlob(pattern.packageName, member.packageName, ':')) return false
  }
  if (pattern.parameterCount === undefined) return true
  return member.parameterCount === pattern.parameterCount
}

function matchName(pattern: string, value: string, separator: string): boolean {
  return matchGlob(pattern, value, separator)
}

function matchClass(pattern: ClassPattern, member: AspectMember): boolean {
  if (!matchGlob(pattern.className, member.className, ':')) return false
  if (pattern.packageName === undefined) return true
  if (member.packageName === undefined) return false
  return matchGlob(pattern.packageName, member.packageName, ':')
}

function matchMarks(marks: readonly string[], member: AspectMember): boolean {
  const owned = member.marks ?? []
  return marks.some((mark) => owned.includes(mark))
}

function matchArgs(count: number | undefined, member: AspectMember): boolean {
  if (count === undefined) return true
  return member.parameterCount === count
}

function describeExecution(pattern: ExecutionPattern): string {
  const head = pattern.packageName === undefined ? '' : `${pattern.packageName}:`
  const args = pattern.parameterCount === undefined ? '..' : String(pattern.parameterCount)
  return `* ${head}${pattern.className}.${pattern.name}(${args})`
}

function describeClass(pattern: ClassPattern): string {
  return pattern.packageName === undefined ? pattern.className : `${pattern.packageName}:${pattern.className}`
}

function executionReason(pattern: ExecutionPattern, member: AspectMember): string {
  if (member.kind !== 'method') return `成员是属性（${member.kind}），execution 只谈方法`
  if (!matchName(pattern.name, member.name, '.')) return `成员名 ${member.name} 不匹配 ${pattern.name}`
  if (!matchName(pattern.className, member.className, ':')) return `类名 ${member.className} 不匹配 ${pattern.className}`
  if (pattern.packageName !== undefined && member.packageName !== pattern.packageName && !matchGlob(pattern.packageName, member.packageName ?? '', ':')) {
    return `包名 ${member.packageName ?? '（未声明）'} 不匹配 ${pattern.packageName}`
  }
  if (pattern.parameterCount !== undefined && member.parameterCount !== pattern.parameterCount) {
    return `参数个数 ${member.parameterCount ?? '未知'} 不等于 ${pattern.parameterCount}`
  }
  return '全部条件成立'
}

function classReason(pattern: ClassPattern, member: AspectMember): string {
  if (!matchGlob(pattern.className, member.className, ':')) return `类名 ${member.className} 不匹配 ${pattern.className}`
  if (pattern.packageName !== undefined && !matchGlob(pattern.packageName, member.packageName ?? '', ':')) {
    return `包名 ${member.packageName ?? '（未声明）'} 不匹配 ${pattern.packageName}`
  }
  return '全部条件成立'
}

class Parser {
  private index = 0

  constructor(private readonly source: string) {}

  parseOr(): PointcutExpression {
    let left = this.parseAnd()
    for (;;) {
      this.skipSpace()
      if (!this.source.startsWith('||', this.index)) return left
      this.index += 2
      left = { kind: 'or', left, right: this.parseAnd() }
    }
  }

  private parseAnd(): PointcutExpression {
    let left = this.parseUnary()
    for (;;) {
      this.skipSpace()
      if (!this.source.startsWith('&&', this.index)) return left
      this.index += 2
      left = { kind: 'and', left, right: this.parseUnary() }
    }
  }

  private parseUnary(): PointcutExpression {
    this.skipSpace()
    if (this.source.startsWith('!', this.index)) {
      this.index += 1
      return { kind: 'not', inner: this.parseUnary() }
    }
    if (this.source.startsWith('(', this.index)) {
      this.index += 1
      const inner = this.parseOr()
      this.skipSpace()
      this.expectChar(')', '缺少右括号')
      return inner
    }
    return this.parseCall()
  }

  private parseCall(): PointcutExpression {
    const name = this.identifier()
    this.skipSpace()
    if (!this.source.startsWith('(', this.index)) this.fail(`\`${name}\` 后面必须是 \`(\``)
    this.index += 1
    switch (name) {
      case 'execution':
        return { kind: 'execution', pattern: this.parseExecution() }
      case 'within':
        return { kind: 'within', pattern: this.parseWithin() }
      case 'marked':
        return { kind: 'marked', marks: this.parseMarks() }
      case 'args':
        return { kind: 'args', count: this.parseArgs() }
      default:
        // 不认识的函数名**报错**：静默当成「永假」会让整条切面悄无声息地不生效，
        // 而那种缺陷在生产环境里表现为「忘了加鉴权」，不是「报错」。
        this.fail(`不认识的切入点函数 \`${name}\``)
    }
  }

  /** 括号已经吃掉了 `(`，这里是 `execution(...)` 的内容。 */
  private parseExecution(): ExecutionPattern {
    this.skipSpace()
    const returnType = this.readToken()
    if (returnType.length === 0) this.fail('`execution` 缺少返回类型（写 `*` 表示任意）')
    this.skipSpace()
    const qualified = this.readQualified(
      '`execution` 要写「返回类型 类名.方法名(..)」；这里缺少「类名.方法名」里的方法名',
    )
    this.skipSpace()
    this.expectChar('(', '`execution` 的方法名后面必须是 `(`')
    const parameterText = this.readParenBody()
    // 这里是**两层**右括号：`(..)` 的那一层由 `readParenBody` 停在上面，
    // 后面还有一个把 `execution(` 闭合掉。少吞任何一个，`expectEnd` 都会报
    // 「末尾有多余内容」——而报错位置指向表达式结尾，看不出是哪一层少了。
    this.consumeParenClose('`execution` 的参数列表缺少右括号')
    this.skipSpace()
    this.consumeParenClose('`execution` 缺少右括号')
    const { packageName, className, name } = this.splitQualified(qualified)
    const parameterCount = this.parameterCountOf(parameterText)
    return { packageName, className, name, parameterCount, kind: 'method' }
  }

  private parseWithin(): ClassPattern {
    this.skipSpace()
    const qualified = this.readQualified()
    this.skipSpace()
    this.expectChar(')', '`within` 缺少右括号')
    if (qualified.includes('(')) this.fail('`within` 只谈类，不写方法')
    const { packageName, className } = this.splitClassOnly(qualified)
    return { packageName, className }
  }

  private parseMarks(): readonly string[] {
    const marks: string[] = []
    for (;;) {
      this.skipSpace()
      if (this.source.startsWith(')', this.index)) {
        this.index += 1
        break
      }
      const quote = this.source[this.index]
      if (quote !== '\'' && quote !== '"') this.fail('`marked` 的参数必须是带引号的标记名')
      const end = this.source.indexOf(quote ?? '', this.index + 1)
      if (end === -1) this.fail('标记名的引号没有闭合')
      const value = this.source.slice(this.index + 1, end)
      if (value.length === 0) this.fail('标记名不能是空串')
      marks.push(value)
      this.index = end + 1
      this.skipSpace()
      if (this.source.startsWith(',', this.index)) {
        this.index += 1
        continue
      }
      this.expectChar(')', '`marked` 的参数列表没有闭合')
      break
    }
    if (marks.length === 0) this.fail('`marked()` 至少要一个标记名')
    return marks
  }

  /** 括号已经吃掉了 `(`；这里读到配对的 `)` 并把内容交出。 */
  private parseArgs(): number | undefined {
    const body = this.readParenBody()
    // `args(...)` 只有一层括号：`readParenBody` 停住的那个就是闭合括号。
    this.consumeParenClose('`args(...)` 的括号没有闭合')
    return this.parameterCountOf(body)
  }

  /** 吃掉 `readParenBody` 停在上面的那个 `)`。 */
  private consumeParenClose(message: string): void {
    if (this.source[this.index] !== ')') this.fail(message)
    this.index += 1
  }

  /**
   * 参数列表里只认「有几个参数」，且**只有一种写法能表达个数**。
   *
   * | 写法 | 含义 |
   * | --- | --- |
   * | `()` | **确知零参** |
   * | `(..)` | 任意，**含未知** |
   * | `(2)` | **两个**参数（数字就是个数） |
   * | `(*, *)` | 两个参数（每个 `*` 占一位） |
   *
   * ## 为什么 `(2)` 是「两个参数」而不是「一个叫 2 的类型」
   *
   * AspectJ 的 `args(String, int)` 里每个位置是一个**类型**。TS 没有运行期类型，
   * 所以本包把「数字」定义成个数、把「`*`」定义成占位符 —— 两个入口指向同一件事。
   *
   * 起初的实现把 `(2)` 当成「一个占位符」算出 1，于是 `execution(* C.m(2))`
   * 命中的是**单参**方法：一个本该精确的切点静默命中了错的成员。用例当时只测了
   * `args(1)` —— 而它两种读法都得 1，所以这个缺陷一直没被抓住（写 README 时
   * 拿真实例子跑才发现）。现在纯数字是数量、`*` 列表是占位符，两者混写**报错**：
   * `(2, *)` 到底是三位还是两位？没有第三种合理解释，给一个「猜」比报错更糟。
   *
   * 类型名（AspectJ 的 `args(String)`）同样报错：接受它等于假装类型判得出来。
   */
  private parameterCountOf(raw: string): number | undefined {
    const body = raw.trim()
    // 空串是**确知零参**，`..` 才是「任意（含未知）」。这两者抹平会让
    // `execution(* C.m())` 命中所有参数未知的方法 —— 一条本该精确的切点变成全量。
    if (body === '') return 0
    if (body === '..') return undefined
    // 纯数字：**数字就是个数**（`(2)` = 两个参数）。
    if (/^\d+$/.test(body)) {
      const count = Number(body)
      if (!Number.isSafeInteger(count)) this.fail(`参数个数 \`${body}\` 不是安全整数`)
      return count
    }
    const parts = body.split(',').map((part) => part.trim())
    if (parts.includes('..')) this.fail('`..` 只能单独出现，不能与具体参数混写')
    for (const part of parts) {
      if (part === '*') continue
      if (/^\d+$/.test(part)) {
        this.fail(
          `参数列表里不能把「个数」与 \`*\` 占位符混写（收到 \`${body}\`）：`
            + '要么写纯数字 `(3)` 表示三个参数，要么写 `(*, *, *)`。',
        )
      }
      this.fail(`参数占位符只支持 \`..\`、\`*\` 与数字（收到 \`${part}\`）；运行时没有类型信息`)
    }
    return parts.length
  }

  /** 读到空格 / 表达式运算符 / 括号为止的一段（返回类型位置用）。 */
  private readToken(): string {
    const start = this.index
    while (this.index < this.source.length) {
      const rest = this.source.slice(this.index)
      if (/\s/.test(rest[0] ?? '') || rest.startsWith('&&') || rest.startsWith('||') || rest[0] === '(' || rest[0] === ')') break
      this.index += 1
    }
    return this.source.slice(start, this.index)
  }

  /** 读「包:类」或「包:类.方法」；遇到 `(` / `)` / 空白 / 运算符停下。 */
  private readQualified(emptyMessage = '缺少类名'): string {
    const start = this.index
    while (this.index < this.source.length) {
      const rest = this.source.slice(this.index)
      if (/\s/.test(rest[0] ?? '') || rest.startsWith('&&') || rest.startsWith('||') || rest[0] === '(' || rest[0] === ')') break
      this.index += 1
    }
    const raw = this.source.slice(start, this.index)
    if (raw.length === 0) this.fail(emptyMessage)
    return raw
  }

  /** 读一对括号之间的原文，`index` 停在配对的 `)` 上。 */
  private readParenBody(): string {
    const start = this.index
    let depth = 1
    while (this.index < this.source.length) {
      const ch = this.source[this.index]
      if (ch === '(') depth += 1
      if (ch === ')') {
        depth -= 1
        if (depth === 0) break
      }
      this.index += 1
    }
    if (depth !== 0) this.fail('括号没有闭合')
    return this.source.slice(start, this.index)
  }

  /**
   * 切「包 / 类 / 方法」三段。
   *
   * 支持两种省略写法，它们在 AspectJ 里都合法，且这里**不能**退化成报错：
   * - `execution(* *(..))`（只有 `*`）→ 类与方法都是 `*`，即「任意类的任意方法」；
   * - `execution(* Service.save(..))` → 包名省略，任意包里的 `Service`。
   */
  private splitQualified(raw: string): { packageName: string | undefined; className: string; name: string } {
    const colon = raw.lastIndexOf(':')
    const packageName = colon === -1 ? undefined : raw.slice(0, colon)
    const rest = colon === -1 ? raw : raw.slice(colon + 1)
    if (rest.length === 0) this.fail('`:` 后面缺少类名')
    if (packageName !== undefined && packageName.length === 0) this.fail('`:` 前面缺少包名')
    // `*` / `*(..)` 的写法：类与方法都通配。
    if (rest === '*') return { packageName, className: '*', name: '*' }
    const dot = rest.lastIndexOf('.')
    if (dot === -1) this.fail('缺少「类名.方法名」里的方法名（全通配请写 `*(..)`）')
    const className = rest.slice(0, dot)
    const name = rest.slice(dot + 1)
    if (className.length === 0) this.fail('方法名前面缺少类名')
    if (name.length === 0) this.fail('类名后面缺少方法名')
    return { packageName, className, name }
  }

  /**
   * 只切「包 / 类」两段（`within` 用）。
   *
   * `within` 没有方法名，所以**不能**复用上一条：那边的 `.` 是方法分隔符。
   * 类名里出现 `.` 时只可能是包子路径，而 `:` 已经把包与类隔开了。
   */
  private splitClassOnly(raw: string): { packageName: string | undefined; className: string } {
    const colon = raw.lastIndexOf(':')
    const packageName = colon === -1 ? undefined : raw.slice(0, colon)
    const className = colon === -1 ? raw : raw.slice(colon + 1)
    if (className.length === 0) this.fail('`:` 后面缺少类名')
    if (packageName !== undefined && packageName.length === 0) this.fail('`:` 前面缺少包名')
    return { packageName, className }
  }

  private identifier(): string {
    this.skipSpace()
    const start = this.index
    // 允许 `@` 开头：`@annotation(..)` / `@within(..)` 是 AspectJ 独有写法，
    // 让它们走到「不认识的切入点函数」那条报错，比「缺少函数名」更能指向病灶。
    while (this.index < this.source.length && /[A-Za-z_@.]/.test(this.source[this.index] ?? '')) this.index += 1
    if (this.index === start) this.fail('缺少切入点函数名')
    return this.source.slice(start, this.index)
  }

  private expectChar(ch: string, message: string): void {
    this.skipSpace()
    if (this.source[this.index] !== ch) this.fail(message)
    this.index += 1
  }

  private skipSpace(): void {
    while (this.index < this.source.length && /\s/.test(this.source[this.index] ?? '')) this.index += 1
  }

  expectEnd(): void {
    this.skipSpace()
    if (this.index < this.source.length) this.fail('表达式末尾有多余内容')
  }

  private fail(message: string): never {
    throw new PointcutSyntaxError(message, this.source, this.index)
  }
}
