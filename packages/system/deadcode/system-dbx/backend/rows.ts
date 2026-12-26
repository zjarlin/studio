/**
 * 一行查询结果 → 可 JSON 化的值。
 *
 * ## 为什么需要这一层（两种方言给出**类型不同**的值）
 *
 * 实测（PG 15 + sql.js 1.17，同一列在两种方言上）：
 *
 * | 列 | PostgreSQL（`pg` 解析后） | sql.js | 直接 `JSON.stringify` 的结果 |
 * | --- | --- | --- | --- |
 * | `timestamptz` | `Date` | `TEXT` | `"2026-01-02T03:04:05.678Z"` / `"2026-01-02 03:04:05"` |
 * | `date` | `Date`（本地 00:00） | `TEXT` | 同上，且东八区会**退一天** |
 * | `time` | 字符串 | `TEXT` | — |
 * | `bigint` / `numeric` | **字符串**（`pg` 默认不转 number，怕丢精度） | number | — |
 * | `bytea` | `Buffer` | `Uint8Array` | `{"type":"Buffer","data":[…]}` ← 不是给人看的 |
 * | `interval` | `PostgresInterval` 对象 | 不存在（SQLite 无此类型） | `{"days":1,"hours":2}` |
 * | `jsonb` | 已解析的对象 | `TEXT` | 只差「是不是已经是对象」 |
 *
 * 不归一的后果不是「显示得丑」，而是**同一条 SQL 在两种方言上给出两种类型**，
 * 前端按类型分支时在两个部署上各错一半（`typeof v === 'string'` 一边真一边假）。
 *
 * ## 时间用 `@zjarlin/date-kit`，不用 `toISOString()`
 *
 * `pg` 对**无时区**列给的是「本地墙钟被当成 UTC 解释」的 `Date`，`toISOString()` 会
 * 把它再偏一个时区（东八区差 8 小时）—— 这正是 `dateTimeText()` 文件头钉住的那条，
 * 所以同一个判据不写第二遍。
 *
 * ## 行是**数组**，不是对象
 *
 * `select 1 as a, 2 as a` 是合法 SQL。用对象当行形状时重名列只能留一个（`{a: 2}`），
 * 于是列名有两位、值只有一位，按列序拍平时会把第二列的值填到第一列上（得到 `[2, 2]`）。
 * 数组 + 列名表按**列序**一一对应，至少不会有位移。
 *
 * ## 重名列的值**在 PostgreSQL 上已经丢了**，这里不假装能找回来
 *
 * 实测（PG 15）：`select 1 as a, 2 as a` 的 `fields` 是 `['a','a']`，而 `rows` 是
 * `[{a: 2}]` —— `pg` 解析行时用列名当键，后到的覆盖先到的。`system-dbx` 拿到的是
 * 那个对象，所以第二列的值**真的**取不到。
 *
 * 于是 `normalizeRow` 只保证「列名几位、值几位」，重名列的值会重复同一个（两者都是
 * 最后那个值）。要真拿回两个值只有两条路，都**不做**：
 *
 * 1. 让 `tgm-ext` 的 PostgreSQL 驱动改用 `rowMode: 'array'` —— 那会改掉 `DbQueryResult`
 *    的行形状，几十个调用方按对象取字段，代价与收益完全不成比例；
 * 2. 在工作台里把用户的 `select` 改写一遍给每列起唯一别名 —— 那要求理解 SQL 的投影列表
 *    （`*`、`t.*`、表达式、窗口函数），而本包的分层是「不解析语法树」（见 `statement.ts`）。
 *
 * 前端**不应**把重名列当成两个不同的值：这一条在页面上有一句提示（见 `index.vue`），
 * 因为「两列显示同一个数」看起来像数据错误，而它其实是驱动的信息损失。
 */

import { dateTimeText } from '@zjarlin/date-kit/shared'

/** 一行的值，按列序。 */
export type DbxRow = readonly (string | number | boolean | null)[]

/**
 * 二进制值的最大展示字节数。
 *
 * 32 是因为 `\x` 之后每字节两个十六进制字符：64 个字符在表格里还能读完，
 * 再长就只是在浪费渲染 —— 需要完整内容的人应该去查 `encode(col, 'base64')`。
 */
const MAX_BINARY_BYTES = 32

/**
 * 一行（驱动的对象行）→ 按列序的值数组。
 *
 * `columns` 决定取值顺序，`row[column]` 决定取哪个值。重名列会各取到同一个值
 * （对象行里只有一个）—— 那是**驱动**的信息损失，见文件头最后一节：这里只是
 * 保证「列名几位、值几位」，不会把第二列的值挪到第一列上。
 */
export function normalizeRow(row: Record<string, unknown>, columns: readonly string[]): DbxRow {
  const values: (string | number | boolean | null)[] = []
  for (const column of columns) values.push(normalizedValueOf(row[column]))
  return values
}

/**
 * 单个值归一。
 *
 * 判据顺序有意：`Date` 是对象，必须在「对象」之前判；`Uint8Array` 与 Node 的
 * `Buffer` 都不是 `Array.isArray`（两者走同一个 `instanceof Uint8Array` 分支，
 * 因为 `Buffer` 继承自它）。
 */
export function normalizedValueOf(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return dateTimeOfDate(value)
  if (value instanceof Uint8Array) return binaryText(value)
  if (Array.isArray(value)) return JSON.stringify(value.map((item) => normalizedValueOf(item)))
  if (typeof value === 'object') return objectText(value)
  return String(value)
}

/**
 * 二进制 → `\x…`（PostgreSQL 自己的 bytea 输出格式）。
 *
 * 超出部分标成 `…(+N bytes)` 而不是省略号：「这个值有多长」是数据的一部分，
 * 省掉它之后看数据的人分不清 40 字节与 40 MB。
 */
function binaryText(bytes: Uint8Array): string {
  const shown = bytes.subarray(0, MAX_BINARY_BYTES)
  const hex = Array.from(shown, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const hidden = bytes.length - shown.length
  return hidden > 0 ? `\\x${hex}…(+${hidden} bytes)` : `\\x${hex}`
}

/**
 * 对象 → 文本。三种已知形状先挑出来，其余走 JSON：
 *
 * 1. `interval`（`PostgresInterval`）：JSON 化之后是 `{"days":1}`，而用户要看的是
 *    `1 day 02:00:00` —— 与 PostgreSQL 自己的 `interval` 输出对齐。
 * 2. 已是 JSON 值的列（`jsonb`）：`pg` 已经解析过，再 `stringify` 一次就是还原原文，
 *    那正是表格里该显示的。
 * 3. 其余（自定义类型 / 复合类型）：`JSON.stringify`，失败就 `String()`。
 */
function objectText(value: object): string {
  if (isInterval(value)) return intervalText(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

interface IntervalLike {
  readonly years?: number
  readonly months?: number
  readonly days?: number
  readonly hours?: number
  readonly minutes?: number
  readonly seconds?: number
  readonly milliseconds?: number
}

const INTERVAL_KEYS = new Set(['years', 'months', 'days', 'hours', 'minutes', 'seconds', 'milliseconds'])

/**
 * `interval` 的判据：`toPostgres()`（`PostgresInterval` 唯一稳定的成员）或形状吻合。
 *
 * 两条都要判是因为 `sql.js` 一侧根本没有这个类型（SQLite 无 `interval`），
 * 而 `pg` 的实例在不同版本上带不同的附加成员。
 */
function isInterval(value: object): value is IntervalLike {
  if (typeof (value as { toPostgres?: unknown }).toPostgres === 'function') return true
  const keys = Object.keys(value)
  return keys.length > 0 && keys.every((key) => INTERVAL_KEYS.has(key))
}

/**
 * `interval` → PostgreSQL 的文本输出（`SET intervalstyle = 'postgres'`，即默认）。
 *
 * 自己拼而不是调 `toPostgres()`：那个方法在某些版本上带尾随空格，而这里是给人看的
 * 一格单元格 —— 尾随空格在 HTML 里不可见，在复制粘贴时才咬人。
 */
function intervalText(value: IntervalLike): string {
  const parts: string[] = []
  if (value.years) parts.push(`${value.years} year${value.years === 1 ? '' : 's'}`)
  if (value.months) parts.push(`${value.months} month${value.months === 1 ? '' : 's'}`)
  if (value.days) parts.push(`${value.days} day${value.days === 1 ? '' : 's'}`)
  const seconds = (value.seconds ?? 0) + (value.milliseconds ?? 0) / 1000
  if (value.hours || value.minutes || seconds) {
    const pad = (part: number): string => String(part).padStart(2, '0')
    const whole = Math.trunc(seconds)
    // 小数秒保留三位（毫秒精度）：`0.5` → `.5`，`1.062` → `.062`。
    const fraction = seconds - whole
    const tail = fraction === 0 ? pad(whole) : `${pad(whole)}.${String(fraction).slice(2, 5).padEnd(3, '0')}`
    parts.push(`${pad(value.hours ?? 0)}:${pad(value.minutes ?? 0)}:${tail}`)
  }
  return parts.length === 0 ? '00:00:00' : parts.join(' ')
}

/**
 * `Date` → 时间戳文本。
 *
 * 用 `dateTimeText()` 而不是 `toISOString()`：`pg` 对**无时区**列
 * （`timestamp without time zone`）给的是「本地墙钟被当成 UTC 解释」的 `Date`，
 * 而 `toISOString()` 会把它再偏一个时区 —— 东八区上差 8 小时。
 * `date-kit` 的 `dateTimeText` 用本地 getter 还原成库里的原文，那正是表格里该显示的。
 *
 * **不用 `dateText`**：`Date` 里区分不出「这是 `date` 列还是 `timestamp` 列」，
 * 一律截到日会让 `timestamp` 列丢掉时分秒。`date` 列的原文在 PostgreSQL 上是
 * `2026-01-02 00:00:00`（`pg` 给的就是本地 00:00），显示成那样不算错 —— 而截错
 * `timestamp` 是实打实的信息丢失。
 */
function dateTimeOfDate(value: Date): string | null {
  return dateTimeText(value)
}
