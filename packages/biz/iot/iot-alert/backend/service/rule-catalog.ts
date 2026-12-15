/**
 * 规则事实/动作目录：`RuleFactCatalog` 的 TS 对应（S3 补全）。
 *
 * JVM 侧由多个 `RuleFactProvider`（ThingModelTelemetryFactProvider 等）在启动期汇总；
 * TS 侧这里只放设备本体静态事实与动作，遥测事实由 `rule-fact-source-loader.ts`
 * 从物模型文档与已观测点位动态补齐，`diagnostics.providers` 按来源如实标注。
 */
import type {
  RuleComparisonOperator,
  RuleFactCatalog,
  RuleFactDefinition,
  RuleFactSourceDefinition,
} from '../../shared/index.ts'
import type { FactCatalogView } from './rule-compiler.ts'
import { jsonTokenText } from '@zjarlin/platform-wire/backend'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'

const ALL: readonly RuleComparisonOperator[] = [
  'EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'IN', 'NOT_IN', 'CONTAINS', 'NOT_CONTAINS', 'IS_NULL', 'IS_NOT_NULL',
]
const NUMERIC: readonly RuleComparisonOperator[] = ['EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL']
// Kotlin `EQUALITY_COMPARISONS`：关系属性不做大小比较。
const EQUALITY: readonly RuleComparisonOperator[] = ['EQ', 'NE', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL']

/**
 * 设备连接状态枚举，与设备列表筛选、`iot_device.device_status` 写侧共用同一口径。
 *
 * `UNKNOWN` 只保留给空值/历史脏值在规则执行侧的归一结果；触发条件下拉不把它列成
 * 可选业务状态，避免编辑器制造第二套状态口径。
 */
const DEVICE_STATUS_ENUM = ['ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL'] as const

function fact(
  code: string,
  name: string,
  dataType: RuleFactDefinition['dataType'],
  sourceType: string,
  rootFact: string,
  operators: readonly RuleComparisonOperator[],
  extra: Partial<RuleFactDefinition> = {},
): RuleFactDefinition {
  return {
    code,
    name,
    description: `${name}（${rootFact} 事实）`,
    dataType,
    sourceType,
    rootFact,
    path: code.split('.'),
    operators: [...operators],
    aggregatable: true,
    allowedWindows: ['PT5M', 'PT15M', 'PT1H', 'PT6H', 'P1D'],
    nullable: true,
    sensitive: false,
    costLevel: sourceType === 'TELEMETRY' ? 'HIGH' : 'LOW',
    enumValues: dataType === 'ENUM' ? [...DEVICE_STATUS_ENUM] : [],
    ...extra,
  }
}

const SOURCES: readonly RuleFactSourceDefinition[] = [
  { code: 'device', name: '设备', description: '设备本体与遥测', rootFact: 'device', itemFactType: 'device', relationPath: [], aggregateAllowed: true },
  { code: 'product', name: '产品', description: '同型号产品聚合', rootFact: 'product', itemFactType: 'device', relationPath: ['product'], aggregateAllowed: true },
]

/**
 * 静态基础事实对齐 JVM `RuleFactCatalog` 中设备本体的事实定义。
 * 不定义 `product.status` 这类没有执行期取值的假事实：产品下设备状态
 * 应通过 `device.status` 配合聚合条件表达。遥测属性一律由
 * `thing-model-telemetry` provider 从物模型文档与已观测点位动态生成。
 */
const FACTS: readonly RuleFactDefinition[] = [
  fact('device.status', '设备状态', 'ENUM', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.code', '设备编码', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.name', '设备名称', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.productId', '产品编号', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
  // 与冻结 Kotlin `RuleFactCatalog.COMMON_FACTS` 同名同路径：这两个字段从设备节点
  // 的 PRODUCT 边读取产品名与产品分类名，用于按产品筛选/聚合规则；执行侧在
  // `loadContexts()` 里填充，空关系写 null，不伪造空字符串。
  fact('device.product.name', '所属产品名称', 'STRING', 'RELATION_PROPERTY', 'device', EQUALITY),
  fact('device.product.category', '所属产品分类', 'STRING', 'RELATION_PROPERTY', 'device', EQUALITY),
]

/** 与 JVM `ThingModelTelemetryFactProvider.CODE_PREFIX` 一致。 */
export const TELEMETRY_CODE_PREFIX = 'device.telemetry.'

/**
 * 事件事实前缀。与遥测分开命名：事件是离散发生，latest 是连续采样，
 * 同一条事件既不能伪装成新采样，也不能让普通 EVENT 规则在事件结束后继续命中。
 */
export const EVENT_CODE_PREFIX = 'device.event.'

export const NUMERIC_OPERATORS: readonly RuleComparisonOperator[] = NUMERIC
export const EQUALITY_OPERATORS = ALL

/**
 * 新建规则只提供两种执行动作（可多选）：
 * - `SHOW_POPUP`：规则命中的瞬间通过告警 WebSocket 向在线用户推一条弹窗；
 * - `CREATE_ALARM`：写入告警库，再交给通知策略按收件人/渠道派发。
 *
 * 其余类型保留在目录里只为历史 DSL 能被编译、回显与删除；编辑器不再让用户新增。
 * 直接把旧类型从 `ACTIONS` 删掉会让存量规则在保存时被 `ACTION_UNSUPPORTED` 拒绝。
 */
const ACTIONS = [
  { type: 'CREATE_ALARM' as const, name: '入告警库', description: '写入告警记录并按通知策略派发', highRisk: false, supportsRepeat: true, parameterSchema: { messageMode: 'string', messageTemplate: 'string', messageScript: 'string', level: 'string' } },
  { type: 'SHOW_POPUP' as const, name: 'WebSocket 弹窗通知', description: '向当前租户在线用户推送实时弹窗，不写告警记录', highRisk: false, supportsRepeat: true, parameterSchema: { messageMode: 'string', messageTemplate: 'string', messageScript: 'string', level: 'string' } },
  // 历史兼容动作：目录保留类型名，规则编辑器只读回显并可删除。
  // 待办工单已于 2026-12-12 退役：类型留在目录里只为存量已发布规则仍能编译
  // （从 `ACTIONS` 删掉会让它们在运行期 `compile()` 时 `ACTION_UNSUPPORTED`），
  // 运行期只回执 `SKIPPED`，编辑器里是只读的「历史动作」。
  { type: 'CREATE_WORK_ORDER' as const, name: '创建工单（已退役）', description: '待办工单已下线，存量规则可编译但不再创建工单', highRisk: false, supportsRepeat: false, parameterSchema: { title: 'string', description: 'string', priority: 'string' } },
  { type: 'DEVICE_ACTION' as const, name: '设备动作（历史兼容）', description: '历史规则仍可编译；新规则不再提供设备下发', highRisk: true, supportsRepeat: false, parameterSchema: { target: 'string', command: 'string', propertyKey: 'string', methodKey: 'string', value: 'any', requireOnline: 'boolean', highRisk: 'boolean', confirmed: 'boolean', startHour: 'number', endHour: 'number' } },
  { type: 'SEND_NOTIFICATION' as const, name: '发送通知（历史兼容）', description: '由通知策略承载，不再单独投递', highRisk: false, supportsRepeat: false, parameterSchema: {} },
]

export function ruleFactCatalog(): RuleFactCatalog {
  return {
    dslVersion: '1.0',
    sources: SOURCES.map((source) => ({ ...source, relationPath: [...source.relationPath] })),
    facts: FACTS.map((item) => ({ ...item, path: [...item.path], operators: [...item.operators], allowedWindows: [...item.allowedWindows], enumValues: [...item.enumValues] })),
    actions: ACTIONS.map((action) => ({ ...action, parameterSchema: { ...action.parameterSchema } })),
    targets: [],
    diagnostics: {
      providerCount: 4,
      commonFactCount: FACTS.length,
      providerFactCount: 0,
      targetCount: 0,
      providers: [
        {
          domain: 'static-baseline',
          sourceCount: SOURCES.length,
          factCount: FACTS.length,
          actionCount: ACTIONS.length,
          targetCount: 0,
          details: { note: 'TS 静态基础事实：设备本体属性与动作；遥测属性由动态 provider 提供' },
        },
        {
          domain: 'thing-model-telemetry',
          sourceCount: 0,
          factCount: 0,
          actionCount: 0,
          targetCount: 0,
          details: { note: '遥测事实来自 iot_model_document 属性与 iot_aggregate_latest 已观测点位' },
        },
        {
          domain: 'asset-graph',
          sourceCount: 0,
          factCount: 0,
          actionCount: 0,
          targetCount: 0,
          details: { note: '作用对象来自 iot_node + iot_product / iot_device 图节点' },
        },
        {
          domain: 'observed-event',
          sourceCount: 0,
          factCount: 0,
          actionCount: 0,
          targetCount: 0,
          details: {
            note: '事件事实来自物模型 events.<key>、装配私有能力 private_model 与已观测 iot_observed_event；'
              + '仅在事件提交后的本次规则执行中有效',
          },
        },
      ],
    },
    templateVariables: [
      { code: 'rootObjectId', label: '对象编号', description: '触发规则的对象 id', scope: 'CONTEXT' },
      { code: 'rootObjectName', label: '对象名称', description: '触发规则的对象名称', scope: 'CONTEXT' },
      { code: 'ruleCode', label: '规则编码', description: '当前规则编码', scope: 'CONTEXT' },
      { code: 'ruleName', label: '规则名称', description: '当前规则名称', scope: 'CONTEXT' },
      { code: 'matchedCount', label: '命中数', description: '聚合窗口内命中对象数', scope: 'AGGREGATE' },
      { code: 'totalCount', label: '总数', description: '聚合窗口内对象总数', scope: 'AGGREGATE' },
      { code: 'matchRatio', label: '命中比例', description: '命中数 / 总数', scope: 'AGGREGATE' },
    ],
  }
}

/** 给 compiler 用的精简视图（避免它依赖 shared 的完整目录类型）。 */
export function compilerCatalogView(): FactCatalogView {
  return factCatalogView(ruleFactCatalog())
}

/** 把动态目录转成 compiler 视图：validate/publish/run 必须带上真实物模型字段。 */
export function factCatalogView(catalog: RuleFactCatalog): FactCatalogView {
  return {
    dslVersion: catalog.dslVersion,
    facts: catalog.facts,
    sources: catalog.sources,
    actions: catalog.actions.map((action) => action.type),
  }
}

/**
 * 事件配置：一份模型文档里 `events.<key>` 的 `data` schema 与标题。
 *
 * 只解析出“这个事件存在、载荷有哪些字段”，用于目录声明与本次执行的事实展开。
 * 真正的写入前校验仍在 `iot-device` 的 `eventDataSchemasOf()`；这里不复制 schema
 * 校验器，避免两个包对同一份物模型给出不同结论。
 */
export interface EventDefinition {
  readonly key: string
  readonly name: string
  readonly dataSchema: Record<string, unknown> | null
}

/** 把一份物模型文档的事件段收成清单；文档或 schema 坏掉时按“没有事件”处理。 */
export function eventDefinitionsOf(document: unknown): readonly EventDefinition[] {
  const root = parseJsonObject(document)
  if (root === null) return []
  const events = root.events
  if (events === null || typeof events !== 'object' || Array.isArray(events)) return []
  const out: EventDefinition[] = []
  for (const [key, value] of Object.entries(events as Record<string, unknown>)) {
    if (key.trim() === '' || value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const spec = value as Record<string, unknown>
    const data = spec.data
    const dataSchema = data !== null && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : null
    out.push({
      key,
      name: typeof spec.title === 'string' && spec.title.trim() !== '' ? spec.title : key,
      dataSchema,
    })
  }
  return out
}

/** 事件键 → 目录事实。一次事件本身是布尔值，载荷字段从 `data` 属性展开。 */
export function eventFactsOf(definitions: readonly EventDefinition[]): readonly RuleFactDefinition[] {
  const out: RuleFactDefinition[] = []
  for (const definition of definitions) {
    const prefix = `${EVENT_CODE_PREFIX}${definition.key}`
    out.push(fact(prefix, definition.name, 'BOOLEAN', 'EVENT', 'device', ALL, {
      description: `${definition.name}（本次事件发生）`,
      aggregatable: false,
      allowedWindows: [],
      costLevel: 'HIGH',
    }))
    // 点号可出现在物模型字段原名中。独立前缀保留载荷里的 sourceChannel 和 eventMeta.sourceChannel。
    out.push(fact(eventSourceChannelCode(definition.key), '来源主题', 'STRING', 'EVENT', 'device', EQUALITY_OPERATORS, {
      description: `${definition.name}（本次事件的实际来源主题）`,
      aggregatable: false,
      allowedWindows: [],
      costLevel: 'HIGH',
    }))
    if (definition.dataSchema === null) continue
    // 标量 schema 的载荷就是事件值本身（条件事件在上升沿发布工程值）。没有
    // `.value` 事实时，规则只能判断「事件发生了」，不能写「本次读数 > 100」——
    // 而这正是条件事件最有用的用法。字段名固定为 `value`，与对象载荷的
    // `.字段` 展开互不冲突：schema 已经决定形状，不会两者同时成立。
    const scalarType = eventScalarType(definition.dataSchema)
    if (scalarType !== null) {
      out.push(fact(`${prefix}.value`, '触发值', scalarType, 'EVENT', 'device',
        scalarType === 'NUMBER' ? NUMERIC_OPERATORS : EQUALITY_OPERATORS, {
          description: `${definition.name}（本次事件触发值）`,
          aggregatable: false,
          allowedWindows: [],
          costLevel: 'HIGH',
        }))
      continue
    }
    for (const [field, fieldSchema] of eventSchemaFields(definition.dataSchema)) {
      const dataType = eventFieldType(fieldSchema)
      out.push(fact(`${prefix}.${field}`, field, dataType, 'EVENT', 'device',
        dataType === 'NUMBER' ? NUMERIC_OPERATORS : EQUALITY_OPERATORS, {
          description: `${definition.name}（本次事件字段 ${field}）`,
          aggregatable: false,
          allowedWindows: [],
          costLevel: 'HIGH',
        }))
    }
  }
  return out
}

/**
 * 把一次已提交事件展开成扁平事实：事件本身为 true，对象载荷按字段展开。
 *
 * 事件载荷可能来自两条保真解析路径：
 * - `parseJsonPreservingNumbers()` 把不能由普通 number 精确表示的 token 包成
 *   `JSON.rawJSON` 标记；
 * - `parseJsonPreservingIntegers()` 保持值为 number，把原文记在父容器的旁表里。
 *
 * 落库侧按原 JSON 语义写出数字，规则侧若把标记当普通对象展开，就会产生
 * `rawJSON` 假字段；若直接使用舍入后的 number，19 位整数又会与库里的值分叉。
 * 这里逐层取回两种原文并统一成十进制文本；普通 number 与字符串保持原形。
 * 顶层容器不整体克隆，保证旁表仍能按「父容器 + 槽位」查到原文。
 */
export function eventFactValues(
  key: string,
  data: unknown,
  sourceChannel?: string | null,
): Record<string, unknown> {
  const base = `${EVENT_CODE_PREFIX}${key}`
  const facts: Record<string, unknown> = { [base]: true }
  // 历史事件可能缺少实际主题。
  if (typeof sourceChannel === 'string' && sourceChannel !== '') {
    facts[eventSourceChannelCode(key)] = sourceChannel
  }
  if (data === null || Array.isArray(data)) return facts
  // `JSON.rawJSON` 标记是原型为 null 的对象，但语义是标量数字。必须在对象展开
  // 之前识别，否则会把内部 `rawJSON` 属性变成一个假字段 `…rawJSON`。
  const token = jsonTokenText(data)
  if (token !== undefined) {
    facts[`${base}.value`] = token
    return facts
  }
  if (typeof data !== 'object') {
    // 标量载荷（条件事件）与对象的区别只在形状：值本身仍要走同一条保真归一，
    // 否则 BigInt 会漏进事实、规则执行记录 `JSON.stringify()` 直接失败。
    // `undefined` 不产生事实：事件确实发生了，但没有可引用的值。
    if (data !== undefined) facts[`${base}.value`] = eventPayloadFactValue({}, 'value', data)
    return facts
  }
  for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
    facts[`${base}.${field}`] = eventPayloadFactValue(data, field, value)
  }
  return facts
}

/** 事件来源主题的事实代码；与物模型载荷的 `device.event.<key>.*` 严格隔离。 */
function eventSourceChannelCode(key: string): string {
  return `device.eventMeta.${key}.sourceChannel`
}

/**
 * 事件载荷字段的规则侧取值。
 *
 * `jsonTokenText()` 只认真正的 `JSON.rawJSON` 标记（原型为 null 且只有一个字符串
 * `rawJSON` 属性），普通业务对象即使恰好带 `rawJSON` 键也不会被误认。
 * 旁表原文只在父容器身份不变时才查得到，所以递归时必须把当前容器与槽位
 * 一起传下来。BigInt 落库是十进制字符串，事实侧也必须转成字符串，否则规则
 * 执行记录在 `JSON.stringify()` 时会直接失败。
 */
function eventPayloadFactValue(parent: object, slot: string | number, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString()
  const token = jsonTokenText(value)
  if (token !== undefined) return token
  const exactInteger = exactIntegerTextAt(parent, slot)
  if (exactInteger !== undefined) return exactInteger
  if (Array.isArray(value)) {
    return value.map((item, index) => eventPayloadFactValue(value, index, item))
  }
  if (value !== null && typeof value === 'object') {
    const normalized: Record<string, unknown> = {}
    for (const [field, item] of Object.entries(value as Record<string, unknown>)) {
      normalized[field] = eventPayloadFactValue(value, field, item)
    }
    return normalized
  }
  return value
}

/**
 * 标量 schema → 规则事实类型；对象 schema 返回 null。
 *
 * 判据只认 `type`，不看 `properties` 是否为空：声明了 `properties` 的 schema 一律
 * 按对象处理，避免把「对象但暂时没有字段」误判成标量。JSON Schema 允许省略
 * `type`，此时仍按旧逻辑展开顶层键。
 */
function eventScalarType(schema: Record<string, unknown>): RuleFactDefinition['dataType'] | null {
  if (schema.properties !== null && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
    return null
  }
  const type = String(schema.type ?? '').toLowerCase()
  if (type === 'number' || type === 'integer' || type === 'float' || type === 'double'
    || type === 'decimal' || type === 'long') return 'NUMBER'
  if (type === 'boolean') return 'BOOLEAN'
  if (type === 'string') return 'STRING'
  return null
}

/**
 * 事件 `data` 的载荷字段。
 *
 * 编辑器保存的是标准 JSON Schema（`{ type: 'object', properties: { … } }`），
 * 但旧模型也可能把字段直接平铺在 `data` 下。声明了 `properties` 时只认这一层；
 * 没有 `properties` 时才把非关键字的顶层键当作旧格式字段。标量 schema（例如
 * 条件事件常用的 `{ type: 'number', minimum: 100 }`）因此只会声明“事件发生”，
 * 不会把 `minimum` 之类约束误生成成永远取不到的载荷事实。嵌套对象仍作为一个
 * 字段，避免生成目录里没有对应执行期取值的深层假路径。
 */
function eventSchemaFields(schema: Record<string, unknown>): readonly [string, unknown][] {
  const properties = schema.properties
  if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
    return Object.entries(properties as Record<string, unknown>).filter(([field]) => isEventFieldName(field))
  }
  return Object.entries(schema).filter(([field]) => isEventFieldName(field))
}

/**
 * JSON Schema 关键字及 WoT / 编辑器扩展不是载荷字段。
 *
 * `unit` 与 `x-*` 是常见的 schema 注解，也不能成为规则下拉里的假字段。
 */
const EVENT_SCHEMA_KEYWORDS = new Set([
  '$comment', '$defs', '$id', '$ref', '$schema',
  'additionalItems', 'additionalProperties', 'allOf', 'anyOf',
  'const', 'contains', 'contentEncoding', 'contentMediaType', 'contentSchema',
  'default', 'definitions', 'dependencies', 'dependentRequired', 'dependentSchemas',
  'deprecated', 'description', 'else', 'enum', 'examples', 'exclusiveMaximum',
  'exclusiveMinimum', 'format', 'if', 'items', 'maxContains', 'maximum', 'maxItems',
  'maxLength', 'maxProperties', 'minContains', 'minimum', 'minItems', 'minLength',
  'minProperties', 'multipleOf', 'not', 'nullable', 'oneOf', 'pattern',
  'patternProperties', 'prefixItems', 'properties', 'propertyNames', 'readOnly',
  'required', 'then', 'title', 'type', 'unevaluatedItems', 'unevaluatedProperties',
  'uniqueItems', 'unit', 'writeOnly',
])

function isEventFieldName(field: string): boolean {
  return field.trim() !== ''
    && !EVENT_SCHEMA_KEYWORDS.has(field)
    && !field.startsWith('x-')
    && !field.startsWith('legacy:')
}

function eventFieldType(value: unknown): RuleFactDefinition['dataType'] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'STRING'
  const type = String((value as Record<string, unknown>).type ?? '').toLowerCase()
  if (['number', 'integer', 'float', 'double', 'decimal', 'long'].includes(type)) return 'NUMBER'
  if (type === 'boolean') return 'BOOLEAN'
  return 'STRING'
}

function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null
  let parsed: unknown = value
  if (typeof value === 'string') {
    if (value.trim() === '') return null
    try {
      parsed = JSON.parse(value) as unknown
    } catch {
      return null
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  return parsed as Record<string, unknown>
}
