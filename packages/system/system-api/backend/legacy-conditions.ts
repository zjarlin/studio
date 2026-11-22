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
 * | `?query=...`（`queryFields`） | Ktor `convertTo`：只认严格十进制，空段丢弃，重复键取第一个 | `parameterConditions` |
 * | `POST list-by-condition` 请求体 | Jackson：宽松强转、`"null"` 字面量等于没提交、浮点截断 | `entityConditions` |
 *
 * 混淆两者的后果是真实的：`?sort=1.0` 在 JVM 上是 **400**（`convertTo` 不认小数），
 * 而 `{"sort":1.0}` 在请求体里是 **按 1 过滤**（Jackson 截断）。同一篇文章里两个
 * 结论相反，只有实现里分开放才守得住。
 */

import { platformError } from '@zjarlin/platform-http/shared'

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
export function coerceIntegerText(raw: unknown, bits: 32 | 64): IntegerCoercion {
  const min = bits === 32 ? -(2n ** 31n) : -(2n ** 63n)
  const max = bits === 32 ? 2n ** 31n - 1n : 2n ** 63n - 1n
  const bounded = (parsed: bigint): IntegerCoercion =>
    parsed < min || parsed > max ? { kind: 'invalid' } : { kind: 'value', text: parsed.toString() }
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
export function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  return null
}
/**
 * 标量 → `LocalDateTime` 的 SQL 文本。
 *
 * 平台上这个属性有两个反序列化入口，接受的输入集合**不一样**（都实测过）：
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | `2021-01-05 17:03:47` | 平台格式，收 |
 * | `2021-01-05 17:03:47.0` / `.000` | **400**（平台格式的 `DateTimeFormatter` 不带小数） |
 * | `2021-01-05T17:03:47` / `t` 分隔 | ISO，收 |
 * | `2021-01-05T17:03` | ISO 省秒，收（回 0 行，秒按 0 比） |
 * | `2021-01-05T17:03:47.004693` | ISO 带小数，收；最多 9 位，10 位是 400 |
 * | `2021-01-05T17` / `2021-01-05` / 带 `Z`/偏移 | 400 |
 * | 前后空白 | 收（两侧都 `trim`） |
 *
 * 归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]` 再进 SQL：PostgreSQL 会按 `timestamp`
 * 解析，sql.js 按 TEXT 比字符串。**保留小数秒** —— 真库 `update_time` 有
 * `…19:54:00.004693`，实测不带小数就回 0 行。
 *
 * 平台格式那一支用 `[ T]` 也接受小写 `t`：实测 `2021-01-05t17:03:47` 收。
 */
export function coerceDateTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  // 平台格式：`yyyy-MM-dd HH:mm:ss`，长度固定、无小数秒。
  const flat = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(text)
  if (flat !== null) {
    return `${flat[1]} ${flat[2]}`
  }
  // ISO：`T` 分隔、秒可省、小数最多 9 位。
  const iso = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?$/.exec(text)
  if (iso === null) {
    return null
  }
  const seconds = iso[3] ?? '00'
  // 去掉小数里的尾零：`…:47.000` 与 `…:47` 是同一时刻，统一成无小数才好比。
  const fraction = (iso[4] ?? '').replace(/0+$/, '')
  return `${iso[1]} ${iso[2]}:${seconds}${fraction.length === 0 ? '' : `.${fraction}`}`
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
  readonly kind: 'text' | 'int' | 'long' | 'boolean' | 'datetime' | 'longset'
}

/**
 * 提交了也不进 `WHERE` 的键，但形状错了仍然是 400。
 *
 * - `long`：`@IdView` 别名，读成 id-only 关联后被 `supportsEntityCondition()` 跳过；
 * - `longlist`：`List<Long>` 集合，被同一判据跳过，但元素类型仍要校验；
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
      continue
    }
    const scalar = spec.scalars[name]
    if (scalar !== undefined) {
      const predicate = entityScalarPredicate(scalar, name, raw, dialect)
      if (predicate !== null) {
        clauses.push(predicate.sql)
        params[`entity_${name}`] = predicate.value
      }
      continue
    }
    const ignored = spec.ignored[name]
    if (ignored !== undefined) {
      assertIgnoredShape(ignored, name, raw)
    }
  }
  return conditionClauseOf(clauses, params)
}

export function entityScalarPredicate(
  scalar: EntityScalar,
  name: string,
  raw: unknown,
  dialect: string,
): EntityPredicate | null {
  /** 这一条条件的参数名：用属性名，重复属性不会出现（`Object.entries` 的键唯一）。 */
  const parameter = `entity_${name}`
  switch (scalar.kind) {
    case 'text': {
      const text = textOf(raw) ?? invalidParameter(name)
      // `value.isBlank()` 在 Kotlin 侧就是「不参与查询」；空串与全空白都走这支。
      if (text.trim().length === 0) {
        return null
      }
      return { sql: likeClause(scalar.column, dialect, parameter), value: `%${text}%` }
    }
    case 'int':
    case 'long': {
      const coerced = coerceIntegerText(raw, scalar.kind === 'int' ? 32 : 64)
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
    case 'longset': {
      const canonical = canonicalLongSet(raw, name)
      return {
        sql: `${scalar.column} IS NOT NULL AND ${canonicalLongSetSql(scalar.column, dialect)} = :${parameter}`,
        value: canonical,
      }
    }
  }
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
  for (const element of raw) {
    const coerced = coerceIntegerText(element, 64)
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
function assertIgnoredShape(kind: IgnoredKind, name: string, raw: unknown): void {
  if (kind === 'long') {
    // 与参与过滤的整型同一套强转，只是结果被丢掉。
    if (coerceIntegerText(raw, 64).kind !== 'value') {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    return
  }
  if (kind === 'longlist') {
    if (!Array.isArray(raw)) {
      throw platformError('validation', `请求参数 ${name} 格式错误`)
    }
    for (const element of raw) {
      if (element === null) {
        continue
      }
      if (coerceIntegerText(element, 64).kind === 'invalid') {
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
  readonly kind: 'text' | 'int' | 'long' | 'boolean' | 'like'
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

/** `Boolean.toBooleanStrict()`：只认小写 `true` / `false`（`1`、`TRUE` 都是 400）。 */
export function convertToStrictBoolean(value: string, errorName: string): boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  return invalidParameter(errorName)
}

/**
 * `QueryDateTimeRange.kt` 的 `queryDateTimeRange(name)`：`page` 一族的时间区间。
 *
 * 与 {@link coerceDateTime}（JSON 请求体那条 Jackson 路径）是**两条不同规则**，
 * 输入集合不一样，混用会在边界上分叉：
 *
 * | 输入 | 查询串（本函数） | 请求体（{@link coerceDateTime}） |
 * | --- | --- | --- |
 * | `2021-01-05 17:03:48` | 收（平台格式） | 收 |
 * | `2021-01-05T17:03:48` | 收（ISO 回退） | 收 |
 * | `2021-01-05t17:03:48`（小写 t） | **400**（Java 的 `LocalDateTime.parse` 只认大写 T） | 收 |
 * | `2021-01-05 17:03:48.0` | **400**（平台格式不带小数，ISO 也不认空格） | 400 |
 * | `2021-01-05T17:03:48.004693` | 收 | 收 |
 *
 * 取值顺序照抄 Kotlin：
 * 1. `name` 与 `name[]` 的全部取值拼起来，逐个按逗号切、trim、**丢空段**；
 * 2. 上一步全空时，回退到 `name[0]` / `name[1]` 两个下标参数（各自取第一个、trim、非空）；
 * 3. 取前两个，分别解析成起点 / 终点；**元素数不限**（三个值只取前两个）。
 *
 * 重复键**不报错**（`?createTime=a&createTime=b` 就是 `a..b` 区间）—— 与
 * `legacySingleParameter` 的「重复即 400」不是一回事，因为这里是 `getAll` 拼列表。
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
  const repeatedValues = repeated
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
  const values = repeatedValues.length > 0 ? repeatedValues : indexed
  return values.slice(0, 2).map((value) => queryDateTimeOf(value, parameterName))
}

/**
 * 单个时间参数：先试平台格式 `yyyy-MM-dd HH:mm:ss`，再试 ISO。
 *
 * 两条都失败就是 400 `请求参数 <name> 格式错误` —— JVM 的
 * `runCatching{}.recoverCatching{}.getOrElse{ throw ValidationException(…) }`，
 * 中间两层异常的原文（`Text '…' could not be parsed at index 0`）不往前端透。
 *
 * 归一成 `yyyy-MM-dd HH:mm:ss[.ffffff]` 再进 SQL：PostgreSQL 按 `timestamp` 解析，
 * sql.js 是 TEXT 比字符串。**保留小数秒**（`…48.004693` 那条实测只回 2 行，
 * 截掉小数就变成 4 行 —— 它会比 `…48.000000` 大）。
 */
function queryDateTimeOf(value: string, parameterName: string): string {
  const flat = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(value)
  if (flat !== null) {
    return `${flat[1]} ${flat[2]}`
  }
  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?$/.exec(value)
  if (iso === null) {
    return invalidParameter(parameterName)
  }
  // 去掉小数里的尾零：`…:48.000` 与 `…:48` 是同一时刻，统一成无小数才好比。
  const fraction = (iso[4] ?? '').replace(/0+$/, '')
  return `${iso[1]} ${iso[2]}:${iso[3] ?? '00'}${fraction.length === 0 ? '' : `.${fraction}`}`
}
