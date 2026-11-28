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

/**
 * 复刻 Java `HashSet<Long>` 的**遍历顺序**（Jimmer 用 `HashSet` 存 `Set<Long>`，
 * 序列化时按它的迭代序写出）。
 *
 * `HashSet` 是「数组 + 链表」的开链哈希：容量 16 起、装载因子 0.75，
 * 元素落在 `spread(hash) & (capacity - 1)` 这个桶里，遍历时**按桶号升序、桶内按插入序**。
 * `Long.hashCode()` 是 `(int)(value ^ (value >>> 32))`。
 *
 * ## 桶号要**再过一次** `HashMap.hash()` 的位扩散
 *
 * 这是本节最早的实现漏掉的一步，症状只有大编号才看得见：`HashMap.hash(h)` 是
 * `h ^ (h >>> 16)`（无符号右移），它把高 16 位折回低位。漏掉它时，只要编号的
 * 哈希高 16 位非零、且低 16 位相同（或者哈希小于容量），桶号就会算错。
 *
 * 两条实测（JVM `:48095`，`/system/permission/assign-role-data-scope` 后读
 * `data_scope_dept_ids::text`）：
 *
 * | 提交 | 落库 |
 * | --- | --- |
 * | `[9000000000020, 9000000000021]` | `[9000000000020, 9000000000021]` |
 * | `[65537, 131073, 1]` | `[65537, 1, 131073]` |
 * | `[70000, 70001, 70002, 70003]` | `[70001, 70000, 70003, 70002]` |
 *
 * 第一条：两个哈希是 `2043516987` / `2043516986`（只差最低位），不做扩散时
 * 容量 16 下低 4 位是 `11` / `10`，顺序会反过来；扩散后是 `54` / `55`，与 JVM 一致。
 * 第二条同理：`65537` 与 `1` 的低位相同，不扩散就无法把 `1` 摆在中间。
 *
 * 前六条（`[100,112]` 到 `[1,2,3,17,null]`）在两种算法下结果相同 —— 正因为如此，
 * 这个缺陷在被大编号撞到之前一直没被发现。
 *
 * 为什么值得照抄：`role 155` 的 8 个编号在真库里就是 `["112","100",…]` 这个
 * 非升序，前端把它直接渲染成多选框的选中值，对拍按字节比。写成升序会让
 * 「保存一次数据权限」在两端产生不同的库内容 —— 而这在页面上看不出来。
 *
 * 元素数超过 `capacity * 0.75` 时扩容（翻倍并重排所有元素），最多到 `1 << 30`。
 *
 * ## `null` 元素的哈希是 0
 *
 * `HashSet` 允许一个 `null`，它的桶号按 `0` 算（`HashMap.hash(null) = 0`）。
 * 实测（`wp50-B`）：`[null,100,112]` → `[null,'112','100']`（`null` 在 0 号桶、
 * 最先）、`[16,0,null]` → `['16','0',null]`（`0` 的哈希是 0，也在 0 号桶，
 * 但比 `null` 后插入，所以排它后面）。这两条一起证明「null 与 0 同桶、桶内按插入序」。
 */
export function javaHashSetOrder(
  values: readonly (string | null)[],
): readonly (string | null)[] {
  /** 去重但保留首次出现的位置（`HashSet.add` 对重复元素不改变结构）。 */
  const unique: (bigint | null)[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const parsed = value === null ? null : BigInt(value)
    const key = parsed === null ? '\u0000null' : parsed.toString()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(parsed)
    }
  }
  let capacity = 16
  // `HashMap` 的扩容条件：`size > capacity * 0.75`（且已有冲突才真的翻倍）。
  // 这里不模拟「无冲突不扩容」那条优化：它只在 `size == 12` 且无冲突时省一次
  // 翻倍，而那次翻倍**不改变**遍历序（桶号会重排但相对顺序不变），所以省掉安全。
  while (unique.length > capacity * 0.75 && capacity < 1 << 30) {
    capacity <<= 1
  }
  const buckets = new Map<number, (bigint | null)[]>()
  for (const value of unique) {
    // `null` 的桶号是 0（`HashMap.hash(null) === 0`）。
    const index = value === null ? 0 : (spreadHash(longHashCode(value)) & (capacity - 1)) >>> 0
    const bucket = buckets.get(index)
    if (bucket === undefined) {
      buckets.set(index, [value])
    } else {
      bucket.push(value)
    }
  }
  const ordered: (string | null)[] = []
  for (const index of [...buckets.keys()].sort((left, right) => left - right)) {
    for (const value of buckets.get(index)!) {
      ordered.push(value === null ? null : value.toString())
    }
  }
  return ordered
}

/**
 * Java `Long.hashCode()`：`(int)(value ^ (value >>> 32))`。
 *
 * `>>> 32` 是**逻辑**右移（高 32 位补零），负数的低 32 位因此保持不变 ——
 * 所以 `-1` 的哈希是 `0xFFFFFFFF`（有符号 `-1`），桶号是 `capacity - 1`。
 * 实测 `[-1, 1]` 的落库序是 `["-1","1"]`（`-1` 在最后一个桶，但只有两个元素时
 * 它就是最后），与这条算法一致。
 */
function longHashCode(value: bigint): number {
  const low = Number(BigInt.asUintN(32, value))
  const high = Number(BigInt.asUintN(32, value >> 32n))
  // `| 0` 把结果收成有符号 32 位，与 Java 的 `(int)` 强转一致。
  return (low ^ high) | 0
}

/**
 * Java `HashMap.hash(Object)` 的位扩散：`h ^ (h >>> 16)`。
 *
 * `>>> 16` 是**逻辑**右移，所以要先按 32 位无符号解释再异或（`h >> 16` 在 JS 里
 * 对负数是**算术**右移，会把符号位带下来，结果多出一堆 1）。返回值仍是 32 位
 * 无符号整数 —— 调用方还要 `& (capacity - 1)`，那一步才决定桶号。
 *
 * JDK 8 起 `HashMap` 用这一层把高位的差异折回低位：容量是 2 的幂时，`& (cap-1)`
 * 只看低几位，而 `Long` 的哈希在高 32 位被折叠进低 32 位之后，差异常常落在
 * 高 16 位（`9000000000020` 与 `9000000000021` 就是一对）。少了这一层，
 * 「差 1 的两个大编号」会被放进两个不相邻的桶。
 */
function spreadHash(hash: number): number {
  const unsigned = hash >>> 0
  return (unsigned ^ (unsigned >>> 16)) >>> 0
}
