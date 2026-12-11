import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 遥测事实 provider：`ThingModelTelemetryFactProvider` 的 TS 对应。
 *
 * 事实来源与 JVM 基线一致：
 * - `iot_node -MODEL-> iot_model_document.document` 的 `properties` 定义；
 * - 装配私有能力 `iot_assembly_state.private_model` 的 `properties` / `events`，
 *   与本体模型同处一个无前缀命名空间；
 * - `iot_node -COMPONENT-> iot_component_instance -MODEL-> iot_model_document`
 *   的组件属性，identifier 前缀为 `<component_key>.<instance_key>`；
 * - `iot_aggregate_latest.identifier` 已观测点位，补上未写入物模型的属性。
 *
 * 事实码统一为 `device.telemetry.<identifier>`；`targets[].properties` 存同样的
 * 事实码，前端按作用对象过滤下拉时不需要再做口径转换。读取失败只降级为空集合
 * 并在 diagnostics 里如实报错，不让 `/catalog` 变成 500。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'
import { jsonTokenText, parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import type { RuleControlCandidate, RuleFactDefinition } from '../../shared/index.ts'
import type { RuleBindings, RuleSql } from '../rule-sql.ts'
import {
  EQUALITY_OPERATORS,
  eventDefinitionsOf,
  eventFactsOf,
  NUMERIC_OPERATORS,
  TELEMETRY_CODE_PREFIX,
  type EventDefinition,
} from './rule-catalog.ts'

type CatalogDb = Pick<Db, 'query' | 'client'>
type Row = Record<string, unknown>

export interface ThingModelFactSnapshot {
  readonly facts: readonly RuleFactDefinition[]
  /** 事件事实：键是事件标识，值是物模型定义；用于本次执行的事实展开。 */
  readonly eventDefinitions: ReadonlyMap<string, EventDefinition>
  /** nodeId → 该节点实际挂载的属性/事件事实码。 */
  readonly propertiesByNode: ReadonlyMap<string, readonly string[]>
  readonly definedPropertyCount: number
  readonly definedEventCount: number
  readonly observedIdentifierCount: number
  /** 私有能力中声明过的属性数量；用于目录诊断，不影响事实去重。 */
  readonly privatePropertyCount?: number
  /** 私有能力中声明过的事件数量；用于目录诊断，不影响事实去重。 */
  readonly privateEventCount?: number
  /** 实际声明了至少一项私有属性或事件的装配行数；空对象与坏 JSON 不计。 */
  readonly privateAssemblyCount?: number
  /** 私有能力读取失败的原因；其余来源仍保留。 */
  readonly privateModelError?: string | null
  /** nodeId → 该节点可写属性 / 可调用方法候选，供规则设备动作下拉联动。 */
  readonly controlsByNode: ReadonlyMap<string, { properties: readonly RuleControlCandidate[]; actions: readonly RuleControlCandidate[] }>
  /** 已观测事件键数量；目录加载器合并历史事件后附加，物模型读取本身不填。 */
  readonly observedEventCount?: number
  /** 历史事件读取失败的原因；物模型读取本身不填，目录加载器附加后据此报诊断。 */
  readonly observedEventError?: string | null
  readonly error: string | null
}

interface DefinedProperty {
  readonly code: string
  readonly name: string
  readonly dataType: RuleFactDefinition['dataType']
  readonly unit?: string
  /** 模型 schema 声明只读；与装配侧 `readOnly !== true → 可写` 同口径。 */
  readonly readOnly?: boolean
}

/** 同一节点的控制候选：键是标识，值是展示名 + 可写标记；Map 去重并保首见顺序。 */
interface RuleControlCandidates {
  readonly properties: Map<string, { name: string; writable: boolean }>
  readonly actions: Map<string, string>
}

const ALLOWED_WINDOWS = ['PT5M', 'PT15M', 'PT1H', 'PT6H', 'P1D']

export async function loadThingModelFacts(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null,
): Promise<ThingModelFactSnapshot> {
  try {
    const tenantBinding = d.bindings()
    const tenantPredicate = tenantClause(tenantBinding, tenantId)

    const modelRows = (namedResultOf<Row>(await db.client().rawSql(
      `SELECT ${d.idColumn('n.id', 'node_id')}, ${d.jsonText('m.document')} AS document `
      + `FROM iot_node n `
      + `JOIN base_node_relation r ON r.from_node_id = n.id AND r.relation = 'MODEL' `
      + `JOIN iot_model_document m ON m.id = r.to_node_id `
      + `WHERE n.archived = FALSE AND ${tenantPredicate('n')}`,
      tenantBinding.bindings,
    ))).rows

    const componentBinding = d.bindings()
    const componentTenant = tenantClause(componentBinding, tenantId)
    const componentRows = (namedResultOf<Row>(await db.client().rawSql(
      `SELECT ${d.idColumn('n.id', 'node_id')}, c.component_key AS component_key, `
      + `c.instance_key AS instance_key, ${d.jsonText('m.document')} AS document `
      + `FROM iot_node n `
      + `JOIN base_node_relation o ON o.from_node_id = n.id AND o.relation = 'COMPONENT' `
      + `JOIN iot_component_instance c ON c.id = o.to_node_id `
      + `JOIN base_node_relation r ON r.from_node_id = c.id AND r.relation = 'MODEL' `
      + `JOIN iot_model_document m ON m.id = r.to_node_id `
      + `WHERE n.archived = FALSE AND ${componentTenant('n')}`,
      componentBinding.bindings,
    ))).rows

    // 私有能力与本体模型同处一个命名空间，必须先于组件前缀收集，但晚于本体模型：
    // 同名键由本体模型优先，避免一次现场微调静默覆盖已发布的物模型定义。
    // 单独 try/catch：旧库尚未加 `private_model` 列时，只降级私有能力，
    // 不能把已经读到的本体模型、组件与观测点位一起丢空。
    let privateRows: readonly Row[] = []
    let privateModelError: string | null = null
    try {
      const privateBinding = d.bindings()
      const privateTenant = tenantClause(privateBinding, tenantId)
      privateRows = (namedResultOf<Row>(await db.client().rawSql(
        `SELECT ${d.idColumn('s.owner_id', 'owner_id')}, `
        + `${d.jsonText('s.private_model')} AS private_model `
        + `FROM iot_assembly_state s `
        + `JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE n.archived = FALSE AND s.private_model IS NOT NULL AND ${privateTenant('n')} `
        + `ORDER BY s.owner_id LIMIT 2000`,
        privateBinding.bindings,
      ))).rows
    } catch (error) {
      privateModelError = error instanceof Error ? error.message : String(error)
    }

    const observedBinding = d.bindings()
    const observedTenant = tenantClause(observedBinding, tenantId)
    const observedRows = (namedResultOf<Row>(await db.client().rawSql(
      `SELECT ${d.idColumn('l.device_node_id', 'device_node_id')}, `
      + `l.identifier AS identifier, ${d.jsonText('l.value')} AS value `
      + `FROM iot_aggregate_latest l `
      + `JOIN iot_node n ON n.id = l.device_node_id `
      + `WHERE ${observedTenant('n')}`,
      observedBinding.bindings,
    ))).rows

    const byCode = new Map<string, RuleFactDefinition>()
    const eventDefinitions = new Map<string, EventDefinition>()
    const properties = new Map<string, Set<string>>()
    const controls = new Map<string, RuleControlCandidates>()
    let definedPropertyCount = 0
    let definedEventCount = 0
    let privatePropertyCount = 0
    let privateEventCount = 0
    let privateAssemblyCount = 0

    const collect = (
      nodeId: string,
      document: unknown,
      prefix: string,
    ): { readonly properties: number; readonly events: number } => {
      const parsed = parseProperties(document, prefix)
      for (const property of parsed) {
        if (!byCode.has(property.code)) byCode.set(property.code, toFact(property))
        addProperty(properties, nodeId, property.code)
        addControlProperty(controls, nodeId, bareIdentifier(property.code), property.name, property.readOnly !== true)
      }
      // 事件定义沿用组件前缀：`motor.main.alarm` 与属性一样按完整标识对齐。
      const definitions = eventDefinitionsOf(document)
      for (const definition of definitions) {
        const key = prefix === '' ? definition.key : `${prefix}.${definition.key}`
        const namespaced = { ...definition, key }
        // 同键时先到者（本体模型）保留定义；私有能力的属性清单也必须按这份生效定义
        // 展开，否则设备会挂上一个目录里不存在的载荷事实码。
        if (!eventDefinitions.has(key)) eventDefinitions.set(key, namespaced)
        const effective = eventDefinitions.get(key)
        if (effective === undefined) continue
        for (const eventFact of eventFactsOf([effective])) addProperty(properties, nodeId, eventFact.code)
      }
      // 方法（物模型 actions）只供规则设备动作下拉选择，不进遥测事实。
      for (const action of parseActions(document, prefix)) {
        addControlAction(controls, nodeId, action.key, action.name)
      }
      return { properties: parsed.length, events: definitions.length }
    }

    for (const row of modelRows) {
      const nodeId = nullableText(row.node_id)
      if (nodeId === null) continue
      const counts = collect(nodeId, row.document, '')
      definedPropertyCount += counts.properties
      definedEventCount += counts.events
    }
    for (const row of privateRows) {
      const nodeId = nullableText(row.owner_id)
      if (nodeId === null) continue
      const counts = collect(nodeId, row.private_model, '')
      if (counts.properties + counts.events > 0) privateAssemblyCount += 1
      privatePropertyCount += counts.properties
      privateEventCount += counts.events
      definedPropertyCount += counts.properties
      definedEventCount += counts.events
    }
    for (const row of componentRows) {
      const nodeId = nullableText(row.node_id)
      const componentKey = nullableText(row.component_key)
      const instanceKey = nullableText(row.instance_key)
      if (nodeId === null || componentKey === null || instanceKey === null) continue
      const counts = collect(nodeId, row.document, `${componentKey}.${instanceKey}`)
      definedPropertyCount += counts.properties
      definedEventCount += counts.events
    }

    for (const row of observedRows) {
      const identifier = nullableText(row.identifier)
      if (identifier === null || identifier === '') continue
      const code = `${TELEMETRY_CODE_PREFIX}${identifier}`
      const nodeId = nullableText(row.device_node_id)
      if (nodeId !== null) addProperty(properties, nodeId, code)
      if (byCode.has(code)) continue
      byCode.set(code, toFact({
        code,
        name: identifier,
        dataType: inferObservedDataType(row.value),
      }))
    }

    return {
      facts: [...byCode.values(), ...eventFactsOf([...eventDefinitions.values()])],
      eventDefinitions,
      propertiesByNode: new Map([...properties].map(([nodeId, codes]) => [nodeId, [...codes]])),
      controlsByNode: new Map([...controls].map(([nodeId, candidate]) => [
        nodeId,
        {
          properties: [...candidate.properties].map(([key, entry]) => ({
            key,
            name: entry.name,
            writable: entry.writable,
          })),
          actions: [...candidate.actions].map(([key, name]) => ({ key, name })),
        },
      ])),
      definedPropertyCount,
      definedEventCount,
      observedIdentifierCount: observedRows.length,
      privatePropertyCount,
      privateEventCount,
      privateAssemblyCount,
      privateModelError,
      error: null,
    }
  } catch (error) {
    return {
      facts: [],
      eventDefinitions: new Map(),
      propertiesByNode: new Map(),
      controlsByNode: new Map(),
      definedPropertyCount: 0,
      definedEventCount: 0,
      observedIdentifierCount: 0,
      privatePropertyCount: 0,
      privateEventCount: 0,
      privateAssemblyCount: 0,
      privateModelError: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** JVM 的 `tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?`，SQLite 同样可用。 */
function tenantClause(b: RuleBindings, tenantId: string | null): (alias: string) => string {
  if (tenantId === null) return (alias) => `${alias}.tenant_id IS NULL`
  if (!/^\d+$/.test(tenantId)) return () => '1 = 0'
  const placeholder = b.add(tenantId)
  return (alias) => `(${alias}.tenant_id IS NULL OR CAST(${alias}.tenant_id AS TEXT) = ${placeholder})`
}

function parseProperties(document: unknown, prefix: string): DefinedProperty[] {
  const parsed = parseJson(document)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const properties = (parsed as Record<string, unknown>).properties
  if (properties === null || typeof properties !== 'object' || Array.isArray(properties)) return []
  const out: DefinedProperty[] = []
  for (const [key, value] of Object.entries(properties as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const spec = value as Record<string, unknown>
    const identifier = prefix === '' ? key : `${prefix}.${key}`
    const legacy = spec['legacy:definition']
    const legacyName = legacy !== null && typeof legacy === 'object' && !Array.isArray(legacy)
      ? (legacy as Record<string, unknown>).name
      : undefined
    const name = nullableText(spec.title) ?? nullableText(legacyName) ?? identifier
    const unit = nullableText(spec.unit)
    out.push({
      code: `${TELEMETRY_CODE_PREFIX}${identifier}`,
      name,
      dataType: typeOf(spec.type),
      ...(unit === null || unit === undefined ? {} : { unit }),
      ...(spec['readOnly'] === true ? { readOnly: true } : {}),
    })
  }
  return out
}

function toFact(property: DefinedProperty): RuleFactDefinition {
  const operators = property.dataType === 'NUMBER' ? NUMERIC_OPERATORS : EQUALITY_OPERATORS
  return {
    code: property.code,
    name: property.name,
    description: `${property.name}（物模型遥测属性）`,
    dataType: property.dataType,
    ...(property.unit === undefined ? {} : { unit: property.unit }),
    sourceType: 'TELEMETRY',
    rootFact: 'device',
    path: property.code.split('.'),
    operators: [...operators],
    aggregatable: property.dataType === 'NUMBER',
    allowedWindows: [...ALLOWED_WINDOWS],
    nullable: true,
    sensitive: false,
    costLevel: 'HIGH',
    enumValues: [],
  }
}

function inferDataType(value: unknown): RuleFactDefinition['dataType'] {
  if (typeof value === 'number') return 'NUMBER'
  if (typeof value === 'boolean') return 'BOOLEAN'
  return 'STRING'
}

/**
 * 已观测点位的原始 JSON 值 → 事实类型。
 *
 * 高精度整数经保真解析后会变成十进制文本（`JSON.rawJSON` 标记不能直接进入执行
 * facts）。若这里只按解析后的 `typeof` 判断，一个未写进物模型的 19 位计数会被
 * 误标成 `STRING`，规则编辑器就不会给出数值算子。原始 token 是数字时才归为
 * `NUMBER`；JSON 字符串仍是 `STRING`。
 */
function inferObservedDataType(value: unknown): RuleFactDefinition['dataType'] {
  if (typeof value === 'string') {
    try {
      const parsed = parseJsonPreservingNumbers(value)
      if (jsonTokenText(parsed) !== undefined) return 'NUMBER'
      return inferDataType(parsed)
    } catch {
      return 'STRING'
    }
  }
  return inferDataType(value)
}

/** 与 JVM `wotType()` 的映射一致：数值类型归一为 NUMBER，文本归一为 STRING。 */
function typeOf(raw: unknown): RuleFactDefinition['dataType'] {
  const type = nullableText(raw)?.trim().toLowerCase()
  if (type === undefined) return 'STRING'
  if (['number', 'double', 'integer', 'float', 'decimal', 'long'].includes(type)) return 'NUMBER'
  if (type === 'boolean') return 'BOOLEAN'
  if (['string', 'text'].includes(type)) return 'STRING'
  return 'STRING'
}

function addProperty(target: Map<string, Set<string>>, nodeId: string, code: string): void {
  const set = target.get(nodeId)
  if (set === undefined) target.set(nodeId, new Set([code]))
  else set.add(code)
}

function addControlProperty(
  controls: Map<string, RuleControlCandidates>,
  nodeId: string,
  key: string,
  name: string,
  writable: boolean,
): void {
  const entry = candidatesOf(controls, nodeId)
  if (!entry.properties.has(key)) entry.properties.set(key, { name, writable })
}

function addControlAction(
  controls: Map<string, RuleControlCandidates>,
  nodeId: string,
  key: string,
  name: string,
): void {
  const entry = candidatesOf(controls, nodeId)
  if (!entry.actions.has(key)) entry.actions.set(key, name)
}

function candidatesOf(controls: Map<string, RuleControlCandidates>, nodeId: string): RuleControlCandidates {
  const existing = controls.get(nodeId)
  if (existing !== undefined) return existing
  const created: RuleControlCandidates = { properties: new Map(), actions: new Map() }
  controls.set(nodeId, created)
  return created
}

/** 遥测事实码剥掉 `device.telemetry.` 前缀，得到物模型裸标识。 */
function bareIdentifier(code: string): string {
  return code.startsWith(TELEMETRY_CODE_PREFIX) ? code.slice(TELEMETRY_CODE_PREFIX.length) : code
}

/** 解析物模型 `actions.<key>`：键是方法标识，标题取 title（回落旧定义名，再回落键）。 */
function parseActions(document: unknown, prefix: string): RuleControlCandidate[] {
  const parsed = parseJson(document)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const actions = (parsed as Record<string, unknown>).actions
  if (actions === null || typeof actions !== 'object' || Array.isArray(actions)) return []
  const out: RuleControlCandidate[] = []
  for (const [key, value] of Object.entries(actions as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const spec = value as Record<string, unknown>
    const legacy = spec['legacy:definition']
    const legacyName = legacy !== null && typeof legacy === 'object' && !Array.isArray(legacy)
      ? (legacy as Record<string, unknown>).name
      : undefined
    const name = nullableText(spec.title) ?? nullableText(legacyName) ?? key
    out.push({ key: prefix === '' ? key : `${prefix}.${key}`, name })
  }
  return out
}

function parseJson(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
