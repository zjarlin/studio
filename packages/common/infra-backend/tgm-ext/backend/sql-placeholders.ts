import type { PlaceholderStyle } from './contract.ts'

/**
 * 把一条**方言中立**的 SQL 占位符改写成连接要的形状。
 *
 * `rawSql` 的调用方不应该读 `db.connection().placeholder`。业务 SQL 统一写
 * `?`（位置占位）或 `?1` / `$1`（编号占位），由 {@link bindSqlPlaceholders}
 * 在边界上归一：
 *
 * | 输入 | `numbered`（PG） | `positional`（SQLite） |
 * | --- | --- | --- |
 * | `?` | `$1`、`$2`… | `?` |
 * | `?1` / `$1` | `$1` | `?`，同时把参数按出现次数展开 |
 *
 * SQLite 驱动（better-sqlite3）只认位置参数 `?`，不认 `?N`；所以编号占位在
 * SQLite 上会被改写成多个 `?`，重复的编号会在参数数组里出现多次。调用方仍然
 * 只传一份参数。
 *
 * 只扫真正的 SQL 代码区：单引号字符串、双引号标识符、`--` / `/* *\/` 注释与
 * PostgreSQL 的 `$tag$…$tag$` 字符串里的 `?` 都不改写。`?|` / `?&`（JSONB
 * 运算符）与 `??`（转义写法的字面 `?`）也原样保留；另外，`?` 前面是标识符或
 * `)` 且后面是字符串时按 JSONB 存在运算符处理，不当作占位符。
 *
 * 这是**占位符**归一，不是 SQL 翻译器：`now()` / `to_char()` / `::jsonb` /
 * `json_each()` 这类方言函数仍需要由 `tgm-ext` 的端口或片段构造器生成。
 */
export function rewriteSqlPlaceholders(sql: string, style: PlaceholderStyle): string {
  return renderSqlPlaceholders(sql, tokensOf(sql), style).text
}

/**
 * 占位符归一 + 参数展开。
 *
 * `numbered` 保留调用方的参数数组（PG 按 `$n` 取第 n 个）；`positional`
 * 按 SQL 里的出现顺序重建参数数组，重复的编号会重复取值。
 */
export function bindSqlPlaceholders(
  sql: string,
  params: readonly unknown[],
  style: PlaceholderStyle,
): { readonly text: string; readonly params: readonly unknown[] } {
  const tokens = tokensOf(sql)
  const rendered = renderSqlPlaceholders(sql, tokens, style)
  if (style === 'numbered') {
    for (const token of tokens) {
      if (token.index > params.length) {
        throw new Error(
          `tgm-ext: rawSql 的占位符编号超出参数个数：SQL 用了 $${token.index}，`
          + `但只传了 ${params.length} 个参数。SQL=${sql.replace(/\s+/g, ' ').slice(0, 500)}`,
        )
      }
    }
    return { text: rendered.text, params }
  }
  if (tokens.length === 0) return { text: rendered.text, params }
  const maxIndex = tokens.reduce((max, token) => Math.max(max, token.index), 0)
  const mapped = tokens.map((token) => {
    if (token.index > params.length) {
      throw new Error(
        `tgm-ext: rawSql 的占位符编号超出参数个数：SQL 用了 $${token.index}，`
        + `但只传了 ${params.length} 个参数。SQL=${sql.replace(/\s+/g, ' ').slice(0, 500)}`,
      )
    }
    return params[token.index - 1]
  })
  // 多出来的参数不在 SQL 的占位符里：保留下来，让驱动照旧报「参数个数不符」，
  // 而不是在这里静默吞掉。调用点能据此发现「拼了 SQL 却忘了删参数」。
  return { text: rendered.text, params: [...mapped, ...params.slice(maxIndex)] }
}

function renderSqlPlaceholders(
  sql: string,
  tokens: readonly PlaceholderToken[],
  style: PlaceholderStyle,
): { readonly text: string } {
  if (tokens.length === 0) return { text: sql }
  let out = ''
  let last = 0
  for (const token of tokens) {
    out += sql.slice(last, token.start)
    out += style === 'numbered' ? `$${token.index}` : '?'
    last = token.end
  }
  return { text: out + sql.slice(last) }
}

type PlaceholderToken = {
  readonly start: number
  readonly end: number
  /** 参数数组里的下标，从 1 开始。裸 `?` 按出现顺序编号。 */
  readonly index: number
}

function tokensOf(sql: string): PlaceholderToken[] {
  const tokens: PlaceholderToken[] = []
  let hasBare = false
  let hasNumbered = false
  let bareIndex = 0

  let at = 0
  while (at < sql.length) {
    const char = sql[at]

    if (char === "'" || char === '"') {
      at = skipQuoted(sql, at, char)
      continue
    }
    if (char === '-' && sql[at + 1] === '-') {
      at = skipLineComment(sql, at)
      continue
    }
    if (char === '/' && sql[at + 1] === '*') {
      at = skipBlockComment(sql, at)
      continue
    }
    if (char === '$') {
      const dollarEnd = skipDollarQuoted(sql, at)
      if (dollarEnd !== undefined) {
        at = dollarEnd
        continue
      }
      const numbered = numberedAt(sql, at, '$')
      if (numbered !== undefined) {
        tokens.push(numbered)
        hasNumbered = true
        at = numbered.end
        continue
      }
      at += 1
      continue
    }
    if (char === '?') {
      if (sql[at + 1] === '?' || sql[at + 1] === '|' || sql[at + 1] === '&') {
        at += 2
        continue
      }
      if (isJsonExistsOperator(sql, at)) {
        at += 1
        continue
      }
      const numbered = numberedAt(sql, at, '?')
      if (numbered !== undefined) {
        tokens.push(numbered)
        hasNumbered = true
        at = numbered.end
        continue
      }
      bareIndex += 1
      tokens.push({ start: at, end: at + 1, index: bareIndex })
      hasBare = true
      at += 1
      continue
    }
    at += 1
  }

  if (hasBare && hasNumbered) {
    throw new Error(
      'tgm-ext: 同一条 rawSql 不能混用裸 ? 与编号占位符（?1 / $1）。'
      + '请统一成一种写法；编号占位可以重复使用同一个值。',
    )
  }
  return tokens
}

function numberedAt(sql: string, at: number, sigil: '?' | '$'): PlaceholderToken | undefined {
  if (sql[at] !== sigil) return undefined
  let end = at + 1
  if (!isDigit(sql[end])) return undefined
  while (isDigit(sql[end])) end += 1
  const index = Number(sql.slice(at + 1, end))
  if (!Number.isSafeInteger(index) || index < 1) {
    throw new Error(`tgm-ext: rawSql 的占位符编号必须是正整数，收到 ${sql.slice(at, end)}`)
  }
  return { start: at, end, index }
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

function skipQuoted(sql: string, at: number, quote: string): number {
  let i = at + 1
  while (i < sql.length) {
    if (sql[i] === quote) {
      if (sql[i + 1] === quote) {
        i += 2
        continue
      }
      return i + 1
    }
    i += 1
  }
  return i
}

function skipLineComment(sql: string, at: number): number {
  const end = sql.indexOf('\n', at + 2)
  return end === -1 ? sql.length : end + 1
}

function skipBlockComment(sql: string, at: number): number {
  const end = sql.indexOf('*/', at + 2)
  return end === -1 ? sql.length : end + 2
}

/** `$tag$…$tag$` 或 `$$…$$`；不是 dollar-quote 时返回 undefined。 */
function skipDollarQuoted(sql: string, at: number): number | undefined {
  const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(at))
  if (match === null) return undefined
  const tag = match[0]
  const end = sql.indexOf(tag, at + tag.length)
  return end === -1 ? sql.length : end + tag.length
}

/**
 * PostgreSQL 的 JSONB 存在运算符：`col ? 'key'`。
 *
 * 只看紧邻的非空白字符：`?` 前是标识符/`)`/`]`，后是引号时按运算符处理。
 * `WHERE id = ?`、`VALUES (?)` 这类占位符前面是运算符或 `(`，不会被误判。
 */
function isJsonExistsOperator(sql: string, at: number): boolean {
  let next = at + 1
  while (next < sql.length && /\s/.test(sql[next]!)) next += 1
  if (sql[next] !== "'" && sql[next] !== '"') return false
  let prev = at - 1
  while (prev >= 0 && /\s/.test(sql[prev]!)) prev -= 1
  return prev >= 0 && /[A-Za-z0-9_)\]]/.test(sql[prev]!)
}
