import request from '@ui-kit/http'

export type EntityId = string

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

export interface PageResult<T> {
  list: T[]
  total: number | string
}

const normalizePage = <T>(page: PageResult<T>): { list: T[]; total: number } => ({
  list: page.list ?? [],
  total: Number(page.total ?? 0)
})

export const RuleEngineApi = {
  catalog(): Promise<RuleFactCatalog> {
    return request.get({ url: '/iot/general-rule-engine/catalog' })
  },

  async page(params: { pageNo: number; pageSize: number; keyword?: string; status?: RuleLifecycleState }) {
    const page = await request.get<PageResult<RuleDraft>>({ url: '/iot/general-rule-engine/page', params })
    return normalizePage(page)
  },

  get(id: EntityId): Promise<RuleDraft> {
    return request.get({ url: '/iot/general-rule-engine/get', params: { id } })
  },

  create(dsl: RuleDsl): Promise<RuleDraft> {
    return request.post({ url: '/iot/general-rule-engine/create', data: { dsl } })
  },

  update(id: EntityId, dsl: RuleDsl, expectedVersion: number): Promise<RuleDraft> {
    return request.put({ url: '/iot/general-rule-engine/update', params: { id }, data: { dsl, expectedVersion } })
  },

  validate(id: EntityId): Promise<RuleCompileResult> {
    return request.post({ url: '/iot/general-rule-engine/validate', params: { id } })
  },

  validateDraft(dsl: RuleDsl): Promise<RuleCompileResult> {
    return request.post({ url: '/iot/general-rule-engine/validate', data: { dsl } })
  },

  simulate(data: { dsl?: RuleDsl; ruleId?: EntityId; from: string; to: string; limit?: number }): Promise<RuleSimulation> {
    return request.post({ url: '/iot/general-rule-engine/simulate', data })
  },

  publish(id: EntityId, expectedVersion: number): Promise<RuleVersion> {
    return request.post({ url: '/iot/general-rule-engine/publish', params: { id, expectedVersion } })
  },

  enable(id: EntityId): Promise<RuleDraft> {
    return request.post({ url: '/iot/general-rule-engine/enable', params: { id } })
  },

  disable(id: EntityId): Promise<RuleDraft> {
    return request.post({ url: '/iot/general-rule-engine/disable', params: { id } })
  },

  delete(id: EntityId): Promise<boolean> {
    return request.delete({ url: '/iot/general-rule-engine/delete', params: { id } })
  },

  versions(id: EntityId): Promise<RuleVersion[]> {
    return request.get({ url: '/iot/general-rule-engine/versions', params: { id } })
  },

  executions(id: EntityId, limit = 100): Promise<RuleExecution[]> {
    return request.get({ url: '/iot/general-rule-engine/executions', params: { id, limit } })
  }
}
