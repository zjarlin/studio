/**
 * `queryFields` → 条件判据（`grm-db` 的 `TableFilter[]`）。
 *
 * ## 为什么复用 `system-api` 的判据而不自己写
 *
 * 十二个手写模块（部门 / 角色 / 岗位 / 菜单 / 字典 / 参数 / 日志 / 短信…）已经把
 * 「`?param=` 这一通道怎么强转」钉过一遍：`pageNo=abc` 是 `请求参数 pageNo 格式错误`、
 * `?name=%` **不转义通配符**、`?sort=1.0` 是 400。本包若照「直觉」写一份，同一批
 * 请求在 18 个新模块上会给出与那 12 个模块不同的文案 —— 而前端按文案分支。
 *
 * 所以这一层只做**投影**：契约的 `queryFields` 项 → `QueryFilterSpec`，然后交给
 * `parameterFilters()`。十四个操作符的落点：
 *
 * | 契约 `operator` | 判据 |
 * | --- | --- |
 * | `EQ` / `LIKE` | 等值 / 大小写不敏感包含（`parameterFilters` 的 `text` / `like`） |
 * | `NE` | 不等值，产出 `notEquals` |
 * | `GT` / `GE` | 数值下界；严格大于用 `gte` + `notEquals` 等价表达 |
 * | `LT` / `LE` | 数值上界；严格小于用 `lte` + `notEquals` 等价表达 |
 * | `IN` | 十进制切分后的集合命中，产出 `oneOf` |
 * | `NOT_IN` | 集合外的值逐个产出 `notEquals`，以 AND 表达 `not in` |
 * | `STARTS_WITH` / `ENDS_WITH` | 原文前后补一个 `%`，保留输入里的通配语义 |
 * | `IS_NOT_NULL` | 非空列转文本后匹配 `%`；SQL NULL 保持 UNKNOWN，不命中 |
 * | `BETWEEN` | 两端齐备才产出 `gte` 下界与 `lte` 上界，缺一端时整条跳过 |
 * | `TIME_RANGE` | 最多两段，第一个可用值作 `gte`、第二个作 `lte` |
 *
 * `GT` / `GE` / `LT` / `LE` 目前只接受 `int32` / `int64` / `number:double`。JVM 的
 * `convertComparable()` 会把值转成属性类型的 `Comparable`；非数值属性的词法
 * 比较、布尔与枚举的大小比较没有契约证据，因此这里响亮失败，不猜语义。
 *
 * `BETWEEN` / `TIME_RANGE` 只允许 `format: 'date-time'`。契约里的数值与字符串
 * **不能**走区间：`param=1&paramEnd=2` 若被当成日期会抛出「参数格式错误」。
 * 因此这里让契约与投影声明的任何其它组合**立即失败**，不落成静默等值或静默不过滤。
 *
 * 简单值一类的 `kind` 由 SQL 列类型与契约标量共同决定：无 format 字符串是
 * `text`，`LIKE` 是 `like`，`date-time` 是 `datetime`，`int32` / `int64` 是
 * `int` / `long`，布尔是 `boolean`，契约 `number/double` 是 `double`。`double`
 * 走 JVM 查询串的 `toDouble()`（十六进制、`d`/`f` 后缀、`NaN`、`±Infinity`），
 * 与请求体 `list-by-condition` 的 Jackson `double` 是两套输入集合。
 *
 * `BETWEEN` 与 `TIME_RANGE` 的差别只在**上界参数名**：`BETWEEN` 有
 * `endParameterName`（`eventTimeEnd`），`TIME_RANGE` 没有（上界写成
 * `createTime` 的第二个值，或 `createTime[1]`）。两者的取值手法都在
 * `queryDateTimeRange()` 里 —— 那是 `system-api` 已经实测过的一份。
 */

import type { TableFilter } from '@zjarlin/grm-db/backend'
import {
  coerceDateTime,
  convertToDouble,
  convertToInt32,
  convertToInt64,
  convertToStrictBoolean,
  invalidParameter,
  parameterFilters,
  parameterValues,
  queryDateTimeRange,
  type FieldFilter,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import type { ContractCrudSpec, QueryField } from './contract-spec.ts'
import { ASSOCIATION_MODELS, ASSOCIATION_SCOPE } from './declaration.ts'
import { canonicalTenantId } from './tenant-id.ts'

/** `page` / 六别名 / 导出共用的条件输入形状（`?k=v` 展开）。 */
export type Conditions = Readonly<Record<string, readonly string[]>>

/** `URLSearchParams` → {@link Conditions}。重复键保留（判据自己决定取哪个）。 */
export function conditionsOf(query: URLSearchParams): Conditions {
  // 参数名来自客户端；普通对象会让 `__proto__` / `constructor` / `toString`
  // 命中原型链，随后在 `result[key].push(...)` 上产生 500。无原型字典只认自己
  // 写入的键，不改变 `Conditions` 的读取形状与重复键顺序。
  const result = Object.create(null) as Record<string, string[]>
  for (const [key, value] of query) {
    const list = result[key]
    if (list === undefined) result[key] = [value]
    else list.push(value)
  }
  return result
}

/**
 * 契约 `queryFields` → 一组 `TableFilter`。
 *
 * 顺序**就是契约里的声明序**：两个参数都非法时先报靠前的那个（实测
 * `?sort=abc&status=abc` 与反过来都报 `sort`，因为契约里 `sort` 在前）。
 *
 * ## 嵌套路径（`device.name` / `device.deviceKey`）走 `related`
 *
 * 它们不是本表的列，所以拼不出等值条件。JVM 上这两个参数**真的会过滤**
 * （48099 实测：`?deviceName=%25` 回 19 行、`?deviceCode=%25` 回 10 行，
 * 与「关联可见行数」逐个相等），语义是
 * `exists (select 1 … from iot_device where id = 本行.device_id and <该表可见性> and <条件>)`。
 *
 * 所以它们翻成 `TableFilter.related`：「关联目标模型 + 该表的可见性条件 + 目标列」。
 * 表名与列名由 `grm-db` 按描述符解析（本文件不碰方言）。
 *
 * **关联侧的可见性与主表同源**（`ASSOCIATION_SCOPE`，逐表声明）：只加用户给的那一条
 * 会让 `?deviceName=` 变成跨租户探测（拿别的租户的设备名当过滤条件）；
 * 实测这一条必须加上 —— 去掉 `d.tenant_id = 2002` 后 `?deviceName=%25` 从 19 行变 24 行。
 */
export function filtersOf(
  spec: ContractCrudSpec,
  conditions: Conditions,
  tenantId: string | null,
): readonly TableFilter[] {
  tenantId = canonicalTenantId(tenantId)
  const simple: QueryFilterSpec[] = []
  const directFilters: { field: QueryField; property: string }[] = []
  const ranges: { field: QueryField; start: string | null; end: string | null }[] = []
  const nestedFilters: TableFilter[] = []
  for (const field of spec.queryFields) {
    // 操作符白名单先于任何字段路径：嵌套 `device.*` 若声明了新操作符，也必须
    // 响亮失败，不能因为「它不是本表列」就静默跳过。
    assertOperatorSupported(field)
    if (field.propertyName.includes('.')) {
      const nested = nestedFilterOf(spec, field, conditions, tenantId)
      if (nested !== undefined) nestedFilters.push(nested)
      continue
    }
    const target = desiredPropertyOf(spec, field.propertyName)
    if (target === null) continue
    if (isDirectOperator(field.operator)) {
      directFilters.push({ field, property: target })
      continue
    }
    if (field.operator === 'BETWEEN' || field.operator === 'TIME_RANGE') {
      const [start, end] = rangeValuesOf(field, conditions)
      ranges.push({ field, start, end })
      continue
    }
    simple.push({
      parameter: field.parameterName,
      property: target,
      kind: kindOf(field),
      errorName: field.parameterName,
    })
  }
  // 嵌套路径的条件**排在前面**：契约里 `device.*` 两条声明在最末，但 JVM 的
  // `where(...)` 链是按「先简单后嵌套」拼的 —— 顺序不影响结果，只影响 SQL 可读性
  // 与「同一份期望 SQL 能不能逐字对照」，所以照 JVM 那个次序。
  //
  // `like` 这一支要**换形状**（`contains` → `containsRaw`），理由见
  // {@link unescapedLike}。
  const filters: TableFilter[] = [
    ...nestedFilters,
    ...tableFiltersOf(parameterFilters(conditions, simple)).map(unescapedLike),
  ]
  for (const direct of directFilters) {
    filters.push(...directFiltersOf(direct.field, direct.property, conditions))
  }
  for (const range of ranges) {
    const property = desiredPropertyOf(spec, range.field.propertyName)
    if (property === null) continue
    for (const [value, kind] of [[range.start, 'gte'], [range.end, 'lte']] as const) {
      if (value === null) continue
      filters.push({ kind, property, value })
    }
  }
  return filters
}

/**
 * 每一条读请求都**恒有**的两条条件：逻辑删除 + 租户。
 *
 * ## 为什么要单独一个函数，而不是塞进 {@link filtersOf}
 *
 * `filtersOf` 的输入是**请求**（`queryFields` 认哪几个 `?k=v`），这两条的输入是
 * **上下文**（谁在看、看的哪个租户）。两类混在一处之后，「某个模块漏了租户条件」
 * 与「某个模块的 `queryFields` 少一项」在代码里长得一模一样 —— 而前者是越权读。
 * 所以它们是两个函数，调用点必须**两次都调**。
 *
 * ## 顺序：过滤在前、租户在后
 *
 * 与 Kotlin `PersistentCrudOperations.page` 的 `where(...)` 链同序
 * （`buildParameterCondition` → `tenantCondition`）。顺序不影响结果，但影响
 * 「同一份期望 SQL 能不能逐字对照」。
 *
 * ## 租户为 `null` 时**整条不加**
 *
 * 不是 `tenant_id is null`，也不是 `in (…, null)` —— 实测
 * `/iot/protocol?visit-tenant-id=none` 仍回 53 行（那张表也没有租户列）。
 * 未登录上下文（`visitTenantIdOf()` 给 `null`）因此看到的是**全租户**数据，
 * 与 JVM 的 `?: return null` 逐字一致。
 */
export function scopeFiltersOf(
  spec: ContractCrudSpec,
  tenantId: string | null,
): readonly TableFilter[] {
  tenantId = canonicalTenantId(tenantId)
  const filters: TableFilter[] = []
  // `deleted <> 1`（不是 `= 0`，也不是 `is null or <> 1`）：理由见
  // `grm-db` 的 `TableFilter` 注释与 `TABLE_SCOPE` 文件头。
  if (spec.deletedProperty !== null) {
    filters.push({ kind: 'notEquals', property: spec.deletedProperty, value: 1 })
  }
  // 单等值。`String()` 而不是 `number`：19 位租户号在 `number` 里会舍入，
  // 而 `grm-db` 的条件渲染把参数原样绑给库（PG 侧 `$1` 会被推成 `bigint`）。
  if (spec.tenantProperty !== null && tenantId !== null) {
    filters.push({ kind: 'equals', property: spec.tenantProperty, value: String(tenantId) })
  }
  return filters
}

/**
 * 一段区间的两端（已 `coerceDateTime` 成 `yyyy-MM-dd HH:mm:ss`）。
 *
 * ## `TIME_RANGE` 与 `BETWEEN` 是两套取值规则
 *
 * `TIME_RANGE`（无 `endParameterName`）照抄 `queryDateTimeRange()`：重复键 /
 * `name[]` 优先，其次是 `name[0]` / `name[1]`，逗号切分，**最多两个**。
 * 第一个可用值作下界、第二个作上界。只有一个值时只会产出 `gte`；即使查询串
 * 只给了 `name[1]`，Kotlin 的 `mapNotNull` 也会先把它压紧成第一个值。
 *
 * `BETWEEN`（有 `endParameterName`）在 JVM 上是**全有或全无**，依据是
 * `CrudQueryPredicates.hasValue()`：
 *
 * ```kotlin
 * CrudQueryOperator.BETWEEN ->
 *     values(field.parameterName).isNotEmpty() && field.endParameterName?.let(::values).orEmpty().isNotEmpty()
 * ```
 *
 * 任一端缺失时 `hasValue` 为假，整个字段在 `mapNotNull` 里被跳过 —— 连**值格式**
 * 都不校验（实测 `/iot/fault-alarm/page?alarmTime=zzz` 回 200 全量）。
 * 两端都给时上界只认 `endParameterName`，重复键取第一个。
 *
 * 早先的实现把两端当成独立的 `gte` / `lte`，只给下界会把结果收窄成
 * `>= start` —— HTTP 200、无报错、行数悄悄少一半，只有「造三条不同时间的数据再数
 * 行数」才看得出来（见 `contract-page-boundary.test.ts`）。
 */
function rangeValuesOf(
  field: QueryField,
  conditions: Conditions,
): readonly [string | null, string | null] {
  // 区间类的两端都会被 `coerceDateTime()` 强转。契约若是数值区间（或漏了
  // `format: date-time`），继续走会变成「1 不是日期」的 400 —— 那是误导性的
  // 参数错误。本包只实现了时间区间，其它区间必须明确拒绝。
  if (field.format !== 'date-time') {
    throw new Error(
      `system-contract-crud: queryFields 区间操作符 ${field.operator} 只支持 date-time`
      + `（字段 ${field.parameterName}，format=${field.format ?? 'null'}）。`,
    )
  }
  const end = field.endParameterName
  if (end !== null) {
    const start = parameterValues(conditions, field.parameterName)[0]
    const stop = parameterValues(conditions, end)[0]
    // 两端都非空才参与；缺失一侧时整条跳过，不 coerce、不报参数错。
    if (!hasText(start) || !hasText(stop)) return [null, null]
    return [
      coerceDateTime(start) ?? invalidParameter(field.parameterName),
      coerceDateTime(stop) ?? invalidParameter(end),
    ]
  }
  const query = new URLSearchParams()
  for (const [key, values] of Object.entries(conditions)) {
    for (const value of values) query.append(key, value)
  }
  const values = queryDateTimeRange(query, field.parameterName)
  return [values[0] ?? null, values[1] ?? null]
}

/** Kotlin 的 `String::isNotEmpty`：空串算缺失（`BETWEEN` 的可用性判据）。 */
function hasText(value: string | undefined): value is string {
  return value !== undefined && value !== ''
}

/**
 * 只允许合同里已经实现、并且已有实测口径的查询操作符。
 *
 * 不能让未知操作符落到 {@link kindOf} 的默认 `text` 分支：那会把 `GT` / `NE` /
 * `IN` 静默变成 `equals`。请求返回 200、行数不对，且日志里没有任何痕迹。
 */
function assertOperatorSupported(field: QueryField): void {
  switch (field.operator) {
    case 'EQ':
    case 'LIKE':
    case 'GT':
    case 'GE':
    case 'LT':
    case 'LE':
    case 'NE':
    case 'IN':
    case 'NOT_IN':
    case 'STARTS_WITH':
    case 'ENDS_WITH':
    case 'IS_NOT_NULL':
    case 'BETWEEN':
    case 'TIME_RANGE':
      return
    default:
      throw new Error(
        `system-contract-crud: queryFields 操作符 "${field.operator}" 没有对应判据`
        + `（字段 ${field.parameterName}）。`,
      )
  }
}

/** 有独立判据、不经过 `parameterFilters()` 等值投影的操作符。 */
function isDirectOperator(
  operator: string,
): operator is 'GT' | 'GE' | 'LT' | 'LE' | 'NE' | 'IN' | 'NOT_IN'
  | 'STARTS_WITH' | 'ENDS_WITH' | 'IS_NOT_NULL' {
  return isComparisonOperator(operator)
    || operator === 'NE'
    || operator === 'IN'
    || operator === 'NOT_IN'
    || operator === 'STARTS_WITH'
    || operator === 'ENDS_WITH'
    || operator === 'IS_NOT_NULL'
}

/** `NE` / `IN` 与四个比较操作符的统一出口。 */
function directFiltersOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  if (isComparisonOperator(field.operator)) {
    return comparisonFiltersOf(field, property, conditions)
  }
  if (field.operator === 'NE') {
    return notEqualsFilterOf(field, property, conditions)
  }
  if (field.operator === 'IN') {
    return membershipFilterOf(field, property, conditions)
  }
  if (field.operator === 'NOT_IN') {
    return notMembershipFilterOf(field, property, conditions)
  }
  if (field.operator === 'IS_NOT_NULL') {
    return notNullFilterOf(field, property, conditions)
  }
  return textAffixFilterOf(field, property, conditions)
}

/** `NE` 只取首个值，并用与 `EQ` 相同的类型强转后产出 `<>`。 */
function notEqualsFilterOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  const raw = parameterValues(conditions, field.parameterName)[0]
  if (raw === undefined) return []
  return [{ kind: 'notEquals', property, value: scalarValueOf(field, raw) }]
}

/** `IN` 对逗号切分后的每个值做强转；空集合与 Kotlin 一样不产条件。 */
function membershipFilterOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  const rawValues = parameterValues(conditions, field.parameterName)
  if (rawValues.length === 0) return []
  return [{
    kind: 'oneOf',
    property,
    values: rawValues.map((raw) => scalarValueOf(field, raw)),
  }]
}

/**
 * `NOT_IN` 的每个值转成一条 `notEquals`，由渲染层以 AND 组合。
 *
 * 对标量列，`col <> a and col <> b` 与 `col not in (a, b)` 等价，且两种写法都
 * 不会命中 `NULL`。空集合与 Kotlin 的 `takeIf(isNotEmpty)` 一样不产条件。
 */
function notMembershipFilterOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  const rawValues = parameterValues(conditions, field.parameterName)
  return rawValues.map((raw): TableFilter => ({
    kind: 'notEquals',
    property,
    value: scalarValueOf(field, raw),
  }))
}

/**
 * `STARTS_WITH` / `ENDS_WITH` → 已拼好的前后缀模式。
 *
 * Jimmer 的 `LikeMode.START` / `END` 只在缺 `%` 时补另一端，输入里的 `%` 仍是
 * 通配符。这里统一多补一个 `%` 与上游可观测结果相同，`%%` 不会变成字面百分号。
 */
function textAffixFilterOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  if (field.type !== 'string' || field.format !== null) {
    throw new Error(
      `system-contract-crud: queryFields 操作符 ${field.operator} 只支持无 format 的 string`
      + `（字段 ${field.parameterName}，type=${field.type}，format=${field.format ?? 'null'}）。`,
    )
  }
  const raw = parameterValues(conditions, field.parameterName)[0]
  if (raw === undefined) return []
  const value = field.operator === 'STARTS_WITH' ? `${raw}%` : `%${raw}`
  return [{ kind: 'containsRaw', property, value }]
}

/**
 * `IS_NOT_NULL` 只要求参数非空，参数实际值不参与判据。
 *
 * `containsRaw` 会把列转成文本后执行 `LIKE '%' escape '\'`：任何非 NULL 文本都
 * 匹配，包括空串；SQL NULL 参与 LIKE 的结果是 UNKNOWN，不会命中。这个表达式在
 * PostgreSQL 与 SQLite 上语义一致，因此不需要先扩展 `TableFilter`。
 */
function notNullFilterOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  const present = parameterValues(conditions, field.parameterName).length > 0
  return present ? [{ kind: 'containsRaw', property, value: '%' }] : []
}

/** 契约标量 → JVM `convertTo()` 的同口径值；只在 `NE` / `IN` / `NOT_IN` 中使用。 */
function scalarValueOf(field: QueryField, raw: string): unknown {
  switch (kindOf(field)) {
    case 'text':
      return raw
    case 'int':
      return convertToInt32(raw, field.parameterName)
    case 'long':
      return convertToInt64(raw, field.parameterName)
    case 'boolean':
      return convertToStrictBoolean(raw, field.parameterName)
    case 'double':
      return convertToDouble(raw, field.parameterName)
    case 'datetime':
      return coerceDateTime(raw) ?? invalidParameter(field.parameterName)
    case 'like':
    case 'localdate':
      throw new Error(
        `system-contract-crud: queryFields 操作符 ${field.operator} 不支持字段 `
        + `${field.parameterName} 的 ${kindOf(field)} 判据。`,
      )
  }
}

/**
 * `GT` / `GE` / `LT` / `LE` 的数值边界。
 *
 * 无模型的 `TableFilter` 只有 `gte` / `lte` 两种有序判据，没有独立的 `>`。
 * `col < value` 同理用 `col <= value and col <> value`。四个判据在标量全序上
 * 与独立比较符等价，且都不会命中 `NULL`。`int64` 始终保留十进制字符串，
 * 不在构造判据时经过 `Number()`。
 */
function comparisonFiltersOf(
  field: QueryField,
  property: string,
  conditions: Conditions,
): readonly TableFilter[] {
  const raw = parameterValues(conditions, field.parameterName)[0]
  if (raw === undefined) return []
  const value = comparableValueOf(field, raw)
  const lowerSide = field.operator === 'GT' || field.operator === 'GE'
  const bound: TableFilter = { kind: lowerSide ? 'gte' : 'lte', property, value }
  if (field.operator === 'GE' || field.operator === 'LE') return [bound]
  return [bound, { kind: 'notEquals', property, value }]
}

/** 四个数值比较操作符；其余操作符继续走等值、包含或区间分支。 */
function isComparisonOperator(operator: string): operator is 'GT' | 'GE' | 'LT' | 'LE' {
  return operator === 'GT' || operator === 'GE' || operator === 'LT' || operator === 'LE'
}

/** 契约字段 → JVM `convertComparable()` 已覆盖且本包有证据的数值类型。 */
function comparableValueOf(field: QueryField, raw: string): number | string {
  if (field.format === 'int32') return convertToInt32(raw, field.parameterName)
  if (field.format === 'int64') return convertToInt64(raw, field.parameterName)
  if (field.type === 'number' && field.format === 'double') {
    return convertToDouble(raw, field.parameterName)
  }
  throw new Error(
    `system-contract-crud: queryFields 比较操作符 ${field.operator} 只支持 int32 / int64 / number:double`
    + `（字段 ${field.parameterName}，type=${field.type}，format=${field.format ?? 'null'}）。`,
  )
}

/**
 * 契约的类型 → `parameterFilters` 的 `kind`。
 *
 * `date-time` 走 `datetime`（`coerceDateTime`），其余按 `format`：
 * `int32` / `int64` / `boolean` / `number:double` / 无 format 的字符串
 * （`LIKE` 才是 `like`，其余 `EQ` 是 `text` 等值）。
 *
 * `number` 的其它 format 与未知 format 必须抛错：落回 `text` 会让
 * `?confidence=0.5` 拿字符串去比 `double precision` 列，两种方言各自给出一套
 * 隐式转换结果，HTTP 仍是 200。
 */
function kindOf(field: QueryField): QueryFilterSpec['kind'] {
  if (field.operator === 'LIKE') return 'like'
  if (field.format === 'date-time') return 'datetime'
  if (field.format === 'int32') return 'int'
  if (field.format === 'int64') return 'long'
  if (field.type === 'boolean') return 'boolean'
  if (field.type === 'number') {
    if (field.format === 'double') return 'double'
    throw new Error(
      `system-contract-crud: 查询字段 ${field.parameterName} 的契约类型 number`
      + `（format=${field.format ?? 'null'}）没有对应的 queryFields 判据。`,
    )
  }
  return 'text'
}

/**
 * 契约属性名 → **有列的那个属性名**；没有列就 `null`。
 *
 * 直接返回契约名是因为 18 个模型的属性名与列名一一对应（驼峰转蛇形）。留这个
 * 单点是为了将来出现「条件指向关联属性」时只有一处要改 —— 它也顺带挡掉了
 * `device.name` 那种嵌套路径（攻击面：拼出一个不存在的列）。
 */
function desiredPropertyOf(spec: ContractCrudSpec, propertyName: string): string | null {
  return spec.columnTypes.has(propertyName) ? propertyName : null
}

/**
 * 嵌套 `queryFields`（`device.name`）→ 一条 `related` 条件。
 *
 * 三件事都在这里定：
 *
 * | 问题 | 答法 |
 * | --- | --- |
 * | `device` 去查哪张表 | 契约 `deviceId.referenceTargetModelCode = 'iotDevice'` → `ASSOCIATION_MODELS` |
 * | 本表拿哪一列去关联 | 挂 `referencePropertyName = 'device'` 的那个属性（`deviceId`） |
 * | 关联表自己要不要可见性 | `ASSOCIATION_SCOPE`，与读侧投影同一份 |
 *
 * ## 为什么关联列名从 `deviceId` 上读，而不是把 `device` 拼成 `device_id`
 *
 * 「`device` → `iotDevice`」按名字猜在这 18 个模型里恰好都对，但
 * `processor` → `systemUser`、`connectionBindingId` → 无目标这两条猜不出来
 * （`contract-spec.ts` 的 `referenceTarget` 注释记着同一条）。所以走契约的
 * 那两位显式字段，与本包读侧投影用的是**同一份**来源。
 *
 * ## 关联表不在这 11 张视图里的情形：显式跳过
 *
 * `ASSOCIATION_MODELS` 只有读侧真会投影的那 11 张。别的关联目标（例如某个模型
 * 指向 `iotProduct`）没有登记描述符，`grm-db` 到渲染期才会报「没有对应的描述符」——
 * 那是一条 500，而不是「这个参数不支持」。所以这里先查一次表，
 * 查不到就**不生成条件**（等同「这一位不过滤」），并保持与 JVM 对齐的判据：
 * 目前只有 `iotFaultAlarm` 有嵌套 `queryFields`，它的目标 `iotDevice` 在表里。
 */
function nestedFilterOf(
  spec: ContractCrudSpec,
  field: QueryField,
  conditions: Conditions,
  tenantId: string | null,
): TableFilter | undefined {
  const [relationProperty, relatedProperty] = field.propertyName.split('.', 2)
  if (relationProperty === undefined || relatedProperty === undefined) return undefined
  // 关联目标与承载外键的属性都从契约读（理由见本函数的文档注释）。
  const targetModelName = spec.referenceTargets.get(relationProperty)
  if (targetModelName === undefined) return undefined
  const relationModel = ASSOCIATION_MODELS[targetModelName as keyof typeof ASSOCIATION_MODELS]
  if (relationModel === undefined) return undefined
  const foreignKey = foreignKeyOf(spec, relationProperty)
  if (foreignKey === null) return undefined

  /**
   * 参数强转**复用主表那一支**：把同一个 `QueryFilterSpec` 交给
   * `parameterFilters()`，只是 `property` 换成关联表的属性名。
   *
   * 这样 `?deviceName=` 与 `?name=` 在「空串跳过」「`%` 不转义」「类型错报什么文案」
   * 上逐字同源 —— 自己写一遍 `text()` 分支的话，两条通道的判据就会各走各的，
   * 而症状是「同一个参数名在两个端点上给出不同行数」，没有报错。
   */
  /**
   * `LIKE` 这一支要换掉 `contains` 的形状。
   *
   * `parameterFilters()` 对 `kind: 'like'` 交的是 `contains`（**转义** `%` / `_`），
   * 那是给旧协议手写模块准备的（用户输入里的 `%` 是字面量）。而契约驱动的
   * `queryFields` 实测**不转义**：JVM `?deviceName=%25` 回 19 行
   * （= 关联可见且 `name is not null` 的行数），`?deviceName=_ev` 回 8 行
   * （`_` 当单字符通配）。同一族的主表条件（`filtersOf` 的简单支）也走
   * `contains`，但那一支的错误已经存在且是**另一件事**（记在台账里）——
   * 这里只把嵌套这一支按实测口径做对，不顺手改主表那一支。
   */
  const narrowed = isDirectOperator(field.operator)
    ? directFiltersOf(field, relatedProperty, conditions)
    : tableFiltersOf(parameterFilters(conditions, [{
      parameter: field.parameterName,
      property: relatedProperty,
      kind: kindOf(field),
      errorName: field.parameterName,
    }])).map((filter) => filter.kind === 'contains'
      ? { kind: 'containsRaw' as const, property: filter.property, value: `%${filter.value}%` }
      : filter)
  if (narrowed.length === 0) return undefined
  const scope = ASSOCIATION_SCOPE[relationModel]
  const scoped: TableFilter[] = []
  // 关联侧的可见性与读侧投影**同一份**口径（`ASSOCIATION_SCOPE`，逐表声明）。
  // 缺这一层时 `?deviceName=` 会拿别的租户 / 已删设备的名称当过滤条件。
  if (scope !== undefined && scope.deleted !== null) {
    scoped.push({ kind: 'notEquals', property: scope.deleted, value: 1 })
  }
  if (scope !== undefined && scope.tenant !== null && tenantId !== null) {
    scoped.push({ kind: 'equals', property: scope.tenant, value: String(tenantId) })
  }
  return {
    kind: 'related',
    property: foreignKey,
    relation: { model: relationModel, conditions: [...narrowed, ...scoped], targetProperty: 'id' },
  }
}

/**
 * 把 `parameterFilters()` 交的 `contains` 换成 `containsRaw`。
 *
 * ## 为什么要换：契约驱动 CRUD 的 `?param=` **不转义通配符**
 *
 * `contains`（`table-filter.ts`）会把用户输入里的 `%` / `_` 转义成字面量，
 * 那是给**旧协议手写模块**准备的判据（`?name=%` 在岗部门那些模块上确实是字面量）。
 * 而契约驱动的那批模型在 JVM 上**不转义**（OAuth2 退役前为 18 个） —— 逐条实测（48099，同库）：
 *
 * | 请求 | JVM | `contains`（转义）会给出 |
 * | --- | --- | --- |
 * | `/iot/protocol?name=%` | **30**（= `name is not null` 的行数） | 0 |
 * | `/iot/protocol?name=_` | **30** | 0 |
 * | `/iot/fault-alarm?ruleName=%` | **5**（= `rule_name is not null` 的行数） | 0 |
 * | `/iot/fault-alarm?alarmContent=%` | **121** | 0 |
 *
 * 也就是说「筛选没生效」这件事在旧形状下不是变成「不过滤」，而是变成
 * 「恒 0 行」—— 用户看到空列表，没有任何报错。
 *
 * ## 为什么在这里换、不去改 `parameterFilters()`
 *
 * 那个函数由**十二个手写模块**共用，它们的实测判据是「字面量」。改它会一口气
 * 改掉十二个模块的语义，而判据完全不同源。所以只在本包的调用点换形状。
 */
function unescapedLike(filter: TableFilter): TableFilter {
  if (filter.kind !== 'contains') return filter
  return { kind: 'containsRaw', property: filter.property, value: `%${filter.value}%` }
}

/**
 * 契约里「指向 `relationProperty` 这个对象」的外键属性名（`device` → `deviceId`）。
 *
 * 判据是 `referencePropertyName === relationProperty && 有列`：`device` 自己两位都是
 * `null`，指向它的是 `deviceId`（`referenceTargetModelCode: 'iotDevice'` +
 * `referencePropertyName: 'device'`）。没有列的（例如 `categories`）跳过 ——
 * 复合主键关联表上的过滤是另一件事，还没有实测判据。
 */
function foreignKeyOf(spec: ContractCrudSpec, relationProperty: string): string | null {
  for (const property of spec.properties) {
    if (property.referenceProperty !== relationProperty) continue
    if (!spec.columnTypes.has(property.name)) continue
    return property.name
  }
  return null
}

/**
 * 契约类型 → `int32` / `int64` 强转（写侧与导出侧共用）。
 *
 * 导出的一段：与本文件无关但同源 —— 两者都按**契约**（不是库类型）判宽窄。
 */
export const CONTRACT_INT = { int32: convertToInt32, int64: convertToInt64, boolean: convertToStrictBoolean }

/**
 * `system-api` 的 `FieldFilter[]` → `grm-db` 的 `TableFilter[]`。
 *
 * ## 为什么需要一次转换，而不是「两边形状一样，直接传」
 *
 * 两个类型**不是**同一份：`FieldFilter` 有九种 `kind`（多出 `jsonArray` /
 * `notEquals` / `anyContains` / `longset`），`TableFilter` 只有四种
 * （`equals` / `contains` / `gte` / `lte` / `oneOf` —— 那是**无模型**渲染层能表达的全部）。
 *
 * 本包的 `queryFields` 只用到 `EQ` / `LIKE` / `BETWEEN` / `TIME_RANGE` 四个操作符，
 * 对应 `parameterFilters` 的 `text` / `like` / `int` / `long` / `boolean` / `datetime` /
 * `double` 七种 `kind`，产出恒为 `equals` 或 `contains`。所以这次转换**不会丢东西**。
 *
 * ## 为什么是「遇到不认识的 kind 就抛」而不是断言
 *
 * 断言（`as TableFilter[]`）在契约新增一个 `LIKE` 之外的集合操作符时会静默通过，
 * 然后渲染层对着 `jsonArray` 那个分支走到 `filter.value` —— 那是 `undefined`
 * 被当成参数绑进 `where`，症状是「这个条件不生效」而不是报错。抛错把「契约里出现
 * 本包没实现的判据」变成一条点名 kind 的启动/请求期错误。
 */
function tableFiltersOf(filters: readonly FieldFilter[]): readonly TableFilter[] {
  return filters.map((filter): TableFilter => {
    switch (filter.kind) {
      case 'equals':
      case 'contains':
      case 'gte':
      case 'lte':
        return filter
      default:
        throw new Error(
          `system-contract-crud: queryFields 产生了本包不支持的条件判据 "${filter.kind}"。`
          + '无模型的渲染层只认 equals / contains / gte / lte / oneOf —— '
          + '新增操作符时请在 contract-conditions.ts 里显式接一支，不要让它落到默认分支。',
        )
    }
  })
}
