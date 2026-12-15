/**
 * 规则引擎的共享契约。
 *
 * 规则 DSL 是一份会被后端编译的协议：字段名、枚举取值、层级都不能在页面里各写一份，
 * 否则改一个算子要全仓 grep。这里同时放 DSL 模型与页面要调用的服务契约。
 */
import type { EntityId, PageResult } from '@zjarlin/grm-db-core'

export type { EntityId, PageResult }


export type RuleLifecycleState = 'DRAFT' | 'VALIDATED' | 'PUBLISHED' | 'DISABLED' | 'ARCHIVED'
export type RuleComparisonOperator = 'EQ' | 'NE' | 'GT' | 'GE' | 'LT' | 'LE' | 'IN' | 'NOT_IN' | 'CONTAINS' | 'NOT_CONTAINS' | 'IS_NULL' | 'IS_NOT_NULL'
export type RuleWhenType = 'CONDITION' | 'AGGREGATE'
export type RuleAggregateMetric = 'MATCHED_COUNT' | 'TOTAL_COUNT' | 'MATCH_RATIO' | 'DELTA_ABS' | 'DELTA_RATIO'
export type RuleBaselineKind = 'PREVIOUS_PERIOD' | 'SAME_PERIOD_LAST_YEAR' | 'FIXED_PERIOD'
export type RuleBaselineAggregate = 'AVG' | 'SUM' | 'MAX' | 'MIN' | 'LAST'
export type RuleGroupOperator = 'AND' | 'OR' | 'NOT'
/** 规则执行动作。`SHOW_POPUP` 是 WebSocket 实时弹窗，`CREATE_ALARM` 是入告警库；
 * 其余类型只为历史 DSL 回显/删除保留，编辑页不再提供新增。
 * `CREATE_WORK_ORDER` 自 2026-12-12 起已退役（待办工单页面与写库实现删除），
 * 类型留在联合里只为存量已发布规则仍能通过编译；运行期只回执 `SKIPPED`。 */
export type RuleActionType = 'CREATE_ALARM' | 'SHOW_POPUP' | 'CREATE_WORK_ORDER' | 'SEND_NOTIFICATION' | 'DEVICE_ACTION'
/** 文案来源：变量模板或 TypeScript 回调（`params.messageScript`）。 */
export type RuleMessageMode = 'TEMPLATE' | 'SCRIPT'
export type RuleCounterScope = 'RECIPIENT' | 'TERMINAL' | 'PAGE'
export type RuleStopReason = 'RECOVERED' | 'PROCESSED' | 'RULE_DISABLED' | 'OBJECT_DELETED'

/**
 * 设备动作（`DEVICE_ACTION`）的子命令：规则后台可下发的两类设备控制。
 *
 * - `WRITE_PROPERTY`：写设备物模型属性（对应设备操作 `WRITE`）。
 * - `INVOKE_METHOD`：调用设备方法（对应设备操作 `INVOKE`）。
 *
 * 历史 DSL 里出现过的 `WRITE_INPUT / WRITE_DEVICE / SET_VARIABLE / RUN_FLOW /
 * RUN_SCRIPT / HTTP_REQUEST` 是从 SCADA 画面动作照搬的旧命令，编辑器不再新增；
 * 编译器与运行时只做兼容识别，不承诺下发。
 */
export type RuleDeviceCommand = 'WRITE_PROPERTY' | 'INVOKE_METHOD'

/** `DEVICE_ACTION` 的结构化参数；字段缺省与历史 DSL 的空值口径一致。 */
export interface RuleDeviceActionParams {
  /** 目标设备标识；留空表示命中的作用对象。 */
  target?: string
  /** 子命令，见 {@link RuleDeviceCommand}。 */
  command?: string
  /** `WRITE_PROPERTY` 写入的属性标识（物模型 property key）。 */
  propertyKey?: string
  /** `INVOKE_METHOD` 调用的方法标识（物模型 action key）。 */
  methodKey?: string
  /** 写入值模板：留空取本次事实 value；支持 `${device.telemetry.xxx}` 等变量。 */
  value?: string
  /** 目标不在线时是否拦截不下发。 */
  requireOnline?: boolean
  /** 高风险动作需人工确认后才下发。 */
  highRisk?: boolean
  /** 高风险动作是否已人工确认。 */
  confirmed?: boolean
  /** 生效时段（UTC 小时，0-23）；留空表示全天可执行。 */
  startHour?: number | null
  endHour?: number | null
}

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
  /** 设备动作可写属性候选（裸标识 + 名称）；目录只汇总模型声明，可写性由下发侧校验。 */
  controlProperties?: readonly RuleControlCandidate[]
  /** 设备动作可调用方法候选（标识 + 名称）。 */
  controlActions?: readonly RuleControlCandidate[]
}

/** 设备动作下拉候选项：`key` 落库/下发，`name` 仅作展示。 */
export interface RuleControlCandidate {
  key: string
  name: string
  /**
   * 是否可写（仅属性候选用）。判据与装配侧一致：模型 schema `readOnly !== true` 即
   * 可写；未声明默认可写。现场是否配了写地址由下发侧再校验，本标记不替代兜底。
   */
  writable?: boolean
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
  /** 未设置 = 身份/统计等固定变量；FACT = 目录里的动态事实码，前端折叠展示。 */
  group?: 'FACT'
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
    /** 周期复判要回看的聚合窗口；单事实条件规则为 null。 */
    window?: { type: string; duration: string; step?: string } | null
    /** 聚合指标；条件规则为 null。 */
    aggregate?: string | null
    /**
     * 基线声明。差值/变化率规则的运行期区间推导依赖它，历史版本可能没有这个
     * 字段（旧编译产物），加载器与前端都必须容忍缺失。
     */
    baseline?: RuleBaselineDsl | null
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
  actionResults: Array<{ actionId: string; action: string; state: string; message?: string; externalRef?: string | null }>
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

/**
 * Element Plus `el-tag` 的语义色。
 *
 * 规则列表把生命周期状态映射成标签颜色；这个映射属于物化视图，不属于 DSL，
 * 但色值类型要在多处复用，所以放 shared 而不是页面里各写一份。
 */
export type StatusTagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'
