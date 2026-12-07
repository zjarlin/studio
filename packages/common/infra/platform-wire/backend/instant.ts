/**
 * JDK `Instant.parse()`（`DateTimeFormatter.ISO_INSTANT`）的窄口径实现。
 *
 * 这是**线协议**层面的判据，不是某个功能包的私事：告警的 `from/to`、
 * 静默窗口的 `startsAt/endsAt`、装配历史的 `from/to` 都要用同一条规则。
 * 放在 `platform-wire` 里，是为了让「同一个 JVM 类型在两边接受什么」只写一次。
 *
 * 按 JDK 21（Temurin 21.0.10）实测，与 `Date.parse` 的差异都来自
 * `SignStyle.EXCEEDS_PAD` 与 LeapSecond：
 *
 * - 年份不带符号时必须恰好 4 位；`+` 只在超过 4 位时允许；`-` 至少 4 位；
 * - 偏移只接受 `+HH:MM` 或 `+HH:MM:SS`，`+08` / `+0800` 都拒绝，上限 18:00；
 * - `T` / `Z` 大小写不敏感，但日期与时间之间不能有空格；
 * - `24:00:00` 进位到次日零点，允许 `.000` 小数，非零小数拒绝；
 * - `:60` 只在 `23:59:60` 这一种闰秒位置接受，其余 `:60` 一律拒绝；
 * - 小数点后可以没有数字（`.Z` 合法），最多 9 位数字。
 *
 * `Date.parse('2026-11-30')` 会成功（按 UTC 零点），而 `Instant.parse`
 * 对无时区的日期抛错，所以不能直接透传。
 */
export function instantMillisOrNull(text: string): number | null {

  const matched = /^([+-]?\d+)-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{0,9}))?(?:([Zz])|([+-]\d{2}:\d{2}(?::\d{2})?))$/.exec(text)
  if (matched === null) return null
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = '', zulu, offset] = matched
  if (yearText === undefined || monthText === undefined || dayText === undefined
    || hourText === undefined || minuteText === undefined || secondText === undefined) return null
  if (!validYearText(yearText)) return null
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const second = Number(secondText)
  if (!validDatePart(year, month, day)) return null
  if (minute > 59 || second > 60) return null
  // JDK 只在 23:59:60 接受闰秒；其余分钟的 :60 是 DateTimeParseException。
  if (second === 60 && (hour !== 23 || minute !== 59)) return null
  if (hour > 24 || (hour === 24 && (minute !== 0 || second !== 0 || /[1-9]/.test(fraction)))) return null
  const zoneText = zulu === undefined ? offset : 'Z'
  if (zoneText === undefined) return null
  const offsetSeconds = offsetSecondsOf(zoneText)
  if (offsetSeconds === null) return null
  const baseMillis = utcMillisOf(year, month, day, hour, minute, Math.min(second, 59))
  if (!Number.isFinite(baseMillis)) return null
  const millis = baseMillis + Number((fraction + '000').slice(0, 3)) - offsetSeconds * 1000
  return Number.isFinite(millis) ? millis : null
}

/**
 * 年份文本的位数与符号判据（`DateTimeFormatter` 的 `SignStyle.EXCEEDS_PAD`）。
 *
 * 实测：`9999` 合法、`10000` 非法；`+9999` 非法、`+10000` 合法；
 * `-999` 非法、`-0999` / `-1000` / `-99999` 合法。
 */
function validYearText(yearText: string): boolean {
  const sign = yearText[0]
  if (sign === '+') return yearText.length - 1 > 4
  if (sign === '-') return yearText.length - 1 >= 4
  return yearText.length === 4
}

/** `year + month + day` 的日历判据；`24:00` 由调用方单独处理。 */
function validDatePart(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = month === 2
    ? (leap ? 29 : 28)
    : (month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31)
  return day <= days
}

/**
 * `+HH:MM` / `+HH:MM:SS` → 偏移秒数。
 *
 * JDK 只接受 00:00 至 18:00（含），且小时与分钟都必须是两位。`18:00:01`
 * 也必须拒绝；`+18:00:00` 合法。
 */
function offsetSecondsOf(zone: string): number | null {
  if (zone === 'Z') return 0
  const matched = /^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(zone)
  if (matched === null) return null
  const [, sign, hoursText, minutesText, secondsText = '00'] = matched
  if (sign === undefined || hoursText === undefined || minutesText === undefined) return null
  const hours = Number(hoursText)
  const minutes = Number(minutesText)
  const seconds = Number(secondsText)
  if (minutes > 59 || seconds > 59) return null
  const total = hours * 3600 + minutes * 60 + seconds
  if (total > 18 * 3600) return null
  return sign === '-' ? -total : total
}

/** 年月日时分秒 → UTC 毫秒，`24:00:00` 进位到次日零点。 */
function utcMillisOf(year: number, month: number, day: number, hour: number, minute: number, second: number): number {
  const date = new Date(0)
  // `Date.UTC` 的 0..99 年会被当年份 1900..1999，先绕开这个特例。
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, 0)
  return date.getTime()
}
