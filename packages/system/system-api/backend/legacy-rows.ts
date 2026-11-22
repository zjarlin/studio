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
