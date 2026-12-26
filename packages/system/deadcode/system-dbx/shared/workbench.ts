/**
 * 页面要用的**纯**判定：单元格文本、重名列、行数上限、快捷键、安全引用标识符。
 *
 * ## 为什么在 `shared/` 而不在页面里
 *
 * 页面（`.vue`）不得声明模块级类型/模型，也不该内联这些规则 —— 但它们又不能
 * 放在 `backend/`（页面不得 import 后端源码，`frontend-architecture-check` 拦这条）。
 * `shared/` 是唯一同时被两侧 import 的地方，所以纯函数落这里：
 * 页面拿它渲染，`tests/` 拿它钉住边界（`bun test` 不需要浏览器）。
 *
 * ## 为什么这里有一条「安全引用标识符」而 `tgm-ext` 那条不能用
 *
 * `tgm-ext` 的 `quoteIdentifier()` 实测**只给关键字加引号**，既不转义内嵌的 `"`
 * 也不引非 ASCII（`quoteIdentifier('a"b')` 原样返回 `a"b`）—— 它是拼 SQL 时
 * 给「已经可信的列名」用的，拿它拼用户输入就是注入。下面这条是**无条件**加引号
 * 且把 `"` 翻倍，两种方言（PostgreSQL / SQLite）都接受这个写法。
 */

/** 单元格显示文本。`null` 由调用方单独渲染成灰斜体的 NULL（这里给空串）。 */
export function cellTextOf(value: string | number | boolean | null): string {
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

/**
 * 结果里出现多次的列名。
 *
 * 之所以要单独报出来：驱动按列名取值，重名时**后一个覆盖前一个**（`pg` 实测
 * `select 1 as a, 2 as a` 给出 `fields: ['a','a']` 而 `rows: [{a:2}]`）。
 * 于是页面上两列显示同一个值 —— 看起来像数据错了，其实是驱动的信息损失。
 * 不提示的话，用户会去改 SQL 或怀疑工作台。
 */
export function duplicateColumnsOf(columns: readonly string[]): readonly string[] {
  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const name of columns) {
    if (seen.has(name)) duplicated.add(name)
    else seen.add(name)
  }
  return [...duplicated]
}

/**
 * 引用一个标识符（表名 / 列名），两种方言通用。
 *
 * 无条件加双引号 + 把内部的 `"` 翻倍：`a"b` → `"a""b"`。PostgreSQL 与 SQLite 都认，
 * 且这是唯一能安全插进 SQL 文本的做法（参数绑定只能绑**值**，不能绑标识符）。
 * 这条只在「用户点了一下表名、我们把名字放进编辑器」时用；真正执行前用户看得见全文。
 */
export function quoteIdentifierSafely(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

/**
 * 行数上限输入框 → 数字或 `undefined`。
 *
 * 三种输入各有归宿：
 *
 * - 空串 ⇒ `undefined`（用服务端默认值，而不是「0 行」）；
 * - 非数字 / 非有限 / ≤ 0 ⇒ `undefined` + `valid: false`（页面据此提示，而不是静默改成默认值：
 *   用户以为限了 100 行、实际取了 5000 行，是能压垮浏览器的那种差别）；
 * - 超过上界 ⇒ 夹到上界 + `clamped: true`（服务端本来也会夹，但先告诉用户更省一次往返）。
 */
export function limitInputOf(
  input: string,
  bounds: { readonly defaultLimit: number; readonly maxLimit: number },
): { readonly limit: number | undefined; readonly valid: boolean; readonly clamped: boolean } {
  const text = input.trim()
  if (text.length === 0) return { limit: undefined, valid: true, clamped: false }
  const value = Number(text)
  if (!Number.isFinite(value) || value <= 0) return { limit: undefined, valid: false, clamped: false }
  const truncated = Math.max(1, Math.trunc(value))
  const limit = Math.min(bounds.maxLimit, truncated)
  return { limit, valid: true, clamped: limit !== truncated }
}

/**
 * 这次按键该不该执行语句。
 *
 * `Ctrl+Enter` 与 `Cmd+Enter` 都要认：编辑器里没有「输入法」这一层能做区分，
 * 而 macOS 上没有 Ctrl 的习惯 —— 只认一个，另一半用户会以为快捷键坏了。
 * 不用 `Alt`：Alt+Enter 在部分浏览器里是「换行」。
 */
export function shouldSubmit(input: {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
}): boolean {
  return input.key === 'Enter' && (input.ctrlKey || input.metaKey)
}

/**
 * 历史记录的裁剪：保留最近的 `limit` 条，**相同的语句只留最近一次**。
 *
 * 去重按 SQL 原文（含空白）而不是「归一后相等」：用户改一个空格就是另一条语句，
 * 替他合并会让他找不到刚跑过的那条。去重只解决「反复点执行」把列表刷满同一条。
 */
export function pruneHistory<T extends { readonly sql: string }>(
  entries: readonly T[],
  limit: number,
): readonly T[] {
  const seen = new Set<string>()
  const kept: T[] = []
  for (const entry of entries) {
    if (seen.has(entry.sql)) continue
    seen.add(entry.sql)
    kept.push(entry)
    if (kept.length >= limit) break
  }
  return kept
}
