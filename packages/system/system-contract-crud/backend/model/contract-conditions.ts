/**
 * `queryFields` → 条件判据（`grm-db` 的 `TableFilter[]`）。
 *
 * ## 为什么复用 `system-api` 的判据而不自己写
 *
 * 十二个手写模块（部门 / 角色 / 岗位 / 菜单 / 字典 / 参数 / 日志 / 短信…）已经把
 * 「`?param=` 这一通道怎么强转」钉过一遍：`pageNo=abc` 是 `请求参数 pageNo 格式错误`、
 * `?name=%` **不转义通配符**、`?sort=1.0` 是 400。本包若照「直觉」写一份，同一批
 * 请求在 17 个新模块上会给出与那 12 个模块不同的文案 —— 而前端按文案分支。
 *
 * 所以这一层只做**投影**：契约的 `queryFields` 项 → `QueryFilterSpec`，然后交给
 * `parameterFilters()`。三个操作符的落点：
 *
 * | 契约 `operator` | 判据 |
 * | --- | --- |
 * | `EQ` / `LIKE` | 等值 / 大小写不敏感包含（`parameterFilters` 的 `text` / `like`） |
 * | `BETWEEN` / `TIME_RANGE` | 两条独立判据（`gte` 下界、`lte` 上界），两端各自可选 |
 *
 * `BETWEEN` 与 `TIME_RANGE` 的差别只在**上界参数名**：`BETWEEN` 有
 * `endParameterName`（`eventTimeEnd`），`TIME_RANGE` 没有（上界写成
 * `createTime` 的第二个值，或 `createTime[1]`）。两者的取值手法都在
 * `queryDateTimeRange()` 里 —— 那是 `system-api` 已经实测过的一份。
 */

import type { TableFilter } from '@zjarlin/grm-db/backend'
import {
  coerceDateTime,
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

/** `page` / 六别名 / 导出共用的条件输入形状（`?k=v` 展开）。 */
export type Conditions = Readonly<Record<string, readonly string[]>>

/** `URLSearchParams` → {@link Conditions}。重复键保留（判据自己决定取哪个）。 */
export function conditionsOf(query: URLSearchParams): Conditions {
  const result: Record<string, string[]> = {}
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
 * 嵌套路径（`/iot/fault-alarm` 的 `device.name` / `device.deviceKey`）**跳过**：
 * 它们走关联表，需要一个 `exists (select …)` 子查询，而 `TableFilter` 没有那种形状。
 * 跳过之后 `?deviceName=x` 只在 JVM 上过滤、在 TS 上不过滤 —— 这是**已知偏离**，
 * 记在 `migration-ledger.md`（而不是静默按属性名拼一个不存在的列，那会 500）。
 */
export function filtersOf(spec: ContractCrudSpec, conditions: Conditions): readonly TableFilter[] {
  const simple: QueryFilterSpec[] = []
  const ranges: { field: QueryField; start: string | null; end: string | null }[] = []
  for (const field of spec.queryFields) {
    if (field.propertyName.includes('.')) continue
    const target = desiredPropertyOf(spec, field.propertyName)
    if (target === null) continue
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
  const filters: TableFilter[] = [...tableFiltersOf(parameterFilters(conditions, simple))]
  for (const range of ranges) {
    const property = desiredPropertyOf(spec, range.field.propertyName)
    if (property === null) continue
    // 两端**互相独立**：只给下界就是 `>= from`，只给上界就是 `<= to`（实测）。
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
  tenantId: number | null,
): readonly TableFilter[] {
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
 * 取值顺序照抄 `queryDateTimeRange()`：重复键 / `name[]` 优先，其次是
 * `name[0]` / `name[1]`，逗号切分，**最多两个**。
 *
 * `endParameterName` 非空时（`BETWEEN`）上界**只**认那个参数名；实测
 * `/iot/device-event` 的 `?eventTime=a&eventTime=b` 不算区间，认的是
 * `eventTimeEnd`。
 */
function rangeValuesOf(
  field: QueryField,
  conditions: Conditions,
): readonly [string | null, string | null] {
  const end = field.endParameterName
  if (end !== null) {
    return [withinRange(field, conditions), singleDateTime(field, conditions, end)]
  }
  const query = new URLSearchParams()
  for (const [key, values] of Object.entries(conditions)) {
    for (const value of values) query.append(key, value)
  }
  const values = queryDateTimeRange(query, field.parameterName)
  return [values[0] ?? null, values[1] ?? null]
}

/** 单值日期参数（`BETWEEN` 的两端各一个参数名）。 */
function singleDateTime(
  field: QueryField,
  conditions: Conditions,
  errorName: string,
): string | null {
  const first = parameterValues(conditions, field.parameterName)[0]
  if (first === undefined) return null
  return coerceDateTime(first) ?? invalidParameter(errorName)
}

/** `BETWEEN` 的下界：`parameterName` 变成**单值**（不是区间）。 */
function withinRange(field: QueryField, conditions: Conditions): string | null {
  const first = parameterValues(conditions, field.parameterName)[0]
  if (first === undefined) return null
  return coerceDateTime(first) ?? invalidParameter(field.parameterName)
}

/**
 * 契约的类型 → `parameterFilters` 的 `kind`。
 *
 * `date-time` 走 `datetime`（`coerceDateTime`），其余按 `format`：
 * `int32` / `int64` / `boolean` / 无 format 的字符串（`LIKE` 才是 `like`，
 * 其余 `EQ` 是 `text` 等值）。
 */
function kindOf(field: QueryField): QueryFilterSpec['kind'] {
  if (field.operator === 'LIKE') return 'like'
  if (field.format === 'date-time') return 'datetime'
  if (field.format === 'int32') return 'int'
  if (field.format === 'int64') return 'long'
  if (field.type === 'boolean') return 'boolean'
  return 'text'
}

/**
 * 契约属性名 → **有列的那个属性名**；没有列就 `null`。
 *
 * 直接返回契约名是因为 17 个模型的属性名与列名一一对应（驼峰转蛇形）。留这个
 * 单点是为了将来出现「条件指向关联属性」时只有一处要改 —— 它也顺带挡掉了
 * `device.name` 那种嵌套路径（攻击面：拼出一个不存在的列）。
 */
function desiredPropertyOf(spec: ContractCrudSpec, propertyName: string): string | null {
  return spec.columnTypes.has(propertyName) ? propertyName : null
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
 * 对应 `parameterFilters` 的 `text` / `like` / `int` / `long` / `boolean` / `datetime`
 * 六种 `kind`，产出恒为 `equals` 或 `contains`。所以这次转换**不会丢东西**。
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
