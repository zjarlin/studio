/**
 * `POST <base>/list-by-condition` 的**判据层**：请求体里的一个键 → 一条
 * `TableFilter`（或「这一位不过滤」/「这一位是 400」）。
 *
 * ## 为什么这一层必须存在，而且必须逐属性推导
 *
 * `list-by-condition` 的请求体是 Jimmer 的 Draft —— 于是「某个键收什么、拒什么」
 * 完全由**实体属性的 Java 类型**决定，而契约的 `type` / `format` / `arrayItemType`
 * 三位并不足以还原它：
 *
 * | 契约写法 | 库里 | 实际语义 |
 * | --- | --- | --- |
 * | `type: object` | 有 `jsonb` 列（`mailLog.params`） | `LinkedHashMap`：只收对象 / `null` |
 * | `type: object` | 有 `bigint` 列（`updater` / `creator`） | `@ManyToOne`：收对象 / `null`，**不过滤** |
 * | `type: object` | 无列（`device` / `processor`） | 同上（关联） |
 * | `type: object` | 有 `jsonb` 列但类型是 `Object`（`iotDriverBinding.configuration`） | **任意 JSON 都收**、按 `jsonb` 等值过滤 |
 * | `type: array` + `arrayItemType: integer` | 有 `jsonb` 列（`receiveTypes`） | `List<Integer>`：`[]` 命中 0 行、整体 `null` 跳过 |
 * | 同上 | 无列（`sceneRuleIds`） | `List<long>`（**原始类型**）：整体 `null` 是 **400** |
 * | `type: array` + `arrayItemType: object` | 有 `jsonb` 列（`triggers`） | `List<对象>`：整体比较 |
 * | 同上 | 无列（`pushRecipients`） | `List<关联>`：`[]` / `null` 跳过、元素必须是对象 |
 * | `type: integer` + `int64` | 有列，且是 id 视图（`deviceId`） | `@IdView long`：`"null"` / `""` 是 400 |
 * | `type: integer` + `int64` | 有列，不是 id 视图（`protocolId`） | `Long`：`"null"` / `""` 跳过 |
 *
 * 十二种判据全部来自**实测**（1320 次请求，`/tmp/entitykinds.json`），推导规则
 * 逐属性验证过：OAuth2 退役前的 18 个模型的每一个属性（当前受管 17 个），按本节这张表算出来的 `kind` 与实测一致。
 *
 * ## 唯一的例外：`iotDriverBinding.configuration`
 *
 * 它有 `jsonb` 列、契约 `type: object`，但库列对应的 Java 类型是**裸 `Object`**
 * （不是 `LinkedHashMap`，也不是某个实体 Draft）。三条实测：
 *
 * ```
 * {"configuration":{"a":1}}  → 命中 configuration = {"a":1} 的行
 * {"configuration":1}        → 命中 configuration = 1 的行
 * {"configuration":"zz"}     → 命中 configuration = "zz" 的行
 * ```
 *
 * 所以它是「**任意 JSON 的 `jsonb` 等值**」——比 `jsonEquals` 宽一格（后者要求
 * 提交值必须是对象），比 `skip` 窄一格（它会真的过滤）。这一支按模型码 + 属性名
 * 显式点名，不按「有列 + `type: object`」推 —— 推的话会把 `mailLog.params`
 * 一起放宽，而它实测是**只收对象**的（`{"params":1}` 是 400）。
 *
 * ## `%` / `_` **不转义**
 *
 * 字符串判据走 `containsRaw`（`%` 与 `_` 保持通配语义），与 JVM 逐字一致：
 * `{"name":"%"}` 回 48 行（= `name is not null` 的行数）、`{"name":"_zz"}` 回 0 行。
 * 这一条与旧协议手写模块（岗位 / 部门）的 `?name=%` 同源，所以复用
 * `grm-db` 里那个**已经存在**的 `containsRaw`，不新造判据。
 *
 * ## 「不过滤」的四种属性为什么都必须逐个校验形状
 *
 * `updater` / `creator` / `device` / `pushRecipients` 在 JVM 上都不参与 WHERE
 * （Jimmer 的 `supportsEntityCondition` 跳过关联），但**形状错了仍然 400**：
 * `{"updater":1}` / `{"pushRecipients":[true]}` 都是 400。少了形状校验，
 * 「这一位静默不过滤」与「这一位静默被忽略」在代码里长得一样，而前者让
 * 「筛选没生效」变成无声的。
 */

import { platformError } from '@zjarlin/platform-http/shared'
import type { TableFilter } from '@zjarlin/grm-db/backend'
import {
  coerceBoolean,
  coerceDateTime,
  coerceIntegerText,
  invalidParameter,
  jsonArrayLiteral,
  textOf,
} from '@zjarlin/system-api/backend'
import type { ContractCrudSpec, ContractProperty } from './contract-spec.ts'

/**
 * 一个属性在 `list-by-condition` 上的判据种类。
 *
 * 名字刻意与 `system-api` 的 `IgnoredKind` 对齐（`long` / `longlist` /
 * `association` / `associationlist`），只多出本包需要的几种。
 */
export type ContractFilterKind =
  /** `Int`：数字与数字字符串收，其余 400。 */
  | 'int'
  /** `Long`（含 `tenantId` / `userId` / `protocolId`）：`"null"` / `""` 是「没提交」。 */
  | 'long'
  /** `@IdView long`（**原始类型**）：`"null"` / `""` 是 400 而不是跳过。 */
  | 'longStrict'
  /** `LocalDateTime`：**只收**平台格式 / ISO 文本，`bool` / `""` 也是 400。 */
  | 'datetime'
  /** `Boolean`：数字与布尔收，字符串只认 `true` / `false`。 */
  | 'boolean'
  /** `String` 且有列：`containsRaw`（通配符不转义）。 */
  | 'text'
  /** `String` 但没有列（`storedFile.url`）：**完全不过滤**、也不校验形状。 */
  | 'skip'
  /** `LinkedHashMap`（`jsonb`）：只收对象 / `null`，整体等值。 */
  | 'jsonEquals'
  /** 裸 `Object`（`jsonb`）：任意 JSON 都收，整体等值。见文件头的例外一节。 */
  | 'jsonAny'
  /** `List<对象>` 落在 `jsonb` 列上（`triggers` / `actions`）：只收数组，整体等值。 */
  | 'jsonArrayList'
  /** `@ManyToOne`（有列或无列）：只校验形状，**不过滤**。 */
  | 'association'
  /** `List<Integer>` / `List<String>`（`jsonb`）：有序等值，元素各自强转。 */
  | 'jsonArray'
  /** `List<long>`（原始类型、无列）：只校验形状，**不过滤**。整体 `null` 是 400。 */
  | 'longlist'
  /** `List<关联>`（无列）：只校验形状，**不过滤**。 */
  | 'associationlist'

/**
 * 唯一一个「任意 JSON 的 `jsonb` 等值」属性。
 *
 * 键是模型码，值是属性名 —— 写成两层而不是 `Set<'iotDriverBinding.configuration'>`，
 * 是因为 `iotThingBinding.configuration` 长得**一模一样**（同为 `type: object`、
 * 同在 `jsonb` 列上），但它实测是 `LinkedHashMap`（`{"configuration":1}` 是 400）。
 * 用 `模型码 + 属性名` 才能把两者分开。
 */
const CONFIGURATION_ANY_JSON: Readonly<Record<string, string>> = {
  iotDriverBinding: 'configuration',
}

/**
 * 一个属性 → {@link ContractFilterKind}。
 *
 * 判据只有三样输入：契约的 `type` / `format` / `arrayItemType`、库侧有没有这一列、
 * 以及「它是不是某个关联的 id 视图」（契约 `referencePropertyName`）。
 */
export function filterKindOf(spec: ContractCrudSpec, property: ContractProperty): ContractFilterKind {
  const has = spec.columnTypes.has(property.name)
  if (property.type === 'integer') {
    // id 视图是**原始类型** `long`（Jimmer 的 `@IdView`），顶层的
    // `deviceId` / `accountId` / `processorId` 因此对 `"null"` / `""` 报 400，
    // 而 `protocolId`（普通 `Long`）对它们跳过。实测 9 个 id 视图全部如此。
    if (property.format === 'int64' && property.referenceProperty !== null) {
      return 'longStrict'
    }
    return property.format === 'int64' ? 'long' : 'int'
  }
  if (property.type === 'string') {
    if (property.format === 'date-time') return 'datetime'
    return has ? 'text' : 'skip'
  }
  if (property.type === 'boolean') {
    return 'boolean'
  }
  if (property.type === 'object') {
    if (CONFIGURATION_ANY_JSON[spec.modelCode] === property.name) return 'jsonAny'
    if (!has) return 'association'
    // `updater` / `creator` 是 `bigint` 列上的 `@ManyToOne`：有列但不过滤。
    const columnType = (spec.columnTypes.get(property.name) ?? '').toLowerCase()
    if (columnType === 'bigint') return 'association'
    return 'jsonEquals'
  }
  if (property.type === 'array') {
    if (property.arrayItemType === 'object') {
      return has ? 'jsonArrayList' : 'associationlist'
    }
    if (!has) return 'longlist'
    return 'jsonArray'
  }
  // 契约里出现新 `type`：抛而不是猜。猜错的症状是「这一位静默不过滤」，
  // 而它在前端表现为「筛选没生效」，没有报错、没有日志。
  throw new Error(
    `system-contract-crud: ${spec.modelCode}.${property.name} 的契约类型 "${property.type}" `
    + '没有对应的 list-by-condition 判据。请在 contract-filters.ts 里显式接一支。',
  )
}

/** 一个模型的完整判据表（属性名 → kind）。 */
export function filterKindsOf(spec: ContractCrudSpec): ReadonlyMap<string, ContractFilterKind> {
  const kinds = new Map<string, ContractFilterKind>()
  for (const property of spec.properties) {
    kinds.set(property.name, filterKindOf(spec, property))
  }
  return kinds
}

/**
 * 请求体 → 一组 `TableFilter`。
 *
 * 遍历顺序**就是请求体的键序**（`Object.entries`）：两个字段都非法时先报靠前的
 * 那个 —— 与 `system-api` 的 `entityFilters` 同一条实测（`{"status":"abc","sort":"abc"}`
 * 报 `status`，反过来报 `sort`）。
 *
 * 契约里没有的键**静默忽略**（实测 `{"zzzUnknown":1}` 回 200 + 全量）。
 */
export function contractFiltersOf(
  spec: ContractCrudSpec,
  condition: Readonly<Record<string, unknown>>,
): readonly TableFilter[] {
  const filters: TableFilter[] = []
  for (const [name, raw] of Object.entries(condition)) {
    const property = spec.properties.find((item) => item.name === name)
    if (property === undefined) continue
    const filter = filterOf(spec, property, raw)
    if (filter !== undefined) filters.push(filter)
  }
  return filters
}

/**
 * 一个值 → 一条判据；`undefined` = 「提交了但按没提交处理」。
 *
 * 400 的文案分两条通道，与 `system-api` 的 `entityFilters` 一致：
 * 形状错（容器给了标量、标量给了容器）是 `请求参数 <name> 格式错误`；
 * `List<long>` 整体 `null` 是 `请求体格式错误`（Jackson 对**原始类型泛型**
 * 的 `null` 抛的异常 `message` 是 `null`，落到兜底句）。
 */
function filterOf(
  spec: ContractCrudSpec,
  property: ContractProperty,
  raw: unknown,
): TableFilter | undefined {
  const name = property.name
  const kind = filterKindOf(spec, property)
  if (kind === 'skip') return undefined
  if (kind === 'association') {
    // 只校验「能读成对象」：实测 `{"updater":{}}` / `{"updater":{"id":999999999}}`
    // 都回全量（不过滤），而 `{"updater":1}` 是 400。
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) return undefined
    invalidParameter(name)
  }
  if (kind === 'associationlist') {
    // `{"pushRecipients":[]}` / `null` → 跳过；元素必须是对象（`null` 元素放行，
    // 实测 `[null]` 回 200），`[true]` / `[[]]` / `[1]` 是 400。
    if (raw === null) return undefined
    if (!Array.isArray(raw)) invalidParameter(name)
    for (const element of raw) {
      if (element === null) continue
      if (typeof element !== 'object' || Array.isArray(element)) invalidParameter(name)
    }
    return undefined
  }
  if (raw === null) {
    // `longlist` 的整体 `null` 是 400（Jackson 无法把 `null` 映射到 `long`）。
    // 其余 kinds 一律「按没提交处理」。
    if (kind === 'longlist') throw bodyShapeError()
    return undefined
  }
  switch (kind) {
    case 'text': {
      const text = textOf(raw)
      if (text === null) invalidParameter(name)
      // 空串与全空白**不过滤**（Kotlin 的 `isBlank()` 分支），但 `%` / `_` 保留通配。
      if (text.trim().length === 0) return undefined
      return { kind: 'containsRaw', property: name, value: `%${text}%` }
    }
    case 'int':
    case 'long':
    case 'longStrict': {
      const coerced = coerceIntegerText(raw, kind === 'int' ? 32 : 64)
      // 只有 `longStrict`（`@IdView long`）把 `"null"` / `""` 判成 400 ——
      // 那是 Jackson 对**原始类型**的 `FAIL_ON_NULL_FOR_PRIMITIVES`。
      if (coerced.kind === 'absent') {
        if (kind === 'longStrict') invalidParameter(name)
        return undefined
      }
      return {
        kind: 'equals',
        property: name,
        value: coerced.kind === 'value' ? coerced.text : invalidParameter(name),
      }
    }
    case 'boolean': {
      const coerced = coerceBoolean(raw)
      if (coerced.kind === 'absent') return undefined
      return {
        kind: 'equals',
        property: name,
        value: coerced.kind === 'value' ? coerced.value : invalidParameter(name),
      }
    }
    case 'datetime': {
      // `LocalDateTime` 这一位**没有**「跳过」这条路：`""` / `true` / 数字全是 400，
      // 与 `coerceDateTime` 的 ISO / 平台两支对齐（实测 `{"createTime":""}` 是 400）。
      const parsed = coerceDateTime(raw)
      if (parsed === null) invalidParameter(name)
      return { kind: 'equals', property: name, value: parsed }
    }
    case 'jsonEquals': {
      // `LinkedHashMap`：只收对象。`1` / `"x"` / `true` / `[]` 全是 400。
      if (typeof raw !== 'object' || Array.isArray(raw)) invalidParameter(name)
      return { kind: 'jsonEquals', property: name, value: JSON.stringify(raw) }
    }
    case 'jsonAny': {
      // 裸 `Object`：任意 JSON 都收，按 `jsonb` 等值过滤。
      return { kind: 'jsonEquals', property: name, value: JSON.stringify(raw) }
    }
    case 'jsonArrayList': {
      // `List<对象>`：只收数组（元素形状与 JVM 一致地宽松 —— 该模型的
      // `list-by-condition` 在 JVM 上恒 500，台账已记「按意图实现」）。
      if (!Array.isArray(raw)) invalidParameter(name)
      return { kind: 'jsonEquals', property: name, value: JSON.stringify(raw) }
    }
    case 'jsonArray': {
      // `List<Integer>` / `List<String>`：元素按契约的 `arrayItemType` 强转。
      // 归一的唯一实现是 `system-api` 的 `jsonArrayLiteral`（Jackson 怎么读 token、
      // `1.0` 要不要变 `1`），本包不复制第二份。
      const literal = jsonArrayLiteral(raw, name, property.arrayItemType === 'integer' ? 'long' : 'string')
      if (literal === null) return undefined
      return { kind: 'jsonArray', property: name, value: literal }
    }
    case 'longlist': {
      // `List<long>` 落在**没有列**的契约属性上（`sceneRuleIds` / `pushRecipientIds`）：
      // JVM 的 `supportsEntityCondition` 跳过它，于是 `[]` / `[1]` 都回全量。
      // 形状仍然校验：`[null]` / `[true]` / 非数组都是 400。
      if (!Array.isArray(raw)) invalidParameter(name)
      jsonArrayLiteral(raw, name, 'long')
      return undefined
    }
  }
  return undefined
}

/**
 * `请求体格式错误`：`List<long>` 的整体 `null` 走这一句（见 {@link filterOf} 的注释）。
 *
 * 这句文案与写侧那条 {@link LEGACY_BODY_SHAPE_ERROR}（`请求体缺失、格式错误或
 * Content-Type 不受支持`）**不是**同一句：读侧这条通道是 `receiveTextBody` +
 * `readValue`，Jackson 对「`null` 映射到 `long`」抛的异常 `message` 是 `null`，
 * Kotlin 侧落到 `?: "请求体格式错误"` 的兜底句。实测
 * `{"sceneRuleIds":null}` 回的正是这五个字。
 */
function bodyShapeError(): Error {
  return platformError('validation', '请求体格式错误')
}
