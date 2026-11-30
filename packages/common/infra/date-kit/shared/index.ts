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
 * 1. **落库用 UTC 墙钟**（{@link nowUtcText}），**读回用本地 getter**（{@link dateTimeText}）。
 *    这一对看起来矛盾，其实是同一个偏移在两次穿越里抵消：`pg` 把无时区字面量按**进程**
 *    时区解析成 `Date`，本地 getter 再还原成原文。写侧要是也用本地 getter，存进库的
 *    就成了「本地墙钟」，与 JVM（容器 `Etc/UTC`）写的值差 8 小时 —— 详见
 *    {@link utcDateTimeTextOfDate} 里那两行实测。
 * 2. **不传 `Date` 对象给写侧。** `pg` 把 `Date` 按本地时区解释后序列化，列再按本地
 *    时区解析 —— 一次穿越两种解释，夏令时地区会漂一小时。文本是两种方言上唯一稳定的形态。
 * 3. **响应里截到秒。** Kotlin 写库的是 `LocalDateTime.now()`（带微秒），平台 Jackson
 *    格式化器不带小数，所以**协议**里的时间永远只有秒；读侧的 {@link dateTimeText}
 *    也只保留秒。但库里的原文可以带微秒，拿它算 `ETag` 时必须保留到毫秒
 *    （{@link epochMillisOf} 保留小数，见那里的实测）。
 *
 * ## 职责边界
 *
 * - 纯函数、零运行时依赖：Node / Bun / 浏览器三边都能直接 import。
 * - **不认时区配置**：本仓没有 `tz` 参数，口径是写死的两条 —— 落库用 UTC 墙钟、
 *   读回用本地 getter（第 1 条）。要带偏移的绝对时刻用 `Date.toISOString()`，
 *   那不属于本包。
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
 * 输出，东八区会整体偏 8 小时。**落库不要用它**（那是 {@link utcDateTimeTextOfDate}
 * 的职责）：它的用途是「读侧归一」与「同进程内的时间显示 / 墙钟加减」。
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
 * `Date` → **UTC 墙钟** `yyyy-MM-dd HH:mm:ss`（落库字面量的唯一来源）。
 *
 * ## 为什么写库用 UTC 而不是本地墙钟
 *
 * 这是本仓**与 JVM 逐字对拍出来**的口径，不是风格选择。
 *
 * 时间列在两种方言里都是无时区的（PostgreSQL `timestamp without time zone`、
 * sql.js `TEXT`），所以「存进去的那串数字」本身没有时区标签 —— 它表示哪个绝对时刻，
 * 完全取决于**写它的那个进程**当时认为「现在」是什么。JVM 那边写的是
 * `LocalDateTime.now()`，而它的容器是 `Etc/UTC`（`docker exec wt-jvm-user date`
 * 实测 `UTC`），所以它存进库的是 **UTC 墙钟**。实测（`:48095`，写后立刻查库）：
 *
 * ```
 * 真实 UTC 15:22:25  →  JVM 落库 create_time = 2026-11-30 15:22:25.498591
 * ```
 *
 * 修前本仓（`date-kit` 的 `nowText`）走的是**本地 getter**，于是同一时刻在 CST
 * 进程里存成 `23:22:25` —— 同一张表的两行差 8 小时：
 *
 * ```
 * system_post，同一秒内两行：
 *   JVM 写的  create_time = 2026-11-30 15:22:57   ← = 真实 UTC
 *   TS  写的  create_time = 2026-11-30 23:22:43   ← = 本地 CST（错 8 小时）
 * ```
 *
 * ## 为什么生产环境「看不出来」
 *
 * `oven/bun:*-slim` 的容器也是 UTC（`docker exec wt-dress bun -e
 * 'console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)'` 实测 `UTC`），
 * 于是本地 == UTC、两种写法同值。**这正是它几个月没被发现的原因**：生产对、
 * 开发机（CST）与桌面壳（用户本机时区）全错，而错误只在「混部读同一张表」或
 * 「跨机器比时间戳」时才显形。
 *
 * ## 读侧为什么不跟着改
 *
 * 因为 `pg` 对无时区字面量按**进程**时区解释：库里 `15:22:57` 在 CST 进程读回
 * `2026-11-30T07:22:57Z`（UTC getter 是 07:22），本地 getter 才还原成 `15:22:57`。
 * 所以 {@link dateTimeText} 必须继续用本地 getter —— 它与「写进去的那串字面量」
 * 对称。写侧换 UTC、读侧留本地，两边恰好都还原出库里的原文，这不是巧合：
 * 一个进程的本地偏移在「解析字面量」与「格式化 Date」里各出现一次、方向相反。
 */
export function utcDateTimeTextOfDate(value: Date): string | null {
  if (Number.isNaN(value.getTime())) {
    return null
  }
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())} `
    + `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`
}

/**
 * 现在的 **UTC 墙钟** `yyyy-MM-dd HH:mm:ss` —— 写 `create_time` / `update_time` 用它。
 *
 * `toISOString().slice(0, 19).replace('T', ' ')` 的等价物，但走显式 getter：
 * 字符串手术在 `toISOString()` 的 `+00:00` 变体或未来的格式微调下会静默错位。
 *
 * 与 {@link dateTimeTextOfDate}（本地墙钟，给**读侧归一**与**同进程内的时间显示**）
 * 是两个不同的东西，名字里带 `utc` 是为了让调用点一眼看出用的是哪个口径。
 */
export function nowUtcText(): string {
  return utcDateTimeTextOfDate(new Date()) ?? ''
}

/**
 * 现在的本地墙钟 `yyyy-MM-dd HH:mm:ss`。
 *
 * ⚠️ **不要用它写库**（`create_time` / `update_time` 一律用 {@link nowUtcText}）：
 * 它依赖进程时区，在 CST 开发机上会比 JVM 写出的值大 8 小时。留给「与库无关的
 * 本地时间显示 / 文件名时间戳」这类用途。
 *
 * 写 `create_time` / `update_time` 时**不要**用 SQL 的 `CURRENT_TIMESTAMP`：
 * 两种方言都支持它，但 `pg` 读回时给的是带时区的 `Date`，而本仓所有时间列都是
 * 「不带时区的墙钟文本」。
 */
export function nowText(): string {
  // `new Date()` 恒有效，`dateTimeTextOfDate` 的 `null` 分支到不了；`?? ''` 只为类型收口。
  return dateTimeTextOfDate(new Date()) ?? ''
}

/**
 * epoch 毫秒 → **本地**墙钟 `yyyy-MM-dd HH:mm:ss`。
 *
 * 与 {@link epochMillisOf}（UTC 解释）**不是**一对：这个函数是给「同一个进程内的
 * 墙钟加减」用的，{@link plusSeconds} / {@link plusMinutes} 用它把算完的毫秒折回文本。
 * 两者都走本地语义，偏移在「本地解析 → 本地格式化」里抵消，所以加减结果只差声明的那个量。
 *
 * **不要**用它把库里的绝对时刻转回落库字面量 —— 那要用
 * {@link utcDateTimeTextOfDate}，否则在 CST 进程里会整体大 8 小时。
 */
export function textOfEpochMillis(epochMillis: number): string {
  return dateTimeTextOfDate(new Date(epochMillis)) ?? ''
}

/**
 * 落库字面量 → **绝对时刻**（epoch 毫秒）。认不出来回 `NaN`。
 *
 * ## 它为什么按 UTC 解释
 *
 * 库里那串 `yyyy-MM-dd HH:mm:ss[.ffffff]` 是**无时区**的，它表示哪个绝对时刻只取决于
 * 「谁把它写进去」—— 而写侧已经统一成 **UTC 墙钟**（见 {@link nowUtcText}，与 JVM 容器
 * `Etc/UTC` 的 `LocalDateTime.now()` 同口径）。所以把它换回绝对时刻必须按 UTC 解释，
 * 用本地时区会整体偏一个时区偏移：
 *
 * ```
 * 库  2026-11-30 15:22:25.498591（JVM 写的，= 真实 UTC 15:22:25）
 * UTC 进程 → 1796052145498  ✓（= JVM 的 ETag / Last-Modified）
 * CST 进程 → 1796023345000  ✗ 差 8 小时（修前就是这一支）
 * ```
 *
 * 这是 `system-file` 的 `ETag` / `Last-Modified` 在 CST 开发机上对不上 JVM 的根因：
 * Kotlin 写的是 `LocalDateTime.atZone(systemDefault()).toInstant().toEpochMilli()`，
 * 容器时区是 UTC，所以它等价于「按 UTC 解释库里的串」。
 *
 * ## 秒以下的小数要**保留**
 *
 * Kotlin 那行 `toEpochMilli()` 把微秒截到毫秒（`.498591` → `498`），**不是**丢掉。
 * `infra_file.update_time` 带微秒（JVM 写的是 `2026-11-05 17:05:36.562593`），
 * 所以 `ETag` 里那一串数字的末三位是真实的毫秒数。先前这里把小数整段忽略，
 * 于是即使进程是 UTC，ETag 也会差最多 999ms（实测 `…336562` vs `…336000`）。
 *
 * 用 `Date.UTC(y, m-1, d, h, mi, s, ms)` 而不是 `Date.parse()`：后者对
 * `yyyy-MM-dd HH:mm:ss` 这种**非 ISO** 串在各引擎上行为不一致（V8 当本地时间、
 * 别的引擎当 UTC 或直接 `NaN`）。`Date.UTC()` 的语义是定义好的，也与时区无关。
 *
 * ⚠️ **不要拿它做墙钟运算**（加减、比较「同一天」）。`plusSeconds` / `plusMinutes` /
 * `isBefore` / `isAfter` 在**同一个进程**里成对使用，本地解析 + 本地格式化会把偏移
 * 抵掉；把它们改成 UTC 一侧会让加减偏一个时区。库里字面量与绝对时刻之间的换算只有
 * 本函数与 {@link textOfEpochMillis} 这一对，其余一律用 {@link plusSeconds} 这类
 * 墙钟函数。
 */
export function epochMillisOf(text: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?/.exec(text)
  if (match === null) {
    return Number.NaN
  }
  // 微秒 → 毫秒：右补零到 3 位再取前 3 位（`.5` 是 500ms，`.562593` 是 562ms）。
  const fraction = (match[7] ?? '').padEnd(3, '0').slice(0, 3)
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
    Number(fraction),
  )
}

/**
 * 墙钟 `yyyy-MM-dd HH:mm:ss` → **本地** epoch 毫秒（内部工具，不导出）。
 *
 * 只给「同进程内的墙钟运算」用：解析与 {@link localTextOfMillis} 的格式化都在本地，
 * 偏移成对抵消。落库字面量换绝对时刻走 {@link epochMillisOf}（UTC），两者不能混。
 */
function localMillisOf(text: string): number {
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

/** 墙钟加减的折回端（本地 getter），与 {@link localMillisOf} 成对。 */
function localTextOfMillis(epochMillis: number): string {
  return dateTimeTextOfDate(new Date(epochMillis)) ?? ''
}

/** 时间戳 + 秒（本地墙钟进、本地墙钟出）。 */
export function plusSeconds(text: string, seconds: number): string {
  return localTextOfMillis(localMillisOf(text) + seconds * 1000)
}

/** 时间戳 + 分钟（本地墙钟进、本地墙钟出）。 */
export function plusMinutes(text: string, minutes: number): string {
  return localTextOfMillis(localMillisOf(text) + minutes * 60 * 1000)
}

/** `a` 早于 `b`（Kotlin `LocalDateTime.isBefore`）。两边都是同一种墙钟文本。 */
export function isBefore(a: string, b: string): boolean {
  return localMillisOf(a) < localMillisOf(b)
}

/** `a` 晚于 `b`（Kotlin `LocalDateTime.isAfter`）。 */
export function isAfter(a: string, b: string): boolean {
  return localMillisOf(a) > localMillisOf(b)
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
