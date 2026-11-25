/**
 * 旧协议（`/admin-api/**`）读侧共用的**行形状**工具。
 *
 * 这一批函数的共同点是：它们只回答「数据库交回的这个值，在 JSON 里应该长什么样」，
 * 与是哪张表、哪个端点无关。放在一起是因为三条判据各自都有一次「看起来无害、
 * 实际改变契约」的历史：
 *
 * 1. **`null` 值整个键不出现**（Jimmer 的 `NON_NULL` 序列化）。写成 `{ field: null }`
 *    不会报错，只会让前端 `'field' in row` 的判断从「没有」变成「有但为空」；
 *    前端按 `row.email ?? row.mobile` 兜底的地方于是拿不到 mobile。
 * 2. **编号列一律十进制字符串**。`pg` 把 `int8` 交给驱动时保持字符串（对），
 *    sql.js 交成 JS `number`（超过 2^53 就丢精度）。所以 SQL 侧 `CAST(... AS TEXT)`、
 *    TS 侧 `String(...)` 两道都留着 —— 只留一道时在一种方言上是对的。
 * 3. **时间列截到秒、按本地墙钟取**。`timestamp without time zone` 被 `pg` 解析成
 *    `Date`（按本地时区解释字面量），sql.js 交回原样 TEXT；用本地 getter 才能与
 *    原值对上，用 UTC getter 会在东八区整体偏 8 小时，而那种偏差在只断言「有值」
 *    的用例里看不出来。
 *
 * 为什么不并进 `legacy-conditions.ts`：那个文件是**入参**的转换规则（字符串 →
 * SQL 参数），这里是**出参**的序列化规则（列值 → JSON）。两者唯一的共同点是
 * 「都照着 Kotlin 的样子抄」，混在一起之后读的人会以为改入参要顺带看出参。
 */

/**
 * `undefined` → 不产生键；有值 → `{ [key]: value }`。
 *
 * 直接写 `...(value === null ? {} : { field: value })` 会对同一个取值求值两次，
 * 十几个可选列展开下来既难读又容易漏一处判断。
 *
 * 返回类型必须是 `{ [P in K]?: V }` 这种**映射类型的可选属性**，不能写成
 * `Record<K, V> | Record<string, never>`：十几个展开点叠起来会让 TS 把每个展开点
 * 的联合成员做笛卡尔积，二十多个字段的视图直接撞上
 * TS2590「union type is too complex to represent」。映射类型只有一份形状。
 */
export function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

export function optionalText(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

export function optionalInt(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
}

/** PostgreSQL 给布尔，sql.js 给 0/1。 */
export function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  const text = String(value).trim().toLowerCase()
  return text === 't' || text === 'true' || text === '1'
}

/**
 * 时间列 → `yyyy-MM-dd HH:mm:ss`。
 *
 * 两种方言的形状不同：sql.js 的 `TIMESTAMP` 是 TEXT（原样本地时间字符串），
 * PostgreSQL 的 `timestamp without time zone` 被 `pg` 解析成 `Date`（按**本地**
 * 时区解释字面量）。用本地 getter 取回墙钟时间才能与原值对上 ——
 * 平台 Jackson 的格式化器与前端 `format-time` 都按这个 pattern。
 *
 * **截到秒**：Kotlin 侧 `LocalDateTime` 的默认格式不带小数，真库 `update_time`
 * 里的 `.004693` 在响应里是看不到的。
 */
export function dateTimeText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number): string => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  // sql.js 的 TEXT 可能带毫秒；Kotlin 侧是 `yyyy-MM-dd HH:mm:ss`，截到秒。
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}

/**
 * `date` 列 → `yyyy-MM-dd`，带 **Julian → Gregorian 的混合历换算**。
 *
 * 这不是「多此一举的格式化」。182 实测（JVM `:48095` / 库 `wt_user_probe`）：
 *
 * ```
 * 提交 "0001-01-01"   → 库里 0001-01-01   → 响应 0000-12-30
 * 提交 "1582-10-04"   → 库里 1582-10-04   → 响应 1582-10-14
 * 提交 "1582-10-15"   → 库里 1582-10-15   → 响应 1582-10-15
 * 提交 "1148-08-18"   → 库里 1148-08-18   → 响应 1148-08-25
 * ```
 *
 * 也就是说**读出来的日期不是写进去的那一个**，差值随年份增大而增大（1582 年差 10 天、
 * 1000 年差 5 天、公元 1 年差 2 天）。根因在 JDBC 层：PostgreSQL 的 `date` 在
 * 1582-10-15 之前用**儒略历**解释，而 JDBC 驱动把内部的天数按**公历**折算回
 * `java.sql.Date`（`java.time` 的 `LocalDate` 只有公历一套），于是同一串数字被读了
 * 两遍不同的历法。`java.sql.Date#toLocalDate()` 走的是 `java.util.Date` 的毫秒数，
 * 而那个毫秒数由 `LocalDate.ofEpochDay(Δ天)` 得到 —— 差 10 天就整体前移 10 天。
 *
 * 复刻方式：把「存进去的 ISO 年月日」按 **`< 1582-10-15` 用儒略历、否则用公历** 算成
 * 儒略日数（JDN），再把同一个 JDN 按**公历**解回年月日。182 逐格对上了 25 个样本
 * （含 `0001-01-01` / `1000-01-01` / `1582-10-04/05/09/14/15/16` / `1600` / `1700` /
 * `1752-09-14` / `1148-08-18` / `2020-03-04`），误差 0 天。
 *
 * ## 输入可以是 `Date` 或文本，两条路走同一个换算
 *
 * - PostgreSQL 侧 `pg` 把 `date` 交成 `Date`（按**本地**时区解释字面量），用本地
 *   getter 取年月日才与库里那一串对上；
 * - sql.js 侧 `date` 是 TEXT，直接取 `yyyy-MM-dd` 前 10 位。
 *
 * 两条路拿到的都是「**库里存着的那串 ISO 年月日**」，然后一起过混合历换算 ——
 * 关键是**不要在 SQL 侧做**：`to_char(entry_date, 'YYYY-MM-DD BC')` 两边方言写法不同，
 * 而这条判据与方言无关。
 */
export function legacyDateText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  let text: string
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
    text = `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  } else {
    const raw = String(value)
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw)
    text = match?.[1] ?? raw
  }
  return gregorianOfStoredDate(text)
}

/** `1582-10-15` 的儒略日数（儒略历最后一天是 `1582-10-04`，次日直接跳到 10-15）。 */
const GREGORIAN_REFORM_JDN = 2_299_161

/** 儒略日数（格里高利历算法，`y/m/d` 必须已在同一历法里）。 */
function julianDayNumberGregorian(year: number, month: number, day: number): number {
  const shift = Math.floor((14 - month) / 12)
  const y = year + 4800 - shift
  const m = month + 12 * shift - 3
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4)
    - Math.floor(y / 100) + Math.floor(y / 400) - 32045
}

/** 儒略日数（儒略历算法）。 */
function julianDayNumberJulian(year: number, month: number, day: number): number {
  const shift = Math.floor((14 - month) / 12)
  const y = year + 4800 - shift
  const m = month + 12 * shift - 3
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083
}

/** 儒略日数 → 公历年月日。 */
function gregorianOfJulianDay(jdn: number): [number, number, number] {
  const a = jdn + 32044
  const b = Math.floor((4 * a + 3) / 146_097)
  const c = a - Math.floor((146_097 * b) / 4)
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const f = Math.floor((5 * e + 2) / 153)
  const day = e - Math.floor((153 * f + 2) / 5) + 1
  const month = f + 3 - 12 * Math.floor(f / 10)
  const year = 100 * b + d - 4800 + Math.floor(f / 10)
  return [year, month, day]
}

/**
 * 「库里那串年月日」→ 响应里的年月日（混合历换算）。
 *
 * 无法解析的文本**原样返回**：这条函数不该把「驱动给了个意料之外的形状」
 * 变成一个错误。`0001-01-01` 这类正常输入必定解析成功。
 */
function gregorianOfStoredDate(text: string): string {
  const match = /^([+-]?)(\d{4,6})-(\d{2})-(\d{2})$/.exec(text)
  if (match === null) {
    return text
  }
  const negative = match[1] === '-'
  const year = (negative ? -1 : 1) * Number(match[2])
  const month = Number(match[3])
  const day = Number(match[4])
  // `1582-10-15` 之前用儒略历（10-05..10-14 这十天在历史上不存在，但 PostgreSQL
  // 接受它们并把它们当儒略历日期，所以这里也照算）。
  const beforeReform = year < 1582 || (year === 1582 && (month < 10 || (month === 10 && day < 15)))
  const jdn = beforeReform
    ? julianDayNumberJulian(year, month, day)
    : julianDayNumberGregorian(year, month, day)
  const [outYear, outMonth, outDay] = gregorianOfJulianDay(jdn)
  const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
  // 年份的书写照抄 `LocalDate.toString()`：正年份补到 4 位、`0` 写成 `0000`、
  // 负年份加 `-` 并把绝对值补到 4 位、超过 4 位的正年份加 `+`
  // （`LocalDate.MIN` 的 `-999999999-01-01` 就是这个规则）。182 实测的三个样本
  // 逐字对上：存 `0001-01-01` → `0000-12-30`；存 `0001-01-01 BC` → `-0001-12-30`；
  // 存 `0401-01-01 BC` → `-0401-12-27`。
  const yearText = outYear < 0
    ? `-${pad(-outYear, 4)}`
    : outYear > 9999 ? `+${String(outYear).padStart(4, '0')}` : pad(outYear, 4)
  return `${yearText}-${pad(outMonth)}-${pad(outDay)}`
}
