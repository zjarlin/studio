/**
 * `java.time.Instant.toString()` 的**逐字节**等价物。
 *
 * 装配运行时的六条响应（`latest` / `history` / `history-page` / `statistics` /
 * `events` / `operations`）里，时间字段在 Kotlin 侧是 `Instant`。它与
 * `Date.prototype.toISOString()` 有两处不同，两处都是**信息丢失**，不是排版偏好：
 *
 * | 库内值 | JVM（`Instant.toString()`） | `toISOString()` |
 * | --- | --- | --- |
 * | `2026-12-04 03:00:00`（整秒） | `2026-12-04T03:00:00Z` | `…:00.000Z`（多 `.000`） |
 * | `2026-12-04 03:00:00.123456` | `…:00.123456Z`（**6 位**） | `…:00.123Z`（**只有毫秒**） |
 * | `2026-12-04 03:00:00.100000` | `…:00.100Z`（3 位组） | `…:00.100Z`（碰巧相同） |
 *
 * `Date` 只有毫秒精度，所以在 JS 里**无论怎么格式化**都补不出第 4~6 位。真值只能
 * 从库里的**文本**取 —— 这就是读侧把时间列 `cast(… as text)` 的理由（PG 上
 * `timestamptz::text` 保留微秒；sql.js 的列是整数毫秒或文本）。
 *
 * ## 输出规则（照 `DateTimeFormatter.ISO_INSTANT`）
 *
 * 秒以下按**3 或 6 位**分组，而不是「剥尾零」：
 *
 * | 库内值 | 输出小数 |
 * | --- | --- |
 * | `.000000`（整秒） | 无 |
 * | `.100000` | `.100`（3 位组，**不是** `.1`） |
 * | `.123000` | `.123` |
 * | `.123400` | `.123400`（6 位，**不是** `.1234`） |
 * | `.000001` | `.000001` |
 *
 * 实测出处：`wt_tele_probe`，JVM `:48271` 对同一份 `iot_aggregate_latest` 的
 * `sampledAt` 输出。前三条与后两条分别验证了 3 位组与 6 位组。
 */

interface InstantParts {
  /** 秒级时刻（毫秒精度已含在内）。 */
  readonly epochMillis: number
  /** 秒以下原文的**位数**（0 / 1..9）。决定「能不能给 6 位」。 */
  readonly fractionDigits: number
  /** 秒以下的值（纳秒内，已按原文右补 0 到 9 位）。 */
  readonly nanosecond: number
}

// 偏移的三种写法都是真的：PG `timestamptz::text` 给 `+08` / `+05:30`，
// ISO 给 `+0800` / `+08:00`，以及 `Z`。
const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:(Z)|([+-]\d{2}(?::?\d{2})?))?$/

/**
 * 库里的时间值 → `Instant.toString()` 形状。
 *
 * 接受两种方言驱动的四种形态：
 * - `Date`（`pg` 对 `timestamptz` 的解析结果）—— **精度已丢到毫秒**；
 * - 数字（sql.js 的整数毫秒）；
 * - PG 的 `::text`（`2026-12-04 11:44:51.040297+08`，带偏移，**微秒完好**）；
 * - ISO 字符串。
 *
 * 解析不出时回原文（空串回 `null`）：让前端自己判断，而不是编一个时刻。
 */
export function instantText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : formatInstant(value.getTime(), 3, 0)
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? formatInstant(value, 3, 0) : null
  }
  const text = String(value).trim()
  if (text.length === 0) return null
  // sql.js 把时间列写成整数毫秒。
  if (/^-?\d+$/.test(text)) {
    const millis = Number(text)
    return Number.isFinite(millis) ? formatInstant(millis, 3, 0) : text
  }
  const parts = parseInstant(text)
  if (parts === null) return text
  return formatInstant(parts.epochMillis, parts.fractionDigits, parts.nanosecond)
}

/**
 * 解析 ISO / PG 文本时间，**保留原文的秒以下位数**。
 *
 * `Date.parse` 会把 `.040297` 截成 `.040`，所以秒以下那一段自己切：它的长度决定
 * 「能不能给 6 位」。`Date.parse` 只用来算 epoch 毫秒。
 *
 * 没有时区偏移时按 **UTC** 解释：PG 的 `timestamptz::text` 恒带偏移、sql.js 存的是
 * 毫秒整数，两个真实来源都不会走到这一支；留它只为「库里是裸 `timestamp` 文本」
 * 的边角（那时按 UTC 读正是 `Instant` 的语义）。
 */
export function parseInstant(text: string): InstantParts | null {
  const matched = ISO_PATTERN.exec(text)
  if (matched === null) return null
  const [, year, month, day, hour, minute, second, fraction = '', zulu, offset] = matched
  const zone: string | undefined = zulu ?? offset
  const fractionDigits = fraction.length
  const nanosecond = Number((fraction + '000000000').slice(0, 9))
  // 归一成 `Date.parse` 认的形状；`+08` 补成 `+08:00`（PG 的短写法）。
  const zoneSuffix = zone === undefined || zone === 'Z'
    ? 'Z'
    : zone.length === 3
      ? `${zone}:00`
      : zone.includes(':')
        ? zone
        : `${zone.slice(0, 3)}:${zone.slice(3)}`
  const withFraction = `${year}-${month}-${day}T${hour}:${minute}:${second}`
    + `.${(fraction + '000').slice(0, 3)}${zoneSuffix}`
  const epochMillis = Date.parse(withFraction)
  if (Number.isNaN(epochMillis)) return null
  return { epochMillis, fractionDigits, nanosecond }
}

/**
 * 毫秒时刻 + 秒以下精度 → `Instant.toString()` 形状。
 *
 * `fractionDigits` 是原文给出的位数：≤3 时只可能用 3 位组；≥4 时 `nanosecond`
 * 才有第 4~6 位的真值。`epochMillis` 自己只带毫秒，两者在这里合流。
 */
export function formatInstant(epochMillis: number, fractionDigits: number, nanosecond: number): string {
  const date = new Date(epochMillis)
  if (Number.isNaN(date.getTime())) return ''
  const base = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`
    + `T${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}:${pad(date.getUTCSeconds(), 2)}`
  // 毫秒以上（第 1~3 位）以 `Date` 为准：`epochMillis` 就是它的真值。
  const millisPart = pad(date.getUTCMilliseconds(), 3)
  // 第 4~6 位只在原文给了 4 位以上时才有真值；否则按 0（毫秒精度）。
  const microsPart = fractionDigits >= 4 ? pad(Math.floor(nanosecond / 1000) % 1000, 3) : '000'
  if (fractionDigits === 0 || (millisPart === '000' && microsPart === '000')) {
    return `${base}Z`
  }
  const micros = millisPart + microsPart
  if (micros.slice(3) === '000') return `${base}.${micros.slice(0, 3)}Z`
  return `${base}.${micros}Z`
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}
