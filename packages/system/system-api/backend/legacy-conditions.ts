/**
 * 旧协议（`/admin-api/**`）里两个**跨模块共用**的判定：Jackson 标量强转与
 * `queryFields` 条件 SQL。
 *
 * 为什么单独一个文件：`/system/dept`、`/system/menu`… 每个功能包的读侧都要
 * 「把查询串/请求体里的字符串按 Kotlin 的类型转换规则变成 SQL 参数」。这套规则
 * 不是随手写的 `Number(x)` —— 它是 Jackson 反序列化 + Ktor `convertTo` 的可观测
 * 行为，逐条来自 182 实测（见各函数注释）。复制一份到 role、再复制一份到 post，
 * 就是三份会朝三个方向分叉的判据：同一个 `?status=abc` 会在三个端点给出三种结局，
 * 而用户看到的是「同一个参数，有时 400 有时 500 有时静默过滤掉」。
 *
 * 所以判据只留一份，各模块只提供**自己的列映射**（哪些属性参与过滤、叫什么列名）。
 *
 * ## 两条不同来源的规则，不要混
 *
 * | 入口 | 规则 | 实现 |
 * | --- | --- | --- |
 * | `?query=...`（`queryFields`） | Ktor `convertTo`：整数只认严格十进制；`number/double` 走 `toDouble()`；空段丢弃，重复键取第一个 | `parameterConditions` / `parameterFilters` |
 * | `POST list-by-condition` 请求体 | Jackson：宽松强转、`"null"` 字面量等于没提交、浮点截断 | `entityConditions` |
 *
 * 混淆两者的后果是真实的：`?sort=1.0` 在 JVM 上是 **400**（`convertTo` 不认小数），
 * 而 `{"sort":1.0}` 在请求体里是 **按 1 过滤**（Jackson 截断）。同一篇文章里两个
 * 结论相反，只有实现里分开放才守得住。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
import { javaDoubleOrNullOf } from '@zjarlin/scalar-kit/shared'

export const INTEGER_TEXT = /^[+-]?\d+$/

/**
 * 大小写不敏感的 `%value%` 匹配。
 *
 * PostgreSQL 用 `ILIKE`，sql.js 用 `LOWER(x) LIKE LOWER(?)`（sql.js 没有 ILIKE）。
 * **两种方言都写显式 `ESCAPE '\'`**：PostgreSQL 的默认转义符本来就是反斜杠，
 * 写出来是让 sql.js 与它对齐。模式里的 `%` / `_` **不转义**（实测 `?name=%`
 * 回全部 12 行、`?name=部_` 回 9 行），那是既有行为，转义等于换语义。
 *
 * 单层 `ESCAPE '\'` 而不是双层：双层在 sql.js 直接报错。
 */
/**
 * `LIKE` / `ILIKE` 子句。
 *
 * `dialect` 是 `string`（这一层还要吃旧协议带来的值），所以判据只能是「精确等于
 * postgres 用 ILIKE，其余用 LIKE」—— 与 PG 之外的真实语义不完全一致（MySQL 的
 * `LIKE` 跟着列的 collation 走，Oracle 区分大小写），这是旧协议读侧的既有偏离，
 * 不在本轮方言收敛范围内。
 */
export function likeClause(column: string, dialect: string, parameter: string): string {
  return dialect === 'postgres'
    ? `${column} ILIKE :${parameter} ESCAPE '\\'`
    : `LOWER(${column}) LIKE LOWER(:${parameter}) ESCAPE '\\'`
}

/**
 * 一条条件片段 + 它的命名参数。
 *
 * **参数名而不是位置 `?`**：这三张字段表（部门 / 角色 / 菜单）的条件都是「按顺序
 * 追加若干片段」，用位置占位符时只要有一处「加了片段忘了加参数」就会把后面所有
 * 参数整体错位一格 —— PostgreSQL 不报错，它拿错的值去比另一列，条件悄悄变形。
 * 具名参数让 TypeORM 按名字取值，漏一个只会得到 `缺少参数` 的明确错误。
 *
 * `isEmpty` 必须随包给出：`where("")` 会生成 `WHERE  AND …`（两种方言都是语法错）。
 */
export interface ConditionClause {
  readonly clause: string
  readonly params: Readonly<Record<string, unknown>>
  readonly isEmpty: boolean
}

/** 把若干片段与参数拼成一条 AND 条件。 */
export function conditionClauseOf(
  clauses: readonly string[],
  params: Readonly<Record<string, unknown>>,
): ConditionClause {
  return { clause: clauses.join(' AND '), params, isEmpty: clauses.length === 0 }
}
/**
 * 抛「参数格式错误」并返回 `never`。
 *
 * 写成独立函数声明而不是 `const invalid = (): never => …`：`never` 返回值的控制流
 * 收窄只对**带显式类型标注的声明**生效，用箭头函数常量得再补一层标注才等价 ——
 * 少那一层时 `const text = textOf(raw)` 不会被收窄成 `string`，后面每个用法都要
 * `as string`，把一个编译期保证变成手写断言。
 */
export function invalidParameter(name: string): never {
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}
/** 整型标量的三种结局：有值 / 等于没提交（字面量 `"null"`）/ 格式错误。 */
export type IntegerCoercion =
  | { readonly kind: 'value'; readonly text: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid' }

/**
 * 整型强转（`int` / `long` 共用）。
 *
 * 规范成十进制字符串而不是 `number`：`Long` 主键会越过 2^53，走 `Number` 就丢精度。
 * 二进制位宽只影响范围判断。
 */
export function coerceIntegerText(
  raw: unknown,
  bits: 32 | 64,
  /**
   * 这个位置在**请求体原文**里的整数 token（`exactIntegerTextAt(父容器, 槽位)`）。
   *
   * 只有显式查过旁表的位置才拿得到原文 —— 读侧所有调用点都是
   * 「`Object.entries(...)` 里的 (容器, 键名)」或「数组 + 下标」，所以都传得进来。
   * 不传 = 退回 `number`（19 位会舍，与修复前同行为）。
   */
  exactText?: string | undefined,
): IntegerCoercion {
  const min = bits === 32 ? -(2n ** 31n) : -(2n ** 63n)
  const max = bits === 32 ? 2n ** 31n - 1n : 2n ** 63n - 1n
  const bounded = (parsed: bigint): IntegerCoercion =>
    parsed < min || parsed > max ? { kind: 'invalid' } : { kind: 'value', text: parsed.toString() }
  // 请求体解析层（`parseJsonPreservingIntegers`）把「经 `number` 中转会变」的**整数**
  // 字面量原文记在旁表里：直接进制，不要再退回 `number`（19 位会舍）。
  //
  // 旁表**只**记整数 token（判据在 `exactIntegerReviver` 里：`^-?\d+$`），
  // 所以这里可以放心 `BigInt`；没查到就是没记（普通数字 / 字符串 / 非法值），
  // 走下面原有的分支。
  if (exactText !== undefined) {
    return bounded(BigInt(exactText))
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { kind: 'invalid' }
    }
    // `ACCEPT_FLOAT_AS_INT`：`0.5` 截成 `0`、`100.9` 截成 `100`。
    const truncated = Math.trunc(raw)
    if (!Number.isSafeInteger(truncated)) {
      return { kind: 'invalid' }
    }
    return bounded(BigInt(truncated))
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    // 大小写敏感的 `"null"`：Jackson 把它当 `null`，于是整型属性等于没提交。
    if (text.length === 0 || text === 'null') {
      return { kind: 'absent' }
    }
    // 字符串里的 `"1.5"` **不截断**（`ACCEPT_FLOAT_AS_INT` 只管 JSON 数字）。
    if (!INTEGER_TEXT.test(text)) {
      return { kind: 'invalid' }
    }
    return bounded(BigInt(text))
  }
  return { kind: 'invalid' }
}

/** 布尔标量的三种结局；与整型同形。 */
export type BooleanCoercion =
  | { readonly kind: 'value'; readonly value: boolean }
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid' }

/**
 * 布尔强转。
 *
 * 字符串只认 `true/True/TRUE` 与 `false/False/FALSE`（Jackson 的
 * `BooleanDeserializer` 就是这三个字面量，`"tRue"` 是 400），并要求 trim。
 * 数字只认**整数值**：`1`/`2`/`-1` 为真、`0` 为假，`1.5` 是 400 —— 真库实测
 * `{"leafFlag":2}` 回 9 行（全部叶子）、`{"leafFlag":1.5}` 是 400。
 */
export function coerceBoolean(raw: unknown): BooleanCoercion {
  if (typeof raw === 'boolean') {
    return { kind: 'value', value: raw }
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { kind: 'invalid' }
    }
    return { kind: 'value', value: raw !== 0 }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text.length === 0 || text === 'null') {
      return { kind: 'absent' }
    }
    if (text === 'true' || text === 'True' || text === 'TRUE') {
      return { kind: 'value', value: true }
    }
    if (text === 'false' || text === 'False' || text === 'FALSE') {
      return { kind: 'value', value: false }
    }
    return { kind: 'invalid' }
  }
  return { kind: 'invalid' }
}
/**
 * 标量 → 文本（Jackson 的 `ALLOW_COERCION_OF_SCALARS`：数字/布尔也读成字符串）。
 *
 * 对象/数组一律 `null`：JVM 那边是
 * `Cannot deserialize value of type java.lang.String from Object value`，调用方转成
 * 中文 400。**不 trim**：`{"name":"部 "}` 在真库上回 0 行，trim 掉就回 9 行 ——
 * 那是把「用户搜不到」变成「用户搜到了别的」。
 */
export function textOf(value: unknown, exactText?: string | undefined): string | null {
  if (typeof value === 'string') return value
  // Jackson 的 `StringDeserializer` 收数字时给的是**原始 token 的十进制文本**
  // （`{"productKey":2120767884497321984}` 落库那一串 19 位）。只有显式查过旁表的
  // 调用点才拿得到它，`number` 分支只能是「本来就是安全整数」的那些。
  if (exactText !== undefined) return exactText
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  return null
}
/**
 * 标量 → `LocalDateTime` 的 SQL 文本。
 *
 * 平台上这个属性有**三个**反序列化入口，接受的输入集合不一样（都实测过）：
 *
 * | 输入 | `POST list-by-condition`（Jackson） | `?query=`（Ktor `convertTo`） | `TIME_RANGE`（`queryDateTimeRange`） |
 * | --- | --- | --- | --- |
 * | `2021-01-05 17:03:47` | 收 | 收 | 收 |
 * | `2021-01-05T17:03:47` / 小写 `t` | 收 | 收 | 收 |
 * | `2021-01-05T17:03`（ISO 省秒） | 收（秒按 0） | 收（秒按 0） | 收 |
 * | `2021-01-05 17:03`（空格 + 省秒） | **400** | **400** | **400** |
 * | `2021-01-05T17:03:47.004693` | 收，1~9 位小数 | 收，1~9 位 | 收 |
 * | `…T17:03:47.`（尾点） | 收（等于不带小数） | 收 | 收 |
 * | `…T17:03:47,5`（逗号小数） | **400** | 收（`30` 是逗号切分后的第一段，见下） | — |
 * | `2021-01-05 17:03:47.0`（空格 + 小数） | **400** | **400** | **400** |
 * | `2021-01-05T17` / `2021-01-05` / 带 `Z` / 带偏移 | 400 | 400 | 400 |
 * | 前后空白 | 收（两侧都 `trim`） | 收 | 收 |
 *
 * ## 为什么日期部分不是「严格校验」
 *
 * 三个入口里**查询串那两条**都用 `DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")`，
 * 它的 resolverStyle 是 `SMART`：日/月**越界会被钳到月末**、`24:00:00` 会进到下一天 0 点。
 * 182 实测（库里有 `2023-02-28 10:00` / `2023-03-01 10:00` 两行时）：
 *
 * | 输入 | 命中 |
 * | --- | --- |
 * | `2023-02-29 10:00:00`（非闰年） | `2023-02-28 10:00` 那一行 |
 * | `2023-02-31 10:00:00` | `2023-02-28 10:00` 那一行 |
 * | `2023-04-31 05:00:00` | `2023-04-30 05:00` 那一行 |
 * | `2023-02-28 24:00:00` | `2023-03-01 00:00` 那一行 |
 * | `2023-02-28 25:00:00` / `23:60:00` / `24:00:01` | **400** |
 * | `2023-00-01` / `2023-13-01` / `2023-12-32` / `0000-01-01` | **400** |
 *
 * 请求体那条（Jackson 的 `LocalDateTimeDeserializer`）**也是 SMART**，只是它走 ISO
 * 解析器，所以 `2023-02-29 10:00:00` 与 `2023-02-31 10:00:00` 同样命中
 * `2023-02-28 10:00`。但 `2023-02-29T10:00:00`（ISO 带 T）在**查询串**上是 400、
 * 在请求体上同样是 400 —— 因为 ISO 分支用 strict resolver，越界日期直接抛。
 * 这一条是两位实现者都容易写反的地方：**钳位只发生在「平台格式」那一支**。
 *
 * 归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]` 再进 SQL：PostgreSQL 按 `timestamp` 解析，
 * sql.js 是 TEXT 比字符串（所以**补零到定宽**，`9:05` 与 `09:05` 不能混）。
 *
 * @param platform 是否允许「平台格式」那一支（`yyyy-MM-dd HH:mm:ss` 带 SMART 钳位）。
 *   `TIME_RANGE` 与 `?query=` 都走它；Jackson 走同一套，所以目前恒为 `true`，
 *   参数留给未来出现 strict 入口时显式关掉。
 */
export function coerceDateTime(value: unknown, platform = true): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!platform) return null
  // 平台格式：**只认空格分隔**、秒必填。SMART resolver：月/日钳到月末、24 时进次日。
  //
  // `T` / `t` **不**走这一支（这一条踩过）：它属于下面的 ISO 分支，而 ISO 是 strict，
  // 越界日期直接 400。把 `[ T]` 写进这个正则会让 `2023-02-29T10:00:00` 被钳成
  // `2023-02-28 10:00:00` 并命中一行 —— 而 182 实测它是 **400**
  // （`tenant-probe27.py` / `tenant-probe49.py`，请求体与查询串都一样）。
  const flat = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text)
  if (flat !== null) {
    return platformDateTimeOf(flat)
  }
  // ISO：`T` / `t` 分隔、秒可省、小数 1~9 位；尾点等于不带小数；**不接受**空格。
  const iso = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{0,9}))?$/.exec(text)
  if (iso === null) {
    return null
  }
  // ISO 分支走 strict resolver：月/日/时/分/秒越界直接 400，不钳位。
  // `T24:00:00` 也是 400（`ISO_LOCAL_DATE_TIME` 不接受 24 时，与平台格式相反）。
  const year = Number(iso[1])
  const month = Number(iso[2])
  const day = Number(iso[3])
  const hour = Number(iso[4])
  const minute = Number(iso[5])
  const second = iso[6] === undefined ? 0 : Number(iso[6])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  if (hour > 23 || minute > 59 || second > 59) return null
  return formatDateTime({ year, month, day, hour, minute, second, fraction: microsecondsOf(iso[7]) })
}

/**
 * ISO 小数秒 → 最多 6 位、无尾零的文本（`''` 表示整秒）。
 *
 * **截断到微秒**，不是保留 9 位：平台的列是 PostgreSQL `timestamp`（微秒精度），
 * 真库实测 `…T17:14:16.000000001` 与 `…T17:14:16` **命中同一行**（`tenant-probe29.py`），
 * 因为 PostgreSQL 把第 7 位之后截掉、`.000000` 又等于整秒。
 *
 * sql.js 那边 `expire_time` 是 TEXT，按字符串比 —— 不做这一步就会得到
 * `2023-02-28 10:00:00.000000001` ≠ `2023-02-28 10:00:00`，同一条请求在两种方言上
 * 给出不同结果。截断 + 去尾零让两侧都归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]`。
 *
 * `\d{0,9}` 允许**尾点**（`…:16.`），那时 `iso[7]` 是空串，结果也是整秒 —— 与实测一致。
 */
function microsecondsOf(digits: string | undefined): string {
  const padded = (digits ?? '').padEnd(6, '0').slice(0, 6)
  return padded.replace(/0+$/, '')
}

/**
 * 平台格式那一支：SMART resolver 的钳位规则，逐条有 182 实测。
 *
 * 顺序照 `java.time.format.Parsed`：先把日钳到当月天数，再判断 `24:00:00` 是否
 * 进位到次日。四条边界与实测对齐：
 *
 * - 月 `0` / `13`、日 `0` 或 `> 31`（`2023-12-32`）→ 400；
 * - 日 `<= 31` 但大于当月天数（`2023-02-31`、`2023-11-31`）→ **钳到月末**；
 * - `24:00:00` → 次日 0 点，且**钳位在前**：`2023-02-31 24:00:00` 命中的是
 *   `2023-03-01 00:00`（先钳成 `02-28`、再进位），不是 `03-04`；
 * - `24:00:01` / `24:01:00` / `25:00:00` → 400（只有整 24 点合法）；
 * - 年份 `0000` 在平台格式上也是 400（`LocalDateTime` 的年份下界是 1）。
 */
function platformDateTimeOf(parts: readonly string[]): string | null {
  const year = Number(parts[1])
  const month = Number(parts[2])
  const day = Number(parts[3])
  const hour = Number(parts[4])
  const minute = Number(parts[5])
  const second = Number(parts[6])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null
  if (minute > 59 || second > 59) return null
  if (hour > 24) return null
  if (hour === 24 && (minute !== 0 || second !== 0)) return null
  // 钳位：`2023-02-31` → `2023-02-28`、`2023-11-31` → `2023-11-30`。
  const clampedDay = Math.min(day, daysInMonth(year, month))
  if (hour === 24) {
    const next = addDays({ year, month, day: clampedDay }, 1)
    return formatDateTime({ ...next, hour: 0, minute: 0, second: 0, fraction: '' })
  }
  return formatDateTime({ year, month, day: clampedDay, hour, minute, second, fraction: '' })
}



/**
 * `LocalDate` 一族：`yyyy-MM-dd` 文本的解析判据。
 *
 * 三条入口的判据**各不相同**，所以这些函数按「输入形状」分开，由 {@link localDateOf}
 * 按 Jackson 的 `LocalDateDeserializer` 分派 —— 与 `legacy-body.ts` 的
 * `legacyBodyLocalDate` 是**同一份实现**：那条是请求体通道（错 → `请求体缺失、格式
 * 错误或 Content-Type 不受支持`），这条是判据通道（错 → `请求参数 <name> 格式错误`）。
 *
 * 为什么下沉到这里：`legacy-body.ts` 已经 `import { coerceDateTime } from
 * './legacy-conditions.ts'`，反向 import 会成环。而两张通道的**判据**本来就必须
 * 是一份（否则同一个 `entryDate` 在 `create` 与 `list-by-condition` 上分叉）。
 */
export interface LocalDateCoercion {
  readonly kind: 'value' | 'absent' | 'invalid'
  /** `kind === 'value'` 时的 `yyyy-MM-dd` 文本。 */
  readonly text?: string
}

/** `LocalDate.MIN.toEpochDay()` / `LocalDate.MAX.toEpochDay()`（`java.time` 的常量）。 */
const LOCAL_DATE_MIN_EPOCH_DAY = -365_243_219_162
const LOCAL_DATE_MAX_EPOCH_DAY = 365_241_780_471

/**
 * 一条 `LocalDate` 提交值 → `yyyy-MM-dd`。
 *
 * 逐条来自 182 实测（JVM `:48095` / 库 `wt_user_probe`，2026-11-24）：
 *
 * | 提交 | 结果 | 依据 |
 * | --- | --- | --- |
 * | `"2020-03-04"` / `" 2020-03-04 "` | 值 | 两侧 `trim` |
 * | `"2020-03-04T10:00:00[.5][.123456789][Z]"` | 值（时间部分丢掉） | `ISO_LOCAL_DATE_TIME` 分支 |
 * | `"2020-03-04Z"`（第 10 位不是 `T`） | **invalid** | `LocalDate.parse` 不认 `Z` |
 * | `"2020-03-04 00:00:00"` / 带偏移 / 小写 `t` `z` / `T24:00:00` | **invalid** | ISO 分支 strict |
 * | `"1582-10-04"` 等历史日期 | 值（**不做**儒略→公历换算） | `{"entryDate":"1582-10-04"}` 命中 1 行 |
 * | `[2020,3,4]` | 值 | `_fromArray` |
 * | `[]` | **absent** | `_fromArray` 遇 `END_ARRAY` 直接 `return null`：`{"entryDate":[]}` 回 149 行（等于不过滤） |
 * | `[2020]` / `[2020,3]` / `[2020,3,4,5]` / `[null,3,4]` / `["2020",3,4]` | **invalid** | 长度必须恰好 3、元素必须整数 |
 * | `[2020,3,4.0]`（数组里浮点） | **invalid（JVM）/ 值（TS）** | 已知偏离，见 `legacy-body.ts` 的「数组里的浮点字面量」 |
 * | 数字 = **epochDay** | 值 | `0`→`1970-01-01`、`18325`→`2020-03-04` |
 * | `1.5` / `true` / `{}` | **invalid** | `Expected array or string.` |
 * | `""` / `"  "` / `null` | **absent** | `{"entryDate":""}` / `{"  "}` / `null` 都回 149 行 |
 *
 * 「absent」与「invalid」的区分是契约：前者等于没提交（不过滤 / 不写列），后者是 400。
 */
export function localDateOf(raw: unknown): LocalDateCoercion {
  if (raw === null || raw === undefined) {
    return { kind: 'absent' }
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { kind: 'invalid' }
    }
    return valueOr(civilDateTextOfEpochDay(raw))
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text.length === 0) {
      return { kind: 'absent' }
    }
    // `charAt(10) === 'T'` 是**分流点**，不是「顺手放宽」：`"2020-03-04Z"`
    // 第 10 位不是 `T`，进 `LocalDate.parse` → 400；`"2020-03-04T10:00:00Z"`
    // 先剥 `Z` 再按 ISO 解析 → 合法。统一成「先剥 Z 再判断」会把前者从 400 变 200。
    if (text.length > 10 && text[10] === 'T') {
      return valueOr(localDateOfIsoText(text.endsWith('Z') ? text.slice(0, -1) : text, true))
    }
    return valueOr(localDateOfIsoText(text, false))
  }
  if (Array.isArray(raw)) {
    // 空数组：Jackson 的 `_fromArray` 一进来就遇到 `END_ARRAY` 并 `return null`。
    return raw.length === 0 ? { kind: 'absent' } : valueOr(localDateOfArray(raw))
  }
  return { kind: 'invalid' }
}

function valueOr(text: string | null): LocalDateCoercion {
  return text === null ? { kind: 'invalid' } : { kind: 'value', text }
}

/**
 * `[year, month, day]` → 日期文本（Jackson 的 `_fromArray`）。
 *
 * 三条实测边界：元素必须是**整数**（`2020.0` / `"2020"` / `null` 都是 400，
 * 报的是 `Unexpected token` / `Cannot deserialize value of type int`）；
 * 数组长度必须**恰好** 3（`[2020,3]` / `[2020,3,4,5]` 都是 400）；
 * 日期越界（`[2020,13,4]` / `[2020,2,31]`）是 `LocalDate.of` 抛 `DateTimeException` → 400。
 */
export function localDateOfArray(raw: readonly unknown[]): string | null {
  if (raw.length !== 3) {
    return null
  }
  const [year, month, day] = raw
  if (
    typeof year !== 'number' || !Number.isInteger(year) || !Number.isFinite(year)
    || typeof month !== 'number' || !Number.isInteger(month)
    || typeof day !== 'number' || !Number.isInteger(day)
  ) {
    return null
  }
  return localDateText(year, month, day)
}

/**
 * ISO 文本 → 日期文本。
 *
 * `withTime` 为真时走 `ISO_LOCAL_DATE_TIME`（`HH:mm[:ss][.fraction]`，
 * **不带偏移**、strict 解析），为假时走 `ISO_LOCAL_DATE`。两者共用日期部分的
 * 符号规则：`-` 恒合法、`+` 只在年份位数 > 4 时合法、位数 4..10、年份绝对值 ≤ 999999999，
 * 且 `-0000` 是 400（负零不是合法的年份字面量）。
 */
export function localDateOfIsoText(text: string, withTime: boolean): string | null {
  const pattern = withTime
    ? /^([+-]?)(\d{4,10})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{0,9}))?$/
    : /^([+-]?)(\d{4,10})-(\d{2})-(\d{2})$/
  const match = pattern.exec(text)
  if (match === null) {
    return null
  }
  const [, sign = '', yearText = '', monthText = '', dayText = '', hourText, minuteText, secondText] = match
  // `SignStyle.EXCEEDS_PAD`：位数 ≤ 4 时**不许**带 `+`；位数 > 4 时**必须**带符号。
  if (sign === '+' ? yearText.length <= 4 : sign === '' && yearText.length > 4) {
    return null
  }
  // `"-0000-01-01"` 是 400：负零不是合法的年份。
  if (sign === '-' && Number(yearText) === 0) {
    return null
  }
  const year = sign === '-' ? -Number(yearText) : Number(yearText)
  if (Math.abs(year) > 999_999_999) {
    return null
  }
  if (withTime) {
    const hour = Number(hourText)
    const minute = Number(minuteText)
    const second = secondText === undefined ? 0 : Number(secondText)
    // ISO 分支是 strict：`24:00:00` 与 `10:60:00` 都是 400（与 `coerceDateTime` 的
    // 平台格式那一支相反，那里 `24:00:00` 会进到次日）。
    if (hour > 23 || minute > 59 || second > 59) {
      return null
    }
  }
  return localDateText(year, Number(monthText), Number(dayText))
}

/** 年月日 → `yyyy-MM-dd`；越界（含 `month`/`day` 为 0）是 null（= 400）。 */
export function localDateText(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null
  }
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  // 负年份保留符号：PostgreSQL 的 `'-0001-01-01'::date` 是 `invalid input syntax`，
  // 所以这条路在 TS 侧等价于「写出一个 PG 不认的字面量」→ 500（已知偏离，见台账）。
  const yearText = year < 0 ? `-${pad(-year, 4)}` : pad(year, 4)
  return `${yearText}-${pad(month)}-${pad(day)}`
}

/**
 * `LocalDate.ofEpochDay(days)` → 日期文本。
 *
 * 用整数算法（Howard Hinnant 的 `civil_from_days`）而不是 `Date`：
 * `LocalDate` 的范围是 ±365243219162 天（年份 ±999999999），
 * 而 `Date` 只能表示 ±1e8 天，用 `Date` 会在合法的边缘值上静默给错日期。
 */
export function civilDateTextOfEpochDay(days: number): string | null {
  // `LocalDate.MIN.toEpochDay()` 是 `-365243219162`、`MAX.toEpochDay()` 是 `365241780471`
  // 以外的数由 `LocalDate.ofEpochDay` 抛 400（182 实测 `365241780472` / `-365243219163`
  // 都是 400，而 `365241780471` / `-365243219162` 能过反序列化 —— 之后落到 PostgreSQL
  // 的日期范围外才 500）。
  if (days < LOCAL_DATE_MIN_EPOCH_DAY || days > LOCAL_DATE_MAX_EPOCH_DAY) {
    return null
  }
  const z = days + 719_468
  const era = Math.floor(z / 146_097)
  const doe = z - era * 146_097
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365,
  )
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1
  const month = mp + (mp < 10 ? 3 : -9)
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0)
  return localDateText(year, month, day)
}

/** 某年某月的天数（格里高利历；`month` 从 1 起）。 */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    return leap ? 29 : 28
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

/** 日期 + 天数（只用于 `24:00:00` 进位，日永远 +1）。 */
function addDays(
  date: { readonly year: number; readonly month: number; readonly day: number },
  days: number,
): { readonly year: number; readonly month: number; readonly day: number } {
  const shifted = date.day + days
  if (shifted <= daysInMonth(date.year, date.month)) {
    return { year: date.year, month: date.month, day: shifted }
  }
  return date.month === 12
    ? { year: date.year + 1, month: 1, day: shifted - daysInMonth(date.year, date.month) }
    : { year: date.year, month: date.month + 1, day: shifted - daysInMonth(date.year, date.month) }
}

/** 归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]`：定宽补零，sql.js 按 TEXT 比字符串才对得上。 */
function formatDateTime(parts: {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
  readonly fraction: string
}): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  const base = `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`
    + ` ${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`
  return parts.fraction.length === 0 ? base : `${base}.${parts.fraction}`
}

/**
 * 一条实体标量条件：`kind` 决定运算符与强转规则。
 *
 * `longset` 是 Jimmer `@Serialized Set<Long>` 那一类属性（例如角色的
 * `dataScopeDeptIds`）。它在 Jackson 侧是 `HashSet<Long>`：接受数组、元素按 `Long`
 * 强转、**顺序无关、重复元素折叠**。所以相等判定是集合相等，不是数组相等 ——
 * 182 实测 `[112,100,…]` 与 `[100,112,…]`、以及带重复 `112` 的输入都命中同一行，
 * 而 `[100]` / 多一个 `999` / 少一个都命中 0 行。
 */
export interface EntityScalar {
  readonly column: string
  readonly kind:
    | 'text' | 'int' | 'long' | 'boolean' | 'datetime' | 'longset' | 'jsonArray' | 'localdate'
  /**
   * `jsonArray` 的元素类型：决定提交值怎么转成 JSON 元素。
   *
   * - `string`（Kotlin `@Serialized List<String>`，例如租户的 `websites`）：
   *   字符串原样、数字取 **JSON token 原文**、布尔取 `true`/`false`、`null` 保留；
   *   对象与数组元素是 400。
   * - `long`（`@Serialized List<Long>`，例如套餐的 `menuIds`）：元素按 Jackson 的
   *   `Long` 强转（`" 1 "` → `1`、`1e0` → `1`、`"null"` → `null`），对象/布尔/数组是 400。
   *
   * 两条都不是「看起来合理」的推断：`websites: [1.0]` 命中库里 `["1.0"]`、
   * `[1.00]` 命中 0 行（token 原文进字符串），而 `menuIds: [1e0, 2]` 命中 `[1,2]`。
   */
  readonly element?: 'string' | 'long'
}

/**
 * 提交了也不进 `WHERE` 的键，但形状错了仍然是 400。
 *
 * - `long`：`@IdView` 别名，读成 id-only 关联后被 `supportsEntityCondition()` 跳过；
 * - `longlist`：`List<long>` 集合，被同一判据跳过，但元素类型仍要校验；
 * - `association`：单个实体关联，允许对象或 `null`；
 * - `associationlist`：实体关联集合，允许数组（元素为对象或 `null`）。
 */
export type IgnoredKind = 'long' | 'longlist' | 'association' | 'associationlist'

/** 某个模型的 `buildCondition` 判据表。各模块只提供自己的列映射。 */
export interface EntityConditionSpec {
  readonly scalars: Readonly<Record<string, EntityScalar>>
  readonly ignored: Readonly<Record<string, IgnoredKind>>
}

/** 一条标量条件；`null` 表示这个字段按「没提交」处理。 */
export interface EntityPredicate {
  readonly sql: string
  readonly value: unknown
}

/**
 * 提交了 `null` 的键怎么处置 —— **按 `IgnoredKind` 分岔**。
 *
 * 这条分岔是 182 逐格实测出来的，两边的文案还不一样（`entityConditions` vs
 * `entityFilters` 两个入口本来就是两条协议通道，文案各自照抄）：
 *
 * | 键的 kind | 整体 `null` | 依据 |
 * | --- | --- | --- |
 * | `longlist`（`List<long>`） | **400**：请求体通道 `请求体格式错误`、判据通道 `请求参数 <name> 格式错误` | `{"deptIds":null}` / `{"menuIds":null}` / `{"childrenIds":null}` 全 400 |
 * | `long` / `association` / `associationlist` | 跳过（= 没提交） | `{"parentId":null}` / `{"parent":null}` / `{"children":null}` / `{"updaterId":null}` 全 200 |
 * | 标量 | 跳过 | `{"status":null}` / `{"username":null}` / `{"entryDate":null}` 全 200 |
 *
 * 为什么 `longlist` 独独不同：Kotlin 那边这个属性的类型是
 * `@Serialized List<long>`（**原始类型**参数），Jackson 对「整个值是字面量 `null`」
 * 抛的异常 `message` 是 `null`，于是 `receiveCrudJson` 的
 * `.getOrElse { throw ValidationException(cause.message ?: "请求体格式错误") }`
 * 落到兜底句。而 `Set<Long>` / `SystemMenu?` / `List<SystemMenu>?` 都是包装类型，
 * 字面量 `null` 走正常的「置空 / 未加载」分支。
 */
/**
 * `POST list-by-condition` 的实体条件（Jimmer `buildCondition`）。
 *
 * 遍历顺序就是请求体里的键序：两个字段都非法时，先出现的那个先报错 —— 这是实测
 * 出来的（`{"status":"abc","sort":"abc"}` 报 `status`，反过来报 `sort`）。
 */
export function entityConditions(
  condition: Readonly<Record<string, unknown>>,
  spec: EntityConditionSpec,
  dialect: string,
): ConditionClause {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}
  for (const [name, raw] of Object.entries(condition)) {
    if (raw === null || raw === undefined) {
      // `longlist` 的 `null` 是 400（分岔表见 {@link IgnoredKind} 上方的注释），其余一律跳过。
      if (spec.ignored[name] === 'longlist' && raw === null) {
        throw platformError('validation', '请求体格式错误')
      }
      continue
    }
    // 键值对来自**同一棵**解析树，所以原文可以按 (condition, name) 从旁表取。
    const exact = exactIntegerTextAt(condition, name)
    const scalar = spec.scalars[name]
    if (scalar !== undefined) {
      const predicate = entityScalarPredicate(scalar, name, raw, dialect, exact)
      if (predicate !== null) {
        clauses.push(predicate.sql)
        params[`entity_${name}`] = predicate.value
      }
      continue
    }
    const ignored = spec.ignored[name]
    if (ignored !== undefined) {
      assertIgnoredShape(ignored, name, raw, exact)
    }
  }
  return conditionClauseOf(clauses, params)
}

export function entityScalarPredicate(
  scalar: EntityScalar,
  name: string,
  raw: unknown,
  dialect: string,
  /** `exactIntegerTextAt(condition, name)`：19 位整数的原文（没有就是 `undefined`）。 */
  exactText?: string | undefined,
): EntityPredicate | null {
  /** 这一条条件的参数名：用属性名，重复属性不会出现（`Object.entries` 的键唯一）。 */
  const parameter = `entity_${name}`
  switch (scalar.kind) {
    case 'text': {
      const text = textOf(raw, exactText) ?? invalidParameter(name)
      // `value.isBlank()` 在 Kotlin 侧就是「不参与查询」；空串与全空白都走这支。
      if (text.trim().length === 0) {
        return null
      }
      return { sql: likeClause(scalar.column, dialect, parameter), value: `%${text}%` }
    }
    case 'int':
    case 'long': {
      const coerced = coerceIntegerText(raw, scalar.kind === 'int' ? 32 : 64, exactText)
      if (coerced.kind === 'absent') {
        return null
      }
      const value = coerced.kind === 'value' ? coerced.text : invalidParameter(name)
      return { sql: `${scalar.column} = :${parameter}`, value }
    }
    case 'boolean': {
      const coerced = coerceBoolean(raw)
      if (coerced.kind === 'absent') {
        return null
      }
      const value = coerced.kind === 'value' ? coerced.value : invalidParameter(name)
      return { sql: `${scalar.column} = :${parameter}`, value }
    }
    case 'datetime': {
      const value = coerceDateTime(raw) ?? invalidParameter(name)
      return { sql: `${scalar.column} = :${parameter}`, value }
    }
    case 'localdate': {
      // `LocalDate` 列（`system_user.entry_date`）**不**走 `coerceDateTime`：后者接受
      // 空格分隔的 `yyyy-MM-dd HH:mm:ss`，而 Jackson 的 `LocalDateDeserializer` 只认
      // 纯日期与 ISO（`2020-03-04 00:00:00` 是 400，实测）。判据见 {@link localDateOf}。
      const coerced = localDateOf(raw)
      if (coerced.kind === 'absent') {
        return null
      }
      const value = coerced.kind === 'value' ? coerced.text : invalidParameter(name)
      return { sql: `${scalar.column} = :${parameter}`, value }
    }
    case 'longset': {
      const canonical = canonicalLongSet(raw, name)
      return {
        sql: `${scalar.column} IS NOT NULL AND ${canonicalLongSetSql(scalar.column, dialect)} = :${parameter}`,
        value: canonical,
      }
    }
    case 'jsonArray': {
      const literal = jsonArrayLiteral(raw, name, scalar.element ?? 'string')
      if (literal === null) {
        return null
      }
      return { sql: jsonArrayEqualsClause(scalar.column, dialect, parameter), value: literal }
    }
  }
}

/**
 * `@Serialized List<...>` 的**有序等值**（含重复元素），两种方言各一份 SQL。
 *
 * ## 为什么不是「排序后比集合」
 *
 * 这两个属性是 `List` 不是 `Set`：`["a","b"]` 与 `["b","a"]` **不等**，
 * `[1,1]` 与 `[1]` 也不等（182 实测逐条对拍过）。Jimmer 把 `@Serialized List`
 * 直接按 JSON 值相等下发，于是：
 *
 * - PostgreSQL：列是 `jsonb`，`jsonb` 有值等值运算符，且它已把 `1.0`/`1.00`、
 *   元素间空白、对象键序归一 —— 与 Jimmer 观察到的行为一致。
 * - sql.js：列是 `TEXT`，**没有 jsonb 归一**。`json('[1.0]')` 与 `json('[1]')`
 *   在 sql.js 里是不等的（实测），所以不能照抄 `json(x) = json(y)`。这里改走
 *   「规范签名」：用 `json_each` 把每个元素编成 `类型前缀 + 长度 + 文本`，
 *   再用 `char(31)` 连接。数字按 sqlite 的 `CAST` 归一（`1.0`→`1`、`1.50`→`1.5`），
 *   字符串保留原文（`"1"` 与 `1` 前缀不同 → 不等，与 jsonb 一致），`null` 与
 *   布尔各自一个固定签名。
 *
 * 提交值在 TS 侧编成同一套签名的**等价 JSON 文本**再去比：因为 sql.js 无法在
 * SQL 里拿到「原始 token 文本」，而这条等值判断需要它。见 {@link jsonArrayLiteral}。
 */
function jsonArrayEqualsClause(column: string, dialect: string, parameter: string): string {
  return dialect === 'postgres'
    ? `${column} IS NOT NULL AND ${column}::jsonb = :${parameter}::jsonb`
    : `${column} IS NOT NULL AND ${sqliteJsonSignature(column)} = ${sqliteJsonSignature(`:${parameter}`)}`
}

/**
 * sql.js 侧把一段 JSON 数组文本编成「规范签名」。
 *
 * 每个元素编成：
 *
 * | 元素 | 签名 |
 * | --- | --- |
 * | 字符串 `"a"` | `s1:a`（长度 + `:` + 原文，避免 `"1:a"` 与 `"a"` 撞车） |
 * | 数字 `1` / `1.0` / `1.50` | `n1:1` / `n1:1` / `n3:1.5` |
 * | `true` / `false` | `bt` / `bf` |
 * | `null` | `bz` |
 * | 对象 / 嵌套数组 | `bo` / `ba`（不在本域出现，存在即与任何提交值不等） |
 *
 * `char(31)` 作分隔符：它是 ASCII 单元分隔符，不可能出现在正常业务文本里，
 * 比逗号安全（逗号会与元素文本混在一起）。
 */
function sqliteJsonSignature(jsonText: string): string {
  const numeric = `CASE WHEN instr(CAST(je.value AS TEXT), '.') = 0`
    + ` THEN CAST(je.value AS TEXT)`
    + ` ELSE rtrim(rtrim(CAST(je.value AS TEXT), '0'), '.') END`
  return `(SELECT coalesce(group_concat(code, char(31)), '') FROM (SELECT CASE je.type`
    + ` WHEN 'text' THEN 's' || length(je.value) || ':' || je.value`
    + ` WHEN 'integer' THEN 'n' || length(${numeric}) || ':' || ${numeric}`
    + ` WHEN 'real' THEN 'n' || length(${numeric}) || ':' || ${numeric}`
    + ` WHEN 'true' THEN 'bt' WHEN 'false' THEN 'bf' WHEN 'null' THEN 'bz'`
    + ` WHEN 'array' THEN 'ba' ELSE 'bo' END AS code`
    + ` FROM json_each(${jsonText}) AS je) AS d)`
}

/**
 * 请求体里的一段数组 → 规范化后的 JSON 文本；`null` 表示「按没提交处理」。
 *
 * 归一规则对齐 PostgreSQL 的 `jsonb`（那是 Jimmer 实际比较的东西），因此
 * **不是** `JSON.stringify(raw)`：后者会让 `1.0` 保留成 `1.0`，而 `jsonb` 会把它
 * 归一成 `1`（实测 `'[1.0]'::jsonb = '[1]'::jsonb` 为真、`'[1.00]'::jsonb` 同样为真）。
 * 提交 `['1.0']`（字符串）命中库里 `["1.0"]`，与 `[1.0]`（数字）不是同一个值 ——
 * 这也是实测的（2101 行 `["1.0"]` 只被 `["1.0"]` 命中，`[1.0]` 回 0 行）。
 */
export function jsonArrayLiteral(raw: unknown, name: string, element: 'string' | 'long'): string | null {
  if (!Array.isArray(raw)) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  const normalized: unknown[] = []
  for (const [index, item] of raw.entries()) {
    // 旁表按 **(数组, 下标)** 取整数 token 原文：`[8120000000000000101]` 这种
    // 19 位编号经 `number` 中转会变，而 `List<Long>` / `List<String>` 都要求原文。
    const exact = exactIntegerTextAt(raw, index)
    normalized.push(
      element === 'long' ? longElementOf(item, name, exact) : stringElementOf(item, name, exact),
    )
  }
  return JSON.stringify(normalized)
}

/**
 * `List<Long>` 的一个元素（Jackson `Long` 强转）。
 *
 * - 字符串走严格十进制（`" 1 "` trim 后收，`"1.5"` 是 400 —— 字符串不截断小数）；
 * - 数字截断（`1e0` → `1`）；
 * - JSON `null` 与字面量 `"null"` 都进 `ArrayList` 成为 `null`：集合里多一个
 *   `null` 就与任何真实行不等（实测 `{"menuIds":[1,null]}` 与 `{"menuIds":[null]}`
 *   都回 0 行），所以这里保留成 `null` 而不是报错；
 * - 布尔 / 对象 / 数组 → 400（实测 `{"menuIds":[true]}` 是 400）。
 */
function longElementOf(item: unknown, name: string, exactText?: string | undefined): number | null {
  if (item === null) return null
  const coerced = coerceIntegerText(item, 64, exactText)
  if (coerced.kind === 'invalid') {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  // `absent` 只可能是 `""` 或字面量 `"null"`：前者是 400（实测 `{"menuIds":[""]}`），
  // 后者与 JSON `null` 等价。区分两者的唯一依据是原文是不是 `"null"`。
  if (coerced.kind === 'absent') {
    if (typeof item === 'string' && item.trim() === 'null') return null
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return Number(coerced.text)
}

/**
 * `List<String>` 的一个元素（Jackson `String` 强转）。
 *
 * - 字符串原样（**不 trim**：`" 1"` 与 `"1"` 在库里就是两个不同的站点）；
 * - 数字取 **JSON token 原文**：`1` → `"1"`、`1.0` → `"1.0"`、`1.00` → `"1.00"`。
 *   实测库里有 `["1"]` 时 `{"websites":[1]}` 命中、`[1.0]` 回 0 行；库里有
 *   `["1.0"]` 时 `[1.0]` 命中、`[1.00]` 回 0 行 —— 所以必须保留小数点后的原样位数，
 *   不能走 `Number(...)` 再 `String(...)`（那会把 `1.00` 变成 `1`）。
 *   `JSON.stringify` 恰好保留了「最短往返表示」：`1.0` 会变成 `1`，与实测相反，
 *   于是这一段自己拼。
 * - 布尔 → `"true"` / `"false"`（Jackson `ALLOW_COERCION_OF_SCALARS`）；实测
 *   库里有 `["true"]` 时 `[true]` 与 `["true"]` 都命中。
 * - `null` 进 `ArrayList` 成为 `null`（库里 `[null]` 能被 `[null]` 命中）。
 * - 对象 / 数组 → 400（实测 `{"websites":[{"a":1}]}` 与 `[["a"]]` 都是 400）。
 */
function stringElementOf(item: unknown, name: string, exactText?: string | undefined): string | null {
  if (item === null) return null
  if (typeof item === 'string') return item
  if (typeof item === 'boolean') return String(item)
  // 整数 token 的原文优先（`8120000000000000101` 走 `String(number)` 会变）；
  // 小数 / 指数写法仍是有意偏离，见 {@link numberTokenText}。
  if (exactText !== undefined) return exactText
  if (typeof item === 'number') return numberTokenText(item)
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}

/**
 * 数字元素 → 字符串。
 *
 * 这里**不是** JVM 的行为，是唯一一处有意偏离，理由是可观测性边界而不是偷懒：
 * 请求体在到达这里之前已经被 `JSON.parse` 过，`1.0` 与 `1` 在那个对象上**已经是
 * 同一个值**、`1.00` 的尾零也已经丢了。要还原 token 原文只能重新扫一遍原始请求体
 * 文本，而 `list-by-condition` 的请求体在写侧已经被 `receiveTextBody` 解析成对象
 * 交给业务层，原文不再往这里传。
 *
 * 偏离的代价被限制在一种输入上：**用浮点字面量精确匹配字符串型站点域名**
 * （`{"websites":[1.0]}` 在 JVM 上按 `"1.0"` 过滤、这里按 `"1"`）。前端只会提交
 * 字符串（域名本来就是字符串），用例也守着这一点。数据库里的存量数据两种实现读出来
 * 一致，`get` / `page` 的响应逐字节相同 —— 偏离只影响这个条件过滤的结果。
 * 已在 `docs/features/ts-backend-migration/migration-ledger.md` 的「有意偏离」记账。
 */
function numberTokenText(value: number): string {
  return String(value)
}

/**
 * 请求体里的 `Set<Long>` → 规范化字符串（去重、升序、逗号连接）。
 *
 * 复刻 Jackson 而不是「看起来合理」的转换，逐条有实测背书：
 * - 元素是字符串（`"112"`）→ 收（`ALLOW_COERCION_OF_SCALARS`）；
 * - 元素是浮点（`112.9`）→ **截断**成 `112`（`ACCEPT_FLOAT_AS_INT`）；
 * - 元素是 `"null"` 字面量 → 在 `Long` 上等于「没提交」，但这里是集合的**元素**，
 *   Jackson 仍按 `null` 处理并把它塞进 `HashSet`，于是集合里多一个 `null` →
 *   与任何真实行都不相等（实测 0 行）。所以保留成空集合语义会被漏掉，这里
 *   直接按「与任何存储值都不等」处理，用不可能出现的哨兵串。
 * - 整体给标量 / 字符串 / 对象 → 400（`HashSet` 起不了）。
 */
function canonicalLongSet(raw: unknown, name: string): string {
  if (!Array.isArray(raw)) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  const values = new Set<bigint>()
  for (const [index, element] of raw.entries()) {
    const coerced = coerceIntegerText(element, 64, exactIntegerTextAt(raw, index))
    // `null` 元素会进 HashSet，导致永不相等；`absent` 之外的非法值都是 400。
    if (coerced.kind === 'absent') {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    if (coerced.kind === 'invalid') {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    values.add(BigInt(coerced.text))
  }
  return [...values]
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .join(',')
}

/**
 * 「存储的 jsonb / TEXT 数组」→ 与 {@link canonicalLongSet} 同一口径的字符串。
 *
 * 两个方言各写一份，但**口径必须逐字相同**：都是「元素转整数 → 去重 → 升序 → 逗号连接」。
 * PostgreSQL 走 `jsonb_array_elements_text` + `numeric`（`jsonb` 里存的是数字字面量，
 * 直接 `::bigint` 在 `112.9` 这种值上会四舍五入，而 Java 侧是截断）；sql.js 把 JSON
 * 存成 TEXT，走 `json_each` + `CAST(... AS INTEGER)`（SQLite 的 CAST 本身就是截断）。
 *
 * `IS NOT NULL` 由调用方拼在**子句**上而不是这里：`jsonb_array_elements_text(NULL)`
 * 返回零行，`string_agg` 于是是 `NULL` 而不是空串 —— 不额外判空的话「请求体给空集合」
 * 会把「该列是 NULL 的行」也命中（182 实测空集合应该 0 行）。
 */
function canonicalLongSetSql(column: string, dialect: string): string {
  if (dialect === 'postgres') {
    return `(SELECT coalesce(string_agg(v::text, ',' ORDER BY v), '') FROM (`
      + `SELECT DISTINCT trunc((element)::numeric)::bigint AS v`
      + ` FROM jsonb_array_elements_text(${column}) AS element) AS d)`
  }
  return `(SELECT coalesce(group_concat(v, ','), '') FROM (`
    + `SELECT DISTINCT CAST(value AS INTEGER) AS v FROM json_each(${column})`
    + ` ORDER BY v) AS d)`
}

/** 不参与过滤的键的形状校验；形状合法就什么都不做。 */
function assertIgnoredShape(
  kind: IgnoredKind,
  name: string,
  raw: unknown,
  exactText?: string | undefined,
): void {
  if (kind === 'long') {
    // 与参与过滤的整型同一套强转，只是结果被丢掉。
    if (coerceIntegerText(raw, 64, exactText).kind !== 'value') {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    return
  }
  if (kind === 'longlist') {
    if (!Array.isArray(raw)) {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    for (const [index, element] of raw.entries()) {
      // `List<long>`（**原始类型**，不是 `List<Long>`）的元素是 `null` 时 Jackson 抛
      // `Cannot map \`null\` into type \`long\``，归一成形状错误。
      // 182 实测：`{"deptIds":[null]}` / `{"menuIds":[null]}` / `{"childrenIds":[null]}`
      // 全是 400；而 `longset`（`Set<Long>`，见 `canonicalLongSet`）的 `[null]` 是 200
      // —— 两者**不能**统一，差在 Java 侧的元素类型是原始类型还是包装类型。
      if (element === null || coerceIntegerText(element, 64, exactIntegerTextAt(raw, index)).kind === 'invalid') {
        throw platformError('validation', `请求参数 ${name} 格式错误`)
      }
    }
    return
  }
  if (kind === 'associationlist') {
    if (!Array.isArray(raw)) {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    for (const element of raw) {
      if (element === null) {
        continue
      }
      if (typeof element !== 'object' || Array.isArray(element)) {
        throw platformError('validation', `请求参数 ${name} 格式错误`)
      }
    }
    return
  }
  // 关联：对象或 `null` 是合法形状（JVM 上会建成一个只带已知属性的 draft）。
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    return
  }
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}

/**
 * 一条 `queryFields` 条件（`?param=value` 那一路，走 Ktor `convertTo`）。
 *
 * `errorName` 单独给是因为 id 视图别名在 JVM 上报的是**目标主键名**：
 * `?parentId=abc` 的文案是 `请求参数 id 格式错误`，不是 `parentId`。
 */
export interface QueryFieldSpec {
  readonly parameter: string
  readonly column: string
  /**
   * `datetime` 走 {@link coerceDateTime}（`LocalDateTime` 的 `convertTo`）：
   * 租户的 `expireTime` 是这一支的唯一使用者，输入集合见那个函数的表。
   */
  readonly kind: 'text' | 'int' | 'long' | 'boolean' | 'like' | 'datetime'
  /** 转换失败时的文案参数名。 */
  readonly errorName: string
}

/** 一方言的 `queryFields` 条件；六个 `SIMPLE_LIST` 别名与 `page` 共用。 */
export type ParameterConditions = Readonly<Record<string, readonly string[]>>

/**
 * `page` / `simple-list` 的条件 SQL。
 *
 * 遍历顺序就是 `queryFields` 的顺序，**两个都非法时先报靠前的那个** ——
 * 实测 `?sort=abc&status=abc` 与 `?status=abc&sort=abc` 都回 `请求参数 sort 格式错误`
 * （部门契约里 `sort` 在 `status` 前面），角色的顺序又不一样（`code` 在前）。
 * 所以顺序只能由调用方给的字段表决定，不能排个序「看起来整齐」。
 *
 * 三处边界来自实测，且只在这条路径上成立（`POST list-by-condition` 完全不同）：
 * - `values()` 先按逗号切、trim、**丢空段**，再取第一个 —— `?status=0,1` 只按 `0`
 *   过滤、`?status=` 与 `?status=%20` 等于没给；
 * - `?status[]=0` 也是 `0`（Kotlin 先查 `name` 再查 `name[]`）；
 * - 重复键取第一个（`?status=0&status=1` 按 `0`），与委托参数的「重复即 400」不同。
 */
export function parameterConditions(
  conditions: ParameterConditions,
  fields: readonly QueryFieldSpec[],
  visitTenantId: number | null,
  dialect: string,
  tenantColumn: string,
): ConditionClause {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}
  for (const field of fields) {
    const first = parameterValues(conditions, field.parameter)[0]
    if (first === undefined) {
      continue
    }
    // 参数名带上来源前缀：租户条件与 `queryFields` 共用 `:status` 这类名字时，
    // TypeORM 会静默用后者盖掉前者（不报错，条件变形）。
    const parameter = `query_${field.parameter}`
    switch (field.kind) {
      case 'text':
        clauses.push(`${field.column} = :${parameter}`)
        params[parameter] = first
        break
      case 'like':
        // `ilike(value, LikeMode.ANYWHERE)`：大小写不敏感、两侧加 `%`、**不转义** `%`/`_`。
        clauses.push(likeClause(field.column, dialect, parameter))
        params[parameter] = `%${first}%`
        break
      case 'int':
        clauses.push(`${field.column} = :${parameter}`)
        // Kotlin 侧是 `Int?`：`queryParam` 越界同样是参数格式错误。
        params[parameter] = convertToInt32(first, field.errorName)
        break
      case 'long':
        // 走字符串不经过 `Number`：19 位主键转成 double 就再也比不回同一行。
        clauses.push(`${field.column} = :${parameter}`)
        params[parameter] = convertToInt64(first, field.errorName)
        break
      case 'boolean':
        clauses.push(`${field.column} = :${parameter}`)
        params[parameter] = convertToStrictBoolean(first, field.errorName)
        break
      case 'datetime':
        // 走 `convertTo` 的那条：`toQueryDateTime` 与它同一套输入集合（见
        // `coerceDateTime` 的文档表），所以这里直接复用，不再写第二份正则。
        clauses.push(`${field.column} = :${parameter}`)
        params[parameter] = coerceDateTime(first) ?? invalidParameter(field.errorName)
        break
    }
  }
  if (visitTenantId !== null) {
    clauses.push(`${tenantColumn} = :tenantId`)
    params.tenantId = visitTenantId
  }
  return conditionClauseOf(clauses, params)
}

/**
 * Kotlin `CrudQueryPredicates.values(name)`：先 `name` 再 `name[]`，
 * 每条按逗号切、`trim`、丢掉空段。
 */
export function parameterValues(
  conditions: ParameterConditions,
  name: string,
): readonly string[] {
  const raw = conditions[name] ?? conditions[`${name}[]`] ?? []
  return raw
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

/** `Int` 的 `convertTo`：只认十进制整数，越界与小数都是 400。 */
export function convertToInt32(value: string, errorName: string): number {
  if (!INTEGER_TEXT.test(value)) {
    invalidParameter(errorName)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < -2147483648 || parsed > 2147483647) {
    invalidParameter(errorName)
  }
  return parsed
}

/** `Long` 的 `convertTo`：64 位范围，走字符串不经过 `Number`（19 位主键会丢精度）。 */
export function convertToInt64(value: string, errorName: string): string {
  if (!INTEGER_TEXT.test(value)) {
    invalidParameter(errorName)
  }
  const parsed = BigInt(value)
  if (parsed < -(2n ** 63n) || parsed > 2n ** 63n - 1n) {
    invalidParameter(errorName)
  }
  return parsed.toString()
}

/**
 * `Double.toDouble()`（Kotlin 查询串路径）的 `convertTo`。
 *
 * 与 Jackson 请求体路径不同：这里直接调用 JVM `Double.parseDouble`，所以十六进制
 * 浮点、`d`/`f` 后缀、`NaN` 与 `±Infinity` 都是合法输入。`javaDoubleOrNullOf()`
 * 已经把「JVM 会抛的 `NumberFormatException`」收敛成 `null`；`NaN` 本身是合法值，
 * 判断失败只能用 `=== null`，不能用 `Number.isNaN()` 或有限性检查。
 */
export function convertToDouble(value: string, errorName: string): number {
  const parsed = javaDoubleOrNullOf(value)
  return parsed === null ? invalidParameter(errorName) : parsed
}

/** `Boolean.toBooleanStrict()`：只认小写 `true` / `false`（`1`、`TRUE` 都是 400）。 */
export function convertToStrictBoolean(value: string, errorName: string): boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  return invalidParameter(errorName)
}

/**
 * `QueryDateTimeRange.kt` 的 `queryDateTimeRange(name)`：`page` 一族的时间区间。
 *
 * ## 与其它两条时间入口的关系（三条都实测过）
 *
 * 输入集合**几乎相同**，差别只在「逗号当不当小数分隔符」这一条：
 *
 * | 输入 | 本函数（查询串区间） | `?query=` 单值（`convertTo`） | 请求体（`coerceDateTime`） |
 * | --- | --- | --- | --- |
 * | `2021-01-05 17:03:48` | 收 | 收 | 收 |
 * | `2021-01-05T17:03:48` / 小写 `t` | 收 | 收 | 收 |
 * | `2021-01-05T17:03`（ISO 省秒） | 收 | 收 | 收 |
 * | `2021-01-05 17:03`（空格 + 省秒） | **400** | **400** | **400** |
 * | `2021-01-05 17:03:48.0`（空格 + 小数） | **400** | **400** | **400** |
 * | `…T17:03:48.`（尾点） | 收 | 收 | 收 |
 * | `…T17:03:48,5`（逗号小数） | **400**（两段都要解析） | 收成 `…:48`（`values()` 取第一段） | **400** |
 * | `2023-02-31 10:00:00`（不存在的日） | 钳到 `02-28` | 钳到 `02-28` | 钳到 `02-28` |
 *
 * 所以解析**共用一份** {@link coerceDateTime}：`queryDateTimeOf` 曾经是它的第二份
 * 副本，两份在「小写 `t`」与「日期钳位」上各写了相反结论（旧注释写着小写 `t` 是 400，
 * 实测 182 上是 200）。同一批输入在两个端点给出两种结局，排查成本远高于共用。
 *
 * ## 取值顺序照抄 Kotlin
 *
 * 1. `name` 与 `name[]` 的全部取值拼起来，逐个按逗号切、trim、**丢空段**；
 * 2. 上一步全空时，回退到 `name[0]` / `name[1]` 两个下标参数（各自取第一个、trim、非空）；
 * 3. 取前两个，分别解析成起点 / 终点；**元素数不限**（三个值只取前两个）。
 *
 * 重复键**不报错**（`?createTime=a&createTime=b` 就是 `a..b` 区间）—— 与
 * `legacySingleParameter` 的「重复即 400」不是一回事，因为这里是 `getAll` 拼列表。
 *
 * 逗号切分出的**每个非空段都要过解析**，所以 `…16,5` 是 400（第二段 `5` 解析失败）——
 * 实测 `?createTime=2021-01-05T17:03:48,5` 回 `请求参数 createTime 格式错误`。
 * 同一个输入在单值端点（`parameterConditions`）上是 200，因为那边 `values()` 只取
 * 逗号切分后的**第一段**。两条路径的差别只在这一处，不是笔误。
 */
export function queryDateTimeRange(
  query: URLSearchParams,
  parameterName: string,
): readonly string[] {
  const repeated = [
    ...query.getAll(parameterName),
    ...query.getAll(`${parameterName}[]`),
  ]
  // 下标参数在 Kotlin 里是 `value?.trim()?.takeIf(String::isNotEmpty)` ——
  // **保留 trim 后的值**，不是「过滤掉空白但传原值」。
  const indexed = [
    query.getAll(`${parameterName}[0]`)[0],
    query.getAll(`${parameterName}[1]`)[0],
  ]
    .map((value) => value?.trim())
    .filter((value): value is string => value !== undefined && value.length > 0)
  // 逗号切分只在这一路（`getAll` 拼列表）：单值端点用 `values()` 取第一段，
  // 效果相同但语义不同（那边是「重复键取第一个」，这里是「同一个值里的列表」）。
  const repeatedValues = repeated
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
  const values = repeatedValues.length > 0 ? repeatedValues : indexed
  return values.slice(0, 2).map((value) => coerceDateTime(value) ?? invalidParameter(parameterName))
}

/**
 * 一条**与数据库无关**的过滤判据：属性名 + 判据 + 已强转的值。
 *
 * ## 为什么形状在这里再声明一份，而不是 import `@zjarlin/tgm-ext` 的那一份
 *
 * 依赖方向是单向的：功能包同时依赖 `system-api`（判据）与 `tgm-ext`（渲染），
 * 而 `system-api` 是**旧协议适配层**，不该知道用哪个 ORM —— 那一层换了 ORM 之后
 * 要改的应该是渲染，不是协议。
 *
 * 所以这里按**结构**声明，`tgm-ext` 的 `renderFilters()` 按结构接收；两个形状
 * 逐字相同，由 `system-post/tests/post-read.test.ts` 的一条赋值断言守着
 * （`system-api` 的 `FieldFilter[]` 必须能直接交给 `tgm-ext` 的同名函数）。
 *
 * 与 `entity-model/grm.ts` 的 `GrmModelDescriptor` 是同一种手法：**按形状交付，
 * 不按包交付**。
 */
export type FieldFilter =
  | {
    /** 等值。整型已归一成十进制字符串（19 位主键过 `Number` 会丢精度）。 */
    readonly kind: 'equals'
    /** 模型属性名（驼峰），不是列名 —— 列名由 `tgm-ext` 的命名策略给。 */
    readonly property: string
    readonly value: unknown
  }
  | {
    /** 大小写不敏感「包含」。`value` 是**原文**，`%` 由渲染层补。 */
    readonly kind: 'contains'
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * JSON 数组的**有序等值**（`@Serialized List<…>`）。
     *
     * `value` 是已归一成库内形状的 JSON 文本 —— 归一的判据在
     * {@link jsonArrayLiteral}（Jackson 怎么读这个 token、`1.0` 要不要变 `1`），
     * 渲染（方言怎么判两段 JSON 相等）在 `tgm-ext`。两半分界见 {@link FieldFilter}。
     */
    readonly kind: 'jsonArray'
    readonly property: string
    readonly value: string
  }
  | {
    /**
     * `in (…)`：一列命中给定集合里的任意一个值。
     *
     * 判据（元素怎么强转）由调用方给 —— 编号一律是字符串，理由同
     * {@link FieldFilter.equals}。渲染在 `tgm-ext`：空数组是**恒假**而不是不发条件
     * （「这批 id 是空集合」的真意是一个都不命中，丢条件会变成「全部」）。
     */
    readonly kind: 'oneOf'
    readonly property: string
    readonly value: readonly unknown[]
  }
  | {
    /**
     * `<>`：一列不等于给定值。
     *
     * 唯一的使用者是逻辑删除：`system_dict_data` / `system_dict_type` 的 `deleted`
     * 带 `@LogicalDeleted("1")`，Jimmer 给每一条实体读自动补 `deleted <> 1`
     * （那条谓词的原文在 `entity-model/traits.ts` 的 `LOGICAL_DELETED.readFilter`）。
     * 换 ORM 之后它没有自动来源，所以必须是一条**显式**判据 —— 少了的话被逻辑
     * 删除的字典项会重新出现在下拉里，而前端按 `dictType` 取字典是全站每条
     * 表单都走的路径。
     */
    readonly kind: 'notEquals'
    readonly property: string
    readonly value: unknown
  }
  | {
    /**
     * `>=`：闭区间下界。
     *
     * 唯一的使用者是角色 `page` 的 `createTime` 区间（`RoleServiceImpl.findPage`
     * 手写 `where(table.createTime.ge(from))`），两侧各自可选。
     *
     * 值同样是 `coerceDateTime` 的产物（补零到 `yyyy-MM-dd HH:mm:ss`），于是
     * 定宽文本的字典序就是时间序 —— SQLite 的 TEXT 列与 PostgreSQL 的
     * `timestamp` 因此能用同一份原文比较。
     */
    readonly kind: 'gte'
    readonly property: string
    readonly value: unknown
  }
  | {
    /** `<=`：闭区间上界。见 {@link FieldFilter.gte}。 */
    readonly kind: 'lte'
    readonly property: string
    readonly value: unknown
  }
  | {
    /**
     * 「同一个关键字，任意一列包含即可」：`or(ilike(a), ilike(b), …)`。
     *
     * 使用者是 `dict-data/page` 的 `keyword`（JVM `findDictDataPage` 手写了
     * `label ilike %kw% or value ilike %kw% or dictType ilike %kw%`）。
     * 三条 `contains` 相邻不等价 —— {@link FieldFilter} 之间恒为 AND。
     */
    readonly kind: 'anyContains'
    readonly properties: readonly string[]
    readonly value: string
  }
  | {
    /**
     * JSON 数组的**集合等值**（`@Serialized Set<Long>`）：顺序无关、重复折叠。
     *
     * `value` 是规范串（升序、去重、逗号连接），判据在 {@link canonicalLongSet}。
     */
    readonly kind: 'longset'
    readonly property: string
    readonly value: string
  }

/**
 * 一条 `queryFields` 条件**按判据表达**的声明（`?param=value` 那一路）。
 *
 * 与 {@link QueryFieldSpec} 是同一件事的两种表达：那个带 `column`（SQL 列引用，
 * 迁到 ORM 之后不存在了），这个带 `property`（模型属性名）。迁移一个功能包时，
 * 它的字段表从前者换成后者，**判据本身一行不动** —— 下面的 `parameterFilters()`
 * 与 {@link parameterConditions} 共用 `parameterValues` / `convertToInt32` /
 * `convertToInt64` / `convertToStrictBoolean` / `coerceDateTime` 与遍历顺序；
 * `double` 只有本接口使用（旧 SQL 字符串路径没有数值列需要它）。
 *
 * 两份并存是迁移期的过渡形态：全仓迁完之后 `column` 那一份连同 `likeClause` 一起删掉。
 * **不要**在新代码里用带 `column` 的那份。
 *
 * （原文这里还列了 `andCondition` / `readRows` —— 那两个随 `projection.ts` 一起删了，
 * 因为它们的唯一宿主就是那一份带 `column` 的判据。）
 */
export interface QueryFilterSpec {
  readonly parameter: string
  /** 模型属性名（驼峰）。 */
  readonly property: string
  /**
   * 与 {@link QueryFieldSpec} 的 `kind` 逐字同义（含 `like` = 任意位置包含），
   * 外加一个只在这条通道上出现的 `localdate`，以及契约 `number/double` 用的
   * `double`。
   *
   * `localdate` 是 `LocalDate` 列（目前只有 `systemUser.entryDate`）。它**不能**
   * 并进 `datetime`：JetBrains 的 `LocalDateDeserializer` 只认纯日期与 ISO，
   * 实测 `?entryDate=2024-01-01 00:00:00` 与 `?entryDate=2024-01-01T00:00:00`
   * 在导出端点上都是 `400 请求参数 entryDate 格式错误`，而 `coerceDateTime` 两条都收。
   *
   * `double` 只用于 `queryFields` 的 `?param=` 通道，走 JVM `KProperty1` 的
   * `Double::class.javaObjectType -> toDouble()`：接受十六进制浮点、`d`/`f` 后缀、
   * `NaN` 与 `±Infinity`。请求体 `POST list-by-condition` 的 Jackson `double` 是
   * 另一套输入集合（没有十六进制与后缀），不要把两边的强转合并。
   */
  readonly kind:
    | 'text' | 'int' | 'long' | 'boolean' | 'like' | 'datetime' | 'localdate' | 'double'
  /** 转换失败时的文案参数名（id 视图别名报的是**目标主键名**，不是参数名）。 */
  readonly errorName: string
}

/**
 * 一个实体标量**按判据表达**的声明（`POST list-by-condition` 那一路）。
 *
 * `longset` / `jsonArray` 两条在这里是**完整支持**的：判据产出
 * {@link FieldFilter} 的对应 kind，方言相关的 SQL 构造在 `tgm-ext` 的渲染层
 * （`jsonb` 值等值 vs SQLite 的规范签名，见 `filter.ts` 的 `jsonArrayPredicate`）。
 */
export interface EntityFilterScalar {
  /** 模型属性名（驼峰）。 */
  readonly property: string
  readonly kind:
    | 'text' | 'int' | 'long' | 'boolean' | 'datetime' | 'longset' | 'jsonArray' | 'localdate'
  /** `jsonArray` 的元素类型（与 {@link EntityScalar.element} 同义）。 */
  readonly element?: 'string' | 'long'
}

/** 某个模型的 `buildCondition` 判据表，按属性名表达。见 {@link EntityFilterScalar}。 */
export interface EntityFilterSpec {
  readonly scalars: Readonly<Record<string, EntityFilterScalar>>
  readonly ignored: Readonly<Record<string, IgnoredKind>>
}

/**
 * `?query=` 一族的判据（`queryFields` 路径），**不含 SQL**。
 *
 * 遍历顺序、`values()` 的逗号切分 / trim / 丢空段 / `name[]` 回退、各类型的强转
 * 规则全部复用 {@link parameterConditions} 那一份实现 —— 这个函数是它的另一半。
 *
 * 租户条件（`visitTenantId`）**不在这里**：它要挂一列，而「哪一列」是包的事
 * （菜单没有 `tenant_id`）。调用方用读端口的 `where` 构造器追加，
 * 见 `tgm-ext` 的 `createQueryPort()`。
 *
 * ## 为什么 `like` 是 `contains` 而不是 `equals`
 *
 * 旧实现发 `col ILIKE :p ESCAPE '\'` 配 `p = '%' + text + '%'`，即「任意位置、
 * 大小写不敏感包含」。`contains` 就是这件事，且 `%` 由渲染层补 —— 模式由**我们**
 * 拼，上游 `$icontains` 的拼接启发式不参与（理由见 `tgm-ext/backend/like.ts` 文件头）。
 */
export function parameterFilters(
  conditions: ParameterConditions,
  fields: readonly QueryFilterSpec[],
): readonly FieldFilter[] {
  const filters: FieldFilter[] = []
  for (const field of fields) {
    const first = parameterValues(conditions, field.parameter)[0]
    if (first === undefined) {
      continue
    }
    switch (field.kind) {
      case 'text':
        filters.push({ kind: 'equals', property: field.property, value: first })
        break
      case 'like':
        filters.push({ kind: 'contains', property: field.property, value: first })
        break
      case 'int':
        filters.push({
          kind: 'equals',
          property: field.property,
          value: convertToInt32(first, field.errorName),
        })
        break
      case 'long':
        filters.push({
          kind: 'equals',
          property: field.property,
          value: convertToInt64(first, field.errorName),
        })
        break
      case 'boolean':
        filters.push({
          kind: 'equals',
          property: field.property,
          value: convertToStrictBoolean(first, field.errorName),
        })
        break
      case 'double':
        // 契约 `number/double` 的 `?param=` 通道：JVM 走 `toDouble()`，不是 Jackson。
        filters.push({
          kind: 'equals',
          property: field.property,
          value: convertToDouble(first, field.errorName),
        })
        break
      case 'datetime':
        filters.push({
          kind: 'equals',
          property: field.property,
          value: coerceDateTime(first) ?? invalidParameter(field.errorName),
        })
        break
      case 'localdate': {
        // `LocalDate` 的判据（{@link localDateOf}，与 `POST list-by-condition` 的
        // `localdate` 分支同一份）：`""` / `"  "` 等于没提交，`"abc"` / 带时间 是 400。
        const coerced = localDateOf(first)
        if (coerced.kind === 'absent') {
          break
        }
        filters.push({
          kind: 'equals',
          property: field.property,
          value: coerced.kind === 'value' ? coerced.text : invalidParameter(field.errorName),
        })
        break
      }
    }
  }
  return filters
}

/**
 * `POST list-by-condition` 的判据（`buildCondition` 路径），**不含 SQL**。
 *
 * 遍历顺序就是请求体里的键序：两个字段都非法时，先出现的那个先报错 ——
 * 与 {@link entityConditions} 同一份判据（这个函数是它的另一半）。
 *
 * ## `longset` / `jsonArray` 走的是同一条出口
 *
 * 这两种的**判据**（元素强转、`HashSet` 的桶序、`jsonb` 的数值归一）与
 * `entityConditions()` 共用同一批函数（{@link canonicalLongSet} /
 * {@link jsonArrayLiteral}），只是把结果装进一条 {@link FieldFilter} 而不是拼 SQL
 * —— 方言那一半在 `tgm-ext` 的渲染层。所以两条路径的**判据**是一条，
 * 分歧只可能出现在渲染上，而渲染有一组双方言用例守着
 * （`tgm-ext/tests/json-filter.test.ts`）。
 */
export function entityFilters(
  condition: Readonly<Record<string, unknown>>,
  spec: EntityFilterSpec,
): readonly FieldFilter[] {
  const filters: FieldFilter[] = []
  for (const [name, raw] of Object.entries(condition)) {
    if (raw === null || raw === undefined) {
      // 与 `entityConditions` 同一分岔，只有文案不同：这条通道的调用方（`tgm-ext` 的
      // `FieldFilter`）把形状错误统一成 `请求参数 <name> 格式错误`。
      if (spec.ignored[name] === 'longlist' && raw === null) {
        throw platformError('validation', `请求参数 ${name} 格式错误`)
      }
      continue
    }
    const exact = exactIntegerTextAt(condition, name)
    const scalar = spec.scalars[name]
    if (scalar !== undefined) {
      const filter = entityFilterOf(scalar, name, raw, exact)
      // `undefined` = `value.isBlank()` 那种「提交了但不参与查询」（Kotlin 侧
      // `text` 分支的 `if (text.isBlank()) return null`）。
      if (filter !== undefined) {
        filters.push(filter)
      }
      continue
    }
    const ignored = spec.ignored[name]
    if (ignored !== undefined) {
      assertIgnoredShape(ignored, name, raw, exact)
    }
  }
  return filters
}

/**
 * 一个实体标量 → 一条判据；`undefined` 表示「提交了但按没提交处理」。
 *
 * 强转规则与 {@link entityScalarPredicate} 逐条相同：两者读的是同一批
 * `textOf` / `coerceIntegerText` / `coerceBoolean` / `coerceDateTime`。
 */
function entityFilterOf(
  scalar: EntityFilterScalar,
  name: string,
  raw: unknown,
  exactText?: string | undefined,
): FieldFilter | undefined {
  switch (scalar.kind) {
    case 'text': {
      const text = textOf(raw, exactText) ?? invalidParameter(name)
      // `value.isBlank()` 在 Kotlin 侧就是「不参与查询」。**不能**折成空串 `contains`
      // —— 那会生成 `like '%%'`，虽然结果相同，但 WHERE 上多了一条、`total` 的口径
      // 也就跟着换了一条路径才能对上。
      if (text.trim().length === 0) {
        return undefined
      }
      return { kind: 'contains', property: scalar.property, value: text }
    }
    case 'int':
    case 'long': {
      const coerced = coerceIntegerText(raw, scalar.kind === 'int' ? 32 : 64, exactText)
      if (coerced.kind === 'absent') {
        return undefined
      }
      const value = coerced.kind === 'value' ? coerced.text : invalidParameter(name)
      return { kind: 'equals', property: scalar.property, value }
    }
    case 'boolean': {
      const coerced = coerceBoolean(raw)
      if (coerced.kind === 'absent') {
        return undefined
      }
      const value = coerced.kind === 'value' ? coerced.value : invalidParameter(name)
      return { kind: 'equals', property: scalar.property, value }
    }
    case 'datetime':
      return {
        kind: 'equals',
        property: scalar.property,
        value: coerceDateTime(raw) ?? invalidParameter(name),
      }
    case 'localdate': {
      // 与 `entityScalarPredicate` 的 `localdate` 分支同一份判据（`localDateOf()`）：
      // `""` / `"  "` / `null` / `[]` 等于没提交，`1.5` / `true` / `{}` / `"abc"` 是 400。
      //
      // 过滤侧**不做**儒略→公历换算（与读侧 `legacyDateText` 相反）：182 实测
      // `{"entryDate":"1582-10-04"}` 命中 1 行、`"1582-10-14"` 命中 0 行 —— 库里存的是
      // 写进去那串 ISO 原文，Jimmer 把 `LocalDate` 交给 JDBC 的 `setDate` 直接比。
      const coerced = localDateOf(raw)
      if (coerced.kind === 'absent') {
        return undefined
      }
      return {
        kind: 'equals',
        property: scalar.property,
        value: coerced.kind === 'value' ? coerced.text : invalidParameter(name),
      }
    }
    case 'longset':
      // `canonicalLongSet()` 对「整体不是数组 / 元素非法」抛 400，
      // 对「元素是 `null`」抛 400（那种集合与任何真实行都不等，见那个函数）。
      return { kind: 'longset', property: scalar.property, value: canonicalLongSet(raw, name) }
    case 'jsonArray': {
      const literal = jsonArrayLiteral(raw, name, scalar.element ?? 'string')
      // `null` = 「提交了但不参与查询」（`jsonArrayLiteral` 只在这一种情况下回 null）。
      return literal === null
        ? undefined
        : { kind: 'jsonArray', property: scalar.property, value: literal }
    }
  }
}
