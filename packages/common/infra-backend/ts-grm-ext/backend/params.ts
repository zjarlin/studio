/**
 * 命名参数 → 位置参数。
 *
 * ## 为什么要自己转
 *
 * 待迁移代码用的是 TypeORM 的命名参数：`where('n.archived = :notArchived', { notArchived: false })`。
 * `grm-db` 的连接只认位置参数（`$1` / `?`），而 `pg` 与 `sql.js` 的位置风格还不同。
 *
 * ## 三条必须支持的写法
 *
 * | 写法 | 含义 | 出现在 |
 * | --- | --- | --- |
 * | `:name` | 单个值 | 绝大多数条件 |
 * | `:...name` | **展开成列表**（`IN (:...ids)`） | 22 处 `IN` 条件 |
 * | `::type` | PostgreSQL 类型转换 | 4 处 `?::jsonb` |
 *
 * `::type` 与 `:name` 的判别靠「后面紧跟另一个 `:`」：TypeORM 的写法里
 * `?::jsonb` 是「位置占位符 + 类型转换」，而 `:name` 是命名参数，两者的前缀不同
 * （前者是 `?`），但正则仍会把 `::jsonb` 里的 `:jsonb` 当成命名参数。所以扫描时
 * **遇到 `::` 就整段跳过**，不尝试替换。
 *
 * ## 一个命名参数出现多次
 *
 * 同一个名字在 SQL 里出现 N 次时：
 *
 * - `numbered` 风格（PG）每次都要一个新的 `$n` —— 复用 `$1` 也是合法的，
 *   但 `pg` 的 `values` 数组长度必须覆盖最大编号，所以「按出现顺序编号、
 *   数组里重复放同一个值」是最省心的做法（参数个数会多一些，语义不变）；
 * - `positional` 风格（sql.js）本来就只有 `?`，天然按出现顺序绑。
 *
 * 两条都归一到「按出现顺序追加参数」，于是 `sql()` 只有一个实现。
 */

/** 在这次替换里累积的结果。 */
export interface RenderResult {
  readonly text: string
  readonly params: readonly unknown[]
}

/** 参数占位符风格：`numbered` = `$1`/`$2`，`positional` = `?`。 */
export type Placeholder = 'numbered' | 'positional'

/**
 * 把 `:name` / `:...name` 换成位置占位符。
 *
 * `::type` 原样保留（见文件头）。
 */
export function renderParams(
  statement: string,
  values: Readonly<Record<string, unknown>> | undefined,
  style: Placeholder,
): RenderResult {
  const params: unknown[] = []
  let out = ''
  let index = 0
  while (index < statement.length) {
    const char = statement[index]
    // SQL 字符串字面量：单引号内的内容一个字都不动。
    //
    // 没有这一步时，含冒号的字面量会被当成命名参数 —— 本仓的
    // `... = 'yyyy/MM/dd HH:mm:ss'` 或 `"12:30"` 这类取值就会出现
    // 「命名参数 :mm 没有对应的值」这种莫名其妙的启动错误。字符串字面量在
    // 两种方言上都是单引号（`"` 是标识符引号），`''` 是转义的单引号。
    if (char === "'") {
      out += char
      index += 1
      while (index < statement.length) {
        const inner = statement[index]!
        out += inner
        index += 1
        if (inner !== "'") continue
        if (statement[index] === "'") { out += "'"; index += 1; continue }
        break
      }
      continue
    }
    // `::type`：整段跳过，直到遇到不是标识符字符为止。
    if (char === ':' && statement[index + 1] === ':') {
      out += '::'
      index += 2
      while (index < statement.length && /[A-Za-z0-9_]/.test(statement[index]!)) {
        out += statement[index]
        index += 1
      }
      continue
    }
    if (char !== ':') {
      out += char
      index += 1
      continue
    }
    // `:...name` 展开成按出现顺序的一组占位符。
    if (statement.startsWith(':...', index)) {
      const start = index + 4
      const name = readName(statement, start)
      if (name === '') {
        // 不是合法的命名参数（`:` 后面不是标识符）：原样保留，不猜。
        out += char
        index += 1
        continue
      }
      const list = expandListOf(values?.[name], name)
      out += list.map((value) => {
        params.push(value)
        return placeholderAt(style, params.length)
      }).join(', ')
      index = start + name.length
      continue
    }
    const start = index + 1
    const name = readName(statement, start)
    if (name === '') {
      out += char
      index += 1
      continue
    }
    const value = values?.[name]
    if (values !== undefined && !Object.hasOwn(values, name)) {
      // 名字在 SQL 里出现、但调用方没给值：TypeORM 会在执行前抛错，这里对齐。
      throw new Error(`ts-grm-ext: 命名参数 :${name} 没有对应的值`)
    }
    params.push(value)
    out += placeholderAt(style, params.length)
    index = start + name.length
  }
  return { text: out, params }
}

/** 生成本次替换的第 `ordinal`（从 1 开始）个占位符。 */
export function placeholderAt(style: Placeholder, ordinal: number): string {
  return style === 'numbered' ? `$${ordinal}` : '?'
}

function readName(statement: string, from: number): string {
  let index = from
  while (index < statement.length && /[A-Za-z0-9_]/.test(statement[index]!)) index += 1
  return statement.slice(from, index)
}

/**
 * `:...name` 的取值。
 *
 * 空数组**必须抛错**而不是渲染成 `IN ()`：后者在 PG 上是语法错、在 sql.js 上
 * 会成为「恒假」的静默结果，而「没有可选值」在业务上通常意味着调用方少了一次
 * 前置校验。让它在这里响亮失败，比安静地返回空列表好。
 */
function expandListOf(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`ts-grm-ext: 展开参数 :...${name} 必须是数组，收到 ${typeof value}`)
  }
  if (value.length === 0) {
    throw new Error(`ts-grm-ext: 展开参数 :...${name} 是空数组，IN () 在任何方言上都不是合法 SQL`)
  }
  return value
}
