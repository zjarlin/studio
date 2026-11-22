/**
 * 方言归一：把「驱动交回来的原始值」变成协议要的 JSON 形状。
 *
 * 这些函数**只做归一的最后一段**。编号的精确性在 SQL 层已经解决（`CAST(... AS TEXT)`，
 * 见 `column.ts`），这里处理的是其余三类在两种方言上形状不同的值：
 *
 * | 列类型 | sql.js | PostgreSQL | 归一目标 |
 * | --- | --- | --- | --- |
 * | `bigint`（已 CAST） | `string` | `string` | 十进制字符串，原样 |
 * | `numeric` | `number` | `string` `"1.50"` | 十进制字符串（保留标度） |
 * | `boolean` | `0` / `1` | `true` / `false` | `boolean` |
 * | `timestamp` | `'2026-11-24 10:00:00'` 文本 | `Date`（按本地时区解释字面量） | `yyyy-MM-dd HH:mm:ss` |
 * | `date` | `'2026-01-02'` 文本 | `Date`（`00:00:00` 本地） | `yyyy-MM-dd` |
 *
 * **为什么不给「按列声明 `definedIn` 的 `transformer`」了事**：`transformer` 只在
 * 实体的 `find()` / `save()` 路径上跑，而本仓的读侧一律走 `QueryBuilder.getRawOne()`
 * 的 CAST 投影（那是唯一能保住 19 位编号的路径，原因见 `column.ts`）。两条路径各有
 * 各的形状，收在一处只会让「哪种情况跑 transformer」变成要看源码才知道的事。
 * 所以：**读一律 raw + 这里归一；写一律显式给值**。
 */

/** 十进制字符串；`null`/`undefined` 保持 `null`（由调用方决定省略键还是写 null）。 */
export function longText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "string") {
    return value
  }
  if (typeof value === "number") {
    // 走到这里说明 SQL 层忘了 CAST：报错比静默舍入好，后者会让「查不到刚写的那行」。
    if (!Number.isSafeInteger(value)) {
      throw new Error("entity-model: 编号超出安全整数范围，读取路径必须用 CAST(... AS TEXT)")
    }
    return String(value)
  }
  if (typeof value === "bigint") {
    return value.toString()
  }
  return String(value)
}

/**
 * `numeric` / `decimal` → 十进制字符串，**保留数据库给的标度**。
 *
 * 不在这里做 `canonicalDecimal()` 那种规范化：runtime-crud 需要的是「可比较的
 * 规范形」，而系统域的字典/参数读侧根本没用到 `numeric`。两件事分给两处，
 * 免得「谁都能改数字格式」。
 */
export function decimalText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "number") {
    return String(value)
  }
  return String(value)
}

/** `boolean`：PostgreSQL 给布尔，sql.js 给 `0`/`1`（也接受 `'t'`/`'true'`，历史夹具里有）。 */
export function boolOf(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value
  }
  if (typeof value === "number") {
    return value !== 0
  }
  if (value === null || value === undefined) {
    return false
  }
  const text = String(value).trim().toLowerCase()
  return text === "t" || text === "true" || text === "1"
}

/** `boolean` 的可空版：`null` 键留在 SQL 里是 NULL，不该被读成 `false`。 */
export function boolOrNull(value: unknown): boolean | null {
  if (value === null || value === undefined) {
    return null
  }
  return boolOf(value)
}

/** `Int` → number；`null` 保持 `null`。 */
export function intOf(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "number") {
    return Math.trunc(value)
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/** 非空文本列：`null` 兜底成空串，避免整个列表因为一行脏数据 500。 */
export function textOf(value: unknown): string {
  if (value === null || value === undefined) {
    return ""
  }
  return String(value)
}

/** 可空文本：`null`/`undefined` 都是 `null`。 */
export function optionalText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  return String(value)
}

function pad(part: number): string {
  return String(part).padStart(2, "0")
}

/**
 * `timestamp` → `yyyy-MM-dd HH:mm:ss`（平台 Jackson 的 pattern）。
 *
 * PostgreSQL 的 `timestamp without time zone` 被 `pg` 解析成 `Date`：**按本地时区
 * 解释那个字面量**，所以要用本地 getter 取回墙钟时间（用 `toISOString()` 会整体
 * 移动时区偏移，前端「最近更新」列会错位 8 小时）。sql.js 直接给文本，截到秒即可
 * —— JVM 的格式化器不带小数秒，而 sql.js 的 `TIMESTAMP` 可以是带毫秒的文本。
 */
export function dateTimeText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null
    }
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}

/**
 * `date` → `yyyy-MM-dd`。
 *
 * PostgreSQL 的 `date` 也被 `pg` 解析成 `Date`，且是**本地** 00:00 —— 用
 * `toISOString().slice(0, 10)` 在东八区会退一天（`2026-01-02 00:00 +08:00`
 * = `2026-01-01T16:00Z`），`entry_date` 就会整体错一天。所以用本地 getter。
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
 * `jsonb` / `TEXT` 里的 JSON → JS 值；`NULL` 与解析失败都回 `null`。
 *
 * 两种方言交回的形状不同：PostgreSQL 的 `jsonb` 被驱动解析成 JS 值（数组/对象），
 * sql.js 把列存成 TEXT、交回 `"[112,100]"`。**解析失败回 `null` 而不是抛**：
 * 这一列在 sql.js 侧的校验全靠 `json_valid()` 的 CHECK 约束（`lowcode_runtime_contract`
 * 有，`system_role.data_scope_dept_ids` 没有），真库里不该有坏值，但读侧崩掉会让
 * 整个角色列表 500 —— 而调用方能对 `null` 做「键缺失」的处理。
 */
export function jsonOf(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return null
    }
  }
  return value
}

/**
 * `Set<Long>` 形状的 JSON 列（`system_role.data_scope_dept_ids`）→ 十进制字符串数组。
 *
 * 元素可以是 `null`：写侧收到 `[null]` 时 Jackson 会把它收进 `HashSet`、Jimmer 原样
 * 落库成 `[null]`。读回时 JVM 给的是 `[null]` 而**不是** `["null"]`，所以这里
 * 不能对元素做 `String()`（那样前端会去勾一个 id 叫 `null` 的节点）。
 *
 * 与 `deptIdsOf`（`role-read.ts` 里那份）的区别：那份对坏值抛错（它的语义是
 * 「数据权限丢了必须炸」），这份回 `null` —— 供 `null` 与「没有这一列」走同一条路。
 */
export function longSetOf(value: unknown): readonly (string | null)[] | null {
  const parsed = jsonOf(value)
  if (!Array.isArray(parsed)) {
    return null
  }
  return parsed.map((element) =>
    element === null || element === undefined
      ? null
      : typeof element === "number"
        ? String(element)
        : String(element),
  )
}

/**
 * `Set<Long>` → **数字字面量**的 JSON 文本（`[112,100]`，不是 `["112","100"]`）。
 *
 * JVM 的 `@Serialized Set<Long>` 交给 Jackson 序列化成数字数组，`data_scope_dept_ids::text`
 * 在真库里就是 `[112, 100]` 这种形状。存成字符串数组也能被 Jackson 的标量强转读回来，
 * 但任何 `jsonb_typeof(...) = 'number'` 的查询都会漏行，而这一列是**两端共读**的。
 *
 * 为什么手写而不用 `JSON.stringify`：`JSON.stringify([9223372036854775807])` 会输出
 * `[9223372036854776000]` —— JS 的 double 只有 53 位尾数。元素在这里已经是**十进制
 * 字符串**（写侧用 `legacyBodyLong` 规范化过），直接拼进去就是任意精度的数字字面量，
 * PostgreSQL 的 `jsonb` 走 `numeric` 不丢位，sql.js 的 TEXT 原样保存。
 *
 * `null` 元素输出 `null` 字面量：`Set<Long>` 允许一个 `null`（写侧 `[null]` 会原样落库）。
 */
export function longSetLiteralOf(values: readonly (string | number | null)[]): string {
  return `[${values.map((value) => (value === null ? 'null' : String(value))).join(',')}]`
}
