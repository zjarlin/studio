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
