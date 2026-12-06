/**
 * 规则引擎与数据桥梁的共享契约。
 *
 * 规则 DSL 是一份会被后端编译的协议：字段名、枚举取值、层级都不能在页面里各写一份，
 * 否则改一个算子要全仓 grep。这里同时放 DSL 模型与页面要调用的服务契约。
 */
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'

export type { EntityId, PageResult }


export type RuleLifecycleState = 'DRAFT' | 'VALIDATED' | 'PUBLISHED' | 'DISABLED' | 'ARCHIVED'
export type RuleComparisonOperator = 'EQ' | 'NE' | 'GT' | 'GE' | 'LT' | 'LE' | 'IN' | 'NOT_IN' | 'CONTAINS' | 'NOT_CONTAINS' | 'IS_NULL' | 'IS_NOT_NULL'
export type RuleWhenType = 'CONDITION' | 'AGGREGATE'
export type RuleAggregateMetric = 'MATCHED_COUNT' | 'TOTAL_COUNT' | 'MATCH_RATIO' | 'DELTA_ABS' | 'DELTA_RATIO'
export type RuleBaselineKind = 'PREVIOUS_PERIOD' | 'SAME_PERIOD_LAST_YEAR' | 'FIXED_PERIOD'
export type RuleBaselineAggregate = 'AVG' | 'SUM' | 'MAX' | 'MIN' | 'LAST'
export type RuleGroupOperator = 'AND' | 'OR' | 'NOT'
export type RuleActionType = 'CREATE_ALARM' | 'SHOW_POPUP' | 'CREATE_WORK_ORDER' | 'SEND_NOTIFICATION' | 'DEVICE_ACTION'
export type RuleCounterScope = 'RECIPIENT' | 'TERMINAL' | 'PAGE'
export type RuleStopReason = 'RECOVERED' | 'PROCESSED' | 'RULE_DISABLED' | 'OBJECT_DELETED'

export interface RuleFactDefinition {
  code: string
  name: string
  description: string
  dataType: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATETIME' | 'ENUM'
  unit?: string
  sourceType: string
  rootFact: string
  path: string[]
  operators: RuleComparisonOperator[]
  aggregatable: boolean
  allowedWindows: string[]
  nullable: boolean
  sensitive: boolean
  costLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  enumValues: string[]
}

export interface RuleFactSourceDefinition {
  code: string
  name: string
  description: string
  rootFact: string
  itemFactType: string
  relationPath: string[]
  aggregateAllowed: boolean
}

export interface RuleActionDefinition {
  type: RuleActionType
  name: string
  description: string
  highRisk: boolean
  supportsRepeat: boolean
  parameterSchema: Record<string, string>
}

export interface RuleCatalogTarget {
  id: string
  /** 后端 RuleFactCatalog.PRODUCT / DEVICE 常量为小写，必须与目录返回值一致。 */
  type: 'product' | 'device'
  name: string
  parentId?: string | null
  properties: string[]
}

export interface RuleCatalogDiagnostics {
  providerCount: number
  commonFactCount: number
  providerFactCount: number
  targetCount: number
  providers: Array<{
    domain: string
    sourceCount: number
    factCount: number
    actionCount: number
    targetCount: number
    error?: string | null
    details: Record<string, unknown>
  }>
}

export interface RuleTemplateVariableDefinition {
  code: string
  label: string
  description: string
  scope: 'CONTEXT' | 'AGGREGATE'
}

export interface RuleFactCatalog {
  dslVersion: string
  sources: RuleFactSourceDefinition[]
  facts: RuleFactDefinition[]
  actions: RuleActionDefinition[]
  targets: RuleCatalogTarget[]
  diagnostics?: RuleCatalogDiagnostics
  templateVariables?: RuleTemplateVariableDefinition[]
}

export interface RuleScopeTargetSelection {
  productIds: string[]
  deviceIds: string[]
}

export interface RuleExpressionDsl {
  type: 'CONDITION' | 'GROUP'
  left?: string
  operator?: RuleComparisonOperator
  right?: unknown
  values?: unknown[]
  groupOperator?: RuleGroupOperator
  children?: RuleExpressionDsl[]
}

export interface RuleBaselineDsl {
  kind: RuleBaselineKind
  offset?: string | null
  aggregate: RuleBaselineAggregate
  window?: { type: 'CONTINUOUS' | 'TUMBLING' | 'SLIDING'; duration: string; step?: string }
}

export interface RuleWhenDsl {
  type: RuleWhenType
  source: string
  window?: { type: 'CONTINUOUS' | 'TUMBLING' | 'SLIDING'; duration: string; step?: string }
  predicate: RuleExpressionDsl
  having?: { metric: RuleAggregateMetric; operator: RuleComparisonOperator; value: number }
  baseline?: RuleBaselineDsl | null
}

export interface RuleActionDsl {
  id: string
  action: RuleActionType
  dependsOn?: string
  params: Record<string, unknown>
  repeat?: {
    total?: number | null
    next: 'AFTER_CLOSE'
    delay: string
    counterScope: RuleCounterScope
    stopOn: RuleStopReason[]
    onExhausted: 'WAIT_FOR_NEW_EPISODE'
    recheckBeforeDelivery: boolean
  }
}

export interface RuleDsl {
  dslVersion: string
  ruleCode: string
  name: string
  description?: string
  scope: {
    rootFact: string
    filter?: { left: string; operator: RuleComparisonOperator; right?: unknown; values?: unknown[] }
    filterExpression?: RuleExpressionDsl | null
    targets?: RuleScopeTargetSelection | null
  }
  when: RuleWhenDsl
  then: RuleActionDsl[]
  triggerModes: string[]
  testSamples: unknown[]
}

export interface RuleCompileIssue {
  severity: 'ERROR' | 'WARNING'
  code: string
  message: string
  path?: string
}

export interface RuleCompileResult {
  valid: boolean
  issues: RuleCompileIssue[]
  queryPlan: {
    rootFact: string
    fields: string[]
    estimatedObjects: number
    estimatedTelemetryPoints: number
    estimatedCost: string
  } | null
}

export interface RuleDraft {
  id: EntityId
  ruleCode: string
  name: string
  description?: string
  status: RuleLifecycleState
  version: number
  dsl: RuleDsl
  validation?: RuleCompileResult
  publishedVersion?: number
  /** 规则所属租户；NULL 表示历史全局行，非空租户可读但不可改写。 */
  tenantId?: string | null
  createTime: string
  updateTime: string
}

export interface RuleVersion {
  id: EntityId
  ruleId: EntityId
  version: number
  ruleCode: string
  name: string
  publishedAt: string
  /** 规则所属租户；旧版本可能为空，执行时回退到设备租户。 */
  readonly tenantId?: string | null
}

export interface RuleExecution {
  id: EntityId
  ruleVersionId: EntityId
  episodeId?: EntityId
  triggerMode: string
  matched: boolean
  evaluatedAt: string
  durationMillis: number
  rootObjectName: string
  facts: Record<string, unknown>
  evidence: Array<{ reason?: string; matched: boolean }>
  actionResults: Array<{ actionId: string; action: string; state: string; message?: string }>
}

export interface RuleSimulation {
  evaluatedObjects: number
  matchedObjects: number
  matchedNames: string[]
  evidence: Array<{ rootObjectName: string; matched: boolean; reason?: string; facts: Record<string, unknown> }>
  estimatedTelemetryPoints: number
  durationMillis: number
  queryPlan: RuleCompileResult['queryPlan']
}

/** 真正执行（会落执行记录并产生告警）的结果，区别于只读的模拟。 */
export interface RuleRunResult {
  executions: RuleExecution[]
  alarmsCreated: number
  /** 条件回落时自动置 RECOVERED 的告警条数。 */
  alarmsRecovered: number
}

// ---------------------------------------------------------------------------
// 规则引擎服务契约
// ---------------------------------------------------------------------------

/** 一次分页结果的归一形态：`total` 统一成 number。 */
export interface RulePage<T> {
  list: T[]
  total: number
}

export abstract class RuleEngineService {
  /** 事实 / 动作 / 目标目录：编辑器的所有下拉与校验都从它来。 */
  abstract catalog(): Promise<RuleFactCatalog>
  abstract page(params: {
    pageNo: number
    pageSize: number
    keyword?: string
    status?: RuleLifecycleState
  }): Promise<RulePage<RuleDraft>>
  abstract get(id: EntityId): Promise<RuleDraft>
  abstract create(dsl: RuleDsl): Promise<RuleDraft>
  /** `expectedVersion` 是乐观锁：并发改动时后端拒绝，页面提示重新加载。 */
  abstract update(id: EntityId, dsl: RuleDsl, expectedVersion: number): Promise<RuleDraft>
  abstract validate(id: EntityId): Promise<RuleCompileResult>
  abstract validateDraft(dsl: RuleDsl): Promise<RuleCompileResult>
  abstract simulate(data: {
    dsl?: RuleDsl
    ruleId?: EntityId
    from: string
    to: string
    limit?: number
  }): Promise<RuleSimulation>
  abstract run(input: {
    versionId: EntityId
    mode: 'MANUAL' | 'SCHEDULE'
    from?: string
    to?: string
    limit?: number
  }): Promise<RuleRunResult>
  abstract publish(id: EntityId, expectedVersion: number): Promise<RuleVersion>
  abstract enable(id: EntityId): Promise<RuleDraft>
  abstract disable(id: EntityId): Promise<RuleDraft>
  abstract delete(id: EntityId): Promise<boolean>
  abstract versions(id: EntityId): Promise<RuleVersion[]>
  abstract executions(id: EntityId, limit?: number): Promise<RuleExecution[]>
}

// ---------------------------------------------------------------------------
// 数据桥梁
// ---------------------------------------------------------------------------

interface DataBridgeConfigBase {
  type: string
}

/** HTTP 桥梁配置。 */
export interface HttpConfig extends DataBridgeConfigBase {
  url: string
  method: string
  headers: Record<string, string>
  query: Record<string, string>
  body: string
}

/** MQTT 桥梁配置。 */
export interface MqttConfig extends DataBridgeConfigBase {
  url: string
  username: string
  password: string
  clientId: string
  topic: string
}

/** RocketMQ 桥梁配置。 */
export interface RocketMQConfig extends DataBridgeConfigBase {
  nameServer: string
  accessKey: string
  secretKey: string
  group: string
  topic: string
  tags: string
}

/** Kafka 桥梁配置。 */
export interface KafkaMQConfig extends DataBridgeConfigBase {
  bootstrapServers: string
  username: string
  password: string
  ssl: boolean
  topic: string
}

/** RabbitMQ 桥梁配置。 */
export interface RabbitMQConfig extends DataBridgeConfigBase {
  host: string
  port: number
  virtualHost: string
  username: string
  password: string
  exchange: string
  routingKey: string
  queue: string
}

/** Redis Stream 桥梁配置。 */
export interface RedisStreamMQConfig extends DataBridgeConfigBase {
  host: string
  port: number
  password: string
  database: number
  topic: string
}

/** 数据桥梁。 */
export interface DataBridgeVO {
  id?: number
  name?: string
  description?: string
  status?: number
  direction?: number
  type?: number
  config?:
    | HttpConfig
    | MqttConfig
    | RocketMQConfig
    | KafkaMQConfig
    | RabbitMQConfig
    | RedisStreamMQConfig
}

/**
 * 桥梁类型编码（与后端 `IoTDataBridgeConfigType` 的字符串取值一致）。
 *
 * 保留 `as const` 对象而不是 string enum：模板里做 `v-if` 比较、拼 URL 时都需要字面量类型。
 */
/** 表格 key-value 编辑器的一行（请求头、查询串都用它编辑）。 */
export interface KeyValueItem {
  key: string
  value: string
}

/**
 * Element Plus `el-tag` 的语义色。
 *
 * 规则列表把生命周期状态映射成标签颜色；这个映射属于物化视图，不属于 DSL，
 * 但色值类型要在多处复用，所以放 shared 而不是页面里各写一份。
 */
export type StatusTagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'

export const IoTDataBridgeConfigType = {
  HTTP: '1',
  TCP: '2',
  WEBSOCKET: '3',
  MQTT: '10',
  DATABASE: '20',
  REDIS_STREAM: '21',
  ROCKETMQ: '30',
  RABBITMQ: '31',
  KAFKA: '32'
} as const

export abstract class DataBridgeService {
  abstract getDataBridgePage(params: Record<string, unknown>): Promise<PageResult<DataBridgeVO>>
  abstract getDataBridge(id: number): Promise<DataBridgeVO>
  abstract createDataBridge(data: DataBridgeVO): Promise<unknown>
  abstract updateDataBridge(data: DataBridgeVO): Promise<unknown>
  abstract deleteDataBridge(id: number): Promise<unknown>
  abstract exportDataBridge(params: Record<string, unknown>): Promise<Blob>
}
