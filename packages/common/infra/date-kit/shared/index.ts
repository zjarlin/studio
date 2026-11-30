/**
 * 与领域无关的时间能力。
 *
 * ## 它为什么存在
 *
 * 「本地墙钟 `yyyy-MM-dd HH:mm:ss`」在这仓里有 **14 份**手写副本（`nowText` / `currentTimestamp`
 * 两个名字，6 处 `system-user`、2 处 `system-auth`、`system-foundation` / `system-post` /
 * `system-api` 各一处），另有 4 份「`unknown` → 时刻文本」的归一（`dateTimeText`，返回值
 * `null` / `undefined` / 不写三个口径各不相同）。它们逐字相同却各带一份注释，改一处
 * 格式就会有一半的表写入另一种形状 —— 而症状是「某些列表的最近更新时间错 8 小时」，
 * 不是编译错。
 *
 * ## 三条硬语义（都是实测，不是风格）
 *
 * 1. **本地墙钟，不是 UTC。** `toISOString()` 在东八区整体偏 8 小时；两种方言的时间列
 *    都是无时区（PostgreSQL `timestamp without time zone`、sql.js `TEXT`），写 UTC 会让
 *    「今天建的租户」显示成昨天。
 * 2. **不传 `Date` 对象给写侧。** `pg` 把 `Date` 按本地时区解释后序列化，列再按本地
 *    时区解析 —— 一次穿越两种解释，夏令时地区会漂一小时。文本是两种方言上唯一稳定的形态。
 * 3. **截到秒。** Kotlin 写库的是 `LocalDateTime.now()`（带微秒），但平台 Jackson 格式化器
 *    不带小数，响应里永远只有秒；读侧的 {@link dateTimeText} 也只保留秒。
 *
 * ## 职责边界
 *
 * - 纯函数、零运行时依赖：Node / Bun / 浏览器三边都能直接 import。
 * - **不认时区配置**：本仓的时间列语义就是「服务器本地墙钟」，没有 `tz` 参数。
 *   真要 UTC 或带偏移，那是另一套协议（`Date.toISOString()` 已经给了），不在这里。
 * - **不认业务语义**：不判断「超过 60 秒」「今天第几条」，那是调用方的判据。
 *   本包只做「格式化 / 归一 / 换算 / 加减 / 比较」这五件机械操作。
 * - 前端的时间**显示**格式化在 `@zjarlin/ui-foundation` 的 `time/format-time.ts`
 *   （它认 `dayjs`、认「几天前」这类人话），两者不合并：这里产出的是**落库字面量**。
 */

/** 两位补零。内部工具，不导出：它不认识任何领域，也不该被调用方用来拼别的时间格式。 */
function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

/**
 * `Date` → 本地墙钟 `yyyy-MM-dd HH:mm:ss`。
 *
 * 用**本地 getter**（`getFullYear` / `getHours` …）而不是 `toISOString()`：后者按 UTC
 * 输出，东八区会整体偏 8 小时。这是落库字面量的**唯一**允许的来源。
 *
 * `Date` 无效（`NaN`）时回 `null` 而不是抛：读侧一条坏行不该让整个列表 500，
 * 调用方对 `null` 做「键缺失」处理即可。写侧不要传 `new Date()` —— 见文件头第 2 条。
 */
export function dateTimeTextOfDate(value: Date): string | null {
  if (Number.isNaN(value.getTime())) {
    return null
  }
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} `
    + `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

/**
 * 现在的本地墙钟 `yyyy-MM-dd HH:mm:ss`。
 *
 * 写 `create_time` / `update_time` 时用它，**不要**用 SQL 的 `CURRENT_TIMESTAMP`：
 * 两种方言都支持它，但 `pg` 读回时给的是带时区的 `Date`，而本仓所有时间列都是
 * 「不带时区的墙钟文本」。用同一个函数生成，写进去与读回来逐字相同。
 */
export function nowText(): string {
  // `new Date()` 恒有效，`dateTimeTextOfDate` 的 `null` 分支到不了；`?? ''` 只为类型收口。
  return dateTimeTextOfDate(new Date()) ?? ''
}

/** epoch 毫秒 → 本地墙钟 `yyyy-MM-dd HH:mm:ss`。 */
export function textOfEpochMillis(epochMillis: number): string {
  return dateTimeTextOfDate(new Date(epochMillis)) ?? ''
}

/**
 * 本地墙钟 `yyyy-MM-dd HH:mm:ss` → **本地时区**的 epoch 毫秒；认不出来回 `NaN`。
 *
 * 用 `new Date(y, m-1, d, …)` 而不是 `Date.parse()`：后者对 `yyyy-MM-dd HH:mm:ss`
 * 这种**非 ISO** 串在各引擎上的行为不一致（V8 当本地时间、别的引擎当 UTC 或直接 `NaN`）。
 * 构造器形式明确是本地时间，与 Kotlin 的 `LocalDateTime` 语义相同。
 *
 * 秒以下的小数被忽略（`2026-11-25 06:04:26.220965` 按 `:26` 算）：读侧的
 * {@link dateTimeText} 已经截到秒，而 PG 里原文可能带微秒。忽略它比四舍五入更接近
 * Kotlin ——「60 秒间隔」这类判据因此只会**更宽松**最多 1 秒。
 */
export function epochMillisOf(text: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(text)
  if (match === null) {
    return Number.NaN
  }
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  ).getTime()
}

/** 时间戳 + 秒（本地墙钟进、本地墙钟出）。 */
export function plusSeconds(text: string, seconds: number): string {
  return textOfEpochMillis(epochMillisOf(text) + seconds * 1000)
}

/** 时间戳 + 分钟（本地墙钟进、本地墙钟出）。 */
export function plusMinutes(text: string, minutes: number): string {
  return textOfEpochMillis(epochMillisOf(text) + minutes * 60 * 1000)
}

/** `a` 早于 `b`（Kotlin `LocalDateTime.isBefore`）。两边都是本地墙钟文本。 */
export function isBefore(a: string, b: string): boolean {
  return epochMillisOf(a) < epochMillisOf(b)
}

/** `a` 晚于 `b`（Kotlin `LocalDateTime.isAfter`）。 */
export function isAfter(a: string, b: string): boolean {
  return epochMillisOf(a) > epochMillisOf(b)
}

/**
 * 本地墙钟 → 其**日历日** `yyyy-MM-dd`（判「同一天」用）。
 *
 * 只 slice 前 10 位、不重新构造 `Date`：入参已是定宽墙钟文本，切片既不会跨时区，
 * 也不会把非法值静默修好。判「是不是同一天」时 `===` 比较即可。
 *
 * **不叫 `localDateOf`**：`system-api` 的 `legacy-conditions.ts` 已有同名函数，语义是
 * 「把请求参数强制成 Kotlin `LocalDate`」（认数组、认 ISO、认空串，还能报 400）。
 * 两个同名不同义的东西放在一个仓里，读代码的人一定会错认。
 */
export function calendarDateOf(text: string): string {
  return text.slice(0, 10)
}

/**
 * 读侧的方言归一：`unknown` → `yyyy-MM-dd HH:mm:ss`。
 *
 * 两种方言的形状不同，都要接住：
 *
 * | 来源 | 形状 | 处置 |
 * | --- | --- | --- |
 * | sql.js `TIMESTAMP` | TEXT，可能带毫秒 | 截到秒 |
 * | PostgreSQL `timestamp` | `Date`（按**本地**时区解释字面量） | 本地 getter 取墙钟 |
 * | 已经是墙钟文本 | 文本 | 截到秒（幂等） |
 * | `null` / `undefined` / 无效 `Date` | — | `null` |
 *
 * **为什么不抛**：读侧一条脏数据不该让整个列表 500。要不要把它变成 400 由调用点决定 ——
 * 那属于业务判据（`entity-model` 的 `requiredDateTime` 就是这样一层薄包装）。
 *
 * 形状不认识（不是 `Date`、也不是 `yyyy-MM-dd HH:mm:ss` 开头的串）时**原样返回**
 * `String(value)`：静默改写成 `null` 会让「库里有值但格式奇怪」变成「这一列为空」，
 * 那种丢失在生产里查不出来。
 */
export function dateTimeText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value instanceof Date) {
    return dateTimeTextOfDate(value)
  }
  const text = String(value)
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}

/**
 * 读侧的方言归一：`unknown` → `yyyy-MM-dd`（`date` 列）。
 *
 * PostgreSQL 的 `date` 也被 `pg` 解析成 `Date`，且是**本地** 00:00 —— 用
 * `toISOString().slice(0, 10)` 在东八区会退一天（`2026-01-02 00:00 +08:00` =
 * `2026-01-01T16:00Z`），`entry_date` 就会整体错一天。所以用本地 getter。
 *
 * **不做儒略历换算**：那是旧协议读侧的兼容层（`legacyDateText`），属于
 * `system-api` 的协议知识，不是通用时间能力。
 */
export function dateText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null
    }
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value))
  return match === null ? String(value) : (match[1] ?? String(value))
}

/**
 * 读侧的方言归一：`unknown` → `HH:mm:ss`（`time` 列）。
 *
 * PostgreSQL 把 `time without time zone` 解析成 **`1970-01-01` 那天**的 `Date`
 * （`pg` 对没有日期部分的类型给一个占位日期）。所以只取时/分/秒，取年日是错的 ——
 * 取出来会是 `1970-01-01`，前端表单会显示「1970 年」。
 *
 * sql.js 交回 `HH:mm:ss` 或带毫秒的文本，用同一个正则截到秒；
 * 形状不认识时原样返回（与 {@link dateTimeText} 同一条理由：不要静默抹成空）。
 */
export function timeText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null
    }
    return `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  const match = /(\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : (match[1] ?? text)
}
