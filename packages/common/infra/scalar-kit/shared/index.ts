/**
 * 与领域无关的**标量归一**：驱动交回的原始值 → 协议要的形状。
 *
 * ## 它为什么存在
 *
 * `optionalText` / `intOf` / `boolOf` 这组函数在这仓里有 **14 份**实现，名字相同、
 * 行为却分三种口径：
 *
 * | 口径 | 行为 | 出现处 |
 * | --- | --- | --- |
 * | 「写 `null`」 | `null`/`undefined` → `null` | `entity-model` 的 `codec`、`system-foundation/rows`、`system-file/rows` |
 * | 「键缺失」 | `null`/`undefined` → `undefined` | `system-api/legacy-rows`、`scada-asset` 的 `optionalTextOf` |
 * | 「trim 后判空」 | 空串与纯空白也是「没给」 | `system-runtime-crud`、`system-user` 的 `trimmedOrNull` |
 *
 * 这三种口径都**不能合并**：把它们统一成一种，就会有一侧的响应多出一个
 * `"remark": null` 或丢掉一个 `"name"` 键，而宿主前端按 `??` 兜底的分支会静默走错。
 * 所以本包把三种口径**显式命名**成三个函数，调用方按契约挑一个，而不是各自手写一份。
 *
 * 第四个导出 {@link integerTextOrUndefined} **不是新口径**：它是「键缺失」那条的**加严变体**
 * （非整数字面量也算「没值」），消费方是 `ui-foundation/value/id.ts` —— `el-tree` /
 * `el-tree-select` 的 `node-key` 按严格相等比较，一串非法文本比 `undefined` 危险得多。
 *
 * ## 职责边界
 *
 * - 纯函数、零运行时依赖：Node / Bun / 浏览器三边都能 import。
 * - **只管「值 → 值」**：不做校验文案、不抛业务错误码、不认字段类型。
 *   带标签的断言（{@link requiredInteger}）只接一个调用方给的 `label` 拼一句话，
 *   要不要把它翻成 400 由调用方决定。
 * - **不做 JSON**：`jsonOf` 那类住在 `@zjarlin/json-kit`（它有自己的严格/宽松两套语义）。
 * - **不做时间**：时间列的归一在 `@zjarlin/date-kit`。
 *
 * ## 三个「不」都是实测出来的
 *
 * 1. **`boolean` 不要用 `Boolean(value)`。** sql.js 交回 `0`/`1` 的**数字**，
 *    `Boolean(0)` 是 `false` 但 `Boolean('0')` 是 `true`；历史夹具里还有 `'t'`/`'f'`。
 *    {@link boolOf} 认这三种形状，`Boolean()` 只认其中一种。
 * 2. **`number` 不要用 `Number(value)` 直接收。** 19 位雪花号经 `Number()` 会舍成
 *    同一个 double（`2123782952679591936` → `2123782952679592000`）。编号必须走字符串；
 *    只有**真的是整数列**的地方才用 {@link intOf}，它拒收超出安全范围的值。
 * 3. **`string` 不要用模板串。** `String(undefined)` 是 `'undefined'`，那串会原样进库。
 *    {@link optionalText} / {@link trimmedOrNull} 把「没给」与「空串」区分开。
 */

/**
 * 可空文本，**保留空串**：`null` / `undefined` → `null`，其余 `String(value)`。
 *
 * 这是「写 `null`」口径。契约里 `remark: string | null` 这类列用它 ——
 * 空串是用户真的清空了、`null` 是从来没过值，两者的筛选语义不同。
 */
export function optionalText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  return String(value)
}

/**
 * 可空文本，`null` / `undefined` → `undefined`（调用方据此**省略整个键**）。
 *
 * 这是「键缺失」口径。旧协议的形状要求「没值就不出现这个键」时用它：
 * `...(optionalTextOf(row.name) === undefined ? {} : { name: ... })`。
 *
 * 与 {@link optionalText} 的差别只在「没值」的表示，**不是**谁更对：
 * 一个控制 JSON 里有没有这个键，另一个控制键的值是不是 `null`。
 */
export function optionalTextOrUndefined(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value)
}

/**
 * trim 后判空，`null` / `undefined` / 空串 / 纯空白 → `undefined`（键缺失口径）。
 *
 * 与 {@link trimmedOrNull} 只差「没值」的表示：这个用于旧协议里「没值就不出现这个键」
 * 的形状，那个用于「写回 `NULL`」。同一个文件里两种都出现时不要合并 —— 合并会让
 * 一侧的响应多出一个 `null` 键，或让写侧把用户清空的字段存成空串。
 */
export function trimmedTextOrUndefined(value: string | null | undefined): string | undefined {
  const trimmed = trimmedOrNull(value)
  return trimmed === null ? undefined : trimmed
}

/**
 * 非空文本列：`null` / `undefined` → `''`。
 *
 * 给「DB 里 NOT NULL、但驱动仍可能给 null（老数据/右连接）」的列兜底：
 * 一行脏数据不该让整个列表 500，空串是这一列的合法下界。
 */
export function textOf(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

/**
 * trim 后判空：`null` / `undefined` / 空串 / 纯空白 → `null`，其余回 trim 过的值。
 *
 * 这是 Kotlin `optionalTrim()?.let { … }` 的逐字翻译：`"  "` 与 `""` 都是「没给」。
 * 写侧「清空某个可选字段」时用它 —— 用户在表单里删干净必须真的写回 `NULL`，
 * 而不是存一个空格串。
 *
 * 不 trim 的场合用 {@link optionalText}：`password` 这类**不能改内容**的列
 * （前后空格是口令的一部分）。
 */
export function trimmedOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

/**
 * `unknown` → 整数；`null` / `undefined` / 非有限值 → `null`。
 *
 * 截断而不是四舍五入（`Math.trunc`）：与 Kotlin 的 `toInt()` 同义，也与
 * 「协议里传上来的是 `1.0`」这种历史写法相容。
 *
 * **不拒收越界值**：这里只做「能不能读成整数」的转义。编号那类必须精确的列
 * 走 {@link longText} 或端口自己的 `cast(... as text)` 投影，不要用这个函数。
 */
export function intOf(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value) : null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/** 同 {@link intOf}，但「没值」表示成 `undefined`（键缺失口径）。 */
export function intOrUndefined(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  return intOf(value) ?? undefined
}

/**
 * `unknown` → 十进制字符串（`bigint` 类列）。
 *
 * 这条是**编号精确性**的地基：`typeof value === 'number'` 走到这里说明 SQL 层
 * 忘了 `cast(<列> as text)`，此时越界值必须**抛**而不是静默舍入 —— 后者会让
 * 「查不到刚写的那一行」，排查方向会先指向别处。安全范围内的数字仍然接住
 * （`integer` 主键在小表上是数字）。
 */
export function longText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('scalar-kit: 编号超出安全整数范围，读取路径必须用 cast(<列> as text) 投影')
    }
    return String(value)
  }
  if (typeof value === 'bigint') {
    return value.toString()
  }
  return String(value)
}

/** 十进制整数文本的字面量判据（可带一个负号）。 */
const INTEGER_TEXT = /^-?\d+$/

/**
 * `unknown` → 十进制整数字符串；`null` / `undefined` 与**非整数字面量** → `undefined`。
 *
 * 这是「键缺失」口径的**加严变体**（文件头已注明）：{@link optionalTextOrUndefined} 只问
 * 「有没有值」，这里还问「这个值是不是一个编号」。`''`、`'runtime-resource:sys-user'`、
 * `'1.0'`、`' 1'`、`'1e3'`、`'0x10'` 都回 `undefined`，调用方据此判「没有编号」，
 * 而不是把一串非法文本塞进 `node-key`（它按严格相等比较，`' 1'` 与 `'1'` 是两个节点）。
 *
 * ## 与 {@link longText} 的分工
 *
 * `longText` 承接的是**投影之后**的 BIGINT 列：字符串原样放行（它不问内容），数字越界就抛。
 * 这里承接的是**前端拿到的任何形状**（树节点的 `node-key`、组件 props、手写常量），
 * 形态不对必须能说「没有」。对 `number` 的纪律与 `longText` 一致，但只对**整数**生效：
 * 「整数但超出安全范围」**抛**（`2123782952679591936` 走 `String()` 会变成
 * `'2123782952679592000'`，那种「查不到刚写的那一行」在生产里查不出来）；
 * `1.5` / `NaN` 这类**根本不是编号**的值照常回 `undefined`，不抛 —— 它们没丢精度，
 * 只是形态不对。
 *
 * ## 两条边界
 *
 * - **只判形态，不做归一**：`'007'` 原样返回，不补零也不去前导零。要 JVM 那套语义
 *   （归一前导零、认 Unicode 数字、int64 边界）用 {@link javaLongOrNullOf}。
 * - **`bigint` 走 `toString()`**：`String(42n)` 是 `'42'`，不受安全整数范围限制。
 */
export function integerTextOrUndefined(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    throw new Error('scalar-kit: 编号超出安全整数范围，读取路径必须用 cast(<列> as text) 投影')
  }
  const text = String(value)
  return INTEGER_TEXT.test(text) ? text : undefined
}

/**
 * 布尔：认 `boolean`、`0`/`1` 数字、`'t'`/`'true'`/`'1'` 文本；`null` 当 `false`。
 *
 * `null` 当 `false` 而不是抛出：「启用位缺失」在所有既有调用点上都是「没启用」。
 * 要区分「NULL」与「false」的场合用 {@link boolOrNull}。
 */
export function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  if (value === null || value === undefined) {
    return false
  }
  const text = String(value).trim().toLowerCase()
  return text === 't' || text === 'true' || text === '1'
}

/**
 * 布尔，但「没值」用调用方给的 `fallback` 兜底。
 *
 * 与 {@link boolOf}（`null` 当 `false`）的差别就是这条：读侧有一批列的历史语义是
 * 「NULL 意味着启用」（`visible` / `keepAlive` 这类老表），写死 `false` 会让菜单整批消失。
 * `fallback` 由调用方按列的领域语义给，本包不猜。
 */
export function boolOr(value: unknown, fallback: boolean): boolean {
  if (value === null || value === undefined) {
    return fallback
  }
  return boolOf(value)
}

/** 同 {@link boolOf}，但 `null` / `undefined` → `null`（NULL 与 false 必须能区分）。 */
export function boolOrNull(value: unknown): boolean | null {
  if (value === null || value === undefined) {
    return null
  }
  return boolOf(value)
}

/**
 * 可空安全整数：`null` / `undefined` → `null`；有值但**不是安全整数** → 抛。
 *
 * 与 {@link intOf} 的分工：`intOf` 是 Kotlin 的 `toInt()`（宽容、截断、坏值回 null），
 * 这个则要求「要么没有、要么精确」—— 用于 `integer` 列与分页游标。
 *
 * 为什么坏值要抛而不是回 `null`：「数据库返回了非法整数」意味着投影或方言出了
 * 结构性问题（把 `bigint` 当 `number` 读、列错位），静默回 `null` 会让它变成
 * 「这一列为空」，而那种丢失在生产里查不出来。
 *
 * `label` 是**调用方的领域词**（`'用户状态'` / `'数据库返回的整数'`）—— 转义是通用的，
 * 文案是领域的，所以文案由调用方给，本包不猜。
 */
export function nullableSafeInteger(value: unknown, label: string): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${label}非法`)
  }
  return parsed
}

/**
 * 必填整数：读不到就抛，报错带上调用方给的 `label`。
 *
 * 口径与 {@link intOf} 一致（`toInt()` 语义），只是把「没值」变成抛错。
 */
export function requiredInteger(value: unknown, label: string): number {
  const parsed = intOf(value)
  if (parsed === null) {
    throw new Error(`${label}缺失`)
  }
  return parsed
}

/**
 * 必填文本：`null` / `undefined` → 抛错；其余**不 trim**（`password` 那类列的内容
 * 是口令的一部分，trim 会让人「用正确的口令登录不上」）。
 */
export function requiredText(value: unknown, label: string): string {
  if (value === null || value === undefined) {
    throw new Error(`${label}缺失`)
  }
  return String(value)
}

/**
 * 十进制原文 → `number`；超出安全整数范围或不是有限数 → `null`。
 *
 * 与 {@link intOf} 的差别：这个**拒收**小数与越界值，专门给「必须是精确整数」
 * 的读侧（分页游标、版本号）用。`intOf` 是宽松的 `toInt()` 语义。
 */
export function safeIntegerOf(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

// ---------------------------------------------------------------- Java 整数判据

/**
 * `java.lang.Character.digit(ch, 10)` 认的**十进制**码位区间（BMP，37 段、370 个）。
 *
 * ## 为什么要复刻这张表
 *
 * JVM 侧的主键入参几乎全是 `String.toLongOrNull()` / `Long.parseLong`，而
 * `parseLong` 不是「ASCII 数字 + 符号」—— 它对每个字符调 `Character.digit(ch, 10)`，
 * 后者认 **Unicode 的 Nd 类**（每个有自己数码的书写系统一整套 0–9）。
 *
 * 真库实测（`:48099`，`GET /iot/device/get?id=<19 位主键的阿拉伯-印度数字写法>`
 * 与 `GET /iot/device/assembly?id=…`）JVM 都**解析成功并查到同一行**，TS 侧
 * `/^[+-]?\d+$/` 会回 `格式错误` / `标识不合法`：
 *
 * | 写法 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | `١٢٣`（U+0661…）| `123` | 400 格式错误 |
 * | `１２３`（全角）| `123` | 400 格式错误 |
 * | `१२३`（天城文）| `123` | 400 格式错误 |
 *
 * 这不是「用户真的会这么填」，而是**同一请求两端必须同结果**：这仓的对拍判据是
 * 「回一样的业务码与文案」，一处 Unicode 输入就能让整条端点红。
 *
 * 表由 `Character.digit(cp, 10)` 在 JDK 21 上枚举生成（`/tmp/jdig/Dig.java`），
 * 不是手抄。每段都是从 0 起、连续 10 个码位，所以低码位加数值即得该码位的值。
 *
 * ## 两条边界（实测 `Long.parseLong`，见 `/tmp/jdig/PL.java`）
 *
 * - **补充平面（U+10000 以上）不认**：`Long.parseLong("𝟎")` 抛
 *   `NumberFormatException` —— 因为它按 `char` 逐个调 `digit()`，而补充码位在
 *   UTF-16 里是两个 `char`，各自 `digit()` 都是 -1。所以本表只到 BMP。
 * - 这里**只**解决「哪些码位是数字」，符号、空串、越界仍由调用方判。
 */
const JAVA_DECIMAL_DIGIT_RANGES: readonly (readonly [number, number])[] = [
  [0x0030, 0x0039], [0x0660, 0x0669], [0x06F0, 0x06F9], [0x07C0, 0x07C9],
  [0x0966, 0x096F], [0x09E6, 0x09EF], [0x0A66, 0x0A6F], [0x0AE6, 0x0AEF],
  [0x0B66, 0x0B6F], [0x0BE6, 0x0BEF], [0x0C66, 0x0C6F], [0x0CE6, 0x0CEF],
  [0x0D66, 0x0D6F], [0x0DE6, 0x0DEF], [0x0E50, 0x0E59], [0x0ED0, 0x0ED9],
  [0x0F20, 0x0F29], [0x1040, 0x1049], [0x1090, 0x1099], [0x17E0, 0x17E9],
  [0x1810, 0x1819], [0x1946, 0x194F], [0x19D0, 0x19D9], [0x1A80, 0x1A89],
  [0x1A90, 0x1A99], [0x1B50, 0x1B59], [0x1BB0, 0x1BB9], [0x1C40, 0x1C49],
  [0x1C50, 0x1C59], [0xA620, 0xA629], [0xA8D0, 0xA8D9], [0xA900, 0xA909],
  [0xA9D0, 0xA9D9], [0xA9F0, 0xA9F9], [0xAA50, 0xAA59], [0xABF0, 0xABF9],
  [0xFF10, 0xFF19],
]

/**
 * 单个 UTF-16 码元 → 十进制数码值；`Character.digit(ch, 10)` 的等价物。
 *
 * BMP 之外（即 `Number.parseInt` 拿到的 `char` 落在代理区）一律 `-1`，
 * 与 `Long.parseLong` 实测一致。
 */
export function javaDigitOf(code: number): number {
  for (const [start, end] of JAVA_DECIMAL_DIGIT_RANGES) {
    if (code >= start && code <= end) {
      return code - start
    }
  }
  return -1
}

/** `Integer.MIN_VALUE` / `MAX_VALUE`（`java.lang.Integer`）。 */
export const JAVA_INT_MIN = -2147483648n
export const JAVA_INT_MAX = 2147483647n

/**
 * `String.toIntOrNull()` / `Integer.parseInt` 的等价物：返回 `number`。
 *
 * 与 {@link javaLongOrNullOf} 同一套字符判据（`Integer.parseInt` 也是
 * `Character.digit(ch, 10)`），差别只在 32 位边界 —— 真库实测
 * `?status=٢١٤٧٤٨٣٦٤٨`（U+0662…）在 JVM 上是「越 int32 → 格式错误」而不是
 * 「不是数字 → 格式错误」，两句文案相同但**判据不同**：把 Unicode 数字当非法会
 * 让 `?status=٢`（= 2）这种合法请求变成 400。
 *
 * 返回 `number` 而不是字符串：int32 一定在安全整数范围内。
 */
export function javaIntOrNullOf(value: string): number | null {
  const parsed = javaLongOrNullOf(value)
  if (parsed === null) {
    return null
  }
  const number = BigInt(parsed)
  if (number < JAVA_INT_MIN || number > JAVA_INT_MAX) {
    return null
  }
  return Number(number)
}

/** `Long.MIN_VALUE` / `MAX_VALUE`（`java.lang.Long`）。 */
export const JAVA_LONG_MIN = -9223372036854775808n
export const JAVA_LONG_MAX = 9223372036854775807n

/**
 * `String.toLongOrNull()` / `Long.parseLong` 的**等价物**：返回规范化十进制字符串。
 *
 * `null` 表示 JVM 上会抛 `NumberFormatException`（业务层通常翻成
 * `格式错误` / `标识不合法` 之类）。
 *
 * 与 `BigInt(text)` 的差别不只是 Unicode：`BigInt(' 1')` 是 `1n`（**它 trim**）、
 * `BigInt('')` 是 `0n`、`BigInt('0x10')` 是 `16n` —— 三条在 JVM 上都是异常。
 * 所以这里逐字符走 {@link javaDigitOf}，不用 `BigInt` 做形态判定。
 *
 * 读**码元**而不是码位：`Long.parseLong` 也是按 `char` 走的，于是 `"𝟎"`（U+1D7CE）
 * 在这里与 JVM 一样失败，不会因为 TS 的 `for...of` 按码位迭代而「变宽松」。
 */
export function javaLongOrNullOf(value: string): string | null {
  const length = value.length
  if (length === 0) {
    return null
  }
  let index = 0
  let negative = false
  const first = value.charCodeAt(0)
  if (first === 0x2B || first === 0x2D) {
    // `+` / `-` 只认**一个**，且必须在首位：`Long.parseLong("-+1")` 是异常。
    negative = first === 0x2D
    index = 1
    if (length === 1) {
      return null
    }
  }
  let digits = ''
  for (; index < length; index += 1) {
    const digit = javaDigitOf(value.charCodeAt(index))
    if (digit < 0) {
      return null
    }
    digits += digit
  }
  const parsed = BigInt(digits)
  const signed = negative ? -parsed : parsed
  if (signed < JAVA_LONG_MIN || signed > JAVA_LONG_MAX) {
    return null
  }
  return signed.toString()
}

/** `Double.parseDouble` 认的十进制浮点文本（不含末尾 `d` / `f` 后缀）。 */
const JAVA_DECIMAL_DOUBLE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** `Double.parseDouble` 认的十六进制浮点文本（`p` 指数必需）。 */
const JAVA_HEX_DOUBLE = /^0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?[pP]([+-]?\d+)$/

/**
 * `String.toDoubleOrNull()` / `Double.parseDouble` 的等价物。
 *
 * 返回 `null` 表示 JVM 会抛 `NumberFormatException`。`NaN` 与 `±Infinity`
 * 是**合法结果**而不是解析失败，所以不能用「返回值不是有限数」判断失败。
 *
 * 文本语法按 JDK 21 实测覆盖：
 * - 两侧只去掉 Java `String.trim()` 认的 `<= U+0020` 空白；
 * - 接受前导正负号、`1.`、`.5`、十进制指数、末尾 `d` / `D` / `f` / `F`；
 * - 接受大小写敏感的 `NaN` / `Infinity` 以及十六进制浮点 `0x1.8p1`；
 * - 拒绝 `0x10`（没有 `p` 指数）、`010` 按十进制、下划线、逗号和大小写错误的特例。
 *
 * 十六进制尾数先走 `BigInt` 精确累积，再乘二次幂。常见边界与 JDK 对齐；
 * 极端中间舍入没有用全量随机样本证明，调用方不应把它当成 IEEE-754 形式化证明。
 */
export function javaDoubleOrNullOf(value: string): number | null {
  const text = javaParseableTrim(value)
  if (text.length === 0) {
    return null
  }
  const negative = text.startsWith('-')
  const unsignedWithSign = text.startsWith('+') || negative ? text.slice(1) : text
  if (unsignedWithSign === 'NaN') {
    return Number.NaN
  }
  if (unsignedWithSign === 'Infinity') {
    return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY
  }
  const unsigned = /[dDfF]$/.test(unsignedWithSign)
    ? unsignedWithSign.slice(0, -1)
    : unsignedWithSign
  if (unsigned.length === 0) {
    return null
  }
  if (unsigned === 'NaN' || unsigned === 'Infinity') {
    return null
  }
  const signed = negative ? `-${unsigned}` : unsigned
  if (JAVA_DECIMAL_DOUBLE.test(unsigned)) {
    return Number(signed)
  }
  const hex = JAVA_HEX_DOUBLE.exec(unsigned)
  if (hex === null) {
    return null
  }
  const whole = hex[1] ?? ''
  const fraction = hex[2] ?? ''
  if (whole.length === 0 && fraction.length === 0) {
    return null
  }
  const significand = BigInt(`0x${whole}${fraction}`)
  if (significand === 0n) {
    return negative ? -0 : 0
  }
  const exponent = BigInt(hex[3] ?? '0') - BigInt(fraction.length * 4)
  const magnitude = doubleFromHexParts(significand, exponent)
  return negative ? -magnitude : magnitude
}

/** 十六进制尾数 + 二进制指数 → 最近舍入的 double；尾数用 BigInt 保留全部精度。 */
function doubleFromHexParts(significand: bigint, exponent: bigint): number {
  const bitLength = significand.toString(2).length
  const floorExponent = exponent + BigInt(bitLength - 1)
  if (floorExponent > 1023n) {
    return Number.POSITIVE_INFINITY
  }
  if (floorExponent < -1075n) {
    return 0
  }
  if (floorExponent < -1022n) {
    const targetExponent = exponent + 1074n
    const rounded = targetExponent >= 0n
      ? significand << targetExponent
      : roundedShiftRight(significand, -targetExponent)
    if (rounded === 0n) {
      return 0
    }
    const boundary = 1n << 52n
    if (rounded >= boundary) {
      return Number(boundary) * 2 ** -1074
    }
    return Number(rounded) * 2 ** -1074
  }
  const shift = BigInt(bitLength - 53)
  let rounded = roundedShiftRight(significand, shift)
  let roundedExponent = exponent + shift
  const overflowBoundary = 1n << 53n
  if (rounded >= overflowBoundary) {
    rounded >>= 1n
    roundedExponent += 1n
  }
  if (roundedExponent + 52n > 1023n) {
    return Number.POSITIVE_INFINITY
  }
  return Number(rounded) * 2 ** Number(roundedExponent)
}

/** BigInt 右移并做 round-to-nearest-even；负数表示左移。 */
function roundedShiftRight(value: bigint, shift: bigint): bigint {
  if (shift <= 0n) {
    return value << -shift
  }
  const quotient = value >> shift
  const remainder = value - (quotient << shift)
  if (remainder === 0n) {
    return quotient
  }
  const half = 1n << (shift - 1n)
  if (remainder > half || (remainder === half && (quotient & 1n) === 1n)) {
    return quotient + 1n
  }
  return quotient
}

/** Java `String.trim()`：只去掉码位 `<= U+0020` 的首尾字符。 */
function javaParseableTrim(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) <= 0x20) {
    start += 1
  }
  while (end > start && value.charCodeAt(end - 1) <= 0x20) {
    end -= 1
  }
  return value.slice(start, end)
}
